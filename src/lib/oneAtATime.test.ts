import { describe, expect, it } from 'vitest'
import { oneAtATime } from './oneAtATime'

/** A task that waits until `finish` is called. */
function gate() {
  let finish!: () => void
  const done = new Promise<void>((r) => (finish = r))
  return { done, finish }
}

describe('oneAtATime', () => {
  it('ignores a second call while the first is still running (a double Save adds one entry)', async () => {
    const once = oneAtATime()
    const g = gate()
    let runs = 0
    const task = async () => { runs++; await g.done; return 'saved' }
    const first = once(task)
    const second = once(task)
    expect(runs).toBe(1)
    g.finish()
    expect(await first).toBe('saved')
    expect(await second).toBeUndefined()
    expect(runs).toBe(1)
  })
  it('runs again once the first has finished', async () => {
    const once = oneAtATime()
    let runs = 0
    await once(async () => { runs++ })
    await once(async () => { runs++ })
    expect(runs).toBe(2)
  })
  it('is free again after a task that throws', async () => {
    const once = oneAtATime()
    await expect(once(async () => { throw new Error('disk full') })).rejects.toThrow('disk full')
    expect(await once(async () => 'ok')).toBe('ok')
  })
})
