// BNET PC — pontes do site com o programa.
// 1) Popup externo da chamada (janelinha always-on-top).
// 2) Rodar YouTube de Verdade: aba nativa com youtube.com dentro
//    da janela da BNET (BrowserView), com estado do vídeo pro
//    cinema sincronizar a galera. Só o site da BNET fala com isto.
const { contextBridge, ipcRenderer } = require('electron');

let actionCb = null;
ipcRenderer.on('bnet-popup-action', (_e, action) => {
  if (actionCb) { try { actionCb(action); } catch (err) {} }
});

contextBridge.exposeInMainWorld('__bnetNativePopup', {
  kind: 'desktop',
  show: (state) => ipcRenderer.invoke('bnet-popup-show', state || {}),
  update: (state) => ipcRenderer.send('bnet-popup-update', state || {}),
  hide: () => ipcRenderer.send('bnet-popup-hide'),
  onAction: (cb) => { actionCb = cb; }
});

let youtubeStateCb = null;
ipcRenderer.on('bnet-youtube-state', (_e, state) => {
  if (youtubeStateCb) { try { youtubeStateCb(state || {}); } catch (err) {} }
});

contextBridge.exposeInMainWorld('__bnetYouTubeReal', {
  kind: 'desktop',
  open: (bounds) => ipcRenderer.invoke('bnet-youtube-open', bounds || {}),
  close: () => ipcRenderer.send('bnet-youtube-close'),
  setBounds: (bounds) => ipcRenderer.send('bnet-youtube-bounds', bounds || {}),
  back: () => ipcRenderer.send('bnet-youtube-nav', 'back'),
  forward: () => ipcRenderer.send('bnet-youtube-nav', 'forward'),
  reload: () => ipcRenderer.send('bnet-youtube-nav', 'reload'),
  home: () => ipcRenderer.send('bnet-youtube-nav', 'home'),
  control: (action) => ipcRenderer.send('bnet-youtube-control', String(action || '')),
  onState: (cb) => { youtubeStateCb = cb; }
});
