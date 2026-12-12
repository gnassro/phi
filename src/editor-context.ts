import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as vscode from 'vscode';

const execFileAsync = promisify(execFile);

/**
 * EditorContext
 *
 * Reads VS Code editor state and exposes it for IpcBridge to send to the webview.
 *
 * RULE: This module is STRICTLY READ-ONLY.
 * It never writes to the editor, never calls vscode.workspace.applyEdit(),
 * never modifies any file. All file changes go through Pi's built-in tools.
 *
 * Exported shape (EditorContext):
 * {
 *   file: string | null           — absolute path of the active file
 *   language: string | null       — VS Code language ID ("typescript", "python", …)
 *   selection: {
 *     text: string
 *     startLine: number           — 1-based
 *     endLine: number             — 1-based
 *   } | null                      — null when nothing is selected
 *   diagnostics: Array<{
 *     file: string
 *     line: number                — 1-based
 *     message: string
 *     severity: 'error' | 'warning'
 *   }>
 * }
 */

export interface SelectionContext {
  text: string;
  startLine: number;
  endLine: number;
}

export interface DiagnosticItem {
  file: string;
  line: number;
  message: string;
  severity: 'error' | 'warning';
}

export interface SelectionContextBlock {
  type: 'selection';
  filePath: string;
  startLine: number;
  endLine: number;
}

export interface EditorContextShape {
  file: string | null;
  language: string | null;
  selection: SelectionContext | null;
  diagnostics: DiagnosticItem[];
}

// ─── Watch utilities ──────────────────────────────────────────────────────────

let selectionDebounce: ReturnType<typeof setTimeout> | null = null;
let diagnosticsDebounce: ReturnType<typeof setTimeout> | null = null;

// ─── Clickable "Phi: Add to Chat" CodeLens on text selection ──────────────────
//
// VS Code text editor decorations (`::after`) cannot handle clicks, so clicking
// an inline pill only moved the caret and cleared the selection. A CodeLens
// anchored above the first selected line is natively single-clickable across
// macOS, Windows, and Linux.

const isMac = process.platform === 'darwin';
const SELECTION_SHORTCUT_LABEL = isMac ? '⌘+' : 'Ctrl++';
const SELECTION_CODELENS_TITLE = `$(comment-discussion) Phi: Add to Chat (${SELECTION_SHORTCUT_LABEL})`;
const SELECTION_CODELENS_DEBOUNCE_MS = 250;
const SUPPORTED_SELECTION_SCHEMES = new Set(['file', 'vscode-remote']);

interface ActiveSelectionLens {
  uri: string;
  line: number;
  context: SelectionContextBlock;
}

function isSelectionActionEnabled(): boolean {
  return vscode.workspace.getConfiguration('phi').get<boolean>('showSelectionAction', true);
}

/**
 * Register a clickable "Phi: Add to Chat" CodeLens directly above the active
 * text selection. Controlled by the `phi.showSelectionAction` setting.
 * Returns disposables to push into extension context subscriptions.
 */
export function registerSelectionAction(): vscode.Disposable[] {
  const onDidChangeCodeLenses = new vscode.EventEmitter<void>();
  let activeSelection: ActiveSelectionLens | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  const clearPending = () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  };

  const clearActive = () => {
    clearPending();
    if (activeSelection !== null) {
      activeSelection = null;
      onDidChangeCodeLenses.fire();
    }
  };

  const updateFromEditor = (editor: vscode.TextEditor | undefined, immediate: boolean) => {
    if (!isSelectionActionEnabled() || !editor) {
      clearActive();
      return;
    }

    if (!SUPPORTED_SELECTION_SCHEMES.has(editor.document.uri.scheme)) {
      clearActive();
      return;
    }

    const sel = editor.selection;
    if (sel.isEmpty) {
      // Clear immediately on deselect so the CodeLens doesn't linger
      clearActive();
      return;
    }

    const applySelection = () => {
      debounceTimer = null;
      if (!isSelectionActionEnabled()) {
        clearActive();
        return;
      }
      const currentEditor = vscode.window.activeTextEditor;
      if (!currentEditor || currentEditor.document.uri.toString() !== editor.document.uri.toString()) {
        clearActive();
        return;
      }

      const currentSel = currentEditor.selection;
      const context = buildSelectionContextFor(currentEditor.document, currentSel);
      if (!context) {
        clearActive();
        return;
      }

      const next: ActiveSelectionLens = {
        uri: currentEditor.document.uri.toString(),
        line: currentSel.start.line,
        context,
      };

      const unchanged =
        activeSelection !== null &&
        activeSelection.uri === next.uri &&
        activeSelection.line === next.line &&
        activeSelection.context.filePath === next.context.filePath &&
        activeSelection.context.startLine === next.context.startLine &&
        activeSelection.context.endLine === next.context.endLine;

      if (unchanged) return;

      activeSelection = next;
      onDidChangeCodeLenses.fire();
    };

    clearPending();
    if (immediate) {
      applySelection();
    } else {
      debounceTimer = setTimeout(applySelection, SELECTION_CODELENS_DEBOUNCE_MS);
    }
  };

  const provider: vscode.CodeLensProvider = {
    onDidChangeCodeLenses: onDidChangeCodeLenses.event,
    provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
      if (!isSelectionActionEnabled()) return [];
      if (!activeSelection || document.uri.toString() !== activeSelection.uri) {
        return [];
      }

      const line = Math.min(activeSelection.line, Math.max(0, document.lineCount - 1));
      const range = new vscode.Range(line, 0, line, 0);
      return [
        new vscode.CodeLens(range, {
          title: SELECTION_CODELENS_TITLE,
          tooltip: 'Add selected code to Phi Chat',
          command: 'phi.addSelectionToChat',
          arguments: [activeSelection.context],
        }),
      ];
    },
  };

  const selector: vscode.DocumentSelector = [
    { scheme: 'file' },
    { scheme: 'vscode-remote' },
  ];

  const providerRegistration = vscode.languages.registerCodeLensProvider(selector, provider);

  const onSelectionChange = vscode.window.onDidChangeTextEditorSelection((e) => {
    // Only track the active editor
    if (e.textEditor !== vscode.window.activeTextEditor) return;
    updateFromEditor(e.textEditor, false);
  });

  const onEditorChange = vscode.window.onDidChangeActiveTextEditor((editor) => {
    updateFromEditor(editor, true);
  });

  const onConfigChange = vscode.workspace.onDidChangeConfiguration((e) => {
    if (!e.affectsConfiguration('phi.showSelectionAction')) return;
    if (!isSelectionActionEnabled()) {
      clearActive();
    } else {
      updateFromEditor(vscode.window.activeTextEditor, true);
    }
  });

  const cleanupDisposable = new vscode.Disposable(() => {
    clearPending();
    activeSelection = null;
  });

  // Pick up any text already selected when Phi finishes activating
  updateFromEditor(vscode.window.activeTextEditor, true);

  return [
    providerRegistration,
    onDidChangeCodeLenses,
    onSelectionChange,
    onEditorChange,
    onConfigChange,
    cleanupDisposable,
  ];
}

/**
 * Watch for active editor selection changes.
 * Debounced to 300ms to avoid flooding the webview while the user drags.
 */
export function watchSelection(callback: () => void): vscode.Disposable {
  return vscode.window.onDidChangeTextEditorSelection(() => {
    if (selectionDebounce) clearTimeout(selectionDebounce);
    selectionDebounce = setTimeout(callback, 300);
  });
}

/**
 * Watch for workspace diagnostics changes (errors / warnings).
 * Debounced to 500ms — diagnostics can update rapidly during typing.
 */
export function watchDiagnostics(callback: () => void): vscode.Disposable {
  return vscode.languages.onDidChangeDiagnostics(() => {
    if (diagnosticsDebounce) clearTimeout(diagnosticsDebounce);
    diagnosticsDebounce = setTimeout(callback, 500);
  });
}

// ─── Context builders ─────────────────────────────────────────────────────────

/**
 * Build the full EditorContext snapshot from current VS Code state.
 */
export function getContext(): EditorContextShape {
  const editor = vscode.window.activeTextEditor;

  if (!editor) {
    return {
      file: null,
      language: null,
      selection: null,
      diagnostics: getDiagnostics(),
    };
  }

  const doc = editor.document;
  const sel = editor.selection;
  const selectedText = doc.getText(sel).trim();

  return {
    file: doc.uri.fsPath,
    language: doc.languageId,
    selection:
      selectedText.length > 0
        ? {
            text: selectedText,
            startLine: sel.start.line + 1, // convert 0-based to 1-based
            endLine: sel.end.line + 1,
          }
        : null,
    diagnostics: getDiagnostics(),
  };
}

/**
 * Get all errors and warnings from the current workspace.
 * Filters to only Error and Warning severity (ignores Hint, Information).
 * Caps at 20 items to avoid flooding the webview with noise.
 */
function getDiagnostics(): DiagnosticItem[] {
  const result: DiagnosticItem[] = [];

  for (const [uri, diags] of vscode.languages.getDiagnostics()) {
    for (const diag of diags) {
      if (
        diag.severity !== vscode.DiagnosticSeverity.Error &&
        diag.severity !== vscode.DiagnosticSeverity.Warning
      ) {
        continue;
      }

      result.push({
        file: uri.fsPath,
        line: diag.range.start.line + 1,
        message: diag.message,
        severity:
          diag.severity === vscode.DiagnosticSeverity.Error
            ? 'error'
            : 'warning',
      });

      if (result.length >= 20) return result; // cap at 20
    }
  }

  return result;
}

/**
 * Build a formatted prompt string from the current selection.
 * Used by the "phi.askAboutSelection" command.
 *
 * Example output:
 *   In `src/app.ts` lines 42-58 (typescript):
 *   ```
 *   function foo() { ... }
 *   ```
 */
export function buildSelectionPrompt(): string | null {
  const ctx = getContext();
  if (!ctx.file || !ctx.selection) return null;

  const lang = ctx.language ?? '';
  const lines = `lines ${ctx.selection.startLine}-${ctx.selection.endLine}`;

  return `In \`${ctx.file}\` ${lines} (${lang}):\n\`\`\`${lang}\n${ctx.selection.text}\n\`\`\``;
}

/**
 * Build a context block object from an explicit document and selection.
 * Returns null if the selection is empty or whitespace-only.
 */
export function buildSelectionContextFor(
  document: vscode.TextDocument,
  selection: vscode.Selection
): SelectionContextBlock | null {
  if (selection.isEmpty) return null;
  if (document.getText(selection).trim().length === 0) return null;

  return {
    type: 'selection',
    filePath: vscode.workspace.asRelativePath(document.uri, false),
    startLine: selection.start.line + 1, // convert 0-based to 1-based
    endLine: selection.end.line + 1,
  };
}

/**
 * Build a context block object from the current selection.
 * Used by "phi.addSelectionToChat" to insert a lightweight reference in the chat input.
 * Only sends path + line numbers — Pi can read the file itself.
 */
export function buildSelectionContext(): SelectionContextBlock | null {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return null;
  return buildSelectionContextFor(editor.document, editor.selection);
}

/**
 * Build a context block object from a file URI.
 * Used by "phi.addFileToChat" to insert a lightweight file reference in the chat input.
 * Only sends the path — Pi can read the file itself.
 */
export function buildFileContext(uri: vscode.Uri): {
  type: 'file';
  filePath: string;
} | null {
  // Make path workspace-relative
  const workspaceFolders = vscode.workspace.workspaceFolders;
  let displayPath = uri.fsPath;
  if (workspaceFolders?.[0]) {
    const root = workspaceFolders[0].uri.fsPath;
    if (uri.fsPath.startsWith(root)) {
      displayPath = uri.fsPath.substring(root.length + 1);
    }
  }

  return {
    type: 'file',
    filePath: displayPath,
  };
}

// ─── Project file list ("@" picker) ───────────────────────────────────────────

/** Upper bound for very large repos — the picker only renders the first few matches. */
const PROJECT_FILES_LIMIT = 20000;

/**
 * Every file of the current workspace, as workspace-relative paths, sorted alphabetically.
 * Entries ending in "/" are directories, the same convention `fd` uses (and therefore Pi's
 * own "@" completion); they are derived from the file paths, so an ignored directory never
 * appears and no extra scan is needed.
 *
 * No cache here: the webview asks at most every 30 s (see `REFRESH_MS` in
 * `public/file-mention.js`), which is far enough apart that a cache would never hit.
 *
 * Read-only: this only lists paths, it never opens or writes them.
 */
export async function listProjectFiles(): Promise<string[]> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) return [];

  const byPath = (a: string, b: string) => a.localeCompare(b);

  // `git ls-files` is the only way to honour `.gitignore` (VS Code's `findFiles` knows
  // nothing about it and `findFiles2` with `useIgnoreFiles` is still a proposed API). It
  // lists tracked files plus untracked ones that are not ignored. When git cannot answer —
  // not a repository, git missing, several workspace folders — VS Code's own scan is used
  // instead, so the picker still works, just without the ignore rules.
  const gitFiles = await listGitFiles(folder.uri.fsPath);
  if (gitFiles) {
    // Sort and cap the files before deriving their directories, so a huge repository does
    // not build and sort a set far beyond the limit.
    return withDirectories(gitFiles.sort(byPath).slice(0, PROJECT_FILES_LIMIT)).sort(byPath);
  }

  // `undefined` excludes apply VS Code's own files.exclude / search.exclude,
  // so node_modules and .git never reach the list.
  const uris = await vscode.workspace.findFiles('**/*', undefined, PROJECT_FILES_LIMIT);
  return withDirectories(uris.map(uri => vscode.workspace.asRelativePath(uri, false))).sort(byPath);
}

/** Add every parent directory of `files`, marked with a trailing "/". */
function withDirectories(files: string[]): string[] {
  const entries = new Set(files);
  for (const file of files) {
    let slash = file.lastIndexOf('/');
    while (slash > 0) {
      entries.add(`${file.slice(0, slash)}/`);
      slash = file.lastIndexOf('/', slash - 1);
    }
  }
  return [...entries];
}

/** Workspace-relative paths of every non-ignored file, or null when git cannot tell. */
async function listGitFiles(root: string): Promise<string[] | null> {
  if ((vscode.workspace.workspaceFolders?.length ?? 0) > 1) return null;

  const git = (args: string[]) =>
    execFileAsync('git', args, { cwd: root, maxBuffer: 64 * 1024 * 1024, timeout: 5000 })
      .then(({ stdout }) => stdout.split('\0').filter(Boolean));

  try {
    // --cached: tracked files; --others + --exclude-standard: untracked, non-ignored
    const files = await git(['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
    // A file deleted from disk but not staged yet is still in the index, so it would be
    // offered by the picker as a path that no longer exists. `-d` names exactly those.
    const gone = new Set(await git(['ls-files', '-z', '-d']));
    return gone.size ? files.filter(file => !gone.has(file)) : files;
  } catch {
    return null;
  }
}
