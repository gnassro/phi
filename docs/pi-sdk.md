# Phi — Pi SDK Usage Reference

The Pi SDK (`@earendil-works/pi-coding-agent`) is the core engine of Phi. It runs entirely in the Extension Host (Node.js). This document covers all patterns used in this project.

Official full SDK docs:
`node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`

> **Current SDK version: `1.10.0`** (migrated from `1.8.0`).
> The 0.80.8 release removed `AuthStorage` and the synchronous `ModelRegistry` projection.
> Phi was migrated to `ModelRuntime` + `FileCredentialStore` in `0.80.10` and upgraded through `1.10.0`. Phi's single-file bundle registers the SDK's built-in OAuth loaders so subscription flows are available after packaging.

---

## Installation

```bash
pnpm add @earendil-works/pi-coding-agent    # or: npm install @earendil-works/pi-coding-agent
```

The SDK is the same package used by the Pi CLI tool. No separate installation.

The three Pi packages are pinned to the same version and must be bumped together:

```json
"@earendil-works/pi-agent-core": "1.10.0",
"@earendil-works/pi-ai": "1.10.0",
"@earendil-works/pi-coding-agent": "1.10.0"
```

---

## Session Initialization

All Pi SDK code lives in `src/agent-manager.ts`. Phi applies Phi-local provider environment variables before this step (`EnvManager.initialize(ctx)` in `extension.ts`), then creates an `AgentSessionRuntime` once on activation and reads the current live `runtime.session` from it.

```typescript
import {
  createAgentSessionFromServices,
  createAgentSessionRuntime,
  createAgentSessionServices,
  getAgentDir,
  SessionManager,
  ModelRegistry,
  ModelRuntime,
  type AgentSession,
  type AgentSessionEvent,
  type AgentSessionRuntime,
  type CreateAgentSessionRuntimeFactory,
} from '@earendil-works/pi-coding-agent';
import { registerBunOAuthFlows } from '@earendil-works/pi-ai/bun-oauth';
import { FileCredentialStore } from './credential-store.js';
import * as os from 'os';
import * as path from 'path';

let runtime: AgentSessionRuntime;
let session: AgentSession;
let unsubscribe: (() => void) | undefined;
let cwd: string;
let modelRuntime: ModelRuntime | null = null;

function bindSession(nextSession: AgentSession) {
  unsubscribe?.();
  session = nextSession;
  unsubscribe = session.subscribe((event: AgentSessionEvent) => {
    IpcBridge.forwardPiEvent(event);
  });
}

export async function initialize(workspaceCwd: string) {
  cwd = workspaceCwd;

  // Phi ships as one esbuild bundle, so make Pi's built-in OAuth flows
  // available without runtime-relative dist/<provider>.js files.
  registerBunOAuthFlows();

  const agentDir = getAgentDir();
  const authPath = path.join(os.homedir(), '.phi', 'auth.json');
  const credentialStore = new FileCredentialStore(authPath);
  modelRuntime = await ModelRuntime.create({
    credentials: new PhiCredentialStore(credentialStore),
    authPath,
  });
  // ModelRegistry is a sync compatibility facade wrapping ModelRuntime.
  const modelRegistry = new ModelRegistry(modelRuntime);

  const createRuntime: CreateAgentSessionRuntimeFactory = async ({
    cwd,
    sessionManager,
    sessionStartEvent,
  }) => {
    const services = await createAgentSessionServices({
      cwd,
      agentDir,
      modelRuntime,
      resourceLoaderOptions: {
        // optional: extensions, extensionsOverride
      },
    });

    return {
      ...(await createAgentSessionFromServices({
        services,
        sessionManager,
        sessionStartEvent,
      })),
      services,
      diagnostics: services.diagnostics,
    };
  };

  runtime = await createAgentSessionRuntime(createRuntime, {
    cwd,
    agentDir,
    sessionManager: SessionManager.continueRecent(cwd),
  });

  bindSession(runtime.session);
}
```

`PhiCredentialStore` is a thin adapter that wraps `FileCredentialStore` and
implements the `pi-ai` `CredentialStore` interface (read/list/modify/delete).
See `src/credential-store.ts` for the full implementation.

`@earendil-works/pi-ai` keeps its Node-only OAuth implementations behind
bundler-opaque dynamic imports. That is useful for other runtimes, but Phi's
single-file `dist/extension.js` has no neighboring `dist/anthropic.js`,
`dist/openai-codex.js`, or equivalent provider files. Registering the bundled
loaders before `ModelRuntime.create()` embeds those flows and keeps subscription
login working in packaged installs.

---

## Sending Messages

```typescript
export async function prompt(text: string, images?: ImagePayload[]) {
  if (!session) return;

  const imagePayloads = images?.map((img) => ({
    type: 'image' as const,
    data: img.data.replace(/^data:[^;]+;base64,/, ''),
    mimeType: img.mimeType,
  }));

  if (session.isStreaming) {
    await session.steer(text);
  } else {
    await session.prompt(text, { images: imagePayloads });
  }
}

export async function followUp(text: string) {
  if (!session) return;
  await session.followUp(text);
}
```

---

## Aborting

```typescript
export async function abort() {
  if (!session) return;
  await session.abort();
}
```

---

## Session Management

```typescript
// List all sessions for the current project, trimmed for the webview.
export async function getSessionSummaries(): Promise<SessionSummary[]> {
  const sessions = await SessionManager.list(cwd);
  return sessions.map(({ path, name, firstMessage, modified, messageCount }) => ({ ... }));
}

// Switch to a different session
export async function switchSession(sessionPath: string) {
  if (!runtime) return;
  await runtime.switchSession(sessionPath);
  bindSession(runtime.session); // runtime.session changed
  IpcBridge.sendSync();
}

// Create a new empty session
export async function newSession() {
  if (!runtime) return;
  await runtime.newSession();
  bindSession(runtime.session); // runtime.session changed
  IpcBridge.sendSync();
}
```

---

## Phi-Local Provider Environment

Provider environment variables that are required in addition to auth credentials are handled outside the Pi SDK in `src/env-manager.ts`.

Key behaviors:

- Initialize `EnvManager` before `AgentManager.initialize(cwd)` so `process.env` is ready when `ModelRuntime` and provider code load.
- Store Phi-local env values in VS Code `SecretStorage`.
- Store per-provider preferences (`global` vs `local`) in VS Code global state.
- If a global env var is present in the VS Code extension host process, offer to use it instead of storing a Phi-local value.
- After env changes, call `await modelRuntime.refresh()` and reconcile the active model.

Currently guided providers include Cloudflare Workers AI, Azure OpenAI Responses, Amazon Bedrock, Google Vertex AI, and optional Google Gemini CLI paid project setup.

---

## Login-Capable Provider Discovery

Phi mirrors Pi's interactive `/login` discovery logic using public SDK surfaces instead of importing Pi's internal interactive-mode code.

```typescript
export function getLoginProviders(authType?: 'oauth' | 'api_key') {
  const mr = modelRuntime ?? session?.modelRuntime ?? null;
  if (!mr) return [];

  const allProviders = mr.getProviders();
  const oauthProviders = allProviders.filter((p) => p.auth?.oauth);
  const oauthIds = new Set(oauthProviders.map((p) => p.id));

  const apiKeyProviders = new Set(
    session.modelRuntime.getModels().map((m) => m.provider)
  );

  return {
    oauth: oauthProviders.map((p) => ({
      id: p.id,
      name: p.name,
      loggedIn: getStoredCredentialType(p.id) === 'oauth',
    })),
    apiKey: [...apiKeyProviders].filter((providerId) => {
      // Built-in API-key providers stay on a local display-name map.
      if (providerId in API_KEY_PROVIDER_DISPLAY_NAMES) return true;
      // Custom providers from models.json are login-capable unless they already
      // registered themselves as OAuth providers.
      return !oauthIds.has(providerId);
    }),
  };
}
```

Important details:

- **Use `modelRuntime.getProviders()` for subscription/OAuth providers.** It returns
  the canonical provider list, including any extension-registered providers.
- **Use `session.modelRuntime.getModels()` to discover API-key/setup providers dynamically.** This keeps Phi aligned with built-ins added by newer Pi releases
  (e.g. `qwen-token-plan`, `qwen-token-plan-cn` added in `0.81.0`) and with
  custom providers from `~/.pi/agent/models.json`.
- **Use `modelRuntime.getProviderAuthStatus(providerId)` for auth-source labels** (`environment`, `models_json_key`, `stored`, etc.).
- **Check `credentialStore.getSync(providerId)?.type` before labeling a provider as logged in or having an API key.** Some providers share the same ID across OAuth and API-key flows (for example `anthropic`), so a plain `has(providerId)` check is not enough. See `AGENTS.md` rule #18.
- **Call `await modelRuntime.refresh()` after direct credential/API-key mutations** so provider availability and custom `refreshModels()` hooks stay in sync. `ModelRuntime.login()` and `ModelRuntime.logout()` already refresh internally; Phi's command layer only reconciles the selected model afterward.
- **After auth changes, reconcile the active model against `modelRuntime.getAvailableSnapshot()`.** If the current model disappeared, switch to another available model; if none remain, reset `session.state.model` to the unauthenticated `unknown` sentinel (matching `pi-agent-core`'s `DEFAULT_MODEL`, never `undefined`) so the UI falls back to Login/Setup without breaking `1.9.1+`'s `AgentSession._promptModel()`. See `AGENTS.md` rules #19 and #42.
- **Do not deep-import Pi internals from `dist/modes/interactive/*`.** Recreate the behavior from public SDK methods only.
- **Handle `auth_url`, `device_code`, `info` (with `links`), and `manual_code` prompts.** Device-code providers such as GitHub Copilot, Kimi Code, and xAI emit `device_code` events; Google AI Ultra emits `info` events with clickable terms links and a `manual_code` prompt whose `message`/`placeholder` ask remote-browser users for the full redirect URL. Forward all fields rather than hardcoding prompt copy.

---

## Login Flow

Phi uses the SDK's `modelRuntime.login(providerId, 'oauth', interaction)` API:

```typescript
import { ModelRuntime, type AuthInteraction } from '@earendil-works/pi-coding-agent';

const interaction: AuthInteraction = {
  signal: abortController.signal,
  prompt: async (prompt) => {
    if (prompt.type === 'manual_code') {
      return await vscodeWindow.showInputBox({ prompt: prompt.message });
    }
    if (prompt.type === 'secret' || prompt.type === 'text') {
      return await vscodeWindow.showInputBox({ prompt: prompt.message });
    }
    return '';
  },
  notify: (event) => {
    if (event.type === 'auth_url') {
      vscodeEnv.openExternal(vscode.Uri.parse(event.url));
    } else if (event.type === 'device_code') {
      vscodeEnv.openExternal(vscode.Uri.parse(event.verificationUri));
      outputChannel.appendLine(`Enter code ${event.userCode} in the browser.`);
    } else if (event.type === 'progress') {
      outputChannel.appendLine(event.message);
    }
  },
};

// ModelRuntime.login() persists the credential and refreshes availability.
await modelRuntime.login(providerId, 'oauth', interaction);
```

---

## Building a State Snapshot (for `sync` message)

When the webview requests a full sync (`request_sync`), send the current session branch, not just `session.messages`:

```typescript
export function getHistoryEntries() {
  return session.sessionManager.getBranch();
}

export function buildSnapshot(): SyncState {
  return {
    entries: getHistoryEntries(),
    isStreaming: session.isStreaming,
    cwd,
    sessionFile: session.sessionFile ?? '',
    model: session.model?.id ?? 'unknown',
  };
}
```

`session.messages` is the current LLM context. After compaction it contains a compaction summary plus kept/post-compaction messages, so it can omit older visible conversation messages. `session.sessionManager.getBranch()` preserves the current visible branch, including pre-compaction messages and `compaction` entries for UI markers.

---

## AgentSessionEvent Types

These are the raw events from Pi SDK that the IPC bridge forwards to the webview.

```typescript
// Text streaming from assistant
{ type: "message_update", assistantMessageEvent: {
    type: "text_delta", delta: string
  }
}

// Thinking blocks (if thinking mode enabled)
{ type: "message_update", assistantMessageEvent: {
    type: "thinking_delta", delta: string
  }
}

// Tool execution lifecycle
{ type: "tool_execution_start", toolName: string, toolCallId: string }
{ type: "tool_execution_update", toolCallId: string, output: string }
{ type: "tool_execution_end", toolCallId: string, isError: boolean }

// Message lifecycle
{ type: "message_start", message: AgentMessage }
{ type: "message_end", message: AgentMessage }

// Agent lifecycle
{ type: "agent_start" }
{ type: "agent_end", messages: AgentMessage[], willRetry: boolean }
{ type: "agent_settled" }                  // added in 0.80.4

// Turn lifecycle
{ type: "turn_start" }
{ type: "turn_end", message: AgentMessage, toolResults: ToolResult[] }

// Auto-compaction
{ type: "compaction_start", reason: "manual" | "threshold" | "overflow" }
{ type: "compaction_end", reason, result, aborted, willRetry, errorMessage? }

// Auto-retry (added 0.80.6 / 0.81.1)
{ type: "auto_retry_start", attempt, maxAttempts, delayMs, errorMessage }
{ type: "auto_retry_end", success, attempt, finalError? }
{ type: "summarization_retry_scheduled", attempt, maxAttempts, delayMs, errorMessage }
{ type: "summarization_retry_attempt_start", source: "branchSummary" | "compaction", reason? }
{ type: "summarization_retry_finished" }

// Session info
{ type: "session_info_changed", name: string | undefined }
{ type: "thinking_level_changed", level: ThinkingLevel }
{ type: "entry_appended", entry: SessionEntry }

// Bash streaming (added 0.82.0)
{ type: "bash_execution_update", id?: string, delta: string }
```

Phi only forwards events; the webview ignores anything it doesn't render. Adding
new event types on the SDK side is a non-breaking change for Phi.

---

## Cleanup

```typescript
export async function dispose() {
  unsubscribe?.();
  await runtime?.dispose();
}
```

Call this from `deactivate()` in `extension.ts` and await it.

---

## Key Rules

1. **Only `agent-manager.ts` imports from `@earendil-works/pi-coding-agent`**. All other files go through `AgentManager`.

2. **Phi uses `AgentSessionRuntime` for session replacement**. `newSession()` / `switchSession()` go through the runtime, not `AgentSession`.

3. **After runtime session replacement, re-bind event subscriptions**. `runtime.session` changes after `newSession()` / `switchSession()`.

4. **`session.prompt()` throws if called during streaming** without a `streamingBehavior` option. Always check `session.isStreaming` first, or use `steer()`/`followUp()` during streaming.

5. **Sessions persist to `~/.pi/agent/sessions/`** automatically. No manual save needed.

6. **`SessionManager.list(cwd)` returns only sessions for the current project** (matched by cwd encoding in the directory name). Do not filter client-side.

7. **Image data must have the `data:` prefix stripped** before passing to the SDK. The SDK expects raw base64, not data URIs.

8. **Dispose the runtime in `deactivate()`**. Call `await runtime.dispose()` to avoid leaking the agent process.

9. **Mirror Pi's `/login` discovery using public SDK methods only**. Use `modelRuntime.getProviders()`, `modelRuntime.getAvailableSnapshot()`, and `modelRuntime.getProviderAuthStatus()` instead of hardcoding provider lists or deep-importing Pi's interactive-mode internals. `AuthStorage` was removed in pi-coding-agent `0.80.8`; use `ModelRuntime` + `FileCredentialStore` instead.

10. **After auth changes, reconcile the current model before refreshing the UI.** The selected model can become invalid after logout or API-key removal. Switch to another available model if possible; otherwise reset `session.state.model` to the unauthenticated `unknown` sentinel (never `undefined`) so Phi shows Login/Setup without breaking `AgentSession._promptModel()`.

---

## Migration notes

### `1.8.0` → `1.10.0` (2026-12-12)

**Pi 1.10.0 release upgrade.** Pi SDK was upgraded to `1.10.0` (covering releases `1.9.0`, `1.9.1`, and `1.10.0`) across `@earendil-works/pi-agent-core`, `@earendil-works/pi-ai`, and `@earendil-works/pi-coding-agent`.

Key changes & Phi alignments:
- **Zero-Auth Model Sentinel for `AgentSession._promptModel()` (1.9.1 / 1.10.0)**: Pi `1.9.1` added a `model` section to the system prompt, and `AgentSession._promptModel()` destructures `this.agent.state.model` whenever the system prompt is read or rebuilt (such as when MCP servers register tools). `pi-agent-core` itself never leaves `state.model` as `undefined` (using a `DEFAULT_MODEL` with `provider: "unknown"`). Updated `reconcileModelAfterAuthChange()` in `src/agent-manager.ts` to reset `session.state.model` to an `UNAUTHENTICATED_MODEL_SENTINEL` matching `DEFAULT_MODEL` instead of `undefined`, preventing `TypeError` crashes when logged out and keeping the thinking picker disabled.
- **Google AI Ultra Plan OAuth & Auth Interaction Alignment (1.9.0)**: Pi `1.9.0` added the `google-ai-ultra` subscription provider (`google-interactions` API, PKCE + DPoP loopback OAuth, auto-registered via `ModelRuntime.create()` and `registerBunOAuthFlows()`). Updated `src/credential-store.ts`, `src/agent-manager.ts`, and `src/commands.ts` to:
  - Forward `manual_code` `prompt.message` and `prompt.placeholder` (so remote-browser flows ask for the full redirect URL instead of a hardcoded auth code prompt).
  - Route `AuthEvent` `type: "info"` notifications (including clickable `links`, such as Google's Unpaid Services terms notice) to non-blocking VS Code information notifications with external link actions.
  - Prefer `provider.auth?.oauth?.signedInLabel` (e.g. `"Google AI Ultra plan connected"`) in post-login success toasts.
- **Radius Memberships & API Key Discovery (1.9.1)**: Radius now defaults to `deepseek-v4.1-flash` (`balanced` retired). Added `'radius': 'Radius'` to `API_KEY_PROVIDER_DISPLAY_NAMES` in `src/agent-manager.ts` so `RADIUS_API_KEY` is configurable through `Phi: Login` and `Phi: Add API Key` alongside Radius OAuth.
- **Ranked & Labelled Models (1.9.0)**: `Model` now supports optional `label?: string` (e.g. `preset`, `models-dir`, `hf cache`, `draft for <preset>`) and `rank?: number` (lower sorts first across providers). Updated `getAvailableModels()` in `src/agent-manager.ts` to pass `label` and `rank`, and updated `public/model-picker.js` and `public/style.css` to render dimmed label tags, match labels in search, sort lower-rank models first, and track `currentProvider` so identical model IDs across providers highlight accurately.
- **GPT-6.3 Astra & `llama.cpp` Chat-Template Thinking Levels (1.10.0)**: Added `gpt-6.3-astra` on `openai`/`openai-codex` (disallowing `off` thinking) and exact chat-template effort tiers for `llama.cpp` (e.g. Qwen3.8 `low`/`medium`/`xhigh`). Phi's `ThinkingLevelPicker` dynamically renders `session.getAvailableThinkingLevels()` and works automatically.
- **Pending Tool Namespaces, Codemode `api()`, & Upstream Fixes (1.9.0–1.10.0)**: Codemode scripts look up APIs with `api()` (`codemode.inlineBudget` now defaults to `0`) and no longer stall waiting on slow MCP servers thanks to `pi.registerPendingNamespace()` (the breaking change to `codemode`'s `reachesTools` is inert for Phi since Phi does not register late tools from `tool_call`). Also inherits fixes for `LLAMA_BASE_URL` startup refreshes, MCP stdio shutdown hangs/orphans, `before_agent_start` model-switch prompt updates, Copilot cache-miss attribution, symlinked `AGENTS.md` deduplication, and Qwen Token Plan thinking toggles.

### `1.5.2` → `1.8.0` (2026-12-09)

**Pi 1.8.0 release upgrade.** Pi SDK was upgraded to `1.8.0` (covering releases `1.6.0`, `1.6.1`, `1.7.0`, and `1.8.0`) across `@earendil-works/pi-agent-core`, `@earendil-works/pi-ai`, and `@earendil-works/pi-coding-agent`. No breaking changes affected Phi's public SDK surface.

Key changes & Phi alignments:
- **Session Stats & `pi.appendUsage()` (1.8.0)**: Pi 1.8.0 added `pi.appendUsage()` so extensions can record non-message usage (such as subagents) in session stats. `src/agent-manager.ts` now delegates `getSessionStats()` directly to `session.getSessionStats()` instead of manually summing only assistant messages, so extension usage, compaction/branch summary costs, and tool-result usage are all counted accurately.
- **Deduplicated Runtime Diagnostics (1.6.0 / 1.7.0)**: `src/agent-manager.ts` now calls `runtime.takeUnreportedDiagnostics()` on startup, session switch, and new session so unchanged warnings (including 1.7.0's invalid `models.json` diagnostic) are logged once instead of repeating on every session replacement.
- **Provider Catalog & Display Names (1.6.0–1.8.0)**:
  - GPT-6.2 Astra and GPT-6.2 Sol added (`gpt-6.2-sol` is now default for `openai`, `azure`, and `openai-codex`).
  - Updated default models for `mistral` (`mistral-medium-latest`), `cloudflare-workers-ai` / `cloudflare-ai-gateway` (`@cf/zai-org/glm-5.3`), `ant-ling` (`Ling-3.1-flash`), `opencode` (`kimi-k3.1-pro`), and Qwen Token Plan Individual (`qwen4-max`).
  - Updated `API_KEY_PROVIDER_DISPLAY_NAMES` in `src/agent-manager.ts` to rename `qwen-token-plan` / `qwen-token-plan-cn` to `Qwen Token Plan Team` / `Qwen Token Plan Team CN` and add friendly names for `ant-ling`, `cloudflare-ai-gateway`, `xiaomi-token-plan-*`, and `zai-coding-cn`.
- **Unresolved Stored `!command` Key Status (1.6.1)**: `getProviderAuthStatus()` now returns `{ configured: false, source: "stored" }` when a stored `!command` key fails to resolve. Updated `src/commands.ts` and `public/panels.js` to display `Stored key did not resolve` instead of a configured checkmark.
- **Stateless MCP (`2026-07-28`) & Codemode Improvements (1.6.1–1.8.0)**: Stateless MCP revision support, decision models (`models.classify()`) for Copilot/Radius/OpenCode/Baseten, Radius and OpenRouter `POST /images` codemode image generation, and unloaded `llama.cpp` model listing/autoloading.
- **Prompt Caching, Retries & Security (1.6.0–1.8.0)**: Preserved GitHub Copilot prompt caches across thinking-level/tool changes + cache warming for Copilot Claude, fixed `openai-codex` prompt caching and WebSocket reconnects, fixed same-tick `prompt()` races, reduced `SKILL.md` memory footprint, fixed `read` persisting stale "no image support" notes, and updated `undici` (`8.12.4`), `cross-spawn` (`7.1.2`), and `minimatch` (`11.0.9`).

### `1.4.0` → `1.5.2` (2026-11-14)

**Pi 1.5.2 release upgrade.** Pi SDK was upgraded to `1.5.2` (covering releases 1.5.0, 1.5.1, and 1.5.2) across `@earendil-works/pi-agent-core`, `@earendil-works/pi-ai`, and `@earendil-works/pi-coding-agent`.

Key changes & integrations:
- **Faster Streaming & Highlighting Caching (1.5.0)**: Large tool calls are parsed incrementally, and code-heavy answers and tool rows reuse highlighting and rendered Markdown instead of re-evaluating on every delta.
- **Anthropic Message Threads (1.5.1)**: Anthropic sessions send only new messages with server-side continuation, automatically falling back to full-context requests when the conversation history changes.
- **Idle Prompt Cache Warming (1.5.1)**: `cacheWarming` now defaults to `"idle"`, keeping eligible prompt caches warm for up to 30 minutes between runs when cost-effective.
- **Graceful Shutdown & OAuth Token Preservation (1.5.2)**: `runtime.dispose()` and `modelRuntime.settleCredentialWrites()` now explicitly wait for credential writes/rotations in progress before resolving, protecting OAuth refresh tokens from being lost if the extension is deactivated during a token refresh.
- **Session Recovery & Forking (1.5.2)**: Sessions whose working folder was moved or deleted can now be forked into the current working directory.
- **Tool Schema Validation via `@earendil-works/pi-schema` (1.5.0)**: Parameter validation moved to `@earendil-works/pi-schema`, providing unified coercion for plain JSON Schema and MCP tools.
- **Updated Default Models & Providers**:
  - `anthropic`: Claude Opus 5.5 (`claude-opus-5-5`)
  - `openai`: `gpt-6.1-sol`
  - `azure`: `gpt-6.1-sol`
  - `amazon-bedrock`: Claude Opus 5.5
  - `google` / `google-vertex`: Gemini 4 Argon
  - Added support and display names for Qwen Token Plan providers (`qwen-token-plan-individual-cn`, etc.).
- **Upstream Fixes**: Fixed race conditions during concurrent prompts and session-tree navigation, fixed thinking level being ignored in branch summaries, fixed HTML comments rendering as visible text, and fixed repeated image resize crashes on macOS.

### `1.0.4` → `1.4.0` (2026-10-31)

**Pi 1.4.0 release upgrade.** Pi SDK was upgraded to `1.4.0` across `@earendil-works/pi-agent-core`, `@earendil-works/pi-ai`, and `@earendil-works/pi-coding-agent`.

Key changes & integrations:
- **Tool Execution Timing (`durationMs`)**: Pi 1.1.0 added `durationMs` to `tool_execution_end` events, `AgentToolResult`, and persisted results across sessions. Phi updated `public/tool-card.js` (`finalizeToolCard`, `createHistoryCard`, `addHistoryResult`) and `public/style.css` (`.tool-duration`) to show execution time badges on completed tool cards.
- **Run Abort Tracking**: Added `aborted: boolean` to `agent_settled` session, extension, and JSON events so integrations can distinguish cancelled runs from completed runs.
- **Un-Capped Summaries**: Pi 1.4.0 compaction and branch summaries now use the model's actual output limit rather than a fixed token cap, eliminating generation limit errors when reasoning models output long thoughts.
- **Clean Model Switching**: Pi 1.3.0 drops prior thinking blocks from different models so new models don't mimic prior reasoning as plain text.
- **Tool Selection Modifiers & Resume**: Pi 1.1.0 added `+name` / `-name` tool modifiers and Pi 1.3.0 preserves active tool loadouts automatically across session reloads and switches.
- **Expanded Provider Ecosystem & Model Defaults**: Added friendly names in `src/agent-manager.ts` for `Together AI`, `TypeSafe`, `Xiaomi`, `NVIDIA`, and `Baseten`. Updated default Copilot model to `gpt-6.1-sol` and default NVIDIA model to `nemotron-3.5-super-vl-120b-a12b`.
- **Runtime Stability & Upstream Fixes**: Upstream fixes for transient gateway disconnect retries, `\u` unicode escapes in tool argument parsing, Windows `auth.json` lock retries, and unpaired tool results recovery after context limits.

### `0.99.2` → `1.0.4` (2026-10-07)

**Pi 1.0 release upgrade.** Pi SDK was upgraded to `1.0.4` across `@earendil-works/pi-agent-core`, `@earendil-works/pi-ai`, and `@earendil-works/pi-coding-agent`.

Key changes & integrations:
- **Azure Provider Renamed (`azure-openai-responses` → `azure`)**: Pi 1.0.3 renamed the Azure provider to `azure` and added Azure Foundry Chat Completions support (e.g. `azure/deepseek-v4-pro`). Phi updated `src/env-manager.ts` and `src/agent-manager.ts` to map `azure` while keeping `azure-openai-responses` as a fallback alias. Added automatic stored credential migration in `agent-manager.ts` (`initialize()`).
- **Codemode Images**: Codemode now supports image generation (`models.generateImages()`, Pi 1.0.0), file saving for generated images (`image()`, Pi 1.0.3), and returns image blocks when `tools.read()` reads image files (Pi 1.0.4). Updated `public/tool-card.js` (`formatResult()`) to render cleaner summaries for image blocks instead of raw JSON.
- **Thinking Level Sampling Overrides**: Pi 1.0.2 introduced `samplingParamsByThinkingLevel` for fine-grained sampling parameter control across OpenAI-compatible endpoints.
- **Tool Patterns & Resource Loader Options**: Pi 1.0.4 added wildcard `*` matching for `--tools` and `--exclude-tools`, along with `disabledBuiltinExtensions` support in `ResourceLoader`.
- **Runtime Stability**: Incorporates upstream fixes for cancelled OAuth token refreshes, MCP session shutdown cleanup, and frozen JavaScript globals in codemode.

### `0.84.2` → `0.99.2` (2026-10-05)

**Major upgrade and feature streamlining.** Pi SDK was upgraded to `0.99.2` across `@earendil-works/pi-agent-core`, `@earendil-works/pi-ai`, and `@earendil-works/pi-coding-agent`.

Key highlights:
- **Removal of Legacy Google Providers**: The custom compatibility package `src/legacy-google/` and the direct dependency on `@google/genai` were completely removed. This fully decoupled Phi from upstream internal changes (such as the `Context` → `TranscriptContext` change in 0.86.0) and uses Pi SDK's native provider runtime exclusively.
- **Credential Storage Migration**: Added an automatic startup migration in `agent-manager.ts` to purge obsolete `google-gemini-cli` and `google-antigravity` entries from `~/.phi/auth.json`.
- **Streamlined Extensions**: The custom Phi UI extension manager ("Manage Pi Extensions" modal, `phi.disabledExtensions` setting, and IPC toggle commands) was removed. Pi's native built-in extensions (`mcp`, `codemode`, `tool_search`) and user skills run natively without Phi interference.
- **Expanded Provider Ecosystem**: Pi 0.99.2 incorporates built-in support for Meta Muse (`meta`) and ChatGPT Subscription OAuth (`openaiChatGPT`) via `@earendil-works/pi-ai/bun-oauth`. Added `'meta': 'Meta (Muse)'` to friendly API key provider names.
- **Session Tree Entries**: Updated tree node serialization in `agent-manager.ts` to handle new session entry types (`context_edit` and `usage`).
- **Tool Card Rendering**: Enhanced `public/tool-card.js` with preview support for tools with a `code` argument (e.g. `codemode`).

### `0.83.0` → `0.84.2` (2026-08-14)

**No API migration changes were required.** Bumping the three Pi packages in
`package.json` preserved the public API surface Phi uses. The 0.84.0 release
introduced breaking changes targeted at the JSON/RPC wire protocols and a few
`ModelRuntime`/`ModelRegistry` methods that Phi does not call (see the list
below). Phi's in-process extension runner still emits the full `message` field
on `message_update` events, so the streaming path is untouched.

All of Phi's Pi imports are byte-identical between `0.83.0` and `0.84.2`:

- `createAgentSessionFromServices` / `createAgentSessionRuntime` / `createAgentSessionServices` — unchanged
- `getAgentDir`, `SessionManager` (`.continueRecent()`, `.list()`) — unchanged
- `ModelRuntime` (`.create()`, `.refresh()`, `.login()`, `.logout()`, `.getProviders()`, `.getProviderAuthStatus()`, `.getAvailableSnapshot()`, `.getModels()`) — unchanged
- `ModelRegistry` sync facade — unchanged
- `AgentSessionRuntime` / `AgentSessionRuntimeDiagnostic` / `CreateAgentSessionRuntimeFactory` — unchanged
- `AgentSession` public methods (`subscribe`, `prompt`, `steer`, `followUp`, `abort`, `setModel`, `cycleThinkingLevel`, `compact`, `setAutoCompactionEnabled`, `navigateTree`, `getSessionStats`, `getContextUsage`, `model`, `modelRuntime`, `state`, `messages`, `sessionManager`, `sessionFile`, `sessionName`, `thinkingLevel`, `autoCompactionEnabled`, `isStreaming`, `resourceLoader.getSkills()`) — unchanged
- `SessionInfo` / `SessionEntry` / `SessionStats` — unchanged
- `@earendil-works/pi-ai` `CredentialStore` / `Credential` / `CredentialInfo` / `AuthInteraction` / `AuthPrompt` / `AuthEvent` / `Provider` / `Model` / `Api` — unchanged
- `registerBunOAuthFlows` from `@earendil-works/pi-ai/bun-oauth` — unchanged
- `ExtensionAPI` (used by `src/legacy-google/index.ts`) — unchanged

Notable upstream changes since 0.83.0 that are inert for Phi:

- **0.84.0**: JSON and RPC `message_update` events now emit only `assistantMessageEvent` deltas (no cumulative `message` field, no `assistantMessageEvent.partial`). Phi forwards events from the in-process extension runner (`AgentSession._emitExtensionEvent`), which still emits the full `message` and `assistantMessageEvent` pair in both 0.83.0 and 0.84.2. Phi only reads `event.assistantMessageEvent` deltas in `public/app.js`, so it stays compatible regardless.
- **0.84.0**: `ModelRegistry.refresh()` signature change (`ModelsRefreshOptions`/`ModelsRefreshResult`). Phi uses `ModelRuntime.refresh()` (signature identical) instead, so this is inert.
- **0.84.0**: `ModelRuntime.setRuntimeApiKey()` / `removeRuntimeApiKey()` / `checkAuth()` / `getAvailable()` / `listCredentials()` now take an `AuthOperationOptions` parameter instead of `ModelsRefreshOptions`. Phi does not call any of these methods directly.
- **0.84.0**: `ModelRegistry.getApiKeyAndHeaders()` return type changed (`string | null` headers). Phi does not call this method.
- **0.84.0**: Config-form extension OAuth `refreshToken()` callbacks must accept an `AbortSignal`. Phi uses Pi's built-in OAuth flows via `registerBunOAuthFlows()` and does not register OAuth providers through the config-form `pi.registerProvider(name, { oauth })` API, so this is inert.
- **0.84.0**: `ModelsStreamTransforms` renamed to `ModelsRequestTransforms` (its header transformation now applies to all authenticated provider requests). Phi does not use these types.
- **0.84.0**: `pi-agent-core`'s inherited `AgentHarness` v2/v3 session APIs were replaced with the v4 lane-based `Session` / `SessionStorage` / `SessionRepo` APIs. Phi imports its types from `@earendil-works/pi-coding-agent`, not `pi-agent-core` directly, and only uses `SessionManager` / `SessionEntry` / `SessionInfo`, which are still exported unchanged.
- **0.84.0**: New built-in Baseten provider and `pi auth check` preflight. Phi's `getLoginProviders()` already discovers providers via `modelRuntime.getProviders()` / `getModels()`, so they appear automatically without code changes.
- **0.84.0**: New `CredentialSynchronizationError` and `ModelRuntimeAuthOverrides extends AuthOperationOptions`. Phi does not catch this error class specifically and does not construct `ModelRuntimeAuthOverrides`, so no migration is required.
- **0.84.0**: New transitive dependencies `@earendil-works/pi-client` and `@earendil-works/pi-protocol` (used by the Pi CLI binary). Phi does not import these and does not need to add them to `package.json`.
- **0.84.1**: New built-in Qwen Token Plan Individual provider (`qwen-token-plan-individual`). Phi's dynamic provider discovery surfaces it without code changes.
- **0.84.1**: `terminate` flag on blocked extension `tool_call` event results. Phi does not use the extension-event API.
- **0.84.2**: New `defaultTools` setting for configuring built-in tool selection globally or per project. Phi always uses the SDK default (read/bash/edit/write) and does not override this, so no change is required. The setting is respected automatically by `createAgentSessionServices()`.
- **0.84.2**: Fullscreen TUI mode, Mermaid/LaTeX rendering, per-directory `AGENTS.override.md`, `expandPromptTemplates` on `pi.sendUserMessage()`, `samplingParams` for custom OpenAI-compatible models, experimental strict JSON-schema constrained sampling under `PI_EXPERIMENTAL=1`. None of these are wired through Phi's webview; they are inert until/unless Phi chooses to expose them.

### `0.80.10` → `0.83.0` (2026-07-29)

**No API migration changes were required.** Bumping the three Pi packages in
`package.json` preserved the public API surface Phi uses. Because Phi packages the
extension host as one esbuild file, it separately registers the SDK's built-in
OAuth loaders before `ModelRuntime.create()` (see the Session Initialization
section above).

- `ModelRuntime.create({ credentials, authPath })` — unchanged
- `ModelRegistry` sync facade — unchanged
- `AgentSessionRuntime` / `createAgentSessionRuntime` / `createAgentSessionServices` / `createAgentSessionFromServices` — unchanged
- `AgentSession` public methods (`subscribe`, `prompt`, `steer`, `followUp`, `abort`, `setModel`, `cycleThinkingLevel`, `compact`, `setAutoCompactionEnabled`, `navigateTree`, `getSessionStats`, `getContextUsage`, `model`, `modelRuntime`, `state`, `messages`, `sessionManager`, `sessionFile`, `sessionName`, `thinkingLevel`, `autoCompactionEnabled`, `isStreaming`, `resourceLoader.getSkills()`) — unchanged
- `SessionInfo` / `SessionEntry` / `SessionManager.list` / `getAgentDir` — unchanged
- `@earendil-works/pi-ai` `CredentialStore` / `Credential` / `AuthInteraction` / `Provider` / `Model` / `Api` — unchanged

Notable SDK-side changes since 0.80.10 that are inert for Phi:

- **0.81.0**: Persisted tool/compaction/branch-summary usage in `getSessionStats()`.
  Phi's `getSessionStats()` in `agent-manager.ts` manually aggregates from
  `session.sessionManager.getEntries()` and was not affected.
- **0.81.0**: New built-in providers `qwen-token-plan` and `qwen-token-plan-cn`.
  Phi's `getLoginProviders()` already uses `modelRuntime.getProviders()` and
  `getModels()` so they appear automatically.
- **0.81.0**: `llama.cpp` router, full provider extensions, `get_available_thinking_levels` RPC command — not used by Phi.
- **0.82.0/0.82.1**: Constrained tool sampling, OpenRouter/Kimi Code OAuth,
  `ANTHROPIC_AUTH_TOKEN`, Claude Opus 5 — inert for Phi.
- **0.83.0**: New `StopReason: "pending"`, `rawStopReason` on messages, `usage?` on tool results, `fetch` injection on `Model`/`StreamOptions`, `pi auth print-api-key` CLI command — inert for Phi.
- **0.83.0**: TypeBox bumped from `1.1.38` → `1.3.7`. Phi does not import
  TypeBox directly (only transitively through the SDK) and none of the
  removed aliases (`Type.Base`, `Type.Awaited`, `Type.Promise`,
  `Type.AsyncIterator`, `Type.Iterator`, `Type.Options`, `Value.Mutate`)
  are referenced anywhere in `src/`, `public/`, or the legacy Google
  extension code, so the upgrade is safe.
- **0.83.0**: OAuth credential resolution now refreshes tokens with less than
  5 minutes of validity (vs. waiting until expiration). Phi's
  `modelRuntime.login()` flow automatically benefits.

### Earlier breakages worth knowing about

- **`0.80.8` removed `AuthStorage`** and the `modelRegistry` /
  `authStorage` options on `createAgentSessionServices()`. Phi was migrated
  to `ModelRuntime` + `FileCredentialStore` in `0.80.10` (see rule #9 above).
- **`0.80.8` made `ModelRegistry.refresh()` async** (`Promise<void>`). Phi
  always `await`s it after auth changes.
- **`0.80.6` introduced a `max` thinking level** above `xhigh`. Phi's
  `cycleThinkingLevel()` passes through whatever the SDK returns, so the new
  level is reachable without code changes.
