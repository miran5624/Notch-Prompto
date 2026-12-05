const { app, BrowserWindow, ipcMain, globalShortcut, screen, session, net, dialog } = require('electron');
const path = require('path'), fs = require('fs'), http = require('http'), os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');

let editor = null, overlay = null, keepOnTop = null, server = null, port = 0;
let hideFromCapture = true;
let overlayCfg = null;
const PILL_SIZE = 42;
const SNAP_DIST = 56;
let overlayState = {
  collapsed: false,
  corner: 'notch',
  drag: null,
  preCollapseBounds: null,
  movedWhileCollapsed: false
};

/* ---------- speech model (Vosk small English, ~41 MB, downloaded once) ---------- */
const MODEL_SOURCES = [
  // checked: HTTP 200, 41,160,778 bytes, this exact SHA-256
  { url: 'https://github.com/TeamsGG-Development/yseries-versions/releases/download/voice-models-v1/vosk-model-small-en-us-0.15.tar.gz',
    sha256: '80bd593276e4bdd46223ae7649066d1e5a0ce3be1281490abc68c3cab19f6990' },
  // vosk-browser author's demo host (fallback, no pinned hash)
  { url: 'https://ccoreilly.github.io/vosk-browser/models/vosk-model-small-en-us-0.15.tar.gz' }
];
const modelDir = () => path.join(app.getPath('userData'), 'model');
const modelFile = () => path.join(modelDir(), 'model.tar.gz');

function isGzip(file) {
  try { const fd = fs.openSync(file, 'r'); const b = Buffer.alloc(2); fs.readSync(fd, b, 0, 2, 0); fs.closeSync(fd); return b[0] === 0x1f && b[1] === 0x8b; }
  catch { return false; }
}
function modelStatus() {
  try { const st = fs.statSync(modelFile()); if (st.size > 20e6 && isGzip(modelFile())) return { installed: true, mb: Math.round(st.size / 1e6) }; } catch {}
  return { installed: false };
}
async function downloadModel(onProgress) {
  fs.mkdirSync(modelDir(), { recursive: true });
  const errors = [];
  for (const src of MODEL_SOURCES) {
    const part = modelFile() + '.part';
    try {
      const res = await net.fetch(src.url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const total = Number(res.headers.get('content-length')) || 41e6;
      const hash = crypto.createHash('sha256'), out = fs.createWriteStream(part);
      const reader = res.body.getReader(); let got = 0;
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        hash.update(value); got += value.length;
        if (!out.write(value)) await new Promise(r => out.once('drain', r));
        onProgress(got, total);
      }
      await new Promise((r, j) => out.end(e => e ? j(e) : r()));
      if (got < 30e6 || !isGzip(part)) throw new Error('not a valid model archive');
      if (src.sha256 && hash.digest('hex') !== src.sha256) throw new Error('checksum mismatch');
      fs.renameSync(part, modelFile());
      return { ok: true };
    } catch (e) {
      errors.push(new URL(src.url).host + ': ' + (e && e.message || e));
      try { fs.unlinkSync(part); } catch {}
    }
  }
  return { ok: false, error: errors.join(' | ') };
}
const run = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, { windowsHide: true }, (e, so, se) => e ? rej(new Error(se || e.message)) : res(so)));
async function importModel() {
  const r = await dialog.showOpenDialog(editor, {
    title: 'Choose a Vosk model (.tar.gz or the official .zip)',
    filters: [{ name: 'Vosk model', extensions: ['gz', 'tgz', 'zip'] }], properties: ['openFile']
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  const f = r.filePaths[0];
  try {
    fs.mkdirSync(modelDir(), { recursive: true });
    if (/\.zip$/i.test(f)) {                       // official Alpha Cephei zip -> repack as tar.gz with Windows' built-in tar
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vosk-'));
      await run('tar', ['-xf', f, '-C', tmp]);
      const dirs = fs.readdirSync(tmp).filter(n => fs.statSync(path.join(tmp, n)).isDirectory());
      if (dirs.length !== 1 || !fs.existsSync(path.join(tmp, dirs[0], 'am', 'final.mdl'))) throw new Error('zip does not contain one Vosk model folder');
      await run('tar', ['-czf', modelFile(), '-C', tmp, dirs[0]]);
      fs.rmSync(tmp, { recursive: true, force: true });
    } else {
      if (!isGzip(f)) throw new Error('file is not a .tar.gz archive');
      fs.copyFileSync(f, modelFile());
    }
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
}

/* ---------- tiny local server so the overlay page can use Web Workers + WASM normally ---------- */
function startServer() {
  const files = {
    '/overlay.html': ['overlay.html', 'text/html; charset=utf-8'],
    '/tracker.js': ['tracker.js', 'text/javascript; charset=utf-8'],
    '/vosk.js': [path.join('vendor', 'vosk.js'), 'text/javascript; charset=utf-8']
  };
  return new Promise(resolve => {
    server = http.createServer((req, res) => {
      const url = req.url.split('?')[0];
      res.setHeader('Access-Control-Allow-Origin', '*');
      if (url === '/model.tar.gz') {
        const st = modelStatus(); if (!st.installed) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Length': fs.statSync(modelFile()).size });
        return fs.createReadStream(modelFile()).pipe(res);
      }
      const f = files[url];
      if (!f) { res.writeHead(404); return res.end(); }
      fs.readFile(path.join(__dirname, f[0]), (err, data) => {
        if (err) { res.writeHead(500); return res.end(); }
        res.writeHead(200, { 'Content-Type': f[1], 'Cache-Control': 'no-store' }); res.end(data);
      });
    }).listen(0, '127.0.0.1', () => { port = server.address().port; resolve(); });
  });
}

/* ---------- capture protection & overlay corner-snap helpers ---------- */
function applyCaptureProtection(win, enabled = hideFromCapture) {
  if (win && !win.isDestroyed()) win.setContentProtection(!!enabled);
}

function setOverlayBounds(bounds) {
  if (!overlay || overlay.isDestroyed()) return;
  overlay.setResizable(true);
  overlay.setMinimumSize(36, 36);
  overlay.setBounds({
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.round(bounds.width),
    height: Math.round(bounds.height)
  });
  overlay.setResizable(false);
  applyCaptureProtection(overlay, hideFromCapture);
}

function detectCornerAndClamp(rawX, rawY, w, h) {
  const cx = Math.round(rawX + w / 2), cy = Math.round(rawY + h / 2);
  const disp = screen.getDisplayNearestPoint({ x: cx, y: cy });
  const wa = disp.workArea;
  const corners = [
    { key: 'tl', x: wa.x, y: wa.y },
    { key: 'tr', x: wa.x + wa.width - w, y: wa.y },
    { key: 'bl', x: wa.x, y: wa.y + wa.height - h },
    { key: 'br', x: wa.x + wa.width - w, y: wa.y + wa.height - h }
  ];
  let best = null, bestDist = Infinity;
  for (const c of corners) {
    const dx = Math.abs(rawX - c.x), dy = Math.abs(rawY - c.y);
    if (dx <= SNAP_DIST && dy <= SNAP_DIST) {
      const d = dx + dy;
      if (d < bestDist) { bestDist = d; best = c; }
    }
  }
  if (best) return { x: best.x, y: best.y, corner: best.key };

  const allWa = screen.getAllDisplays().map(d => d.workArea);
  const minX = Math.min(...allWa.map(a => a.x));
  const maxX = Math.max(...allWa.map(a => a.x + a.width)) - w;
  const x = Math.max(minX, Math.min(maxX, Math.round(rawX)));
  const y = Math.max(wa.y, Math.min(wa.y + wa.height - h, Math.round(rawY)));
  return { x, y, corner: null };
}

function sendOverlayState(snapFlash = false) {
  if (overlay && !overlay.isDestroyed()) {
    overlay.webContents.send('overlay-state', {
      collapsed: overlayState.collapsed,
      corner: overlayState.corner,
      snapFlash
    });
  }
}

function toggleOverlayCollapse() {
  if (!overlay || overlay.isDestroyed() || !overlayCfg) return;
  const cur = overlay.getBounds();
  if (!overlayState.collapsed) {
    const w = cur.width, h = cur.height;
    overlayState.preCollapseBounds = { x: cur.x, y: cur.y, width: w, height: h, corner: overlayState.corner };
    overlayState.movedWhileCollapsed = false;
    let px, py;
    if (overlayState.corner === 'tl') { px = cur.x; py = cur.y; }
    else if (overlayState.corner === 'bl') { px = cur.x; py = cur.y + h - PILL_SIZE; }
    else if (overlayState.corner === 'br') { px = cur.x + w - PILL_SIZE; py = cur.y + h - PILL_SIZE; }
    else { px = cur.x + w - PILL_SIZE; py = cur.y; }
    overlayState.collapsed = true;
    setOverlayBounds({ x: px, y: py, width: PILL_SIZE, height: PILL_SIZE });
    sendOverlayState(false);
  } else {
    const w = overlayCfg.width, h = overlayCfg.height;
    const prev = overlayState.preCollapseBounds;
    let nx, ny, corner = overlayState.corner;
    if (prev && !overlayState.movedWhileCollapsed) {
      nx = prev.x; ny = prev.y; corner = prev.corner;
    } else {
      const disp = screen.getDisplayNearestPoint({ x: Math.round(cur.x + cur.width / 2), y: Math.round(cur.y + cur.height / 2) });
      const wa = disp.workArea;
      if (corner === 'tl') { nx = wa.x; ny = wa.y; }
      else if (corner === 'tr') { nx = wa.x + wa.width - w; ny = wa.y; }
      else if (corner === 'bl') { nx = wa.x; ny = wa.y + wa.height - h; }
      else if (corner === 'br') { nx = wa.x + wa.width - w; ny = wa.y + wa.height - h; }
      else {
        const onRight = (cur.x + cur.width / 2) > (wa.x + wa.width / 2);
        const onBottom = (cur.y + cur.height / 2) > (wa.y + wa.height / 2);
        nx = onRight ? cur.x + cur.width - w : cur.x;
        ny = onBottom ? cur.y + cur.height - h : cur.y;
        nx = Math.max(wa.x, Math.min(wa.x + wa.width - w, nx));
        ny = Math.max(wa.y, Math.min(wa.y + wa.height - h, ny));
      }
    }
    overlayState.collapsed = false;
    overlayState.corner = corner;
    setOverlayBounds({ x: nx, y: ny, width: w, height: h });
    sendOverlayState(false);
  }
}

/* ---------- windows ---------- */
function createEditor() {
  editor = new BrowserWindow({
    width: 780, height: 780, title: 'Notch Prompto', autoHideMenuBar: true, backgroundColor: '#000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  });
  applyCaptureProtection(editor, hideFromCapture);
  editor.once('ready-to-show', () => applyCaptureProtection(editor, hideFromCapture));
  editor.on('show', () => applyCaptureProtection(editor, hideFromCapture));
  editor.on('restore', () => applyCaptureProtection(editor, hideFromCapture));
  editor.loadFile('editor.html');
  editor.on('closed', () => { editor = null; app.quit(); });
}

function createOverlay(s) {
  if (overlay) overlay.destroy();
  hideFromCapture = s.hideFromCapture !== false;
  applyCaptureProtection(editor, hideFromCapture);
  overlayCfg = { width: s.width, height: s.height, displayId: s.displayId, hideFromCapture };
  overlayState = { collapsed: false, corner: 'notch', drag: null, preCollapseBounds: null, movedWhileCollapsed: false };

  const disp = screen.getAllDisplays().find(d => d.id === s.displayId) || screen.getPrimaryDisplay();
  const w = s.width, h = s.height;
  const x = Math.round(disp.bounds.x + (disp.bounds.width - w) / 2);
  overlay = new BrowserWindow({
    width: w, height: h, x, y: disp.bounds.y,
    frame: false, transparent: true, alwaysOnTop: true, resizable: false,
    skipTaskbar: true, hasShadow: false, focusable: false, show: false,   // never steals focus from PowerPoint
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' }
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  applyCaptureProtection(overlay, hideFromCapture);   // invisible to screen share / recording (Win10 2004+)
  overlay.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  overlay.webContents.on('will-navigate', e => e.preventDefault());
  overlay.on('show', () => applyCaptureProtection(overlay, hideFromCapture));
  overlay.loadURL(`http://127.0.0.1:${port}/overlay.html`);
  overlay.webContents.once('did-finish-load', () => {
    overlay.webContents.send('settings', { ...s, modelUrl: `http://127.0.0.1:${port}/model.tar.gz` });
    applyCaptureProtection(overlay, hideFromCapture);
    overlay.showInactive();
    applyCaptureProtection(overlay, hideFromCapture);
    sendOverlayState(false);
  });
  clearInterval(keepOnTop);
  keepOnTop = setInterval(() => {   // PowerPoint's slideshow can grab topmost; re-assert
    if (overlay && !overlay.isDestroyed()) {
      overlay.setAlwaysOnTop(true, 'screen-saver');
      overlay.moveTop();
      applyCaptureProtection(overlay, hideFromCapture);
    }
  }, 1500);
  overlay.on('closed', () => { overlay = null; clearInterval(keepOnTop); if (editor) editor.show(); });
  if (editor) editor.minimize();
}

app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'media'));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => perm === 'media');
  await startServer();
  createEditor();
  const send = (cmd) => overlay && overlay.webContents.send('cmd', cmd);
  globalShortcut.register('Control+Alt+Space', () => send('toggle'));
  globalShortcut.register('Control+Alt+M', () => send('mic'));
  globalShortcut.register('Control+Alt+Right', () => send('ahead'));
  globalShortcut.register('Control+Alt+Left', () => send('reset'));
  globalShortcut.register('Control+Alt+Up', () => send('faster'));
  globalShortcut.register('Control+Alt+Down', () => send('slower'));
  globalShortcut.register('Control+Alt+H', () => toggleOverlayCollapse());
  globalShortcut.register('Control+Alt+Q', () => overlay && overlay.close());
});

ipcMain.handle('displays', () => {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id, label: `Display ${i + 1} (${d.bounds.width}x${d.bounds.height})${d.id === primary ? ' - primary' : ''}`
  }));
});
ipcMain.handle('model-status', () => modelStatus());
ipcMain.handle('model-download', () => downloadModel((got, total) => editor && editor.webContents.send('model-progress', { got, total })));
ipcMain.handle('model-import', () => importModel());
ipcMain.handle('start', (e, s) => {
  if (s.mode === 'track' && !modelStatus().installed) return { ok: false, error: 'Download or import the speech model first.' };
  createOverlay(s); return { ok: true };
});
ipcMain.on('set-capture-protection', (_, enabled) => {
  hideFromCapture = !!enabled;
  applyCaptureProtection(editor, hideFromCapture);
  applyCaptureProtection(overlay, hideFromCapture);
});
ipcMain.on('toggle-collapse', () => toggleOverlayCollapse());
ipcMain.on('drag-start', () => {
  if (!overlay || overlay.isDestroyed() || !overlayCfg) return;
  const c = screen.getCursorScreenPoint();
  const b = overlay.getBounds();
  const w = overlayState.collapsed ? PILL_SIZE : overlayCfg.width;
  const h = overlayState.collapsed ? PILL_SIZE : overlayCfg.height;
  overlayState.drag = { cursorX: c.x, cursorY: c.y, winX: b.x, winY: b.y, w, h };
});
ipcMain.on('drag-move', () => {
  if (!overlay || overlay.isDestroyed() || !overlayState.drag) return;
  const c = screen.getCursorScreenPoint();
  const d = overlayState.drag;
  const rawX = d.winX + (c.x - d.cursorX);
  const rawY = d.winY + (c.y - d.cursorY);
  if (overlayState.collapsed && (Math.abs(c.x - d.cursorX) > 2 || Math.abs(c.y - d.cursorY) > 2)) {
    overlayState.movedWhileCollapsed = true;
  }
  const res = detectCornerAndClamp(rawX, rawY, d.w, d.h);
  const prevCorner = overlayState.corner;
  overlayState.corner = res.corner;
  overlay.setBounds({ x: res.x, y: res.y, width: d.w, height: d.h });
  if (res.corner !== prevCorner) sendOverlayState(!!res.corner);
});
ipcMain.on('drag-end', () => { overlayState.drag = null; });
ipcMain.on('close-overlay', () => overlay && overlay.close());
ipcMain.on('open-settings', () => { if (editor) { editor.restore(); editor.show(); applyCaptureProtection(editor, hideFromCapture); } });
app.on('will-quit', () => { globalShortcut.unregisterAll(); if (server) server.close(); });
app.on('window-all-closed', () => app.quit());
