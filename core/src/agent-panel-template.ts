import { buildXtermCss, buildXtermScript } from './xterm-core';

export interface AgentPanelTemplateParams {
    nonce: string;
    providerLabel: string;
    branded?: boolean;
    cspSource: string;
    accentColor?: string;
    xtermJsUri?: string;
    xtermCssUri?: string;
    fitJsUri?: string;
    showHelp?: boolean;
    showDebugLog?: boolean;
    showLifecycleControls?: boolean;
    showExports?: boolean;
    showWorkspace?: boolean;
}

function button(id: string, label: string, className = ''): string {
    return `<button id="${id}"${className ? ` class="${className}"` : ''}>${label}</button>`;
}

export function renderAgentPanelTemplate(params: AgentPanelTemplateParams): string {
    const {
        nonce,
        providerLabel,
        branded = false,
        cspSource,
        accentColor = '#f7c97f',
        xtermJsUri,
        xtermCssUri,
        fitJsUri,
        showHelp = false,
        showDebugLog = false,
        showLifecycleControls = false,
        showExports = false,
        showWorkspace = false
    } = params;
    const terminalEnabled = Boolean(xtermJsUri && xtermCssUri && fitJsUri);
    const sharedXterm = terminalEnabled
        ? buildXtermScript({ nonce, xtermJsUri: xtermJsUri!, xtermCssUri: xtermCssUri!, fitJsUri: fitJsUri! })
        : '';
    const xtermCssLink = xtermCssUri ? `<link rel="stylesheet" href="${xtermCssUri}">` : '';
    const workspaceSection = showWorkspace ? `
    <section class="stack-panel expected-panel">
      <div class="panel-head">
        <strong>WORKSPACE</strong>
        <span class="muted">plans, todos, diffs, documents</span>
      </div>
      <div class="panel-body">
        <div class="workspace-tabs" role="tablist" aria-label="Workspace views">
          <button class="workspace-tab" id="tab-plan" data-workspace-tab="plan" role="tab" aria-selected="true">Plan</button>
          <button class="workspace-tab" id="tab-todo" data-workspace-tab="todo" role="tab" aria-selected="false">Todo</button>
          <button class="workspace-tab" id="tab-diff" data-workspace-tab="diff" role="tab" aria-selected="false">Diff</button>
          <button class="workspace-tab" id="tab-docs" data-workspace-tab="docs" role="tab" aria-selected="false">Docs</button>
        </div>
        <div id="workspace-plan" class="expected-console workspace-pane active" role="tabpanel" aria-labelledby="tab-plan">Workspace plans will appear here.</div>
        <div id="workspace-todo" class="expected-console workspace-pane workspace-placeholder" role="tabpanel" aria-labelledby="tab-todo">Todo view ready.</div>
        <div id="workspace-diff" class="expected-console workspace-pane workspace-placeholder" role="tabpanel" aria-labelledby="tab-diff">Diff view ready.</div>
        <div id="workspace-docs" class="expected-console workspace-pane workspace-placeholder" role="tabpanel" aria-labelledby="tab-docs">Documents view ready.</div>
      </div>
    </section>` : '';
    const terminalSection = terminalEnabled ? `
    <section class="stack-panel expected-panel">
      <div class="panel-head">
        <strong>TERMINAL</strong>
        <span class="muted">shared xterm surface</span>
      </div>
      <div class="panel-body">
        <div class="console-shell">
          <div class="console-head">
            <strong>Agent Terminal</strong>
            <div class="console-head-actions">
              <button id="toggleTerminalInput" class="mini-button">Attach Keyboard</button>
              <span id="terminalInputState" class="muted">read-only view</span>
            </div>
          </div>
          <div id="terminal-container"></div>
        </div>
        <div style="margin-top: 12px;">
          <strong>CLI Preview</strong>
          <div id="expected-summary" class="expected-console cli-preview">$ agent</div>
        </div>
      </div>
    </section>` : `
    <section class="stack-panel expected-panel">
      <div class="panel-head">
        <strong>COMMAND</strong>
        <span class="muted">managed host terminal</span>
      </div>
      <div class="panel-body">
        <strong>CLI Preview</strong>
        <div id="expected-summary" class="expected-console cli-preview">$ agent</div>
      </div>
    </section>`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}' ${cspSource};">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${providerLabel}</title>
  ${xtermCssLink}
  <style>
    :root { --sai-accent: ${accentColor}; }
    body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 10px; position: relative; overflow-x: hidden; overflow-y: auto; height: 100vh; box-sizing: border-box; background: var(--vscode-editor-background); }
    .hero { border: 1px solid var(--vscode-panel-border); border-radius: 10px; padding: 12px; margin-bottom: 12px; background: linear-gradient(135deg, color-mix(in srgb, var(--sai-accent) 18%, transparent), rgba(255,255,255,0.03)); }
    .hero h2 { margin: 0 0 6px 0; }
    .hero p { margin: 0; opacity: 0.9; }
    .layout { display: grid; gap: 14px; padding-bottom: 16px; }
    .stack-panel { border: 1px solid var(--vscode-panel-border); border-radius: 10px; padding: 0; background: rgba(8, 12, 24, 0.72); overflow: hidden; }
    .panel-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.05); }
    .panel-head strong { font-size: 12px; letter-spacing: 0.08em; }
    .expected-panel { border-color: color-mix(in srgb, var(--sai-accent) 55%, var(--vscode-panel-border)); }
    .expected-panel .panel-head strong { color: var(--sai-accent); }
    .panel-body { padding: 12px; }
    .control-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 420px)); gap: 10px 14px; align-items: start; }
    .field { display: grid; gap: 4px; margin-bottom: 10px; }
    .field label { font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; opacity: 0.86; }
    input[type="text"] { width: 100%; max-width: 420px; box-sizing: border-box; border-radius: 8px; padding: 8px 10px; border: 1px solid var(--vscode-panel-border); background: rgba(255,255,255,0.04); color: var(--vscode-foreground); }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; }
    button { cursor: pointer; border-radius: 8px; padding: 6px 12px; border: 1px solid var(--vscode-panel-border); background: rgba(255,255,255,0.06); color: var(--vscode-foreground); }
    .danger { border-color: rgba(255, 95, 95, 0.78); background: rgba(255, 95, 95, 0.18); color: #ffd6d6; font-weight: 700; }
    .console-shell { border: 1px solid var(--vscode-panel-border); border-radius: 10px; overflow: hidden; background: rgba(6, 10, 20, 0.96); }
    .console-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 8px 10px; border-bottom: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.04); }
    .console-head strong { color: var(--sai-accent); letter-spacing: 0.02em; }
    .console-head-actions { display: flex; gap: 8px; align-items: center; }
    .mini-button { padding: 4px 8px; font-size: 11px; }
    #terminal-container { position: relative; z-index: 1; height: 220px; padding: 8px; overflow: auto; }
    .expected-console { border: 1px solid color-mix(in srgb, var(--sai-accent) 35%, var(--vscode-panel-border)); border-radius: 10px; padding: 10px 12px; min-height: 90px; max-height: 220px; overflow: auto; background: rgba(14, 16, 26, 0.92); color: var(--sai-accent); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; white-space: pre-wrap; line-height: 1.45; }
    .cli-preview { min-height: 52px; }
    .workspace-tabs, .app-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
    .workspace-tab[aria-selected="true"], .app-tab[aria-selected="true"] { border-color: var(--sai-accent); background: color-mix(in srgb, var(--sai-accent) 18%, transparent); color: var(--sai-accent); }
    .workspace-pane, .app-pane { display: none; }
    .workspace-pane.active, .app-pane.active { display: grid; gap: 14px; }
    .logs { border: 1px solid var(--vscode-panel-border); border-radius: 10px; padding: 8px; max-height: 220px; overflow: auto; font-size: 12px; background: rgba(8, 12, 24, 0.78); }
    .muted { opacity: 0.8; }
    .status-grid { display: grid; gap: 4px; }
    .status-title { font-weight: 700; }
    ${terminalEnabled ? buildXtermCss() : ''}
  </style>
</head>
<body>
  ${branded ? `<div class="hero"><h2>SAI</h2><p>${providerLabel} managed agent surface with shared controls, config, inspection, and telemetry.</p></div>` : ''}
  <section class="stack-panel">
    <div class="panel-body">
      <div class="actions" style="margin-top: 0;">
        ${button('startSession', 'Start Session')}
        ${showLifecycleControls ? button('endSession', 'End Session') + button('killSession', `Kill ${providerLabel}`, 'danger') : ''}
        ${button('runVersion', 'Version')}
        ${button('runDoctor', 'Doctor')}
        ${showHelp ? button('runHelp', 'Help') : ''}
        ${button('inspectLiveAgents', 'Inspect Live Config')}
        ${button('showVerboseLog', 'Show Output')}
        ${showDebugLog ? button('showDebugLog', 'Debug Log') : ''}
        ${button('clearLogs', 'Clear Logs')}
        ${showExports ? '<button data-export-buffer="workspace">Export Workspace</button><button data-export-buffer="console">Export Console</button><button data-export-buffer="events">Export Events</button><button data-export-buffer="all">Export All</button>' : ''}
      </div>
      <div class="app-tabs" role="tablist" aria-label="SAI manager sections">
        <button class="app-tab" id="app-tab-session" data-app-tab="session" role="tab" aria-selected="true">Session</button>
        <button class="app-tab" id="app-tab-config" data-app-tab="config" role="tab" aria-selected="false">Config</button>
      </div>
      <div id="status" class="status-grid"></div>
    </div>
  </section>
  <div class="layout">
    <div id="app-pane-session" class="app-pane active" role="tabpanel" aria-labelledby="app-tab-session">
      ${workspaceSection}
      ${terminalSection}
      <section class="stack-panel">
        <div class="panel-head">
          <strong>EVENTS</strong>
          <span class="muted">extension telemetry and runtime output</span>
        </div>
        <div class="panel-body">
          <div id="logs" class="logs"></div>
        </div>
      </section>
    </div>
    <div id="app-pane-config" class="app-pane" role="tabpanel" aria-labelledby="app-tab-config">
      <section class="stack-panel expected-panel">
        <div class="panel-head">
          <strong>CONFIG</strong>
          <span class="muted">governance, hooks, executable settings</span>
        </div>
        <div class="panel-body">
          <div class="control-grid">
            <div class="field"><label>Executable</label><input id="executable" type="text" /></div>
            <div class="field"><label>Arguments</label><input id="args" type="text" /></div>
            <div class="field"><label>Working Directory</label><input id="cwd" type="text" /></div>
            <div class="field"><label>Governance Profile</label><input id="governanceProfile" type="text" /></div>
            <div class="field"><label>Pre-Launch Hook</label><input id="preLaunchHook" type="text" /></div>
            <div class="field"><label>Post-Launch Hook</label><input id="postLaunchHook" type="text" /></div>
          </div>
          <div class="field"><label><input id="verboseLogging" type="checkbox" /> Verbose terminal logging</label></div>
          <div class="actions">${button('runPreHook', 'Pre-Hook')}${button('runPostHook', 'Post-Hook')}</div>
        </div>
      </section>
    </div>
  </div>
  ${sharedXterm}
  <script nonce="${nonce}">
    const fields = ['executable', 'args', 'cwd', 'governanceProfile', 'preLaunchHook', 'postLaunchHook'];
    ${terminalEnabled ? `window.onTerminalAttachChange = function(on) {
      const btn = document.getElementById('toggleTerminalInput');
      const state = document.getElementById('terminalInputState');
      if (btn) { btn.textContent = on ? 'Release Keyboard' : 'Attach Keyboard'; }
      if (state) { state.textContent = on ? 'keyboard attached' : 'read-only view'; }
      if (term) { on ? term.focus() : term.blur(); }
    };
    document.getElementById('toggleTerminalInput').addEventListener('click', function() {
      setTerminalInputAttached(!terminalInputAttached);
    });` : `const vscode = acquireVsCodeApi();`}

    for (const id of fields) {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('change', function(event) {
          vscode.postMessage({ type: 'updateSetting', key: id, value: event.target.value });
        });
      }
    }
    const verbose = document.getElementById('verboseLogging');
    if (verbose) {
      verbose.addEventListener('change', function(event) {
        vscode.postMessage({ type: 'updateSetting', key: 'verboseLogging', value: event.target.checked });
      });
    }
    ['startSession', 'endSession', 'killSession', 'runVersion', 'runDoctor', 'runHelp',
     'inspectLiveAgents', 'runPreHook', 'runPostHook', 'showVerboseLog', 'showDebugLog', 'clearLogs'].forEach(function(id) {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('click', function() { vscode.postMessage({ type: id }); });
      }
    });
    document.querySelectorAll('[data-export-buffer]').forEach(function(button) {
      button.addEventListener('click', function() {
        vscode.postMessage({ type: 'exportBuffer', buffer: button.getAttribute('data-export-buffer') || 'all' });
      });
    });

    function defaultUpdateLogs(logs) {
      if (typeof updateLogs === 'function') { updateLogs(logs); return; }
      const target = document.getElementById('logs');
      if (!target) { return; }
      target.innerHTML = (logs || []).map(function(entry) {
        return '<div><strong>[' + String(entry.level || 'info').toUpperCase() + ']</strong> ' +
          (entry.timestamp || '') + ' ' + (entry.message || '') + '</div>';
      }).join('') || '<div>No logs yet.</div>';
    }

    function handleAgentPanelMessage(message) {
      if (message.type === 'expectedChunk') {
        const target = document.getElementById('expected-summary');
        if (target) {
          target.textContent += message.chunk;
          target.scrollTop = target.scrollHeight;
        }
        return;
      }
      if (message.type !== 'state') { return; }
      for (const id of fields) {
        const el = document.getElementById(id);
        if (el) { el.value = message.settings[id] || ''; }
      }
      const expectedTarget = document.getElementById('expected-summary');
      if (expectedTarget) {
        expectedTarget.textContent = '$ ' + (message.expectedCli || message.status.lastCommand || message.settings.executable || '${providerLabel}');
      }
      if (message.workspace) {
        ['plan', 'todo', 'diff', 'docs'].forEach(function(key) {
          const el = document.getElementById('workspace-' + key);
          if (el && typeof message.workspace[key] === 'string') {
            el.textContent = message.workspace[key];
            el.classList.remove('workspace-placeholder');
          }
        });
      }
      const vlEl = document.getElementById('verboseLogging');
      if (vlEl) { vlEl.checked = !!message.settings.verboseLogging; }
      if (typeof updateStatus === 'function') {
        updateStatus(message.status, [
          { name: 'active', value: 'Active: ' + (message.status.terminalActive ? 'yes' : 'no') },
          { name: 'action', value: 'Action: ' + (message.status.activeAction || 'idle') },
          { name: 'terminal-name', value: 'Terminal: ' + (message.status.terminalName || '${providerLabel}') },
          { name: 'last-command', value: 'Last command: ' + (message.status.lastCommand || 'n/a') },
          { name: 'command-count', value: 'Commands: ' + (message.status.commandCount || 0) },
          { name: 'managed-count', value: 'Managed: ' + (message.status.managedCommandCount || 0) },
          { name: 'interactive-count', value: 'Interactive: ' + (message.status.interactiveCommandCount || 0) },
          { name: 'last-exit-code', value: 'Exit code: ' + (message.status.lastExitCode ?? 'n/a') },
          { name: 'last-error', value: 'Last error: ' + (message.status.lastError || 'none') },
          { name: 'updated', value: 'Updated: ' + message.status.lastUpdated }
        ]);
      } else {
        const status = document.getElementById('status');
        if (status) {
          status.innerHTML = '<strong>Status</strong><div>Active: ' + (message.status.terminalActive ? 'yes' : 'no') +
            '</div><div>Last command: ' + (message.status.lastCommand || 'n/a') +
            '</div><div>Last error: ' + (message.status.lastError || 'none') +
            '</div><div>Updated: ' + message.status.lastUpdated + '</div>';
        }
      }
      defaultUpdateLogs(message.logs);
    }

    ${terminalEnabled
        ? 'window.handleProviderMessage = handleAgentPanelMessage;'
        : "window.addEventListener('message', function(event) { handleAgentPanelMessage(event.data || {}); });"}

    document.querySelectorAll('[data-workspace-tab]').forEach(function(tab) {
      tab.addEventListener('click', function() {
        const view = tab.getAttribute('data-workspace-tab');
        document.querySelectorAll('[data-workspace-tab]').forEach(function(item) {
          item.setAttribute('aria-selected', String(item === tab));
        });
        document.querySelectorAll('.workspace-pane').forEach(function(pane) {
          pane.classList.toggle('active', pane.id === 'workspace-' + view);
        });
      });
    });
    document.querySelectorAll('[data-app-tab]').forEach(function(tab) {
      tab.addEventListener('click', function() {
        const view = tab.getAttribute('data-app-tab');
        document.querySelectorAll('[data-app-tab]').forEach(function(item) {
          item.setAttribute('aria-selected', String(item === tab));
        });
        document.querySelectorAll('.app-pane').forEach(function(pane) {
          pane.classList.toggle('active', pane.id === 'app-pane-' + view);
        });
      });
    });
  </script>
</body>
</html>`;
}
