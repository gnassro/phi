/**
 * thinking-level-picker.js — Thinking Level Picker
 *
 * Manages the thinking-level dropdown used in the composer footer and the Settings panel.
 * Reuses the model-dropdown markup and styles (same colors; only the label is lowercase)
 * and sends `set_thinking_level` on selection.
 */
import { VscodeIPC } from './vscode-ipc.js';
import { PickerMenu } from './picker-menu.js';

export class ThinkingLevelPicker {
  constructor(rootId) {
    this.root = document.getElementById(rootId);
    this.btn = this.root.querySelector('.model-dropdown-btn');
    this.label = this.root.querySelector('.model-dropdown-label');
    this.currentLevel = 'off';
    this.availableLevels = [];
    this.btn.dataset.tooltip = 'Thinking: off';

    this.menu = new PickerMenu(this.root.querySelector('.model-dropdown-menu'), {
      onRequestClose: () => this.close(),
    });

    this.btn.addEventListener('click', () => {
      if (this.menu.isOpen()) { this.close(); return; }
      this._open();
    });

    // Same keys as the model and "@" lists: the button keeps the focus while the menu is
    // open, so it forwards ↑/↓/Enter/Escape to the shared handler
    this.root.addEventListener('keydown', (e) => this.menu.handleKeydown(e));

    document.addEventListener('click', (e) => {
      if (!this.root.contains(e.target)) this.close();
    });

    this._updateDisabled();
  }

  setLevel(level) {
    if (!level) return;
    this.currentLevel = level;
    this.label.textContent = level;
    this.btn.dataset.tooltip = `Thinking: ${level}`;
    this.root.classList.toggle('off', level === 'off');
    if (this.menu.isOpen()) this._open();
  }

  setAvailableLevels(levels) {
    if (!Array.isArray(levels)) return;
    this.availableLevels = levels;
    this._updateDisabled();
    if (this.menu.isOpen()) this._open();
  }

  isOpen() {
    return this.menu.isOpen();
  }

  close() {
    this.menu.close();
    this.root.classList.remove('open');
  }

  /** Disable the control when the model offers no thinking level to choose. */
  _updateDisabled() {
    const disabled = this.availableLevels.length <= 1;
    this.btn.disabled = disabled;
    if (disabled) this.close();
  }

  _open() {
    const levels = this.availableLevels.length ? this.availableLevels : [this.currentLevel];

    this.menu.setItems(levels.map(level => ({
      label: level,
      active: level === this.currentLevel,
      onSelect: () => {
        this.close();
        if (level === this.currentLevel) return;
        this.setLevel(level);
        VscodeIPC.send({ type: 'set_thinking_level', level });
      },
    })));

    this.menu.open();
    this.root.classList.add('open');
  }
}
