# TabPurpose

TabPurpose is a private local Chrome extension for managing why tabs and windows are open. It is built for the common workflow where a browser window becomes a temporary workspace and the purpose of individual tabs gets forgotten after a day or two.

Everything is stored locally with `chrome.storage.local`. There is no backend, account, analytics, or third-party dependency.

## Features

- Manifest V3 extension with a popup and dashboard.
- Purpose notes for the current tab.
- Window-level purpose notes in the dashboard.
- Local URL-based persistence so notes survive browser restarts.
- Session tab tracking by `tabId`, including first-seen and last-seen timestamps.
- Statuses: `Active`, `Paused`, `Done`, and `Archived`.
- Labels: `Research`, `Coding`, `Client`, `Learning`, `Outloop`, `Personal`, `To read`, and `Debug`.
- Quick note templates for repeated patterns.
- Autosave after typing, plus manual Save, Done, and Clear buttons.
- Badge states:
  - `N` for a tab with an active note.
  - `P` for paused.
  - `D` for done.
  - `!` for stale tabs older than 24 hours.
- Title-prefix workaround for supported pages, for example `[TP Research: HealthOPM ICP] LinkedIn`.
- Dashboard grouped by Chrome window.
- Dashboard filters for notes, missing notes, stale tabs, statuses, due follow-ups, and closed saved notes.
- Search across note text, titles, URLs, labels, statuses, and window purposes.
- Actions to open, edit, mark done, pause, archive, delete, or close tabs.
- JSON export/import and CSV export.
- Dark mode via system color preference.
- Keyboard shortcuts:
  - `Ctrl+Shift+Y`: open the popup for the current tab.
  - `Ctrl+Shift+U`: open the dashboard.
  - `Ctrl+Shift+D`: mark the current tab as done.

## Load as an unpacked extension

1. Open Chrome and go to `chrome://extensions`.
2. Enable `Developer mode`.
3. Click `Load unpacked`.
4. Select this folder: `C:\Users\adamm\Desktop\Stuff\Study\Projects\TabPurpose`.
5. Pin TabPurpose from the extensions menu if you want quick access.

If Chrome reports a shortcut conflict, open `chrome://extensions/shortcuts` and assign different keys.

## Use the popup

1. Open a normal `http` or `https` page.
2. Click the TabPurpose extension icon.
3. Enter a short purpose note.
4. Optionally choose a label, status, or follow-up time.
5. Click `Save`, or just pause briefly for autosave.
6. Use `Done` when the tab's task is complete.
7. Use `Clear` to delete the note.

## Use the dashboard

1. Click `Dash` in the popup, or press `Ctrl+Shift+U`.
2. Add a purpose to each open Chrome window.
3. Review open tabs grouped by window.
4. Filter to tabs without notes or tabs older than 24 hours.
5. Search for text such as `vercel`, `healthcare`, or `outreach`.
6. Mark tabs as Done, Paused, or Archived.
7. Close tabs directly from the dashboard when they are no longer needed.
8. Export JSON for backup or CSV for review.

## Known limitations

Chrome extensions cannot directly customize native Chrome tab hover cards. TabPurpose uses a practical workaround by prefixing `document.title` on supported pages. That makes the purpose visible in the tab title and browser UI that reads from the page title.

Title prefixing only works on normal web pages where content scripts can run. It does not work on restricted pages such as `chrome://`, Chrome Web Store pages, PDF viewer internals, or other extension pages.

Chrome does not expose the true original creation time for tabs that existed before the extension was installed or reloaded. For those tabs, TabPurpose starts tracking age when the extension first sees them.

Notes are still primarily URL-based. This is simple and reliable for persistence, but if the same exact URL is open in multiple windows, those tabs share the same saved note.

## Development

The extension uses plain HTML, CSS, and JavaScript. There is no build step.

Useful local checks:

```powershell
node --check background.js
node --check popup.js
node --check content.js
node --check notes.js
node -e "JSON.parse(require('fs').readFileSync('manifest.json','utf8'))"
```
