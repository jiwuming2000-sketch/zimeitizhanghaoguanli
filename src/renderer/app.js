'use strict';

const api = window.accountManager;

const STATUS = {
  connected: { label: '在线', detail: '账号状态正常' },
  pending: { label: '待登录', detail: '等待完成平台登录' },
  needs_login: { label: '离线', detail: '会话失效，需重新登录' },
  error: { label: '异常', detail: '页面加载失败' }
};

const state = {
  currentPage: 'accounts',
  platforms: [],
  accounts: [],
  activeAccountId: null,
  openAccountMenuId: null,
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
  addCustomPlatform: document.querySelector('#add-custom-platform'),
  addDialog: document.querySelector('#add-account-dialog'),
  addForm: document.querySelector('#add-account-form'),
  cancelAddAccount: document.querySelector('#cancel-add-account'),
  closeAddAccount: document.querySelector('#close-add-account'),
  customPlatformFields: document.querySelector('#custom-platform-fields'),
  customPlatformUrl: document.querySelector('#custom-platform-url'),
  embeddedHost: document.querySelector('#embedded-browser-host'),
  platformOptions: document.querySelector('#platform-options'),
  refreshAccounts: document.querySelector('#refresh-accounts'),
  sidebarToolbar: document.querySelector('#sidebar-toolbar'),
  statusCheckDialog: document.querySelector('#status-check-dialog'),
  statusCheckList: document.querySelector('#status-check-list'),
  statusCheckSpinner: document.querySelector('#status-check-spinner'),
  statusCheckSummary: document.querySelector('#status-check-summary'),
  submitAccount: document.querySelector('#submit-account'),
  toastRegion: document.querySelector('#toast-region'),
  workspaceEmpty: document.querySelector('#workspace-empty')
};

Object.assign(elements, {
  appSectionTabs: [...document.querySelectorAll('.app-section-tab')],
  appPages: [...document.querySelectorAll('[data-page-panel]')],
  materialCount: document.querySelector('#material-count'),
  materialFileList: document.querySelector('#material-file-list'),
  publishAccountList: document.querySelector('#publish-account-list'),
  publishMaterials: document.querySelector('#publish-materials'),
  publishScheduleTime: document.querySelector('#publish-schedule-time'),
  publishTitleCount: document.querySelector('#publish-title-count'),
  publishTitleInput: document.querySelector('#publish-title-input'),
  summaryAccounts: document.querySelector('#summary-accounts'),
  summaryMaterials: document.querySelector('#summary-materials'),
  summaryTiming: document.querySelector('#summary-timing'),
  syncPublishAccounts: document.querySelector('#sync-publish-accounts')
});

function platformFor(platformId) {
  return state.platforms.find(({ id }) => id === platformId) || null;
}

function accountFor(accountId) {
  return state.accounts.find(({ id }) => id === accountId) || null;
}

function accountName(account) {
  const platform = platformForAccount(account);
  return account.label || `${platform ? platform.name : '媒体'}账号`;
}

function platformForAccount(account) {
  const platform = platformFor(account.platformId);
  if (platform || account.platformId !== 'custom') return platform;
  try {
    const url = new URL(account.customUrl);
    return { id: 'custom', name: url.hostname, iconText: '自', color: '#68707c' };
  } catch {
    return { id: 'custom', name: '自定义平台', iconText: '自', color: '#68707c' };
  }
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
  if (!state.activeAccountId || state.currentPage !== 'accounts') return;
  void api.updateEmbeddedBounds(getHostBounds());
}

function setAppPage(page) {
  if (!['accounts', 'publish'].includes(page)) return;
  state.currentPage = page;
  for (const tab of elements.appSectionTabs) {
    const active = tab.dataset.page === page;
    tab.classList.toggle('active', active);
    if (active) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  for (const panel of elements.appPages) panel.hidden = panel.dataset.pagePanel !== page;
  if (page === 'accounts') {
    requestAnimationFrame(() => {
      syncEmbeddedBounds();
      void api.setEmbeddedVisible(Boolean(state.activeAccountId) && !elements.addDialog.open);
    });
  } else {
    void api.setEmbeddedVisible(false);
    renderPublishAccounts();
  }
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
  setCustomPlatformMode(false, true);
  elements.submitAccount.disabled = true;
  if (state.activeAccountId) {
    syncEmbeddedBounds();
    void api.setEmbeddedVisible(true);
  }
}

function renderPlatformOptions() {
  elements.platformOptions.replaceChildren();
  for (const platform of state.platforms) {
    const option = document.createElement('div');
    option.className = 'platform-option';

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'platformId';
    radio.id = `platform-${platform.id}`;
    radio.value = platform.id;
    radio.addEventListener('change', () => {
      setCustomPlatformMode(false, true);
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
    name.title = platform.name;
    label.append(logo, name);
    option.append(radio, label);
    elements.platformOptions.append(option);
  }
}

function setCustomPlatformMode(enabled, clearUrl = false) {
  elements.customPlatformFields.hidden = !enabled;
  elements.customPlatformUrl.required = enabled;
  elements.addCustomPlatform.setAttribute('aria-expanded', String(enabled));
  elements.addCustomPlatform.classList.toggle('active', enabled);
  if (clearUrl) elements.customPlatformUrl.value = '';
  elements.customPlatformUrl.setCustomValidity('');
  if (enabled) {
    elements.platformOptions.querySelectorAll('input').forEach((input) => {
      input.checked = false;
    });
  }
}

function validateCustomPlatformUrl() {
  if (elements.customPlatformFields.hidden) return true;
  const rawUrl = elements.customPlatformUrl.value.trim();
  let message = '';
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) {
      message = '请输入完整有效的 HTTPS 网址';
    }
  } catch {
    message = '请输入完整有效的 HTTPS 网址';
  }
  elements.customPlatformUrl.setCustomValidity(message);
  elements.submitAccount.disabled = Boolean(message) || !rawUrl;
  return !message && Boolean(rawUrl);
}

function renderAccounts() {
  elements.accountList.replaceChildren();
  const visibleAccounts = state.accounts.filter(({ status }) => status !== 'pending');
  const isEmpty = visibleAccounts.length === 0;
  if (
    state.openAccountMenuId &&
    !visibleAccounts.some(({ id }) => id === state.openAccountMenuId)
  ) {
    state.openAccountMenuId = null;
  }
  elements.refreshAccounts.disabled = isEmpty;
  if (isEmpty) {
    return;
  }

  visibleAccounts.forEach((account, index) => {
    elements.accountList.append(createAccountListItem(account, index, visibleAccounts.length));
  });
}

function renderPublishAccounts(selectAll = false) {
  const selectedIds = new Set(
    [...elements.publishAccountList.querySelectorAll('input:checked')].map(({ value }) => value)
  );
  const connectedAccounts = state.accounts.filter(({ status }) => status === 'connected');
  elements.publishAccountList.replaceChildren();
  if (connectedAccounts.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'publish-account-empty';
    empty.textContent = '暂无已登录账号，请先在账号管理中添加账号。';
    elements.publishAccountList.append(empty);
  } else {
    for (const account of connectedAccounts) {
      const platform = platformForAccount(account);
      const label = document.createElement('label');
      label.className = 'publish-account-option';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.name = 'publishAccountId';
      checkbox.value = account.id;
      checkbox.checked = selectAll || selectedIds.has(account.id);
      checkbox.addEventListener('change', updatePublishSummary);
      const icon = document.createElement('span');
      icon.className = 'publish-account-icon';
      icon.style.setProperty('--platform-color', platform ? platform.color : '#727984');
      icon.textContent = platform ? platform.iconText : '?';
      icon.setAttribute('aria-hidden', 'true');
      const copy = document.createElement('span');
      const name = document.createElement('strong');
      name.textContent = accountName(account);
      name.title = accountName(account);
      const detail = document.createElement('small');
      detail.textContent = platform ? platform.name : '未知平台';
      copy.append(name, detail);
      label.append(checkbox, icon, copy);
      elements.publishAccountList.append(label);
    }
  }
  elements.syncPublishAccounts.disabled = connectedAccounts.length === 0;
  updatePublishSummary();
}

function renderSelectedMaterials() {
  const files = [...elements.publishMaterials.files];
  elements.materialCount.textContent = files.length ? `已选择 ${files.length} 个素材` : '未选择素材';
  elements.materialFileList.hidden = files.length === 0;
  elements.materialFileList.replaceChildren();
  files.slice(0, 6).forEach((file) => {
    const item = document.createElement('span');
    item.textContent = file.name;
    item.title = file.name;
    elements.materialFileList.append(item);
  });
  if (files.length > 6) {
    const more = document.createElement('span');
    more.textContent = `另有 ${files.length - 6} 个素材`;
    elements.materialFileList.append(more);
  }
  updatePublishSummary();
}

function updatePublishSummary() {
  const materialTotal = elements.publishMaterials.files.length;
  const accountTotal = elements.publishAccountList.querySelectorAll('input:checked').length;
  const timing = document.querySelector('input[name="publishTiming"]:checked')?.value || 'now';
  elements.summaryMaterials.textContent = `${materialTotal} 个`;
  elements.summaryAccounts.textContent = `${accountTotal} 个`;
  elements.summaryTiming.textContent = timing === 'schedule' ? '定时发布' : '立即发布';
}

function updatePublishTiming() {
  const scheduled = document.querySelector('input[name="publishTiming"]:checked')?.value === 'schedule';
  elements.publishScheduleTime.disabled = !scheduled;
  elements.publishScheduleTime.required = scheduled;
  if (scheduled && !elements.publishScheduleTime.value) {
    const minimum = new Date(Date.now() + 5 * 60 * 1000);
    minimum.setMinutes(minimum.getMinutes() - minimum.getTimezoneOffset());
    elements.publishScheduleTime.min = minimum.toISOString().slice(0, 16);
  }
  updatePublishSummary();
}

function createAccountListItem(account, index, accountCount) {
  const platform = platformForAccount(account);
  const status = STATUS[account.status] || STATUS.error;
  const item = document.createElement('article');
  item.className = `account-list-item status-${account.status}`;
  item.dataset.accountId = account.id;
  item.classList.toggle('selected', account.id === state.activeAccountId);
  item.classList.toggle('menu-open', account.id === state.openAccountMenuId);

  const select = document.createElement('button');
  select.type = 'button';
  select.className = 'account-select';
  select.setAttribute('aria-label', `${accountName(account)}，${status.label}`);
  select.addEventListener('click', () => void selectAccount(account));

  const avatar = document.createElement('span');
  avatar.className = 'account-avatar';
  avatar.dataset.status = status.label;
  avatar.style.setProperty('--platform-color', platform ? platform.color : '#727984');
  if (isDisplayableAvatar(account.avatarDataUrl)) {
    const avatarImage = document.createElement('img');
    avatarImage.className = 'account-avatar-image';
    avatarImage.src = account.avatarDataUrl;
    avatarImage.alt = `${accountName(account)}的头像`;
    avatarImage.addEventListener('error', () => {
      const fallback = createAvatarFallback(account);
      avatarImage.replaceWith(fallback);
    }, { once: true });
    avatar.append(avatarImage);
  } else {
    avatar.append(createAvatarFallback(account));
  }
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
  name.title = accountName(account);
  const detail = document.createElement('small');
  detail.textContent = `${platform ? platform.name : '未知平台'} · ${status.detail}`;
  detail.title = detail.textContent;
  copy.append(name, detail);
  select.append(avatar, copy);

  const menuArea = document.createElement('div');
  menuArea.className = 'account-menu-area';
  menuArea.addEventListener('mouseleave', () => {
    if (state.openAccountMenuId !== account.id) return;
    state.openAccountMenuId = null;
    renderAccounts();
  });

  const menuTrigger = document.createElement('button');
  menuTrigger.type = 'button';
  menuTrigger.className = 'account-menu-trigger';
  menuTrigger.textContent = '⋮';
  menuTrigger.title = '账号控制';
  menuTrigger.setAttribute('aria-label', `打开${accountName(account)}的账号控制`);
  menuTrigger.setAttribute('aria-haspopup', 'menu');
  menuTrigger.setAttribute('aria-expanded', String(account.id === state.openAccountMenuId));
  menuTrigger.addEventListener('click', (event) => {
    event.stopPropagation();
    const isOpening = state.openAccountMenuId !== account.id;
    state.openAccountMenuId = isOpening ? account.id : null;
    renderAccounts();
    requestAnimationFrame(() => {
      const currentItem = [...elements.accountList.children].find(
        (child) => child.dataset.accountId === account.id
      );
      const focusTarget = isOpening
        ? currentItem?.querySelector('.account-menu-action:not(:disabled)')
        : currentItem?.querySelector('.account-menu-trigger');
      if (focusTarget) focusTarget.focus();
    });
  });

  const menu = document.createElement('div');
  menu.className = 'account-control-menu';
  menu.classList.toggle('open-up', index > 1 && index >= accountCount - 2);
  menu.hidden = account.id !== state.openAccountMenuId;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', `${accountName(account)}的账号控制`);
  menu.addEventListener('click', (event) => event.stopPropagation());
  menu.append(
    createOrderButton(account, 'top', '置顶', index === 0),
    createOrderButton(account, 'up', '上移', index === 0),
    createOrderButton(account, 'down', '下移', index === accountCount - 1)
  );

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'account-menu-action remove';
  remove.textContent = '删除';
  remove.title = '删除账号';
  remove.setAttribute('role', 'menuitem');
  remove.setAttribute('aria-label', `删除${accountName(account)}`);
  remove.addEventListener('click', () => void removeAccount(account, remove));
  menu.append(remove);
  menuArea.append(menuTrigger, menu);
  item.append(select, menuArea);
  return item;
}

function isDisplayableAvatar(value) {
  return Boolean(
    typeof value === 'string' &&
      value.length <= 750000 &&
      /^data:image\/(?:gif|jpeg|png|webp);base64,[a-z0-9+/]+=*$/i.test(value)
  );
}

function createAvatarFallback(account) {
  const fallback = document.createElement('span');
  fallback.className = 'account-avatar-fallback';
  fallback.textContent = accountName(account).slice(0, 1);
  fallback.setAttribute('aria-hidden', 'true');
  return fallback;
}

function statusCheckResult(account, phase) {
  if (phase === 'checking') return { label: '检测中', className: 'checking' };
  if (phase === 'failed') return { label: '检测失败', className: 'error' };
  if (account.platformId === 'shipinhao' || account.platformId === 'custom') {
    return { label: '需人工确认', className: 'warning' };
  }
  if (account.errorMessage?.startsWith('后台检测失败：')) {
    return { label: '检测失败', className: 'error' };
  }
  if (account.status === 'connected') return { label: '在线', className: 'connected' };
  if (account.status === 'needs_login') return { label: '需登录', className: 'warning' };
  return { label: '检测失败', className: 'error' };
}

function renderStatusCheckDialog(accounts, phase, summary = null) {
  elements.statusCheckDialog.classList.toggle('complete', phase === 'complete');
  elements.statusCheckDialog.classList.toggle('failed', phase === 'failed');
  elements.statusCheckSpinner.textContent = phase === 'complete' ? '✓' : phase === 'failed' ? '!' : '↻';
  elements.statusCheckList.replaceChildren();

  if (phase === 'checking') {
    elements.statusCheckSummary.textContent = `正在检测 ${accounts.length} 个账号的官方后台连接…`;
  } else if (phase === 'failed') {
    elements.statusCheckSummary.textContent = '检测过程出现异常，即将关闭';
  } else {
    const parts = [`在线 ${summary.connected} 个`, `需登录 ${summary.needsLogin} 个`];
    if (summary.unverified) parts.push(`需人工确认 ${summary.unverified} 个`);
    if (summary.errors) parts.push(`失败 ${summary.errors} 个`);
    elements.statusCheckSummary.textContent = `${parts.join('，')}，即将关闭`;
  }

  for (const account of accounts) {
    const platform = platformForAccount(account);
    const result = statusCheckResult(account, phase);
    const item = document.createElement('article');
    item.className = 'status-check-item';
    item.setAttribute('role', 'listitem');

    const avatar = document.createElement('span');
    avatar.className = 'status-check-avatar';
    avatar.style.setProperty('--platform-color', platform ? platform.color : '#727984');
    if (isDisplayableAvatar(account.avatarDataUrl)) {
      const image = document.createElement('img');
      image.className = 'account-avatar-image';
      image.src = account.avatarDataUrl;
      image.alt = `${accountName(account)}的头像`;
      image.addEventListener('error', () => {
        image.replaceWith(createAvatarFallback(account));
      }, { once: true });
      avatar.append(image);
    } else {
      avatar.append(createAvatarFallback(account));
    }

    const copy = document.createElement('span');
    copy.className = 'status-check-copy';
    const name = document.createElement('strong');
    name.textContent = accountName(account);
    name.title = accountName(account);
    const platformName = document.createElement('small');
    platformName.textContent = platform ? platform.name : '未知平台';
    copy.append(name, platformName);

    const resultNode = document.createElement('span');
    resultNode.className = `status-check-result ${result.className}`;
    resultNode.textContent = result.label;
    item.append(avatar, copy, resultNode);
    elements.statusCheckList.append(item);
  }
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function createOrderButton(account, action, text, disabled) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'account-menu-action';
  button.textContent = text;
  button.title = `${text}账号`;
  button.disabled = disabled;
  button.setAttribute('role', 'menuitem');
  button.setAttribute('aria-label', `${text}账号：${accountName(account)}`);
  button.addEventListener('click', () => void reorderAccount(account, action, button));
  return button;
}

async function reorderAccount(account, action, button) {
  button.disabled = true;
  try {
    const changed = await api.reorderAccount(account.id, action);
    if (changed) {
      state.openAccountMenuId = null;
      showToast('账号顺序已更新', 'success');
    }
  } catch (error) {
    button.disabled = false;
    showToast(error.message || '账号排序失败，请重试', 'error');
  }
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
  elements.workspaceEmpty.hidden = active;
}

async function refreshAccounts() {
  const accounts = state.accounts.filter(({ status }) => status !== 'pending');
  const restoreEmbedded = Boolean(state.activeAccountId && state.currentPage === 'accounts');
  elements.refreshAccounts.disabled = true;
  elements.refreshAccounts.classList.add('checking');
  elements.refreshAccounts.setAttribute('aria-label', '正在检测所有账号登录状态');
  try {
    await api.setEmbeddedVisible(false);
  } catch {
    // The status dialog still works if the embedded view was already unavailable.
  }
  renderStatusCheckDialog(accounts, 'checking');
  if (!elements.statusCheckDialog.open) elements.statusCheckDialog.showModal();
  try {
    const summary = await api.checkAllAccounts();
    state.accounts = summary.accounts;
    renderAccounts();
    renderPublishAccounts();
    const checkedAccounts = state.accounts.filter(({ status }) => status !== 'pending');
    renderStatusCheckDialog(checkedAccounts, 'complete', summary);
    const parts = [`在线 ${summary.connected} 个`, `需登录 ${summary.needsLogin} 个`];
    if (summary.unverified) parts.push(`需人工确认 ${summary.unverified} 个`);
    if (summary.errors) parts.push(`检测失败 ${summary.errors} 个`);
    const type = summary.needsLogin || summary.errors ? 'warning' : 'success';
    showToast(`账号状态检测完成：${parts.join('，')}`, type);
    await wait(1100);
  } catch (error) {
    renderStatusCheckDialog(accounts, 'failed');
    showToast(error.message || '账号状态检测失败', 'error');
    await wait(1400);
  } finally {
    if (elements.statusCheckDialog.open) elements.statusCheckDialog.close();
    if (restoreEmbedded && state.currentPage === 'accounts' && !elements.addDialog.open) {
      void api.setEmbeddedVisible(true);
    }
    elements.refreshAccounts.classList.remove('checking');
    elements.refreshAccounts.setAttribute('aria-label', '检测所有账号登录状态');
    elements.refreshAccounts.disabled = !state.accounts.some(({ status }) => status !== 'pending');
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
  const customMode = !elements.customPlatformFields.hidden;
  if (customMode && !validateCustomPlatformUrl()) {
    elements.customPlatformUrl.reportValidity();
    return;
  }
  const platformId = customMode ? 'custom' : formData.get('platformId');
  if (!platformId) return;

  elements.submitAccount.disabled = true;
  elements.submitAccount.textContent = '正在打开…';
  try {
    const account = await api.createAccount({
      platformId,
      label: '',
      customUrl: customMode ? elements.customPlatformUrl.value.trim() : ''
    });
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
  elements.appSectionTabs.forEach((tab) => {
    tab.addEventListener('click', () => setAppPage(tab.dataset.page));
  });
  elements.publishMaterials.addEventListener('change', renderSelectedMaterials);
  elements.publishTitleInput.addEventListener('input', () => {
    elements.publishTitleCount.textContent = `${elements.publishTitleInput.value.length}/100`;
  });
  document.querySelectorAll('input[name="publishTiming"]').forEach((input) => {
    input.addEventListener('change', updatePublishTiming);
  });
  elements.syncPublishAccounts.addEventListener('click', () => {
    renderPublishAccounts(true);
    showToast('已选择全部在线账号，发布信息将在后续接口接入后同步', 'success');
  });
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
  elements.addCustomPlatform.addEventListener('click', () => {
    const enabled = elements.customPlatformFields.hidden;
    setCustomPlatformMode(enabled);
    elements.submitAccount.disabled = true;
    if (enabled) elements.customPlatformUrl.focus();
  });
  elements.customPlatformUrl.addEventListener('input', validateCustomPlatformUrl);
  elements.refreshAccounts.addEventListener('click', () => void refreshAccounts());
  elements.statusCheckDialog.addEventListener('cancel', (event) => event.preventDefault());
  document.addEventListener('click', (event) => {
    if (!state.openAccountMenuId || event.target.closest('.account-menu-area')) return;
    state.openAccountMenuId = null;
    renderAccounts();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !state.openAccountMenuId) return;
    const accountId = state.openAccountMenuId;
    state.openAccountMenuId = null;
    renderAccounts();
    requestAnimationFrame(() => {
      const currentItem = [...elements.accountList.children].find(
        (child) => child.dataset.accountId === accountId
      );
      const trigger = currentItem?.querySelector('.account-menu-trigger');
      if (trigger) trigger.focus();
    });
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
    renderPublishAccounts();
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
    renderPublishAccounts();

    const pending = accountFor(state.pendingAutoOpenAccountId);
    if (state.pendingAutoOpenAccountId && !pending) state.pendingAutoOpenAccountId = null;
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
