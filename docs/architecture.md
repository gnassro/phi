# Phi — Architecture Reference

## Overview

Phi is a VS Code extension. It has two runtime environments that are completely isolated from each other and communicate only via message passing.

```
┌─────────────────────────────────────────────────────────────────┐
│                        VS CODE PROCESS                           │
│                                                                   │
│  ┌─────────────────────────────────┐                             │
│  │      EXTENSION HOST (Node.js)   │                             │
│  │                                 │                             │
│  │  extension.ts    (entry point)  │                             │
│  │  agent-manager.ts (Pi SDK)      │                             │
│  │  panel-manager.ts (Webview)     │      VS Code API            │
│  │  ipc-bridge.ts   (routing)      │◄────(vscode.*)─────────────►│
│  │  editor-context.ts (VS Code)    │                             │
│  │  env-manager.ts  (provider env) │                             │
│  │  commands.ts     (commands)     │                             │
│  │                                 │                             │
│  │  @earendil-works/pi-coding-agent      │                         │
│  │  (createAgentSessionRuntime runs here) │                      │
│  └──────────────┬──────────────────┘                             │
│                 │ postMessage / onDidReceiveMessage               │
│                 │ (VS Code IPC — the ONLY channel)                │
│  ┌──────────────▼──────────────────┐                             │
│  │      WEBVIEW (Chromium)         │                             │
│  │                                 │                             │
│  │  (no index.html — generated)    │                             │
│  │  public/app.js    (coordinator) │                             │
│  │  public/vscode-ipc.js           │                             │
│  │  public/icons.js                │                             │
│  │  public/dropdown-utils.js       │                             │
│  │  public/tooltip-utils.js        │                             │
│  │  public/html-utils.js           │                             │
│  │  public/chat-input.js           │                             │
│  │  public/message-renderer.js     │                             │
│  │  public/tool-card.js            │                             │
│  │  public/state.js                │                             │
│  │  public/session-sidebar.js      │                             │
│  │  public/session-utils.js        │                             │
│  │  public/picker-menu.js          │                             │
│  │  public/file-mention.js         │                             │
│  │  public/thinking-level-picker.js│                             │
│  │  public/markdown.js             │                             │
│  │  public/syntax-highlighter.js   │                             │
│  │  public/themes.js  (no-op)      │                             │
│  │  public/style.css               │                             │
│  │                                 │                             │
│  │  acquireVsCodeApi() → vscode    │                             │
│  │  vscode.postMessage(msg)        │                             │
│  └─────────────────────────────────┘                             │
└─────────────────────────────────────────────────────────────────┘
```

---

## File Responsibilities

### `src/extension.ts`
The entry point. VS Code calls `activate(ctx)` when the extension loads.

Responsibilities:
- Register all commands via `commands.ts` **first, before anything awaits** — a keybinding bound to a command that is not registered yet does nothing
- Call `EnvManager.initialize(ctx)` before Pi boots so Phi-local provider env vars are visible to the SDK
- Call `PanelManager.initialize(ctx)` + `IpcBridge.initialize()` so the view can render while the runtime boots
- Call `AgentManager.initialize(cwd)` to boot the Pi session
- Wire `AgentManager` events → `IpcBridge` → Webview, then `IpcBridge.sendSync()` (the webview may already have synced with no runtime)
- Call `deactivate()` on extension unload (dispose Pi session)

```typescript
export async function activate(ctx: vscode.ExtensionContext) {
  const cwd = vscode.workspace.workspaceFolders?.[0].uri.fsPath ?? process.cwd();
  registerCommands(ctx);
  await EnvManager.initialize(ctx);
  PanelManager.initialize(ctx);
  IpcBridge.initialize();
  await AgentManager.initialize(cwd);
  AgentManager.subscribe((event) => IpcBridge.forwardPiEvent(event));
  IpcBridge.sendSync();
}

export async function deactivate() {
  await AgentManager.dispose();
}
```

### `src/agent-manager.ts`
The Pi SDK wrapper. Owns the `AgentSessionRuntime` lifecycle and binds the current live `runtime.session`.

Responsibilities:
- `initialize(cwd)` — calls `createAgentSessionRuntime()`, sets up runtime + current session
- `prompt(text, images?)` — sends message when idle
- `steer(text)` — interrupts during streaming
- `abort()` — cancels current turn
- `switchSession(path)` — replaces the active session via `runtime.switchSession()` and rebinds listeners
- `newSession()` — replaces the active session via `runtime.newSession()` and rebinds listeners
- `getSessionSummaries()` — `SessionManager.list(cwd)`, trimmed to the fields the webview reads
- `getHistoryEntries()` — returns the full current branch from `session.sessionManager.getBranch()` so restored chats can show pre-compaction messages and compaction markers
- `subscribe(listener)` — forward all `AgentSessionEvent` to callers
- `dispose()` — cleans up runtime on extension deactivate

**Key rule:** This is the ONLY file that imports from `@earendil-works/pi-coding-agent`.

### `src/panel-manager.ts`
Manages the VS Code `WebviewViewProvider` (`phi.chatView`).

Responsibilities:
- `openPanel()` — reveals/focuses the Phi sidebar view
- `getView()` — returns current view (may be null)
- `send(message)` — sends a message to the webview immediately if resolved
- `sendWhenReady(message)` / `markReady()` — queues command-driven messages (such as `add_context` and `prefill_input`) until the webview completes its initial `request_sync` handshake so first-open commands aren't dropped or cleared by the initial `sync`
- Handles `onDidDispose` to clean up view reference and pending queue
- Sets up Content Security Policy in webview HTML
- Loads `public/` assets from `extensionUri`

### `src/ipc-bridge.ts`
Routes messages between the webview and the extension host. This is the nervous system of the extension.

Responsibilities:
- Receives raw `WebviewMessage` from panel
- Dispatches to `AgentManager`, `EditorContext`, etc.
- Receives `AgentSessionEvent` from `AgentManager`
- Formats and sends `ExtensionMessage` back to webview
- Handles `editor_context` push on panel open and on selection change

### `src/editor-context.ts`
Reads VS Code editor state. **Read-only. Never writes.**

Responsibilities:
- `registerSelectionAction()` — registers a clickable `CodeLensProvider` (`$(comment-discussion) Phi: Add to Chat (⌘+)` on macOS / `(Ctrl++)` on Windows/Linux) above the active non-whitespace text selection in `file` / `vscode-remote` editors; debounced on selection changes, cleared immediately on deselect, and toggleable live via `phi.showSelectionAction`
- `getContext()` — returns current file path, language, selection, and workspace diagnostics
- `buildSelectionContext()` / `buildSelectionContextFor(doc, sel)` — builds a lightweight workspace-relative selection reference (`filePath`, `startLine`, `endLine`)
- `buildFileContext(uri)` — builds a lightweight workspace-relative file reference
- `buildSelectionPrompt()` — formats the current selection into a prefilled prompt string
- `listProjectFiles()` — returns the workspace files and their directories for the `@` picker, skipping what `.gitignore` excludes.
- `watchSelection(callback)` — fires callback when user changes selection
- `watchDiagnostics(callback)` — fires callback when errors change

### `src/env-manager.ts`
Manages Phi-local provider environment setup.

Responsibilities:
- Store provider-specific env preferences in VS Code global state
- Store Phi-local env values in VS Code `SecretStorage`
- Apply Phi-local env values to `process.env` before the Pi SDK initializes
- Guide provider setup flows for required env vars such as `CLOUDFLARE_ACCOUNT_ID`
- Prefer existing global VS Code process env vars when the user chooses them

### `src/commands.ts`
All `vscode.commands.registerCommand()` calls.

Commands registered:
- `phi.openChat` — open/reveal the Phi panel
- `phi.askAboutSelection` — get selection context → send to Pi
- `phi.newSession` — start a new Pi session (no confirmation prompt)
- `phi.abortSession` — abort the current Pi turn
- `phi.login` — unified provider login/setup (auth method picker → provider picker → OAuth browser flow or API-key/setup guidance)
- `phi.logout` — OAuth logout (QuickPick)
- `phi.addApiKey` — direct API-key setup shortcut (provider picker → masked input → `~/.phi/auth.json`)
- `phi.removeApiKey` — remove stored API key (QuickPick → `~/.phi/auth.json`)
- `phi.openTree` — open conversation tree panel (browse/navigate branches)

---

## Webview (public/)

The webview is a full HTML page that runs inside VS Code's sandboxed Chromium. All communication uses VS Code IPC (message passing via `acquireVsCodeApi()`).

### Architecture

```
Webview                         Extension Host
  ↕ acquireVsCodeApi().postMessage
Extension Host IPC
  ↕ Direct function calls
Pi SDK (same Node.js process)
```

### `public/app.js`
Slim orchestrator (~430 lines):
- Uses `VscodeIPC` singleton for all communication
- `VscodeIPC.send(msg)` sends messages to extension host
- `VscodeIPC.on('type', handler)` receives messages from extension host
- On load: sends `request_sync` to get current state
- Handles `pi_event` messages from extension host
- Delegates to extracted modules: `AttachmentManager`, `ModelPicker`, `ThinkingLevelPicker`, `CostMonitor`, `CommandPalette`, `TreePanel`, `PromptAutocomplete`, `FileMentionPicker`, `Panels`
- The model/thinking group lives in the input footer, left-aligned, at any sidebar width (context usage stays on the right)

### `public/icons.js`
Single source of the webview SVG markup: `icons.plus()`, `icons.send(20)`, `icons.robot({ className: 'selector-icon' })`, `icons.donut(pct)`… Every drawing uses `currentColor`, so VS Code theming keeps working. Only `size`/`className` (and `pct` for the donut) are parameters; ids, `type`, `aria-label`, `data-tooltip` and any layout styling stay with the markup/CSS that owns them. `panel-manager.ts` imports it as well (typed by `src/icons.d.ts`) so the host and the webview cannot drift apart.

### `public/html-utils.js`
The single HTML escaper used by every module that builds markup: `escapeHtml()` for text between tags, `escapeAttr()` for text inside a double-quoted attribute value. Keeping one implementation stops the escaping rules from drifting per feature.

### `public/dropdown-utils.js`
`clampMenuToViewport(menu)` nudges an open dropdown menu back inside the webview with a
`translateX` (measured after layout), so trigger-aligned menus still fit when the sidebar is narrow.

Both `*-utils.js` modules export plain functions and own no DOM.

### `public/tooltip-utils.js`
`initializeTooltipPlacement()` (called once from `app.js`) listens for `mouseover` on `.has-tooltip[data-tooltip]`, measures the rendered `::after` (width + padding + border) and sets `--tooltip-shift` so the centred tooltip is nudged back inside the webview when its trigger sits at an edge. It re-measures only when the trigger or the viewport width changes, and never alters layout.

The same handler drives the floating variant (`data-tooltip-float`): triggers inside a scrolling box — the file chips in the message input — get a single `position: fixed` element placed above them, because an `::after` would be clipped by the input's `overflow` and would add scroll bars to it.

### `public/prompt-autocomplete.js`
Owns the slash-command (`/`) behaviour of the composer: it filters `CommandPalette.commands` by the typed query and handles arrows/Enter/Escape. The rows are rendered by `CommandPalette.showSuggestions()` / `setActive()`, so there is a single command palette instead of a second popup. `CommandPalette.onOpen` / `onClose` keep its filtered state (and the `ChatInput` Enter guard) in sync whichever way the modal opens or closes.

### `public/thinking-level-picker.js`
Manages the thinking-level dropdown used in the composer footer and the Settings panel. Lists the levels supported by the active model, handles direct selection, and automatically disables itself when the model only supports `off`.

### `public/picker-menu.js`
The option list behind the three dropdowns (model, thinking level, `@` files): it builds the rows, owns the highlight, wraps ↑/↓, selects on Enter and closes on Escape, then clamps the open menu inside the webview. Owners pass their options in (`{ label | labelHtml, meta, active, onSelect }`) and keep their own filtering, so there is one list implementation instead of three. The menu element lives in the webview HTML (`panel-manager.ts`), which lets the same class serve both the button-anchored pickers and the composer-anchored file picker.

### `public/file-mention.js`
The `@` file picker in the composer. Typing `@` opens the picker with the project files **and directories** (fetched from `get_project_files`, directories ending in `/` and drawn with a directory glyph like files are with a document one, scrollable with ~8 visible rows and progressive batching of 50 rows at a time); the word after the first `@` is the filter (a further `@` is query text, not a restart), because the menu has no search field. Rows are ordered exactly like Pi's own `@` completion (`CombinedAutocompleteProvider.scoreEntry`): file name equal to the query (100), name starting with it (80), name containing it (50), rest of the path containing it (30), +10 for directories; ties to the shallower path, then the shorter path, then alphabetical. The mention is tracked from the caret, so it stays open while text is deleted after the `@` and closes when the `@` itself is gone, a space or a line break ends the token, or nothing matches the query (the list is hidden instead of showing an empty one). Picking a file or directory (click or Enter — Enter never sends the message) replaces `@query` with the same context chip the Attach file button inserts (the `@` does not survive selection), and the chip carries the full path as a floating tooltip. Pressing `Tab` or `→` (at the end of `@query`) on a directory — or clicking its `›` button — drills into that folder by replacing `@query` with `@dir/` as plain text so the picker stays open inside it. The rows show the file name on the left and the full path on the right, clipped from the start when the sidebar is narrow.

### `public/markdown.js`
Renders assistant/user markdown into webview HTML. Fenced code blocks are routed through `syntax-highlighter.js`, then rendered with local copy buttons that use delegated `addEventListener` handlers instead of inline event attributes.

### `public/syntax-highlighter.js`
Wraps the bundled `shiki` full language build. It uses TextMate grammars for broad language coverage, lazily loads explicitly tagged fenced-code languages, converts Shiki's Dark+ token palette to VS Code theme variables, and falls back to escaped plain text if a grammar is unavailable.

### `public/panels.js`
Manages Settings, About, Accounts, History, and Skills panels.

### `public/vscode-ipc.js`
Thin wrapper around VS Code's message API:

```javascript
const vscode = acquireVsCodeApi();

export const VscodeIPC = {
  send(message) {
    vscode.postMessage(message);
  },
  on(type, handler) {
    window.addEventListener('message', (event) => {
      if (event.data.type === type) handler(event.data);
    });
  }
};
```

### CSS / Styling
All styles use VS Code's built-in `--vscode-*` CSS variables exclusively. The extension automatically follows the user's VS Code theme (dark, light, high contrast). There is no custom theme system — `themes.js` is a no-op stub.

---

## Data Flow: User Sends a Message

```
1. User types in public/app.js contenteditable input
2. User clicks Send (or presses Enter)
3. app.js calls VscodeIPC.send({ type: 'prompt', text, images })
4. VS Code delivers message to extension host onDidReceiveMessage
5. ipc-bridge.ts receives { type: 'prompt', text, images }
6. ipc-bridge.ts calls AgentManager.prompt(text, images)
7. AgentManager calls session.prompt(text, { images })
8. Pi SDK begins streaming AgentSessionEvents
9. AgentManager.subscribe fires for each event
10. ipc-bridge.ts receives event, calls PanelManager.send({ type: 'pi_event', event })
11. Webview receives message via window.addEventListener('message')
12. app.js handlePiEvent(event) routes to message-renderer.js
13. message-renderer.js updates DOM
```

---

## Data Flow: User Selects Code → Ask Pi

```
1. User selects text in VS Code editor
2. User right-clicks → "Phi: Ask About Selection"
3. commands.ts fires phi.askAboutSelection
4. editor-context.ts.getSelectionContext() called
5. Returns { file, startLine, endLine, text, language }
6. PanelManager.openPanel() (reveals panel)
7. ipc-bridge.ts sends { type: 'editor_context', context } to webview
8. app.js receives context, auto-populates chat input with code chip
9. User adds their question, sends
10. Normal prompt flow (see above)
```

---

## Build System

```bash
# Auto-increment build number (creates src/version.ts and public/version.js)
# Generated modules export the base extension version, build number, version+build, and Pi SDK version.
node scripts/build-num.mjs

# Bundle extension host (src/ + Pi SDK → dist/extension.js)
# Optional PHI_EMBEDDED_GOOGLE_* env vars are injected here for Pi-like Google OAuth defaults.
node scripts/build-ext.mjs

# Bundle webview assets (public/ → dist/public/)
esbuild public/app.js --bundle --outdir=dist/public

# All together (build-num.mjs -> build:ext -> build:web)
pnpm run build            # or: npm run build

# Type check only (no output)
pnpm run typecheck        # or: npx tsc --noEmit

# Watch mode for development
pnpm run watch            # or: npm run watch
```

VS Code launches the extension from `dist/extension.js` (defined in package.json `"main"` field). The Pi SDK and all dependencies are bundled into this single file — no `node_modules` needed at runtime. Phi registers Pi's built-in OAuth loaders before creating `ModelRuntime`, because Pi keeps Node-only subscription flows behind bundler-opaque dynamic imports; without that registration, a packaged build would look for missing `dist/<provider>.js` files. `panel-manager.ts` marks the webview with `data-extension-mode="development"` only for VS Code Extension Development Host, so the About panel shows build metadata in dev mode but only the marketplace version in installed builds.

---

## Security Model

VS Code enforces a Content Security Policy on all webviews. The `panel-manager.ts` must generate a nonce and include it in the CSP header:

```html
<meta http-equiv="Content-Security-Policy"
  content="default-src 'none';
           script-src 'nonce-${nonce}';
           style-src ${webview.cspSource} 'unsafe-inline';
           img-src ${webview.cspSource} data:;">
```

All `<script>` tags must carry the same nonce. No inline event handlers. No external URLs.
