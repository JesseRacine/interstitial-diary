---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
---

# Writing tests

- Tests sit next to the code (`*.test.ts`). Keep logic pure (or behind small interfaces) so it runs in Node: there is no
  `createImageBitmap` or `OffscreenCanvas` there. The repo has no component tests; put the logic in a tested module.
- Storage logic uses `memoryStore` / `memoryLocal` (`storage/memory.ts`), as `sync.test.ts`, `attachments.test.ts` and
  `cleanup.test.ts` do; database code uses `fake-indexeddb` (`lib/db.test.ts`).
- `manager.ts` is a singleton wired to the browser. `storage/manager.test.ts` tests it with a fresh copy per test
  (`vi.resetModules()`, fake-indexeddb, a fake page, mocked modules): copy that approach, and keep real logic in tested modules.
- Web Locks (`storage/turns.ts`) are real in Node and shared by everything in the process, so give each device or restarted app its own with
  `locksOfOneDevice()` (`storage/testLocks.ts`; `load()` in `manager.test.ts` does). Two windows of one device share them. Otherwise one waits for another for ever.
- `storage/simulate.ts` plays several devices at random (wrong clocks, time zones, failing connections, typing during a sync) on the
  real manager and database, and checks that nothing is lost. `npm test` does 40 runs. A failure names its seed: repeat it step by
  step with `SIM_SEED=123 npx vitest run simulation`. First find out whether the app or the simulation's own account is wrong. A new
  thing the person can do to entries or photos belongs in its `act`.
- One more storage request in a sync, or one more random choice in the simulation, turns every seed into another run. To see whether old code fails a
  seed too, give the old code the same extra request and compare the steps. A simulation that hangs with an idle CPU is waiting for itself: a device
  asked to sync in the middle of its own `startOver`, or a sync that nobody waited for and that went on with the next device's locks (`navigator` is
  shared by all of them). `syncNow` returns at once while no storage is open, so after answering a question wait for `storageState().backendId` first.
  To find the seed: run the part in smaller pieces, each with `timeout 45`, then `SIM_SEED`.
  When most parts of `npm run simulate` stop at once, it is probably not a seed: 6,000 runs beside `npm test` did that (2026-12-24, much swap in use).
  Run it alone, 2,000 at a time.
  Another project's tests in WSL slow it down just as much: with those running, 2,000 runs took longer than 110 seconds (81 alone). Look at `uptime` before
  suspecting a hang, and try 100 runs.
- `npm test` runs with `TZ=UTC`, but a plain `npx vitest run` uses the computer's own time zone: put `TZ=UTC` in front. Keep the suite lean: prefer table rows to many one-line tests; never trim the ones guarding entries and photos.
- For anything that deletes or merges data, mutation-check the key test (see `data-safety.md`). When that is done in a copy of the repo
  under `scratch/`, delete the copy before `npm test`: vitest runs the copy's tests too, so its failures and counts get mixed in.
