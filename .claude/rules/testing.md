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
- Tests run with `TZ=UTC`. Keep the suite lean: prefer table rows to many one-line tests; never trim the ones guarding entries and photos.
- For anything that deletes or merges data, mutation-check the key test (see `data-safety.md`).
