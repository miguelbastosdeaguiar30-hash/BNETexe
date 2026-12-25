// BNET PC — ponte do popup externo da chamada.
// Expõe pro site (e só pra ele) o controle da janelinha que fica
// por cima dos outros programas (always-on-top).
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
