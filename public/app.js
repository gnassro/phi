/**
 * app.js — Phi Webview Main Coordinator
 *
 * Slim orchestrator that wires up all modules and handles the core Pi event loop.
 * All communication via VscodeIPC (VS Code message passing).
 */
import { VscodeIPC } from './vscode-ipc.js';
import { escapeHtml } from './html-utils.js';
import { ChatInput } from './chat-input.js';
import { MessageRenderer } from './message-renderer.js';
import { ToolCardRenderer } from './tool-card.js';
import { StateManager } from './state.js';
import { SessionSidebar } from './session-sidebar.js';
import { hasConversation, sessionDisplayTitle } from './session-utils.js';
import { EXTENSION_VERSION, EXTENSION_VERSION_WITH_BUILD, PI_SDK_VERSION } from './version.js';

// Modules extracted from app.js
import { AttachmentManager } from './attachment-manager.js';
import { FileMentionPicker } from './file-mention.js';
import { ModelPicker } from './model-picker.js';
import { ThinkingLevelPicker } from './thinking-level-picker.js';
import { CostMonitor } from './cost-monitor.js';
import { CommandPalette } from './command-palette.js';
import { TreePanel } from './tree-panel.js';
import { PromptAutocomplete } from './prompt-autocomplete.js';
import { PanelsManager } from './panels.js';
import { initializeTooltipPlacement } from './tooltip-utils.js';

// ─── Core instances ───────────────────────────────────────────────────────────

const messagesEl = document.getElementById('messages');
const state = new StateManager();
const messageRenderer = new MessageRenderer(messagesEl);
const toolCardRenderer = new ToolCardRenderer(messagesEl);

const chatInput = new ChatInput('message-input', 'chat-form', (text) => {
  sendMessage(text);
});

// ─── Module instances ─────────────────────────────────────────────────────────

const attachmentManager = new AttachmentManager(chatInput);
const fileMention = new FileMentionPicker(chatInput, 'file-mention-menu');
const modelPicker = new ModelPicker();
const thinkingLevelPicker = new ThinkingLevelPicker('thinking-dropdown');
const costMonitor = new CostMonitor();
const treePanel = new TreePanel();

// Keeps CSS tooltips inside a narrow sidebar
initializeTooltipPlacement();

const sidebar = new SessionSidebar(
  document.getElementById('session-list'),
  (session) => panels.handleSessionSelect(session)
);

// Loading state shown while a conversation is being opened.
// A switch costs a session file read plus a services rebuild (~75ms warm) and
// keeps the previous conversation on screen until it lands, so the spinner is
// delayed: a fast switch must not flash. A new chat replaces the conversation
// outright, so it announces itself immediately (`delay = 0`).
// The `sync` it triggers clears everything; the watchdog covers an open that
// never completes.
const SESSION_LOADING_DELAY_MS = 120;
const SESSION_LOADING_TIMEOUT_MS = 15000;

let sessionLoadingShowTimer = null;
let sessionLoadingTimeoutTimer = null;

function showSessionLoading(label, delay = SESSION_LOADING_DELAY_MS) {
  clearSessionLoading();
  sessionLoadingShowTimer = setTimeout(() => {
    sessionLoadingShowTimer = null;
    messageRenderer.renderLoading(label);
    sessionLoadingTimeoutTimer = setTimeout(() => {
      sessionLoadingTimeoutTimer = null;
      messageRenderer.clear();
      messageRenderer.renderSystemMessage('The session did not load. Try again.');
    }, SESSION_LOADING_TIMEOUT_MS);
  }, delay);
}

function clearSessionLoading() {
  clearTimeout(sessionLoadingShowTimer);
  clearTimeout(sessionLoadingTimeoutTimer);
  sessionLoadingShowTimer = null;
  sessionLoadingTimeoutTimer = null;
}

function renderWelcomeRecent() {
  messageRenderer.renderRecentSessions(
    sidebar.sessionsForEmptyState(),
    (session) => panels.handleSessionSelect(session)
  );
}

const COMPLETION_SOUND_STORAGE_KEY = 'phi-completion-sound';

let completionSoundEnabled = localStorage.getItem(COMPLETION_SOUND_STORAGE_KEY) === 'true';
let completionSoundAudioContext = null;
let shouldNotifyOnAgentEnd = false;
let currentAgentOutcome = 'success';

const panels = new PanelsManager({
  sidebar,
  chatInput,
  onSessionSelect: (session) => {
    costMonitor.reset();
    showSessionLoading(`Opening ${sessionDisplayTitle(session)}…`);
  },
  onNewSession: () => {
    // The host checks for unsent drafts and announces the loading state for
    // every entry point, so nothing to reset or show here yet.
    VscodeIPC.send({ type: 'new_session' });
  },
  hasDraft: () => hasUnsentDraft(),
  onToggleCompletionSound: (enabled) => {
    completionSoundEnabled = enabled;
    if (enabled) unlockCompletionSound();
  },
});

// Wire skills updates from panels to command palette & autocomplete
panels.onSkillsUpdate = (skills) => {
  commandPalette.updateSkills(skills);
};

const commandPalette = new CommandPalette({
  chatInput,
  onCompact: () => VscodeIPC.send({ type: 'compact' }),
  onSessionStats: () => VscodeIPC.send({ type: 'get_session_stats' }),
  onOpenTree: () => treePanel.open(),
  onExpandAllTools: () => toolCardRenderer.expandAll(),
  onCollapseAllTools: () => toolCardRenderer.collapseAll(),
});

const autocomplete = new PromptAutocomplete(chatInput, { palette: commandPalette });

// Wire model picker context window changes to cost monitor
modelPicker.onContextWindowChange = (size) => costMonitor.setContextWindowSize(size);
modelPicker.onRequestLogin = () => panels.openAccounts();

// Set version info. Release builds show the marketplace version only; Extension Development Host shows build metadata.
const isDevelopmentMode = document.body.dataset.extensionMode === 'development';
const displayVersion = isDevelopmentMode ? EXTENSION_VERSION_WITH_BUILD : EXTENSION_VERSION;
document.getElementById('about-version').textContent = `v${displayVersion}`;
document.getElementById('about-pi-version').textContent = `v${PI_SDK_VERSION}`;

// ─── DOM refs ─────────────────────────────────────────────────────────────────

const sendBtn = document.getElementById('send-btn');
const abortBtn = document.getElementById('abort-btn');
const typingIndicator = document.getElementById('typing-indicator');
const typingTextEl = document.getElementById('typing-text');
const queuedMessagesEl = document.getElementById('queued-messages');

// Scroll button
const scrollBottomBtn = document.getElementById('scroll-bottom-btn');
const scrollBottomBadge = document.getElementById('scroll-bottom-badge');

// ─── App state ────────────────────────────────────────────────────────────────

let currentStreamingEl = null;
let currentThinking = '';
let currentText = '';
let lastSentMessage = '';
let messageQueue = [];
let isScrolledUp = false;
let hasNewWhileScrolled = false;

function getCompletionSoundContext() {
  if (!completionSoundAudioContext) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    completionSoundAudioContext = new AudioContextClass();
  }
  return completionSoundAudioContext;
}

async function unlockCompletionSound() {
  if (!completionSoundEnabled) return;
  const ctx = getCompletionSoundContext();
  if (!ctx || ctx.state !== 'suspended') return;
  try {
    await ctx.resume();
  } catch {
    // Ignore — some environments require another explicit user gesture.
  }
}

function scheduleCompletionTone(ctx, startTime, frequency, duration, gainValue) {
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();

  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(frequency, startTime);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(gainValue, startTime + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  oscillator.connect(gain);
  gain.connect(ctx.destination);

  oscillator.start(startTime);
  oscillator.stop(startTime + duration + 0.02);
}

async function playTaskAlertSound(outcome) {
  if (!completionSoundEnabled) return;

  const ctx = getCompletionSoundContext();
  if (!ctx) return;

  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return;
    }
  }

  if (ctx.state !== 'running') return;

  const startTime = ctx.currentTime + 0.02;

  if (outcome === 'failure') {
    scheduleCompletionTone(ctx, startTime, 440, 0.12, 0.028);
    scheduleCompletionTone(ctx, startTime + 0.14, 349.23, 0.18, 0.022);
    return;
  }

  scheduleCompletionTone(ctx, startTime, 880, 0.09, 0.025);
  scheduleCompletionTone(ctx, startTime + 0.12, 1174.66, 0.12, 0.02);
}

// ═══════════════════════════════════════
// Send message
// ═══════════════════════════════════════

function sendMessage(text) {
  unlockCompletionSound();

  let message = typeof text === 'string' ? text : chatInput.getText();
  if (!message && !attachmentManager.hasPending()) return;
  chatInput.clear();
  fileMention.close();

  const cmd = { type: 'prompt', message };
  if (attachmentManager.hasPending()) {
    cmd.images = attachmentManager.getImages();
    attachmentManager.clearImages();
  }

  if (state.isStreaming) {
    messageQueue.push(cmd);
    lastSentMessage = message;
    renderQueuedMessages();
    return;
  }

  lastSentMessage = message;
  messageRenderer.renderUserMessage({ content: message, images: cmd.images });
  VscodeIPC.send(cmd);
}

function renderQueuedMessages() {
  queuedMessagesEl.innerHTML = '';
  if (messageQueue.length === 0) { queuedMessagesEl.classList.add('hidden'); return; }
  queuedMessagesEl.classList.remove('hidden');
  messageQueue.forEach((cmd, i) => {
    const el = document.createElement('div');
    el.className = 'queued-msg';
    el.innerHTML = `
      <span class="queued-msg-label">Queued</span>
      <span class="queued-msg-text">${escapeHtml(cmd.message)}${cmd.images?.length ? ' <span style="opacity:0.6;font-size:10px">📎 image</span>' : ''}</span>
      <button class="queued-msg-cancel" title="Cancel">×</button>
    `;
    el.querySelector('.queued-msg-cancel').addEventListener('click', () => {
      messageQueue.splice(i, 1);
      renderQueuedMessages();
    });
    queuedMessagesEl.appendChild(el);
  });
}

function flushQueue() {
  if (messageQueue.length === 0 || state.isStreaming) return;
  const next = messageQueue.shift();
  renderQueuedMessages();
  messageRenderer.renderUserMessage({ content: next.message, images: next.images });
  VscodeIPC.send(next);
}

abortBtn?.addEventListener('click', () => {
  currentAgentOutcome = 'aborted';
  VscodeIPC.send({ type: 'abort' });
  messageRenderer.renderError('Aborted by user');
  showTypingIndicator(false);
});

// ═══════════════════════════════════════
// Pi event handler
// ═══════════════════════════════════════

function handlePiEvent(event) {
  switch (event.type) {
    case 'agent_start':
      shouldNotifyOnAgentEnd = true;
      currentAgentOutcome = 'success';
      state.setStreaming(true);
      showTypingIndicator(true, 'Thinking');
      updateUI();
      break;

    case 'agent_end': {
      const alertOutcome = (
        shouldNotifyOnAgentEnd && messageQueue.length === 0
      ) ? currentAgentOutcome : null;

      shouldNotifyOnAgentEnd = false;
      currentAgentOutcome = 'success';
      state.setStreaming(false);
      showTypingIndicator(false);
      currentStreamingEl = null;
      currentText = '';
      currentThinking = '';
      updateUI();
      flushQueue();
      if (alertOutcome === 'success' || alertOutcome === 'failure') {
        playTaskAlertSound(alertOutcome);
      }
      break;
    }

    case 'message_start': {
      const msg = event.message;
      if (msg?.role === 'user') {
        const content = getMessageText(msg);
        if (content === lastSentMessage) { lastSentMessage = ''; break; }
        messageRenderer.renderUserMessage({ content }, true);
      } else if (msg?.role === 'assistant') {
        currentStreamingEl = messageRenderer.renderAssistantMessage(msg, true);
        currentThinking = '';
        currentText = '';
        showTypingIndicator(true, 'Typing');
      }
      break;
    }

    case 'message_update': {
      const ev = event.assistantMessageEvent;
      if (!ev) break;
      if (ev.type === 'text_delta') {
        currentText += ev.delta;
        if (currentStreamingEl) messageRenderer.updateStreamingMessage(currentStreamingEl, currentText);
        showTypingIndicator(true, 'Typing');
      } else if (ev.type === 'thinking_delta') {
        currentThinking += ev.delta;
        if (currentStreamingEl) messageRenderer.updateStreamingThinking(currentStreamingEl, currentThinking);
        showTypingIndicator(true, 'Thinking');
      }
      break;
    }

    case 'message_end': {
      const msg = event.message;
      if (currentStreamingEl) {
        const usage = msg?.usage || null;
        const errorMsg = (msg?.stopReason === 'error' || msg?.stopReason === 'aborted')
          ? msg?.errorMessage
          : null;

        if (msg?.stopReason === 'error') {
          currentAgentOutcome = 'failure';
        } else if (msg?.stopReason === 'aborted') {
          currentAgentOutcome = 'aborted';
        }

        messageRenderer.finalizeStreamingMessage(currentStreamingEl, usage, currentThinking, errorMsg);
        currentStreamingEl = null;
        currentThinking = '';
        currentText = '';

        if (usage?.cost?.total) costMonitor.addCost(usage.cost.total);
        if (usage?.input) costMonitor.setUsage(usage);
        costMonitor.updateDisplay();
        showNewMessageBadge();
        showTypingIndicator(true, 'Thinking');
      }
      break;
    }

    case 'tool_execution_start': {
      const { toolCallId, toolName, args } = event;
      state.addToolExecution(toolCallId, { toolName, args, status: 'pending' });
      toolCardRenderer.createToolCard(state.getToolExecution(toolCallId));
      showTypingIndicator(true, `Working (${toolName})`);
      break;
    }

    case 'tool_execution_update': {
      const { toolCallId, partialResult } = event;
      const output = formatToolOutput(partialResult);
      state.updateToolExecution(toolCallId, { status: 'streaming', output });
      toolCardRenderer.updateToolCard(state.getToolExecution(toolCallId));
      break;
    }

    case 'tool_execution_end': {
      const { toolCallId, result, isError, durationMs } = event;
      const output = formatToolOutput(result);
      state.updateToolExecution(toolCallId, { status: isError ? 'error' : 'complete', output, isError, durationMs });
      toolCardRenderer.finalizeToolCard(toolCallId, result, isError, durationMs);
      showTypingIndicator(true, 'Thinking');
      break;
    }

    case 'auto_compaction_start': {
      const el = document.createElement('div');
      el.className = 'system-message compaction-message';
      el.id = 'compaction-indicator';
      el.innerHTML = '<span class="compaction-spinner">⟳</span> Compacting context…';
      messagesEl.appendChild(el);
      messageRenderer.scrollToBottom();
      break;
    }

    case 'auto_compaction_end': {
      const indicator = document.getElementById('compaction-indicator');
      if (indicator) {
        indicator.innerHTML = '✓ Context compacted';
        indicator.classList.add('compaction-done');
      }
      VscodeIPC.send({ type: 'get_state' });
      costMonitor.setUsage({ input: 0 });
      costMonitor.updateDisplay();
      break;
    }

    case 'session_name':
      if (event.name) {
        const activeItem = document.querySelector('.session-item.active .session-title');
        if (activeItem) activeItem.textContent = event.name;
      }
      break;

    case 'thinking_level_changed':
      applyThinkingState(undefined, event.level);
      break;

    default:
      break;
  }
}

function getMessageText(message) {
  if (typeof message.content === 'string') return message.content;
  if (Array.isArray(message.content)) {
    return message.content.filter(b => b.type === 'text').map(b => b.text).join('\n');
  }
  return '';
}

function formatToolOutput(result) {
  if (!result) return '';
  if (result.content && Array.isArray(result.content)) {
    return result.content.map(block => block.type === 'text' ? block.text : JSON.stringify(block)).join('\n');
  }
  return JSON.stringify(result, null, 2);
}

// ═══════════════════════════════════════
// Sync handler
// ═══════════════════════════════════════

/**
 * Apply thinking-level state to both pickers (composer footer + Settings).
 * Either argument may be missing: the pickers ignore unknown values.
 */
function applyThinkingState(availableLevels, level) {
  thinkingLevelPicker.setAvailableLevels(availableLevels);
  thinkingLevelPicker.setLevel(level);
  panels.setThinkingState(availableLevels, level);
}

function handleSync(syncState) {
  clearSessionLoading();
  state.reset();
  messageRenderer.clear();
  toolCardRenderer.clear();
  if (!syncState.preserveDraft) {
    chatInput.clear();
    attachmentManager.clearImages();
  }
  fileMention.close();

  costMonitor.reset();
  costMonitor.setCost(syncState.sessionStats?.cost ?? 0);

  // Restore token usage from session stats if available
  if (syncState.sessionStats?.tokens) {
    const t = syncState.sessionStats.tokens;
    const inputTotal = (t.input || 0) + (t.cacheRead || 0);
    if (inputTotal > 0) {
      costMonitor.setUsage({ input: t.input || 0, cacheRead: t.cacheRead || 0 });
    }
  }

  modelPicker.setModel(syncState.model ?? null);
  costMonitor.setContextWindowSize(syncState.model?.contextWindow ?? 0);
  applyThinkingState(syncState.availableThinkingLevels, syncState.thinkingLevel);

  if (syncState.skills) {
    commandPalette.updateSkills(syncState.skills);
  }

  sidebar.setCwd(syncState.cwd);

  // The runtime auto-resumes the most recent session on project open
  // (SessionManager.continueRecent), and `sync` is the canonical source of
  // truth for that file path. Set before the empty-state render so the active
  // session is excluded from "Recent sessions".
  sidebar.setActive(syncState.sessionFile || '');

  if (hasConversation(syncState.entries)) {
    renderHistory(syncState.entries);
  } else {
    // Empty session: welcome screen + recent sessions (like VS Code's native
    // chat agent). The list is a disk scan on the host, so it is only re-read
    // when the cached one is stale.
    messageRenderer.renderWelcome();
    renderWelcomeRecent();
    if (sidebar.needsSessionsRefresh()) {
      VscodeIPC.send({ type: 'get_sessions' });
    }
  }

  state.setStreaming(syncState.isStreaming);
  showTypingIndicator(syncState.isStreaming, 'Thinking');
  updateUI();
  updateSendButtonState();
  costMonitor.updateDisplay();
}

function renderHistory(entries) {
  for (const entry of entries) {
    if (entry.type === 'compaction') {
      renderCompactionMarker(entry);
      continue;
    }

    if (entry.type === 'branch_summary') {
      renderBranchSummaryMarker(entry);
      continue;
    }

    if (entry.type !== 'message') continue;
    const msg = entry.message;
    if (!msg) continue;

    if (msg.role === 'user') {
      const content = typeof msg.content === 'string'
        ? msg.content
        : (msg.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
      const images = Array.isArray(msg.content)
        ? msg.content.filter(b => b.type === 'image').map(b => ({ data: b.data || '', mimeType: b.mimeType || 'image/png' }))
        : [];
      if (content || images.length > 0) {
        messageRenderer.renderUserMessage({ content: content || '', images: images.length > 0 ? images : undefined }, true);
      }
    } else if (msg.role === 'assistant') {
      const textBlocks = (msg.content || []).filter(b => b.type === 'text');
      const thinkingBlocks = (msg.content || []).filter(b => b.type === 'thinking');
      const toolCalls = (msg.content || []).filter(b => b.type === 'toolCall');

      const contentBlocks = [];
      for (const block of msg.content || []) {
        if (block.type === 'text' || block.type === 'thinking') contentBlocks.push(block);
      }

      const text = textBlocks.map(b => b.text).join('\n');
      const hasError = msg.stopReason === 'error' && msg.errorMessage;

      if (text || thinkingBlocks.length > 0 || hasError) {
        messageRenderer.renderAssistantMessage(
          {
            content: contentBlocks.length > 0 ? contentBlocks : text,
            usage: msg.usage,
            stopReason: msg.stopReason,
            errorMessage: msg.errorMessage,
          },
          false, true
        );
        if (msg.usage?.input) costMonitor.setUsage(msg.usage);
      }

      for (const tc of toolCalls) {
        toolCardRenderer.createHistoryCard({ toolCallId: tc.id, toolName: tc.name, args: tc.arguments || {} });
      }
    } else if (msg.role === 'toolResult') {
      toolCardRenderer.addHistoryResult(msg.toolCallId, { content: msg.content || [] }, msg.isError, msg.durationMs);
    }
  }

  costMonitor.updateDisplay();

  // Jump to bottom instantly
  messagesEl.style.scrollBehavior = 'auto';
  requestAnimationFrame(() => {
    messagesEl.scrollTop = messagesEl.scrollHeight;
    requestAnimationFrame(() => { messagesEl.style.scrollBehavior = ''; });
  });
}

function formatHistoryTimestamp(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString();
}

function formatHistoryTokens(tokens) {
  if (typeof tokens !== 'number' || tokens <= 0) return '';
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M tokens`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1000)}k tokens`;
  return `${tokens} tokens`;
}

function renderHistoryMarker({ className, title, meta, summary, emptySummary }) {
  const el = document.createElement('div');
  el.className = `history-marker ${className || ''}`.trim();

  const header = document.createElement('button');
  header.type = 'button';
  header.className = 'history-marker-header';

  const left = document.createElement('div');
  left.className = 'history-marker-text';

  const titleEl = document.createElement('div');
  titleEl.className = 'history-marker-title';
  titleEl.textContent = title;
  left.appendChild(titleEl);

  if (meta) {
    const metaEl = document.createElement('div');
    metaEl.className = 'history-marker-meta';
    metaEl.textContent = meta;
    left.appendChild(metaEl);
  }

  const chevron = document.createElement('span');
  chevron.className = 'history-marker-chevron';
  chevron.textContent = '›';

  header.appendChild(left);
  header.appendChild(chevron);

  const content = document.createElement('pre');
  content.className = 'history-marker-summary hidden';
  content.textContent = summary || emptySummary || 'No summary available.';

  header.addEventListener('click', () => {
    el.classList.toggle('expanded');
    content.classList.toggle('hidden');
  });

  el.appendChild(header);
  el.appendChild(content);
  messagesEl.appendChild(el);
}

function renderCompactionMarker(entry) {
  const tokens = formatHistoryTokens(entry.tokensBefore);
  const timestamp = formatHistoryTimestamp(entry.timestamp);
  renderHistoryMarker({
    className: 'compaction-history-marker',
    title: 'Context compacted here',
    meta: [tokens ? `Compacted from ${tokens}` : '', timestamp].filter(Boolean).join(' • '),
    summary: entry.summary || '',
    emptySummary: 'This session was compacted, but no summary was saved.',
  });
}

function renderBranchSummaryMarker(entry) {
  const timestamp = formatHistoryTimestamp(entry.timestamp);
  renderHistoryMarker({
    className: 'branch-summary-history-marker',
    title: 'Branch summary inserted here',
    meta: timestamp,
    summary: entry.summary || '',
    emptySummary: 'No branch summary text was saved.',
  });
}

// ═══════════════════════════════════════
// Scroll-to-bottom
// ═══════════════════════════════════════

messagesEl.addEventListener('scroll', () => {
  const threshold = 150;
  const atBottom = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < threshold;
  isScrolledUp = !atBottom;
  if (atBottom) {
    scrollBottomBtn.classList.add('hidden');
    scrollBottomBadge.classList.add('hidden');
    hasNewWhileScrolled = false;
  } else {
    scrollBottomBtn.classList.remove('hidden');
  }
});

scrollBottomBtn.addEventListener('click', () => {
  messagesEl.scrollTo({ top: messagesEl.scrollHeight, behavior: 'smooth' });
  scrollBottomBtn.classList.add('hidden');
  scrollBottomBadge.classList.add('hidden');
  hasNewWhileScrolled = false;
});

function showNewMessageBadge() {
  if (isScrolledUp) {
    hasNewWhileScrolled = true;
    scrollBottomBadge.classList.remove('hidden');
  }
}

// ═══════════════════════════════════════
// Focus handling
// ═══════════════════════════════════════

/** Overlays/panels that must keep the focus when they are open. */
const FOCUS_BLOCKERS = [
  '.settings-panel:not(.hidden)',
  '.about-modal:not(.hidden)',
  '.settings-overlay:not(.hidden)',
  '.model-dropdown.open',
].join(', ');

/**
 * Focus the message input. Called when the Phi view becomes visible.
 * Skips when a panel/overlay is open, text is selected, or the input already has focus.
 */
function focusChatInput() {
  if (document.activeElement === chatInput.element) return;
  if (document.querySelector(FOCUS_BLOCKERS)) return;
  if (window.getSelection()?.toString()) return;
  chatInput.focus();
}

// ── Focus reporting ──────────────────────────────────────────────────────────
// The host mirrors this into the `phi.chatFocused` context key that scopes
// Phi's keybindings (VS Code's `focusedView` never becomes `phi.chatView` while
// this iframe has focus — the webview is an overlay, not a child of the view).
// Messages are deduped: the host clears the key when the view is hidden and
// tells us through `focus_input` (below), which is when the cache is dropped.
let reportedFocus = false;

function reportFocus(focused) {
  if (reportedFocus === focused) return;
  reportedFocus = focused;
  VscodeIPC.send({ type: 'ui_focus', focused });
}

document.addEventListener('pointerdown', () => reportFocus(true));

// Host → webview when the view becomes visible (tab switch, phi.openChat).
// The host drops `phi.chatFocused` at that moment, so the dedupe cache is reset
// and the real focus state reported before the caret moves into the input.
VscodeIPC.on('focus_input', () => {
  reportedFocus = false;
  reportFocus(document.hasFocus());
  focusChatInput();
});

window.addEventListener('focus', () => {
  reportFocus(true);
  // Fallbacks for browser focus (the webview runs in an iframe). Defer one tick
  // so a pointer click inside the messages area or a button can claim
  // focus/selection first.
  requestAnimationFrame(() => {
    const active = document.activeElement;
    if (active && active !== document.body && active !== document.documentElement) return;
    focusChatInput();
  });
});
window.addEventListener('blur', () => reportFocus(false));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  reportFocus(document.hasFocus());
  focusChatInput();
});

// ═══════════════════════════════════════
// Keyboard shortcuts
// ═══════════════════════════════════════

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (panels.tryCloseTopmost()) return;
    if (treePanel.isOpen()) { treePanel.close(); return; }
    if (commandPalette.isOpen()) { commandPalette.close(); return; }
    if (fileMention.isOpen()) { fileMention.close(); return; }
    if (modelPicker.isOpen()) { modelPicker.close(); return; }
    if (thinkingLevelPicker.isOpen()) { thinkingLevelPicker.close(); return; }
    if (state.isStreaming) {
      currentAgentOutcome = 'aborted';
      VscodeIPC.send({ type: 'abort' });
      messageRenderer.renderError('Aborted by user');
      showTypingIndicator(false);
    }
  }
  if (e.key === '/' && !isInInput()) {
    e.preventDefault();
    chatInput.element.focus();
  }
});

function isInInput() {
  const tag = document.activeElement?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable;
}

// ═══════════════════════════════════════
// UI helpers
// ═══════════════════════════════════════

function showTypingIndicator(show, text = 'Thinking') {
  if (typingTextEl) typingTextEl.textContent = text;
  if (show && typingIndicator) messagesEl.appendChild(typingIndicator);
  if (typingIndicator) typingIndicator.classList.toggle('hidden', !show);
  if (show) messageRenderer.scrollToBottom();
}

function updateUI() {
  const streaming = state.isStreaming;
  sendBtn.classList.toggle('hidden', streaming);
  abortBtn.classList.toggle('hidden', !streaming);
}

function hasUnsentDraft() {
  return chatInput.hasContent() || attachmentManager.hasPending();
}

let reportedDraft = false;
function reportDraft(hasDraft) {
  if (reportedDraft === hasDraft) return;
  reportedDraft = hasDraft;
  VscodeIPC.send({ type: 'ui_draft', hasDraft });
}

/**
 * Send button is disabled until there is something to send
 * (typed text, context chips or pending images).
 */
function updateSendButtonState() {
  const hasDraft = hasUnsentDraft();
  sendBtn.disabled = !hasDraft;
  reportDraft(hasDraft);
}

chatInput.onChange = updateSendButtonState;
attachmentManager.onChange = updateSendButtonState;

// ═══════════════════════════════════════
// IPC routing
// ═══════════════════════════════════════

VscodeIPC.on('pi_event', (msg) => handlePiEvent(msg.event));
VscodeIPC.on('sync', (msg) => handleSync(msg.state));
VscodeIPC.on('session_loading', (msg) => {
  // Sent by the host for new-chat and confirmed draft-bearing switches.
  panels.closeHistory();
  costMonitor.reset();
  showSessionLoading(msg.label || 'Loading…', 0);
});
VscodeIPC.on('sessions_list', (msg) => {
  sidebar.setSessions(msg.sessions || []);
  renderWelcomeRecent();
});
VscodeIPC.on('project_files', (msg) => fileMention.handleFilesResponse(msg.files));
VscodeIPC.on('add_context', (msg) => {
  if (msg.context) chatInput.insertContextRef(msg.context);
});
VscodeIPC.on('editor_context', () => { /* future: editor context badge */ });
VscodeIPC.on('set_theme', () => { /* no-op: VS Code handles theming */ });
VscodeIPC.on('prefill_input', (msg) => {
  if (msg.text) chatInput.setText(msg.text);
});

VscodeIPC.on('rpc_response', (msg) => {
  const { command, success, data, error } = msg;
  if (!success && error) {
    console.error(`[Phi] RPC error (${command}):`, error);
    return;
  }

  switch (command) {
    case 'get_state':
      if (data) {
        modelPicker.setModel(data.model ?? null);
        applyThinkingState(data.availableThinkingLevels, data.thinkingLevel);
        panels.handleStateResponse(data);
        costMonitor.setContextWindowSize(data.model?.contextWindow ?? 0);
      }
      break;

    case 'get_available_models':
      modelPicker.handleModelsResponse(data);
      break;

    case 'set_model':
      if (data) {
        modelPicker.setModel(data.model ?? null);
        applyThinkingState(data.availableThinkingLevels, data.thinkingLevel);
        panels.handleStateResponse(data);
        costMonitor.setContextWindowSize(data.model?.contextWindow ?? 0);
      }
      break;

    case 'set_thinking_level':
      applyThinkingState(undefined, data?.level);
      break;

    case 'get_session_stats':
      if (data) {
        const lines = [
          `📊 Session Stats`,
          `Messages: ${data.totalMessages} (${data.userMessages} user, ${data.assistantMessages} assistant)`,
          `Tool calls: ${data.toolCalls}`,
        ];
        if (data.tokens) lines.push(`Context: ~${(data.tokens.input / 1000).toFixed(1)}k tokens`);
        if (data.cost) lines.push(`Cost: $${data.cost.toFixed(4)}`);
        messageRenderer.renderSystemMessage(lines.join('\n'));
      }
      break;
  }
});

// ═══════════════════════════════════════
// Initialize
// ═══════════════════════════════════════

updateSendButtonState();
VscodeIPC.send({ type: 'request_sync' });
VscodeIPC.send({ type: 'get_state' });
messageRenderer.renderWelcome();

// Report the focus state we boot with: when the panel is already focused
// (window reload, restored context) no `focus` event ever fires, which would
// leave `phi.chatFocused` unset and Cmd/Ctrl+N dead until the user clicks away
// and back in.
reportFocus(document.hasFocus());
VscodeIPC.send({ type: 'ui_draft', hasDraft: hasUnsentDraft() });

// If the view is already focused when we boot, put the caret in the input
if (document.hasFocus()) focusChatInput();

console.log('🚀 Phi initialized');
