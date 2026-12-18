import { type ZipSink, blobSink } from './exportZip'
import { isNativeApp } from './nativeApp'

/*
 * Where an export zip is saved. Three ways, best first:
 * 1. The Android app's own save function (`window.InterstitialSaver`, MainActivity.kt in the interstitial-diary-app
 *    repo): Android's Save dialog with the file name filled in, then the bytes streamed into the chosen file. Inside the
 *    Android app a plain download does nothing, and the browser's save dialog loses the name (the file is "invalid.zip").
 * 2. The browser's save dialog (`showSaveFilePicker`, Chrome/Edge desktop and the Windows app): streamed to disk. Used
 *    by Export with photos; the Markdown export uses it only in an Android app too old to have (1).
 * 3. A plain download of a zip built in memory (everywhere else, and the Markdown export outside Android).
 * Only (3) can't tell whether a file was really saved; it counts as saved.
 */

/** The Android app's save function. Its methods run synchronously on the app's side. */
export interface NativeSaver {
  /** Opens Android's Save dialog with `name` filled in. False when a save is already in progress. */
  begin(name: string): boolean
  /** 'picking' (the dialog is open), 'open' (a file was chosen), 'canceled', or 'error: …'. */
  status(): string
  /** Appends base64-encoded bytes. '' when written, else what went wrong. */
  write(base64: string): string
  /** Closes the file. '' when it is complete, else what went wrong. */
  finish(): string
  /** Closes and deletes a half-written file. */
  abort(): void
}

/** Bytes per call to the Android app (base64 makes it a third larger). */
export const NATIVE_CHUNK = 768 * 1024

export function findNativeSaver(w: unknown): NativeSaver | null {
  const s = (w as { InterstitialSaver?: Partial<NativeSaver> } | undefined)?.InterstitialSaver
  const fns: (keyof NativeSaver)[] = ['begin', 'status', 'write', 'finish', 'abort']
  return s && fns.every((f) => typeof s[f] === 'function') ? (s as NativeSaver) : null
}

export function toBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Opens Android's Save dialog and waits for the person to choose a file. Null when they cancel. */
export async function openNativeSink(saver: NativeSaver, name: string, wait: (ms: number) => Promise<void> = sleep): Promise<ZipSink | null> {
  if (!saver.begin(name)) throw new Error('Another save is already open.')
  for (;;) {
    const s = saver.status()
    if (s === 'open') break
    if (s === 'canceled') return null
    if (s !== 'picking') throw new Error(s.replace(/^error: /, '') || 'The file could not be saved.')
    await wait(200)
  }
  const check = (err: string) => { if (err) throw new Error(err) }
  return {
    async write(chunk) {
      for (let i = 0; i < chunk.length; i += NATIVE_CHUNK) check(saver.write(toBase64(chunk.subarray(i, i + NATIVE_CHUNK))))
    },
    async close() { check(saver.finish()) },
    async abort() { saver.abort() },
  }
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}

/** What saving needs from the page; the real one is `browserSaveEnv`. */
export interface SaveEnv {
  saver: NativeSaver | null
  picker: Window['showSaveFilePicker']
  /** Inside the Android app, where a plain download does nothing. */
  androidApp: boolean
  download(blob: Blob, name: string): void
  wait?: (ms: number) => Promise<void>
}

export const browserSaveEnv = (): SaveEnv => ({
  saver: findNativeSaver(window),
  picker: window.showSaveFilePicker?.bind(window),
  androidApp: isNativeApp(location) && /Android/i.test(navigator.userAgent),
  download,
})

/** A sink plus what to do once it is closed (hand an in-memory zip to the download). */
export type SaveSink = ZipSink & { afterClose(): void }

/**
 * Where to write a zip named `name`, or null when the person canceled a Save dialog. `small` is the Markdown export,
 * which keeps the plain download outside Android (no dialog, as before).
 */
export async function openSaveSink(name: string, env: SaveEnv, small = false): Promise<SaveSink | null> {
  if (env.saver) {
    const sink = await openNativeSink(env.saver, name, env.wait)
    return sink && { ...sink, afterClose() {} }
  }
  if (env.picker && (!small || env.androidApp)) {
    try {
      const handle = await env.picker({ id: 'interstitial-export', suggestedName: name, types: [{ description: 'Zip archive', accept: { 'application/zip': ['.zip'] } }] })
      const w = await handle.createWritable()
      return { write: (c) => w.write(c as FileSystemWriteChunkType), close: () => w.close(), abort: () => w.abort(), afterClose() {} }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return null // the Save dialog was canceled
      throw e
    }
  }
  const mem = blobSink()
  return { ...mem, afterClose: () => env.download(mem.result(), name) }
}

/** Save a zip that is already built. True when saved (or handed to the download), false when canceled; throws on failure. */
export async function saveZipBytes(bytes: Uint8Array, name: string, env: SaveEnv): Promise<boolean> {
  const sink = await openSaveSink(name, env, true)
  if (!sink) return false
  try {
    await sink.write(bytes)
    await sink.close()
  } catch (e) {
    await sink.abort().catch(() => {})
    throw e
  }
  sink.afterClose()
  return true
}
