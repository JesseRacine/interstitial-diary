import { describe, expect, it } from 'vitest'
import { DropboxError } from './backends/dropbox-store'
import { RequestTimeoutError } from './backends/timeout'
import type { StorageState } from './manager'
import { problemKind, problemText, statusText, typingTrouble } from './statusText'

const state = (patch: Partial<StorageState>): StorageState => ({
  backendId: 'dropbox', label: 'Dropbox', status: 'ok', message: null, problem: null, lastSync: null, lastReport: null, pending: 0,
  imagesWaiting: 0, imagesFailed: 0, imageError: null, restored: true, signInError: null, startedOverAt: null, startOverBrokeOff: false, activity: null, clockOff: null,
  ...patch,
})

describe('problemKind: why a sync failed', () => {
  it.each([
    ['the browser says it is offline', new Error('anything'), false, 'offline'],
    ['a request that never got out (Chrome)', new TypeError('Failed to fetch'), true, 'offline'],
    ['a request that never got out (Firefox)', new TypeError('NetworkError when attempting to fetch resource.'), true, 'offline'],
    ['a request that never got out (Safari)', new TypeError('Load failed'), true, 'offline'],
    ['a full Dropbox', new DropboxError(409, 'path/insufficient_space/..', 'save a file'), true, 'full'],
    ['a full disk or browser store', new DOMException('no room', 'QuotaExceededError'), true, 'full'],
    ['a storage that stopped answering', new RequestTimeoutError('Dropbox', 45_000), true, 'slow'],
    ['another Dropbox error', new DropboxError(500, '', 'save a file'), true, 'other'],
    ['a programming error is not "no connection"', new TypeError('x is not a function'), true, 'other'],
    ['something thrown that is no error', 'boom', true, 'other'],
  ] as const)('%s', (_what, e, online, kind) => {
    expect(problemKind(e, online)).toBe(kind)
  })
})

describe('statusText: the pill', () => {
  it.each([
    [{ problem: 'offline' }, 'No connection'],
    [{ problem: 'full' }, 'Dropbox is full'],
    [{ problem: 'full', label: null }, 'Storage is full'],
    [{ problem: 'slow' }, 'Dropbox isn’t answering'],
    [{ problem: 'other' }, 'Problem saving'],
    [{ problem: null }, 'Problem saving'],
  ] as const)('a failed sync says why: %o', (patch, text) => {
    expect(statusText(state({ status: 'error', message: 'x', ...patch }))).toBe(text)
    expect(problemText(state({ status: 'error', message: 'x', ...patch }))).toBe(text)
  })

  it('keeps counting what is waiting while there is a problem', () => {
    expect(statusText(state({ status: 'error', problem: 'offline', pending: 3 }))).toBe('No connection · 3 changes waiting')
    expect(statusText(state({ status: 'error', problem: 'full', pending: 1, imagesWaiting: 1, imagesFailed: 1 })))
      .toBe('Dropbox is full · 1 change waiting · 2 photos waiting')
    expect(statusText(state({ status: 'error', problem: 'other', imagesWaiting: 1 }))).toBe('Problem saving · 1 photo waiting')
  })

  it('while another device is starting over it says so, and counts what waits', () => {
    expect(statusText(state({ status: 'waiting' }))).toBe('Another device is starting over')
    expect(statusText(state({ status: 'waiting', pending: 3 }))).toBe('Another device is starting over · 3 changes waiting')
  })

  it('says the same as before when nothing is wrong', () => {
    expect(statusText(state({ pending: 2, imagesWaiting: 1 }))).toBe('2 changes waiting · 1 photo waiting')
    expect(statusText(state({ lastSync: null }))).toBe('Saved never')
    expect(statusText(state({ status: 'syncing' }))).toBe('Checking…')
    expect(statusText(state({ status: 'syncing', pending: 1 }))).toBe('Saving…')
    expect(statusText(state({ status: 'needs-permission' }))).toBe('Access needed')
    expect(statusText(state({ status: 'off', backendId: null }))).toBe('Not saved to files')
  })
})

describe('typingTrouble: what the thin bar shows while the phone keyboard is up', () => {
  it('nothing while saving works, is running, or no storage is chosen', () => {
    for (const status of ['ok', 'syncing', 'off', 'waiting'] as const) expect(typingTrouble(state({ status, pending: 5 }), true)).toBeNull()
  })

  it('the reason of a failed sync, without the counts (the bar is narrow); a tap opens Settings', () => {
    expect(typingTrouble(state({ status: 'error', problem: 'offline', pending: 3 }), true)).toEqual({ text: 'No connection', action: 'settings' })
    expect(typingTrouble(state({ status: 'error', problem: null }), true)).toEqual({ text: 'Problem saving', action: 'settings' })
  })

  it('lost access: nothing retries by itself, so it says what to do and a tap does it', () => {
    expect(typingTrouble(state({ status: 'needs-permission' }), true)).toEqual({ text: 'Sign in to Dropbox again', action: 'reconnect' })
    expect(typingTrouble(state({ status: 'needs-permission', backendId: 'folder', label: 'Journal' }), false))
      .toEqual({ text: 'Reconnect folder', action: 'reconnect' })
  })
})
