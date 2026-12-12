/**
 * picker-menu.js — Shared option list for the composer pickers
 *
 * One implementation of the dropdown list behind the model picker, the thinking-level
 * picker and the "@" file picker: it builds the rows, owns the highlight, and handles the
 * keyboard (↑/↓ to move, Enter to pick). Filtering stays with the owner — each picker
 * decides what its options are and when they change.
 *
 * The menu element is provided by the owner (see panel-manager.ts), so the same class
 * works for the pickers anchored to a button and for the file picker in the composer.
 */
import { clampMenuToViewport } from './dropdown-utils.js';

export class PickerMenu {
  /**
   * @param {HTMLElement} menu — element that hosts the options (filled by this class)
   * @param {Object} [opts]
   * @param {string|null} [opts.search] — placeholder for a search field; null = no search field
   * @param {() => void} [opts.onRequestClose] — called when the menu closes itself (Escape)
   * @param {() => void} [opts.onLoadMore] — called when scrolling or arrowing near the bottom
   */
  constructor(menu, { search = null, onRequestClose = null, onLoadMore = null } = {}) {
    this.menu = menu;
    this.onRequestClose = onRequestClose;
    this.onLoadMore = onLoadMore;
    /** Set by the owner: called with the typed search text on every keystroke */
    this.onQueryChange = null;
    this.items = [];
    this.activeIndex = -1;
    this.searchInput = null;

    menu.innerHTML = '';

    if (search) {
      this.searchInput = document.createElement('input');
      this.searchInput.className = 'model-dropdown-search';
      this.searchInput.type = 'text';
      this.searchInput.placeholder = search;
      this.searchInput.addEventListener('input', () => this.onQueryChange?.(this.searchInput.value));
      this.searchInput.addEventListener('keydown', (e) => this.handleKeydown(e));
      menu.appendChild(this.searchInput);
    }

    this.list = document.createElement('div');
    this.list.className = 'model-dropdown-items';
    this.list.addEventListener('scroll', () => {
      if (!this.onLoadMore) return;
      if (this.list.scrollTop + this.list.clientHeight >= this.list.scrollHeight - 48) {
        this.onLoadMore();
      }
    });
    menu.appendChild(this.list);
  }

  isOpen() {
    return !this.menu.classList.contains('hidden');
  }

  /** Show the menu, reveal the current option and focus the search field (if any). */
  open() {
    this.menu.classList.remove('hidden');
    this._revealActive();
    clampMenuToViewport(this.menu);
    if (this.searchInput) requestAnimationFrame(() => this.searchInput.focus());
  }

  close() {
    this.menu.classList.add('hidden');
    this.clear();
  }

  /** Drop the rows and the search text, keeping the open/closed state. */
  clear() {
    this.list.innerHTML = '';
    this.items = [];
    this.activeIndex = -1;
    if (this.searchInput) this.searchInput.value = '';
  }

  /** Current text of the search field ('' when the menu has none). */
  getQuery() {
    return this.searchInput ? this.searchInput.value : '';
  }

  /**
   * Replace the rows.
   * Each option: `{ label | labelHtml, meta, active, onSelect }` — `active` marks the value
   * in use and is where the keyboard starts.
   * A `{ message }` entry is a notice ("No matching models"), not an option: it is not
   * clickable, cannot be highlighted and never takes part in the keyboard sequence.
   */
  setItems(items) {
    this.items = items.filter(item => !item.message);
    this.list.innerHTML = '';
    this.list.scrollTop = 0;

    const current = this.items.findIndex(item => item.active);
    this.activeIndex = current >= 0 ? current : (this.items.length ? 0 : -1);

    let optionIndex = 0;
    items.forEach((item) => {
      if (item.message) {
        const notice = document.createElement('div');
        notice.className = 'picker-message';
        notice.textContent = item.message;
        this.list.appendChild(notice);
        return;
      }

      const index = optionIndex++;
      this.list.appendChild(this._createRow(item, index));
    });

    if (this.isOpen()) this._revealActive();
  }

  /** Append additional option rows (for progressive scroll) without resetting scroll/highlight. */
  appendItems(moreItems) {
    if (!moreItems?.length) return;
    const frag = document.createDocumentFragment();
    for (const item of moreItems) {
      if (item.message) continue;
      const index = this.items.length;
      this.items.push(item);
      frag.appendChild(this._createRow(item, index));
    }
    this.list.appendChild(frag);
  }

  _createRow(item, index) {
    const row = document.createElement('div');
    row.className = `model-dropdown-item${index === this.activeIndex ? ' active' : ''}`;

    if (item.tooltip) {
      // Use floating tooltip (data-tooltip-float) because the dropdown has overflow:auto
      // which would clip the CSS ::after pseudo-element
      row.dataset.tooltipFloat = item.tooltip;
    }

    const label = document.createElement('span');
    label.className = 'picker-item-label';
    // `labelHtml` is used for model rows (name + dim provider tag) and file rows (icon + name)
    if (item.labelHtml) label.innerHTML = item.labelHtml;
    else label.textContent = item.label ?? '';
    row.appendChild(label);

    if (item.meta) {
      const meta = document.createElement('span');
      meta.className = 'picker-item-meta';
      // <bdi> keeps the text reading left-to-right even where the cell clips it
      // from the start (the "@" file paths use direction: rtl for that)
      const text = document.createElement('bdi');
      text.textContent = item.meta;
      meta.appendChild(text);
      row.appendChild(meta);
    }

    if (item.action) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'picker-item-action';
      btn.innerHTML = item.action.html;
      if (item.action.label) btn.setAttribute('aria-label', item.action.label);
      if (item.action.tooltip) btn.dataset.tooltipFloat = item.action.tooltip;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        item.action.onClick?.();
      });
      row.appendChild(btn);
    }

    row.addEventListener('click', () => item.onSelect?.());
    return row;
  }

  /**
   * ↑/↓ move the highlight, Enter picks it. Returns true when the key belonged to the
   * menu — owners running inside the composer rely on that to keep Enter from sending.
   */
  handleKeydown(e) {
    // `isComposing`: the key belongs to an input method (the Enter that confirms a
    // candidate, the arrows that walk the candidate list), not to this menu
    if (!this.isOpen() || e.isComposing) return false;

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      this.move(e.key === 'ArrowDown' ? 1 : -1);
      return true;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      this.selectActive();
      return true;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.onRequestClose?.();
      return true;
    }
    return false;
  }

  move(delta) {
    if (!this.items.length) return;
    if (delta > 0 && this.activeIndex === this.items.length - 1 && this.onLoadMore) {
      this.onLoadMore();
    }
    this.activeIndex = (this.activeIndex + delta + this.items.length) % this.items.length;
    this._highlight();
  }

  getActiveItem() {
    return this.items[this.activeIndex] || null;
  }

  selectActive() {
    this.items[this.activeIndex]?.onSelect?.();
  }

  /** Rows that are options — notice rows are not part of the sequence. */
  _rows() {
    return this.list.querySelectorAll('.model-dropdown-item');
  }

  _highlight() {
    this._rows().forEach((row, index) => {
      row.classList.toggle('active', index === this.activeIndex);
    });
    this._revealActive();
  }

  _revealActive() {
    if (this.activeIndex < 0) return;
    this._rows()[this.activeIndex]?.scrollIntoView({ block: 'nearest' });
  }
}
