'use strict';

const { WebContentsView, session, shell } = require('electron');
const {
  detectAuthenticated,
  getAccountPlatform,
  isAllowedAccountUrl
} = require('./platforms');
const { refreshAccountProfile } = require('./profile-extractor');

class EmbeddedViewManager {
  constructor({ store, getMainWindow, onAccountsChanged, onStateChanged, onNotice }) {
    this.store = store;
    this.getMainWindow = getMainWindow;
    this.onAccountsChanged = onAccountsChanged;
    this.onStateChanged = onStateChanged;
    this.onNotice = onNotice;
    this.views = new Map();
    this.activeAccountId = null;
    this.bounds = { x: 0, y: 0, width: 0, height: 0 };
    this.visibleRequested = true;
    this.statusTimers = new Map();
  }

  async show(accountId, rawBounds) {
    const account = this.store.get(accountId);
    if (!account) throw new Error('账号不存在');
    if (account.status !== 'connected') throw new Error('请先完成账号登录');

    const mainWindow = this.getMainWindow();
    if (!mainWindow || mainWindow.isDestroyed()) throw new Error('主窗口不可用');
    if (rawBounds) this.setBounds(rawBounds);

    if (this.activeAccountId && this.activeAccountId !== accountId) {
      const previous = this.views.get(this.activeAccountId);
      if (previous) previous.view.setVisible(false);
    }

    let entry = this.views.get(accountId);
    if (!entry) {
      entry = this.#createView(account, mainWindow);
      this.views.set(accountId, entry);
    }

    this.activeAccountId = accountId;
    entry.view.setBounds(this.bounds);
    entry.view.setVisible(this.visibleRequested && this.#hasUsableBounds());
    mainWindow.contentView.addChildView(entry.view);

    if (!entry.webContents.getURL()) {
      const platform = getAccountPlatform(account);
      if (!platform) throw new Error('平台配置无效');
      const target =
        account.lastUrl && isAllowedAccountUrl(account, account.lastUrl)
          ? account.lastUrl
          : platform.homeUrl;
      void entry.webContents.loadURL(target).catch((error) => {
        if (!/ERR_ABORTED\s*\(-3\)/i.test(error.message || '')) {
          this.onNotice({ type: 'error', message: `内嵌页面加载失败：${error.message}` });
        }
      });
    }

    this.#emitState(accountId);
    return this.getState();
  }

  setBounds(rawBounds) {
    const mainWindow = this.getMainWindow();
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    this.bounds = this.#sanitizeBounds(rawBounds, mainWindow.getContentBounds());
    const active = this.views.get(this.activeAccountId);
    if (active) {
      active.view.setBounds(this.bounds);
      active.view.setVisible(this.visibleRequested && this.#hasUsableBounds());
    }
    return true;
  }

  setVisible(visible) {
    this.visibleRequested = Boolean(visible);
    const active = this.views.get(this.activeAccountId);
    if (active) active.view.setVisible(this.visibleRequested && this.#hasUsableBounds());
    return this.visibleRequested;
  }

  navigate(action) {
    const entry = this.views.get(this.activeAccountId);
    if (!entry || entry.webContents.isDestroyed()) return this.getState();
    const { webContents } = entry;
    const history = webContents.navigationHistory;

    if (action === 'back' && history.canGoBack()) history.goBack();
    else if (action === 'forward' && history.canGoForward()) history.goForward();
    else if (action === 'reload') webContents.reload();
    else if (action === 'zoom-in') {
      webContents.setZoomFactor(Math.min(2, Number((webContents.getZoomFactor() + 0.1).toFixed(1))));
    } else if (action === 'zoom-out') {
      webContents.setZoomFactor(Math.max(0.5, Number((webContents.getZoomFactor() - 0.1).toFixed(1))));
    }
    else if (action === 'home') {
      const account = this.store.get(this.activeAccountId);
      const platform = getAccountPlatform(account);
      if (platform) void webContents.loadURL(platform.homeUrl).catch(() => {});
    } else if (action === 'external') {
      const url = webContents.getURL();
      if (/^https:\/\//i.test(url)) void shell.openExternal(url);
    }

    this.#emitState(this.activeAccountId);
    return this.getState();
  }

  close(accountId) {
    const entry = this.views.get(accountId);
    if (!entry) return false;

    this.#clearStatusTimer(accountId);
    const mainWindow = this.getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.contentView.removeChildView(entry.view);
    if (!entry.webContents.isDestroyed()) entry.webContents.close();
    this.views.delete(accountId);

    if (this.activeAccountId === accountId) {
      this.activeAccountId = null;
      this.onStateChanged(this.getState());
    }
    return true;
  }

  closeAll() {
    for (const accountId of [...this.views.keys()]) this.close(accountId);
  }

  getState() {
    const entry = this.views.get(this.activeAccountId);
    if (!entry || entry.webContents.isDestroyed()) {
      return {
        accountId: null,
        title: '',
        url: '',
        loading: false,
        canGoBack: false,
        canGoForward: false
      };
    }

    return {
      accountId: this.activeAccountId,
      title: entry.webContents.getTitle(),
      url: entry.webContents.getURL(),
      loading: entry.webContents.isLoading(),
      canGoBack: entry.webContents.navigationHistory.canGoBack(),
      canGoForward: entry.webContents.navigationHistory.canGoForward()
    };
  }

  #createView(account, mainWindow) {
    const partitionSession = session.fromPartition(account.sessionPartition, { cache: true });
    partitionSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    partitionSession.setPermissionCheckHandler(() => false);

    const view = new WebContentsView({
      webPreferences: {
        partition: account.sessionPartition,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true
      }
    });
    view.setBackgroundColor('#ffffff');
    view.setBorderRadius(0);

    const { webContents } = view;
    webContents.setUserAgent(this.#browserUserAgent());
    webContents.setWindowOpenHandler(({ url }) => {
      if (isAllowedAccountUrl(account, url)) {
        void webContents.loadURL(url).catch(() => {});
      } else if (/^https:\/\//i.test(url)) {
        void shell.openExternal(url);
      }
      return { action: 'deny' };
    });
    webContents.on('will-navigate', (event, url) => {
      if (isAllowedAccountUrl(account, url)) return;
      event.preventDefault();
      if (/^https:\/\//i.test(url)) void shell.openExternal(url);
    });

    const emit = () => this.#emitState(account.id);
    const scheduleStatus = () => this.#scheduleStatusCheck(account.id);
    webContents.on('did-start-loading', emit);
    webContents.on('did-stop-loading', () => {
      emit();
      scheduleStatus();
    });
    webContents.on('did-navigate', emit);
    webContents.on('did-navigate-in-page', () => {
      emit();
      scheduleStatus();
    });
    webContents.on('page-title-updated', emit);
    webContents.on('render-process-gone', () => {
      this.onNotice({ type: 'error', message: '平台官网页面意外停止，请点击刷新重试' });
      emit();
    });

    mainWindow.contentView.addChildView(view);
    return { view, webContents };
  }

  #scheduleStatusCheck(accountId) {
    this.#clearStatusTimer(accountId);
    const timer = setTimeout(() => void this.#syncAccountStatus(accountId), 900);
    this.statusTimers.set(accountId, timer);
  }

  async #syncAccountStatus(accountId) {
    const account = this.store.get(accountId);
    const entry = this.views.get(accountId);
    if (!account || !entry || entry.webContents.isDestroyed()) return;

    const rawUrl = entry.webContents.getURL();
    if (account.platformId === 'custom') return;
    const cookies = await entry.webContents.session.cookies.get({});
    const authenticated = detectAuthenticated(account.platformId, rawUrl, cookies);
    if (authenticated) {
      const profileChanges = await refreshAccountProfile({
        account,
        webContents: entry.webContents,
        partitionSession: entry.webContents.session
      }).catch(() => ({}));
      await this.store.update(accountId, {
        status: 'connected',
        lastUrl: rawUrl,
        lastCheckedAt: new Date().toISOString(),
        errorMessage: '',
        ...profileChanges
      });
      this.onAccountsChanged();
      return;
    }

    if (account.status === 'connected' && this.#isLoginPage(account, rawUrl)) {
      await this.store.update(accountId, {
        status: 'needs_login',
        lastUrl: rawUrl,
        lastCheckedAt: new Date().toISOString(),
        errorMessage: '平台会话已失效，请重新登录'
      });
      this.onAccountsChanged();
      this.onNotice({ type: 'warning', message: '当前账号会话已失效，请重新登录' });
    }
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

  #emitState(accountId) {
    if (accountId !== this.activeAccountId) return;
    this.onStateChanged(this.getState());
  }

  #sanitizeBounds(rawBounds, contentBounds) {
    const source = rawBounds && typeof rawBounds === 'object' ? rawBounds : {};
    const x = Math.max(0, Math.min(Math.round(Number(source.x) || 0), contentBounds.width));
    const y = Math.max(0, Math.min(Math.round(Number(source.y) || 0), contentBounds.height));
    const width = Math.max(
      0,
      Math.min(Math.round(Number(source.width) || 0), contentBounds.width - x)
    );
    const height = Math.max(
      0,
      Math.min(Math.round(Number(source.height) || 0), contentBounds.height - y)
    );
    return { x, y, width, height };
  }

  #hasUsableBounds() {
    return this.bounds.width > 8 && this.bounds.height > 8;
  }

  #clearStatusTimer(accountId) {
    const timer = this.statusTimers.get(accountId);
    if (timer) clearTimeout(timer);
    this.statusTimers.delete(accountId);
  }

  #browserUserAgent() {
    return [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      'AppleWebKit/537.36 (KHTML, like Gecko)',
      `Chrome/${process.versions.chrome} Safari/537.36`
    ].join(' ');
  }
}

module.exports = { EmbeddedViewManager };
