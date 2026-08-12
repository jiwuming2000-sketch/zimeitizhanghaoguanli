'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('accountManager', {
  listPlatforms: () => ipcRenderer.invoke('platforms:list'),
  listAccounts: () => ipcRenderer.invoke('accounts:list'),
  createAccount: (input) => ipcRenderer.invoke('accounts:create', input),
  openAccount: (accountId) => ipcRenderer.invoke('accounts:open', accountId),
  checkAccount: (accountId) => ipcRenderer.invoke('accounts:check', accountId),
  checkAllAccounts: () => ipcRenderer.invoke('accounts:check-all'),
  removeAccount: (accountId) => ipcRenderer.invoke('accounts:remove', accountId),
  reorderAccount: (accountId, action) => ipcRenderer.invoke('accounts:reorder', accountId, action),
  showEmbeddedAccount: (accountId, bounds) => ipcRenderer.invoke('embedded:show', accountId, bounds),
  updateEmbeddedBounds: (bounds) => ipcRenderer.invoke('embedded:bounds', bounds),
  setEmbeddedVisible: (visible) => ipcRenderer.invoke('embedded:visible', visible),
  navigateEmbedded: (action) => ipcRenderer.invoke('embedded:navigate', action),
  closeEmbeddedAccount: (accountId) => ipcRenderer.invoke('embedded:close', accountId),
  onAccountsChanged: (callback) => {
    const handler = (_event, accounts) => callback(accounts);
    ipcRenderer.on('accounts:changed', handler);
    return () => ipcRenderer.removeListener('accounts:changed', handler);
  },
  onNotice: (callback) => {
    const handler = (_event, notice) => callback(notice);
    ipcRenderer.on('app:notice', handler);
    return () => ipcRenderer.removeListener('app:notice', handler);
  },
  onEmbeddedState: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('embedded:state', handler);
    return () => ipcRenderer.removeListener('embedded:state', handler);
  }
});
