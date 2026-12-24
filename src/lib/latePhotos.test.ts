import { describe, expect, it } from 'vitest'
import { lateNote, latePhotos, noteMissing, removeQuestion } from './latePhotos'

const DAY = 24 * 3_600_000

describe('photos that do not arrive', () => {
  it('remembers since when each photo is missing, and forgets the ones that arrived', () => {
    expect(noteMissing({}, ['a', 'b'], 100, false)).toEqual({ a: 100, b: 100 })
    expect(noteMissing({ a: 100, b: 100 }, ['b', 'c'], 200, false)).toEqual({ b: 100, c: 200 })
  })

  it('forgets nothing when some photos could not be checked: a bad connection must not start the count again', () => {
    expect(noteMissing({ a: 100, b: 100 }, ['b'], 200, true)).toEqual({ a: 100, b: 100 })
  })

  it('calls a photo late after three days, only while it is missing', () => {
    const since = { a: 0, b: DAY, gone: 0 }
    expect(latePhotos(since, ['a', 'b'], 3 * DAY - 1)).toEqual([])
    expect(latePhotos(since, ['a', 'b'], 3 * DAY)).toEqual(['a'])
    expect(latePhotos(since, ['a', 'b'], 4 * DAY)).toEqual(['a', 'b'])
  })

  it('asks before removing a photo, and does not say the file is kept when it never arrived', () => {
    expect(removeQuestion(true)).toMatch(/is kept/)
    expect(removeQuestion(false)).toMatch(/won’t be sent any more/)
    expect(removeQuestion(false)).not.toMatch(/is kept/)
  })

  it('words the note in Settings for one, some and all of them', () => {
    expect(lateNote(1, 1)).toMatch(/^Missing for 3 days or more: .* added it and .* the photo may be lost\.$/)
    expect(lateNote(1, 4)).toMatch(/^1 of them missing for .* added it and .* the photo may be lost\.$/)
    expect(lateNote(2, 2)).toMatch(/^Missing for .* added them and .* they may be lost\.$/)
  })
})
