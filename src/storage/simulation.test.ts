import { afterEach, expect, test, vi } from 'vitest'
import { seeds, simulate } from './simulate'

const HOME_ZONE = process.env.TZ
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  process.env.TZ = HOME_ZONE
})

const RUNS = seeds(40)
const seen: Record<string, number> = {}

test.each(RUNS)('devices agree and nothing is lost (seed %i)', async (seed) => {
  for (const [what, n] of Object.entries((await simulate(seed)).seen)) seen[what] = (seen[what] ?? 0) + n
})

// A check is worth nothing when what it is about never happens.
test.runIf(RUNS.length >= 40)('the runs really get into the rare situations', () => {
  const wanted = [
    'deleted for good', 'disk full', 'edited by hand', 'edited entry was gone', 'erased photo checked', 'erased while stopped', 'full photo dropped', 'moved to another day',
    'newer version was shown', 'older app data put back', 'older version brought back', 'photo checked', 'photo file removed by hand', 'photos sent again', 'something during a sync',
    'start over followed by everybody', 'started over', 'two edits with one stamp', 'waited for a start-over',
  ]
  expect(wanted.filter((what) => !seen[what]), 'these never happened').toEqual([])
})

test('one seed is always the same run', async () => {
  const { trace } = await simulate(7)
  vi.restoreAllMocks()
  expect((await simulate(7)).trace).toBe(trace)
})
