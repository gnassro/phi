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
  type AgentSessionRuntimeDiagnostic,
  type CreateAgentSessionRuntimeFactory,
  type SessionEntry,
  type SessionInfo,
  type SessionStats,
} from '@earendil-works/pi-coding-agent';
import type {
  Credential,
  CredentialStore,
  AuthInteraction,
  AuthPrompt,
  AuthEvent,
  Provider,
  Model,
  Api,
} from '@earendil-works/pi-ai';
import { registerBunOAuthFlows } from '@earendil-works/pi-ai/bun-oauth';
import { FileCredentialStore, type StoredCredential, LegacyLoginAdapter, type LegacyLoginCallbacks } from './credential-store.js';
import * as vscode from 'vscode';

/** Pi's thinking-level union, derived from the session API to avoid a direct import. */
type ThinkingLevel = Parameters<AgentSession['setThinkingLevel']>[0];
import * as path from 'path';
import * as os from 'os';

/**
 * AgentManager
 *
 * The ONLY module in Phi that imports from @earendil-works/pi-coding-agent.
 * All other files must go through this module's exported functions.
 *
 * Owns the Pi AgentSessionRuntime lifecycle:
 *   initialize() → prompt/steer/abort → dispose()
 *
 * Auth separation:
 *   - Phi uses its own auth file: ~/.phi/auth.json
 *   - Sessions are shared with the pi CLI: ~/.pi/agent/sessions/
 *
 * Rule: session.prompt() throws if called during streaming without
 * streamingBehavior. Always check isStreaming() first or use steer()/followUp().
 *
 * Migrated to @earendil-works/pi-coding-agent 0.80.10 (package renamed, AuthStorage removed,
 * ModelRuntime is now the canonical auth/model facade).
 */

// ─── Auth paths ──────────────────────────────────────────────────────────────

const PHI_CONFIG_DIR = path.join(os.homedir(), '.phi');
const PHI_AUTH_FILE = path.join(PHI_CONFIG_DIR, 'auth.json');

// ─── Internal state ──────────────────────────────────────────────────────────

let runtime: AgentSessionRuntime | null = null;
let session: AgentSession | null = null;
let sessionUnsubscribe: (() => void) | null = null;
let credentialStore: FileCredentialStore | null = null;
let modelRuntime: ModelRuntime | null = null;
let modelRegistry: ModelRegistry | null = null;
let cwd: string = process.cwd();
const listeners: Array<(event: AgentSessionEvent) => void> = [];

function forwardEvent(event: AgentSessionEvent): void {
  for (const listener of listeners) {
    listener(event);
  }
}

function bindSession(nextSession: AgentSession): void {
  sessionUnsubscribe?.();
  session = nextSession;
  sessionUnsubscribe = nextSession.subscribe(forwardEvent);
}

function logRuntimeDiagnostics(
  source: string,
  diagnostics: readonly AgentSessionRuntimeDiagnostic[]
): void {
  for (const diagnostic of diagnostics) {
    const prefix = `[Phi] ${source}: ${diagnostic.message}`;
    if (diagnostic.type === 'error') {
      console.error(prefix);
    } else if (diagnostic.type === 'warning') {
      console.warn(prefix);
    } else {
      console.info(prefix);
    }
  }
}

function logModelFallbackMessage(source: string, message?: string): void {
  if (message) {
    console.warn(`[Phi] ${source}: ${message}`);
  }
}

// ─── Auth adapter: wraps FileCredentialStore as pi-ai CredentialStore ────────

class PhiCredentialStore implements CredentialStore {
  private store: FileCredentialStore;

  constructor(store: FileCredentialStore) {
    this.store = store;
  }

  async read(providerId: string): Promise<Credential | undefined> {
    return this.store.getSync(providerId) as Credential | undefined;
  }

  async list(): Promise<readonly import('@earendil-works/pi-ai').CredentialInfo[]> {
    const infos = await this.store.list();
    return infos as import('@earendil-works/pi-ai').CredentialInfo[];
  }

  async modify(
    providerId: string,
    fn: (current: Credential | undefined) => Promise<Credential | undefined>
  ): Promise<Credential | undefined> {
    return this.store.modify(
      providerId,
      async (current) => fn(current as Credential | undefined) as Promise<StoredCredential | undefined>
    ) as unknown as Credential | undefined;
  }

  async delete(providerId: string): Promise<void> {
    await this.store.delete(providerId);
  }
}

// ─── Lifecycle ────────────────────────────────────────────────────────────────

/**
 * Boot the Pi session runtime for the given workspace directory.
 * Called once from extension.ts activate().
 *
 * Migrated 0.80.10: AuthStorage is no longer exported. We use
 * ModelRuntime + FileCredentialStore instead.
 */
export async function initialize(workspaceCwd: string): Promise<void> {
  cwd = workspaceCwd;

  // The Pi OAuth loaders normally use runtime-relative dynamic imports. Since
  // Phi ships the extension host as one esbuild bundle, register the built-in
  // flows statically so login does not look for dist/anthropic.js (or the
  // equivalent module for another provider) beside dist/extension.js.
  registerBunOAuthFlows();

  const agentDir = getAgentDir();
  credentialStore = new FileCredentialStore(PHI_AUTH_FILE);

  // Clean up obsolete legacy Google credentials if present
  if (credentialStore.has('google-gemini-cli')) {
    await credentialStore.delete('google-gemini-cli');
  }
  if (credentialStore.has('google-antigravity')) {
    await credentialStore.delete('google-antigravity');
  }

  // Migrate legacy azure-openai-responses provider key to azure if present (Pi 1.0.3+)
  if (credentialStore.has('azure-openai-responses') && !credentialStore.has('azure')) {
    const azureCred = credentialStore.getSync('azure-openai-responses');
    if (azureCred) {
      await credentialStore.modify('azure', async () => azureCred);
      await credentialStore.delete('azure-openai-responses');
    }
  }

  // Create ModelRuntime with our credential store (replaces old AuthStorage).
  const phiCredStore = new PhiCredentialStore(credentialStore);
  modelRuntime = await ModelRuntime.create({
    credentials: phiCredStore,
    authPath: PHI_AUTH_FILE,
  });

  // ModelRegistry is a sync compatibility facade wrapping ModelRuntime.
  modelRegistry = new ModelRegistry(modelRuntime);

  const createRuntime: CreateAgentSessionRuntimeFactory = async ({
    cwd: runtimeCwd,
    sessionManager,
    sessionStartEvent,
  }) => {
    const services = await createAgentSessionServices({
      cwd: runtimeCwd,
      agentDir,
      modelRuntime: modelRuntime ?? undefined,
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
  await reconcileModelAfterAuthChange();
  logRuntimeDiagnostics('Session startup', runtime.takeUnreportedDiagnostics());
  logModelFallbackMessage('Session startup', runtime.modelFallbackMessage);
}

export function setCwd(newCwd: string): void {
  cwd = newCwd;
}

export async function dispose(): Promise<void> {
  sessionUnsubscribe?.();
  sessionUnsubscribe = null;

  const currentRuntime = runtime;
  runtime = null;
  session = null;
  credentialStore = null;
  modelRuntime = null;
  modelRegistry = null;
  listeners.length = 0;

  await currentRuntime?.dispose();
}

// ─── Event subscription ───────────────────────────────────────────────────────

export function subscribe(
  listener: (event: AgentSessionEvent) => void
): () => void {
  listeners.push(listener);
  return () => {
    const idx = listeners.indexOf(listener);
    if (idx !== -1) listeners.splice(idx, 1);
  };
}

// ─── Messaging ────────────────────────────────────────────────────────────────

export interface ImagePayload {
  type: 'image';
  data: string;
  mimeType: string;
}

export async function prompt(
  text: string,
  images?: ImagePayload[]
): Promise<void> {
  if (!session) throw new Error('[Phi] AgentManager not initialized');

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

export async function followUp(text: string): Promise<void> {
  if (!session) throw new Error('[Phi] AgentManager not initialized');
  await session.followUp(text);
}

export async function abort(): Promise<void> {
  if (!session) return;
  await session.abort();
}

// ─── Session management ───────────────────────────────────────────────────────

/** Fields the webview actually reads from a session list. */
export type SessionSummary = Pick<SessionInfo, 'path' | 'name' | 'firstMessage' | 'modified' | 'messageCount'>;

/**
 * Session list for the webview, trimmed to the fields it reads.
 *
 * `SessionInfo` also carries `allMessagesText` (every transcript as one string),
 * which would be cloned over IPC on every request — the History panel and the
 * empty state only need title, date and message count.
 */
export async function getSessionSummaries(): Promise<SessionSummary[]> {
  const sessions = await SessionManager.list(cwd);
  return sessions.map(({ path, name, firstMessage, modified, messageCount }) => ({
    path,
    name,
    firstMessage,
    modified,
    messageCount,
  }));
}

export async function switchSession(sessionPath: string): Promise<void> {
  if (!runtime) throw new Error('[Phi] AgentManager not initialized');
  await runtime.switchSession(sessionPath);
  bindSession(runtime.session);
  // Auth does not change here, so skip the provider model refresh: it costs a
  // network round trip per dynamic provider and would delay every switch.
  await reconcileModelAfterAuthChange({ refresh: false });
  logRuntimeDiagnostics('Session switch', runtime.takeUnreportedDiagnostics());
  logModelFallbackMessage('Session switch', runtime.modelFallbackMessage);
}

export async function newSession(): Promise<void> {
  if (!runtime) throw new Error('[Phi] AgentManager not initialized');
  await runtime.newSession();
  bindSession(runtime.session);
  // See switchSession(): no auth change, so no provider refresh.
  await reconcileModelAfterAuthChange({ refresh: false });
  logRuntimeDiagnostics('New session', runtime.takeUnreportedDiagnostics());
  logModelFallbackMessage('New session', runtime.modelFallbackMessage);
}

// ─── State accessors ──────────────────────────────────────────────────────────

export function isStreaming(): boolean {
  return session?.isStreaming ?? false;
}

export function getMessages() {
  return session?.messages ?? [];
}

export function getHistoryEntries(): SessionEntry[] {
  return session?.sessionManager.getBranch() ?? [];
}

export function getSessionFile(): string {
  return session?.sessionFile ?? '';
}

export function getModel(): string {
  return session?.model?.id ?? 'unknown';
}

export function getCwd(): string {
  return cwd;
}

function serializeModelInfo(model: { id: string; provider: string; contextWindow: number } | null) {
  return model
    ? { id: model.id, provider: model.provider, contextWindow: model.contextWindow }
    : null;
}

function resolveCurrentAvailableModel() {
  if (!session) return null;
  const currentModel = session.model;
  if (!currentModel) return null;
  const available = session.modelRuntime.getAvailableSnapshot();
  return available.find(
    (m: Model<Api>) => m.id === currentModel.id && m.provider === currentModel.provider
  ) ?? null;
}

// ─── Model & thinking ─────────────────────────────────────────────────────────

export function getState() {
  if (!session) return null;
  const model = resolveCurrentAvailableModel();
  return {
    model: serializeModelInfo(model),
    thinkingLevel: session.thinkingLevel,
    availableThinkingLevels: session.getAvailableThinkingLevels(),
    autoCompactionEnabled: session.autoCompactionEnabled,
    sessionName: session.sessionName ?? null,
  };
}

export function getAvailableModels() {
  if (!session) return [];
  return session.modelRuntime.getAvailableSnapshot().map((m: Model<Api>) => ({
    id: m.id,
    provider: m.provider,
    contextWindow: m.contextWindow,
    ...(m.label ? { label: m.label } : {}),
    ...(typeof m.rank === 'number' ? { rank: m.rank } : {}),
  }));
}

export async function setModel(provider: string, modelId: string): Promise<boolean> {
  if (!session) return false;
  const models = session.modelRuntime.getAvailableSnapshot();
  const target = models.find((m: Model<Api>) => m.id === modelId && m.provider === provider);
  if (!target) return false;
  await session.setModel(target);
  return true;
}

export function setThinkingLevel(level: string): string | undefined {
  if (!session) return undefined;
  session.setThinkingLevel(level as ThinkingLevel);
  return session.thinkingLevel;
}

export function getSessionStats(): SessionStats | null {
  if (!session) return null;
  return session.getSessionStats();
}

export function getContextUsage() {
  if (!session) return null;
  return session.getContextUsage() ?? null;
}

export async function compact(): Promise<any> {
  if (!session) return;
  return await session.compact();
}

export function setAutoCompaction(enabled: boolean): void {
  if (!session) return;
  session.setAutoCompactionEnabled(enabled);
}

// ─── Auth / login-capable providers ───────────────────────────────────────────

type ProviderAuthSource =
  | 'stored'
  | 'runtime'
  | 'environment'
  | 'fallback'
  | 'models_json_key'
  | 'models_json_command';

type ProviderCredentialType = 'oauth' | 'api_key';

const BEDROCK_PROVIDER_ID = 'amazon-bedrock';
const CLOUDFLARE_PROVIDER_ID = 'cloudflare-workers-ai';

const API_KEY_PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  'ant-ling': 'Ant Ling',
  anthropic: 'Anthropic',
  [BEDROCK_PROVIDER_ID]: 'Amazon Bedrock',
  azure: 'Azure (OpenAI / Foundry)',
  'azure-openai-responses': 'Azure OpenAI Responses',
  baseten: 'Baseten',
  cerebras: 'Cerebras',
  'cloudflare-ai-gateway': 'Cloudflare AI Gateway',
  [CLOUDFLARE_PROVIDER_ID]: 'Cloudflare Workers AI',
  deepseek: 'DeepSeek',
  fireworks: 'Fireworks',
  google: 'Google Gemini',
  'google-vertex': 'Google Vertex AI',
  groq: 'Groq',
  huggingface: 'Hugging Face',
  'kimi-coding': 'Kimi For Coding',
  meta: 'Meta (Muse)',
  mistral: 'Mistral',
  minimax: 'MiniMax',
  'minimax-cn': 'MiniMax (China)',
  moonshotai: 'Moonshot AI',
  'moonshotai-cn': 'Moonshot AI (China)',
  nvidia: 'NVIDIA',
  opencode: 'OpenCode Zen',
  'opencode-go': 'OpenCode Go',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  'qwen-token-plan': 'Qwen Token Plan Team',
  'qwen-token-plan-cn': 'Qwen Token Plan Team CN',
  'qwen-token-plan-individual': 'Qwen Token Plan Individual',
  'qwen-token-plan-individual-cn': 'Qwen Token Plan Individual (China)',
  radius: 'Radius',
  together: 'Together AI',
  typesafe: 'TypeSafe',
  'vercel-ai-gateway': 'Vercel AI Gateway',
  xai: 'xAI',
  xiaomi: 'Xiaomi',
  'xiaomi-token-plan-ams': 'Xiaomi Token Plan (AMS)',
  'xiaomi-token-plan-cn': 'Xiaomi Token Plan (China)',
  'xiaomi-token-plan-sgp': 'Xiaomi Token Plan (SGP)',
  zai: 'ZAI',
  'zai-coding-cn': 'ZAI Coding (China)',
};

export interface ProviderAuthStatusInfo {
  configured: boolean;
  source?: ProviderAuthSource;
  label?: string;
}

export interface OAuthProviderInfo {
  id: string;
  name: string;
  loggedIn: boolean;
  authStatus: ProviderAuthStatusInfo;
}

export interface ApiKeyProviderInfo {
  name: string;
  id: string;
  hasKey: boolean;
  authStatus: ProviderAuthStatusInfo;
  setupHint?: string;
}

export interface LoginProviderInfo {
  id: string;
  name: string;
  authType: ProviderCredentialType;
  storedCredentialType: ProviderCredentialType | null;
  authStatus: ProviderAuthStatusInfo;
  signedInLabel?: string;
  setupHint?: string;
  setupOnly: boolean;
}

export interface StoredCredentialProviderInfo {
  id: string;
  name: string;
  authType: ProviderCredentialType;
}

function getCurrentModelRuntime(): ModelRuntime | null {
  return modelRuntime ?? session?.modelRuntime ?? null;
}

/**
 * Refresh model registry auth state.
 * Migrated 0.80.8+: refresh() is now async (was sync void).
 */
async function refreshModelRegistryAuthState(): Promise<void> {
  const mr = getCurrentModelRuntime();
  if (mr) {
    await mr.refresh();
  }
}

export interface AuthModelReconciliationResult {
  selectedModel: { id: string; provider: string; contextWindow: number } | null;
  switchedModel: boolean;
  clearedModel: boolean;
}

/**
 * Safe placeholder matching pi-agent-core's DEFAULT_MODEL.
 *
 * Pi 1.9.1+ destructures `this.agent.state.model` inside `AgentSession._promptModel()`
 * whenever the system prompt is read or rebuilt (e.g. when MCP tools finish registering).
 * Never assign `undefined` to `session.state.model`; reset to this sentinel instead so
 * `resolveCurrentAvailableModel()` still returns `null` without crashing `_promptModel()`.
 */
const UNAUTHENTICATED_MODEL_SENTINEL: Model<Api> = {
  id: 'unknown',
  name: 'unknown',
  api: 'unknown',
  provider: 'unknown',
  baseUrl: '',
  reasoning: false,
  input: [],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 0,
  maxTokens: 0,
};

/**
 * After auth changes, ensure the active model still points to an available model.
 */
export async function reconcileModelAfterAuthChange(
  options: { refresh?: boolean } = {}
): Promise<AuthModelReconciliationResult> {
  if (!session) {
    return { selectedModel: null, switchedModel: false, clearedModel: false };
  }

  if (options.refresh !== false) {
    await refreshModelRegistryAuthState();
  }

  const availableModels = [...session.modelRuntime.getAvailableSnapshot()] as Array<{ id: string; provider: string; contextWindow: number }>;
  const currentModel = session.model;
  const matchingModel = currentModel
    ? availableModels.find(
      (model) => model.id === currentModel.id && model.provider === currentModel.provider
    ) ?? null
    : null;

  if (matchingModel) {
    if (currentModel !== matchingModel) {
      (session.state as any).model = matchingModel;
    }
    return {
      selectedModel: serializeModelInfo(matchingModel),
      switchedModel: false,
      clearedModel: false,
    };
  }

  const fallbackModel = availableModels[0] ?? null;
  if (fallbackModel) {
    await session.setModel(fallbackModel as Model<Api>);
    return {
      selectedModel: serializeModelInfo(fallbackModel),
      switchedModel: true,
      clearedModel: false,
    };
  }

  const hadRealModel = !!currentModel && currentModel.provider !== UNAUTHENTICATED_MODEL_SENTINEL.provider;
  if (currentModel !== UNAUTHENTICATED_MODEL_SENTINEL) {
    (session.state as any).model = UNAUTHENTICATED_MODEL_SENTINEL;
  }

  return {
    selectedModel: null,
    switchedModel: false,
    clearedModel: hadRealModel,
  };
}

function getStoredCredentialType(providerId: string): ProviderCredentialType | null {
  const credential = credentialStore?.getSync(providerId);
  if (credential?.type === 'oauth') return 'oauth';
  if (credential?.type === 'api_key') return 'api_key';
  return null;
}

function getProviderAuthStatus(providerId: string): ProviderAuthStatusInfo {
  const status = getCurrentModelRuntime()?.getProviderAuthStatus(providerId) ?? { configured: false };
  return {
    configured: !!status.configured,
    source: status.source as ProviderAuthSource | undefined,
    label: status.label,
  };
}

function getApiKeyProviderDisplayName(providerId: string): string {
  return API_KEY_PROVIDER_DISPLAY_NAMES[providerId] ?? providerId;
}

function isApiKeyLoginProvider(providerId: string, oauthProviderIds: Set<string>): boolean {
  if (providerId in API_KEY_PROVIDER_DISPLAY_NAMES) {
    return true;
  }
  return !oauthProviderIds.has(providerId);
}

function getProviderSetupHint(providerId: string): string | undefined {
  switch (providerId) {
    case BEDROCK_PROVIDER_ID:
      return 'Uses AWS credentials or bearer tokens instead of a single API key.';
    case CLOUDFLARE_PROVIDER_ID:
      return 'Requires CLOUDFLARE_ACCOUNT_ID in your environment in addition to the API key.';
    default:
      return undefined;
  }
}

/**
 * Get list of available OAuth providers with login status.
 * Migrated: uses ModelRuntime.getProviders() instead of AuthStorage.getOAuthProviders().
 */
export function getOAuthProviders(): OAuthProviderInfo[] {
  const mr = getCurrentModelRuntime();
  if (!mr) return [];
  const providers = mr.getProviders();
  return providers
    .filter((p: Provider) => p.auth?.oauth)
    .map((p: Provider) => ({
      id: p.id,
      name: p.name,
      loggedIn: getStoredCredentialType(p.id) === 'oauth',
      authStatus: getProviderAuthStatus(p.id),
    }));
}

/**
 * Get login-capable providers, mirroring Pi's interactive /login discovery.
 */
export function getLoginProviders(
  authType?: ProviderCredentialType
): LoginProviderInfo[] {
  const mr = getCurrentModelRuntime();
  if (!mr || !session) return [];

  const allProviders = mr.getProviders();
  const oauthProviders = allProviders.filter((p: Provider) => p.auth?.oauth);
  const oauthProviderIds = new Set(oauthProviders.map((p: Provider) => p.id));

  const providers: LoginProviderInfo[] = [];

  if (!authType || authType === 'oauth') {
    for (const provider of oauthProviders) {
      providers.push({
        id: provider.id,
        name: provider.name,
        authType: 'oauth',
        storedCredentialType: getStoredCredentialType(provider.id),
        authStatus: getProviderAuthStatus(provider.id),
        signedInLabel: provider.auth?.oauth?.signedInLabel,
        setupHint: undefined,
        setupOnly: false,
      });
    }
  }

  if (!authType || authType === 'api_key') {
    const modelProviders = new Set(session.modelRuntime.getModels().map((m: Model<Api>) => m.provider));
    for (const providerId of modelProviders) {
      if (!isApiKeyLoginProvider(providerId, oauthProviderIds)) continue;
      providers.push({
        id: providerId,
        name: getApiKeyProviderDisplayName(providerId),
        authType: 'api_key',
        storedCredentialType: getStoredCredentialType(providerId),
        authStatus: getProviderAuthStatus(providerId),
        setupHint: getProviderSetupHint(providerId),
        setupOnly: providerId === BEDROCK_PROVIDER_ID,
      });
    }
  }

  return providers.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Get stored credentials of a specific type (or all stored credentials).
 */
export function getStoredCredentialProviders(
  authType?: ProviderCredentialType
): StoredCredentialProviderInfo[] {
  const mr = getCurrentModelRuntime();
  const nameById = new Map(
    (mr?.getProviders() ?? []).map((p: Provider) => [p.id, p.name])
  );

  const providers: StoredCredentialProviderInfo[] = [];
  for (const providerId of credentialStore?.listIds() ?? []) {
    const credential = credentialStore?.getSync(providerId);
    if (!credential) continue;
    const credentialType = credential.type === 'oauth' ? 'oauth' : 'api_key';
    if (authType && credentialType !== authType) continue;

    providers.push({
      id: providerId,
      name: credentialType === 'oauth'
        ? (nameById.get(providerId) ?? providerId)
        : getApiKeyProviderDisplayName(providerId),
      authType: credentialType,
    });
  }

  return providers.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Login to an OAuth provider.
 * Migrated 0.80.8+: Uses ModelRuntime.login() with AuthInteraction.
 */
export async function login(
  providerId: string,
  callbacks: LegacyLoginCallbacks
): Promise<void> {
  if (!modelRuntime) throw new Error('[Phi] AgentManager not initialized');

  const adapter = new LegacyLoginAdapter(callbacks);
  const interaction = adapter.toAuthInteraction();

  // ModelRuntime.login() persists the credential and refreshes model
  // availability itself. Avoid doing a second refresh here; GitHub Copilot's
  // device-code login performs additional network work after authorization.
  await modelRuntime.login(providerId, 'oauth', interaction);
}

/**
 * Logout from a provider (clears stored OAuth credentials).
 */
export async function logout(providerId: string): Promise<void> {
  if (!credentialStore) return;
  await credentialStore.delete(providerId);
  try {
    await modelRuntime?.logout(providerId);
  } catch {
    // ModelRuntime logout may fail if provider isn't registered — ignore
  }
  await refreshModelRegistryAuthState();
}

/**
 * Check if a provider has credentials (API key or OAuth).
 */
export function hasAuth(providerId: string): boolean {
  if (!credentialStore) return false;
  return credentialStore.has(providerId);
}

/**
 * Get dynamic API-key providers with their stored-key status.
 */
export function getApiKeyProviders(): ApiKeyProviderInfo[] {
  return getLoginProviders('api_key').map((provider) => ({
    name: provider.name,
    id: provider.id,
    hasKey: provider.storedCredentialType === 'api_key',
    authStatus: provider.authStatus,
    setupHint: provider.setupHint,
  }));
}

/**
 * Set an API key for a provider. Saved directly to ~/.phi/auth.json.
 */
export async function setApiKey(providerId: string, key: string): Promise<void> {
  if (!credentialStore) throw new Error('[Phi] AgentManager not initialized');
  await credentialStore.modify(providerId, async () => ({
    type: 'api_key' as const,
    key,
  } as unknown as StoredCredential));
  await refreshModelRegistryAuthState();
}

/**
 * Remove an API key for a provider.
 */
export async function removeApiKey(providerId: string): Promise<void> {
  if (!credentialStore) return;
  await credentialStore.delete(providerId);
  await refreshModelRegistryAuthState();
}

// ─── Tree / branching ─────────────────────────────────────────────────────────

interface SessionTreeNode {
  entry: any;
  children: SessionTreeNode[];
  label?: string;
}

export interface SerializedTreeNode {
  id: string;
  parentId: string | null;
  type: string;
  label?: string;
  preview: string;
  role?: string;
  childIds: string[];
}

export function getSkills() {
  if (!session) return [];
  return session.resourceLoader.getSkills().skills;
}

export function getTree(): { nodes: SerializedTreeNode[]; leafId: string | null } {
  if (!session) return { nodes: [], leafId: null };
  const sm = session.sessionManager;
  const rawTree = sm.getTree();
  const leafId = sm.getLeafId();
  return {
    nodes: serializeTreeFlat(rawTree),
    leafId,
  };
}

function getEntryPreview(entry: any): { preview: string; role?: string } {
  let preview = '';
  let role: string | undefined;

  switch (entry.type) {
    case 'message': {
      const msg = entry.message;
      role = msg.role;
      if (typeof msg.content === 'string') {
        preview = msg.content.substring(0, 120);
      } else if (Array.isArray(msg.content)) {
        const textParts: string[] = [];
        const toolNames: string[] = [];
        for (const block of msg.content as any[]) {
          if (block.type === 'text' && block.text) {
            textParts.push(block.text);
          } else if (block.type === 'tool_use' && block.name) {
            const argPreview = block.input?.path || block.input?.command?.substring(0, 50) || '';
            toolNames.push(argPreview ? `${block.name}(${argPreview})` : block.name);
          } else if (block.type === 'tool_result') {
            // Skip
          }
        }
        if (textParts.length > 0) {
          preview = textParts.join(' ').substring(0, 120);
        } else if (toolNames.length > 0) {
          preview = toolNames.join(', ').substring(0, 120);
        }
      }
      if (!preview) {
        preview = role === 'user' ? '(empty)' : '(tool calls)';
      }
      break;
    }
    case 'compaction':
      preview = 'Context compacted';
      break;
    case 'branch_summary':
      preview = entry.summary?.substring(0, 80) || 'Branch summary';
      break;
    case 'model_change':
      preview = `Model → ${entry.modelId}`;
      break;
    case 'thinking_level_change':
      preview = `Thinking → ${entry.thinkingLevel}`;
      break;
    case 'custom_message':
      preview = (entry as any).content?.substring(0, 80) || 'Custom message';
      break;
    case 'context_edit':
      preview = 'Context edited';
      break;
    case 'usage':
      preview = 'Usage recorded';
      break;
    default:
      preview = entry.type;
  }

  return { preview, role };
}

function serializeTreeFlat(roots: SessionTreeNode[]): SerializedTreeNode[] {
  const result: SerializedTreeNode[] = [];
  const stack: SessionTreeNode[] = [];

  for (let i = roots.length - 1; i >= 0; i--) {
    stack.push(roots[i]);
  }

  while (stack.length > 0) {
    const node = stack.pop()!;
    const { preview, role } = getEntryPreview(node.entry);
    result.push({
      id: node.entry.id,
      parentId: node.entry.parentId,
      type: node.entry.type,
      label: node.label,
      preview,
      role,
      childIds: node.children.map(c => c.entry.id),
    });
    for (let i = node.children.length - 1; i >= 0; i--) {
      stack.push(node.children[i]);
    }
  }

  return result;
}

export async function navigateTree(
  targetId: string,
  options: {
    summarize?: boolean;
    customInstructions?: string;
  } = {}
): Promise<{ cancelled: boolean }> {
  if (!session) return { cancelled: true };
  const result = await session.navigateTree(targetId, {
    summarize: options.summarize,
    customInstructions: options.customInstructions,
  });
  return { cancelled: result.cancelled };
}

/**
 * Set or clear a label on an entry.
 */
export function setLabel(entryId: string, label: string | undefined): void {
  if (!session) return;
  session.sessionManager.appendLabelChange(entryId, label ?? '');
}
