import * as vscode from 'vscode';
import * as AgentManager from './agent-manager.js';
import * as PanelManager from './panel-manager.js';
import * as IpcBridge from './ipc-bridge.js';
import { registerCommands } from './commands.js';
import * as EditorContext from './editor-context.js';
import * as EnvManager from './env-manager.js';

/**
 * Called by VS Code when the extension activates.
 * Activation is triggered by "onStartupFinished", or earlier by the implicit
 * "onView:phi.chatView" event when the panel is restored with the window.
 *
 * Boot order:
 *  1. Determine the workspace CWD
 *  2. Register all VS Code commands (before anything awaits)
 *  3. Apply Phi-local provider environment variables
 *  4. Initialize PanelManager (webview factory) + IpcBridge
 *  5. Initialize AgentManager (boots the Pi SDK runtime)
 *  6. Wire Pi events → IpcBridge → Webview
 *  7. Push a fresh sync now that the runtime exists
 *  8. Register the clickable "Phi: Add to Chat" CodeLens on text selection
 *  9. Add the status bar button
 * 10. Move Phi to the secondary sidebar on first activation
 * 11. Watch for workspace folder changes
 */
export async function activate(ctx: vscode.ExtensionContext): Promise<void> {
  console.log('[Phi] Activating...');

  // 1. Determine CWD — first workspace folder, fall back to process.cwd()
  const cwd =
    vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
  AgentManager.setCwd(cwd);

  // 2. Commands first: the rest of this function awaits, and a keybinding bound
  // to a command that is not registered yet does nothing.
  registerCommands(ctx);

  // 3. Apply Phi-local provider environment before the Pi SDK boots
  try {
    await EnvManager.initialize(ctx);
  } catch (err) {
    vscode.window.showWarningMessage(
      `[Phi] Could not apply provider environment settings: ${(err as Error).message}`
    );
  }

  // 4. Webview + IPC before the Pi runtime: booting the Pi SDK (ModelRuntime,
  // services, session resume) is slow enough that the view would stay blank
  // meanwhile. This way the empty state paints first and step 7 fills it in.
  PanelManager.initialize(ctx);
  IpcBridge.initialize();

  // 5. Boot the Pi agent runtime
  try {
    await AgentManager.initialize(cwd);
    console.log(`[Phi] Pi runtime ready. CWD: ${cwd}`);
  } catch (err) {
    vscode.window.showErrorMessage(
      `[Phi] Failed to start Pi session: ${(err as Error).message}`
    );
    return;
  }

  // 6. Wire Pi SDK events → IpcBridge so they reach the webview
  AgentManager.subscribe((event) => {
    IpcBridge.forwardPiEvent(event);
  });

  // 7. The webview may already have synced while there was no runtime (empty
  // state). Push the real state now that the resumed session exists, keeping
  // any draft or context chip the user already attached while Pi was booting.
  IpcBridge.sendSync({ preserveDraft: true });

  // 8. Register clickable "Phi: Add to Chat" CodeLens on text selection
  const selectionActionDisposables = EditorContext.registerSelectionAction();
  ctx.subscriptions.push(...selectionActionDisposables);

  // 9. Add a status bar button to quickly open Phi chat
  const statusBarItem = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    1000
  );
  statusBarItem.text = '$(comment-discussion) Phi';
  statusBarItem.tooltip = 'Open Phi Chat';
  statusBarItem.command = 'phi.openChat';
  statusBarItem.show();
  ctx.subscriptions.push(statusBarItem);

  // 10. On first activation, move Phi to the secondary (right) sidebar
  const hasMovedToRight = ctx.globalState.get<boolean>('phi.movedToSecondarySidebar');
  if (!hasMovedToRight) {
    ctx.globalState.update('phi.movedToSecondarySidebar', true);
    setTimeout(async () => {
      try {
        // Focus the Phi view (creates it if needed)
        await vscode.commands.executeCommand('phi.chatView.focus');
        // Small delay for the view to render
        await new Promise(r => setTimeout(r, 300));
        // Move the focused view to the secondary sidebar
        await vscode.commands.executeCommand(
          'workbench.action.moveFocusedView',
          { destination: 'workbench.auxiliarybar' }
        );
      } catch {
        // If programmatic move fails, show a tip
        vscode.window.showInformationMessage(
          'Tip: Right-click the Phi icon in the sidebar → "Move to Secondary Side Bar" to place it on the right.',
          'Got it'
        );
      }
    }, 1500);
  }

  // 11. Watch for workspace folder changes (user adds/removes a folder)
  ctx.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      const newCwd =
        vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
      AgentManager.setCwd(newCwd);
    })
  );

  console.log('[Phi] Activation complete.');
}

/**
 * Called by VS Code when the extension deactivates (VS Code closing,
 * extension disabled, or developer reloads the Extension Host).
 *
 * Must dispose the Pi runtime to avoid leaking agent processes.
 */
export async function deactivate(): Promise<void> {
  console.log('[Phi] Deactivating — disposing Pi session runtime...');
  await AgentManager.dispose();
}
