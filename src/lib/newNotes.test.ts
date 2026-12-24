import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let saved: Map<string, string>
let n: typeof import('./newNotes')
let edits: typeof import('./openEdits')

/** Fresh modules with the same localStorage: what a restart sees. */
async function restart() {
  vi.resetModules()
  n = await import('./newNotes')
  edits = await import('./openEdits')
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

describe('a new note that was not saved', () => {
  it('comes back after a restart, one per person or place, and is listed as waiting', async () => {
    n.keepNewNote('@sam', 'allergic to\nshellfish')
    n.keepNewNote('~blue_door', 'closed on Mondays')
    await restart()
    expect(n.readNewNote('@sam')).toBe('allergic to\nshellfish')
    expect(n.readNewNote('~blue_door')).toBe('closed on Mondays')
    expect(n.readNewNote('@kim')).toBe('')
    expect(edits.waitingEdits().map(n.isNewNote)).toEqual([true, true])
    expect(n.isNewNote({ base: { id: 'e1', text: '=@sam x', createdAt: 1 } })).toBe(false)
  })

  it('leaves nothing behind once it is emptied, saved or canceled', () => {
    n.keepNewNote('@sam', 'x')
    n.keepNewNote('@sam', '  ')
    expect(saved.size).toBe(0)
    n.keepNewNote('@sam', 'x')
    n.dropNewNote('@sam')
    expect(saved.size).toBe(0)
  })

  it('follows a rename, also when another name is mentioned in it', async () => {
    const { renameTag } = await import('./db')
    n.keepNewNote('@sam', 'married to @kim')
    n.keepNewNote('~cafe', 'nice')
    await renameTag('@kim', '@kim_lee')
    await renameTag('@sam', '@sam_jones')
    await renameTag('~cafe', '$cafe')
    expect(n.readNewNote('@sam')).toBe('')
    expect(n.readNewNote('@sam_jones')).toBe('married to @kim_lee')
    expect(n.readNewNote('$cafe')).toBe('nice')
    expect(edits.waitingEdits()).toHaveLength(2)
  })

  it('follows a rename while its box is on screen ("Make this a restaurant" is on the same page)', async () => {
    const { renameTag } = await import('./db')
    edits.markOpen(n.newNoteId('~cafe'))
    n.keepNewNote('~cafe', 'nice')
    await renameTag('~cafe', '$cafe')
    expect(n.readNewNote('$cafe')).toBe('nice')
  })

  it('a merge keeps both texts', async () => {
    const { renameTag } = await import('./db')
    n.keepNewNote('@sam', 'from sam')
    n.keepNewNote('@samuel', 'from samuel')
    await renameTag('@samuel', '@sam')
    expect(n.readNewNote('@sam')).toBe('from sam\nfrom samuel')
    expect(edits.waitingEdits()).toHaveLength(1)
  })

  it('a rename leaves an unfinished edit of an existing note alone: its save has to notice the new text', async () => {
    const { renameTag } = await import('./db')
    const edit = { base: { id: 'e1', text: '=@sam a', createdAt: 1, images: [] }, text: '=@sam b', photos: [], time: null }
    edits.keepEdit(edit)
    await renameTag('@sam', '@kim')
    expect(edits.readEdit('e1')).toEqual(edit)
  })
})
