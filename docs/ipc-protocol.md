# Phi — IPC Protocol Reference

All communication between the Webview (public/) and the Extension Host (src/) uses VS Code's built-in message passing. There is no WebSocket, no HTTP, no external server.

> All messages are routed through `VscodeIPC.send()` → `panel.webview.onDidReceiveMessage()`
> → `ipc-bridge.ts` → `agent-manager.ts` → Pi SDK.

---

## Sending: Webview → Extension Host

The webview uses `acquireVsCodeApi().postMessage(message)`.

```typescript
// All possible messages the webview can send:

type WebviewMessage =
  // Chat
  | { type: "prompt"; message: string; images?: ImagePayload[] }
  | { type: "abort" }
  | { type: "request_sync" }

  // Sessions
  | { type: "get_sessions" }
  | { type: "switch_session"; sessionPath: string; sessionTitle?: string }
  | { type: "new_session" }
  | { type: "delete_session"; sessionPath: string }

  // Model & Thinking
  | { type: "get_state" }
  | { type: "get_available_models" }
  | { type: "set_model"; provider: string; modelId: string }
  | { type: "set_thinking_level"; level: string }

  // Agent controls
  | { type: "compact" }
  | { type: "set_auto_compaction"; enabled: boolean }
  | { type: "get_session_stats" }

  // Auth & API keys
  | { type: "login" }
  | { type: "logout"; providerId?: string; providerName?: string }
  | { type: "get_accounts" }
  | { type: "add_api_key" }
  | { type: "remove_api_key"; providerId?: string; providerName?: string }

  // Tree navigation
  | { type: "get_tree" }
  | { type: "navigate_tree"; targetId: string; summarize: boolean; customInstructions?: string }
  | { type: "set_label"; entryId: string; label: string }
  // Skills
  | { type: "get_skills" }
  // Files
  | { type: "get_project_files" }
  // Misc
  | { type: "open_url"; url: string }
  | { type: "open_file_picker" }
  | { type: "ui_focus"; focused: boolean }
  | { type: "ui_draft"; hasDraft: boolean };

interface ImagePayload {
  type: "image";
  data: string;       // base64 encoded (no data: prefix)
  mimeType: string;   // "image/png" | "image/jpeg" | "image/gif" | "image/webp"
}
```

### Chat Messages

#### `prompt`
Send a user message to Pi. Sent when the user clicks Send or presses Enter.
```javascript
VscodeIPC.send({ type: "prompt", message: "Fix this bug", images: [...] });
```

#### `abort`
Cancel the current Pi turn.
```javascript
VscodeIPC.send({ type: "abort" });
```

#### `request_sync`
Request a full state snapshot. Sent on webview load/reload.
```javascript
VscodeIPC.send({ type: "request_sync" });
```

### Session Messages

#### `get_sessions`
Request the list of sessions for the current project.
```javascript
VscodeIPC.send({ type: "get_sessions" });
```

#### `switch_session`
Switch to a different session file.
```javascript
VscodeIPC.send({ type: "switch_session", sessionPath: "/path/to/session.jsonl" });
```

#### `new_session`
Start a new Pi session. Routed to the `phi.newSession` VS Code command, so every entry point shares one code path (and one error message).
```javascript
VscodeIPC.send({ type: "new_session" });
```

#### `delete_session`
Delete a session file by its absolute path. Routed to the `phi.deleteSession` VS Code command, which moves the file to the system trash (when supported) after a modal confirmation. The webview's session sidebar disables the trash button on the currently-active session to mirror Pi's CLI behavior; if the command is invoked with the active session's path anyway, a new session is started automatically.

```javascript
VscodeIPC.send({ type: "delete_session", sessionPath: "/path/to/session.jsonl" });
```

### Model & Thinking Messages

#### `get_state`
Request current agent state (model, thinking level, auto-compaction, session name).
The extension host responds with an `rpc_response` message.
```javascript
VscodeIPC.send({ type: "get_state" });
// Response: { type: "rpc_response", command: "get_state", success: true, data: {
//   model: { id: "claude-sonnet-4-20250514", provider: "anthropic", contextWindow: 200000 },
//   thinkingLevel: "off",
//   availableThinkingLevels: ["off", "minimal", "low", "medium", "high"],
//   autoCompactionEnabled: true,
//   sessionName: "Fix auth bug"
// }}
```

#### `get_available_models`
Request list of all available models (including optional `label` and `rank` metadata from Pi 1.9.0+).
```javascript
VscodeIPC.send({ type: "get_available_models" });
// Response: { type: "rpc_response", command: "get_available_models", success: true, data: {
//   models: [{ id: "...", provider: "...", contextWindow: 200000, label?: "preset", rank?: 0 }, ...]
// }}
```

#### `set_model`
Switch to a different model. The response carries the refreshed state (the new model may support a different set of thinking levels).
```javascript
VscodeIPC.send({ type: "set_model", provider: "anthropic", modelId: "claude-sonnet-4-20250514" });
// Response: { type: "rpc_response", command: "set_model", success: true, data: {
//   model: { id: "...", provider: "...", contextWindow: 200000 },
//   thinkingLevel: "medium",
//   availableThinkingLevels: ["off", "low", "medium", "high"],
//   autoCompactionEnabled: true,
//   sessionName: "..."
// }}
```

#### `set_thinking_level`
Set an explicit thinking level. The Pi SDK clamps to the levels the current model supports. Returns the effective level.
```javascript
VscodeIPC.send({ type: "set_thinking_level", level: "medium" });
// Response: { type: "rpc_response", command: "set_thinking_level", success: true, data: {
//   level: "medium"
// }}
```

### Agent Control Messages

#### `compact`
Trigger context compaction manually.
```javascript
VscodeIPC.send({ type: "compact" });
```

#### `set_auto_compaction`
Enable or disable auto-compaction.
```javascript
VscodeIPC.send({ type: "set_auto_compaction", enabled: true });
```

#### `get_session_stats`
Request session statistics.
```javascript
VscodeIPC.send({ type: "get_session_stats" });
// Response: { type: "rpc_response", command: "get_session_stats", success: true, data: {
//   totalMessages: 42, userMessages: 15, assistantMessages: 15, toolCalls: 12,
//   tokens: { input: 50000, output: 12000, cacheRead: 30000, cacheWrite: 5000, total: 97000 },
//   cost: 0.0234
// }}
```

### Auth & API Key Messages

#### `login`
Opens VS Code QuickPick for unified provider login/setup. Users first choose subscription vs API key/setup, then select a provider. OAuth providers open a browser flow; non-OAuth providers prompt for an API key or show setup guidance.
```javascript
VscodeIPC.send({ type: "login" });
```

#### `logout`
Without a provider ID, opens VS Code QuickPick to select a stored OAuth provider. With `providerId`, asks for confirmation and logs out that specific provider directly.
```javascript
VscodeIPC.send({ type: "logout" });
VscodeIPC.send({ type: "logout", providerId: "anthropic", providerName: "Anthropic" });
```

#### `get_accounts`
Request OAuth providers and dynamically discovered API-key providers with their status.
```javascript
VscodeIPC.send({ type: "get_accounts" });
// Response: { type: "accounts_list", providers: [...], apiKeyProviders: [...] }
```

#### `add_api_key`
Opens the direct API-key setup shortcut: provider picker (from Pi's discovered non-OAuth providers, excluding setup-only entries like Bedrock) followed by masked input. Saved to `~/.phi/auth.json`.
```javascript
VscodeIPC.send({ type: "add_api_key" });
```

#### `remove_api_key`
Without a provider ID, opens VS Code QuickPick showing providers with stored API keys. With `providerId`, asks for confirmation and removes that specific key from `~/.phi/auth.json` directly.
```javascript
VscodeIPC.send({ type: "remove_api_key" });
VscodeIPC.send({ type: "remove_api_key", providerId: "openai", providerName: "OpenAI" });
```

---

The extension host uses `panel.webview.postMessage(message)`.

```typescript
// All possible messages the extension host can send:

type ExtensionMessage =
  | { type: "pi_event"; event: AgentSessionEvent }
  | { type: "sync"; state: SyncState }
  | { type: "sessions_list"; sessions: SessionSummary[] }
  | { type: "editor_context"; context: EditorContext }
  | { type: "add_context"; context: ContextBlock }
  | { type: "prefill_input"; text: string }
  | { type: "focus_input" }
  | { type: "rpc_response"; command: string; success: boolean; data?: unknown; error?: string }
  | { type: "accounts_list"; providers: OAuthProviderStatus[]; apiKeyProviders: ApiKeyProviderStatus[] }
  | { type: "tree_data"; nodes: SerializedTreeNode[]; leafId: string | null; error?: string }
  | { type: "navigate_result"; success: boolean; cancelled?: boolean; error?: string }
  | { type: "open_tree" }
  | { type: "skills_data"; skills: Skill[] }
  | { type: "add_image_attachment"; data: string; mimeType: string }
  | { type: "project_files"; files: string[] }
  | { type: "session_loading"; label: string };
```

### `pi_event`
A raw Pi SDK event forwarded directly to the webview. The webview handles all event types.

```typescript
// AgentSessionEvent types the webview must handle:

{ type: "agent_start" }
{ type: "agent_end"; messages: AgentMessage[] }
{ type: "message_start"; message: AgentMessage }
{ type: "message_update"; assistantMessageEvent: AssistantMessageEvent }
{ type: "message_end"; message: AgentMessage }
{ type: "turn_start" }
{ type: "turn_end"; message: AgentMessage; toolResults: ToolResult[] }
{ type: "tool_execution_start"; toolName: string; toolCallId: string; args: Record<string, unknown> }
{ type: "tool_execution_update"; toolCallId: string; partialResult: unknown }
{ type: "tool_execution_end"; toolCallId: string; result: unknown; isError: boolean }
{ type: "auto_compaction_start" }
{ type: "auto_compaction_end"; result?: CompactionResult; aborted: boolean }
{ type: "session_name"; name: string }
{ type: "extension_ui_request"; method: string; ... }
{ type: "extension_error"; error: string }
```

### `sync`
Full state snapshot. Sent in response to `request_sync` and after session switches.

```typescript
interface SyncState {
  entries: SessionEntry[];    // current session branch, including compaction and branch_summary entries
  isStreaming: boolean;
  cwd: string;
  sessionFile: string;
  model: string;
  thinkingLevel: string;
  availableThinkingLevels: string[];  // levels supported by the current model
}
```

### `sessions_list`
List of sessions for the current project, as the trimmed `SessionSummary` (from `agent-manager.ts`) instead of Pi's full `SessionInfo`.

```typescript
interface SessionSummary {
  path: string;
  name?: string;
  firstMessage: string;
  modified: Date;
  messageCount: number;
}
```

### `editor_context`
Current VS Code editor state. Pushed when panel opens, selection changes, or active file changes.

```typescript
interface EditorContext {
  file: string | null;           // absolute path of active file
  language: string | null;       // "typescript", "python", etc.
  selection: {
    text: string;
    startLine: number;
    endLine: number;
  } | null;
  diagnostics: Array<{
    file: string;
    line: number;
    message: string;
    severity: "error" | "warning";
  }>;
}
```

### `add_context`
Adds a context block (code selection or file) to the chat input area. Sent when user right-clicks "Add to Chat" or uses `Cmd+Shift+L` with a selection.

```typescript
// Selection context:
{
  type: "add_context",
  context: {
    type: "selection",
    filePath: "src/app.ts",         // workspace-relative path
    language: "typescript",
    startLine: 42,
    endLine: 58,
    content: "function foo() { ... }"
  }
}

// File context:
{
  type: "add_context",
  context: {
    type: "file",
    filePath: "src/utils.ts",
    language: "typescript",
    content: "// full file content...",
    truncated: false                // true if > 500 lines
  }
}
```

The webview renders context blocks as removable chips above the input. When the user sends a message, context blocks are prepended to the prompt as formatted code blocks and then cleared.

### `prefill_input`
Prefills the chat input with text. Used by "Phi: Ask About Selection".

```typescript
{ type: "prefill_input", text: "In `src/app.ts` lines 42-58:\n```\ncode...\n```" }
```

### `focus_input`
Asks the webview to focus the message input. Sent when the Phi view becomes
visible (sidebar tab switch, `phi.openChat`, activity-bar click).

```typescript
{ type: "focus_input" }
```

### `rpc_response`
Generic response to RPC-style commands (`get_state`, `get_available_models`, `set_thinking_level`, `get_session_stats`).

```typescript
interface RpcResponse {
  type: "rpc_response";
  command: string;        // matches the original request type
  success: boolean;
  data?: unknown;         // command-specific response data
  error?: string;         // error message if success is false
}
```

### `open_file_picker`
Webview requests the extension host to open VS Code's native file picker. Supports multi-select.
Images are returned as `add_image_attachment` messages, non-image files as `add_context` messages.

```typescript
// Webview → Extension Host
{ type: "open_file_picker" }

// Extension Host → Webview (for each image picked)
{ type: "add_image_attachment", data: "base64...", mimeType: "image/png" }

// Extension Host → Webview (for each non-image file picked)
{ type: "add_context", context: { type: "file", filePath: "src/app.ts" } }
```

### `session_loading`
Host → webview. Sent before the host starts a new chat or performs a draft-confirmed session switch, so the webview closes the History overlay, resets cost display, and shows the loading state. Fast draft-free switches render the delayed loading state directly in the webview.

```typescript
{ type: "session_loading", label: "Starting a new chat…" }
```

### `ui_focus`
Reports whether the webview iframe currently has focus. The extension host mirrors it into the `phi.chatFocused` context key, which scopes Phi's keybindings (`phi.newSession` on `Cmd/Ctrl+N`). VS Code's own `focusedView` key is never set to a webview view id.

```typescript
// Webview → Extension Host
{ type: "ui_focus", focused: true }   // window focus
{ type: "ui_focus", focused: false }  // window blur
```

### `ui_draft`
Reports whether the webview composer currently holds an unsent draft (typed text, context pills, or pending image attachments). When `true`, switching sessions or starting a new chat prompts with a native VS Code modal (`Move Draft` / `Discard Draft` / `Cancel`); choosing `Move Draft` sets `preserveDraft: true` on the subsequent `sync` message so the composer is not cleared.

```typescript
// Webview → Extension Host
{ type: "ui_draft", hasDraft: true }
{ type: "ui_draft", hasDraft: false }
```

### `add_image_attachment`
Sends base64-encoded image data from the extension host to the webview for preview rendering.

```typescript
{ type: "add_image_attachment", data: "base64...", mimeType: "image/png" }
```

### `get_project_files` / `project_files`
Feeds the `@` file picker of the composer with the files and directories of the current workspace.

The host lists them with `git ls-files --cached --others --exclude-standard`, so files matched by `.gitignore` are never offered, and subtracts `git ls-files -d` so files deleted from disk but not staged yet are dropped (VS Code's `findFiles` reads no ignore files, and `findFiles2` with `useIgnoreFiles` is still proposed). Multi-root workspaces and non-repository folders fall back to `vscode.workspace.findFiles`, which honours `files.exclude` / `search.exclude` but not `.gitignore`.

Paths are workspace-relative; the host sorts them and caps the files at 20 000 before their directories are derived, so the cut is deterministic. The picker re-ranks whatever it receives, so this order is not what the user sees. Directories end with `/` (the same convention `fd` uses for Pi's own completion) and come from the file paths, so an ignored directory never shows up. The picker asks for a fresh copy only every 30 s, so each request is scanned once.

```typescript
// Webview → Extension Host
{ type: "get_project_files" }

// Extension Host → Webview
{ type: "project_files", files: ["src/app.ts", "src/", "public/style.css", …] }
```

---

## Message Flow Examples

### User sends a prompt
```
Webview                    Extension Host              Pi SDK
  │                              │                        │
  │── { type: "prompt" } ──────►│                        │
  │                              │── session.prompt() ──►│
  │                              │◄── agent_start ────── │
  │◄── { type: "pi_event" } ────│                        │
  │                              │◄── message_start ──── │
  │◄── { type: "pi_event" } ────│                        │
  │                              │◄── message_update ──── │ (repeated)
  │◄── { type: "pi_event" } ────│                        │
  │                              │◄── tool_exec_start ── │
  │◄── { type: "pi_event" } ────│                        │
  │                              │◄── tool_exec_end ──── │
  │◄── { type: "pi_event" } ────│                        │
  │                              │◄── message_end ────── │
  │◄── { type: "pi_event" } ────│                        │
  │                              │◄── agent_end ──────── │
  │◄── { type: "pi_event" } ────│                        │
```

### Model switching
```
Webview                    Extension Host              Pi SDK
  │                              │                        │
  │── { type: "set_model" } ───►│                        │
  │                              │── session.setModel()─►│
  │◄── { type: "rpc_response" }─│                        │
```
