import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { addEntry } from '../lib/db'
import { enterAction, hasCoarsePointer } from '../lib/dom'
import { clockLabel } from '../lib/clock'
import { dayGaps, nextCatchUpTime } from '../lib/catchUp'
import { type CaptureMode, draftKept, onDraftKept, readDraft, withShared, writeDraft } from '../lib/draft'
import { failureText } from '../lib/failure'
import { addDays, dayKey, extractTags, shortDayLabel, timeLabel } from '../lib/entry'
import { useAutoGrow, useCoarsePointer } from '../lib/hooks'
import { oneAtATime } from '../lib/oneAtATime'
import { noteTargetSuggestions, resolveNoteTarget } from '../lib/noteTarget'
import { canHaveNotes, noteText } from '../lib/notes'
import { displayName, tagKindOf, tagLabel, tagToken } from '../lib/tagKinds'
import { parseTrackingTitle, trackingEntryText } from '../lib/tracking'
import type { TagStat } from '../search/engine'
import { AttachButton, DraftChips } from './DraftImages'
import { Suggestions, useTagAutocomplete } from './text'
import { type DraftImages, useImageInput } from './useDraftImages'

function useClock() {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(t)
  }, [])
  return now
}

/** "HH:MM" (what a time field holds) on a day (`2026-11-25`) as a timestamp, or null when it is not a time. */
function timeOn(day: string, hhmm: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm)
  if (!m) return null
  const [y, mo, d] = day.split('-').map(Number)
  return new Date(y, mo - 1, d, Number(m[1]), Number(m[2])).getTime()
}

export function Capture({ photos, tagStats, entries, lastEvent, onSaved, onOpenNotes, inputRef, initialText = '', onPrefilled, writeFor, onWriteForHandled }: {
  /** The draft's photos (held by App: see useEntryDraftImages). */
  photos: DraftImages
  tagStats: TagStat[]
  /** A request to switch the box to a past day (refused for today or later). */
  writeFor?: { day: string; n: number } | null
  /** Called once the box has taken `writeFor`, so the owner can forget it. */
  onWriteForHandled?: () => void
  /** The entries the journal shows (notes left out): the picked past day's times come from these (catch-up-plan.md). */
  entries: { createdAt: number }[]
  /** The last event's title (lib/events.ts lastEventTitle), offered while `!"` is typed. */
  lastEvent?: string
  onSaved: () => void
  /** Open the page of a person or place (the "Open" link after saving a note). */
  onOpenNotes?: (key: string) => void
  inputRef: React.RefObject<HTMLTextAreaElement | null>
  /** Text shared from another app, added below an unsaved draft; only read when the box first appears. */
  initialText?: string
  /** Called once the box has taken `initialText`, so the owner can forget it (coming back later starts empty). */
  onPrefilled?: () => void
}) {
  // What was in the box when it last left the screen, or when the app was closed (lib/draft.ts).
  const [kept] = useState(readDraft)
  const [text, setText] = useState(() => withShared(kept.text, initialText))
  const [caret, setCaret] = useState(text.length)
  const now = useClock()
  const coarse = useCoarsePointer()
  const ac = useTagAutocomplete(text, caret, tagStats, lastEvent)
  // Track mode: the box writes a tracked item (a name, a note, one photo; see lib/tracking.ts) instead of a plain entry.
  // Note mode: the box writes a note on a person or place (a fact with no day, text only; see lib/notes.ts).
  const [mode, setMode] = useState<CaptureMode>(kept.mode)
  const track = mode === 'track'
  const noting = mode === 'note'
  const [name, setName] = useState(kept.name)
  const nameRef = useRef<HTMLInputElement>(null)
  const max = track ? 1 : noting ? 0 : photos.max
  const draft: DraftImages = { ...photos, max, add: (files) => photos.add(files, max) }
  const focus = () => inputRef.current?.focus()
  const input = useImageInput(draft, focus)
  useEffect(() => { if (track) nameRef.current?.focus() }, [track])
  const parsedName = parseTrackingTitle(name)
  const nameError = track && name.trim() && 'error' in parsedName ? parsedName.error : null
  const tooManyPhotos = draft.images.length > 1 // a tracked item keeps one photo: remove the extras before tracking

  // The Note form's "Note about" field (lib/noteTarget.ts).
  const [who, setWho] = useState(kept.who)
  const [whoPicked, setWhoPicked] = useState(!!kept.who) // a suggestion was just taken: hide the list until the field changes
  const [whoSel, setWhoSel] = useState(0)
  const whoRef = useRef<HTMLInputElement>(null)
  const known = useMemo(() => tagStats.filter((t) => canHaveNotes(t.tag)).map((t) => t.tag), [tagStats])
  const target = noting ? resolveNoteTarget(who, known) : null
  const whoKeys = noting && !whoPicked ? noteTargetSuggestions(who, tagStats) : []
  const whoItems = whoKeys.map((k) => tagStats.find((t) => t.tag === k)!).filter(Boolean)
  const whoIndex = Math.min(whoSel, Math.max(0, whoItems.length - 1))
  const [savedNote, setSavedNote] = useState<string | null>(null) // the person or place of the note just saved

  const startNote = () => {
    // A single person or place already in the box is most likely who the note is about.
    const named = extractTags(text).filter(canHaveNotes)
    const prefill = named.length === 1 ? tagToken(named[0]) : ''
    setWho(prefill)
    setWhoPicked(!!prefill)
    setWhoSel(0)
    setSavedNote(null)
    draft.clearNotice()
    setMode('note')
    setTimeout(() => (prefill ? focus() : whoRef.current?.focus()))
  }
  const pickWho = (key: string) => {
    setWho(tagToken(key))
    setWhoPicked(true)
    focus()
  }
  const leaveMode = () => { draft.clearNotice(); setMode('entry'); focus() }

  const pending = useRef<number | null>(text ? text.length : null) // caret at the end of a kept draft or shared text
  useEffect(() => { if (initialText) onPrefilled?.() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (pending.current !== null && inputRef.current) {
      inputRef.current.setSelectionRange(pending.current, pending.current)
      pending.current = null
    }
  })

  const pick = (tag: string) => {
    const r = ac.apply(tag)
    setText(r.text)
    setCaret(r.caret)
    pending.current = r.caret
    inputRef.current?.focus()
  }

  // Text is required, even with photos; wait until every photo is stored. A tracked item needs a name; its note is optional.
  // A note needs who or where it is about, and the fact.
  const noteKey = target && 'key' in target ? target.key : null
  // Catch-up: a picked past day (null = today). Sticky until "Back to today"; kept only along with an unsaved draft, so
  // otherwise reopening starts on Today.
  // A note is a fact with no day, so the switch does not apply to it.
  const [day, setDay] = useState<string | null>(kept.day)
  const [timeStr, setTimeStr] = useState(kept.time)
  const [exact, setExact] = useState<number | null>(kept.exact) // the guess to the millisecond (near midnight); used while the field still shows it
  const [timeError, setTimeError] = useState('')
  const [saveError, setSaveError] = useState('') // the database refused the entry (a full device, mostly)
  const draftIsKept = useSyncExternalStore(onDraftKept, draftKept) // false: what is typed lasts only while the app stays open
  const yesterday = addDays(dayKey(now), -1)
  const catching = day !== null && !noting
  const dayTimes = useMemo(() => (day ? entries.map((e) => e.createdAt).filter((t) => dayKey(t) === day).sort((a, b) => a - b) : []), [entries, day])
  const gaps = useMemo(() => (day ? dayGaps(day, dayTimes) : []), [day, dayTimes])
  const setGuess = (ts: number) => { setExact(ts); setTimeStr(timeLabel(ts)); setTimeError('') }
  const pickDay = (d: string) => {
    if (d > yesterday) return // only past days
    setDay(d)
    setGuess(nextCatchUpTime(d, entries.map((e) => e.createdAt)))
  }
  const backToToday = () => { setDay(null); setTimeError(''); focus() }
  // "Write for this day" from the journal or the calendar: App counts each request, so asking for the same day again still fires.
  // Leaving Note mode first, since a note ignores the switch.
  useEffect(() => {
    if (!writeFor) return
    draft.clearNotice()
    setMode('entry')
    pickDay(writeFor.day)
    setTimeout(focus)
    onWriteForHandled?.() // forget it, so coming back to the journal later does not switch the box again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [writeFor?.n])
  const at = catching && day ? (exact !== null && timeLabel(exact) === timeStr ? exact : timeOn(day, timeStr)) : null

  useEffect(() => { writeDraft({ mode, text, name, who, day, time: timeStr, exact }) }, [mode, text, name, who, day, timeStr, exact])

  const canSave = (track ? !('error' in parsedName) : noting ? !!noteKey && !!text.trim() : !!text.trim()) && !draft.busy && (!catching || at !== null)
  const openGap = (g: { at: number }) => { setGuess(g.at); focus() }

  // The box is cleared only after addEntry finishes, so a second Save meanwhile would still see the text: ignore it.
  const [once] = useState(oneAtATime)
  const save = () => once(saveNow)
  const saveNow = async () => {
    if (!canSave) return
    let saved: { createdAt: number } | null
    setSaveError('')
    try {
      if (track && !('error' in parsedName)) {
        saved = await addEntry(trackingEntryText(parsedName.title, text), draft.refs.slice(0, 1), at ?? undefined)
      } else if (noting && noteKey) {
        saved = await addEntry(noteText(noteKey, text)) // text only: the form takes no photos (max above)
      } else {
        saved = await addEntry(text, draft.refs, at ?? undefined)
      }
    } catch (e) {
      setSaveError(failureText(e, 'Not saved') + ' What you typed is still in the box.') // nothing was saved: keep what was typed
      return
    }
    if (!saved) {
      setTimeError("That time can't be used (it may be in the future). Pick another.") // nothing was saved: keep what was typed
      return
    }
    if (track && !('error' in parsedName)) {
      setMode('entry')
      setName('')
    } else if (noting && noteKey) {
      setMode('entry')
      setWho('')
      setSavedNote(noteKey) // the journal shows nothing new, so say where it went
    }
    if (catching && day) { // keep the order written: the next one follows this one
      setGuess(nextCatchUpTime(day, dayTimes, saved.createdAt))
    }
    // A note unsaved since build 32 or older can have photos, which it can't keep: they stay in the box.
    const left = noting ? draft.refs : []
    writeDraft({ mode: 'entry', text: '', name: '', who: '', photos: left }) // now, not after a render: the box may be gone from the screen already
    setText('')
    setCaret(0)
    draft.reset(left)
    onSaved()
    focus() // stay ready for the next entry (see the Save button's onMouseDown)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const tag = ac.onKey(e)
    if (tag) return pick(tag)
    if (e.defaultPrevented) return
    // A touch screen's keyboard has no Shift+Enter, so there a plain Enter adds a line (see enterAction).
    if (enterAction({ key: e.key, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, isComposing: e.nativeEvent.isComposing }, hasCoarsePointer()) === 'save') {
      e.preventDefault()
      void save()
    }
  }

  useAutoGrow(inputRef, text) // grows with wrapped lines too; capped in index.css (.capture textarea)

  return (
    <form
      className={`capture${input.dragging ? ' dragging' : ''}`}
      onSubmit={(e) => { e.preventDefault(); void save() }}
      {...input.dropHandlers}
    >
      <div className="capture-head">
        <span className="time">{clockLabel(now)}</span>
        <span className="muted">
          {coarse ? 'Enter for a new line · Save button saves' : 'Enter to save · Shift+Enter for a new line'}
          {' '}· # tags · @ people · ~ places · $ restaurants · !"event" · +"item"
        </span>
        <span className="catchup-pick">
          {!day && <button type="button" className="ghost" onClick={() => pickDay(yesterday)} title="Write an entry for yesterday">Yesterday</button>}
          <input type="date" aria-label="Write for another day" title="Write for another day" max={yesterday} autoComplete="off"
            value={day ?? ''} onChange={(e) => { if (e.target.value) pickDay(e.target.value) }} />
        </span>
      </div>
      {catching && day && (
        <div className="catchup-bar" role="status">
          <div className="catchup-line">
            <span>Writing for <strong>{shortDayLabel(day)}</strong> · <button type="button" className="link" onClick={backToToday}>Back to today</button></span>
            <label className="catchup-time">At <input type="time" value={timeStr} autoComplete="off" aria-invalid={at === null}
              onChange={(e) => { setTimeStr(e.target.value); setTimeError('') }} /></label>
          </div>
          {dayTimes.length > 0 && (
            <div className="catchup-gaps" aria-label="Times already used that day">
              {dayTimes.map((t, i) => {
                const gap = gaps.find((g) => g.before === t && g.after === dayTimes[i - 1])
                const last = i === dayTimes.length - 1 ? gaps.find((g) => g.after === t && g.before === undefined) : undefined
                return (
                  <span key={i} className="catchup-slot">
                    {gap && <button type="button" className={`ghost${at === gap.at ? ' on' : ''}`} onClick={() => openGap(gap)} title={`Write at ${clockLabel(gap.at)}`} aria-label={`Write at ${clockLabel(gap.at)}`}>⬚</button>}
                    <span className="muted">{clockLabel(t)}</span>
                    {last && <button type="button" className={`ghost${at === last.at ? ' on' : ''}`} onClick={() => openGap(last)} title={`Write at ${clockLabel(last.at)}`} aria-label={`Write at ${clockLabel(last.at)}`}>⬚</button>}
                  </span>
                )
              })}
            </div>
          )}
          {timeError && <span className="error">{timeError}</span>}
        </div>
      )}
      {noting && day && <p className="muted small catchup-note">A note is not tied to a day, so it ignores “Writing for {shortDayLabel(day)}”.</p>}
      {track && (
        <div className="track-name">
          <label htmlFor="track-name-input">📌 Track</label>
          <input
            id="track-name-input"
            ref={nameRef}
            type="text"
            value={name}
            placeholder="Name, e.g. Dyson V15 vacuum"
            maxLength={200}
            autoComplete="off"
            aria-invalid={!!nameError}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void save() }
              if (e.key === 'Escape') leaveMode()
            }}
          />
          <button type="button" className="ghost" onClick={leaveMode} aria-label="Stop tracking this one" title="Back to a plain entry">×</button>
          {nameError && <span className="error">{nameError}</span>}
        </div>
      )}
      {noting && (
        <div className="track-name note-who">
          <label htmlFor="note-who-input">📝 Note about</label>
          <div className="field who-field">
            <input
              id="note-who-input"
              ref={whoRef}
              type="text"
              value={who}
              placeholder="A person, place or restaurant"
              maxLength={200}
              autoComplete="off"
              aria-invalid={!!target && 'error' in target}
              onChange={(e) => { setWho(e.target.value); setWhoPicked(false); setWhoSel(0) }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'ArrowDown' && whoItems.length) { e.preventDefault(); setWhoSel((whoIndex + 1) % whoItems.length) }
                else if (e.key === 'ArrowUp' && whoItems.length) { e.preventDefault(); setWhoSel((whoIndex - 1 + whoItems.length) % whoItems.length) }
                else if (e.key === 'Enter' || e.key === 'Tab') {
                  if (whoItems.length) { e.preventDefault(); pickWho(whoItems[whoIndex].tag) }
                  else if (e.key === 'Enter') { e.preventDefault(); focus() }
                } else if (e.key === 'Escape') leaveMode()
              }}
            />
            <Suggestions items={whoItems} index={whoIndex} onPick={pickWho} />
          </div>
          <button type="button" className="ghost" onClick={leaveMode} aria-label="Stop writing a note" title="Back to a plain entry">×</button>
          {target && 'error' in target && <span className="error">{target.error}</span>}
          {noteKey && target && 'isNew' in target && target.isNew && (
            <span className="muted small hint">
              New {tagKindOf(noteKey).label.toLowerCase()}: {displayName(noteKey)}
              {tagKindOf(noteKey).id === 'person' ? ' · type ~ in front for a place, $ for a restaurant' : ''}
            </span>
          )}
        </div>
      )}
      <div className="field">
        <textarea
          ref={inputRef}
          value={text}
          rows={1}
          autoFocus
          autoComplete="off"
          placeholder={track ? 'Note (optional): price, where, why…' : noting ? 'The fact, e.g. allergic to shellfish' : "What did you just finish? How do you feel? What's next?"}
          aria-label={track ? 'Note for the tracked item' : noting ? 'Note text' : 'New entry'}
          onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart); setSavedNote(null) }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
          onPaste={input.onPaste}
        />
        <Suggestions items={ac.suggestions} index={ac.index} onPick={pick} />
      </div>

      <DraftChips draft={draft} />
      {input.dragging && <p className="capture-notice drop-hint">{noting ? 'A note is text only: photos can’t be added' : 'Drop photos to attach them'}</p>}
      {saveError && <p className="capture-notice" role="alert">{saveError}</p>}
      {!draftIsKept && !saveError && (
        <p className="capture-notice" role="status">
          What you type here can’t be kept if the app is closed: this browser’s storage is full or blocked. Save the entry before you leave.
        </p>
      )}
      {savedNote && (
        <p className="capture-notice note-saved" role="status">
          Saved as a note for {tagLabel(savedNote)}
          {onOpenNotes && <> · <button type="button" className="link" onClick={() => { const k = savedNote; setSavedNote(null); onOpenNotes(k) }}>Open</button></>}
          {' '}<button type="button" className="ghost" aria-label="Hide" onClick={() => setSavedNote(null)}>×</button>
        </p>
      )}

      <div className="capture-actions">
        {!noting && <AttachButton draft={draft} onPicked={focus} />}
        <button type="button" className={`ghost track-toggle${track ? ' on' : ''}`} aria-pressed={track} disabled={!track && tooManyPhotos}
          title={!track && tooManyPhotos ? 'A tracked item keeps one photo: remove the extra photos first' : 'Keep an eye on something: a name, a note and one photo'}
          onClick={() => { if (track) return leaveMode(); draft.clearNotice(); setMode('track') }}>
          <span aria-hidden="true">📌</span> <span>Track</span>
        </button>
        <button type="button" className={`ghost note-toggle${noting ? ' on' : ''}`} aria-pressed={noting} disabled={!noting && draft.images.length > 0}
          title={!noting && draft.images.length > 0 ? 'A note is text only: remove the photos first' : 'A fact about a person, place or restaurant, not tied to a day'}
          onClick={() => (noting ? leaveMode() : startNote())}>
          <span aria-hidden="true">📝</span> <span>Note</span>
        </button>
        <span className="spacer" />
        {draft.busy && <span className="muted small">Preparing photos…</span>}
        {/* The button must not take the focus: it is disabled right after saving, and a disabled button drops the
            focus, which on a phone closes the keyboard and moves the whole page while you try to tap the box again. */}
        <button type="submit" className="primary" disabled={!canSave} onMouseDown={(e) => e.preventDefault()} title={!text.trim() && draft.images.length ? 'Write a few words to save the photos with' : undefined}>
          Save
        </button>
      </div>
    </form>
  )
}
