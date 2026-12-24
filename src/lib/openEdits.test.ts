import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Edits = typeof import('./openEdits')

const A = { hash: 'aaaaaaaaaaaaaaaa', ext: 'jpg', w: 4, h: 3 }
const B = { hash: 'bbbbbbbbbbbbbbbb', ext: 'png', w: 5, h: 6 }
const base = { id: 'e1', text: 'before', createdAt: 1000, images: [A] }
const edit = (over = {}) => ({ base, text: 'after', photos: [A], time: null, ...over })
let saved: Map<string, string>
let m: Edits

/** A fresh copy of the module with the same localStorage: what a restart (or a second window) sees. */
async function restart() {
  vi.resetModules()
  m = await import('./openEdits')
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

describe('unfinished edits', () => {
  it('come back whole after the box left the screen and after a restart, several at a time', async () => {
    const first = edit({ text: 'half a change', photos: [B, A], time: 5000 })
    const second = edit({ base: { ...base, id: 'e2' } })
    m.keepEdit(first)
    m.keepEdit(second)
    expect(m.readEdit('e1')).toEqual(first)
    await restart()
    expect(m.readEdit('e1')).toEqual(first)
    expect(m.waitingEdits()).toEqual([first, second])
  })

  it.each([
    ['nothing changed', {  text: 'before ' }, false],
    ['text', {}, true],
    ['emptied text', { text: '' }, true],
    ['photos', { text: 'before', photos: [] }, true],
    ['time', { text: 'before', time: 5000 }, true],
    ['the time it already had', { text: 'before', time: 1000 }, false],
  ])('%s: kept or not', (_what, over, kept) => {
    m.keepEdit(edit(over))
    expect(m.hasEdit('e1')).toBe(kept)
    expect(saved.size).toBe(kept ? 1 : 0)
  })

  it('typing back what was there, saving or canceling leaves nothing behind', () => {
    m.keepEdit(edit())
    m.keepEdit(edit({ text: 'before' }))
    expect(saved.size).toBe(0)
    m.keepEdit(edit())
    m.dropEdit('e1')
    expect(saved.size).toBe(0)
    expect(m.waitingEdits()).toEqual([])
  })

  it('an edit is not listed as waiting while its box is on screen', () => {
    const told = vi.fn()
    m.subscribe(told)
    const close = m.markOpen('e1')
    m.keepEdit(edit())
    const before = m.waitingEdits()
    expect(before).toEqual([])
    m.keepEdit(edit({ text: 'after, more' }))
    expect(m.waitingEdits()).toBe(before) // the same list: useSyncExternalStore must not see a change per key press
    close()
    expect(m.waitingEdits().map((e) => e.text)).toEqual(['after, more'])
    expect(told).toHaveBeenCalled()
  })

  it('a second window adds to the saved edits instead of replacing them', async () => {
    const first = m
    first.waitingEdits() // read when it opened
    await restart()
    m.keepEdit(edit({ base: { ...base, id: 'e2' } }))
    first.keepEdit(edit())
    await restart()
    expect(m.waitingEdits().map((e) => e.base.id).sort()).toEqual(['e1', 'e2'])
  })

  it('a photo that was ready only after the box left the screen is added', () => {
    m.keepEdit(edit())
    m.addLatePhotos(base, [A, B])
    expect(m.readEdit('e1')).toEqual(edit({ photos: [A, B] }))
    m.dropEdit('e1')
    m.addLatePhotos(base, [B]) // the photo was the only change
    expect(m.readEdit('e1')).toEqual(edit({ text: 'before', photos: [A, B] }))
  })

  it('still works while the app is open when localStorage is blocked or full', () => {
    vi.stubGlobal('localStorage', { getItem() { throw new Error('blocked') }, setItem() { throw new Error('full') }, removeItem() { throw new Error('blocked') } })
    m.keepEdit(edit())
    m.keepEdit(edit({ base: { ...base, id: 'e2' } }))
    expect(m.waitingEdits().map((e) => e.base.id)).toEqual(['e1', 'e2'])
  })

  it.each(['not json', 'null', '{}', '[null, 5, {"text":"x"}, {"base":{"id":"e1"},"text":"x"}]'])('ignores a damaged value: %s', async (value) => {
    saved.set('openEdits', value)
    await restart()
    expect(m.waitingEdits()).toEqual([])
  })

  it('counts its photos as in use, and "Start over" on this device forgets it, like the unsaved new entry', async () => {
    const { clearDraft, draftPhotoHashes } = await import('./draft')
    m.keepEdit(edit({ photos: [B] }))
    expect(draftPhotoHashes()).toEqual(new Set([B.hash]))
    clearDraft()
    expect(m.hasEdit('e1')).toBe(false)
    expect(saved.size).toBe(0)
  })

  it('another window sees at once what this one keeps or forgets, and an edit it could not save is not lost by that', async () => {
    const page = new EventTarget()
    vi.stubGlobal('window', page)
    await restart()
    const told = () => page.dispatchEvent(Object.assign(new Event('storage'), { key: 'openEdits' }))
    expect(m.waitingEdits()).toEqual([])
    saved.set('openEdits', JSON.stringify([edit()])) // written by the other window
    told()
    expect(m.waitingEdits()).toEqual([edit()])
    saved.delete('openEdits')
    told()
    expect(m.waitingEdits()).toEqual([])
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('full') }, removeItem: () => {} })
    m.keepEdit(edit())
    told()
    expect(m.waitingEdits()).toEqual([edit()])
  })
})
