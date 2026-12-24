import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type DraftModule = typeof import('./draft')

const PHOTO = { hash: 'aaaaaaaaaaaaaaaa', ext: 'jpg', w: 4, h: 3 }
let saved: Map<string, string>
let d: DraftModule

/** A fresh copy of the module with the same localStorage: what a restart (or a second window) sees. */
async function restart() {
  vi.resetModules()
  d = await import('./draft')
}

beforeEach(async () => {
  saved = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => { saved.set(k, v) },
    removeItem: (k: string) => { saved.delete(k) },
  })
  await restart()
})
afterEach(() => { vi.unstubAllGlobals() })

describe('the unsaved new entry', () => {
  it('comes back whole after the box left the screen and after a restart', async () => {
    const parts = { mode: 'track' as const, text: 'half a thought', name: 'Dyson V15', day: '2026-12-20', time: '12:01', exact: 1797768060123, photos: [PHOTO] }
    d.writeDraft(parts)
    expect(d.readDraft()).toMatchObject(parts)
    await restart()
    expect(d.readDraft()).toMatchObject(parts)
  })

  it.each([
    ['text', { text: 'x' }, true],
    ['spaces only', { text: ' \n' }, false],
    ['a photo only', { photos: [PHOTO] }, true],
    ['a tracked name', { mode: 'track' as const, name: 'Dyson' }, true],
    ['a name left behind by a closed Track form', { mode: 'entry' as const, name: 'Dyson' }, false],
    ['who a note is about', { mode: 'note' as const, who: '@sarah' }, true],
    ['only a picked day: reopening starts on Today', { day: '2026-12-20', time: '12:00' }, false],
  ])('%s: kept or not', async (_what, patch, kept) => {
    d.writeDraft(patch)
    expect(saved.size).toBe(kept ? 1 : 0)
    if (!kept) expect(d.readDraft()).toEqual(d.EMPTY_DRAFT)
  })

  it('leaves nothing behind once the entry is saved or the box emptied', async () => {
    d.writeDraft({ text: 'private', photos: [PHOTO] })
    d.writeDraft({ text: '', photos: [] })
    expect(saved.size).toBe(0)
    await restart()
    expect(d.readDraft()).toEqual(d.EMPTY_DRAFT)
  })

  it('a window with nothing new to write does not remove the draft of another window', async () => {
    const first = d
    first.readDraft() // the app reads it when it opens
    await restart()
    d.writeDraft({ text: 'typed in the second window' })
    first.writeDraft({ text: '' })
    await restart()
    expect(d.readDraft().text).toBe('typed in the second window')
  })

  it.each(['not json', 'null', '[]', '"text"', '{"text":5}'])('ignores a damaged value: %s', async (value) => {
    saved.set('entryDraft', value)
    await restart()
    expect(d.readDraft()).toEqual(d.EMPTY_DRAFT)
  })

  it('keeps the good parts of a partly damaged value', async () => {
    saved.set('entryDraft', JSON.stringify({ text: 'mine', mode: 'nope', day: 'soon', photos: [PHOTO, { hash: '../x', ext: 'jpg' }, null] }))
    await restart()
    expect(d.readDraft()).toEqual({ ...d.EMPTY_DRAFT, text: 'mine', photos: [PHOTO] })
  })

  it('still works while the app is open when localStorage is blocked or full', () => {
    vi.stubGlobal('localStorage', { getItem() { throw new Error('blocked') }, setItem() { throw new Error('full') }, removeItem() { throw new Error('blocked') } })
    d.writeDraft({ text: 'still here' })
    expect(d.readDraft().text).toBe('still here')
  })

  it('says when it can only be kept while the app is open, and when that is over', () => {
    const told: boolean[] = []
    const stop = d.onDraftKept(() => told.push(d.draftKept()))
    expect(d.draftKept()).toBe(true)
    const real = localStorage
    vi.stubGlobal('localStorage', { ...real, setItem() { throw new Error('full') } })
    d.writeDraft({ text: 'only in memory' })
    expect(d.draftKept()).toBe(false)
    d.writeDraft({ text: 'only in memory, more' }) // still not kept: told once
    vi.stubGlobal('localStorage', real)
    d.writeDraft({ text: 'room again' })
    expect(d.draftKept()).toBe(true)
    expect(saved.get('entryDraft')).toContain('room again')
    expect(told).toEqual([false, true])
    stop()
    d.writeDraft({ text: '' })
    expect(told).toEqual([false, true])
  })

  it('has nothing to warn about once the box is empty or the draft is forgotten, also when nothing can be written', () => {
    vi.stubGlobal('localStorage', { getItem() { throw new Error('blocked') }, setItem() { throw new Error('full') }, removeItem() { throw new Error('blocked') } })
    d.writeDraft({ text: 'not kept' })
    expect(d.draftKept()).toBe(false)
    d.writeDraft({ text: '' }) // saved as an entry, or deleted by hand
    expect(d.draftKept()).toBe(true)
    d.writeDraft({ text: 'again' })
    expect(d.draftKept()).toBe(false)
    d.clearDraft()
    expect(d.draftKept()).toBe(true)
  })

  it('lists its photos, also those of a draft another window saved', async () => {
    const first = d
    await restart()
    d.writeDraft({ photos: [PHOTO] })
    expect(first.draftPhotoHashes()).toEqual(new Set([PHOTO.hash]))
  })

  it('clearDraft empties it and tells the app', () => {
    const told = vi.fn()
    const stop = d.onDraftCleared(told)
    d.writeDraft({ text: 'x' })
    d.clearDraft()
    expect(d.readDraft()).toEqual(d.EMPTY_DRAFT)
    expect(saved.size).toBe(0)
    stop()
    d.clearDraft()
    expect(told).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['', 'shared', 'shared'],
    ['mine\n', 'shared', 'mine\nshared'],
    ['mine', '', 'mine'],
  ])('text shared from another app is added below the draft (%j + %j)', (text, shared, both) => {
    expect(d.withShared(text, shared)).toBe(both)
  })
})
