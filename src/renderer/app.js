'use strict';

const api = window.accountManager;

const STATUS = {
  connected: { label: '在线', detail: '账号状态正常' },
  pending: { label: '待登录', detail: '等待完成平台登录' },
  needs_login: { label: '离线', detail: '会话失效，需重新登录' },
  error: { label: '异常', detail: '页面加载失败' }
};

const state = {
  platforms: [],
  accounts: [],
  search: '',
  activeAccountId: null,
  pendingAutoOpenAccountId: null,
  embedded: {
    accountId: null,
    title: '',
    url: '',
    loading: false,
    canGoBack: false,
    canGoForward: false
  }
};

const elements = {
  accountList: document.querySelector('#account-list'),
  accountSearch: document.querySelector('#account-search'),
  addDialog: document.querySelector('#add-account-dialog'),
  addForm: document.querySelector('#add-account-form'),
  browserAddress: document.querySelector('#browser-address'),
  browserBack: document.querySelector('#browser-back'),
  browserExternal: document.querySelector('#browser-external'),
  browserForward: document.querySelector('#browser-forward'),
  browserZoomIn: document.querySelector('#browser-zoom-in'),
  browserZoomOut: document.querySelector('#browser-zoom-out'),
  browserLoading: document.querySelector('#browser-loading'),
  browserReload: document.querySelector('#browser-reload'),
  browserTabs: document.querySelector('#browser-tabs'),
  browserToolbar: document.querySelector('#browser-toolbar'),
  cancelAddAccount: document.querySelector('#cancel-add-account'),
  closeAddAccount: document.querySelector('#close-add-account'),
  closeBrowserTab: document.querySelector('#close-browser-tab'),
  countAll: document.querySelector('#count-all'),
  embeddedHost: document.querySelector('#embedded-browser-host'),
  platformOptions: document.querySelector('#platform-options'),
  refreshAccounts: document.querySelector('#refresh-accounts'),
  submitAccount: document.querySelector('#submit-account'),
  tabAccountName: document.querySelector('#tab-account-name'),
  tabPlatformIcon: document.querySelector('#tab-platform-icon'),
  toastRegion: document.querySelector('#toast-region'),
  toggleSidebar: document.querySelector('#toggle-sidebar'),
  workbench: document.querySelector('.account-workbench'),
  workspaceEmpty: document.querySelector('#workspace-empty')
};

function platformFor(platformId) {
  return state.platforms.find(({ id }) => id === platformId) || null;
}

function accountFor(accountId) {
  return state.accounts.find(({ id }) => id === accountId) || null;
}

function accountName(account) {
  const platform = platformFor(account.platformId);
  return account.label || `${platform ? platform.name : '媒体'}账号`;
}

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  elements.toastRegion.append(toast);
  setTimeout(() => toast.remove(), 4200);
}

function getHostBounds() {
  const rect = elements.embeddedHost.getBoundingClientRect();
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.max(0, Math.round(rect.width)),
    height: Math.max(0, Math.round(rect.height))
  };
}

function syncEmbeddedBounds() {
  if (!state.activeAccountId) return;
  void api.updateEmbeddedBounds(getHostBounds());
}

function showAddDialog() {
  void api.setEmbeddedVisible(false);
  elements.addDialog.showModal();
  const firstOption = elements.platformOptions.querySelector('input');
  if (firstOption) firstOption.focus();
}

function closeAddDialog() {
  if (elements.addDialog.open) elements.addDialog.close();
  elements.addForm.reset();
  elements.submitAccount.disabled = true;
  if (state.activeAccountId) {
    syncEmbeddedBounds();
    void api.setEmbeddedVisible(true);
  }
}

function renderPlatformOptions() {
  elements.platformOptions.replaceChildren();
  const supported = new Map(state.platforms.map((platform) => [platform.id, platform]));
  const positions = [
    { id: 'douyin' },
    { name: '视频号', iconText: '视', color: '#2aae67' },
    { id: 'kuaishou' },
    { id: 'bilibili' },
    { id: 'xiaohongshu' },
    { name: '西瓜', iconText: '西', color: '#ff584d' },
    { name: '头条号', iconText: '头', color: '#f34b4b' },
    { name: '公众号', iconText: '微', color: '#20b46a' },
    { name: '百家号', iconText: '百', color: '#3766ed' },
    { name: '知乎', iconText: '知', color: '#1677ff' },
    { name: '自定义平台', iconText: '＋', color: '#7d838c' }
  ];

  for (const position of positions) {
    const platform = position.id ? supported.get(position.id) : position;
    if (!platform) continue;
    const isFuture = !position.id;
    const option = document.createElement('div');
    option.className = `platform-option${isFuture ? ' future' : ''}`;

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'platformId';
    radio.id = `platform-${platform.id || `future-${platform.name}`}`;
    radio.value = platform.id || '';
    radio.disabled = isFuture;
    radio.addEventListener('change', () => {
      elements.submitAccount.disabled = false;
    });

    const label = document.createElement('label');
    label.htmlFor = radio.id;
    const logo = document.createElement('span');
    logo.className = 'option-logo';
    logo.style.setProperty('--platform-color', platform.color);
    logo.textContent = platform.iconText;
    logo.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.textContent = platform.name;
    label.append(logo, name);
    if (isFuture) {
      const badge = document.createElement('small');
      badge.className = 'future-badge';
      badge.textContent = '后续';
      label.append(badge);
      label.title = '后续阶段开放';
    }
    option.append(radio, label);
    elements.platformOptions.append(option);
  }
}

function renderAccounts() {
  elements.countAll.textContent = String(state.accounts.length);
  const needle = state.search.toLocaleLowerCase('zh-CN');
  const accounts = state.accounts.filter((account) => {
    const platform = platformFor(account.platformId);
    const searchable = `${accountName(account)} ${platform ? platform.name : ''}`.toLocaleLowerCase(
      'zh-CN'
    );
    return !needle || searchable.includes(needle);
  });

  elements.accountList.replaceChildren();
  if (accounts.length === 0) {
    elements.accountList.append(createAccountListEmpty(state.accounts.length > 0));
    return;
  }

  for (const account of accounts) elements.accountList.append(createAccountListItem(account));
}

function createAccountListEmpty(filtered) {
  const empty = document.createElement('div');
  empty.className = 'account-list-empty';
  const icon = document.createElement('span');
  icon.textContent = filtered ? '⌕' : '＋';
  icon.setAttribute('aria-hidden', 'true');
  const text = document.createElement('p');
  text.textContent = filtered ? '没有符合条件的账号' : '默认分组还没有账号';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = filtered ? 'secondary-button' : 'primary-button';
  button.textContent = filtered ? '清空筛选' : '添加账号';
  button.addEventListener('click', () => {
    if (filtered) {
      state.search = '';
      elements.accountSearch.value = '';
      renderAccounts();
    } else {
      showAddDialog();
    }
  });
  empty.append(icon, text, button);
  return empty;
}

function createAccountListItem(account) {
  const platform = platformFor(account.platformId);
  const status = STATUS[account.status] || STATUS.error;
  const item = document.createElement('article');
  item.className = `account-list-item status-${account.status}`;
  item.classList.toggle('selected', account.id === state.activeAccountId);

  const select = document.createElement('button');
  select.type = 'button';
  select.className = 'account-select';
  select.setAttribute('aria-label', `${accountName(account)}，${status.label}`);
  select.addEventListener('click', () => void selectAccount(account));

  const avatar = document.createElement('span');
  avatar.className = 'account-avatar';
  avatar.dataset.status = status.label;
  avatar.style.setProperty('--platform-color', platform ? platform.color : '#727984');
  avatar.textContent = accountName(account).slice(0, 1);
  const platformDot = document.createElement('i');
  platformDot.className = 'account-platform-dot';
  platformDot.style.setProperty('--platform-color', platform ? platform.color : '#727984');
  platformDot.textContent = platform ? platform.iconText : '?';
  platformDot.setAttribute('aria-hidden', 'true');
  avatar.append(platformDot);

  const copy = document.createElement('span');
  copy.className = 'account-list-copy';
  const name = document.createElement('strong');
  name.textContent = accountName(account);
  const detail = document.createElement('small');
  detail.textContent = `${platform ? platform.name : '未知平台'} · ${status.detail}`;
  copy.append(name, detail);
  select.append(avatar, copy);

  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'account-more';
  more.textContent = '⋮';
  more.title = '删除账号';
  more.setAttribute('aria-label', `删除${accountName(account)}`);
  more.addEventListener('click', () => void removeAccount(account, more));
  item.append(select, more);
  return item;
}

async function selectAccount(account) {
  if (account.status !== 'connected') {
    state.pendingAutoOpenAccountId = account.id;
    try {
      await api.openAccount(account.id);
      showToast('请在打开的平台官方页面完成登录', 'info');
    } catch (error) {
      showToast(error.message || '无法打开登录页面', 'error');
    }
    return;
  }

  state.activeAccountId = account.id;
  renderAccounts();
  updateBrowserChrome();
  await new Promise((resolve) => requestAnimationFrame(resolve));

  try {
    state.embedded = await api.showEmbeddedAccount(account.id, getHostBounds());
    void api.setEmbeddedVisible(!elements.addDialog.open);
    updateBrowserChrome();
  } catch (error) {
    state.activeAccountId = null;
    renderAccounts();
    updateBrowserChrome();
    showToast(error.message || '无法打开创作中心', 'error');
  }
}

function updateBrowserChrome() {
  const account = accountFor(state.activeAccountId);
  const active = Boolean(account);
  elements.browserTabs.hidden = !active;
  elements.browserToolbar.hidden = !active;
  elements.workspaceEmpty.hidden = active;
  if (!active) return;

  const platform = platformFor(account.platformId);
  elements.tabAccountName.textContent = accountName(account);
  elements.tabPlatformIcon.textContent = platform ? platform.iconText : '?';
  elements.tabPlatformIcon.style.setProperty(
    '--platform-color',
    platform ? platform.color : '#727984'
  );
  elements.browserAddress.textContent = state.embedded.url || `${platform.name}创作中心`;
  elements.browserLoading.classList.toggle('loading', Boolean(state.embedded.loading));
  elements.browserBack.disabled = !state.embedded.canGoBack;
  elements.browserForward.disabled = !state.embedded.canGoForward;
}

async function closeActiveTab() {
  const accountId = state.activeAccountId;
  if (!accountId) return;
  await api.closeEmbeddedAccount(accountId);
  state.activeAccountId = null;
  state.embedded = {
    accountId: null,
    title: '',
    url: '',
    loading: false,
    canGoBack: false,
    canGoForward: false
  };
  renderAccounts();
  updateBrowserChrome();
}

async function navigateBrowser(action) {
  if (!state.activeAccountId) return;
  state.embedded = await api.navigateEmbedded(action);
  updateBrowserChrome();
}

async function refreshAccounts() {
  const original = elements.refreshAccounts.textContent;
  elements.refreshAccounts.disabled = true;
  elements.refreshAccounts.textContent = '…';
  try {
    state.accounts = await api.listAccounts();
    renderAccounts();
    if (state.activeAccountId) await navigateBrowser('reload');
    showToast('账号列表已刷新', 'success');
  } catch (error) {
    showToast(error.message || '刷新失败', 'error');
  } finally {
    elements.refreshAccounts.disabled = false;
    elements.refreshAccounts.textContent = original;
  }
}

async function removeAccount(account, button) {
  const confirmed = window.confirm(
    `删除“${accountName(account)}”？\n\n该账号的本机会话数据也会被清除，此操作无法撤销。`
  );
  if (!confirmed) return;

  button.disabled = true;
  try {
    await api.removeAccount(account.id);
    if (state.activeAccountId === account.id) {
      state.activeAccountId = null;
      updateBrowserChrome();
    }
    showToast('账号及本机会话已删除', 'success');
  } catch (error) {
    button.disabled = false;
    showToast(error.message || '删除失败，请重试', 'error');
  }
}

async function submitAccount(event) {
  event.preventDefault();
  const formData = new FormData(elements.addForm);
  const platformId = formData.get('platformId');
  if (!platformId) return;

  elements.submitAccount.disabled = true;
  elements.submitAccount.textContent = '正在打开…';
  try {
    const account = await api.createAccount({ platformId, label: '' });
    state.pendingAutoOpenAccountId = account.id;
    closeAddDialog();
    showToast('已建立独立会话，请在平台官方页面完成登录', 'info');
  } catch (error) {
    showToast(error.message || '无法打开登录页面，请重试', 'error');
  } finally {
    elements.submitAccount.textContent = '打开登录页面添加';
    if (elements.addDialog.open) elements.submitAccount.disabled = false;
  }
}

function bindEvents() {
  document.querySelectorAll('#open-add-account, .empty-add-account').forEach((button) => {
    button.addEventListener('click', showAddDialog);
  });
  elements.closeAddAccount.addEventListener('click', closeAddDialog);
  elements.cancelAddAccount.addEventListener('click', closeAddDialog);
  elements.addDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeAddDialog();
  });
  elements.addDialog.addEventListener('click', (event) => {
    if (event.target === elements.addDialog) closeAddDialog();
  });
  elements.addForm.addEventListener('submit', submitAccount);
  elements.accountSearch.addEventListener('input', (event) => {
    state.search = event.target.value.trim();
    renderAccounts();
  });
  elements.refreshAccounts.addEventListener('click', () => void refreshAccounts());
  elements.closeBrowserTab.addEventListener('click', () => void closeActiveTab());
  elements.browserBack.addEventListener('click', () => void navigateBrowser('back'));
  elements.browserForward.addEventListener('click', () => void navigateBrowser('forward'));
  elements.browserZoomIn.addEventListener('click', () => void navigateBrowser('zoom-in'));
  elements.browserZoomOut.addEventListener('click', () => void navigateBrowser('zoom-out'));
  elements.browserReload.addEventListener('click', () => void navigateBrowser('reload'));
  elements.browserExternal.addEventListener('click', () => void navigateBrowser('external'));
  elements.toggleSidebar.addEventListener('click', () => {
    const collapsed = elements.workbench.classList.toggle('sidebar-collapsed');
    elements.toggleSidebar.textContent = collapsed ? '›' : '‹';
    elements.toggleSidebar.setAttribute('aria-expanded', String(!collapsed));
    elements.toggleSidebar.setAttribute('aria-label', collapsed ? '展开账号侧栏' : '收起账号侧栏');
    setTimeout(syncEmbeddedBounds, 170);
  });

  const resizeObserver = new ResizeObserver(syncEmbeddedBounds);
  resizeObserver.observe(elements.embeddedHost);
  window.addEventListener('resize', syncEmbeddedBounds);
}

async function init() {
  bindEvents();
  try {
    const [platforms, accounts] = await Promise.all([api.listPlatforms(), api.listAccounts()]);
    state.platforms = platforms;
    state.accounts = accounts;
    renderPlatformOptions();
    renderAccounts();
    updateBrowserChrome();
    await api.setEmbeddedVisible(false);
  } catch (error) {
    showToast(`应用初始化失败：${error.message || '未知错误'}`, 'error');
  }

  api.onAccountsChanged((accounts) => {
    state.accounts = accounts;
    const activeStillExists = accountFor(state.activeAccountId);
    if (state.activeAccountId && !activeStillExists) {
      state.activeAccountId = null;
      updateBrowserChrome();
    }
    renderAccounts();

    const pending = accountFor(state.pendingAutoOpenAccountId);
    if (pending && pending.status === 'connected') {
      state.pendingAutoOpenAccountId = null;
      void selectAccount(pending);
    }
  });
  api.onEmbeddedState((embedded) => {
    state.embedded = embedded;
    if (embedded.accountId) state.activeAccountId = embedded.accountId;
    updateBrowserChrome();
  });
  api.onNotice((notice) => showToast(notice.message, notice.type));
}

void init();
