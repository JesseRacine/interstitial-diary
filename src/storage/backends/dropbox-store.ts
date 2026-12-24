import { BlobCollisionError, type ChangeCheck, type RemovableBlobStore, type StoredFile, isAppFolder } from '../types'
import { isDiaryFile, isImagePath } from './fs-store'
import { type TokenResponse, signedOutError } from './oauth'
import { bodyBytes, fetchWithTimeout } from './timeout'

/*
 * A FileStore over Dropbox's HTTP API (v2), inside the app's own folder (Apps/<app name>/). Store paths like
 * "2026/2026-11-08.md" become Dropbox paths "/2026/2026-11-08.md"; the app folder's root is "".
 * Facts from docs.dropboxapi.com (read 2026-11-12): RPC calls take a JSON body; upload/download take their arguments
 * in the Dropbox-API-Arg header (non-ASCII as \uXXXX); endpoint errors are 409 with an `error_summary` to match by
 * prefix; 401 `expired_access_token` means get a new token; 429 says how long to wait in Retry-After; one upload is at
 * most 150 MiB. Paths are case-insensitive. Uploading a file with identical contents writes nothing (read 2026-12-23), so
 * the answer then has the `server_modified` of the earlier write. An upload whose bytes don't match the `content_hash`
 * sent with it is refused (409 `content_hash_mismatch`; read 2026-12-23).
 */

const RPC = 'https://api.dropboxapi.com/2/'
const CONTENT = 'https://content.dropboxapi.com/2/'
const NAME = 'Dropbox'

/** Returns an access token; `fresh` asks for a new one (the last one was refused). */
export type TokenSource = (fresh: boolean) => Promise<string>

/**
 * Keeps the current access token in memory and gets a new one through `refresh` when it is about to expire or was
 * refused. Concurrent callers share one refresh.
 */
export function refreshingToken(refresh: () => Promise<TokenResponse>, now: () => number = Date.now): TokenSource {
  let current: TokenResponse | null = null
  let pending: Promise<TokenResponse> | null = null
  return async (fresh) => {
    if (!fresh && current && now() < current.expiresAt) return current.accessToken
    if (fresh) current = null
    pending ??= refresh().finally(() => { pending = null })
    current = await pending
    return current.accessToken
  }
}

export class DropboxError extends Error {
  readonly status: number
  readonly summary: string
  constructor(status: number, summary: string, what: string) {
    super(summary.startsWith('path/insufficient_space')
      ? 'Your Dropbox is full.'
      : summary.startsWith('content_hash_mismatch')
        ? `Could not ${what}: it arrived damaged at ${NAME}, so it was not saved there. It will try again.`
        : `${NAME} could not ${what} (${status}${summary ? ` ${summary}` : ''}).`)
    this.name = 'DropboxError'
    this.status = status
    this.summary = summary
  }
}

/** JSON that is safe in an HTTP header: non-ASCII characters and DEL as \uXXXX. */
export const headerJson = (v: unknown) =>
  JSON.stringify(v).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)

const HASH_BLOCK = 4 * 1024 * 1024

/**
 * Dropbox's `content_hash` (docs.dropboxapi.com "Content Hash", read 2026-12-23): SHA-256 of every 4 MiB block, then
 * SHA-256 of those hashes joined, in hex. One block at a time, so a big photo is not read into memory whole.
 */
export async function contentHash(data: Blob | Uint8Array<ArrayBuffer>): Promise<string> {
  const size = data instanceof Blob ? data.size : data.byteLength
  const hashes = new Uint8Array(Math.ceil(size / HASH_BLOCK) * 32)
  for (let i = 0; i * HASH_BLOCK < size; i++) {
    const part = data.slice(i * HASH_BLOCK, (i + 1) * HASH_BLOCK)
    const block = part instanceof Blob ? await part.arrayBuffer() : part
    hashes.set(new Uint8Array(await crypto.subtle.digest('SHA-256', block)), i * 32)
  }
  const all = new Uint8Array(await crypto.subtle.digest('SHA-256', hashes))
  return [...all].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const dbxPath = (path: string) => `/${path}`

interface FileMeta {
  '.tag': 'file' | 'folder' | 'deleted'
  name: string
  path_lower?: string
  path_display?: string
  size?: number
  rev?: string
  server_modified?: string // Dropbox's own time of the last write, in whole seconds
  content_hash?: string | null
}

/** Same content → same rev on every device (content_hash); `rev` only if Dropbox ever leaves the hash out. */
const revOf = (m: FileMeta) => m.content_hash || m.rev || ''

export interface DropboxStoreOptions {
  token: TokenSource
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  /** This device's clock (tests). */
  now?: () => number
  /** How many times one call waits and tries again after 429/503 (default 4). */
  retries?: number
}

/**
 * How long one request may take before it is given up (see timeout.ts). Small JSON calls answer in a second or two; the
 * content endpoints move whole photos, so they get longer, plus time for the bytes sent (at least 20 KB/s).
 */
export function requestTimeoutMs(url: string, init?: RequestInit): number {
  if (!url.startsWith(CONTENT)) return 45_000
  return 120_000 + Math.ceil(bodyBytes(init?.body) / 20)
}

export function dropboxStore(opts: DropboxStoreOptions): RemovableBlobStore {
  const fetchFn = fetchWithTimeout(opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a)), NAME, requestTimeoutMs)
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const retries = opts.retries ?? 4
  const now = opts.now ?? Date.now

  let clockOff: number | null = null
  const seenRevs = new Map<string, string>() // path -> Dropbox's rev as last listed or written: the same one means nothing was written

  /** Compare the clocks after a write that was sent at `sent`: Dropbox wrote the file some time between then and now. */
  function checkClock(path: string, m: FileMeta, sent: number) {
    const got = now()
    const at = Date.parse(m.server_modified ?? '')
    if (!m.rev || seenRevs.get(path) === m.rev || Number.isNaN(at)) return
    seenRevs.set(path, m.rev)
    // The time is cut to whole seconds, so less than a second "ahead" is nothing.
    clockOff = sent - at >= 1000 ? sent - at : at > got ? got - at : 0
  }

  /** One call, with a new token once after a 401 and waits after 429/503. Returns the final response. */
  async function send(url: string, init: (token: string) => RequestInit): Promise<Response> {
    let fresh = false
    let refreshed = false
    for (let attempt = 0; ; attempt++) {
      const res = await fetchFn(url, init(await opts.token(fresh)))
      fresh = false
      if (res.status === 401) {
        const summary = await errorSummary(res)
        if (!refreshed && /^(expired_access_token|invalid_access_token)/.test(summary)) {
          refreshed = fresh = true
          continue
        }
        throw signedOutError(NAME)
      }
      if ((res.status === 429 || res.status === 503) && attempt < retries) {
        const after = Number(res.headers.get('Retry-After'))
        await sleep(Number.isFinite(after) && after > 0 ? Math.min(after, 60) * 1000 : 1000 * 2 ** attempt)
        continue
      }
      return res
    }
  }

  const rpc = (endpoint: string, arg: unknown) =>
    send(RPC + endpoint, (t) => ({
      method: 'POST',
      headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(arg),
    }))

  const content = (endpoint: string, arg: unknown, body?: Blob | Uint8Array<ArrayBuffer>) =>
    send(CONTENT + endpoint, (t) => ({
      method: 'POST',
      headers: {
        Authorization: `Bearer ${t}`,
        'Dropbox-API-Arg': headerJson(arg),
        ...(body ? { 'Content-Type': 'application/octet-stream' } : {}),
      },
      body,
    }))

  /** The response if it is OK, null for a 409 whose summary starts with one of `ok409`, else throws. */
  async function expect(res: Response, what: string, ok409: string[] = []): Promise<Response | null> {
    if (res.ok) return res
    const summary = await errorSummary(res)
    if (res.status === 409 && ok409.some((p) => summary.startsWith(p))) return null
    throw new DropboxError(res.status, summary, what)
  }

  /** Every entry of one folder (following has_more); a missing folder is empty. */
  async function listFolder(path: string): Promise<FileMeta[]> {
    const out: FileMeta[] = []
    const first = await expect(await rpc('files/list_folder', { path, recursive: false }), 'list the folder', ['path/not_found'])
    if (!first) return out
    let page = (await first.json()) as { entries: FileMeta[]; cursor: string; has_more: boolean }
    out.push(...page.entries)
    while (page.has_more) {
      const next = await expect(await rpc('files/list_folder/continue', { cursor: page.cursor }), 'list the folder')
      page = (await next!.json()) as typeof page
      out.push(...page.entries)
    }
    return out
  }

  async function download(path: string): Promise<Response | null> {
    return expect(await content('files/download', { path: dbxPath(path) }), `read ${path}`, ['path/not_found'])
  }

  /** With the content's hash, so Dropbox refuses a file that arrived damaged; it is sent again at the next sync. */
  async function upload(path: string, body: Blob | Uint8Array<ArrayBuffer>, mode: 'add' | 'overwrite'): Promise<FileMeta | null> {
    const res = await expect(
      await content('files/upload', { path: dbxPath(path), mode, autorename: false, mute: true, content_hash: await contentHash(body) }, body),
      `save ${path}`,
      mode === 'add' ? ['path/conflict'] : [],
    )
    return res ? ((await res.json()) as FileMeta) : null
  }

  async function del(path: string): Promise<void> {
    await expect(await rpc('files/delete_v2', { path: dbxPath(path) }), `delete ${path}`, ['path_lookup/not_found'])
  }

  async function hasBlob(path: string): Promise<{ size: number } | null> {
    const res = await expect(await rpc('files/get_metadata', { path: dbxPath(path) }), `check ${path}`, ['path/not_found'])
    if (!res) return null
    const m = (await res.json()) as FileMeta
    return m['.tag'] === 'file' ? { size: m.size ?? 0 } : null
  }

  // Dropbox keeps the change record itself: a cursor for the whole app folder, and `continue` lists what changed since it.
  // Only used to decide whether a full sync can be skipped; any doubt (an error, an expired cursor) means "changed".
  const changes: ChangeCheck = {
    async bookmark() {
      try {
        const res = await rpc('files/list_folder/get_latest_cursor', { path: '', recursive: true, include_deleted: true })
        if (!res.ok) return null
        const body = (await res.json()) as { cursor?: unknown }
        return typeof body.cursor === 'string' && body.cursor ? body.cursor : null
      } catch {
        return null
      }
    },
    async changedSince(bookmark) {
      try {
        const res = await rpc('files/list_folder/continue', { cursor: bookmark })
        if (!res.ok) return true
        const body = (await res.json()) as { entries?: unknown; has_more?: unknown }
        return !Array.isArray(body.entries) || body.entries.length > 0 || body.has_more !== false
      } catch {
        return true
      }
    },
  }

  return {
    changes,
    clockOff: () => clockOff,
    // Lists the root, then only the year folders and .meta, one level each: image folders are never walked.
    async list() {
      const out: StoredFile[] = []
      const root = await listFolder('')
      for (const f of root) {
        if (f['.tag'] !== 'folder' || !(/^\d{4}$/.test(f.name) || f.name === '.meta')) continue
        for (const m of await listFolder(f.path_lower ?? dbxPath(f.name))) {
          const path = `${f.name}/${m.name}`
          if (m['.tag'] !== 'file' || !isDiaryFile(path)) continue
          out.push({ path, rev: revOf(m) })
          if (m.rev) seenRevs.set(path, m.rev)
        }
      }
      return out
    },
    async read(path) {
      const res = await download(path)
      return res ? res.text() : null
    },
    async write(path, text) {
      const sent = now()
      const m = (await upload(path, new TextEncoder().encode(text), 'overwrite'))!
      checkClock(path, m, sent)
      return revOf(m)
    },
    async remove(path) {
      await del(path)
    },
    async readBlob(path) {
      const res = await download(path)
      return res ? res.blob() : null
    },
    hasBlob,
    async writeBlob(path, blob) {
      const existing = await hasBlob(path)
      if (existing) {
        if (existing.size === blob.size) return
        throw new BlobCollisionError(path, existing.size, blob.size)
      }
      if (await upload(path, blob, 'add')) return
      // Another device wrote it in the meantime ('add' never overwrites): the same check as above.
      const now = await hasBlob(path)
      if (now?.size === blob.size) return
      throw new BlobCollisionError(path, now?.size ?? 0, blob.size)
    },
    async removeBlob(path) {
      if (!isImagePath(path)) throw new Error(`Not an image path: ${path}`)
      await del(path)
    },
    // Deletes whole folders (one call each; Dropbox deletes their contents). Other files in the app folder stay.
    async removeAll() {
      for (const f of await listFolder('')) {
        if (f['.tag'] === 'folder' && isAppFolder(f.name)) await del(f.name)
      }
    },
  }
}

async function errorSummary(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error_summary?: unknown } | null
  return typeof body?.error_summary === 'string' ? body.error_summary : ''
}
