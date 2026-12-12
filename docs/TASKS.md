# Phi — Task Tracker

This file tracks all tasks for the Phi project.
**Agents: update this file whenever you complete a task or identify a new one.**

---

## ✅ Done

### Project Scaffold
- [x] Project directory created at `/Users/macbook/StudioProjects/phi/`
- [x] `package.json` — extension manifest, scripts, dependencies
- [x] `tsconfig.json` — TypeScript compiler config (ESM, Node16 module resolution)
- [x] `.vscodeignore` — files excluded from `.vsix` package

### Documentation
- [x] `AGENTS.md` — master AI agent guide with doc-update mandate
- [x] `README.md` — user-facing project description
- [x] `docs/architecture.md` — full system design and data flows
- [x] `docs/ipc-protocol.md` — complete message protocol specification
- [x] `docs/pi-sdk.md` — Pi SDK usage patterns for this project
- [x] `docs/TASKS.md` — this file
- [x] `docs/ROADMAP.md` — project roadmap

### Extension Host (`src/`)
- [x] `src/extension.ts` — `activate()` / `deactivate()` entry point
- [x] `src/agent-manager.ts` — Pi SDK session lifecycle wrapper
- [x] `src/panel-manager.ts` — WebviewPanel creation with CSP nonce
- [x] `src/ipc-bridge.ts` — message routing between webview and extension host
- [x] `src/editor-context.ts` — reads VS Code selection, diagnostics (read-only)
- [x] `src/commands.ts` — all VS Code commands registered
- [x] `src/utils.ts` — `getNonce()` helper for Content Security Policy
- [x] `src/legacy-google/oauth-credentials.ts` — resolves legacy Google OAuth credentials from build-time injection or runtime env/SecretStorage

### Webview UI (`public/`)
- [x] `public/vscode-ipc.js` — `acquireVsCodeApi()` wrapper (replaces WebSocket)
- [x] `public/app.js` — main UI coordinator (basic version)
- [x] `public/chat-input.js` — ContentEditable rich-text input
- [x] `public/message-renderer.js` — message DOM rendering
- [x] `public/markdown.js` — Markdown → HTML renderer
- [x] `public/syntax-highlighter.js` — Shiki wrapper for fenced code blocks
- [x] `public/style.css` — basic styles

### Build & Launch
- [x] `pnpm install` succeeds
- [x] `pnpm run build` compiles with no TypeScript errors
- [x] F5 launches Extension Development Host
- [x] Webview panel opens via `Cmd+Shift+L`
- [x] Basic prompt → Pi response round-trip works

---

## 🔲 Pending

### Full Feature Set

> **Principle:** Phi is a standalone VS Code extension — Pi SDK runs directly in the extension host.
> All communication uses VS Code IPC (`VscodeIPC.send()` → `ipc-bridge.ts` → `agent-manager.ts` → Pi SDK).
>
> **Not included:** File browser (VS Code has Explorer), code editor pane (VS Code IS the editor),
> launcher/project picker (VS Code workspaces), PWA/service worker/manifest, mobile UI,
> custom theme picker (VS Code handles theming natively).

#### Tool Cards — `public/tool-card.js`, `public/state.js` ✅
- [x] Create `public/state.js` — StateManager for tracking tool execution state
- [x] Create `public/tool-card.js` — ToolCardRenderer
- [x] Wire `tool_execution_start/update/end` events in `app.js` → ToolCardRenderer
- [x] Add tool card CSS to `style.css`
- [x] Collapsible cards with chevron toggle (fixed CSP: uses addEventListener, not inline onclick)
- [x] Tool name + args preview in header (path for read/edit/write, command for bash)
- [x] Live streaming output while tool runs
- [x] Spinner while running, hidden when done (no text status labels)
- [x] Diff view for `edit` tool (red removed, green added)
- [x] Copy output button
- [x] Auto-collapse on completion

#### Header Bar ✅
- [x] Add header bar to webview HTML (in `panel-manager.ts` `buildWebviewHtml()`)
- [x] Model dropdown (label + chevron, dropdown with search)
- [x] ~~Thinking level button (cycles off/low/medium/high)~~ — REMOVED: replaced by the thinking level dropdown
- [x] Thinking level dropdown (explicit level, options from the current model)
- [x] New Chat button
- [x] `Cmd/Ctrl+N` shortcut for a new session (only while the Phi webview is focused)
- [x] History button (opens session history panel)
- [x] Settings button (opens settings panel)

#### Session Switch Feedback ✅
- [x] Loading state (spinner + label) while a session is opening — new chat or switching
- [x] Spinner is delayed for switches (a new chat shows it at once); a retry hint replaces it if the session never opens
- [x] Action that fails in the webview surfaces an error message instead of nothing
- [x] Switching and new chat no longer trigger a provider model refresh (network) — only auth changes do
- [x] Native VS Code modal confirmation (`Move Draft` / `Discard Draft` / `Cancel`) when switching sessions or starting a new chat with an unsent composer draft

#### Recent Sessions on the Empty State ✅
- [x] Fix: the empty state never showed — a new Pi session always carries `model_change` entries, so counting entries is not a conversation test
- [x] Empty chat lists the last 5 conversations ("Recent sessions"), like VS Code's native chat agent
- [x] Rows show title + relative time and switch to that session on click
- [x] Hidden when there is no past session to show
- [x] Shared session helpers in `public/session-utils.js`

#### Session History Panel — `public/session-sidebar.js` ✅
- [x] Create `public/session-sidebar.js` — session history panel
- [x] Overlay panel (not a sidebar — VS Code already has sidebars)
- [x] Session list grouped by project
- [x] Session search (title filter)
- [x] Session switching via IPC (`switch_session`)
- [x] Favourites (localStorage)
- [x] Time formatting (relative: "2h ago", "Yesterday")
- [x] Add history panel HTML to webview
- [x] Add history panel CSS to `style.css`

#### Settings Panel ✅
- [x] Create settings overlay panel in webview HTML
- [x] Show thinking toggle (local pref, hide/show `.thinking-block`)
- [x] ~~Thinking level cycle button~~ — REMOVED: replaced by the thinking level dropdown
- [x] Thinking level dropdown (same control as the composer footer)
- [x] Auto-compaction toggle
- [x] Experimental task alert sounds toggle (local pref for success/failure sounds, still under development/testing)
- [x] Manage Pi Extensions button opens a dedicated extension manager with enabled/disabled toggles, including the built-in legacy Google providers extension
- [x] ~~Theme grid~~ — REMOVED: VS Code handles theming natively via `--vscode-*` variables
- [x] Accounts section moved to separate Accounts panel

#### Accounts Panel ✅
- [x] Separate panel with 🔑 key icon button in header (next to ⚙️ settings)
- [x] Login / Setup button (subscription OAuth + API-key/provider setup via VS Code QuickPick)
- [x] Per-account Logout / Remove actions in the active accounts list
- [x] `Phi: Add API Key` kept as a command shortcut instead of a separate Accounts-panel button
- [x] Dynamic API-key provider discovery from Pi's model registry (built-ins + custom providers)
- [x] Guided provider env setup during Login / Setup (global env detection + Phi-local SecretStorage values)
- [x] Legacy Google OAuth client credentials are prompted/stored via env setup instead of committed in source
- [x] Legacy Google OAuth credentials can be embedded at build time via `PHI_EMBEDDED_GOOGLE_*` env vars for Pi-like release behavior
- [x] `@google/genai` declared as a direct dependency so legacy Google provider imports bundle reliably under pnpm
- [x] Shows only active accounts (logged-in OAuth + stored API keys)
- [x] Empty state: "No accounts configured"
- [x] Closes with ✕, overlay click, or Escape

#### Themes ✅ (N/A)
- [x] **Decision:** No custom themes — extension uses VS Code's built-in `--vscode-*` CSS variables
- [x] `themes.js` reduced to no-op stub (exports empty functions)
- [x] All CSS rewritten to use `--vscode-*` variables exclusively
- [x] Theme grid removed from settings panel

#### Scroll-to-Bottom Button ✅
- [x] Add floating scroll-to-bottom button in webview HTML
- [x] Show when scrolled up, hide when at bottom
- [x] "New" badge when new messages arrive while scrolled up
- [x] Add CSS for scroll button

#### Cost & Token Display ✅
- [x] Add footer below input with session cost pill and token usage button
- [x] Track `sessionTotalCost` from `message_end` usage data
- [x] Track `lastInputTokens` from usage data
- [x] Show cost pill when cost > 0
- [x] Show context percentage when token data available
- [x] Warning (60%+) and critical (80%+) color states
- [x] Keep context usage control pinned to the input footer's right edge when the cost pill is hidden
- [x] Fix oversized Input legend dot in the context window visualizer

#### Context Window Visualizer ✅
- [x] Clickable token usage → expand context visualizer
- [x] Stacked bar: Cached | Input | Available
- [x] Legend with token counts
- [x] Footer: "X% used — Xk / Xk tokens"
- [x] Fix Available bar color (muted track matching the legend dot instead of `--vscode-progressBar-background`), add `3px` min-width for small non-zero segments, switch bar tooltips to `data-tooltip-float`, and live-refresh when open

#### Command Palette ✅
- [x] Command palette reuses the settings/skills modal shell (overlay, header, close button)
- [x] Typing `/` filters that same modal (no second popup), with arrow/Enter/Escape navigation
- [x] Modal open/close keeps the `/` filter state and the Enter guard in sync (`onOpen`/`onClose`)
- [x] Single row renderer for the button and `/` flows (escaped labels, no index drift)
- [x] Command button in input area
- [x] Commands: Compact, Session Stats, Expand All Tools, Collapse All Tools
- [x] Only the alignment differs: full width, docked above the message box
- [x] Closes with the ✕, `Escape`, or a click outside the modal; the overlay shows in both modes (in `/` mode it is click-through, so the composer stays usable)

#### Keyboard Shortcuts ✅
- [x] `Escape` — abort streaming, or close open panels (settings, history, command palette, model dropdown)
- [x] `/` — focus message input (when not already in an input)

#### History Rendering Improvements ✅
- [x] Render tool cards in session history (not just user/assistant messages)
- [x] Render `toolResult` entries → attach output to tool cards
- [x] Render thinking blocks in history assistant messages
- [x] Proper content block handling (text + thinking interleaved)
- [x] Restore full current branch history after compaction instead of only compacted LLM context
- [x] Render compaction markers with expandable summaries in restored history
- [x] Syntax-highlight assistant fenced code blocks with bundled Shiki/TextMate grammar support
- [x] Replace code-block copy button inline handler with delegated `addEventListener` for CSP compliance

### New IPC Messages ✅

#### Webview → Extension Host (all implemented)
- [x] `get_state` — returns model info, thinking level, auto-compaction state, session name
- [x] `get_state` — also returns `availableThinkingLevels`
- [x] `get_available_models` — returns list of all models with provider, contextWindow
- [x] `set_model` — switch to a different model (provider + modelId)
- [x] ~~`cycle_thinking_level` — cycle thinking level, returns new level~~ — REMOVED: replaced by `set_thinking_level`
- [x] `set_thinking_level` — set an explicit thinking level, returns effective level
- [x] `compact` — trigger context compaction
- [x] `set_auto_compaction` — enable/disable auto-compaction
- [x] `get_session_stats` — returns SessionStats (message counts, token usage, cost)

#### Extension Host → Webview (all implemented)
- [x] `rpc_response` — generic response for RPC-style commands (success, data, error)
- [x] `accounts_list` — OAuth providers + API key providers with active status

### Env Manager (`src/env-manager.ts`) ✅
- [x] New provider environment manager module
- [x] Applies Phi-local provider env vars before Pi SDK initialization
- [x] Stores local env values in VS Code `SecretStorage`
- [x] Stores per-provider env preferences in VS Code global state
- [x] Detects existing global env vars from the VS Code extension host process
- [x] Guided setup for Cloudflare Workers AI (`CLOUDFLARE_ACCOUNT_ID`)
- [x] Guided setup for Azure OpenAI Responses endpoint env vars
- [x] Guided setup for Amazon Bedrock AWS profile / IAM key / bearer token env vars
- [x] Guided setup for Google Vertex AI project/location/credentials env vars
- [x] Optional `GOOGLE_CLOUD_PROJECT` setup for Google Gemini CLI paid Cloud Code Assist

### Agent Manager Additions (`src/agent-manager.ts`) ✅
- [x] `getState()` — returns `{ model, thinkingLevel, autoCompactionEnabled, sessionName }`
- [x] `getState()` — also returns `availableThinkingLevels`
- [x] `getAvailableModels()` — returns `session.modelRegistry.getAvailable()`
- [x] `setModel(provider, modelId)` — finds model and calls `session.setModel()`
- [x] ~~`cycleThinkingLevel()` — calls `session.cycleThinkingLevel()`, returns new level~~ — REMOVED: replaced by `setThinkingLevel()`
- [x] `setThinkingLevel(level)` — calls `session.setThinkingLevel()`, returns effective level
- [x] `compact()` — calls `session.compact()`
- [x] `setAutoCompaction(enabled)` — calls `session.setAutoCompactionEnabled()`
- [x] `getSessionStats()` — calls `session.getSessionStats()`
- [x] `getContextUsage()` — calls `session.getContextUsage()`
- [x] `getOAuthProviders()` — returns OAuth provider list with typed login status
- [x] `getLoginProviders(authType)` — mirrors Pi's `/login` provider discovery using OAuth providers + model registry providers
- [x] `getStoredCredentialProviders(authType)` — lists stored OAuth/API-key credentials for removal flows
- [x] `login(providerId, callbacks)` — OAuth login via `ModelRuntime.login()`
- [x] `logout(providerId)` — OAuth logout via `ModelRuntime.logout()` + `FileCredentialStore`
- [x] `getApiKeyProviders()` — returns dynamically discovered API-key providers with stored-key status
- [x] `setApiKey(providerId, key)` — saves API key to `~/.phi/auth.json`
- [x] `removeApiKey(providerId)` — removes API key from `~/.phi/auth.json`

### Bug Fixes Applied
- [x] IPC field name mismatch: `message.text` → `message.message` in ipc-bridge.ts prompt handler
- [x] CSP violation: inline `onclick` handlers in tool-card.js and message-renderer.js → replaced with `addEventListener`
- [x] Thinking block collapse broken: same CSP issue — `renderThinkingBlock` now returns DOM elements with proper event listeners
- [x] `IpcBridge.initialize()` only called in command handler, not on activation → moved to `activate()` with idempotence guard
- [x] OAuth manual code input box lingering after success → cancelled via `CancellationTokenSource`
- [x] Packaged subscription login tried to import missing `dist/<provider>.js` → statically registered Pi OAuth loaders in the single-file bundle
- [x] GitHub Copilot, Kimi Code, and xAI device-code login stayed waiting → forwarded `device_code` verification URLs to the browser opener
- [x] OAuth completion triggered redundant model refreshes → rely on `ModelRuntime.login()` refresh and reconcile without another network refresh
- [x] Shared provider IDs (e.g. Anthropic) now distinguish stored OAuth vs stored API key so accounts don’t appear in the wrong section
- [x] After auth changes, current model is reconciled to another available provider or cleared so the header can fall back to Login / Setup
- [x] Accounts panel row actions now target the clicked provider directly and ask for confirmation instead of reopening the full provider picker
- [x] Error-only assistant messages: inline layout with copy button at right (`.assistant-error-row`)
- [x] Error tooltips: CSS `::after` pseudo-element via `data-error` attribute (native `title` unreliable in webviews)
- [x] Copy button on error-only messages: `_setupCopyBtn` falls back to `.assistant-error` when `.message-content` absent
- [x] Paste broken in chat input: added Range API fallback when `document.execCommand('insertText')` fails in VS Code webview
- [x] Multiline chat input now auto-scrolls to keep the active caret line visible while typing
- [x] Pasted multiline text preserves line breaks visually in the chat input
- [x] Image paste: added missing `e.preventDefault()` to prevent double-paste
- [x] Stray `w` character in app.js line 8 caused entire webview JS to fail silently — removed
- [x] Mic/voice button removed — Web Speech API not available in VS Code webviews (Electron limitation)
- [x] Unclickable end-of-line `Chat ⌘+` selection decoration replaced with a single-click `CodeLens` above the selection (`$(comment-discussion) Phi: Add to Chat (⌘+)` / `(Ctrl++)`), fixing broken clicks, adding Phi branding, fixing Windows/Linux shortcut text, and adding `phi.showSelectionAction` setting
- [x] First-open `add_context` / `prefill_input` race fixed via `PanelManager.sendWhenReady()` / `markReady()` flushing after initial `sync`

### Context Ref Display ✅
- [x] File and directory path references in rendered messages show name only (with file or folder icon)
- [x] `renderInlineCode()` in markdown.js detects backtick-wrapped file and directory paths and renders as styled chips
- [x] Full path preserved in `title` attribute (visible on hover) and floating tooltips on all composer chips
- [x] CSS class `.context-ref-inline` styled to match input chips

### "@" File Picker ✅
- [x] Typing `@` in the composer opens a picker with every project file **and directory** — each row shows a file or directory glyph, directories also get a trailing `/`
- [x] The text typed after the first `@` filters the list (no separate search field); a further `@` is part of the query instead of restarting it
- [x] Picker stays open while the query is deleted; it closes when the `@` is deleted, when a space or a line break ends the token, or when nothing matches (nothing is shown in that case, instead of an empty list)
- [x] ↑/↓ navigate, `Enter` picks the highlighted file or directory (never sending the message), `Tab` / `→` / `›` button drills into a directory (`@dir/`), `Tab` picks a file, `Escape` closes
- [x] In each picker row: file name on the left, full path on the right (start-truncated with `…` when the sidebar is narrow)
- [x] Picking a file inserts the same context chip as "Attach file" (no `@` kept), with the full path as a floating tooltip
- [x] All matching files and directories are reachable in a scrollable list (~8 rows visible at once, progressively appending 50 rows at a time on scroll / `↓`), ordered like Pi's own `@` completion — name equal (100), name prefix (80), name contains (50), path contains (30), +10 for directories; ties by shallower path, shorter path, alphabetical
- [x] Files matched by `.gitignore` are never listed (`git ls-files`, with a `findFiles` fallback outside git repos)
- [x] Files deleted from disk but not staged yet are dropped from the list (`git ls-files -d`)
- [x] Filtering compares precomputed lowercased fields and renders progressively in batches of 50 so large repos stay responsive; the list is re-read at most every 30 s
- [x] `get_project_files` IPC message lists the workspace files and their directories (scan per request, throttled to one every 30 s by the webview)
- [x] Shared `PickerMenu` row renderer/keyboard handler reused by the model and thinking pickers

### Skills Panel & Slash Commands ✅
- [x] Backend IPC for loading skills from `session.resourceLoader.getSkills()`
- [x] Skills UI panel in the extension header
- [x] `/skill:name` autocomplete built cleanly into the chat input
- [x] Arrow navigation and Enter to autocomplete skill names

### UI Polish ✅
- [x] Empty-result rows in the model picker ("No matching models" / "No models available"), same affordance and wording as Pi's `/model` and the `@` picker
- [x] Chat composer follows native VS Code Chat layout: unified bordered card with message input on top and action toolbar (command / attach / send) inside the bottom row
- [x] Composer spacing symmetric: uniform `8px` input-area padding, no phantom gap under the input text
- [x] Composer placeholder is `Ask Phi anything…` (no keyboard hints — standard editor behaviour)
- [x] Placeholder returns when the composer is emptied: stray `<br>` is normalized so the caret is at the start (`.is-empty` state, not CSS `:empty`)
- [x] Context usage shown as a donut icon; percentage appears on hover (fading session cost pill cleanly without overlap)
- [x] Context visualizer popup clamped to the sidebar width (colours unchanged)
- [x] Opening the context visualizer closes the model/thinking menus (no overlap)
- [x] Tooltips: 0.5s hover delay before showing (instant hide), composer buttons, session cost, and skills close button included; edge tooltips stay inside the sidebar
- [x] Tooltip placement lives in its own module (`public/tooltip-utils.js`, `initializeTooltipPlacement()`, like `dropdown-utils.js`)
- [x] Context percentage is joined to the donut, centred on the row, and shown on hover only
- [x] On ctx hover the thinking label only collapses when the percentage would cover it (`.ctx-pct-tight`, measured in `cost-monitor.js`)
- [x] Model picker + thinking level moved from the header into the composer footer
- [x] Model + thinking joined into one compact segmented control (no border between them); `Login` label stays visible in narrow sidebars
- [x] Command / attach / send buttons live inside the composer card toolbar below the input
- [x] Composer dropdown menus open upwards and are clamped to the sidebar width
- [x] Header icon buttons right-aligned and wrap onto a new line when the sidebar is too narrow
- [x] Model/thinking selectors live in the input footer, left-aligned (session cost + context usage grouped on the right)
- [x] Model selector is as wide as the model name, ellipsizes when the row is full and never stretches (context % never wraps)
- [x] Selector buttons follow their parent width (`width: 100%`), so a narrow sidebar can no longer push them over each other or outside the viewport
- [x] Dead CSS removed from the footer (default `flex-shrink`/`margin-left` declarations)
- [x] Settings thinking picker matches the composer visual (borderless, compact, same colors)
- [x] Thinking picker uses the model picker colors (badge background removed)
- [x] Selector menus open upwards aligned with their own trigger (`dropdown-utils.js` clamps them to the viewport)
- [x] Command palette uses the shared settings/skills shell, aligned above the message box
- [x] Soft divider under the model search field (low-contrast `color-mix`)
- [x] Dropdown menus use `--vscode-menu-*` colors with a softened (55%) low-contrast border
- [x] Fix: composer buttons defaulted to `type="submit"` and sent the draft when opening a selector
- [x] Fix: pressing `Escape` to close `/` autocomplete or the thinking picker during streaming no longer aborts the active turn
- [x] Message input auto-focuses when the Phi view becomes visible (`focus_input` IPC + guarded window focus fallback that respects active selections/focus)
- [x] Header buttons: CSS tooltips via `data-tooltip` + `.has-tooltip::after` (native `title` unreliable in webviews)
- [x] Accounts button: person-in-circle SVG icon (replaces key icon)
- [x] Webview asset cache-busting: `?v=${Date.now()}` on script and style URIs in `panel-manager.ts`
- [x] About panel shows marketplace version in installed builds and `version+build` only in VS Code Extension Development Host

### Conversation Tree ✅
- [x] Tree button (🌿) in header bar between History and Settings
- [x] Tree panel (overlay) showing conversation structure
- [x] Serialized tree data via IPC (`get_tree` → `tree_data`)
- [x] Filter modes: User+Assistant, User only, Labeled only, All entries
- [x] Visual tree with role icons (→ user, ← assistant), compaction/summary markers
- [x] Current leaf highlighted with ● indicator and accent border
- [x] Branch count badges on nodes with multiple children
- [x] Click to navigate: inline options (No summary / With summary / Custom summary)
- [x] Custom summary: inline text input for summarization instructions
- [x] Right-click to set/clear labels on entries
- [x] Branch summarization on navigation via `session.navigateTree()`
- [x] Chat syncs after navigation
- [x] Available in command palette: "Conversation Tree"
- [x] `phi.openTree` VS Code command registered
- [x] Tree CSS using `--vscode-*` variables

### Context Integration (Add to Chat) ✅
- [x] `phi.addSelectionToChat` command — adds selected code as context chip in chat (accepts CodeLens selection fallback)
- [x] Clickable `CodeLens` above selected code: `$(comment-discussion) Phi: Add to Chat (⌘+)` (macOS) / `(Ctrl++)` (Windows/Linux), debounced on drag, cleared immediately on deselect, toggleable via `phi.showSelectionAction` setting
- [x] `phi.addFileToChat` command — adds file content as context chip in chat (explorer right-click)
- [x] Editor right-click context menu: "Phi: Add to Chat" (when selection exists)
- [x] Explorer right-click context menu: "Phi: Add File to Chat" (files only, not folders)
- [x] `Cmd+Shift+L` when selection exists → adds selection to chat (opens panel if needed)
- [x] `Cmd+Shift+L` when no selection → opens chat panel (existing behavior)
- [x] Context chips rendered above input with file icon, path, line range
- [x] Click chip label → toggle code preview popup
- [x] Remove button (×) on each chip
- [x] Context prepended to prompt on send (formatted as code blocks)
- [x] `buildSelectionContext()` in editor-context.ts (workspace-relative paths)
- [x] `buildFileContext()` in editor-context.ts (reads file, caps at 500 lines)
- [x] CSS for context chips, preview popup
- [x] `add_context` IPC message (Extension Host → Webview)

### Code Quality ✅
- [x] One HTML escaper (`public/html-utils.js`): `escapeHtml` for text, `escapeAttr` for attribute values, replacing every local copy
- [x] Attribute values escaped with `escapeAttr` (session title, skill name) so a quote cannot break the markup

- [x] Refactored `public/app.js` from ~1,732 lines to ~430 lines
  - [x] `public/attachment-manager.js` — File attachments: image paste, native file picker, previews
  - [x] `public/model-picker.js` — Model dropdown, search, thinking level
  - [x] `public/thinking-level-picker.js` — Thinking-level dropdown, shared by the composer footer and settings
  - [x] `public/cost-monitor.js` — Cost/token display, context visualization
  - [x] `public/command-palette.js` — Command palette sheet (above the message box)
  - [x] `public/tree-panel.js` — Conversation tree panel (navigation, labeling)
  - [x] `public/prompt-autocomplete.js` — Slash-command filtering + keyboard for the command palette
  - [x] `public/panels.js` — Settings, About, Accounts, History, Skills panels
  - [x] Updated `AGENTS.md` file list and architecture diagram
  - [x] Updated `docs/TASKS.md`

### Testing (needs manual verification)
- [ ] Verify tool cards render during live streaming
- [ ] Verify tool cards render in session history restore
- [ ] Verify edit tool shows diff view
- [ ] Verify model switching works via IPC
- [ ] Verify thinking level cycling works via IPC
- [ ] Verify session history panel lists sessions and switching works
- [ ] Verify session history trash button deletes a non-active session (moved to trash, sessions list refreshes)
- [ ] Verify session history trash button is hidden on the currently-active session
- [ ] Verify History panel highlights the auto-resumed session on project open (no user click required)
- [ ] Verify compaction via command palette works
- [ ] Verify restored compacted sessions show pre-compaction messages and a compaction marker with expandable summary
- [ ] Verify assistant code blocks are syntax-highlighted for tagged languages across several grammars, and copy buttons still work
- [ ] Verify scroll-to-bottom button appears/hides correctly
- [ ] Verify cost and token display updates after each assistant message
- [ ] Verify context visualizer shows correct breakdown
- [ ] Verify unified login flow: `Phi: Login` shows both subscription and API-key/provider setup modes
- [ ] Verify API-key provider discovery includes custom/model-registry providers and excludes OAuth-only providers from the API-key shortcut
- [ ] Verify shared provider IDs (Anthropic) appear in the correct Accounts section depending on stored credential type
- [ ] Verify logout/remove-key from the active model provider automatically switches to another available model, or shows Login in the header (with disabled thinking picker and no `_promptModel()` errors) when none remain
- [ ] Verify Google AI Ultra plan OAuth login opens browser, shows Unpaid Services terms notice with clickable link, uses redirect-URL prompt in remote fallback, and shows `"Google AI Ultra plan connected"` on completion
- [ ] Verify Radius appears under API-key providers in `Phi: Login` and `Phi: Add API Key` in addition to OAuth
- [ ] Verify model picker renders dimmed `label` badges, matches labels in search, sorts lower-`rank` models first, and distinguishes identical model IDs across providers
- [ ] Verify `gpt-6.3-astra` / `llama.cpp` template thinking levels display only supported tiers in the thinking picker
- [ ] Verify Bedrock shows setup guidance instead of an API-key prompt
- [ ] Verify Cloudflare save flow asks for `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_GATEWAY_ID` (for AI Gateway), offers global env if detected, or saves a Phi-local value otherwise
- [ ] Verify Azure OpenAI setup asks for base URL or resource name after API key setup
- [ ] Verify Bedrock setup asks for AWS profile / IAM keys / bearer token instead of an API key
- [ ] Verify Phi-local env values are applied after reload before Pi SDK initialization
- [ ] Verify editor context: select code → "Phi: Ask About Selection" → correct file + lines in prompt
- [ ] Verify image attachment: attach image → send → Pi receives it
- [ ] Verify abort: click abort button → Pi stops streaming
- [ ] Verify experimental task alert sounds: enable toggle → success and failure runs play distinct short alerts
- [ ] Verify session continuity: close and reopen VS Code → session history preserved

### Packaging & Local Install
- [x] Create a 128×128 `assets/phi-icon.png` icon
- [x] Run `pnpm run build` (or `npm run build`) with no errors
- [x] Extension host bundled with esbuild (Pi SDK included, no `node_modules` needed)
- [x] Built-in Pi OAuth flows statically registered for the single-file bundle (subscription login works without adjacent provider modules)
- [x] Run `pnpm run package` → produces a valid `.vsix` (1.5 MB, 11 files)
- [x] `CHANGELOG.md` created (required by Open VSX)
- [x] `LICENSE` file (MIT) created
- [x] Publisher set to `gnassro`
- [x] Pi SDK updated to `^0.73.0`
- [x] Pi SDK updated to `0.80.10` (ModelRuntime + FileCredentialStore migration, AuthStorage removed in 0.80.8)
- [x] Pi SDK updated to `0.83.0` (covers 0.81.0 → 0.83.0; public API surface stable; bundled OAuth loaders registered for single-file installs)
- [x] Pi SDK updated to `0.84.2` (covers 0.84.0 → 0.84.2; no API migration required — see `docs/pi-sdk.md` Migration notes for upstream change summary)
- [x] Pi SDK updated to `0.99.2` (covers 0.84.3 → 0.99.2; removed legacy Google providers, purged obsolete credentials, removed custom Extensions UI; streamlined native Pi SDK runtime)
- [x] Pi SDK updated to `1.0.4` (covers 1.0.0 → 1.0.4; Azure provider renamed to `azure`, added credential migration, updated env setup, enhanced codemode image rendering in tool cards)
- [x] Pi SDK updated to `1.4.0` (covers 1.1.0 → 1.4.0; added tool execution duration timing in tool cards, un-capped summaries, tool loadout persistence on resume, expanded provider listings)
- [x] Pi SDK updated to `1.5.2` (covers 1.5.0 → 1.5.2; Anthropic message threads, idle cache warming, streaming optimizations, token write protection on shutdown, Qwen provider additions)
- [x] Pi SDK updated to `1.8.0` (covers 1.6.0 → 1.8.0; stateless MCP `2026-07-28`, `pi.appendUsage()` + direct `session.getSessionStats()` delegation, `takeUnreportedDiagnostics()`, GPT-6.2 defaults, updated provider display names, unresolved stored `!command` key status)
- [x] Pi SDK updated to `1.10.0` (covers 1.9.0 → 1.10.0; Google AI Ultra plan OAuth UX alignment, Radius API-key discovery, ranked & labelled model picker support, zero-auth `session.state.model` sentinel fix for `_promptModel()`, GPT-6.3 Astra & llama.cpp template thinking levels, pending tool namespaces, codemode `api()`)
- [x] AgentManager migrated from direct `AgentSession` replacement APIs to `AgentSessionRuntime`
- [ ] Install `.vsix` locally via `code --install-extension phi-agent-0.1.0.vsix`
- [ ] Verify the installed extension works on a clean VS Code window
- [ ] Test on Windows and Linux

### CI/CD — Automated Publishing
- [x] `.github/workflows/publish.yml` — GitHub Actions workflow triggered on `v*` tag push
- [x] Workflow validates tag matches `package.json` version before publishing
- [x] Workflow runs `typecheck` → `package` → `ovsx publish`
- [x] `.env` / `.env.*` excluded from VSIX packaging for local build secrets
- [x] Workflow auto-generates changelog from conventional commits
- [x] Workflow creates GitHub Release with changelog + `.vsix` attached
- [x] `scripts/build-ext.mjs` — extension host bundler with local `.env` loading
- [x] `scripts/release.mjs` — one-command release: bump → changelog → commit → tag → push
- [x] `pnpm run release` / `release:status` / `release:publish` npm scripts added
- [ ] Add `OVSX_PAT` secret to GitHub repo settings (manual, one-time)
