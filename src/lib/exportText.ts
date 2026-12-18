import { strToU8, zipSync } from 'fflate'
import { setMeta } from './db'
import { META_LAST_BACKUP } from './dataSafety'
import { type Entry, dayKey, homeDay } from './entry'
import { dayFilePath, serializeDay } from './markdown'
import { browserSaveEnv, saveZipBytes } from './saveFile'

export const today = () => dayKey(Date.now()) // local date (toISOString would give tomorrow's date in the evening west of UTC)

/**
 * Text only: small, so built in memory. Used by Export and as the backup offered before "Start over". True when a file
 * was saved (a plain browser download counts, as it can't be checked), false when a Save dialog was canceled; throws when
 * saving failed. The backup reminder's date is set only when it is true.
 */
export async function exportText(entries: Entry[]): Promise<boolean> {
  const days = [...new Set(entries.map(homeDay))].sort() // the file each entry lives in, as in the storage folder
  const files: Record<string, Uint8Array> = {}
  for (const d of days) files[`InterstitialDiary/${dayFilePath(d)}`] = strToU8(serializeDay(d, entries))
  const saved = await saveZipBytes(zipSync(files), `interstitial-diary-${today()}.zip`, browserSaveEnv())
  if (saved) void setMeta(META_LAST_BACKUP, Date.now()) // for the backup reminder
  return saved
}
