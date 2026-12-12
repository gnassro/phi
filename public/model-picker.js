/**
 * model-picker.js — Model Picker Dropdown
 *
 * Manages the model dropdown, search, and selection.
 */
import { VscodeIPC } from './vscode-ipc.js';
import { PickerMenu } from './picker-menu.js';
import { escapeHtml } from './html-utils.js';

export class ModelPicker {
  constructor() {
    this.currentModelId = '';
    this.currentProvider = '';
    this.availableModels = [];
    this.contextWindowSize = 0;
    this.requiresLogin = false;

    /** Optional callback when context window size changes */
    this.onContextWindowChange = null;
    /** Optional callback when no model is available and the user clicks Login */
    this.onRequestLogin = null;

    // DOM refs
    this.dropdown = document.getElementById('model-dropdown');
    this.dropdownBtn = document.getElementById('model-dropdown-btn');
    this.dropdownLabel = document.getElementById('model-dropdown-label');

    this.menu = new PickerMenu(document.getElementById('model-dropdown-menu'), {
      search: 'Search models…',
      onRequestClose: () => this.close(),
    });
    this.menu.onQueryChange = () => { if (this.menu.isOpen()) this._renderItems(); };

    this._init();
  }

  _init() {
    this.dropdownBtn.addEventListener('click', () => {
      if (this.requiresLogin) {
        this.close();
        this.onRequestLogin?.();
        return;
      }
      if (this.menu.isOpen()) { this.close(); return; }
      VscodeIPC.send({ type: 'get_available_models' });
      this.dropdown._pendingOpen = true;
    });

    document.addEventListener('click', (e) => {
      if (!this.dropdown.contains(e.target)) this.close();
    });
  }

  setModel(model) {
    if (model) {
      this.requiresLogin = false;
      this.currentModelId = model.id || '';
      this.currentProvider = model.provider || '';
      this.contextWindowSize = model.contextWindow || 0;
    } else {
      this.requiresLogin = true;
      this.currentModelId = '';
      this.currentProvider = '';
      this.contextWindowSize = 0;
      this.close();
    }
    this._updateLabel();
    this._updateButtonState();
  }

  getCurrentModelId() { return this.currentModelId; }
  getContextWindowSize() { return this.contextWindowSize; }

  isOpen() { return this.menu.isOpen(); }

  close() {
    this.menu.close();
    this.dropdown.classList.remove('open');
  }

  /** Handle RPC response for get_available_models */
  handleModelsResponse(data) {
    if (data?.models) {
      this.availableModels = data.models;
      if (this.dropdown._pendingOpen) {
        this.dropdown._pendingOpen = false;
        this._openDropdown();
      }
    }
  }

  _updateLabel() {
    if (this.requiresLogin) {
      this.dropdownLabel.textContent = 'Login';
      this.dropdownBtn.dataset.tooltip = 'Open Accounts';
      return;
    }
    const shortName = this.currentModelId.replace(/^claude-/, '').replace(/-\d{8}$/, '');
    this.dropdownLabel.textContent = shortName || 'model';
    // Visible when the sidebar is too narrow for the label (see style.css)
    this.dropdownBtn.dataset.tooltip = shortName || 'Select model';
  }

  _updateButtonState() {
    this.dropdown.classList.toggle('login-required', this.requiresLogin);
    this.dropdownBtn.setAttribute('aria-label', this.requiresLogin ? 'Open Accounts' : 'Switch model');
  }

  _openDropdown() {
    this._renderItems();
    this.menu.open();
    this.dropdown.classList.add('open');
  }

  /** Rows for the models matching the search field. */
  _renderItems() {
    const query = this.menu.getQuery().toLowerCase();

    const matches = [];
    for (const model of this.availableModels) {
      const shortName = model.id.replace(/-\d{8}$/, '');
      const provider = model.provider || '';
      const label = model.label || '';
      if (
        query &&
        !shortName.toLowerCase().includes(query) &&
        !provider.toLowerCase().includes(query) &&
        !label.toLowerCase().includes(query)
      ) continue;
      matches.push({ model, shortName, provider, label });
    }

    // Lower rank sorts first across providers (default 0); sort is stable so provider order holds on ties.
    matches.sort((a, b) => (a.model.rank ?? 0) - (b.model.rank ?? 0));

    const items = matches.map(({ model, shortName, provider, label }) => {
      const labelTag = label
        ? `<span class="model-dropdown-item-label">· ${escapeHtml(label)}</span>`
        : '';
      const providerTag = provider && provider !== 'anthropic'
        ? `<span class="model-dropdown-item-provider">${escapeHtml(provider)}</span>`
        : '';
      const isActive = model.id === this.currentModelId && (!this.currentProvider || provider === this.currentProvider);

      return {
        labelHtml: `${escapeHtml(shortName)}${labelTag}${providerTag}`,
        meta: model.contextWindow ? `${(model.contextWindow / 1000).toFixed(0)}k` : '',
        active: isActive,
        onSelect: () => this._select(model),
        tooltip: label ? `${model.id} · ${label}` : model.id,
      };
    });

    // Same empty-result affordance as the "@" picker, with the wording Pi's /model uses
    this.menu.setItems(items.length ? items : [{ message: this.availableModels.length ? 'No matching models' : 'No models available' }]);
  }

  _select(model) {
    this.close();
    VscodeIPC.send({ type: 'set_model', provider: model.provider, modelId: model.id });
    this.currentModelId = model.id;
    this.currentProvider = model.provider || '';
    this._updateLabel();
    if (model.contextWindow) {
      this.contextWindowSize = model.contextWindow;
      this.onContextWindowChange?.(model.contextWindow);
    }
  }
}
