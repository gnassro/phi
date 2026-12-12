# Phi (φ) — AI Agent Guidelines

## CRITICAL: Documentation Is Your Responsibility

**Before making any change, read this section. Before finishing any task, verify this section.**

As an AI agent working on this project, you have an ACTIVE DUTY to keep all documentation in sync with the codebase. This is not optional.

### When You MUST Update Docs

| Change You Made | Files to Update |
|---|---|
| Added/removed/renamed a source file | `AGENTS.md` (file list), `docs/architecture.md` (file responsibilities), `docs/TASKS.md` |
| Changed the IPC message protocol | `docs/ipc-protocol.md`, `AGENTS.md` (protocol section) |
| Changed how Pi SDK is used | `docs/pi-sdk.md` |
| Upgraded or migrated Pi SDK version | `package.json`, `README.md` (top Pi SDK badge and body text), `docs/pi-sdk.md`, `docs/TASKS.md`, `docs/ROADMAP.md` |
| Added/removed a VS Code command | `AGENTS.md` (commands list), `README.md` (usage table), `package.json` |
| Changed the webview ↔ extension host communication pattern | `docs/ipc-protocol.md`, `docs/architecture.md` |
| Added a new public/ UI file | `AGENTS.md` (file list), `docs/architecture.md`, `docs/TASKS.md` |
| Changed the build system | `AGENTS.md` (build section), `docs/architecture.md` |
| Completed a task | Check it off in `docs/TASKS.md`, update `docs/ROADMAP.md` if a milestone is reached |
| Discovered a rule that prevented a bug | Add it to "Development Rules" in `AGENTS.md` |
| Changed any CSS variable name | `AGENTS.md` (styling rules) |
| Started or completed a milestone | Update `docs/ROADMAP.md` |

### The Update Rule Is Simple

```
You touched it → You document it.
You broke it → You document the fix and why.
You added it → You describe it.
You removed it → You remove its description.
```

Do NOT leave documentation out of sync with the code. Future agents (and humans) depend on these docs being accurate.

---

## What Is Phi?

**Phi** (φ, the golden ratio) is a **VS Code extension** that brings the full power of the **Pi AI coding agent** (`@earendil-works/pi-coding-agent`) natively into VS Code.

- **It is the agent itself**, running inside VS Code's Node.js extension host

The name Phi (φ) is deliberately in the same Greek-letter family as Pi (π), signaling that this is a companion product.

---

## Goal

Get the full Pi agent experience inside VS Code — boots automatically when VS Code opens, chat panel accessible via `Cmd+Shift+L`, deep editor integration (selection, diagnostics, open file), and session continuity across restarts.

```
Users install Phi → Pi SDK boots inside VS Code → full agent, full sessions,
full streaming, deep editor integration (selection, diagnostics, open file)
```

---

## Project Structure

```
phi/
├── .github/
│   └── workflows/
│       └── publish.yml               ← CI/CD: build, publish to Open VSX, GitHub Release
├── src/                          ← Extension Host (TypeScript, Node.js)
│   ├── extension.ts              ← Entry point: activate() / deactivate()
│   ├── agent-manager.ts          ← Pi SDK session lifecycle (ONLY file that imports Pi SDK)
│   ├── panel-manager.ts          ← WebviewPanel creation, lifecycle, asset loading
│   ├── ipc-bridge.ts             ← Routes messages: Webview ↔ Extension Host
│   ├── editor-context.ts         ← Reads VS Code editor state (read-only)
│   ├── env-manager.ts            ← Phi-local provider environment setup/storage
│   ├── credential-store.ts       ← File-backed credential store (replaces old AuthStorage)
│   ├── commands.ts               ← All vscode.commands.registerCommand() calls
│   └── utils.ts                  ← Shared helpers (getNonce for CSP)
├── public/                       ← Webview UI (Vanilla JS + CSS, no React)
│   ├── app.js                    ← Main UI coordinator (slim orchestrator)
│   ├── vscode-ipc.js             ← VS Code IPC wrapper
│   ├── icons.js                  ← All webview SVG markup (single source)
│   ├── dropdown-utils.js         ← Keeps open dropdown menus inside the viewport
│   ├── tooltip-utils.js          ← Keeps CSS tooltips inside the viewport
│   ├── html-utils.js             ← The single HTML escaper (escapeHtml / escapeAttr)
│   ├── chat-input.js             ← ContentEditable rich-text input
│   ├── message-renderer.js       ← Chat messages, welcome screen and loading state
│   ├── tool-card.js              ← Tool execution cards: bash, edit, read, write
│   ├── state.js                  ← StateManager for tool execution tracking
│   ├── session-sidebar.js        ← Session history panel
│   ├── session-utils.js          ← Session metadata for the history and recent lists
│   ├── attachment-manager.js      ← File attachments: image paste, file picker, previews
│   ├── picker-menu.js             ← Shared dropdown list (rows, highlight, keyboard)
│   ├── file-mention.js            ← "@" file picker in the composer
│   ├── model-picker.js            ← Model dropdown, search, selection
│   ├── thinking-level-picker.js   ← Thinking level dropdown, selection
│   ├── cost-monitor.js           ← Cost/token display, context visualization
│   ├── command-palette.js        ← Command palette (button + autocomplete)
│   ├── tree-panel.js             ← Conversation tree panel (navigation, labeling)
│   ├── prompt-autocomplete.js    ← Slash-command filtering for the command palette
│   ├── panels.js                 ← Settings, About, Accounts, History, Skills panels
│   ├── themes.js                 ← No-op stub (VS Code handles theming natively)
│   ├── markdown.js               ← Markdown → HTML renderer
│   ├── syntax-highlighter.js     ← Shiki wrapper for fenced code blocks
│   └── style.css                 ← All styles using CSS variables
├── docs/
│   ├── architecture.md           ← Full system design and data flows
│   ├── ipc-protocol.md           ← Complete message protocol specification
│   ├── pi-sdk.md                 ← Pi SDK usage patterns for this project
│   ├── TASKS.md                  ← Granular task checklist
│   └── ROADMAP.md                ← Milestone-level project roadmap
├── assets/
│   └── phi-icon.png              ← Extension icon (128x128, dark background)
├── scripts/
│   ├── build-ext.mjs             ← Bundles extension host (Node.js/esbuild)
│   ├── build-num.mjs             ← Auto-increments build metadata
│   └── release.mjs               ← Release automation (version, changelog, tag)
├── AGENTS.md                     ← THIS FILE — master guide for AI agents
├── README.md                     ← User-facing documentation
├── package.json                  ← Extension manifest + dependencies
├── tsconfig.json                 ← TypeScript compiler config
└── .vscodeignore                 ← Files excluded from extension package
```

---

## Tech Stack

| Layer | Technology | Reason |
|---|---|---|
| Extension host language | TypeScript | Type-safe VS Code API access |
| Pi agent engine | `@earendil-works/pi-coding-agent` | The Pi SDK — runs in extension host only |
| UI framework | Vanilla JS + CSS | No build complexity for webview |
| Webview bundler | `esbuild` | Fast, zero-config, single-file output |
| Syntax highlighting | `shiki` | Offline TextMate grammar highlighting in the webview |
| TypeScript compiler | `tsc` | Type checking (`pnpm run typecheck`) |
| VS Code types | `@types/vscode` | Full type coverage for VS Code API |

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                        VS CODE PROCESS                           │
│                                                                   │
│  ┌───────────────────────────────────────────────────────────┐   │
│  │              EXTENSION HOST  (Node.js)                    │   │
│  │                                                           │   │
│  │  extension.ts      ← activate() / deactivate()           │   │
│  │  agent-manager.ts  ← createAgentSessionRuntime(), Pi events │  │
│  │  panel-manager.ts  ← WebviewPanel lifecycle               │   │
│  │  ipc-bridge.ts     ← message routing                     │   │
│  │  editor-context.ts ← vscode.window, workspace, git       │   │
│  │  env-manager.ts    ← Phi-local provider environment      │   │
│  │  credential-store.ts← File-backed credential store      │   │
│  │  commands.ts       ← vscode.commands                     │   │
│  │                                                           │   │
│  └───────────────┬───────────────────────────────────────────┘   │
│                  │  panel.webview.postMessage()                   │
│                  │  panel.webview.onDidReceiveMessage()           │
│                  │  (VS Code IPC — THE ONLY CHANNEL)             │
│  ┌───────────────▼───────────────────────────────────────────┐   │
│  │              WEBVIEW  (Chromium sandbox)                  │   │
│  │                                                           │   │
│  │  index.html           ← HTML shell with CSP nonce        │   │
│  │  app.js               ← UI coordinator (slim)            │   │
│  │  vscode-ipc.js        ← acquireVsCodeApi() wrapper       │   │
│  │  icons.js             ← All webview SVG markup           │   │
│  │  dropdown-utils.js    ← Dropdown viewport clamping       │   │
│  │  tooltip-utils.js     ← Tooltip viewport clamping        │   │
│  │  html-utils.js        ← The single HTML escaper          │   │
│  │  chat-input.js        ← ContentEditable input            │   │
│  │  message-renderer.js  ← Messages, welcome, loading       │   │
│  │  tool-card.js         ← Tool execution cards             │   │
│  │  state.js             ← Tool execution state tracking    │   │
│  │  session-sidebar.js   ← Session history panel            │   │
│  │  session-utils.js     ← Session metadata for lists       │   │
│  │  attachment-manager.js ← File attachments (images + files)  │   │
│  │  picker-menu.js      ← Dropdown rows + keyboard nav         │   │
│  │  file-mention.js     ← "@" file picker in the composer     │   │
│  │  model-picker.js ← Model dropdown + selection            │   │
│  │  thinking-level-picker.js ← Thinking level dropdown      │   │
│  │  cost-monitor.js      ← Cost/token/context viz           │   │
│  │  command-palette.js   ← Command palette (button + "/")   │   │
│  │  tree-panel.js        ← Conversation tree                │   │
│  │  prompt-autocomplete.js ← Slash-command filtering        │   │
│  │  panels.js            ← Side panels (settings, etc.)     │   │
│  │  themes.js            ← No-op (VS Code theming)          │   │
│  │  markdown.js          ← Markdown → HTML                  │   │
│  │  syntax-highlighter.js ← Shiki wrapper                   │   │
│  │  style.css            ← All visual styles                │   │
│  └───────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
```

**The two environments cannot share memory or modules.** Communication is message-only.

---

## IPC Message Protocol (Summary)

Full specification: `docs/ipc-protocol.md`

### Webview → Extension Host

| Message type | Purpose |
|---|---|
| `prompt` | Send user message (text + optional images) to Pi |
| `abort` | Cancel the current Pi turn |
| `request_sync` | Request full state snapshot on webview load |
| `get_sessions` | Fetch session list for current project |
| `switch_session` | Switch to a different session file |
| `new_session` | Create a new Pi session |
| `delete_session` | Delete a session file (routed to `phi.deleteSession`; trash-aware with modal confirm) |
| `get_state` | Request model, thinking level, auto-compaction state |
| `get_available_models` | Fetch list of all available models |
| `set_model` | Switch to a different model (provider + modelId) |
| `set_thinking_level` | Set an explicit thinking level, returns effective level |
| `compact` | Trigger context compaction |
| `set_auto_compaction` | Enable/disable auto-compaction |
| `get_session_stats` | Fetch session statistics (messages, tokens, cost) |
| `login` | Trigger unified provider login/setup (subscription OAuth + API-key/setup providers) |
| `logout` | Trigger OAuth logout (with providerId: confirm direct provider logout; without providerId: QuickPick) |
| `get_accounts` | Fetch OAuth + discovered API-key provider status |
| `add_api_key` | Open direct API-key setup flow (provider picker + masked input) |
| `remove_api_key` | Remove a stored API key (with providerId: confirm direct removal; without providerId: QuickPick) |
| `get_tree` | Fetch conversation tree structure |
| `navigate_tree` | Navigate to a tree node (with optional branch summary) |
| `set_label` | Set or clear a label on a tree entry |
| `get_skills` | Fetch loaded skills list |
| `get_project_files` | Fetch every file of the project for the `@` picker |
| `open_url` | Open a URL in the user's browser |
| `open_file_picker` | Open native VS Code file picker to attach files |
| `ui_focus` | Webview gained/lost focus (drives the `phi.chatFocused` context key) |
| `ui_draft` | Webview composer has/cleared an unsent draft (drives native Move/Discard/Cancel modal on switch or new chat) |

### Extension Host → Webview

| Message type | Purpose |
|---|---|
| `pi_event` | Raw Pi SDK `AgentSessionEvent` forwarded to webview |
| `sync` | Full state snapshot (current branch history including compaction markers, isStreaming, model, cwd) |
| `sessions_list` | Array of `SessionSummary` (trimmed `SessionInfo`, no transcript text) for the current project |
| `session_loading` | Announce that a conversation is being opened (shows the loading state) |
| `editor_context` | Active file, selection, language, diagnostics from VS Code |
| `add_context` | Context block from editor selection or file (right-click / Cmd+Shift+L) |
| `prefill_input` | Prefill the chat input with text (Ask About Selection) |
| `focus_input` | Focus the message input when the Phi view becomes visible |
| `rpc_response` | Response to RPC commands (get_state, set_model, etc.) |
| `accounts_list` | OAuth providers + discovered API-key providers with active status |
| `tree_data` | Flat array of serialized session tree nodes + current leaf ID |
| `navigate_result` | Result of tree navigation (success/cancelled) |
| `open_tree` | Signal webview to open the tree panel |
| `skills_data` | Array of loaded skills with name and description |
| `project_files` | Workspace-relative path of every project file (for the `@` picker) |
| `add_image_attachment` | Base64 image data from file picker for preview rendering |

---

## VS Code Commands

| Command ID | Title | Keybinding | When |
|---|---|---|---|
| `phi.openChat` | Phi: Open Chat | `Cmd+Shift+L` / `Ctrl+Shift+L` | Always |
| `phi.addSelectionToChat` | Phi: Add to Chat | `Cmd+Shift+=` / `Ctrl+Shift+=` | `editorHasSelection` |
| `phi.addFileToChat` | Phi: Add File to Chat | — | Explorer right-click (files only) |
| `phi.askAboutSelection` | Phi: Ask About Selection | — | `editorHasSelection` |
| `phi.newSession` | Phi: New Chat | `Cmd+N` / `Ctrl+N` | `phi.chatFocused` (webview has focus) |
| `phi.abortSession` | Phi: Abort Current Turn | `Escape` | Panel focused |
| `phi.login` | Phi: Login | — | Always |
| `phi.logout` | Phi: Logout | — | Always |
| `phi.addApiKey` | Phi: Add API Key | — | Always |
| `phi.removeApiKey` | Phi: Remove API Key | — | Always |
| `phi.openTree` | Phi: Open Conversation Tree | — | Always |

---

## Pi SDK Integration Rules

Full reference: `docs/pi-sdk.md`

1. **Only `src/agent-manager.ts` imports from `@earendil-works/pi-coding-agent`.** No other file may import the Pi SDK directly.

2. **Phi uses `AgentSessionRuntime` for session replacement.** `newSession()` / `switchSession()` must go through the runtime, not `AgentSession`.

3. **After runtime session replacement, re-bind event subscriptions.** `runtime.session` changes after `newSession()` / `switchSession()`.

4. **`session.prompt()` throws if called during streaming** without a `streamingBehavior` option. Always check `session.isStreaming` first, or use `steer()` / `followUp()`.

5. **Sessions persist automatically** to `~/.pi/agent/sessions/`. No manual save needed.

6. **`SessionManager.list(cwd)` returns only sessions for the current project.** Do not filter client-side.

7. **Image data must have the `data:` prefix stripped** before passing to the SDK. The SDK expects raw base64, not data URIs.

8. **Call `await runtime.dispose()` in `deactivate()`.** Failing to do so leaks the agent process.

9. **Mirror Pi's `/login` provider discovery from public SDK methods only.** Use `modelRuntime.getProviders()`, `modelRuntime.getAvailableSnapshot()`, and `modelRuntime.getProviderAuthStatus()` instead of hardcoding API-key providers or importing Pi's internal interactive-mode code. `AuthStorage` was removed in pi-coding-agent 0.80.8; use `ModelRuntime` + `FileCredentialStore` instead.

10. **Initialize `EnvManager` before `AgentManager`.** Phi-local provider env vars must be applied to `process.env` before the Pi SDK runtime/model registry initializes.

11. **After auth changes, reconcile the active model before refreshing the UI.** Logout/API-key removal can invalidate the current model. Switch to another available model if possible; otherwise reset `session.state.model` to the unauthenticated `unknown` sentinel (matching `pi-agent-core`'s `DEFAULT_MODEL`, never `undefined`) so the header falls back to Login/Setup without breaking `1.9.1+`'s `AgentSession._promptModel()`.

---

## Development Rules

1. **No WebSocket.** IPC is the only communication channel. `public/vscode-ipc.js` wraps `acquireVsCodeApi()`.

2. **No React, no Vue, no framework.** The webview uses vanilla JS. This avoids a build pipeline for the frontend and keeps things simple. If a component pattern is needed, use plain ES6 classes.

3. **Pi SDK stays in the extension host.** Never import `@earendil-works/pi-coding-agent` in any `public/` file. It is a Node.js library and will fail in Chromium.

4. **Use `--vscode-*` CSS variables for everything.** Every color, border, and shadow must use VS Code's built-in CSS variables (e.g. `var(--vscode-editor-background)`, `var(--vscode-foreground)`). No hardcoded `#hex` or `rgb()` in component styles. No custom theme definitions — the extension follows the user's VS Code theme automatically.

5. **One panel at a time.** `panel-manager.ts` enforces that only one Phi WebviewPanel exists. If `phi.openChat` is called while a panel already exists, reveal the existing one — never create a second.

6. **Content Security Policy is mandatory.** The webview HTML must include a strict CSP with a nonce. All `<script>` tags must use the same nonce. No inline event handlers (`onclick=`, `onerror=`, etc.). VS Code enforces this.

7. **All assets load from `extensionUri`.** No CDN imports. No external URLs. VS Code's CSP and offline requirements both demand this. Use `webview.asWebviewUri()` to convert file paths to webview-safe URIs.

8. **`editor-context.ts` is read-only.** It reads VS Code state but never modifies the editor, never calls `vscode.workspace.applyEdit()`, never writes files. All file modifications go through Pi's built-in tools (`bash`, `edit`, `write`).

9. **`sendMessage(text)` must always receive a string.** Guard against Event objects being passed accidentally — use `typeof text === 'string' ? text : chatInput.getText()`.

10. **Update docs when you change things.** See the "Documentation Is Your Responsibility" section at the top.

11. **No inline event handlers — ever.** VS Code's CSP blocks `onclick="..."`, `onerror="..."`, etc. in webview HTML. Always use `element.addEventListener('click', ...)`. This applies to both generated HTML strings and DOM element creation. If you use `innerHTML`, the content must not contain event handler attributes.

12. **Use CSS tooltips, not `title` attributes.** Native `title` tooltips are unreliable in VS Code webviews (inconsistent timing, sometimes don't show). Use `data-tooltip` or `data-error` attributes with CSS `::after` pseudo-elements instead.

13. **Use `data-*` attributes for DOM-stored metadata.** Don't rely on `title` or other standard attributes for storing data the JS needs to read back (e.g. error messages for copy). Use `dataset.*` properties.

14. **Cache-bust webview assets.** Webview JS/CSS can be cached aggressively by VS Code. `panel-manager.ts` appends `?v=${Date.now()}` to script and style URIs to force fresh loads after rebuilds.

15. **Don't auto-commit — let the user decide.** After completing a task, mention at the end of the response that there are uncommitted changes and suggest a conventional commit message. If the user's next request is **related** to the same uncommitted work (follow-up fix, tweak, refinement), do the work and update the suggested commit message. If the user's next request is **unrelated** (different feature, different bug), **check `git status` first** — if there are any uncommitted changes (whether made by the agent or the user manually), **stop and ask to commit first** before starting new work. Commit messages use conventional format because the release system (`scripts/release.mjs`) reads git history to auto-detect the version bump level:
    - `feat:` → triggers a **MINOR** version bump (e.g. 0.2.0 → 0.3.0)
    - `fix:`, `docs:`, `chore:`, `ui:`, `refactor:` → triggers a **PATCH** bump (e.g. 0.2.0 → 0.2.1)
    - Use the format: `type: short description` (e.g. `feat: add skills panel`, `fix: z-index on about modal`)
    - Group related changes into one commit; don't leave uncommitted work across unrelated tasks.

16. **Visibility toggles need an `else` branch.** Any `_update*()` method that conditionally adds a `visible` class must also have an `else` branch that removes it and clears the element content. Otherwise, stale data stays visible after state resets (e.g. switching sessions). Similarly, `handleSync()` must fully reset UI components before restoring the new session's state — don't assume a prior `reset()` call has already run.

17. **Send flat arrays, not deeply nested trees.** The VS Code webview `postMessage` uses structured cloning. If an object is too deeply nested (e.g., a tree with ~1,500 levels), structured clone fails silently with `Uncaught TypeError: Cannot read properties of null (reading 'channel')` inside VS Code's core. Always flatten recursive structures into arrays (e.g., using `parentId`/`childIds`) before sending via IPC.

18. **Distinguish OAuth vs API-key credentials by stored credential type, not just `has()`.** Providers like `anthropic` support both flows under the same provider ID. Use `credentialStore.getSync(providerId)?.type` when deciding whether something is "logged in" or has a stored API key, or the Accounts UI will place providers in the wrong section.

19. **Header model state must clear on no-auth states.** If auth changes leave Phi with zero available models, the webview model control must reset to a Login/Setup affordance. Don’t leave stale model labels or stale context-window state visible after logout.

20. **Store Phi-local provider env values in VS Code SecretStorage.** Do not put env secrets in webview localStorage or plain JSON. `env-manager.ts` may apply values to `process.env`, but it must preserve the original global env snapshot so users can switch between global and Phi-local values.

21. **Never commit OAuth client IDs/secrets or API credentials, even if copied from upstream or base64-encoded.** Public source must use env vars/SecretStorage prompts for provider credentials. GitHub push protection scans encoded values too, and blocked commits must be rewritten out of history.

22. **Direct imports need direct dependencies.** If Phi source imports a package directly, list it in `package.json` dependencies even if it also exists transitively. pnpm's strict node_modules layout can make transitive-only imports fail during esbuild bundling.

23. **Register built-in OAuth flows in the single-file bundle.** `@earendil-works/pi-ai` uses bundler-opaque dynamic imports for Node-only OAuth modules. Phi must call `registerBunOAuthFlows()` from `@earendil-works/pi-ai/bun-oauth` before creating `ModelRuntime`; otherwise installed builds try to import missing `dist/<provider>.js` files during subscription login.

24. **Forward OAuth device-code notifications to the browser opener.** Providers such as GitHub Copilot, Kimi Code, and xAI emit `AuthEvent` entries with `type: "device_code"`, not `auth_url`. The `LegacyLoginAdapter` must map their `verificationUri` and `userCode` to Phi's host auth callback so the login page opens and the user knows which code to enter.

25. **Do not double-refresh after auth mutations.** `ModelRuntime.login()` and Phi's logout/API-key mutation paths already refresh provider availability. After a command auth change, reconcile the selected model with `{ refresh: false }`; repeating the provider refresh can cause unnecessary network work and leave slower OAuth flows such as GitHub Copilot appearing stuck.

26. **Update Pi SDK version across all documentation on every Pi migration.** Whenever migrating or upgrading `@earendil-works/pi-coding-agent` (and companion packages), you must update the version across all locations:
    - `package.json` (`@earendil-works/pi-*` dependencies)
    - `README.md` (top badges: `Pi SDK-<version>-purple`, and body text under `Relation to Pi`)
    - `docs/pi-sdk.md` (header version notice, package versions snippet, and add a new Migration notes entry)
    - `docs/TASKS.md` (add/check off task under Packaging & Local Install)
    - `docs/ROADMAP.md` (update SDK upgrade summary)
    - Build output: Run `pnpm run build` so `scripts/build-num.mjs` updates `src/version.ts` and `public/version.js` with the new Pi SDK version.

27. **Every `<button>` inside the composer `<form>` needs an explicit `type`.** A `<button>` without `type` defaults to `type="submit"`, so it submits `#chat-form` and sends the drafted message. This bit us when the model/thinking dropdown triggers moved from the header into the composer. Same for inputs inside the form: pressing Enter can trigger implicit form submission, so their `keydown` handlers must `preventDefault()`. As a safety net, `ChatInput`'s submit handler ignores any submit whose `submitter` is not `#send-btn`, and only `#send-btn` may be `type="submit"`.

28. **Icons never live in templates or components.** Every `<svg>` comes from `public/icons.js` (`icons.close(16)`, `icons.robot({ className: 'selector-icon' })`). Keep ids, classes, `type`, `aria-label`, `data-tooltip` and layout styling in the markup/CSS that owns them — the module is markup only, parameterised by size (and `pct` for the donut). The extension host imports it too, typed through `src/icons.d.ts` — a new icon must be declared there as well, or `pnpm run typecheck` fails only when the host starts using it (esbuild does not typecheck, so the bundle builds fine until then).

29. **Scope global keybindings with a `when` clause instead of catching keys in the webview.** VS Code forwards every keydown from a webview iframe to the workbench keybinding service (`did-keydown`), so a `Ctrl+N`/`Cmd+N` handler in `public/app.js` fires *and* the workbench runs its own `New File` default. Declare the shortcut in `package.json` with `"when": "phi.chatFocused || (activeViewlet == 'workbench.view.extension.phi-sidebar' && sideBarFocus) || (activeAuxiliary == 'workbench.view.extension.phi-sidebar' && auxiliaryBarFocus)"` — the native context keys keep the key routed to Phi (instead of falling through to VS Code's "New File") while Phi's container is focused but the extension host has not finished registering the command. Webview-side `keydown` handlers are only safe for keys VS Code does not bind (e.g. `Escape`, `/`).

30. **Never use `focusedView == 'phi.chatView'` to detect Phi focus — use `phi.chatFocused`.** A webview *view* is rendered as an absolutely-positioned overlay appended to the workbench root, anchored over the view pane, so the pane's DOM focus tracker never sees the iframe's focus and `focusedView` stays unset (unlike webview *editors*, which do set `activeWebviewPanelId`). Phi therefore reports `window` focus/blur from `public/app.js` (`ui_focus`) and `ipc-bridge.ts` mirrors it into the `phi.chatFocused` context key, cleared on view hide/dispose. Because VS Code can restore the view without delivering a `focus` event (and the host resets the key on hide), a `pointerdown` re-asserts focus with `force`, and the boot path reports `document.hasFocus()`.

31. **A new Pi session is never an empty branch.** Pi appends `model_change` and `thinking_level_change` entries when a session is created (`dist/core/sdk.js`, "Save initial model and thinking level for new sessions"). Never use `entries.length` to detect an empty conversation — it is always > 0, and `renderHistory()` skips metadata entries, which left the messages pane blank and made the welcome/empty state unreachable. Use `hasConversation()` from `public/session-utils.js` (`message` / `compaction` / `branch_summary` entries only).

32. **Register commands synchronously, before anything in `activate()` awaits.** A keybinding whose command is not registered does nothing, so `registerCommands(ctx)` is the first statement — before `EnvManager.initialize()`, `PanelManager.initialize()`, `IpcBridge.initialize()` and the awaited Pi runtime boot. The window *before* that cannot be closed: until the extension host reports our manifest, nothing declared under the `contributes` key exists yet, so `Cmd/Ctrl+N` belongs to VS Code's "New File". VS Code's own chat swallows that key only because it is core, not an extension. Keep `activationEvents` as `["onStartupFinished"]`: `onView:phi.chatView` is generated from `contributes.views` and appended to the trigger set (a set of independent events — whichever fires first), so the panel still activates on layout restore, earlier than `startupFinished`; listing it by hand is redundant and warns. Do not switch to `["*"]`: it does not help and makes `vsce` warn about startup cost.

33. **Session switch/create must not refresh provider auth.** `reconcileModelAfterAuthChange()` defaults to `{ refresh: true }`, which hits the network for dynamic providers. Auth has not changed when the user switches or creates a session, so pass `{ refresh: false }` there — `runtime.switchSession()` already costs a session-file read plus a services rebuild. Only login/logout/API-key mutations (and startup) should refresh.

34. **Dropdown option lists are `PickerMenu`.** The model picker, the thinking-level picker and the `@` file picker share one row renderer and one keyboard handler (`public/picker-menu.js`); a new option list renders its rows through it instead of rebuilding the markup. Filtering stays with the owner — the menu only builds rows and moves the highlight.

35. **Overlays inside the composer own Enter through `chatInput.setSuggestionsActive(owner, true)`.** `ChatInput` keeps a set of owners, so the `/` palette closing cannot re-enable Enter-to-send while the `@` picker is still on screen (and vice versa). Never toggle a single shared boolean.

36. **`@` mention detection looks at the caret, not at `textContent` alone.** The query is the plain text between the last `@` before the caret and the caret; it ends at a space or a line break (`br` / new block — `textContent` has no character for either), when the `@` is deleted, or when the `@` sits inside a `.context-ref` chip. Skipping the chip check makes backspacing next to a chip re-open the picker whenever the file path itself contains an `@` (e.g. `src/@types/foo.d.ts`), because the chip's own text then looks like a query.

37. **Tooltips inside a scrolling box use `data-tooltip-float`.** The `has-tooltip` `::after` is clipped by the scrolling ancestor (e.g. `#message-input`) and adds scroll bars to it; `tooltip-utils.js` places a `position: fixed` element for those triggers instead.

38. **`findFiles` does not read `.gitignore`.** For "every project file" use `git ls-files -z --cached --others --exclude-standard` in the workspace root (fast, honours ignore rules, includes untracked non-ignored files) and fall back to `vscode.workspace.findFiles` when git cannot answer. `findFiles2` with `useIgnoreFiles` is proposed-only and cannot be used on stable VS Code. Subtract `git ls-files -d` so files deleted but not staged yet are not offered.

39. **HTML escaping has exactly one home: `public/html-utils.js`.** `escapeHtml()` for text between tags, `escapeAttr()` for text inside a double-quoted attribute value. Never re-add a local `escapeHtml`/`_esc` helper: the copies drifted (only some escaped `"`), which is why session titles and skill names could break their own attributes.

40. **Clickable editor selection actions use `CodeLens`, never `TextEditorDecorationType`.** VS Code's `createTextEditorDecorationType` (`after` pseudo-element) cannot receive click events — even with `cursor: pointer`, clicking it just moves the text caret and clears the selection. Use `vscode.languages.registerCodeLensProvider` anchored above `selection.start.line` (gated by `phi.showSelectionAction`) for a native single-click action across macOS, Windows, and Linux.

41. **Queue command-driven webview messages with `PanelManager.sendWhenReady()`.** Commands that reveal the Phi view and immediately post composer updates (`add_context`, `prefill_input`) can run before the webview finishes booting on first open. Calling `PanelManager.send()` directly drops the message or lets the initial `sync`'s `chatInput.clear()` wipe it. `PanelManager.sendWhenReady()` queues messages until `IpcBridge` calls `PanelManager.markReady()` right after `sendSync()` on `request_sync`.

42. **Never assign `undefined` to `session.state.model`.** Pi `1.9.1+` added `AgentSession._promptModel()`, which destructures `{ id, name, provider }` from `this.agent.state.model` whenever the system prompt is read or rebuilt (including asynchronous MCP tool registrations). Upstream `pi-agent-core` always initializes `state.model` to `DEFAULT_MODEL` (`provider: "unknown"`), never `undefined`. When zero authenticated models remain, assign `UNAUTHENTICATED_MODEL_SENTINEL` in `src/agent-manager.ts` instead of `undefined` so `resolveCurrentAvailableModel()` still returns `null` without risking a `TypeError`.

43. **Never use `--vscode-progressBar-background` as a muted or empty bar track.** In VS Code themes, `--vscode-progressBar-background` is the *filled* progress accent (bright blue, matching `--vscode-focusBorder`), not an empty track. Using it behind a transparent "Available" segment made free context look identical to the Input segment; use a low-opacity foreground mix (such as `color-mix(in srgb, var(--vscode-descriptionForeground) 30%, transparent)`) shared between the bar track and its legend dot instead.

---

## Styling Rules

- All styles live in `public/style.css`
- **All CSS uses VS Code's built-in `--vscode-*` CSS variables** — no custom theme definitions
- The extension automatically follows the user's VS Code theme (dark, light, high contrast)
- There is no theme picker — theming is handled entirely by VS Code
- `themes.js` exists as a no-op stub (exports empty functions to avoid breaking imports)
- Scrollbars: use `::-webkit-scrollbar` with `width: 6px`, `var(--vscode-scrollbarSlider-background)` thumb

---

## Build System

```bash
# Install dependencies (pnpm preferred — uses hard-linked global store, saves disk & time)
pnpm install              # or: npm install

# Build everything (extension host + webview)
pnpm run build            # or: npm run build

# Type check only (no output)
pnpm run typecheck        # or: npx tsc --noEmit

# Watch mode during development
pnpm run watch            # or: npm run watch

# Package into a .vsix for local install or publishing (automatically runs build)
pnpm run package          # or: npm run package

# Install locally (no marketplace needed)
code --install-extension phi-agent-[EXTENSION_VERSION].vsix
#Example: code --install-extension phi-agent-0.2.1.vsix

# Launch Extension Development Host (press F5 in VS Code)
# Configured in .vscode/launch.json
```

**Release workflow:**
```bash
# Check current version status (queries Open VSX API)
pnpm run release:status

# Release — one command does everything (must be on master branch):
#   1. Queries Open VSX for production version
#   2. Auto-detects bump level from conventional commits
#   3. Shows full summary and changelog preview
#   4. Asks for confirmation before proceeding
#   5. Bumps package.json + README.md
#   6. Generates CHANGELOG.md section from git history
#   7. Commits: "release: v0.3.0"
#   8. Creates git tag: v0.3.0
#   9. Pushes commit + tag to origin
#   → GitHub Actions automatically builds, publishes to Open VSX, creates GitHub Release
pnpm run release

# Force a specific bump level
pnpm run release -- patch
pnpm run release -- minor
```

**CI/CD (GitHub Actions):**
- `.github/workflows/publish.yml` — triggered on `v*` tag push
- Validates tag matches `package.json` version (safety net)
- Runs `typecheck` → `package` → `ovsx publish` → creates GitHub Release with auto-generated changelog
- Requires `OVSX_PAT` secret in GitHub repo settings (Settings → Secrets → Actions)

**Version management:**
- `scripts/release.mjs` — one-command release: queries Open VSX API, bumps, generates changelog, commits, tags, asks to push
- `.github/workflows/publish.yml` — CI/CD: builds, publishes to Open VSX, creates GitHub Release on tag push
- Bump level auto-detected from git history:
  - `feat:` commits → **MINOR** bump (0.2.0 → 0.3.0)
  - Only `fix:`, `docs:`, `chore:`, `ui:`, `refactor:` → **PATCH** bump (0.2.0 → 0.2.1)
  - If `package.json` version > production → already bumped, no change needed
- **ALWAYS run `pnpm run release:status` before preparing a release** to check if a bump is needed

**Build details:**
- `build` — first runs `scripts/build-num.mjs` to auto-increment `.build-number` and generate `src/version.ts` / `public/version.js` with base version plus build metadata, then runs `build:ext` and `build:web`
- `build:ext` — runs `scripts/build-ext.mjs` to bundle `src/extension.ts` + all dependencies (including Pi SDK) into a single `dist/extension.js` via esbuild (ESM, Node.js, minified).
- `build:web` — bundles `public/app.js` (and all its module imports) into `dist/public/app.js` via esbuild (ESM) + copies `style.css`
- `vscode` is marked as external (provided by VS Code at runtime)

**Output structure after build:**
```
dist/
├── extension.js       ← bundled extension host (includes Pi SDK)
└── public/
    ├── app.js         ← bundled webview JS
    └── style.css      ← (copied, not bundled)
```

---

## Reference

| Resource | Path | What It Provides |
|---|---|---|
| **Pi SDK docs** | `docs/sdk.md` (bundled with `@earendil-works/pi-coding-agent`) | All Pi SDK patterns and event types |
| **Pi extension API** | `docs/extensions.md` (bundled with `@earendil-works/pi-coding-agent`) | AgentSessionEvent shapes |

---

## Task & Roadmap Tracking

Tasks and roadmap are tracked in dedicated files. **Always update them when you complete work or identify new tasks.**

- **`docs/TASKS.md`** — granular checklist of everything done and everything pending
- **`docs/ROADMAP.md`** — milestone-level view of where the project is heading

When you finish a task: check it off in `docs/TASKS.md` and update the "Current Status" line in `docs/ROADMAP.md` if a milestone has been reached.

