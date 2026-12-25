// BNET — aplicativo desktop (Electron)
// Compartilhar é inevitável. 🐆
const { app, BrowserWindow, Menu, Tray, Notification, shell, session, desktopCapturer, dialog, net, ipcMain, screen } = require('electron');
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
  mainWindow.on('closed', () => { mainWindow = null; if (popupWindow && !popupWindow.isDestroyed()) { popupClosing = true; popupWindow.close(); } });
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

app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => {
  // Com a bandeja ativa, fechar a janela não encerra o programa.
  if (!tray && process.platform !== 'darwin') app.quit();
});
