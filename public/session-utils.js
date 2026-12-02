/**
 * Session helpers shared by the History panel (`session-sidebar.js`), the
 * welcome screen (`message-renderer.js`) and `app.js`.
 *
 * Pure functions only: no DOM, no IPC. That keeps them testable in isolation.
 */

/** Session file path (the Pi SDK uses `path`, Phi's IPC payloads use `filePath`). */
export function sessionFilePath(session) {
  return session?.filePath || session?.path || '';
}

/** Session title shown in the sidebar and on the welcome screen. */
export function sessionDisplayTitle(session) {
  return session?.name || session?.firstMessage || 'Empty session';
}

/** Session modification time (the Pi SDK uses `modified`, older payloads `mtime`). */
export function sessionModifiedAt(session) {
  return session?.modified || session?.mtime || '';
}

/** Relative timestamp label ("2h ago", "Yesterday", …). Empty string when unknown. */
export function formatRelativeTime(timestamp) {
  if (!timestamp) return '';

  try {
    const date = new Date(timestamp);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const days = Math.floor(diffMs / 86400000);

    if (Number.isNaN(diffMins)) return '';
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (days === 1) return 'Yesterday';
    if (days < 7) return date.toLocaleDateString([], { weekday: 'long' });
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

/**
 * Does this session branch contain an actual conversation?
 *
 * Pi records `model_change` and `thinking_level_change` entries when a session
 * is created (so the model/thinking level can be restored on resume), therefore
 * a brand-new session branch is NEVER empty. Testing `entries.length` made the
 * empty state unreachable: `renderHistory()` skipped those metadata entries and
 * left the messages pane blank instead of showing the welcome screen.
 */
const CONVERSATION_ENTRY_TYPES = ['message', 'compaction', 'branch_summary'];

export function hasConversation(entries) {
  return (entries || []).some((entry) => CONVERSATION_ENTRY_TYPES.includes(entry.type));
}

/**
 * Sessions worth offering on the empty chat: newest first, the one the runtime
 * is already on excluded (it is the empty chat itself), and sessions without
 * messages skipped.
 */
export function recentSessions(sessions, activeFile, limit = 5) {
  return (sessions || [])
    .filter((session) => sessionFilePath(session) !== activeFile)
    .filter((session) => (session.messageCount ?? 1) > 0)
    .sort(
      (a, b) => new Date(sessionModifiedAt(b) || 0).getTime() - new Date(sessionModifiedAt(a) || 0).getTime()
    )
    .slice(0, limit);
}
