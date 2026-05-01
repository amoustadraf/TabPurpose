# TabPurpose

TabPurpose is a private local Chrome extension for adding short purpose notes to tabs. It helps answer "why did I leave this tab open?" after a tab has been sitting around for a day or two.

Notes are stored locally with `chrome.storage.local`. There is no backend, sync service, analytics, or external dependency.

## Features

- Manifest V3 Chrome extension.
- Popup for the active tab with title, URL, note editor, save, and clear actions.
- Notes are saved by normalized URL so they survive browser restarts.
- Current-session tab note tracking is kept by `tabId` as a convenience.
- Extension badge shows `N` when the current tab URL has a saved note.
- Web page titles are prefixed with a short note preview, such as `[TP: check Vercel logs later] Dashboard`.
- All Notes page lists saved notes with open and delete actions.

## Load as an unpacked extension

1. Open Chrome and go to `chrome://extensions`.
2. Enable `Developer mode`.
3. Click `Load unpacked`.
4. Select this folder: `C:\Users\adamm\Desktop\Stuff\Study\Projects\TabPurpose`.
5. Pin TabPurpose from the extensions menu if you want quick access.

## Use

1. Open a normal `http` or `https` page.
2. Click the TabPurpose extension icon.
3. Enter a short purpose note.
4. Click `Save`.
5. Reopen the popup later on the same URL to see or edit the note.
6. Click the list button in the popup to open the All Notes page.
7. Click `Clear` in the popup, or `Delete` on the All Notes page, to remove a note.

## Known limitations

Chrome extensions cannot directly customize native Chrome tab hover cards. TabPurpose uses a practical workaround by prefixing `document.title` on supported pages. That makes the note visible in the tab title and often in browser UI that reads from the page title.

The title prefix only works on normal web pages where content scripts can run. It does not work on restricted pages such as `chrome://`, Chrome Web Store pages, PDF viewer internals, or other extension pages.

Some websites update their own title after page state changes. TabPurpose listens for title changes while a note exists and reapplies the prefix with a short debounce, but it avoids constant polling or aggressive overwrites.
