import { useMemo, useState, useSyncExternalStore } from 'react'
import { type Entry, MONTH_NAMES, dayKey, shortDayLabel } from '../lib/entry'
import { displayName, tagKindOf, tagToken } from '../lib/tagKinds'
import { type SearchIndex, type TagStat, runSearch } from '../search/engine'
import { parseQuery } from '../search/query'
import { newNoteId } from '../lib/newNotes'
import { type Note, canHaveNotes } from '../lib/notes'
import { hasEdit, subscribe } from '../lib/openEdits'
import { EntryItem } from './EntryItem'
import { NotesSection } from './NotesSection'
import { Histogram } from './Results'

const PAGE = 100

/** "2026-03" gives "March 2026"; "2026" stays "2026". */
const monthLabel = (m: string) => (m.length === 4 ? m : `${MONTH_NAMES[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`)

/**
 * Everything about one person or place: how often and when they appear, and their entries, newest first.
 * Clicking a bar of the chart shows only that month; clicking it again shows all.
 */
export function TagPage({ tag, stat, entries, notes, index, backLabel, onBack, onSearch, onOpenDay, onOpenImage, onMoveKind }: {
  tag: string // stored key, e.g. `@sarah_jones`
  stat: TagStat | undefined // undefined once no entry has it any more (renamed, merged or deleted while open)
  entries: Entry[] // journal entries only: notes are shown apart, at the top
  notes: Note[] // this person's or place's notes, newest first
  index: SearchIndex
  backLabel: string
  onBack: () => void
  onSearch: (tag: string) => void
  onOpenDay: (e: Entry) => void
  onOpenImage: (e: Pick<Entry, 'id'>, index: number) => void
  onMoveKind?: { label: string; run: () => void } // a place's or restaurant's page only: "Make this a restaurant" / "a place" (TagsView asks first)
}) {
  const kind = tagKindOf(tag)
  const unsavedNote = useSyncExternalStore(subscribe, () => hasEdit(newNoteId(tag))) // reachable even when no entry has the tag any more
  const [month, setMonth] = useState<string | null>(null)
  const [limit, setLimit] = useState(PAGE)
  const hits = useMemo(() => runSearch(parseQuery(tagToken(tag)), entries, index, 'newest'), [tag, entries, index])
  const shown = useMemo(() => (month ? hits.filter((h) => h.entry.day.startsWith(month)) : hits), [hits, month])

  return (
    <section className="tag-page" data-kind={kind.id}>
      <button type="button" className="ghost back" onClick={onBack}>← {backLabel}</button>
      <h2><span aria-hidden="true">{kind.icon}</span> {displayName(tag)}</h2>
      {stat && (
        <p className="summary">
          {stat.count} {stat.count === 1 ? 'entry' : 'entries'}
          {stat.count > 0 && <> · first {shortDayLabel(dayKey(stat.first))} · last {shortDayLabel(dayKey(stat.last))}</>}
          {notes.length > 0 && <> · {notes.length} {notes.length === 1 ? 'note' : 'notes'}</>}
          <span className="muted"> · written as {tagToken(tag)}</span>
        </p>
      )}
      {(stat || unsavedNote) && canHaveNotes(tag) && <NotesSection tag={tag} notes={notes} onTag={onSearch} onOpenImage={(id, i) => onOpenImage({ id }, i)} />}
      {stat ? (
        <>
          <div className="tag-page-actions">
            <button type="button" onClick={() => onSearch(tag)}>Search these entries</button>
            {onMoveKind && <button type="button" onClick={onMoveKind.run}>Make this a {onMoveKind.label}</button>}
          </div>
          <Histogram hits={hits} onPick={(t) => { setMonth((m) => (m === t.slice(3) ? null : t.slice(3))); setLimit(PAGE) }} />
          {month && (
            <p className="muted">
              Showing {monthLabel(month)} ({shown.length}). <button type="button" className="link" onClick={() => setMonth(null)}>Show all</button>
            </p>
          )}
          <div className="timeline">
            {shown.slice(0, limit).map((h) => (
              <EntryItem key={h.entry.id} entry={h.entry} showDate onTag={onSearch} onOpenDay={onOpenDay} onOpenImage={onOpenImage} />
            ))}
            {shown.length > limit && (
              <button type="button" className="more" onClick={() => setLimit(limit + PAGE)}>Show more ({shown.length - limit} left)</button>
            )}
          </div>
        </>
      ) : (
        <p className="empty">No entries mention {displayName(tag)} any more.</p>
      )}
    </section>
  )
}
