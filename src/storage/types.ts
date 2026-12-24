import type { Entry } from '../lib/entry'

/*
 * Storage is modular. A storage module (local folder, browser files, Dropbox, ...)
 * only has to move files around; it knows nothing about entries or merging.
 * The shared sync engine (sync.ts) does the rest, so every module behaves the same.
 */

export interface StoredFile {
  path: string // relative, '/'-separated, e.g. "2026/2026-11-08.md"
  rev: string // changes whenever the file's content changes (mtime+size, hash, etag...)
}

export interface FileStore {
  list(): Promise<StoredFile[]> // the diary's text files (day files + tombstones), recursively; never images
  read(path: string): Promise<string | null> // null if missing
  write(path: string, content: string): Promise<string> // creates folders as needed; returns the new rev
  remove(path: string): Promise<void>

  /*
   * Binary files (images). Optional: a module without them simply doesn't sync images.
   * Image files are named by their content and never change, so writeBlob never overwrites: if the file exists with
   * the same size it does nothing; with a different size it throws BlobCollisionError and leaves the file alone.
   */
  readBlob?(path: string): Promise<Blob | null>
  writeBlob?(path: string, blob: Blob): Promise<void>
  hasBlob?(path: string): Promise<{ size: number } | null>
  /**
   * Delete one image file; a missing file is not an error. Only ever called by storage/cleanup.ts: for photos of deleted
   * entries the user chose to remove, and for photos of entries erased for good on any device. Optional: without it
   * storage is left alone.
   */
  removeBlob?(path: string): Promise<void>
  /**
   * Delete everything this app keeps in the storage: the year folders (day files and photos), `.meta` and `.thumbs`.
   * Anything else in the storage is left alone. Only "Start over" (storage/startOver.ts) calls it, after the user
   * confirmed. Optional: without it, Start over refuses to run for this storage.
   */
  removeAll?(): Promise<void>
  /**
   * A cheap way to ask "has anything changed?", so a check that finds nothing new costs one request instead of a full
   * listing. Optional: a module without it is simply checked in full every time, and nothing else changes. It may only
   * ever save work, never decide what the work does: when unsure, both answers lean toward doing the full sync.
   */
  changes?: ChangeCheck
  /**
   * How far this device's clock is ahead of the storage's own (ms, negative = behind), as last seen when a file was
   * written; null when not known. Must never report a slow request as a wrong clock. Only used to warn (lib/clockCheck.ts):
   * it never changes a stamp or who wins. Optional: a folder has no clock of its own.
   */
  clockOff?(): number | null
}

export interface ChangeCheck {
  /**
   * A bookmark of the storage's state now. Take it BEFORE a sync reads anything, so changes made while the sync runs
   * show up at the next check. null when it can't be had (then the next check is a full sync). Never throws.
   */
  bookmark(): Promise<string | null>
  /** Whether anything changed since the bookmark. true when it can't tell (expired bookmark, network error). Never throws. */
  changedSince(bookmark: string): Promise<boolean>
}

/** The folders `removeAll` deletes (top level of the storage). */
export const isAppFolder = (name: string) => /^\d{4}$/.test(name) || name === '.meta' || name === '.thumbs'

export type BlobStore = FileStore & Required<Pick<FileStore, 'readBlob' | 'writeBlob' | 'hasBlob'>>

export const supportsBlobs = (s: FileStore): s is BlobStore => !!(s.readBlob && s.writeBlob && s.hasBlob)

export type RemovableBlobStore = BlobStore & Required<Pick<FileStore, 'removeBlob'>>
export const supportsBlobRemoval = (s: FileStore): s is RemovableBlobStore => supportsBlobs(s) && !!s.removeBlob

export class BlobCollisionError extends Error {
  /** Size of the file that is there. */
  readonly existing: number
  constructor(path: string, existing: number, incoming: number) {
    super(`${path} already exists with different content (${existing} bytes, new file ${incoming} bytes); left as it was`)
    this.name = 'BlobCollisionError'
    this.existing = existing
  }
}

/** Result of opening a module from its saved config. */
export type OpenResult = { ok: true; store: FileStore; label: string } | { ok: false; reason: 'needs-permission' | 'unavailable'; message?: string }

/** Describes one storage module. Register new ones in backends/index.ts. */
export interface StorageBackend<Config = unknown> {
  id: string
  name: string
  description: string
  /**
   * True when its files live in the same browser storage as the app's database, so they are not a separate copy.
   * Then photos are never dropped from this device to save space.
   */
  insideBrowser?: boolean
  /** null if usable here, otherwise a short reason why not. */
  unsupportedReason(): string | null
  /**
   * Interactive first-time setup (runs inside a click handler). A module that signs in on another site (OAuth) sends
   * the browser there instead and never resolves; the setup is then finished by `resumeSetup` when the page loads again.
   */
  setup(): Promise<{ config: Config; store: FileStore; label: string }>
  /**
   * Only for modules whose setup leaves the page: finish it from the URL the sign-in site sent the browser back to.
   * Called at startup (see storage/resume.ts) only when a sign-in for this module was started.
   */
  resumeSetup?(href: string): Promise<{ config: Config; store: FileStore; label: string }>
  /**
   * Only for modules with accounts: a stable id of the account a saved config belongs to, null when it is not known.
   * The manager compares it at a new sign-in, so another account is never filled with this journal without asking.
   */
  accountOf?(config: Config): string | null
  /** Reopen from saved config. With interactive=true it may prompt (e.g. re-grant folder access). */
  open(config: Config, interactive: boolean): Promise<OpenResult>
}

/** What the sync engine needs from the local database. */
export interface LocalStore {
  snapshot(): Promise<Entry[]> // all entries, including deleted ones
  /**
   * Save the given entries, but skip any whose local copy changed since the snapshot
   * (its updatedAt no longer matches `base`), so edits made mid-sync are never overwritten.
   * Returns the ids it skipped.
   */
  apply(updates: Entry[], base: Map<string, number>): Promise<string[]>
  /** Every photo that must go when these entries are erased for good, also of old versions and ones taken out before (lib/db.ts). */
  withEveryPhoto(entries: Entry[]): Promise<Entry[]>
}

export interface SyncState {
  revs: Record<string, string> // path -> rev as of the last successful sync
}

export interface SyncReport {
  read: number
  written: number
  removed: number
  updatedLocally: number
}
