import { describe, expect, it } from 'vitest'
import { failureText, isDeviceFull } from './failure'

const full = () => new DOMException('The quota has been exceeded.', 'QuotaExceededError')

describe('a message when a save or a delete fails', () => {
  it('says that the device is full, also when the database wrapped the error', () => {
    expect(failureText(full(), 'Not saved')).toBe('Not saved: this device is full. Free some space, then try again.')
    const wrapped = Object.assign(new Error('Transaction aborted'), { name: 'AbortError', inner: full() })
    expect(isDeviceFull(wrapped)).toBe(true)
    expect(failureText(wrapped, 'Not deleted')).toBe('Not deleted: this device is full. Free some space, then try again.')
  })
  it('says any other reason as it came, with one period', () => {
    expect(isDeviceFull(new Error('The database is closed.'))).toBe(false)
    expect(failureText(new Error('The database is closed.'), 'Not saved')).toBe('Not saved: The database is closed.')
    expect(failureText('no reason given', 'Not saved')).toBe('Not saved: no reason given.')
  })
  it('still says something when there is no reason, and does not go round for ever', () => {
    expect(failureText(new Error(''), 'Not saved')).toBe('Not saved. Try again.')
    expect(failureText(undefined, 'Not saved')).toBe('Not saved. Try again.')
    const loop: { name: string; inner?: unknown } = { name: 'AbortError' }
    loop.inner = loop
    expect(isDeviceFull(loop)).toBe(false)
  })
})
