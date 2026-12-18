import type { Entry } from './entry'
import { scrubEntry } from './purge'

/** id -> time it was deleted (ms). Stored remotely in .meta/tombstones.json */
export type Tombstones = Record<string, number>

/**
 * Parse tombstones.json: a JSON object of id -> time. Entries whose time is not a number are dropped; anything else
 * (damaged, `null`, a list, not ours) counts as empty, so a bad file cannot stop every sync (like parsePurged).
 */
export function parseTombstones(text: string | null): Tombstones {
  if (!text) return {}
  let v: unknown
  try { v = JSON.parse(text) } catch { return {} }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return {}
  const out: Tombstones = {}
  for (const [id, at] of Object.entries(v)) if (typeof at === 'number' && Number.isFinite(at)) out[id] = at
  return out
}

export interface MergeResult {
  entries: Entry[] // one winning version per id (may include deleted ones)
  tombstones: Tombstones
}

/**
 * Union local and remote entries by id. The version with the newest updatedAt wins;
 * on a tie, a deletion wins. A tombstone beats any version not edited after it. An id in `purged` (erased for good,
 * see purge.ts) always ends up as a scrubbed deleted entry, whatever version of it turns up, so it cannot come back.
 */
export function merge(local: Entry[], remote: Entry[], remoteTombstones: Tombstones, purged: ReadonlySet<string> = new Set()): MergeResult {
  const byId = new Map<string, Entry>()
  const consider = (e: Entry) => {
    const cur = byId.get(e.id)
    if (!cur || e.updatedAt > cur.updatedAt || (e.updatedAt === cur.updatedAt && e.deleted && !cur.deleted)) {
      byId.set(e.id, e)
    }
  }
  local.forEach(consider)
  remote.forEach(consider)

  for (const [id, at] of Object.entries(remoteTombstones)) {
    const cur = byId.get(id)
    if (cur && !cur.deleted && at >= cur.updatedAt) byId.set(id, { ...cur, deleted: 1, updatedAt: at })
  }

  for (const id of purged) {
    const cur = byId.get(id)
    if (cur && !cur.purged) byId.set(id, scrubEntry(cur))
  }

  const tombstones: Tombstones = { ...remoteTombstones }
  for (const e of byId.values()) {
    if (e.deleted) tombstones[e.id] = Math.max(tombstones[e.id] ?? 0, e.updatedAt)
  }
  return { entries: [...byId.values()], tombstones }
}
