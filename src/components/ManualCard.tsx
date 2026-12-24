import { useEffect, useRef, useState } from 'react'
import { searchHour, uses12HourClock } from '../lib/clock'
import { searchSyntax, syntaxExamples } from '../search/syntax'

/** A short user manual: writing, tags, events, search, the tabs, and where your data lives. Static text. */
export function ManualCard() {
  const [open, setOpen] = useState(false)
  const twelve = uses12HourClock() // times and the search examples are written for the device's clock
  const card = useRef<HTMLDivElement>(null)

  // The card sits far down Settings, so opening it only grows the page below the button: bring its top into view.
  useEffect(() => {
    if (open) card.current?.scrollIntoView?.({ block: 'start' })
  }, [open])

  return (
    <div className="card manual" ref={card}>
      <h3>Manual</h3>
      <p className="muted">How to write entries, what the tags and other marks mean, and how to search.</p>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide the manual' : 'Show the manual'}</button>

      {open && (
        <div className="manual-body">
          <h4>Writing an entry</h4>
          <ul>
            <li>Type in the box at the bottom of the Journal. The entry gets the time you save it. Times are shown the way your
              device&apos;s clock is set, 12-hour (5:31 PM) or 24-hour (17:31); dates are shown month first (Nov 19, 2026).</li>
            <li><kbd>Enter</kbd> saves and <kbd>Shift</kbd>+<kbd>Enter</kbd> adds a line. On a phone or tablet, Enter adds a line and the
              <strong> Save</strong> button saves.</li>
            <li>The box grows as your text wraps. Entries are plain text: what you type is what is shown. Only the marks below turn into chips.</li>
            <li>Something you have not saved yet stays in the box, with its photos, when you open another tab, Settings or a search, and
              when you close the app. It is kept on this device only, until you save it or empty the box.</li>
            <li><strong>On a phone</strong>, while the cursor is in the entry box (or you edit an entry), the header, search and date row
              hide to leave room. Tap <strong>Done typing</strong> in the thin bar at the top to bring them back.</li>
            <li><strong>Quick entry:</strong> on Android, long-press the app icon and drag <strong>New entry</strong> to the home screen, or
              use Share &gt; <strong>Interstitial</strong> from another app (text and links land in a new entry; photos cannot be shared in yet).
              On Windows, right-click the taskbar icon and choose <strong>New entry</strong>. Settings has the details.</li>
            <li><strong>Photos:</strong> paste, drop, or use the Photo button (up to 10 per entry). An entry needs some text.</li>
            <li><strong>Edit</strong> an entry to change its text, its photos or its <strong>When</strong> (date and time, never in the
              future; changing the day moves the entry there). <kbd>Ctrl</kbd>+<kbd>Enter</kbd> saves the edit, <kbd>Esc</kbd> cancels.
              If the entry was changed on another device meanwhile, saving stops and shows you the newer version, so you can choose.
              An edit you leave unfinished is kept on this device: a notice at the top takes you back to it, or tap <strong>Continue editing</strong>.
              If an entry was deleted permanently on another device while this one had changes to it that were never sent, that notice asks
              whether to save your text as a new entry or erase it here too.</li>
            <li><strong>Catching up on missed days:</strong> above the entry box, tap <strong>Yesterday</strong> or pick an earlier date.
              A bar says <em>Writing for …</em> and stays until you tap <strong>Back to today</strong>, so you can write several entries
              in a row. They get a time field: noon for an empty day, a minute after the day&apos;s last entry otherwise, then a minute
              later after each save (type any time you like). On a day that already has entries, tap a <strong>⬚</strong> between two
              times to put the new entry in that gap. You can also tap an empty day in Calendar &gt; Month, or <strong>Write for this
              day</strong> on a day&apos;s heading in the journal. Notes ignore all this (a note has no day).</li>
            <li><strong>Delete</strong> hides an entry. It waits in Settings &gt; Deleted entries, where you can restore it or delete it
              permanently. That also erases photos you took out of the entry earlier, unless another entry uses them.</li>
            <li><strong>Older version</strong> on an entry means its text was replaced by a newer one from another device. The old text is
              kept for 30 days on this device: read it there or in Settings &gt; Replaced versions, and tap <strong>Bring back</strong> to
              use it again. One with a photo that is not in your storage stays until you bring it back or delete it.</li>
          </ul>

          <h4>Tags, people, places and restaurants</h4>
          <table>
            <tbody>
              <tr><td><code>#work</code></td><td>a tag</td></tr>
              <tr><td><code>@sarah_jones</code></td><td>a person, shown as “Sarah Jones” (use <code>_</code> for a space)</td></tr>
              <tr><td><code>~blue_door</code></td><td>a place, shown as “Blue Door”</td></tr>
              <tr><td><code>$blue_door</code></td><td>a restaurant, shown as “Blue Door” with a 🍽️</td></tr>
            </tbody>
          </table>
          <ul>
            <li>Names can use letters, digits, <code>_</code>, <code>-</code> and <code>/</code>, and are not case-sensitive. A person, place or restaurant
              must start with a letter (<code>~5 min</code>, <code>@3pm</code> and a price like <code>$20</code> are just text).</li>
            <li>The symbol must not touch a word before it: <code>C#</code> and <code>bob@example.com</code> are not tags.</li>
            <li><code>#sarah</code>, <code>@sarah</code>, <code>~sarah</code> and <code>$sarah</code> are four different tags. A place and a
              restaurant with the same name stay apart (<code>~blue_door</code> is the parking lot, <code>$blue_door</code> the dinner).</li>
            <li>An apostrophe ends the name, so <code>@sarah_jones&apos;s car</code> is the person “Sarah Jones” followed by the plain text
              <code>&apos;s</code> (a curly apostrophe works the same).</li>
            <li>While you type a symbol, up to six matching known names are suggested: <kbd>↑</kbd> <kbd>↓</kbd> to choose,
              <kbd>Tab</kbd> or <kbd>Enter</kbd> to accept, <kbd>Esc</kbd> to dismiss.</li>
            <li>Click a chip to search for it. The <strong>Tags</strong> tab lists them (Tags, People, Places, Restaurants) and can rename or merge
              one, which fixes every entry at once, also deleted ones you can still restore on this device. A person, place or restaurant has its own page, with its notes at the top (see below).</li>
            <li>A place you wrote with <code>~</code> that is really a restaurant: open its page and tap <strong>Make this a restaurant</strong>.
              It asks first, then rewrites <code>~name</code> as <code>$name</code> in every entry and note that mentions it. Nothing changes
              until you tap it. A restaurant&apos;s page has <strong>Make this a place</strong> for the other way round. If the other kind already has
              that name, the two are merged (the question says so first).</li>
          </ul>

          <h4>Events</h4>
          <ul>
            <li>Name something that happened with <code>!&quot;Jack&apos;s 40th birthday&quot;</code>. The title goes in quotes and can have spaces
              (up to 120 characters, one line). The <code>!</code> must follow a space, the start of the text or an opening bracket.</li>
            <li>After <code>!&quot;</code> the last event you wrote about is suggested, to write about it again with the same spelling.
              Accepting it closes the quote; typing something else makes it go away.</li>
            <li>Add a date with <code>!&quot;Jack&apos;s 40th&quot; (2026-05-12)</code> (year-month-day). The same title and date is one event, however
              far apart you wrote about it.</li>
            <li>Without a date, entries with the same title within 7 days are one event; a longer gap is a new event with the same
              title.</li>
            <li>An event shows as a 🎉 chip. <strong>Calendar &gt; Events</strong> lists them by date; open one to see its entries,
              <strong> Rename</strong> it, <strong>Merge into…</strong> another (to fix a typo), or search for it.</li>
          </ul>

          <h4>Tracking</h4>
          <ul>
            <li>For things you may want later but that are not to-dos (a product, a film that is coming out). On the Journal tab tap
              <strong> Track</strong> next to Photo: give it a name, add a note and one photo if you like, and Save (Enter in the name field
              saves too).</li>
            <li>You can also type it: <code>+&quot;Dyson V15&quot; $450 on Amazon</code>. The rest of the entry is the note, and a photo in the entry
              shows on the card. The name goes in quotes, up to 120 characters on one line, like an event&apos;s title.</li>
            <li>In the journal it shows as a chip: 📌 tracking, ★ starred, ✓ done. Tap it to open the item.</li>
            <li>The <strong>Tracking</strong> tab lists them. <strong>Star</strong> puts one at the top, <strong>Done</strong> moves it to
              the Done list (you bought it, you saw it) and <strong>Track again</strong> brings it back. Newest, Oldest or A–Z sorts the list.</li>
            <li><strong>Delete</strong> removes the entry from the journal too; you can restore it under Settings &gt; Deleted entries.
              Tap a name to see the whole entry and edit it.</li>
          </ul>

          <h4>Notes on people, places and restaurants</h4>
          <ul>
            <li>For facts that do not belong to a day: “allergic to shellfish”, “birthday March 3”, “closed on Mondays”. On the
              Journal tab tap <strong>📝 Note</strong> next to Track, pick who or where it is about (type a few letters and choose),
              write the fact and Save.</li>
            <li>A name that is not known yet makes a new person; put <code>~</code> in front for a new place or <code>$</code> for a new restaurant. If the box already
              names one person, place or restaurant when you tap Note, it is filled in for you. Notes are text only: a photo you
              paste or drop there is not added, and the box says so.</li>
            <li>A note does not show in the journal, the calendar, the week review or Photos. It shows at the top of the person’s or
              place’s page (Tags tab), newest first, where <strong>+ Add note</strong>, <strong>Edit</strong> and
              <strong> Delete</strong> are too. Three or more notes start folded: tap <strong>📝 3 notes</strong> to open or fold them. A note you leave unfinished there is kept on this device: tap <strong>Continue note</strong>. Search finds notes as well; they are marked 📝 Note.</li>
            <li>In the file a note is an ordinary entry that starts with <code>=@sam_jones</code>, <code>=~blue_door</code> or <code>=$blue_door</code>; typing
              that at the start of an entry makes a note too. Renaming the person, place or restaurant updates its notes.</li>
          </ul>

          <h4>Search</h4>
          <p>Type in the search box at the top (or press <kbd>/</kbd> or <kbd>Ctrl</kbd>+<kbd>K</kbd>). Everything you type must match;
            combine freely, e.g. <code>#work tired time:{searchHour(13, twelve)}-{searchHour(17, twelve)} last:30d</code>.</p>
          <table className="syntax">
            <tbody>
              {searchSyntax(twelve).map(([q, d]) => (
                <tr key={q}>
                  <td>{syntaxExamples(q).map((ex) => <code key={ex} className="ex">{ex}</code>)}</td>
                  <td>{d}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul>
            <li>Several examples in one row are separate things you can type.</li>
            <li>Words that do not match a filter name are searched as ordinary words. A filter with a bad value shows “Didn’t
              understand …” under the box.</li>
            <li>Tap a quick chip (Today, Last 7 days, Mornings, Weekends, With photos, …) to add or remove a filter. <kbd>☆</kbd>
              saves a search; saved and recent searches appear when the box is focused. <kbd>Esc</kbd> clears the search.</li>
            <li>Results are sorted by relevance when you typed words, otherwise newest first, and a bar chart shows when the matches
              happened.</li>
          </ul>

          <h4>The tabs</h4>
          <ul>
            <li><strong>Journal:</strong> your entries by day (Days or Stream layout). <kbd>←</kbd> <kbd>→</kbd> move between days,
              <kbd>t</kbd> jumps to the latest entry, <kbd>n</kbd> starts a new entry. A line like “+1 h 20 min” between two
              entries shows how long it was since the one before (only when it is an hour or more); turn it off under
              Settings &gt; Appearance.</li>
            <li><strong>Calendar:</strong> Month, Year, Week or Events. Weeks run Sunday to Saturday. Week is a weekly review:
              entries, days written, photos, the busiest day, time of day, the top tags, people, places and restaurants, events, and a
              comparison with the week before. Events is the list of events described above.</li>
            <li><strong>Photos:</strong> every photo; its filter box takes the same search words, and the chips narrow by tag, person,
              place or year.</li>
            <li><strong>Tags, Tracking:</strong> as described above.</li>
            <li><strong>The gear (⚙):</strong> Settings, at the right of the header: where entries are saved, backup, export,
              appearance, quick entry, deleted entries and start over.</li>
          </ul>

          <h4>Appearance</h4>
          <ul>
            <li>Under Settings &gt; Appearance: Light, Dark or System, <strong>Text size</strong> (makes everything larger or smaller), and
              whether to show the time between entries. These are kept on this device only.</li>
            <li>In the Windows and Android apps pinching and <kbd>Ctrl</kbd>+scroll do not zoom the page, so use Text size instead.</li>
          </ul>

          <h4>The Windows and Android apps</h4>
          <ul>
            <li>They are the same journal in their own window, and they update themselves: a new version shows when you open the app, with no reload.</li>
            <li>The Windows app keeps its journal in a <code>journal-data</code> folder beside the program. A copy of the program in another
              folder starts with its own empty journal. You can drop photos onto its window.</li>
            <li>The Windows app, the Android app and each browser keep their own copy on the device. The website and the web app you
              installed from that same browser are one journal: two windows on the same copy. To share one journal between devices, or
              between these copies, use Dropbox under Where entries are saved.</li>
            <li>Settings &gt; About shows the build number.</li>
          </ul>

          <h4>Your data</h4>
          <ul>
            <li>Entries are always kept in this browser. Under <strong>Where entries are saved</strong> you can also save them as files
              (a folder on your computer, or Dropbox) so other devices and other programs can use them.</li>
            <li>The files are Markdown, one per day (<code>2026/2026-11-08.md</code>), each entry under a
              <code>## 14:30</code> heading (the local time of the device that saved it). You can edit them by hand. Deleting an entry, or all of its text, from a file by hand
              does not delete it; delete in the app.</li>
            <li>With Dropbox, Settings shows what is happening (“Checking…”, “Saving…”, “Sending photo file 1 of 2”). The text goes
              first, then the photos one by one, so your other device can show an entry before its photo is there (“Not synced yet”).
              After three days it says “Photo hasn’t arrived”: tap it to see what you can do.
              Leave the app open until it says “Saved” to get the photos across; after a problem it retries by itself. A change made on
              another device shows when you switch back to the app.</li>
            <li>When saving fails, the status at the top says why (“No connection”, “Dropbox is full”) and how many changes are still
              waiting; they stay on this device and are sent when it works again. On a phone the same warning shows above the text while you type.</li>
            <li>If you sign in to a different Dropbox account than before, the app asks first. <strong>Use this account</strong> copies your
              whole journal there and merges it with what is in it; <strong>Cancel</strong> changes nothing. After <strong>Use this
              account</strong> the two are one journal, and signing in to your own account again does not separate them: the other
              account&apos;s entries come along, and what was deleted there is deleted in yours too (restore it under Settings &gt; Deleted entries).</li>
            <li><strong>If you used the wrong account by mistake:</strong> press <strong>Stop</strong> on this device right away, then
              <strong> Export</strong>. On this device delete the entries that are not yours. In the other account, delete your entries
              in the app there; if that account had no journal before, remove the app&apos;s folder on dropbox.com instead. Then sign in to
              your own account.</li>
            <li><strong>This device hasn’t synced since …</strong> appears when syncing has not worked for a day or more. Entries may be out
              of date here then, so sync first if you can before you change old ones.</li>
            <li><strong>This device’s clock is about … ahead</strong> (or behind) appears with Dropbox when the device&apos;s clock is 5 minutes or
              more off. When two devices change the same entry, the later time wins, so set the clock right (best: automatic).</li>
            <li><strong>Export</strong> downloads everything as a .zip: a backup you can keep. Saving to Dropbox or a folder is not a backup on its own
              (a mistake or a deletion is copied along), so the app reminds you to export every 14 days. Settings &gt; Data safety turns that off.</li>
            <li><strong>Putting an export back:</strong> there is no Import button. Unzip the file; on a computer, choose its
              <code> InterstitialDiary</code> folder under Where entries are saved &gt; Folder on this computer. The app reads the entries
              in and adds them to what the device has. An entry you changed or deleted after the export stays as it is now.</li>
            <li><strong>A lost or stolen phone</strong> still has your journal in it, and the app has no lock of its own: the phone&apos;s
              screen lock is what protects it. Delete permanently and Start over reach that phone only if the app is opened on it
              while it is still connected. To stop it from reading or changing the journal in Dropbox, remove the app in your Dropbox
              account&apos;s settings (connected apps); that does not erase the copy on the phone.</li>
            <li><strong>Start over</strong> erases the whole journal, here and in the storage; your other devices clear themselves
              the next time they sync, also after signing in again. Entries a device had not sent yet are kept and sent. What you deleted
              permanently before stays gone, also when old files are put back later. A device where you
              pressed <strong>Stop</strong>, or used another storage or account meanwhile, asks when you connect it again: <strong>Clear this device</strong> or <strong>Keep everything</strong>,
              which brings the old journal back. <strong>Another device is starting over</strong> means that this device waits until the
              other one is done; what you write meanwhile is saved here.</li>
          </ul>
        </div>
      )}
    </div>
  )
}
