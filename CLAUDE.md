# Interstitial Diary: short timestamped notes between tasks

A journal of short freeform entries with `#tags`, `@people`, `~places`, `$restaurants`, strong search, photos, and Markdown day
files as the durable copy. Windows and Android: an installable PWA (this repo, live at
https://jesseracine.github.io/interstitial-diary/) plus Tauri native apps in a second repo, `~/projects/interstitial-diary-app`
(built only in GitHub Actions; read its `README.md` first).
Stack: Vite + React 19 + TypeScript, Dexie (IndexedDB), MiniSearch, `react-virtuoso`, `fflate`, Vitest + `fake-indexeddb`, oxlint, `vite-plugin-pwa`.

## Read first
- `PROGRESS.md`: where things stand, what is next, what the user must still check. Start here every session, update it at the end.
- `DESIGN.md`: the contract (data model, file format, sync rules, storage modules, search syntax, photos, data safety).
- `docs/DECISIONS.md` before reopening a choice; `docs/SPEC.md` for scope; `docs/CODE-MAP.md` to find where something lives.
- Open only when needed: `docs/PUSHING.md` (before any push or app build), `docs/TESTING-IN-PANE.md` (before checking in the
  Browser pane), `docs/HISTORY.md` (look things up, don't read it whole), `docs/CLOUD-STORAGE.md`, `docs/LIMITS-AND-IDEAS.md`,
  the `*-plan.md` files at the root (one per feature).
- Rules for some files load by themselves from `.claude/rules/`: `data-safety`, `ui`, `tags-and-search`, `testing`.

## Commands
Node, npm and git exist **only in WSL**; ask before installing anything on Windows. Run from PowerShell through an interactive shell:
`wsl -d Ubuntu -- bash -ic "cd ~/projects/interstitial-diary && npm test"`
- Test: `npm test` (one file: `npx vitest run src/storage/cleanup.test.ts`); type check: `npx tsc -b`
- Sync simulation, many random runs (about a minute; after changes to sync or photos): `npm run simulate`
- Lint: `npm run lint </dev/null` (4 old warnings, 0 errors: add no new warnings); build: `npm run build`
- Dev server: `preview_start` name `interstitial-dev` (5173); production build `interstitial-preview` (4173)
- Before every commit run tests, `npx tsc -b` and lint. A `.githooks/pre-commit` spelling check is on (`git config core.hooksPath .githooks`).

## Never break these
1. **Sync, merge, file-format and photo code can lose journal entries:** a failing-then-passing test for every change (`.claude/rules/data-safety.md`).
2. **The Markdown file format is a public contract:** older files must keep parsing. New storage = a new module in `storage/backends/`.
3. **This repo is public:** no personal email, machine paths, secrets or tokens in any file; commits use the repo's noreply identity.
4. **Ask the user before every push** (it publishes and redeploys), then follow `docs/PUSHING.md`.
5. **Raise `BUILD_NUMBER` in `src/build.ts` by 1 before every push to `main`** and tell the user the number.
6. **One plan step per turn:** implement, add tests, run test/tsc/lint, check it in the pane if it shows in the UI, commit,
   update PROGRESS.md and the feature's plan file, then ask before the next step.
7. Anything only wrong at the user's real folder, on a second device or inside the native apps is **not verified** until the user says so; write that in PROGRESS.md.
8. Docs are part of the work: when behavior changes, update DESIGN.md, `docs/CODE-MAP.md`, the Manual (`ManualCard.tsx`) and PROGRESS.md.
9. **Never connect Dropbox on localhost** (it shares the real app's Dropbox folder). Test on `http://127.0.0.1:5173`, never seed data into `localhost:5173`.

## Gotchas
- `$` and quotes in `wsl ... bash -ic "..."` get mangled by PowerShell: for anything non-trivial write a script file and run
  `wsl -d Ubuntu -- bash /mnt/c/.../script.sh` (`source ~/.nvm/nvm.sh` first; from Git Bash also `export MSYS_NO_PATHCONV=1`, or pipe the script to `bash -s`). PowerShell has no `head` or `<` redirects.
- Don't glob the repo root or `node_modules` (12,000+ files); glob `src/`.
- Port 5173 may be held by another session's server (same repo): open `http://127.0.0.1:5173` with `preview_start {url}`.
- Third-party facts (API limits, sign-in flows, versions) come from the vendor's own docs (public pages, Browser pane), not memory;
  note what was read and when in PROGRESS.md.

## Working with the user
Explain plainly, recommend one option, be honest about what was verified (tests vs pane vs the real device). They are not a
developer by background: avoid jargon, list what they must do themselves in short numbered steps. Anything outward-facing
(pushes, repos, accounts, installs, publishing) needs their yes first; sign-ins and secrets are theirs, Claude only ever gets public identifiers.
