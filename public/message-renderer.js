/**
 * Message Renderer - Renders chat messages with markdown support
 */

import { highlightRenderedCodeBlocks, renderMarkdown, renderUserMarkdown } from './markdown.js';
import { icons } from './icons.js';
import { formatRelativeTime, sessionDisplayTitle, sessionModifiedAt } from './session-utils.js';

export class MessageRenderer {
  constructor(container) {
    this.container = container;
    this.isNearBottom = true;

    // Track scroll position for smart auto-scroll
    this.container.addEventListener('scroll', () => {
      const threshold = 100;
      this.isNearBottom =
        this.container.scrollHeight - this.container.scrollTop - this.container.clientHeight < threshold;
    });
  }

  clear() {
    const typingIndicator = document.getElementById('typing-indicator');
    this.container.innerHTML = '';
    if (typingIndicator) {
      this.container.appendChild(typingIndicator);
    }
  }

  renderWelcome() {
    const typingIndicator = document.getElementById('typing-indicator');
    this.container.innerHTML = `
      <div class="welcome">
        <div class="welcome-icon">φ</div>
        <p>Welcome to Phi</p>
        <p class="hint">Type a message below to start chatting with Pi, or use <kbd>Cmd+Shift+L</kbd> to open this panel anytime.</p>
        <div class="welcome-recent hidden" id="welcome-recent">
          <div class="welcome-recent-heading">Recent sessions</div>
          <div class="welcome-recent-list" id="welcome-recent-list"></div>
        </div>
        <div class="shortcuts-hint">
          <span>Enter — Send</span>
          <span>Shift+Enter — Newline</span>
          <span>Esc — Abort</span>
        </div>
      </div>
    `;
    if (typingIndicator) {
      this.container.appendChild(typingIndicator);
    }
  }

  /**
   * Fill the "Recent sessions" block of the empty-state welcome screen.
   * Mirrors VS Code's native chat agent: an empty new session shows previous
   * conversations instead of a blank pane. Hidden when there is nothing to
   * show (e.g. the very first session in a project).
   *
   * @param {Array} sessions - already selected by `recentSessions()`
   * @param {(session: any) => void} onSelect - called when a row is clicked
   */
  renderRecentSessions(sessions, onSelect) {
    const block = this.container.querySelector('#welcome-recent');
    const list = this.container.querySelector('#welcome-recent-list');
    if (!block || !list) return;

    const recent = sessions || [];

    list.innerHTML = '';
    if (recent.length === 0) {
      block.classList.add('hidden');
      return;
    }

    for (const session of recent) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'welcome-recent-item';

      const title = document.createElement('span');
      title.className = 'welcome-recent-title';
      title.textContent = sessionDisplayTitle(session);

      const meta = document.createElement('span');
      meta.className = 'welcome-recent-meta';
      meta.textContent = formatRelativeTime(sessionModifiedAt(session));

      row.append(title, meta);
      row.addEventListener('click', () => onSelect(session));
      list.appendChild(row);
    }

    block.classList.remove('hidden');
  }

  /**
   * Full-pane loading state.
   *
   * Opening a conversation (a new chat or a switch to another session) re-reads
   * the session file and rebuilds the agent services, which takes long enough
   * that the previous conversation must not just sit there frozen.
   */
  renderLoading(label) {
    const typingIndicator = document.getElementById('typing-indicator');
    this.container.innerHTML = `
      <div class="loading-state">
        ${icons.spinner({ size: 22, className: 'loading-spinner' })}
        <span class="loading-label"></span>
      </div>
    `;
    this.container.querySelector('.loading-label').textContent = label;
    if (typingIndicator) {
      this.container.appendChild(typingIndicator);
    }
  }

  renderUserMessage(message, isHistory = false) {
    // Remove welcome message if present
    const welcome = this.container.querySelector('.welcome');
    if (welcome) welcome.remove();

    const div = document.createElement('div');
    div.className = `message user${isHistory ? ' history' : ''}`;

    let imagesHtml = '';
    if (message.images && message.images.length > 0) {
      imagesHtml = '<div class="message-images">' +
        message.images.map(img => {
          const src = img.data.startsWith('data:') ? img.data : `data:${img.mimeType || 'image/png'};base64,${img.data}`;
          return `<img class="message-image" src="${src}" alt="Attached image" />`;
        }).join('') +
        '</div>';
    }

    div.innerHTML = `
      <button class="message-copy-btn" aria-label="Copy message">${icons.copyMessage()}</button>
      <div class="message-content">${imagesHtml}${renderUserMarkdown(message.content)}</div>
    `;
    // Preserve the raw markdown so copy never falls back to rendered textContent
    div._rawMarkdown = typeof message.content === 'string' ? message.content : '';
    this._setupCopyBtn(div);
    this.container.appendChild(div);
    if (!isHistory) this.scrollToBottom();
  }

  renderAssistantMessage(message, isStreaming = false, isHistory = false) {
    // Remove welcome message if present
    const welcome = this.container.querySelector('.welcome');
    if (welcome) welcome.remove();

    const div = document.createElement('div');
    div.className = `message assistant${isHistory ? ' history' : ''}`;
    div.dataset.messageId = message.id || 'streaming';

    let contentHtml = '';
    let usageHtml = '';
    const thinkingBlocks = []; // DOM elements from renderThinkingBlock

    if (typeof message.content === 'string') {
      div._rawMarkdown = message.content;
      contentHtml = isStreaming ? this.escapeHtml(message.content) : renderMarkdown(message.content);
    } else if (Array.isArray(message.content)) {
      // Raw text only — thinking blocks are deliberately excluded from copy
      div._rawMarkdown = message.content
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('\n\n');
      for (const block of message.content) {
        if (block.type === 'text') {
          contentHtml += isStreaming ? this.escapeHtml(block.text) : renderMarkdown(block.text);
        } else if (block.type === 'thinking') {
          thinkingBlocks.push(this.renderThinkingBlock(block.thinking));
        }
      }
    }

    // Show error message if present
    const hasError = message.stopReason === 'error' && message.errorMessage;
    const isErrorOnly = hasError && !contentHtml && thinkingBlocks.length === 0;

    if (hasError) {
      const escaped = this.escapeHtml(message.errorMessage);
      contentHtml += `<div class="assistant-error" data-error="${escaped}">Error: ${escaped}</div>`;
    }

    // Usage/cost info
    if (message.usage && message.usage.cost) {
      const cost = message.usage.cost.total;
      if (cost > 0) {
        usageHtml = `<span class="message-usage">$${cost.toFixed(4)}</span>`;
      }
    }

    const streamingClass = isStreaming ? ' streaming' : '';
    const copyBtnSvg = icons.copyMessage();

    if (isErrorOnly && !isStreaming) {
      // Error-only: single row with error text + copy button at right
      div.innerHTML = `
        <div class="assistant-error-row">
          <div class="assistant-error" data-error="${this.escapeHtml(message.errorMessage)}">Error: ${this.escapeHtml(message.errorMessage)}</div>
          <button class="message-copy-btn" aria-label="Copy message">${copyBtnSvg}</button>
        </div>
      `;
    } else {
      const copyBtnHtml = !isStreaming ? `<button class="message-copy-btn" aria-label="Copy message">${copyBtnSvg}</button>` : '';

      div.innerHTML = `
        <div class="message-actions-row">
          ${usageHtml}
          ${copyBtnHtml}
        </div>
        <div class="message-content${streamingClass}"></div>
      `;

      // Append thinking blocks (DOM elements) then HTML content
      const contentDiv = div.querySelector('.message-content');
      for (const tb of thinkingBlocks) {
        contentDiv.appendChild(tb);
      }
      if (contentHtml) {
        const textContainer = document.createElement('div');
        textContainer.innerHTML = contentHtml;
        contentDiv.appendChild(textContainer);
      }
    }

    if (!isStreaming) this._setupCopyBtn(div);
    this.container.appendChild(div);
    if (!isStreaming) highlightRenderedCodeBlocks(div);
    if (!isHistory) this.scrollToBottom();

    return div;
  }

  renderThinkingBlock(thinking) {
    const block = document.createElement('div');
    block.className = 'thinking-block';

    const toggle = document.createElement('div');
    toggle.className = 'thinking-toggle';

    const chevron = document.createElement('span');
    chevron.className = 'chevron';
    chevron.innerHTML = icons.caretRight();
    toggle.appendChild(chevron);

    const label = document.createElement('span');
    label.className = 'thinking-label';
    label.innerHTML = `${icons.brain()} Thinking`;
    toggle.appendChild(label);

    const content = document.createElement('div');
    content.className = 'thinking-content';
    content.textContent = thinking;

    toggle.addEventListener('click', () => {
      content.classList.toggle('expanded');
      toggle.classList.toggle('expanded');
    });

    block.appendChild(toggle);
    block.appendChild(content);

    return block;
  }

  updateStreamingThinking(messageElement, thinking) {
    let thinkingDiv = messageElement.querySelector('.streaming-thinking');
    if (!thinkingDiv) {
      const contentDiv = messageElement.querySelector('.message-content');
      if (!contentDiv) return;

      thinkingDiv = document.createElement('div');
      thinkingDiv.className = 'thinking-block streaming-thinking';

      const toggle = document.createElement('div');
      toggle.className = 'thinking-toggle expanded';

      const chevron = document.createElement('span');
      chevron.className = 'chevron';
      chevron.innerHTML = icons.caretRight();
      toggle.appendChild(chevron);

      const label = document.createElement('span');
      label.className = 'thinking-label';
      label.innerHTML = `${icons.brain()} Thinking`;
      toggle.appendChild(label);

      const content = document.createElement('div');
      content.className = 'thinking-content expanded';

      toggle.addEventListener('click', () => {
        content.classList.toggle('expanded');
        toggle.classList.toggle('expanded');
      });

      thinkingDiv.appendChild(toggle);
      thinkingDiv.appendChild(content);
      contentDiv.prepend(thinkingDiv);
    }
    const contentEl = thinkingDiv.querySelector('.thinking-content');
    if (contentEl) {
      contentEl.textContent = thinking;
      this.scrollToBottom();
    }
  }

  updateStreamingMessage(messageElement, content) {
    const contentDiv = messageElement.querySelector('.message-content');
    if (contentDiv) {
      // Store raw text for finalization
      messageElement.dataset.rawText = content;

      const rendered = renderMarkdown(content, { highlightCodeBlocks: false });
      // Keep any thinking block, update only the text part
      const thinkingBlock = contentDiv.querySelector('.streaming-thinking');
      if (thinkingBlock) {
        let textNode = contentDiv.querySelector('.streaming-text');
        if (!textNode) {
          textNode = document.createElement('div');
          textNode.className = 'streaming-text';
          contentDiv.appendChild(textNode);
        }
        textNode.innerHTML = rendered;
      } else {
        // Preserve any existing streaming-text wrapper or create one
        let textNode = contentDiv.querySelector('.streaming-text');
        if (!textNode) {
          textNode = document.createElement('div');
          textNode.className = 'streaming-text';
          contentDiv.innerHTML = '';
          contentDiv.appendChild(textNode);
        }
        textNode.innerHTML = rendered;
      }
      this.scrollToBottom();
    }
  }

  finalizeStreamingMessage(messageElement, usage = null, thinking = '', errorMessage = null) {
    const contentDiv = messageElement.querySelector('.message-content');
    const rawText = messageElement.dataset.rawText || '';
    messageElement._rawMarkdown = rawText;
    delete messageElement.dataset.rawText;
    const isErrorOnly = errorMessage && !rawText.trim() && !thinking;
    const copyBtnSvg = icons.copyMessage();

    if (isErrorOnly) {
      // Replace entire message content with inline error row
      messageElement.innerHTML = '';
      const row = document.createElement('div');
      row.className = 'assistant-error-row';

      const errorEl = document.createElement('div');
      errorEl.className = 'assistant-error';
      errorEl.textContent = `Error: ${errorMessage}`;
      errorEl.dataset.error = errorMessage;
      row.appendChild(errorEl);

      const btn = document.createElement('button');
      btn.className = 'message-copy-btn';
      btn.setAttribute('aria-label', 'Copy message');
      btn.innerHTML = copyBtnSvg;
      row.appendChild(btn);

      messageElement.appendChild(row);
      this._setupCopyBtn(messageElement);
      return;
    }

    if (contentDiv) {
      contentDiv.classList.remove('streaming');
      
      // Clear and rebuild with thinking block (DOM) + markdown text (HTML)
      contentDiv.innerHTML = '';
      if (thinking) {
        contentDiv.appendChild(this.renderThinkingBlock(thinking));
      }
      if (rawText && rawText.trim()) {
        const textDiv = document.createElement('div');
        textDiv.innerHTML = renderMarkdown(rawText);
        contentDiv.appendChild(textDiv);
      }
      // Show error message if present (after text content)
      if (errorMessage) {
        const errorEl = document.createElement('div');
        errorEl.className = 'assistant-error';
        errorEl.textContent = `Error: ${errorMessage}`;
        errorEl.dataset.error = errorMessage;
        contentDiv.appendChild(errorEl);
      }
    }

    // Add copy button after streaming finishes
    let actionsRow = messageElement.querySelector('.message-actions-row');
    if (!actionsRow) {
      actionsRow = document.createElement('div');
      actionsRow.className = 'message-actions-row';
      messageElement.insertBefore(actionsRow, messageElement.firstChild);
    }

    if (!actionsRow.querySelector('.message-copy-btn')) {
      const btn = document.createElement('button');
      btn.className = 'message-copy-btn';
      btn.innerHTML = icons.copyMessage();
      actionsRow.appendChild(btn);
      this._setupCopyBtn(messageElement);
    }

    // Add usage info if available
    if (usage && usage.cost && usage.cost.total > 0) {
      if (!actionsRow.querySelector('.message-usage')) {
        const span = document.createElement('span');
        span.className = 'message-usage';
        span.textContent = `$${usage.cost.total.toFixed(4)}`;
        actionsRow.insertBefore(span, actionsRow.firstChild);
      }
    }

    highlightRenderedCodeBlocks(messageElement);
  }

  renderSystemMessage(text) {
    const div = document.createElement('div');
    div.className = 'system-message';
    div.textContent = text;
    this.container.appendChild(div);
    this.scrollToBottom();
  }

  renderError(errorMessage) {
    const div = document.createElement('div');
    div.className = 'error-message';
    div.textContent = `⚠️ ${errorMessage}`;
    this.container.appendChild(div);
    this.scrollToBottom();
  }

  _setupCopyBtn(messageEl) {
    const btn = messageEl.querySelector('.message-copy-btn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      // Prefer the raw markdown so markdown/KaTeX survive the copy.
      // Trim so whitespace-only content falls through to the fallbacks below.
      let text = (messageEl._rawMarkdown || messageEl.dataset.rawText || '').trim();

      if (!text) {
        // Fallback: rendered textContent, but strip thinking traces first
        const content = messageEl.querySelector('.message-content');
        if (content) {
          const clone = content.cloneNode(true);
          clone.querySelectorAll('.thinking-block, .streaming-thinking').forEach((el) => el.remove());
          text = clone.textContent.trim();
        }
      }

      if (!text) {
        const errorEl = messageEl.querySelector('.assistant-error');
        text = errorEl ? errorEl.dataset.error || errorEl.textContent : '';
      }

      if (!text) return;
      // Fallback for non-HTTPS (LAN access)
      const copyText = (t) => {
        if (navigator.clipboard) return navigator.clipboard.writeText(t);
        const ta = document.createElement('textarea');
        ta.value = t;
        ta.style.cssText = 'position:fixed;left:-9999px';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        return Promise.resolve();
      };
      copyText(text).then(() => {
        btn.classList.add('copied');
        setTimeout(() => {
          btn.classList.remove('copied');
        }, 1500);
      });
    });
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  scrollToBottom() {
    if (this.isNearBottom) {
      requestAnimationFrame(() => {
        this.container.scrollTop = this.container.scrollHeight;
      });
    }
  }
}
