import { describe, expect, it } from 'vitest'
import { behindSince, behindText } from './behind'

const HOUR = 3_600_000
const NOW = Date.UTC(2026, 11, 23, 12)
const s = { backendId: 'dropbox', insideBrowser: false, lastSync: NOW - 25 * HOUR }

describe('whether this device may show old text', () => {
  it.each<[string, Partial<typeof s> | { backendId: null } | { lastSync: null }, boolean]>([
    ['last synced more than a day ago', {}, true],
    ['last synced less than a day ago', { lastSync: NOW - 23 * HOUR }, false],
    ['no storage chosen', { backendId: null }, false],
    ['never synced, or not known', { lastSync: null }, false],
    ['the files are inside this browser: no other device writes there', { insideBrowser: true }, false],
  ])('%s', (_what, change, behind) => {
    expect(behindSince({ ...s, ...change }, NOW)).toBe(behind ? s.lastSync : null)
  })

  it('says since when', () => {
    expect(behindText(Date.UTC(2026, 11, 2, 9))).toMatch(/^This device hasn’t synced since Wed, Dec 2, 2026\./)
  })
})
