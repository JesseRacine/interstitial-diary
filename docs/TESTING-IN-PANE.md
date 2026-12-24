# Checking the app in Claude's Browser pane

_Moved out of `CLAUDE.md` on 2026-11-30. Open it before checking a change in the pane or driving the app from a script._

## Setup

- Dev server: `preview_start` with name `interstitial-dev` (port 5173). **Port 5173 may already be taken** by another session's
  server (it serves the same repo, so edits show up there): if it fails with "port in use", open `http://127.0.0.1:5173` with
  `preview_start {url}`. Production build served (PWA/service worker; the worker does not run in the dev server):
  `interstitial-preview` (4173). Hosted sub-path build: `interstitial-preview-sub` (4174, at `/interstitial-diary/`).
- **Use `http://127.0.0.1:5173`, not `localhost:5173`, for anything with data.** `localhost:5173` may have a storage backend
  connected, which would sync test data into real files. **Never connect Dropbox on localhost** (it shares the real app's
  Dropbox folder; this happened on 2026-11-17). Before asking the user to try localhost, have them check the badge says
  "Only in this browser". Only `localhost:5173` and `127.0.0.1:5173` are registered as Dropbox sign-in return addresses, so
  the preview builds (4173, 4174) cannot sign in.
- The pane can't use Dropbox passkeys, and the folder picker (`showDirectoryPicker`) opens a native dialog it can't drive: the
  user tests those. A stopped dev server makes an already-open localhost tab fail to make photo thumbnails ("Not synced
  yet"): restart it and reload.
- PWA changes can only be checked on a production build (4173). To test offline, stop that server (`preview_stop`) and reload.
  A stale service worker on a port can serve an old build: unregister it or use a fresh origin. Keep `images.worker-*.js` in the
  precache (it is, via `globPatterns` in `vite.config.ts`).

## Quirks

- Screenshots can lag behind the DOM: verify state with `javascript_tool` / `read_page`. The pane only repaints when asked
  (e.g. a screenshot), and the virtualised views (react-virtuoso) measure with ResizeObserver, so right after a reload or a
  jump they can look empty or land on the wrong day until you take a screenshot and wait a moment. That is the pane, not a bug.
- When the pane is hidden, `requestAnimationFrame` never fires: use `setTimeout`. Synthetic `PointerEvent`s need a real pointer
  for `setPointerCapture` (it throws otherwise; the lightbox guards it).
- Vite HMR can load a second copy of a module (`manager.ts?t=...`). When poking the app from the console, import the URL from
  `performance.getEntriesByType('resource')`, or trigger things through the UI.
- Typing too fast after Enter loses text (the save is async): wait a moment between saves.

## Seeding and cleaning up

- Testing photos/sync (on `127.0.0.1:5173` only): connect "Files inside this browser" by importing the manager URL from the
  resource list and calling `connect('browser')`, then **reload** so the app's own copy opens it. Seed rows straight into
  `db.blobs` / `db.thumbs` / `db.entries` (with `dirty: 1`); `makeEntry(text, createdAt, id, images)` takes the id third, so give
  each entry its own. To get files into storage and delete an entry realistically: seed live entries, sync, then call
  `deleteEntry`. Seed `blobs.size` freely: the Settings numbers use that field, not the real byte length.
- **A storage that fails** (used 2026-12-23; a real sync with the folder module, no folder picker): make a throwaway directory
  in the OPFS root (`(await navigator.storage.getDirectory()).getDirectoryHandle('some-test', { create: true })`), save it
  with `setMeta('storage', { backendId: 'folder', config: <that handle>, connectedAt: 1 })`, then `removeEntry` it from the
  root and reload: every sync ends in "Problem saving". Create the directory again and the same handle works. To look long
  out of date, set `lastSync:folder` in `meta`. Afterwards `disconnect()`, delete the `*:folder` keys and the directory.
- **A folder without the folder picker** (used 2026-12-24): set `window.showDirectoryPicker = async () => dir`, with `dir` a throwaway directory in the OPFS
  root, then `connect('folder')`. `directoryStore(dir)` (`backends/fs-store.ts`) plays the other device, e.g. with `eraseStorage` (`startOver.ts`).
- **Dropbox without Dropbox** (used 2026-12-23; `127.0.0.1:5173` only): import `/src/storage/backends/fake-dropbox.ts`, replace
  `window.fetch` so that `*.dropboxapi.com` goes to `fakeDropbox({ now }).fetch` and `oauth2/token` returns
  `{ access_token: fake.token, expires_in: 3600 }`, save `setMeta('storage', { backendId: 'dropbox', config: { refreshToken:
  'fake', accountId: '' }, connectedAt: 2 })` and dispatch `visibilitychange` on `document`. A `now` that is off shows the clock
  notice. **`disconnect()` before any reload**: the replaced `fetch` is gone then, and the fake sign-in would go to the real Dropbox.
  Saving a source file reloads the page too (Vite), so disconnect before editing code.
- **A Dropbox sign-in return without Dropbox** (used 2026-12-23, after the fetch replacement above): make one `fakeDropbox()`
  per account and let `oauth2/token` answer a `code` with `refresh_token` and `account_id` too. Save `oauth:pending`
  (`{ backendId: 'dropbox', state: 's', verifier: 'v', redirectUri, startedAt: Date.now() }`), `history.replaceState` to
  `/?code=A&state=s`, then import `/src/storage/manager.ts?copy=1` (a new number each time) and call its `initStorage()`.
  Question boxes show in the page, but the header shows the app's own copy of the manager, not this one.
- **A version from another device**: call `applySynced([newer entry], new Map([[id, the current updatedAt]]))` from `lib/db.ts`.
- Cleaning up: for a plain journal, `indexedDB.deleteDatabase('interstitial-diary')` then reload worked on 2026-11-30. If the
  pane refuses it: `disconnect()` the module, delete the OPFS entries (`navigator.storage.getDirectory()`), and delete only the
  rows you seeded by exact key (`db.entries/blobs/thumbs.bulkDelete`, `db.meta.delete`). Confirm counts are 0 afterwards.
- Test code that touches the hosted site or a service worker on another origin (e.g. `jesseracine.github.io`): afterwards
  unregister the worker, delete its caches and any database the visit created.
- A long virtualised list: scroll its Virtuoso scroller (`.chat`, `.photos-scroll`) in steps and check row heights and the
  number of rows in the DOM. The total height Virtuoso reports changes while it measures; that is normal.
- To see what the user sees when they can't tell what went wrong: open `http://127.0.0.1:5173/`, let the user sign in to the
  service there themselves, then read the page and call the API from it, printing only result codes and never a token;
  afterwards delete the saved sign-in from that page's database.
