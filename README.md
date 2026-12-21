# TabPurpose

TabPurpose is a Chrome extension that helps you remember why you opened a tab. Write a short note in the popup, then search and edit your notes in the dashboard.

Notes are stored locally in your Chrome profile with `chrome.storage.local`. There is no backend, account, or analytics.

## Load as an unpacked extension

1. Clone this repository or download and extract the ZIP. Open `chrome://extensions` in Chrome.
2. Enable `Developer mode`.
3. Click `Load unpacked`.
4. Select the TabPurpose folder containing `manifest.json`.
5. Pin TabPurpose from the extensions menu if you want quick access.

If Chrome reports a shortcut conflict, open `chrome://extensions/shortcuts` and assign different keys.

## Using TabPurpose

Open the extension or press Ctrl+Shift+Y and type a note. Edits save automatically.
Erasing the text removes the note. The notebook icon or Ctrl+Shift+U opens the dashboard.

All notes lists saved URLs by most recent edit, including closed tabs. Select a page to edit
its note. The domain above the editor opens the page. Closing a tab keeps its note.
The trash icon removes the note after confirmation.

Switch to Open tabs to browse by window, rename a window using its heading, or start
a note. The view menu also filters tabs by age, missing notes, or closed pages.
Search matches titles, URLs, notes and window names.

The three-dot menu exports JSON backups or CSV files and imports JSON.
Import replaces matching entries. Window names use Chrome window IDs and are temporary.
Backups omit the open-tab tracking cache.

## Privacy and limitations

The note preview in a page title is visible to scripts on that site and may appear
in browser history. Avoid sensitive text. URLs differing only by a fragment share a note.

Chrome extensions cannot directly customize native Chrome tab hover cards. TabPurpose uses a practical workaround by prefixing `document.title` on supported pages. That makes the purpose visible in the tab title and browser UI that reads from the page title.

Title prefixing only works on normal web pages where content scripts can run. It does not work on restricted pages such as `chrome://`, Chrome Web Store pages, PDF viewer internals, or other extension pages.

Chrome does not expose the true original creation time for tabs that existed before the extension was installed or reloaded. For those tabs, TabPurpose starts tracking age when the extension first sees them.

Notes are primarily URL-based. If the same exact URL is open in multiple windows, those tabs share the same saved note.

## Development

The extension uses plain HTML, CSS, and JavaScript. There is no build step.
Icons from [Lucide](https://lucide.dev/) are bundled locally under their [license](icons/LICENSE).

Useful local checks:

```powershell
node --check background.js
node --check editor.js
node --check popup.js
node --check content.js
node --check notes.js
node -e "JSON.parse(require('fs').readFileSync('manifest.json','utf8'))"
```
