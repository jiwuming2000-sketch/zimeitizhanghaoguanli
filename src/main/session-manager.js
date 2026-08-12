'use strict';

const { BrowserWindow, dialog, session, shell } = require('electron');
const {
  detectAuthenticated,
  getAccountPlatform,
  hasAuthenticationCookie,
  isAllowedAccountUrl
} = require('./platforms');
const { refreshAccountProfile } = require('./profile-extractor');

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

    const platform = getAccountPlatform(account);
    if (!platform) throw new Error('平台配置无效');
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
    const discardIfUnfinished = account.status === 'pending';
    this.windows.set(accountId, {
      window: loginWindow,
      mode,
      allowClose: false,
      confirming: false
    });
    this.#bindWindow(account, platform, loginWindow, partitionSession, discardIfUnfinished);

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

  async checkAll() {
    const accounts = this.store.list().filter(({ status }) => status !== 'pending');
    const results = [];

    for (const account of accounts) {
      const platform = getAccountPlatform(account);
      if (!platform || platform.manualAuthentication || account.platformId === 'custom') {
        results.push({ accountId: account.id, result: 'unverified' });
        continue;
      }

      try {
        const partitionSession = session.fromPartition(account.sessionPartition, { cache: true });
        const storedCookies = await partitionSession.cookies.get({});
        const hasStoredLogin = hasAuthenticationCookie(account.platformId, storedCookies);
        const authenticated = hasStoredLogin
          ? await this.#probeOfficialBackend(account, platform)
          : false;
        const checkedAt = new Date().toISOString();
        await this.store.update(account.id, {
          status: authenticated ? 'connected' : 'needs_login',
          lastCheckedAt: checkedAt,
          errorMessage: authenticated ? '' : '后台未检测到有效登录会话，请重新登录'
        });
        results.push({ accountId: account.id, result: authenticated ? 'connected' : 'needs_login' });
      } catch (error) {
        await this.store.update(account.id, {
          lastCheckedAt: new Date().toISOString(),
          errorMessage: `后台检测失败：${error.message || '未知错误'}`
        });
        results.push({ accountId: account.id, result: 'error' });
      }
    }

    if (accounts.length > 0) this.onAccountsChanged();
    return {
      total: results.length,
      connected: results.filter(({ result }) => result === 'connected').length,
      needsLogin: results.filter(({ result }) => result === 'needs_login').length,
      unverified: results.filter(({ result }) => result === 'unverified').length,
      errors: results.filter(({ result }) => result === 'error').length,
      accounts: this.store.list()
    };
  }

  async remove(accountId) {
    const account = this.store.get(accountId);
    if (!account) return false;

    this.#clearCheckTimer(accountId);
    const entry = this.windows.get(accountId);
    if (entry && !entry.window.isDestroyed()) {
      entry.allowClose = true;
      entry.window.close();
    }
    this.windows.delete(accountId);

    const partitionSession = session.fromPartition(account.sessionPartition);
    await partitionSession.clearStorageData();
    await partitionSession.clearCache();
    const removed = await this.store.remove(accountId);
    this.onAccountsChanged();
    return removed;
  }

  async discardPendingAccounts() {
    const pendingAccounts = this.store.list().filter(({ status }) => status === 'pending');
    for (const account of pendingAccounts) {
      await this.store.remove(account.id);
      const partitionSession = session.fromPartition(account.sessionPartition);
      try {
        await partitionSession.clearStorageData();
        await partitionSession.clearCache();
      } catch (error) {
        this.onNotice({ type: 'warning', message: `未登录账号会话清理失败：${error.message}` });
      }
    }
    if (pendingAccounts.length > 0) this.onAccountsChanged();
    return pendingAccounts.length;
  }

  closeAll() {
    for (const entry of this.windows.values()) {
      const { window } = entry;
      entry.allowClose = true;
      if (!window.isDestroyed()) window.close();
    }
    this.windows.clear();
    for (const accountId of this.checkTimers.keys()) this.#clearCheckTimer(accountId);
  }

  #bindWindow(account, platform, loginWindow, partitionSession, discardIfUnfinished) {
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
      if (isAllowedAccountUrl(account, url)) return { action: 'allow' };
      if (/^https?:/i.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });

    loginWindow.webContents.on('will-navigate', (event, url) => {
      if (isAllowedAccountUrl(account, url)) return;
      event.preventDefault();
      if (/^https?:/i.test(url)) void shell.openExternal(url);
    });

    const cookieChanged = scheduleCheck;
    partitionSession.cookies.on('changed', cookieChanged);

    loginWindow.on('close', (event) => {
      const entry = this.windows.get(accountId);
      if (
        !platform.manualAuthentication ||
        !discardIfUnfinished ||
        !entry ||
        entry.allowClose
      ) {
        return;
      }
      event.preventDefault();
      if (entry.confirming) return;
      entry.confirming = true;
      void this.#confirmCustomLogin(accountId, platform, loginWindow);
    });

    loginWindow.on('closed', () => {
      this.#clearCheckTimer(accountId);
      this.windows.delete(accountId);
      partitionSession.cookies.removeListener('changed', cookieChanged);
      if (discardIfUnfinished) void this.#discardUnfinishedAccount(accountId, partitionSession);
    });
  }

  async #confirmCustomLogin(accountId, platform, loginWindow) {
    const entry = this.windows.get(accountId);
    if (!entry || loginWindow.isDestroyed()) return;
    try {
      const result = await dialog.showMessageBox(loginWindow, {
        type: 'question',
        title: '确认登录结果',
        message: `是否已完成${platform.name}登录？`,
        detail: '确认后账号会保存到左侧列表，并在右侧打开当前网站。',
        buttons: ['已完成登录', '尚未完成'],
        defaultId: 0,
        cancelId: 1,
        noLink: true
      });

      const currentEntry = this.windows.get(accountId);
      if (!currentEntry || loginWindow.isDestroyed()) return;
      if (result.response === 0) {
        const currentUrl = loginWindow.webContents.getURL();
        const pageTitle = loginWindow.webContents.getTitle().trim();
        await this.store.update(accountId, {
          status: 'connected',
          label: pageTitle || platform.name,
          lastUrl: isAllowedAccountUrl(this.store.get(accountId), currentUrl)
            ? currentUrl
            : platform.homeUrl,
          lastCheckedAt: new Date().toISOString(),
          errorMessage: ''
        });
        this.onAccountsChanged();
        this.onNotice({ type: 'success', message: `${pageTitle || platform.name}账号已保存` });
      }
      currentEntry.allowClose = true;
      currentEntry.confirming = false;
      loginWindow.close();
    } catch (error) {
      const currentEntry = this.windows.get(accountId);
      if (currentEntry) currentEntry.confirming = false;
      this.onNotice({ type: 'error', message: `确认登录结果失败：${error.message}` });
    }
  }

  async #discardUnfinishedAccount(accountId, partitionSession) {
    const account = this.store.get(accountId);
    if (!account || account.status === 'connected') return;

    try {
      const removed = await this.store.remove(accountId);
      if (removed) this.onAccountsChanged();
      await partitionSession.clearStorageData();
      await partitionSession.clearCache();
    } catch (error) {
      this.onNotice({ type: 'warning', message: `未登录账号会话清理失败：${error.message}` });
    }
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
      const profileChanges = await refreshAccountProfile({
        account,
        webContents: loginWindow.webContents,
        partitionSession
      }).catch(() => ({}));
      await this.store.update(accountId, {
        status: 'connected',
        lastUrl: rawUrl,
        lastCheckedAt: now,
        errorMessage: '',
        ...profileChanges
      });
      this.onAccountsChanged();

      if (mode === 'login') {
        const platform = getAccountPlatform(account);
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
    if (current.status === 'connected' && this.#isLoginPage(account, rawUrl)) {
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

  #isLoginPage(account, rawUrl) {
    const platform = getAccountPlatform(account);
    try {
      const url = new URL(rawUrl);
      return Boolean(
        platform &&
          isAllowedAccountUrl(account, rawUrl) &&
          platform.loginPaths.some((pattern) => pattern.test(url.pathname))
      );
    } catch {
      return false;
    }
  }

  async #probeOfficialBackend(account, platform) {
    const existing = this.windows.get(account.id);
    if (existing && !existing.window.isDestroyed()) {
      return this.#isAuthenticatedWebContents(account, existing.window.webContents);
    }

    const partitionSession = session.fromPartition(account.sessionPartition, { cache: true });
    this.#lockDownPermissions(partitionSession);
    const probeWindow = new BrowserWindow({
      show: false,
      width: 800,
      height: 600,
      webPreferences: {
        partition: account.sessionPartition,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true
      }
    });
    probeWindow.webContents.setUserAgent(this.#browserUserAgent());
    probeWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    probeWindow.webContents.on('will-navigate', (event, url) => {
      if (!isAllowedAccountUrl(account, url)) event.preventDefault();
    });

    try {
      await this.#waitForProbeLoad(probeWindow, platform.homeUrl);
      return await this.#isAuthenticatedWebContents(account, probeWindow.webContents);
    } finally {
      if (!probeWindow.isDestroyed()) probeWindow.destroy();
    }
  }

  async #isAuthenticatedWebContents(account, webContents) {
    if (!webContents || webContents.isDestroyed()) return false;
    const rawUrl = webContents.getURL();
    if (!isAllowedAccountUrl(account, rawUrl)) return false;
    const cookies = await webContents.session.cookies.get({});
    return (
      hasAuthenticationCookie(account.platformId, cookies) &&
      detectAuthenticated(account.platformId, rawUrl, cookies)
    );
  }

  #waitForProbeLoad(probeWindow, targetUrl) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        probeWindow.webContents.removeListener('did-stop-loading', handleStop);
        probeWindow.webContents.removeListener('did-fail-load', handleFailure);
        if (error) reject(error);
        else resolve();
      };
      const handleStop = () => finish();
      const handleFailure = (_event, errorCode, errorDescription, _url, isMainFrame) => {
        if (!isMainFrame || errorCode === -3) return;
        finish(new Error(errorDescription || '平台官网加载失败'));
      };
      const timer = setTimeout(() => finish(new Error('平台官网检测超时')), 12000);
      probeWindow.webContents.on('did-stop-loading', handleStop);
      probeWindow.webContents.on('did-fail-load', handleFailure);
      void probeWindow.loadURL(targetUrl).catch((error) => {
        if (!/ERR_ABORTED\s*\(-3\)/i.test(error.message || '')) finish(error);
      });
    });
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
      isAllowedAccountUrl(account, currentUrl);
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
