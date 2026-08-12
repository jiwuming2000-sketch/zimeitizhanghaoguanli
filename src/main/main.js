'use strict';

const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');
const { AccountStore } = require('./account-store');
const { EmbeddedViewManager } = require('./embedded-view-manager');
const { listPlatforms } = require('./platforms');
const { SessionManager } = require('./session-manager');

let mainWindow = null;
let store = null;
let sessionManager = null;
let embeddedViewManager = null;

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function broadcastAccounts() {
  if (store) sendToRenderer('accounts:changed', store.list());
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: '自媒体账号管家',
    backgroundColor: '#f4f6f8',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true
    }
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow.webContents.getURL()) event.preventDefault();
  });
  mainWindow.on('closed', () => {
    if (embeddedViewManager) embeddedViewManager.closeAll();
    mainWindow = null;
  });
}

function registerIpcHandlers() {
  ipcMain.handle('platforms:list', () => listPlatforms());
  ipcMain.handle('accounts:list', () => store.list());
  ipcMain.handle('accounts:create', async (_event, input) => {
    const account = await store.create({
      platformId: input && input.platformId,
      label: input && input.label,
      customUrl: input && input.customUrl
    });
    broadcastAccounts();
    try {
      await sessionManager.open(account.id);
    } catch (error) {
      await sessionManager.remove(account.id);
      throw error;
    }
    return store.get(account.id);
  });
  ipcMain.handle('accounts:open', (_event, accountId) => sessionManager.open(accountId));
  ipcMain.handle('accounts:check', (_event, accountId) => sessionManager.check(accountId));
  ipcMain.handle('accounts:check-all', () => sessionManager.checkAll());
  ipcMain.handle('accounts:remove', async (_event, accountId) => {
    embeddedViewManager.close(accountId);
    return sessionManager.remove(accountId);
  });
  ipcMain.handle('accounts:reorder', async (_event, accountId, action) => {
    const changed = await store.reorder(accountId, action);
    if (changed) broadcastAccounts();
    return changed;
  });
  ipcMain.handle('embedded:show', (_event, accountId, bounds) =>
    embeddedViewManager.show(accountId, bounds)
  );
  ipcMain.handle('embedded:bounds', (_event, bounds) => embeddedViewManager.setBounds(bounds));
  ipcMain.handle('embedded:visible', (_event, visible) =>
    embeddedViewManager.setVisible(visible)
  );
  ipcMain.handle('embedded:navigate', (_event, action) => embeddedViewManager.navigate(action));
  ipcMain.handle('embedded:close', (_event, accountId) => embeddedViewManager.close(accountId));
}

app.whenReady().then(async () => {
  app.setAppUserModelId('com.local.media-account-manager');
  store = new AccountStore(path.join(app.getPath('userData'), 'accounts.json'));
  await store.load();
  sessionManager = new SessionManager({
    store,
    getParentWindow: () => mainWindow,
    onAccountsChanged: broadcastAccounts,
    onNotice: (notice) => sendToRenderer('app:notice', notice)
  });
  await sessionManager.discardPendingAccounts();
  embeddedViewManager = new EmbeddedViewManager({
    store,
    getMainWindow: () => mainWindow,
    onAccountsChanged: broadcastAccounts,
    onStateChanged: (state) => sendToRenderer('embedded:state', state),
    onNotice: (notice) => sendToRenderer('app:notice', notice)
  });
  registerIpcHandlers();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('before-quit', () => {
  if (sessionManager) sessionManager.closeAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
