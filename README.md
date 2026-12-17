# Unfold

Project by Teri Kolman 66 · #TeriKolman66

Version 1.1.0-beta.11 source — Unfold Core and Telegram parser. The replay feature remains beta and unchanged.

This beta adds Core prototypes for file/media previews, Python, links, drawing, and reminders. The earlier v1.0.0 installer does not contain them.

Unfold is a private, local-first canvas for arranging **clues**: notes, photos, and files. Every clue can be titled, annotated, moved freely, and connected to another clue.

## Current MVP

- Pure black, distraction-free infinite canvas
- Empty spaces with no automatic questions or generated content
- Note clues with a title and freeform text
- Photo clues that display the uploaded image directly on the canvas
- File clues for any file type, embedded inside the portable workspace
- In-clue previews for text/source files, images, PDFs, audio, and video; text and Python files can be edited in the right panel
- Create a Python file inside a clue or import an existing `.py` file. Run it only by explicit confirmation, with a 5-second limit and capped output. Python 3 must be installed on the computer. **This is not a security sandbox:** Python code can access local files, so only run code you trust
- Video, audio, and GIF clues through the Media button (up to 50 MB per embedded file)
- Link clues with embedded previews where the destination permits framing, plus direct previews for linked images, video, and audio. Sites that block embedding can still be opened through the link
- Drawing clues with a quick canvas, stored inside the `.unfold` file
- Telegram parser: enter a profile name, API ID, API hash and phone number; complete sign-in with Telegram's code and optional two-step password. Sessions and account settings stay in local app-data; the API hash is protected with Windows DPAPI. Browse chats in pages, search loaded chats by name, load all chat pages, open a public username or `t.me` link, search message history in a selected chat, and load older messages. Presets persist in app-data. Output clues keep their Telegram snapshot separate from your note, can be refreshed manually, or can optionally check for new messages while Unfold is open. The bundled installer includes the Telegram worker; browser development mode still requires Python 3 and Telethon. Instant event monitoring and media downloads are not implemented yet
- Telegram chooses where to send sign-in codes. Unfold shows the returned delivery method and, when Telegram offers one, a timed resend option. If the method is Telegram app, check the verified Telegram service chat on another signed-in device. Do not share login codes with anyone
- If a code does not arrive, a saved profile can request a fresh code or start a QR login. Scan the QR with Telegram on an already signed-in phone (Settings → Devices → Link Desktop Device). QR tokens expire quickly and can be regenerated
- The [Telegram parser plan](docs/telegram-parser-plan.md) records the beta.6 baseline, current beta.10 progress, and remaining work on event monitoring and reliability
- Per-clue reminders that appear while Unfold is open; background/system notifications and widgets are not implemented yet
- Location clues with a place name, address or coordinates, a saved Google Maps link, and optional embedded photos
- Location cards show a real OpenStreetMap preview. Entering a place name or address performs one online lookup to find its coordinates; a Google Maps link with embedded coordinates or manual coordinates works without lookup
- Old locations with a short Google Maps link and no coordinates show **Find map** on the card; it searches using the card title and replaces the placeholder in place. The original short link is kept under a single **Open in Maps** link
- The location editor can retry **Find on map**, search nearby Wikimedia Commons images with **Find photos**, or use **Add your own**. Commons results require a deliberate selection and keep their author, license, and source in the portable workspace
- Optional note attached to every photo or file
- Free dragging, pan, wheel zoom, touchpad navigation, and fit-all
- Curved parent and relationship connections with one moving border port per endpoint
- Click a connection and press `Backspace` to detach it
- Per-clue colors with a subtle matching glow; reuse the last chosen color on another selected clue with `C`
- Autosave, native Save As/Open dialogs, and portable `.unfold` JSON files
- Desktop file access persists after a restart. If an older external file needs access again, Save opens a dialog to reconnect it; the local recovery copy is written first
- Workspace creation, rename, duplicate, and delete
- Scrollable home screen with a saved three- or six-column workspace layout preference; use arrow keys, Page Up/Down, Home, and End without a mouse
- Duplicated workspaces are brought into view and retain their manual connections
- A subtle lift and shadow animation while dragging clues, with connections following their positions
- Independent canvas selection and right-side editing: click once to select, click again to deselect, then press `Enter` to open that clue in the editor
- Pinnable editor panel; when unpinned, selecting a clue does not replace or open the current editor
- A keyboard-shortcuts button beside Save and Pin in the editor toolbar
- Import choice: open a `.unfold` file immediately or replay its surviving additions in Chronology Beta (items, links, and Location photos)

## Keyboard workflow

| Key | Action |
| --- | --- |
| `↑` | Zoom in |
| `↓` | Zoom out |
| `←` / `→` | Move through map and photos in the selected Location card only |
| `Enter` | Open the selected clue in the right-side editor |
| `Space` | Start a white parent connection; then select the second clue |
| `Shift+Space` | Start a red relationship connection; then select the second clue |
| `C` | Apply the last selected card color to the selected clue |
| `Backspace` | Immediately remove the selected clue and its connections |
| `Delete` | Remove the selected clue with confirmation |
| `Escape` | Deselect and cancel connection mode |
| `F` | Fit all clues on screen |
| `Ctrl+S` | Save |
| `Ctrl+Shift+S` | Save As |
| `Ctrl+O` | Open a `.unfold` workspace |
| `Ctrl+N` | New space |

Shortcuts are not intercepted while typing.

## Run your own local copy

Download the source ZIP from GitHub, extract it anywhere on your Windows PC, and install Node.js if you do not already have it. Then double-click `Start-Unfold.cmd` in the extracted folder. On the first run, the launcher offers to install dependencies with `npm ci` (internet is needed for that one-time download). Choose **1** to keep the server attached to CMD or **2** to leave it running after CMD closes. Open <http://localhost:1420> in your browser. Run the launcher again and choose **3** to stop the server. Later launches work offline if the dependencies are already installed.

Alternatively, open CMD or PowerShell inside the extracted folder and run:

```powershell
npm ci
npm run dev
```

The local server is bound to your own computer. Other people cannot access your `localhost`; each person runs their own copy. Browser workspaces are stored in that browser's local storage and IndexedDB, not uploaded to a server. Export important workspaces as `.unfold` files for backup or to move them to another browser or PC. Clearing site data can erase browser-only workspaces. The background option survives closing CMD, but not a computer restart. Closing a browser tab does not stop the server. Telegram reading needs an internet connection and an authorized account. In browser development mode, install Python 3 and Telethon with `py -3 -m pip install telethon`.

Place-name lookup is another optional online action: the place text is sent to OpenStreetMap's public Nominatim service when you add a Location or click **Find on map**. Results are cached locally and the coordinates are stored in the `.unfold` file. Map tiles also need internet; saved workspaces otherwise work offline. The public service has a strict [usage policy](https://operations.osmfoundation.org/policies/nominatim/) (including a maximum of one request per second across an application), so this default is intended only for modest personal use, not a large public deployment. An installation can change the lookup endpoint via the `unfold:geocoder-url` local-storage preference without updating the app; a higher-volume release should use its own geocoder or provider. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

**Find photos** sends the point or place name to Wikimedia Commons and shows candidate photos. Nearby matches are not guaranteed to depict the exact place; inspect the image and source before adding. Selected 640px thumbnails are embedded in `.unfold` for offline reopening, with source and attribution metadata. Your own photos never need the Commons search.

## Tests and production frontend

```powershell
npm test
npm run build
```

The interaction smoke test in `scripts/ui-smoke.mjs` verifies notes, visible photos, generic files, manual connections, keyboard editing/deletion/zoom, and autosave.

## Windows desktop build

Install Rust stable and the Visual Studio Build Tools C++/Windows SDK prerequisites, then run:

```powershell
npm ci
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/build-telegram-worker.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/smoke-telegram-worker.ps1
npm run tauri dev
npm run tauri build
```

The build script creates a project-local `.venv-telegram` and bundles Python and Telethon into `src-tauri/telegram-worker`. It does not install packages into system Python. Windows installer artifacts are written under `src-tauri\target\release\bundle`. A local build requires the Visual C++ linker `link.exe`; GitHub Actions builds on a Windows runner with that toolchain.

## Local data

`.unfold` documents are readable, versioned JSON. Attached files and images are embedded as data URLs so one workspace file is sufficient to restore the canvas. Desktop autosaves are stored in the operating system application-data directory; the app does not use accounts, cloud storage, telemetry, or a backend.
