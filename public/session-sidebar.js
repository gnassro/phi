/**
 * Session Sidebar — Lists sessions, handles switching
 * Adapted for VS Code IPC (no HTTP fetch).
 * Sessions are loaded via VscodeIPC messages instead of /api/sessions.
 */

import { VscodeIPC } from './vscode-ipc.js';
import { icons } from './icons.js';
import { formatRelativeTime, recentSessions, sessionDisplayTitle, sessionFilePath, sessionModifiedAt } from './session-utils.js';

/** A list younger than this is good enough; the host re-reads every session file. */
const SESSION_LIST_FRESH_MS = 1000;

export class SessionSidebar {
  constructor(container, onSessionSelect) {
    this.container = container;
    this.onSessionSelect = onSessionSelect;
    this.activeSessionFile = '';
    this.sessions = [];
    this.sessionsCwd = '';
    this.loaded = false;
    this.sessionsFetchedAt = 0;
    this.searchQuery = '';
    this.favourites = JSON.parse(localStorage.getItem('phi-favourites') || '[]');

    this.render();   // shows the loading state until the first list arrives
  }

  /** Sessions to offer on an empty chat (newest first, active one excluded). */
  sessionsForEmptyState(limit = 5) {
    return recentSessions(this.sessions, this.activeSessionFile, limit);
  }

  saveFavourites() {
    localStorage.setItem('phi-favourites', JSON.stringify(this.favourites));
  }

  isFavourite(filePath) {
    return this.favourites.includes(filePath);
  }

  toggleFavourite(filePath) {
    const idx = this.favourites.indexOf(filePath);
    if (idx >= 0) {
      this.favourites.splice(idx, 1);
    } else {
      this.favourites.push(filePath);
    }
    this.saveFavourites();
    this.render();
  }

  /**
   * Update the session list. Called when a `sessions_list` message arrives.
   */
  setSessions(sessions) {
    this.sessions = sessions || [];
    this.loaded = true;
    this.sessionsFetchedAt = Date.now();
    this.render();
  }

  /** True when the cached list is old enough to be worth re-reading from disk. */
  needsSessionsRefresh() {
    return this.sessionsFetchedAt === 0 || Date.now() - this.sessionsFetchedAt >= SESSION_LIST_FRESH_MS;
  }

  /**
   * Tag the project the cached list belongs to. Switching workspace folders
   * drops it: the previous project's conversations must not be painted while
   * the fresh list is on its way.
   */
  setCwd(cwd) {
    if (!cwd || cwd === this.sessionsCwd) return;
    this.sessionsCwd = cwd;
    this.sessions = [];
    this.loaded = false;
    this.sessionsFetchedAt = 0;   // the cached list belongs to another project
    this.render();
  }

  setSearchQuery(query) {
    this.searchQuery = query.toLowerCase().trim();
    this.applySearch();
  }

  applySearch() {
    if (!this.searchQuery) {
      this.container.querySelectorAll('.session-item').forEach(el => el.classList.remove('hidden'));
      return;
    }
    this.container.querySelectorAll('.session-item').forEach(item => {
      const title = (item.querySelector('.session-title')?.textContent || '').toLowerCase();
      item.classList.toggle('hidden', !title.includes(this.searchQuery));
    });
  }

  setActive(filePath) {
    this.activeSessionFile = filePath;
    this.container.querySelectorAll('.session-item').forEach(el => {
      el.classList.toggle('active', el.dataset.filePath === filePath);
    });
  }

  clearActive() {
    this.activeSessionFile = '';
    this.container.querySelectorAll('.session-item').forEach(el => el.classList.remove('active'));
  }

  buildSessionItem(session) {
    const item = document.createElement('div');
    item.className = 'session-item';
    item.dataset.filePath = sessionFilePath(session);

    const isActive = item.dataset.filePath === this.activeSessionFile;
    if (isActive) {
      item.classList.add('active');
    }

    const title = sessionDisplayTitle(session);
    const time = formatRelativeTime(sessionModifiedAt(session));
    const favIcon = this.isFavourite(item.dataset.filePath) ? '<span class="session-fav-icon">★</span>' : '';

    // The currently-active session is bound to the live runtime; deleting it
    // would tear down the user's conversation. Mirrors Pi's CLI: hide the
    // delete affordance on the active row and explain why via tooltip.
    const deleteBtnAttrs = isActive
      ? 'class="session-delete-btn session-delete-btn--disabled" disabled aria-label="Cannot delete active session" data-tooltip="Cannot delete the active session"'
      : 'class="session-delete-btn" aria-label="Delete Session" data-tooltip="Delete Session"';

    item.innerHTML = `
      <div class="session-title-row">
        ${favIcon}
        <div class="session-title" title="${this.escapeHtml(title)}">${this.escapeHtml(title)}</div>
        <button ${deleteBtnAttrs}>🗑️</button>
      </div>
      <div class="session-meta">${time}</div>
    `;

    item.addEventListener('click', () => this.onSessionSelect(session));

    // Long-press / right-click for favourite toggle
    item.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.toggleFavourite(item.dataset.filePath);
    });

    // Delete button
    const deleteBtn = item.querySelector('.session-delete-btn');
    if (deleteBtn && !deleteBtn.disabled) {
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation(); // prevent selecting the session
        VscodeIPC.send({ type: 'delete_session', sessionPath: item.dataset.filePath });
      });
    }

    return item;
  }

  render() {
    if (!this.loaded) {
      this.container.innerHTML = `<div class="session-loading">${icons.spinner({ size: 16, className: 'loading-spinner' })}<span>Loading sessions…</span></div>`;
      return;
    }

    if (this.sessions.length === 0) {
      this.container.innerHTML = '<div class="session-loading">No sessions found</div>';
      return;
    }

    this.container.innerHTML = '';

    // Favourites section
    const favSessions = this.sessions.filter(s => this.isFavourite(sessionFilePath(s)));

    if (favSessions.length > 0) {
      const favGroup = document.createElement('div');
      favGroup.className = 'favourites-group';

      const header = document.createElement('div');
      header.className = 'project-header favourites-header';
      header.innerHTML = `<span class="fav-star">★</span> <span>Favourites</span> <span class="project-count">${favSessions.length}</span>`;
      favGroup.appendChild(header);

      const sessionsDiv = document.createElement('div');
      sessionsDiv.className = 'project-sessions';
      for (const session of favSessions) {
        sessionsDiv.appendChild(this.buildSessionItem(session));
      }
      favGroup.appendChild(sessionsDiv);
      this.container.appendChild(favGroup);
    }

    // All sessions (sorted by most recent)
    const sorted = [...this.sessions].sort((a, b) =>
      new Date(b.mtime || b.modified || 0).getTime() - new Date(a.mtime || a.modified || 0).getTime()
    );

    const allGroup = document.createElement('div');
    allGroup.className = 'project-group';

    const sessionsDiv = document.createElement('div');
    sessionsDiv.className = 'project-sessions';
    for (const session of sorted) {
      sessionsDiv.appendChild(this.buildSessionItem(session));
    }
    allGroup.appendChild(sessionsDiv);
    this.container.appendChild(allGroup);

    if (this.searchQuery) this.applySearch();
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
}
