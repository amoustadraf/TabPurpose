# TabPurpose

TabPurpose is a private local Chrome extension for remembering why tabs and windows are open. It is intentionally simple: write a short purpose note for a tab, then review your open tabs in a window dashboard.

Everything is stored locally with `chrome.storage.local`. There is no backend, account, analytics, or third-party dependency.

## Features

- Manifest V3 Chrome extension.
- Popup for the active tab.
- Current tab title and URL display.
- Purpose note textarea.
- Manual Save button.
- Autosave after typing.
- Remove note button.
- Last saved timestamp.
- Local URL-based persistence across browser restarts.
- Session tab tracking by `tabId`, including first-seen and last-seen timestamps.
- Extension badge:
  - `N` when the current tab has a note.
  - `!` when a tab has been open for more than 24 hours and has no note.
- Tab title prefix workaround, for example `[TP: check Vercel logs later] Dashboard`.
- Prefix cleanup when a note is removed.
- Dashboard grouped by Chrome window.
- Window purpose field for each open window.
- Dashboard search across notes, titles, URLs, and window purposes.
- Dashboard filters:
  - All tabs and notes.
  - Tabs with notes.
  - Open tabs without notes.
  - Tabs older than 24h.
  - Saved notes from closed tabs.
- Dashboard summary counts.
- Dashboard actions:
  - Open.
  - Add/Edit note.
  - Remove note.
  - Close tab.
- JSON export/import.
- CSV export.
- Keyboard shortcuts:
  - `Ctrl+Shift+Y`: open the popup for the current tab.
  - `Ctrl+Shift+U`: open the dashboard.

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
4. Click `Save`, or pause briefly for autosave.
5. Use `Remove note` to delete the note.

## Use the dashboard

1. Click `Dashboard` in the popup, or press `Ctrl+Shift+U`.
2. Add a short purpose to each open Chrome window.
3. Review open tabs grouped by window.
4. Filter to tabs without notes or tabs older than 24 hours.
5. Search for text such as `vercel`, `healthcare`, or `outreach`.
6. Use Open, Add/Edit note, Remove note, or Close tab.
7. Export JSON for backup or CSV for review.

## Known limitations

Chrome extensions cannot directly customize native Chrome tab hover cards. TabPurpose uses a practical workaround by prefixing `document.title` on supported pages. That makes the purpose visible in the tab title and browser UI that reads from the page title.

Title prefixing only works on normal web pages where content scripts can run. It does not work on restricted pages such as `chrome://`, Chrome Web Store pages, PDF viewer internals, or other extension pages.

Chrome does not expose the true original creation time for tabs that existed before the extension was installed or reloaded. For those tabs, TabPurpose starts tracking age when the extension first sees them.

Notes are primarily URL-based. If the same exact URL is open in multiple windows, those tabs share the same saved note.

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
