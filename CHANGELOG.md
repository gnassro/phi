# Changelog

## [0.14.1] - 2026-12-12

### Fixed
- use muted track color for Available context bar segment
- replace unclickable selection badge with clickable Phi CodeLens action

### Changed
- upgrade Pi SDK to 1.10.0 and align OAuth UX and model picker
- show full model name in tooltip on dropdown hover


## [0.14.0] - 2026-12-09

### Added
- add @ file mentions to the chat composer (#36)

### Changed
- upgrade Pi SDK to 1.8.0 and align session stats, diagnostics, and auth status


## [0.13.0] - 2026-12-06

### Added
- add new-chat shortcut, show recent sessions on empty state and session-switch feedback (#35)


## [0.12.0] - 2026-11-29

### Added
- redesign chat composer, unified command palette, and context usage donut (#34)


## [0.11.1] - 2026-11-14

### Changed
- upgrade Pi SDK to 1.5.2 and sync documentation
- upgrade Pi SDK to 1.5.2 and sync documentation


## [0.11.0] - 2026-11-08

### Added
- replace thinking level cycle button with a level picker (#32)


## [0.10.0] - 2026-10-31

### Added
- upgrade Pi SDK to 1.4.0 with tool execution timing
- upgrade Pi SDK to 1.4.0 with tool execution timing


## [0.9.1] - 2026-10-11

### Fixed
- copy raw markdown (and exclude thinking) in message copy button


## [0.9.0] - 2026-10-07

### Added
- upgrade Pi SDK to 1.0.4 and update Azure provider


## [0.8.0] - 2026-10-05

### Added
- upgrade Pi SDK to 0.99.2 and remove legacy Google and Extensions feature

### Docs
- update Pi SDK badge in README and enforce migration doc rule in AGENTS.md


## [0.7.8] - 2026-08-19

### Changed
- bump pi sdk to 0.84.2


## [Unreleased]

### Changed
- bump pi sdk to 0.84.2 (0.84.0 → 0.84.2; no API migration required for Phi)


## [0.7.7] - 2026-08-06

### Fixed
- bundle built-in OAuth flows for subscription login


## [0.7.6] - 2026-08-03

### Fixed
- render code blocks in agent responses when fence is adjacent to prior text
- defer selection restore to next frame so contenteditable normalization doesn't clobber it
- replace native contenteditable undo with custom undo/redo for chat input

### Changed
- bump pi sdk to 0.83.0 (0.81.0 → 0.83.0)


## [0.7.5] - 2026-07-22

### Fixed
- display user messages as plain text without markdown formatting
- clear chat input on session sync to prevent residual whitespace


## [0.7.4] - 2026-07-22

### Fixed
- highlight auto-resumed session in History panel on project open
- wire up session history delete button to phi.deleteSession command


## [0.7.3] - 2026-07-21

### Fixed
- add missing await to async auth calls in commands.ts

### Changed
- regenerate lock file for @earendil-works packages
- migrate from @mariozechner/pi-coding-agent 0.73.0 to @earendil-works/pi-coding-agent 0.80.10


## [0.7.2] - 2026-05-22

### Fixed
- preserve pasted multiline text in chat input
- keep multiline chat input caret visible while typing #16
- correct context visualizer legend dot sizing
- pin context usage control to input footer edge


## [0.7.1] - 2026-05-06

### Fixed
- show build metadata only in dev mode


## [0.7.0] - 2026-05-05

### Added
- add build-time google oauth injection
- upgrade pi sdk and add extension manager


## [0.6.0] - 2026-05-04

### Added
- add shiki syntax highlighting for code blocks


## [0.5.1] - 2026-05-04

### Fixed
- restore full branch history after compaction


## [0.5.0] - 2026-05-03

### Added
- add guided provider environment setup
- unify auth ui around login setup flow

### Fixed
- target clicked provider for account logout and key removal
- reconcile selected model after auth changes


## [0.4.0] - 2026-04-30

### Added
- add experimental task alert sounds for success and failure

### Fixed
- upgrade phi to pi sdk 0.70.6


## [0.3.3] - 2026-04-22

### Docs
- move donation link from README to GitHub Sponsors config


## [0.3.2] - 2026-04-22

### Fixed
- remove custom provider option from add api key flow
- upgrade phi to pi sdk 0.68.1


## [0.3.1] - 2026-04-14

### Fixed
- migrate phi to pi sdk 0.67.1

### Docs
- document custom provider setup in README


## [0.3.0] - 2026-04-01

### Added
- add CI/CD pipeline — GitHub Actions auto-publish to Open VSX on tag push
- expand attach button to all file types, rename image-manager to attachment-manager
- add delete session functionality via system trash
- release script queries Open VSX API for real production version
- add automated release versioning with .published-version tracking

### Fixed
- release script requires master branch and shows summary before proceeding
- remove auto-commit instruction from phi-developer skill (contradicted rule 15)
- remove drag-and-drop code (unsupported in VS Code webview iframes)
- upgrade pi-coding-agent to 0.64.0 and update tool rendering
- tree panel crashes on large sessions — send flat array instead of nested tree
- tree panel stuck on Loading for large sessions (stack overflow)

### Docs
- add attach button and paste image to README
- update commit workflow rule — let user control when to commit, check git status for manual changes
- add rule 17 (flatten trees for IPC) and update tree_data IPC table
- update ipc-protocol.md — tree_data uses flat nodes array, not nested tree
- add mandatory post-change checklist to phi-developer skill
- add rule 15 — commit after every change with conventional commit messages
- sync AGENTS.md with current state — fix version, IPC tables, deduplicate commands
- update all docs for app.js modularization and new IPC messages
- add screenshot to README for Open VSX listing

### Changed
- remove .published-version, simplify release script — no offline fallback, no build-number in releases
- remove unpublished 0.2.1 changelog section (version will be 0.3.0)


## [0.2.0] - 2026-03-30

### Added
- **Skills Panel** — view all loaded Pi skills from the header toolbar
- **Slash command autocomplete** — type `/` in chat input for inline command & skill suggestions with arrow key navigation
- **Status bar button** — "Phi" button in the bottom status bar to quickly open chat from anywhere
- **About dialog** — Settings → Extension Info shows version, Pi SDK version, author, license, with Report Issue and GitHub links
- **Accounts auto-refresh** — panel updates instantly after login, logout, or API key changes
- **Inline account actions** — Logout and Remove buttons directly on each account row
- **phi-developer skill** — built-in project skill for AI agents working on the Phi codebase

### Fixed
- Skills data now correctly extracted from `resourceLoader.getSkills().skills` (was passing the wrapper object)
- Markdown renderer no longer misidentifies directory paths (e.g. `~/.pi/skills/`) as inline file pills
- Accurate session cost calculation matching Pi CLI (sums all entries, not just post-compaction)
- About modal z-index fixed so buttons are clickable above the overlay

### Changed
- Version display moved from footer pill to About dialog
- Pi SDK version auto-detected at build time
- **Modularized `app.js`** — extracted 7 ES6 class modules (`image-manager.js`, `model-picker.js`, `cost-monitor.js`, `command-palette.js`, `tree-panel.js`, `prompt-autocomplete.js`, `panels.js`), reducing app.js from ~1,732 to ~430 lines

## [0.1.0] - 2026-03-28

### Added
- Full AI chat interface in VS Code sidebar
- Tool execution cards (read, write, edit, bash) with live streaming output
- Inline diff view for edit tool
- Collapsible thinking blocks with toggle in settings
- Session history panel with search and favorites
- Conversation tree — browse branches, navigate with summary, set labels
- Model dropdown with search across all available providers
- Thinking level cycling (off / low / medium / high)
- Context compaction (auto + manual with progress indicator)
- Session cost and token usage display with context window visualizer
- OAuth login (Claude, ChatGPT, GitHub Copilot, Google Gemini, and more)
- API key management for 17+ providers
- Editor context integration — add selection or file to chat
- Keyboard shortcuts: `⌘+Shift+L` (open chat), `⌘+` (add selection), `Escape` (abort)
- Native VS Code theming via `--vscode-*` CSS variables
- CSS tooltips on all header buttons
- Cache-busting for webview assets
