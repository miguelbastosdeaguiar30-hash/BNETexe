// BNET — aplicativo desktop (Electron)
// Compartilhar é inevitável. 🐆
const { app, BrowserWindow, BrowserView, Menu, Tray, Notification, shell, session, desktopCapturer, dialog, net, ipcMain, screen } = require('electron');
const path = require('path');

let mainWindow = null;
let tray = null;
let quitting = false;
let trayHintShown = false;

// Só uma cópia do app aberta por vez (igual Discord)
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#1e1f22',
    title: 'BNET — Compartilhar é inevitável',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  loadSite();

  // F5 / Ctrl+R: recarrega buscando a versão mais nova (sem cache)
  mainWindow.webContents.on('before-input-event', (event, input) => {
    const reload = input.type === 'keyDown' && (input.key === 'F5' || ((input.control || input.meta) && input.key.toLowerCase() === 'r'));
    if (reload) { event.preventDefault(); loadSite(); }
  });

  // Links externos (http/https) abrem no navegador padrão, não dentro do app
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    // Popup do login Google/Firebase abre dentro do app
    if (url.includes('firebaseapp.com') || url.includes('accounts.google.com')) {
      return { action: 'allow' };
    }
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    // A BNET é um arquivo local; navegação pra fora vai pro navegador.
    // (Login com Google usa popup e continua funcionando.)
    const allowed = url.startsWith('file://')
      || url.startsWith('https://miguelbastosdeaguiar30-hash.github.io/')
      || url.includes('firebaseapp.com')
      || url.includes('accounts.google.com');
    if (!allowed) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  // Fechar a janela manda pra bandeja do Windows (igual Discord):
  // o programa continua rodando e avisando mensagem/ligação.
  // Sair de verdade é pelo menu da bandeja (botão direito -> Sair).
  // Push com o programa totalmente fechado não existe no Electron
  // (sem serviço de push do Google); a bandeja é o caminho honesto.
  mainWindow.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    mainWindow.hide();
    if (!trayHintShown && Notification.isSupported()) {
      trayHintShown = true;
      new Notification({
        title: 'BNET continua na bandeja 🐆',
        body: 'Ela segue avisando mensagem e ligação. Pra sair de verdade, botão direito no ícone da bandeja → Sair.'
      }).show();
    }
  });
  mainWindow.on('closed', () => { closeYouTubeView(); mainWindow = null; if (popupWindow && !popupWindow.isDestroyed()) { popupClosing = true; popupWindow.close(); } });
}

const SITE_URL = 'https://miguelbastosdeaguiar30-hash.github.io/BNET/';
let snoozeUpdateCheckUntil = 0;

// Carrega a BNET do site oficial: assim o login com Google funciona
// (arquivo local file:// é recusado pelo Firebase) e o conteúdo
// está sempre atualizado. Sem internet, cai pra cópia local.
// Cache limpo + endereço com carimbo: o GitHub Pages manda
// Cache-Control de 10 min e o app aberto nunca recarregava sozinho,
// então ele podia ficar preso numa versão velha do site.
function loadSite() {
  if (!mainWindow) return;
  session.defaultSession.clearCache().finally(() => {
    if (!mainWindow) return;
    mainWindow.loadURL(SITE_URL + '?t=' + Date.now(), {
      extraHeaders: 'pragma: no-cache\ncache-control: no-cache\n'
    }).catch(() => {
      if (mainWindow) mainWindow.loadFile(path.join(__dirname, 'index.html'));
    });
  });
}

// Com o app aberto, confere de tempos em tempos se saiu versão nova
// do site e oferece recarregar (sem derrubar quem está em chamada).
async function checkSiteUpdate() {
  if (!mainWindow || Date.now() < snoozeUpdateCheckUntil) return;
  try {
    const current = await mainWindow.webContents.executeJavaScript(
      "document.querySelector('meta[name=\"bnet-version\"]')?.content || ''", true);
    if (!current) return;
    const res = await net.fetch(SITE_URL + '?t=' + Date.now(), { cache: 'no-store' });
    const html = await res.text();
    const latest = (html.match(/name="bnet-version" content="([^"]+)"/) || [])[1];
    if (!latest || latest === current) return;
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: 'BNET atualizada! 🐆',
      message: `Saiu a versão ${latest} da BNET (você está na ${current}).`,
      detail: 'Recarregar agora pra usar a versão nova? Se estiver em chamada, escolha Depois.',
      buttons: ['Recarregar agora', 'Depois'],
      defaultId: 0,
      cancelId: 1
    });
    if (response === 0) loadSite();
    else snoozeUpdateCheckUntil = Date.now() + 60 * 60 * 1000;
  } catch (e) { /* sem internet: tenta no próximo ciclo */ }
}

// Permissões: câmera, microfone e compartilhar tela liberados pra BNET
function setupPermissions() {
  const ses = session.defaultSession;

  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    const allowed = ['media', 'display-capture', 'notifications', 'fullscreen'];
    callback(allowed.includes(permission));
  });
  ses.setPermissionCheckHandler((webContents, permission) => {
    const allowed = ['media', 'display-capture', 'notifications', 'fullscreen'];
    return allowed.includes(permission);
  });

  // Compartilhar tela igual Discord: o sistema mostra as telas/janelas pra escolher.
  // No Windows, o seletor nativo é usado quando disponível.
  ses.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 320, height: 180 }
      });
      if (!sources.length) {
        callback({});
        return;
      }
      // Se houver seletor nativo do sistema, ele cuida da escolha.
      // Aqui escolhemos a tela principal como padrão seguro;
      // a página pode pedir de novo se o usuário quiser outra fonte.
      const screen = sources.find(s => s.id.startsWith('screen:')) || sources[0];
      callback({ video: screen, audio: 'loopback' });
    } catch (err) {
      console.error('Erro ao capturar tela:', err);
      callback({});
    }
  }, { useSystemPicker: true });
}

// Updates automáticos via GitHub Releases (electron-updater)
function setupAutoUpdate() {
  // Só checa update na versão instalada (não no "npm start" de teste)
  if (!app.isPackaged) return;
  let autoUpdater;
  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch (e) {
    console.error('electron-updater não encontrado:', e);
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-available', (info) => {
    console.log('Update disponível:', info.version);
  });
  autoUpdater.on('update-downloaded', (info) => {
    if (!mainWindow) return;
    dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: 'BNET atualizada! 🐆',
      message: `A versão ${info.version} da BNET foi baixada.`,
      detail: 'Reiniciar agora pra usar a versão nova? Se não, ela instala sozinha quando você fechar o app.',
      buttons: ['Reiniciar agora', 'Depois'],
      defaultId: 0,
      cancelId: 1
    }).then(({ response }) => {
      if (response === 0) autoUpdater.quitAndInstall();
    });
  });
  autoUpdater.on('error', (err) => {
    // Sem internet ou sem release nova: só registra, não incomoda o usuário
    console.error('Erro no update:', err == null ? 'desconhecido' : (err.stack || err).toString());
  });

  autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  // Checa de novo a cada 4 horas com o app aberto
  setInterval(() => {
    autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  }, 4 * 60 * 60 * 1000);
}


// ===== Popup externo da chamada (sai da janela do app) =====
// Janelinha always-on-top com a grade quadrada da chamada (quadro
// composto que o site manda 5x/s: ate 6 pessoas, video/avatar,
// contorno verde falando). Arrasta pra onde quiser, clica pra voltar
// pra BNET, x fecha sem sair da chamada.
let popupWindow = null;
let popupClosing = false;
const POPUP_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box} body{margin:0;background:#1e1f22;color:#f2f3f5;
  font-family:system-ui,sans-serif;padding:9px;-webkit-app-region:drag;user-select:none}
  #title{font-weight:800;font-size:13px;margin:0 2px 7px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #frame{width:100%;aspect-ratio:1/1;display:block;border-radius:12px;background:#111214;cursor:pointer;-webkit-app-region:no-drag}
  .row{display:flex;gap:6px;justify-content:center;margin-top:8px}
  button{width:40px;height:40px;border-radius:50%;border:0;background:#383a40;color:#fff;
  font-size:17px;cursor:pointer;-webkit-app-region:no-drag}
  button:hover{filter:brightness(1.2)} button.hang{background:#e03131}
  </style></head><body>
  <div id="title">BNET</div><img id="frame" alt="Chamada">
  <div class="row"><button id="mute" title="Mutar/desmutar">🎤</button>
  <button id="hang" class="hang" title="Sair da chamada">📞</button>
  <button id="close" title="Fechar popup (continua na chamada)">×</button></div>
  <script>
    const { ipcRenderer } = require('electron');
    ipcRenderer.on('state', (_e, st) => {
      if (st.frame) document.getElementById('frame').src = st.frame;
      if (st.title) document.getElementById('title').textContent = st.title;
      document.getElementById('mute').textContent = st.muted ? '🔇' : '🎤';
    });
    document.getElementById('frame').onclick = () => ipcRenderer.send('bnet-popup-action-from-popup', 'open');
    document.getElementById('mute').onclick = () => ipcRenderer.send('bnet-popup-action-from-popup', 'mute');
    document.getElementById('hang').onclick = () => ipcRenderer.send('bnet-popup-action-from-popup', 'hang');
    document.getElementById('close').onclick = () => ipcRenderer.send('bnet-popup-action-from-popup', 'close');
  </script></body></html>`;

function sendPopupState(state) {
  if (popupWindow && !popupWindow.isDestroyed()) {
    popupWindow.webContents.send('state', state || {});
  }
}
function createPopupWindow() {
  const area = screen.getPrimaryDisplay().workArea;
  popupWindow = new BrowserWindow({
    width: 300, height: 372,
    x: area.x + area.width - 316, y: area.y + area.height - 388,
    frame: false, resizable: false, skipTaskbar: true,
    alwaysOnTop: true, backgroundColor: '#1e1f22',
    title: 'BNET — chamada',
    webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false }
  });
  popupWindow.setAlwaysOnTop(true, 'screen-saver');
  popupWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(POPUP_HTML));
  popupWindow.on('closed', () => {
    popupWindow = null;
    if (!popupClosing && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('bnet-popup-action', 'closed');
    }
    popupClosing = false;
  });
}
function setupPopupIpc() {
  ipcMain.handle('bnet-popup-show', (_e, state) => {
    if (!popupWindow || popupWindow.isDestroyed()) createPopupWindow();
    popupWindow.showInactive();
    const send = () => sendPopupState(state);
    if (popupWindow.webContents.isLoading()) popupWindow.webContents.once('did-finish-load', send);
    else send();
    return { ok: true };
  });
  ipcMain.on('bnet-popup-update', (_e, state) => sendPopupState(state));
  ipcMain.on('bnet-popup-hide', () => {
    if (popupWindow && !popupWindow.isDestroyed()) { popupClosing = true; popupWindow.close(); }
  });
  ipcMain.on('bnet-popup-action-from-popup', (_e, action) => {
    if (action === 'close' && popupWindow && !popupWindow.isDestroyed()) {
      popupClosing = true; popupWindow.close();
    }
    if (action === 'open' && mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show(); mainWindow.focus();
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('bnet-popup-action', action);
    }
  });
}


// ===== Rodar YouTube de Verdade (aba nativa no cinema) =====
// youtube.com manda X-Frame-Options SAMEORIGIN: nenhum site embute
// a pagina dele num iframe. No programa de PC, uma BrowserView
// nativa abre o site de verdade DENTRO da janela da BNET, na area
// que o site reserva pra aba. O programa observa URL/titulo e o
// <video> da pagina (tempo/pausa/anuncio) e avisa o site, que
// sincroniza o cinema da galera pelo player oficial. So o host
// navega/pausa aqui; espectador nao tem controle nenhum.
let youtubeView = null;
let youtubeBounds = null;
let youtubePollTimer = null;
let youtubeLastStateJson = '';
let youtubeAttached = false;

function youtubeSenderOk(event) {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (!event || event.sender !== mainWindow.webContents) return false;
  const url = event.senderFrame && event.senderFrame.url
    ? event.senderFrame.url : mainWindow.webContents.getURL();
  return url.startsWith('file://')
    || url.startsWith('https://miguelbastosdeaguiar30-hash.github.io/');
}
function youtubeCleanBounds(bounds) {
  if (!bounds || typeof bounds !== 'object') return null;
  const content = mainWindow && !mainWindow.isDestroyed()
    ? mainWindow.getContentBounds() : { width: 1280, height: 800 };
  const x = Math.max(0, Math.min(content.width, Math.round(Number(bounds.x) || 0)));
  const y = Math.max(0, Math.min(content.height, Math.round(Number(bounds.y) || 0)));
  const width = Math.max(0, Math.min(content.width - x, Math.round(Number(bounds.width) || 0)));
  const height = Math.max(0, Math.min(content.height - y, Math.round(Number(bounds.height) || 0)));
  if (width < 40 || height < 40) return null;
  return { x, y, width, height };
}
function youtubeUrlAllowed(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    return /(^|\.)youtube\.com$/i.test(u.hostname)
      || /(^|\.)youtube-nocookie\.com$/i.test(u.hostname)
      || u.hostname === 'youtu.be'
      || u.hostname === 'accounts.google.com'
      || u.hostname === 'consent.youtube.com'
      || u.hostname === 'consent.google.com';
  } catch (e) { return false; }
}
function youtubeVideoIdFromUrl(url) {
  try {
    const u = new URL(url);
    if (u.hostname === 'youtu.be') {
      const id = u.pathname.split('/').filter(Boolean)[0] || '';
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : '';
    }
    const v = u.searchParams.get('v') || '';
    if (/^[A-Za-z0-9_-]{11}$/.test(v)) return v;
    const parts = u.pathname.split('/').filter(Boolean);
    if (['shorts', 'live', 'embed', 'v'].includes(parts[0]) &&
        /^[A-Za-z0-9_-]{11}$/.test(parts[1] || '')) return parts[1];
  } catch (e) {}
  return '';
}
function sendYouTubeState(extra) {
  if (!mainWindow || mainWindow.isDestroyed() || !youtubeView) return;
  const wc = youtubeView.webContents;
  const url = wc.getURL() || 'https://www.youtube.com/';
  const state = Object.assign({
    url,
    title: wc.getTitle() || '',
    videoId: youtubeVideoIdFromUrl(url),
    canGoBack: wc.navigationHistory ? wc.navigationHistory.canGoBack() : wc.canGoBack(),
    canGoForward: wc.navigationHistory ? wc.navigationHistory.canGoForward() : wc.canGoForward(),
    loading: wc.isLoading()
  }, extra || {});
  const json = JSON.stringify(state);
  if (json === youtubeLastStateJson) return;
  youtubeLastStateJson = json;
  mainWindow.webContents.send('bnet-youtube-state', state);
}
async function pollYouTubeState() {
  if (!youtubeView || youtubeView.webContents.isDestroyed()) return;
  const wc = youtubeView.webContents;
  let media = {};
  try {
    media = await wc.executeJavaScript(`(() => {
      const v = document.querySelector('video');
      const player = document.querySelector('#movie_player, .html5-video-player');
      const ad = !!(player && player.classList && player.classList.contains('ad-showing'));
      return {
        title: document.title || '',
        positionSec: v && isFinite(v.currentTime) ? v.currentTime : 0,
        durationSec: v && isFinite(v.duration) ? v.duration : 0,
        paused: v ? !!v.paused : true,
        ended: v ? !!v.ended : false,
        ad
      };
    })()`, true);
  } catch (e) { /* pagina trocando: proximo poll pega */ }
  sendYouTubeState(media || {});
}
function attachYouTubeView() {
  if (!mainWindow || mainWindow.isDestroyed() || !youtubeView) return;
  if (youtubeAttached) {
    if (youtubeBounds) youtubeView.setBounds(youtubeBounds);
    return;
  }
  try {
    if (mainWindow.contentView && typeof mainWindow.contentView.addChildView === 'function') {
      mainWindow.contentView.addChildView(youtubeView);
    } else {
      mainWindow.setBrowserView(youtubeView);
    }
  } catch (e) {
    try { mainWindow.setBrowserView(youtubeView); } catch (err) {}
  }
  youtubeAttached = true;
  if (youtubeBounds) youtubeView.setBounds(youtubeBounds);
}
function detachYouTubeView() {
  if (!mainWindow || mainWindow.isDestroyed() || !youtubeView) return;
  try {
    if (mainWindow.contentView && typeof mainWindow.contentView.removeChildView === 'function') {
      mainWindow.contentView.removeChildView(youtubeView);
    } else if (mainWindow.getBrowserView && mainWindow.getBrowserView() === youtubeView) {
      mainWindow.setBrowserView(null);
    }
  } catch (e) {}
  youtubeAttached = false;
}
function closeYouTubeView() {
  clearInterval(youtubePollTimer);
  youtubePollTimer = null;
  youtubeLastStateJson = '';
  if (!youtubeView) return;
  const view = youtubeView;
  detachYouTubeView();
  youtubeView = null;
  try {
    if (view.webContents && !view.webContents.isDestroyed()) {
      if (typeof view.webContents.close === 'function') view.webContents.close();
      else if (typeof view.webContents.destroy === 'function') view.webContents.destroy();
    }
  } catch (e) {}
}
function createYouTubeView() {
  youtubeView = new BrowserView({
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      partition: 'persist:bnet-youtube'
    }
  });
  const wc = youtubeView.webContents;
  wc.setWindowOpenHandler(({ url }) => {
    if (youtubeUrlAllowed(url)) {
      wc.loadURL(url).catch(() => {});
    } else if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  wc.on('will-navigate', (event, url) => {
    if (youtubeUrlAllowed(url)) return;
    event.preventDefault();
    if (url.startsWith('http://') || url.startsWith('https://')) shell.openExternal(url);
  });
  ['did-navigate', 'did-navigate-in-page', 'did-finish-load', 'page-title-updated']
    .forEach((name) => wc.on(name, () => { sendYouTubeState(); pollYouTubeState(); }));
  wc.on('did-start-loading', () => sendYouTubeState());
  wc.on('did-stop-loading', () => { sendYouTubeState(); pollYouTubeState(); });
}
function setupYouTubeIpc() {
  ipcMain.handle('bnet-youtube-open', async (event, bounds) => {
    if (!youtubeSenderOk(event) || !mainWindow || mainWindow.isDestroyed()) {
      return { ok: false };
    }
    youtubeBounds = youtubeCleanBounds(bounds) || youtubeBounds;
    if (!youtubeView) createYouTubeView();
    attachYouTubeView();
    const wc = youtubeView.webContents;
    const current = wc.getURL() || '';
    if (!youtubeUrlAllowed(current)) {
      await wc.loadURL('https://www.youtube.com/').catch(() => {});
    }
    clearInterval(youtubePollTimer);
    youtubePollTimer = setInterval(pollYouTubeState, 1000);
    sendYouTubeState();
    pollYouTubeState();
    return { ok: true };
  });
  ipcMain.on('bnet-youtube-close', (event) => {
    if (youtubeSenderOk(event)) closeYouTubeView();
  });
  ipcMain.on('bnet-youtube-bounds', (event, bounds) => {
    if (!youtubeSenderOk(event) || !youtubeView) return;
    const clean = youtubeCleanBounds(bounds);
    if (!clean) return;
    youtubeBounds = clean;
    youtubeView.setBounds(clean);
  });
  ipcMain.on('bnet-youtube-nav', (event, action) => {
    if (!youtubeSenderOk(event) || !youtubeView) return;
    const wc = youtubeView.webContents;
    const nav = wc.navigationHistory || wc;
    if (action === 'back' && nav.canGoBack()) nav.goBack();
    else if (action === 'forward' && nav.canGoForward()) nav.goForward();
    else if (action === 'reload') wc.reload();
    else if (action === 'home') wc.loadURL('https://www.youtube.com/').catch(() => {});
  });
  ipcMain.on('bnet-youtube-control', (event, action) => {
    if (!youtubeSenderOk(event) || !youtubeView) return;
    const script = action === 'pause'
      ? "(() => { const v = document.querySelector('video'); if (v) v.pause(); })()"
      : action === 'play'
        ? "(() => { const v = document.querySelector('video'); if (v) v.play().catch(() => {}); })()"
        : '';
    if (script) youtubeView.webContents.executeJavaScript(script, true).catch(() => {});
    setTimeout(pollYouTubeState, 250);
  });
}

function setupTray() {
  try {
    tray = new Tray(path.join(__dirname, 'build', 'icon.png'));
  } catch (e) { console.error('Bandeja indisponível:', e); return; }
  tray.setToolTip('BNET — Compartilhar é inevitável');
  const showApp = () => {
    if (!mainWindow) { createWindow(); return; }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  };
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir a BNET', click: showApp },
    { type: 'separator' },
    { label: 'Sair da BNET', click: () => { quitting = true; app.quit(); } }
  ]));
  tray.on('click', showApp);
  tray.on('double-click', showApp);
}

app.whenReady().then(() => {
  // Notificação nativa do Windows precisa do appId registrado
  if (process.platform === 'win32') app.setAppUserModelId('com.miguelbastos.bnet');
  setupTray();
  setupPopupIpc();
  setupYouTubeIpc();
  // Menu mínimo (sem barra de menu feia no Windows)
  Menu.setApplicationMenu(null);
  setupPermissions();
  createWindow();
  setupAutoUpdate();
  setInterval(checkSiteUpdate, 10 * 60 * 1000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => { quitting = true; closeYouTubeView(); });
app.on('window-all-closed', () => {
  // Com a bandeja ativa, fechar a janela não encerra o programa.
  if (!tray && process.platform !== 'darwin') app.quit();
});
