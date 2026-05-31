export interface XtermScriptParams {
    nonce: string;
    xtermJsUri: string;
    xtermCssUri: string;
    fitJsUri: string;
    /** Minimum columns to report — prevents one-char-per-line from a degenerate fit */
    minCols?: number;
    /** Minimum rows to report */
    minRows?: number;
}

/**
 * Returns the CSS block for the shared xterm log/event rendering styles.
 * Embed inside a <style> tag in the webview HTML.
 */
export function buildXtermCss(): string {
    return `
    #terminal-container { height: 320px; min-height: 120px; resize: vertical; overflow: hidden; }
    .ev-badge { display: inline-block; font-size: 10px; font-weight: 700; letter-spacing: 0.07em; padding: 1px 6px; border-radius: 4px; vertical-align: middle; margin-right: 4px; }
    .ev-tool { background: rgba(247,201,127,0.18); color: #f7c97f; }
    .ev-result { background: rgba(159,211,255,0.14); color: #9fd3ff; }
    .ev-text { background: rgba(100,220,100,0.12); color: #a0f0a0; }
    .ev-error-badge { background: rgba(255,80,80,0.18); color: #ff8080; }
    .ev-pre { margin: 4px 0 0 0; padding: 4px 8px; background: rgba(0,0,0,0.28); border-radius: 4px; font-size: 11px; white-space: pre-wrap; word-break: break-all; max-height: 180px; overflow-y: auto; }
    .log-line { display: flex; align-items: start; gap: 6px; padding: 2px 0; border-bottom: 1px solid rgba(255,255,255,0.04); font-size: 12px; }
    .log-line:last-child { border-bottom: none; }
    .log-level { font-size: 10px; font-weight: 700; letter-spacing: 0.06em; padding: 1px 4px; border-radius: 3px; flex-shrink: 0; margin-top: 1px; }
    .log-info .log-level { background: rgba(86,122,255,0.18); color: #9fd3ff; }
    .log-warn .log-level { background: rgba(247,201,127,0.18); color: #f7c97f; }
    .log-error .log-level { background: rgba(255,80,80,0.18); color: #ff8080; }
    .log-time { font-size: 10px; opacity: 0.5; flex-shrink: 0; margin-top: 2px; }
    .log-msg { flex: 1; word-break: break-word; }`;
}

/**
 * Returns the full inline <script> block (with nonce) for the shared xterm panel.
 * Handles: terminal init, FitAddon, dimension sync (with floor validation),
 * keyboard input forwarding, appendLog rich rendering, updateStatus, updateLogs.
 *
 * The one-char-per-line bug is fixed here: dimensions are floored at minCols/minRows
 * before being sent to the extension host, so a degenerate fit never poisons the PTY.
 */
export function buildXtermScript(params: XtermScriptParams): string {
    const { nonce, xtermJsUri, xtermCssUri, fitJsUri, minCols = 80, minRows = 24 } = params;
    return `
  <link rel="stylesheet" href="${xtermCssUri}">
  <script nonce="${nonce}" src="${xtermJsUri}"></script>
  <script nonce="${nonce}" src="${fitJsUri}"></script>
  <script nonce="${nonce}">
    const MIN_COLS = ${minCols};
    const MIN_ROWS = ${minRows};
    const vscode = acquireVsCodeApi();
    let term = null;
    let fitAddon = null;
    let fitTimer = null;
    let fitInProgress = false;
    let renderedLogCount = 0;
    let renderedFirstLogTimestamp = '';
    let terminalInputAttached = false;
    let terminalReadySent = false;

    function setTerminalInputAttached(on) {
      terminalInputAttached = on;
      if (typeof window.onTerminalAttachChange === 'function') {
        window.onTerminalAttachChange(on);
      }
    }

    function sendTerminalDimensions() {
      if (!term) { return; }
      const cols = Math.max(term.cols, MIN_COLS);
      const rows = Math.max(term.rows, MIN_ROWS);
      vscode.postMessage({ type: 'terminalResize', cols, rows });
    }

    function scheduleFit() {
      if (fitTimer) { clearTimeout(fitTimer); }
      fitTimer = setTimeout(() => {
        fitTimer = null;
        if (fitInProgress || !fitAddon) { return; }
        fitInProgress = true;
        try {
          fitAddon.fit();
          sendTerminalDimensions();
          if (!terminalReadySent) {
            terminalReadySent = true;
            const cols = Math.max(term.cols, MIN_COLS);
            const rows = Math.max(term.rows, MIN_ROWS);
            vscode.postMessage({ type: 'terminalReady', cols, rows });
          }
        } finally {
          fitInProgress = false;
        }
      }, 250);
    }

    function appendLine(target, text) {
      const div = document.createElement('div');
      div.textContent = text;
      target.appendChild(div);
    }

    function escHtml(s) {
      return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    }

    function appendLog(target, entry) {
      const line = document.createElement('div');
      const level = String(entry.level || 'info').toLowerCase();
      line.className = 'log-line log-' + level;

      const levelNode = document.createElement('span');
      levelNode.className = 'log-level';
      levelNode.textContent = level.toUpperCase();

      const timeNode = document.createElement('span');
      timeNode.className = 'log-time';
      const ts = entry.timestamp || '';
      timeNode.textContent = ts.length > 18 ? ts.slice(11, 19) : ts;

      const messageNode = document.createElement('span');
      messageNode.className = 'log-msg';

      const msg = entry.message || '';
      let parsed = null;
      if (msg.startsWith('{')) {
        try { parsed = JSON.parse(msg); } catch (_) {}
      }

      if (parsed && parsed.type === 'tool_use') {
        const badge = document.createElement('span');
        badge.className = 'ev-badge ev-tool';
        badge.textContent = 'TOOL';
        const name = document.createElement('strong');
        name.textContent = ' ' + escHtml(parsed.name || '');
        messageNode.appendChild(badge);
        messageNode.appendChild(name);
        if (parsed.input && Object.keys(parsed.input).length > 0) {
          const pre = document.createElement('pre');
          pre.className = 'ev-pre';
          pre.textContent = JSON.stringify(parsed.input, null, 2);
          messageNode.appendChild(pre);
        }
      } else if (parsed && parsed.type === 'tool_result') {
        const badge = document.createElement('span');
        badge.className = 'ev-badge ev-result';
        badge.textContent = 'RESULT';
        messageNode.appendChild(badge);
        const content = typeof parsed.content === 'string' ? parsed.content :
          Array.isArray(parsed.content) ? parsed.content.map(function(c) { return c.text || JSON.stringify(c); }).join('\\n') :
          JSON.stringify(parsed.content);
        if (content) {
          const pre = document.createElement('pre');
          pre.className = 'ev-pre';
          pre.textContent = content.slice(0, 800);
          messageNode.appendChild(pre);
        }
      } else if (parsed && parsed.type === 'text') {
        const badge = document.createElement('span');
        badge.className = 'ev-badge ev-text';
        badge.textContent = 'TEXT';
        messageNode.appendChild(badge);
        const span = document.createElement('span');
        span.style.marginLeft = '6px';
        span.textContent = (parsed.text || '').slice(0, 300);
        messageNode.appendChild(span);
      } else if (parsed && parsed.type === 'result') {
        const badge = document.createElement('span');
        badge.className = 'ev-badge ' + (parsed.subtype === 'error' ? 'ev-error-badge' : 'ev-result');
        badge.textContent = parsed.subtype === 'error' ? 'ERROR' : 'DONE';
        messageNode.appendChild(badge);
        if (parsed.result) {
          const pre = document.createElement('pre');
          pre.className = 'ev-pre';
          pre.textContent = String(parsed.result).slice(0, 400);
          messageNode.appendChild(pre);
        }
      } else {
        messageNode.textContent = msg;
      }

      line.append(levelNode, timeNode, messageNode);
      target.appendChild(line);
    }

    function updateStatus(status, fields) {
      const target = document.getElementById('status');
      if (!target) { return; }
      function setField(name, value) {
        let el = target.querySelector('[data-status-field="' + name + '"]');
        if (!el) {
          const wrapper = document.createElement('div');
          el = document.createElement('span');
          el.setAttribute('data-status-field', name);
          wrapper.appendChild(el);
          target.appendChild(wrapper);
        }
        el.textContent = value;
      }
      if (!target.querySelector('.status-title')) {
        const h = document.createElement('div');
        h.className = 'status-title';
        h.textContent = 'Status';
        target.prepend(h);
      }
      (fields || []).forEach(function(f) { setField(f.name, f.value); });
    }

    function updateLogs(logs) {
      const target = document.getElementById('logs');
      if (!target) { return; }
      const entries = Array.isArray(logs) ? logs : [];
      const firstTimestamp = entries[0] ? entries[0].timestamp : '';
      const wasAtBottom = target.scrollTop + target.clientHeight >= target.scrollHeight - 8;
      if (entries.length === 0) {
        renderedLogCount = 0;
        renderedFirstLogTimestamp = '';
        target.replaceChildren();
        appendLine(target, 'No logs yet.');
        return;
      }
      if (renderedLogCount > entries.length || renderedFirstLogTimestamp !== firstTimestamp) {
        target.replaceChildren();
        renderedLogCount = 0;
        renderedFirstLogTimestamp = firstTimestamp;
      }
      for (var i = renderedLogCount; i < entries.length; i++) {
        appendLog(target, entries[i]);
      }
      renderedLogCount = entries.length;
      if (wasAtBottom) {
        target.scrollTop = target.scrollHeight;
      }
    }

    function initTerminal(containerId) {
      const container = document.getElementById(containerId || 'terminal-container');
      if (!container || typeof Terminal === 'undefined') { return; }
      term = new Terminal({
        theme: {
          background: 'rgba(8,12,24,0)',
          foreground: '#e8eaf6',
          cursor: '#f7c97f',
          selectionBackground: 'rgba(247,201,127,0.25)'
        },
        fontSize: 13,
        fontFamily: 'Menlo, Monaco, Consolas, monospace',
        cursorBlink: true,
        scrollback: 5000,
        allowTransparency: true
      });
      fitAddon = new FitAddon.FitAddon();
      term.loadAddon(fitAddon);
      term.open(container);
      term.onData(function(data) {
        if (terminalInputAttached) {
          vscode.postMessage({ type: 'terminalInput', data: data });
        }
      });
      setTerminalInputAttached(true);
      scheduleFit();
      window.addEventListener('resize', scheduleFit);
      setTimeout(sendTerminalDimensions, 300);
    }

    window.addEventListener('message', function(event) {
      const message = event.data;
      if (!message) { return; }
      // Support both naming conventions for terminal data
      if ((message.type === 'terminalData' || message.type === 'terminalChunk') && term) {
        term.write(message.data || message.chunk || '');
      } else if (message.type === 'terminalClear' && term) {
        term.clear();
      }
      if (typeof window.handleProviderMessage === 'function') {
        window.handleProviderMessage(message);
      }
    });

    initTerminal('terminal-container');
  </script>`;
}
