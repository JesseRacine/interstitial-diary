import { describe, expect, it, vi } from 'vitest'
import { type NativeSaver, type SaveEnv, NATIVE_CHUNK, findNativeSaver, openNativeSink, saveZipBytes, toBase64 } from './saveFile'

const noWait = async () => {}

/** A stand-in for the Android app's `InterstitialSaver`: `states` are what `status()` returns, one per poll. */
function fakeSaver(states: string[], over: Partial<NativeSaver> = {}) {
  const written: Buffer[] = []
  let poll = 0
  const saver = {
    begin: vi.fn((_name: string) => true),
    status: () => states[Math.min(poll++, states.length - 1)],
    write: vi.fn((b64: string) => { written.push(Buffer.from(b64, 'base64')); return '' }),
    finish: vi.fn(() => ''),
    abort: vi.fn(),
    ...over,
  }
  return { saver, bytes: () => new Uint8Array(Buffer.concat(written)) }
}

function env(over: Partial<SaveEnv> = {}): SaveEnv & { download: ReturnType<typeof vi.fn> } {
  return { saver: null, picker: undefined, androidApp: false, download: vi.fn(), wait: noWait, ...over } as SaveEnv & { download: ReturnType<typeof vi.fn> }
}

const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + 3) % 256)

describe('toBase64', () => {
  it('matches Node for every padding case and large input', () => {
    for (const n of [0, 1, 2, 3, 4, 100_000]) expect(toBase64(bytes(n))).toBe(Buffer.from(bytes(n)).toString('base64'))
  })
})

describe('findNativeSaver', () => {
  it('finds the Android app’s saver only when it has every function', () => {
    const { saver } = fakeSaver(['open'])
    expect(findNativeSaver({ InterstitialSaver: saver })).toBe(saver)
    expect(findNativeSaver({})).toBeNull()
    expect(findNativeSaver(undefined)).toBeNull()
    expect(findNativeSaver({ InterstitialSaver: { begin() {}, status() {} } })).toBeNull()
  })
})

describe('openNativeSink', () => {
  it('opens the Save dialog with the name, waits for the file, writes every byte in chunks and finishes', async () => {
    const { saver, bytes: got } = fakeSaver(['picking', 'picking', 'open'])
    const sink = await openNativeSink(saver, 'interstitial-diary-2026-12-17.zip', noWait)
    expect(saver.begin).toHaveBeenCalledWith('interstitial-diary-2026-12-17.zip')
    const data = bytes(NATIVE_CHUNK * 2 + 5)
    await sink!.write(data)
    await sink!.close()
    expect(saver.write).toHaveBeenCalledTimes(3)
    expect(got()).toEqual(data)
    expect(saver.finish).toHaveBeenCalledOnce()
  })
  it('gives null when the Save dialog is canceled', async () => {
    const { saver } = fakeSaver(['picking', 'canceled'])
    expect(await openNativeSink(saver, 'x.zip', noWait)).toBeNull()
  })
  it.each([
    ['the dialog fails', fakeSaver(['error: no app to save with']).saver, 'no app to save with'],
    ['another save is open', fakeSaver(['open'], { begin: () => false }).saver, 'already open'],
    ['the status is unknown', fakeSaver(['idle']).saver, 'idle'],
  ])('throws when %s', async (_, saver, msg) => {
    await expect(openNativeSink(saver, 'x.zip', noWait)).rejects.toThrow(msg)
  })
  it('throws when a write or the finish fails, and abort removes the file', async () => {
    const w = fakeSaver(['open'], { write: () => 'disk full' }).saver
    const sink = await openNativeSink(w, 'x.zip', noWait)
    await expect(sink!.write(bytes(10))).rejects.toThrow('disk full')
    await sink!.abort()
    expect(w.abort).toHaveBeenCalledOnce()
    const f = fakeSaver(['open'], { finish: () => 'could not close' }).saver
    await expect((await openNativeSink(f, 'x.zip', noWait))!.close()).rejects.toThrow('could not close')
  })
})

describe('saveZipBytes (which way an export is saved, and whether it counts as saved)', () => {
  const name = 'interstitial-diary-2026-12-17.zip'
  const data = bytes(1000)

  it('uses the Android app’s saver when there is one: true once written, false when canceled', async () => {
    const ok = fakeSaver(['open'])
    const e = env({ saver: ok.saver, androidApp: true, picker: vi.fn() })
    expect(await saveZipBytes(data, name, e)).toBe(true)
    expect(ok.bytes()).toEqual(data)
    expect(e.picker).not.toHaveBeenCalled()
    expect(e.download).not.toHaveBeenCalled()

    const canceled = env({ saver: fakeSaver(['canceled']).saver, androidApp: true })
    expect(await saveZipBytes(data, name, canceled)).toBe(false)
    expect(canceled.download).not.toHaveBeenCalled()
  })

  it('in the Android app without the saver (an older app) uses the save dialog, since a download does nothing there', async () => {
    const chunks: unknown[] = []
    const writable = { write: vi.fn(async (c: unknown) => { chunks.push(c) }), close: vi.fn(async () => {}), abort: vi.fn(async () => {}) }
    const picker = vi.fn(async () => ({ createWritable: async () => writable }))
    const e = env({ androidApp: true, picker: picker as unknown as SaveEnv['picker'] })
    expect(await saveZipBytes(data, name, e)).toBe(true)
    expect(picker.mock.calls[0]).toEqual([expect.objectContaining({ suggestedName: name })])
    expect(chunks).toEqual([data])
    expect(writable.close).toHaveBeenCalledOnce()
    expect(e.download).not.toHaveBeenCalled()

    const abort = vi.fn(async () => { throw new DOMException('canceled', 'AbortError') })
    expect(await saveZipBytes(data, name, env({ androidApp: true, picker: abort as unknown as SaveEnv['picker'] }))).toBe(false)
  })

  it('elsewhere keeps the plain download for the Markdown export (cannot be checked, so it counts as saved)', async () => {
    const picker = vi.fn()
    const e = env({ picker: picker as unknown as SaveEnv['picker'] })
    expect(await saveZipBytes(data, name, e)).toBe(true)
    expect(picker).not.toHaveBeenCalled()
    expect(e.download).toHaveBeenCalledOnce()
    expect(e.download.mock.calls[0][1]).toBe(name)
  })

  it('throws when the Android save fails, without downloading', async () => {
    const e = env({ saver: fakeSaver(['open'], { write: () => 'disk full' }).saver, androidApp: true })
    await expect(saveZipBytes(data, name, e)).rejects.toThrow('disk full')
    expect(e.download).not.toHaveBeenCalled()
  })
})
