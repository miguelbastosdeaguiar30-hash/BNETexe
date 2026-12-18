// BNET — aplicativo desktop (Electron)
// Compartilhar é inevitável. 🐆
const { app, BrowserWindow, Menu, shell, session, desktopCapturer, dialog } = require('electron');
const path = require('path');

let mainWindow = null;

// Só uma cópia do app aberta por vez (igual Discord)
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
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
      sandbox: true
    }
  });

  // Carrega a BNET do site oficial: assim o login com Google funciona
  // (arquivo local file:// é recusado pelo Firebase) e o conteúdo
  // está sempre atualizado. Sem internet, cai pra cópia local.
  // Sem cache: sempre pega a versão mais nova do site
  session.defaultSession.clearCache().finally(() => {
    mainWindow.loadURL('https://miguelbastosdeaguiar30-hash.github.io/BNET/', { extraHeaders: 'pragma: no-cache\n' }).catch(() => {
      mainWindow.loadFile(path.join(__dirname, 'index.html'));
    });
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

  mainWindow.on('closed', () => { mainWindow = null; });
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

app.whenReady().then(() => {
  // Menu mínimo (sem barra de menu feia no Windows)
  Menu.setApplicationMenu(null);
  setupPermissions();
  createWindow();
  setupAutoUpdate();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
