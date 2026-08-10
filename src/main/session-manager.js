'use strict';

const { BrowserWindow, session, shell } = require('electron');
const { detectAuthenticated, getPlatform, isAllowedPlatformUrl } = require('./platforms');

class SessionManager {
  constructor({ store, getParentWindow, onAccountsChanged, onNotice }) {
    this.store = store;
    this.getParentWindow = getParentWindow;
    this.onAccountsChanged = onAccountsChanged;
    this.onNotice = onNotice;
    this.windows = new Map();
    this.checkTimers = new Map();
  }

  async open(accountId) {
    const account = this.store.get(accountId);
    if (!account) throw new Error('账号不存在');

    const existing = this.windows.get(accountId);
    if (existing && !existing.window.isDestroyed()) {
      existing.window.show();
      existing.window.focus();
      return { opened: false, account };
    }

    const platform = getPlatform(account.platformId);
    const mode = account.status === 'connected' ? 'manage' : 'login';
    const partitionSession = session.fromPartition(account.sessionPartition, { cache: true });
    this.#lockDownPermissions(partitionSession);

    const parentWindow = this.getParentWindow ? this.getParentWindow() : null;
    const hasParent = Boolean(parentWindow && !parentWindow.isDestroyed());
    const [parentWidth, parentHeight] = hasParent
      ? parentWindow.getContentSize()
      : [1180, 820];

    const loginWindow = new BrowserWindow({
      width: Math.max(820, Math.min(1360, Math.round(parentWidth * 0.9))),
      height: Math.max(580, Math.min(840, Math.round(parentHeight * 0.8))),
      minWidth: 820,
      minHeight: 580,
      parent: hasParent ? parentWindow : undefined,
      modal: hasParent,
      title: `${platform.name} · ${mode === 'login' ? '请完成登录' : '创作中心'}`,
      autoHideMenuBar: true,
      backgroundColor: '#f6f7fb',
      webPreferences: {
        partition: account.sessionPartition,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true
      }
    });

    loginWindow.setMenuBarVisibility(false);
    loginWindow.webContents.setUserAgent(this.#browserUserAgent());
    this.windows.set(accountId, { window: loginWindow, mode });
    this.#bindWindow(account, platform, loginWindow, partitionSession);

    const targetUrl = mode === 'manage' ? platform.homeUrl : platform.loginUrl;
    void loginWindow.loadURL(targetUrl).catch((error) => {
      // Electron reports ERR_ABORTED when an official login redirect replaces
      // the original navigation. did-fail-load handles real failures separately.
      if (/ERR_ABORTED\s*\(-3\)/i.test(error.message || '')) return;
      return this.#recordLoadFailure(
        accountId,
        loginWindow,
        targetUrl,
        error.message || '页面加载失败'
      );
    });
    return { opened: true, account: this.store.get(accountId) };
  }

  async check(accountId) {
    const account = this.store.get(accountId);
    if (!account) throw new Error('账号不存在');

    const entry = this.windows.get(accountId);
    if (!entry || entry.window.isDestroyed()) {
      await this.open(accountId);
      return {
        authenticated: false,
        openedWindow: true,
        needsUserLogin: account.status !== 'connected',
        account: this.store.get(accountId)
      };
    }

    const authenticated = await this.#detectAndUpdate(accountId, entry.window, entry.mode);
    return {
      authenticated,
      openedWindow: false,
      needsUserLogin: !authenticated,
      account: this.store.get(accountId)
    };
  }

  async remove(accountId) {
    const account = this.store.get(accountId);
    if (!account) return false;

    this.#clearCheckTimer(accountId);
    const entry = this.windows.get(accountId);
    if (entry && !entry.window.isDestroyed()) entry.window.close();
    this.windows.delete(accountId);

    const partitionSession = session.fromPartition(account.sessionPartition);
    await partitionSession.clearStorageData();
    await partitionSession.clearCache();
    const removed = await this.store.remove(accountId);
    this.onAccountsChanged();
    return removed;
  }

  closeAll() {
    for (const { window } of this.windows.values()) {
      if (!window.isDestroyed()) window.close();
    }
    this.windows.clear();
    for (const accountId of this.checkTimers.keys()) this.#clearCheckTimer(accountId);
  }

  #bindWindow(account, platform, loginWindow, partitionSession) {
    const accountId = account.id;
    const scheduleCheck = () => {
      this.#clearCheckTimer(accountId);
      const timer = setTimeout(async () => {
        const entry = this.windows.get(accountId);
        if (!entry || entry.window.isDestroyed()) return;
        try {
          await this.#detectAndUpdate(accountId, entry.window, entry.mode);
        } catch (error) {
          this.onNotice({ type: 'error', message: `登录状态检查失败：${error.message}` });
        }
      }, 900);
      this.checkTimers.set(accountId, timer);
    };

    loginWindow.webContents.on('did-navigate-in-page', scheduleCheck);
    loginWindow.webContents.on('did-stop-loading', scheduleCheck);
    loginWindow.webContents.on(
      'did-fail-load',
      (_event, errorCode, errorDescription, validatedUrl, isMainFrame) => {
        if (!isMainFrame || errorCode === -3 || !this.store.get(accountId)) return;
        void this.#recordLoadFailure(
          accountId,
          loginWindow,
          validatedUrl || '',
          errorDescription || '页面加载失败'
        );
      }
    );

    loginWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (isAllowedPlatformUrl(account.platformId, url)) return { action: 'allow' };
      if (/^https?:/i.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });

    loginWindow.webContents.on('will-navigate', (event, url) => {
      if (isAllowedPlatformUrl(account.platformId, url)) return;
      event.preventDefault();
      if (/^https?:/i.test(url)) void shell.openExternal(url);
    });

    const cookieChanged = scheduleCheck;
    partitionSession.cookies.on('changed', cookieChanged);

    loginWindow.on('closed', () => {
      this.#clearCheckTimer(accountId);
      this.windows.delete(accountId);
      partitionSession.cookies.removeListener('changed', cookieChanged);
    });
  }

  async #detectAndUpdate(accountId, loginWindow, mode) {
    const account = this.store.get(accountId);
    if (!account || loginWindow.isDestroyed()) return false;

    const rawUrl = loginWindow.webContents.getURL();
    const partitionSession = session.fromPartition(account.sessionPartition);
    const cookies = await partitionSession.cookies.get({});
    const authenticated = detectAuthenticated(account.platformId, rawUrl, cookies);
    const now = new Date().toISOString();

    if (authenticated) {
      const wasConnected = account.status === 'connected';
      await this.store.update(accountId, {
        status: 'connected',
        lastUrl: rawUrl,
        lastCheckedAt: now,
        errorMessage: ''
      });
      this.onAccountsChanged();

      if (mode === 'login') {
        const platform = getPlatform(account.platformId);
        loginWindow.setTitle(`${platform.name} · 登录成功，会话已保存`);
        if (!wasConnected) {
          this.onNotice({ type: 'success', message: `${platform.name}账号已连接，会话已独立保存` });
        }
        setTimeout(() => {
          if (!loginWindow.isDestroyed()) loginWindow.close();
        }, 1000);
      }
      return true;
    }

    const current = this.store.get(accountId);
    if (current.status === 'connected' && this.#isLoginPage(account.platformId, rawUrl)) {
      await this.store.update(accountId, {
        status: 'needs_login',
        lastUrl: rawUrl,
        lastCheckedAt: now,
        errorMessage: '平台会话已失效，请重新登录'
      });
      this.onAccountsChanged();
      this.onNotice({ type: 'warning', message: '平台会话已失效，请在打开的窗口中重新登录' });
    }
    return false;
  }

  #isLoginPage(platformId, rawUrl) {
    const platform = getPlatform(platformId);
    try {
      const url = new URL(rawUrl);
      return platform.loginPaths.some((pattern) => pattern.test(url.pathname));
    } catch {
      return false;
    }
  }

  #clearCheckTimer(accountId) {
    const timer = this.checkTimers.get(accountId);
    if (timer) clearTimeout(timer);
    this.checkTimers.delete(accountId);
  }

  async #recordLoadFailure(accountId, loginWindow, attemptedUrl, message) {
    // A normal cross-domain login redirect can abort the original navigation.
    // Give the replacement navigation time to settle before reporting an error.
    await new Promise((resolve) => setTimeout(resolve, 650));
    const account = this.store.get(accountId);
    if (!account || loginWindow.isDestroyed()) return;

    const currentUrl = loginWindow.webContents.getURL();
    const recoveredByOfficialRedirect =
      currentUrl &&
      currentUrl !== attemptedUrl &&
      isAllowedPlatformUrl(account.platformId, currentUrl);
    if (recoveredByOfficialRedirect) return;

    await this.store.update(accountId, {
      status: 'error',
      lastUrl: currentUrl || attemptedUrl,
      lastCheckedAt: new Date().toISOString(),
      errorMessage: message
    });
    this.onAccountsChanged();
  }

  #lockDownPermissions(partitionSession) {
    partitionSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
    partitionSession.setPermissionCheckHandler(() => false);
  }

  #browserUserAgent() {
    return [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      'AppleWebKit/537.36 (KHTML, like Gecko)',
      `Chrome/${process.versions.chrome} Safari/537.36`
    ].join(' ');
  }
}

module.exports = { SessionManager };
