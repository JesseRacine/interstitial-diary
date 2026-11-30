# Pushing, deploying and rebuilding the apps

_Moved out of `CLAUDE.md` on 2026-11-30. Open it before a push or a build._

## Rules (never break)

- **This repo is public** (`origin` = https://github.com/JesseRacine/interstitial-diary). Every push to `main` runs the
  tests and deploys the site. Keep it free of personal data: no machine paths, personal email addresses, keys or tokens.
  Scan before pushing (should show only generic mentions):
  `git grep -n -I -i -E "@gmail|/home/[a-z]|C:.Users|wsl.localhost" -- . ':!package-lock.json'`
- Commits use the GitHub noreply address (the repo's local git identity; `git config user.email` shows it, never use a
  personal address). The commit trailer is the one the session gives you.
- **Ask the user before every push** (it publishes and redeploys). `main` may be ahead of `origin/main` with unpushed docs
  commits: check `git status -sb`. Rewriting pushed history is no longer safe.
- **Build number:** `BUILD_NUMBER` in `src/build.ts` is shown in Settings > About. Raise it by 1 before every push to
  `main` (not for local-only commits) and tell the user the new number. The native apps show the number of the web build they wrap.
- Cloud-storage sign-ins (OAuth): the app key / client id is public, but never commit an app secret, access token or refresh token.
  The user signs in themself (`gh auth login`, Dropbox); Claude never handles a password or token.

## How

- `gh` is at `~/.local/bin/gh` in WSL. In an interactive shell (`bash -ic`) plain `git push origin main` and `gh run list` work. If a
  push asks for a password: `git -c credential.helper= -c "credential.helper=!$HOME/.local/bin/gh auth git-credential" push origin main`.
- A step's commit hash goes into the commit table in `docs/HISTORY.md` in the *next* commit (you can't know it beforehand).
- **Check that a push deployed:** the workflow takes about a minute. From the repo: `~/.local/bin/gh run list --limit 3`, or wait
  with `gh run watch <id> --exit-status` as a background command (no polling). Don't compare the live bundle from the pane
  without first unregistering its service worker and deleting its caches: the worker answers with the old precached files.

## Native apps (second repo `~/projects/interstitial-diary-app`)

A Tauri 2 shell around this repo's build, built **only in GitHub Actions** (no Rust or Android tools locally), from this
repo's pushed `main`. A web change reaches the apps only after a push here and a new build there:
`gh workflow run 'Build apps' --ref main` in the app repo (about 8 minutes), then `gh run download <run id> --dir <an empty
scratch folder>` and copy into the session folder's `builds\`. Run the download from a script file (quoting a `$` or a path
through `wsl ... bash -ic "..."` once made it write into a folder named with a space inside the app repo). The Android job
can fail on a Maven Central 429: `gh run rerun --failed`. Read that repo's `README.md` first. The same rules apply there
(public, noreply identity, ask before every push). The apps run the web app at `https://tauri.localhost/`, so anything that
depends on the page's address (the Dropbox redirect, the service worker, share target) behaves differently there.
