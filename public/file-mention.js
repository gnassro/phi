/**
 * file-mention.js — "@" file picker in the composer
 *
 * Typing "@" in the message box opens the picker with every file and directory of the
 * project. The word after the first "@" is the filter — there is no separate search field —
 * so the menu closes when that token ends (the "@" deleted, a space or a line break) or when
 * nothing matches, in which case no empty list is shown.
 *
 * Picking a row (click, Enter or Tab) replaces the typed "@query" with the same context chip
 * the "Attach file" button inserts, so the sent prompt carries the path instead of the typed
 * text.
 */
import { VscodeIPC } from './vscode-ipc.js';
import { PickerMenu } from './picker-menu.js';
import { icons } from './icons.js';
import { escapeAttr, escapeHtml } from './html-utils.js';

/**
 * Rows rendered per batch in the scrollable dropdown. The first batch renders immediately
 * on every keystroke so large repos stay instant; scrolling or arrowing near the bottom
 * appends the next batch until all matches are shown.
 */
const PAGE_SIZE = 50;

/**
 * Re-read the file list at most this often. The list is a full copy of the project, so
 * re-sending it on every "@" would make each keystroke wait on IPC; half a minute of
 * staleness only matters for a file created in that window.
 */
const REFRESH_MS = 30000;

/** Keys that only move the caret — the ones whose release re-checks the mention. */
const CARET_KEYS = /^(ArrowLeft|ArrowRight|Home|End|PageUp|PageDown)$/;

/** Pi's ordering (`CombinedAutocompleteProvider`): score, shallower, shorter, alphabetical. */
const compareScores = (a, b) =>
  b.score - a.score ||
  a.depth - b.depth ||
  a.raw.length - b.raw.length ||
  a.raw.localeCompare(b.raw);

export class FileMentionPicker {
  constructor(chatInput, menuId) {
    this.chatInput = chatInput;
    this.menu = new PickerMenu(document.getElementById(menuId), {
      onRequestClose: () => this.close(),
      onLoadMore: () => this._loadMore(),
    });

    /**
     * The project entries, prepared once per reply (see `handleFilesResponse`) so a
     * keystroke only compares precomputed fields.
     */
    this.entries = null;
    this.filesAt = 0;
    /** Sorted matches for the current query, rendered progressively in PAGE_SIZE batches */
    this.allMatches = [];
    this.renderedCount = 0;
    /** Signature of the current rendered list, so an unchanged refresh keeps scroll/highlight */
    this.renderedSignature = null;
    /** Text offsets of the "@query" being typed, or null when there is none */
    this.range = null;
    this.query = '';

    const element = chatInput.element;
    element.addEventListener('input', () => this._sync());
    element.addEventListener('mouseup', () => this._sync());
    // Moving the caret with the keyboard re-checks the mention, like a click does. Only
    // caret keys: re-syncing on Enter/Tab/Escape would reopen the picker the keydown
    // handler just closed.
    element.addEventListener('keyup', (e) => {
      if (CARET_KEYS.test(e.key)) this._sync();
    });
    element.addEventListener('blur', () => this.close());
    element.addEventListener('keydown', (e) => this._handleKeydown(e));

    // Keep the caret (and the token being typed) in the input while the menu is clicked
    this.menu.menu.addEventListener('mousedown', (e) => e.preventDefault());
  }

  isOpen() {
    return this.menu.isOpen();
  }

  close() {
    this.menu.close();
    this.range = null;
    this.query = '';
    this.allMatches = [];
    this.renderedCount = 0;
    this.renderedSignature = null;
    this.chatInput.setSuggestionsActive('file-mention', false);
  }

  /**
   * Host reply with the project entries: workspace-relative paths, directories ending in "/".
   * Everything the filter needs is derived here, once, instead of on every keystroke.
   */
  handleFilesResponse(list) {
    this.entries = (Array.isArray(list) ? list : []).map(raw => {
      const isDir = raw.endsWith('/');
      const path = isDir ? raw.slice(0, -1) : raw;
      const segments = path.split('/');
      const name = segments[segments.length - 1];

      return {
        path,           // what the row shows and the chip carries (no trailing slash)
        raw,            // the sort key, with the trailing slash Pi's own comparator uses
        isDir,
        name,
        lowerName: name.toLowerCase(),
        // The raw path keeps the directory slash, so "@src/" matches "src/" itself
        lowerRaw: raw.toLowerCase(),
        depth: segments.length - 1,
      };
    });

    this.filesAt = Date.now();
    if (this.range && !this._render()) this.close();
  }

  // ── Mention detection ──────────────────────────────────────────────────────

  /**
   * Re-evaluate the "@query" around the caret: open the menu, refilter it, or close it
   * when the "@" is gone or a space ended the token.
   */
  _sync() {
    const mention = this._currentMention();
    if (!mention) {
      this.close();
      return;
    }

    this.range = mention.range;
    this.query = mention.query;

    // Nothing matches: hide the list completely (like VS Code's own chat agent) instead of
    // showing an empty list — there is nothing to pick, and the keys stay the composer's
    if (!this._render()) {
      this.close();
      return;
    }

    if (!this.menu.isOpen()) {
      this.menu.open();
      this.chatInput.setSuggestionsActive('file-mention', true);
      // Refresh in the background so files created during the session show up after
      // the next "@" — throttled, because the reply is the whole project again.
      if (Date.now() - this.filesAt > REFRESH_MS) {
        VscodeIPC.send({ type: 'get_project_files' });
      }
    }
  }

  /**
   * The "@query" the caret currently sits at, as `{ range, query }` with text offsets.
   * Null when the caret is not right after an "@" that starts a token.
   */
  _currentMention() {
    const caret = this.chatInput.getCaretOffset();
    if (caret === null) return null;

    const before = this.chatInput.element.textContent.slice(0, caret);

    // The token is the word the caret is in, and it has to start with "@": everything
    // after that first "@" is the query, so a second "@" narrows the list instead of
    // restarting it. When the word does not start with "@" the caret may still sit right
    // after one ("veja @app", "user@example.com" — and a new line, whose break is not a
    // character in the flattened text), so fall back to the last "@" and let the checks
    // below reject it.
    let at = before.search(/\S*$/);
    if (before[at] !== '@') at = before.lastIndexOf('@');
    if (at < 0 || before[at] !== '@') return null;

    // A space or a line break ends the mention; a further "@" is part of the query
    const query = before.slice(at + 1);
    if (/\s/.test(query)) return null;

    // The "@" itself: which text node owns it, and is it plain text (not a chip)?
    const marker = this.chatInput.charAt(at);
    if (!marker || marker.node.parentElement?.closest?.('.context-ref')) return null;

    // Only a word character before it, inside its own run, blocks one: "user@example.com"
    // is not a mention, but "@file" on a new line is. The flattened text has no line
    // breaks, so checking it there would see the last letter of the line above.
    if (/\w$/.test(marker.node.nodeValue.slice(0, marker.index))) return null;

    // A hard break between the "@" and the caret ends the token too (Shift+Enter inserts
    // a <br> or starts a new block, neither of which shows up in the flattened text)
    if (this._spansLineBreak(marker, this.chatInput.rangeFromTextOffsets(caret, caret))) return null;

    return { range: { start: at, end: caret }, query };
  }

  /**
   * True when a line break — a `br` or a new block — sits between the marked character and
   * the caret. `textContent` ("every text node, concatenated") has no character for either.
   */
  _spansLineBreak(marker, caretRange) {
    if (!caretRange) return false;
    if (this._blockOf(marker.node) !== this._blockOf(caretRange.startContainer)) return true;

    const span = document.createRange();
    span.setStart(marker.node, marker.index);
    span.setEnd(caretRange.startContainer, caretRange.startOffset);
    return span.cloneContents().querySelector('br') !== null;
  }

  /** Nearest line-level ancestor inside the input, or the input itself. */
  _blockOf(node) {
    let el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    while (el && el !== this.chatInput.element) {
      if (/^(DIV|P|LI)$/.test(el.nodeName)) return el;
      el = el.parentElement;
    }
    return this.chatInput.element;
  }

  // ── Rendering ──────────────────────────────────────────────────────────────

  /** Renders the matching rows; false when nothing matches (the caller hides the menu). */
  _render() {
    if (this.entries === null) {
      this.menu.setItems([{ message: 'Loading project files…' }]);
      return true;
    }

    const matches = this._filter(this.query);
    if (!matches.length) {
      this.allMatches = [];
      this.renderedCount = 0;
      this.renderedSignature = null;
      return false;
    }

    // A background refresh can land with the same matches still on screen; re-rendering them
    // would reset the scroll position and throw the keyboard highlight back to the top.
    const signature = `${matches.length}|` + matches
      .slice(0, PAGE_SIZE)
      .map(entry => `${entry.raw}:${this._canDrillInto(entry) ? 1 : 0}`)
      .join('\0');
    if (signature === this.renderedSignature) return true;

    this.renderedSignature = signature;
    this.allMatches = matches;
    this.renderedCount = Math.min(PAGE_SIZE, matches.length);
    this.menu.setItems(this._toMenuItems(matches.slice(0, this.renderedCount)));
    return true;
  }

  /** Append the next batch of matches as the user scrolls or arrows near the bottom. */
  _loadMore() {
    if (this.renderedCount >= this.allMatches.length) return;
    const nextEnd = Math.min(this.renderedCount + PAGE_SIZE, this.allMatches.length);
    const batch = this.allMatches.slice(this.renderedCount, nextEnd);
    this.renderedCount = nextEnd;
    this.menu.appendItems(this._toMenuItems(batch));
  }

  _toMenuItems(entries) {
    return entries.map(entry => {
      const canDrill = this._canDrillInto(entry);
      return {
        // Same glyph as the chip it will insert; a directory keeps the trailing slash
        labelHtml: `${entry.isDir ? icons.folder(11) : icons.document(11)}${escapeHtml(entry.name)}${entry.isDir ? '/' : ''}`,
        meta: entry.isDir ? `${entry.path}/` : entry.path,
        onSelect: () => this._select(entry),
        onDrillIn: canDrill ? () => this._drillInto(entry) : null,
        action: canDrill ? {
          html: icons.chevronRight(11),
          label: `Open ${entry.name}`,
          tooltip: 'Open folder (Tab / →)',
          onClick: () => this._drillInto(entry),
        } : null,
      };
    });
  }

  /**
   * All rows matching the query, ordered the way Pi's own "@" completion orders them
   * (`CombinedAutocompleteProvider.scoreEntry` in the SDK): a file name matching exactly,
   * then starting with the query, then containing it, then the rest of the path; ties go
   * to the shallower path, then the shorter one, then alphabetical.
   */
  _filter(query) {
    const needle = query.toLowerCase();
    const matches = [];

    for (const entry of this.entries) {
      // Without a query every entry scores the same, which is what Pi does: the order is
      // then decided by the tie-breaks alone (shallow, short, alphabetical).
      let score = 1;
      if (needle) {
        if (entry.lowerName === needle) score = 100;
        else if (entry.lowerName.startsWith(needle)) score = 80;
        else if (entry.lowerName.includes(needle)) score = 50;
        else if (entry.lowerRaw.includes(needle)) score = 30;
        else continue;
        if (entry.isDir) score += 10;
      }

      entry.score = score;
      matches.push(entry);
    }

    matches.sort(compareScores);
    return matches;
  }

  // ── Selection ──────────────────────────────────────────────────────────────

  /** True when the entry is a directory we are not already drilled into. */
  _canDrillInto(entry) {
    return entry.isDir && this.query.toLowerCase() !== entry.lowerRaw;
  }

  /** Replace "@query" with "@dir/" as plain text so the picker stays open inside the folder. */
  _drillInto(entry) {
    if (!this.range) return;
    this.chatInput.replaceTextRange(this.range.start, this.range.end, escapeHtml(`@${entry.path}/`));
  }

  /** Swap the typed "@query" for the context chip carrying the file or directory. */
  _select(entry) {
    const range = this.range;
    this.close();
    if (!range) return;

    // Directories keep their trailing slash: that is what tells the model it is a directory
    const path = entry.isDir ? `${entry.path}/` : entry.path;
    const chip =
      `<span class="context-ref" contenteditable="false"` +
      ` data-type="file" data-path="${escapeAttr(path)}" data-tooltip-float="${escapeAttr(path)}">` +
        (entry.isDir ? icons.folder() : icons.document()) +
        escapeHtml(entry.isDir ? `${entry.name}/` : entry.name) +
      `</span>`;

    this.chatInput.replaceTextRange(range.start, range.end, `${chip}\u00A0`);
  }

  _handleKeydown(e) {
    if (!this.menu.isOpen()) return;

    const active = this.menu.getActiveItem();

    // Tab drills into a highlighted directory (keeps picker open inside "@dir/"),
    // or picks the highlighted file / already-entered directory.
    if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      if (active?.onDrillIn) active.onDrillIn();
      else this.menu.selectActive();
      return;
    }

    // → at the end of "@query" drills into a highlighted directory without moving away
    if (e.key === 'ArrowRight' && active?.onDrillIn && this.range &&
        this.chatInput.getCaretOffset() === this.range.end) {
      e.preventDefault();
      e.stopPropagation();
      active.onDrillIn();
      return;
    }

    // ↑/↓/Enter/Escape belong to the menu (Enter must never send the message)
    if (this.menu.handleKeydown(e)) e.stopPropagation();
  }
}
