'use strict';

const { getPlatform } = require('./platforms');

const MAX_AVATAR_BYTES = 512 * 1024;
const MAX_AVATAR_DATA_URL_LENGTH = 750000;
const PROFILE_REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;
const SAFE_IMAGE_TYPES = new Set(['image/gif', 'image/jpeg', 'image/png', 'image/webp']);

function shouldRefreshAccountProfile(account, now = Date.now()) {
  if (!account || account.platformId === 'custom') return false;
  const platform = getPlatform(account.platformId);
  if (
    !platform ||
    !normalizeNickname(account.label, platform.name) ||
    !isSafeAvatarDataUrl(account.avatarDataUrl)
  ) {
    return true;
  }
  const updatedAt = Date.parse(account.profileUpdatedAt || '');
  return !Number.isFinite(updatedAt) || now - updatedAt >= PROFILE_REFRESH_INTERVAL_MS;
}

async function refreshAccountProfile({ account, webContents, partitionSession }) {
  if (!shouldRefreshAccountProfile(account)) return {};
  const platform = getPlatform(account.platformId);
  if (!platform) return {};

  let profile = {};
  if (account.platformId === 'bilibili') {
    profile = await readBilibiliProfile(partitionSession).catch(() => ({}));
  }
  if (!profile.nickname || !profile.avatarUrl) {
    const pageProfile = await readProfileFromPage(webContents, platform).catch(() => ({}));
    profile = {
      nickname: profile.nickname || pageProfile.nickname,
      avatarUrl: profile.avatarUrl || pageProfile.avatarUrl
    };
  }

  const changes = {};
  const nickname = normalizeNickname(profile.nickname, platform.name);
  if (nickname) changes.label = nickname;

  const avatarDataUrl = await fetchAvatarDataUrl(
    profile.avatarUrl,
    platform.profileImageHostSuffixes,
    partitionSession
  ).catch(() => '');
  if (avatarDataUrl) changes.avatarDataUrl = avatarDataUrl;
  if (changes.label || changes.avatarDataUrl) {
    changes.profileUpdatedAt = new Date().toISOString();
  }
  return changes;
}

async function readBilibiliProfile(partitionSession) {
  if (!partitionSession || typeof partitionSession.fetch !== 'function') return {};
  const response = await partitionSession.fetch('https://api.bilibili.com/x/web-interface/nav', {
    credentials: 'include',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) return {};
  return parseBilibiliProfile(await response.json());
}

function parseBilibiliProfile(payload) {
  const data = payload && payload.data;
  if (!data || data.isLogin !== true) return {};
  return {
    nickname: typeof data.uname === 'string' ? data.uname : '',
    avatarUrl: typeof data.face === 'string' ? data.face : ''
  };
}

async function readProfileFromPage(webContents, platform) {
  if (!webContents || webContents.isDestroyed() || !platform.profileSelectors) return {};
  const selectorPayload = JSON.stringify(platform.profileSelectors);
  return webContents.executeJavaScript(`(() => {
    const selectors = ${selectorPayload};
    const readText = (element) => {
      if (!element) return '';
      return (element.textContent || element.getAttribute('aria-label') || element.title || '').trim();
    };
    const findText = () => {
      for (const selector of selectors.nickname || []) {
        try {
          const value = readText(document.querySelector(selector));
          if (value) return value;
        } catch {}
      }
      return '';
    };
    const findImage = () => {
      for (const selector of selectors.avatar || []) {
        try {
          const image = document.querySelector(selector);
          const value = image && (image.currentSrc || image.src || image.getAttribute('src'));
          if (value) return value;
        } catch {}
      }
      return '';
    };
    return { nickname: findText(), avatarUrl: findImage() };
  })()`, true);
}

async function fetchAvatarDataUrl(rawUrl, allowedHostSuffixes, partitionSession) {
  if (isSafeAvatarDataUrl(rawUrl)) return rawUrl;
  if (!partitionSession || typeof partitionSession.fetch !== 'function') return '';

  let url;
  try {
    url = new URL(typeof rawUrl === 'string' && rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl);
  } catch {
    return '';
  }
  if (!isAllowedHost(url.hostname, allowedHostSuffixes)) return '';
  if (url.protocol === 'http:') url.protocol = 'https:';
  if (url.protocol !== 'https:') return '';

  const response = await partitionSession.fetch(url.href, {
    credentials: 'include',
    headers: { Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif' },
    redirect: 'error',
    signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) return '';
  const contentType = (response.headers.get('content-type') || '').split(';')[0].toLowerCase();
  if (!SAFE_IMAGE_TYPES.has(contentType)) return '';
  const declaredLength = Number(response.headers.get('content-length') || 0);
  if (declaredLength > MAX_AVATAR_BYTES) return '';

  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_AVATAR_BYTES) return '';
  return `data:${contentType};base64,${bytes.toString('base64')}`;
}

function normalizeNickname(value, platformName = '') {
  if (typeof value !== 'string') return '';
  const nickname = value.replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!nickname || nickname === platformName || nickname === `${platformName}账号`) return '';
  return nickname;
}

function isAllowedHost(hostname, suffixes = []) {
  const normalized = String(hostname || '').toLowerCase();
  return suffixes.some((suffix) => normalized === suffix || normalized.endsWith(`.${suffix}`));
}

function isSafeAvatarDataUrl(value) {
  return Boolean(
    typeof value === 'string' &&
      value.length <= MAX_AVATAR_DATA_URL_LENGTH &&
      /^data:image\/(?:gif|jpeg|png|webp);base64,[a-z0-9+/]+=*$/i.test(value)
  );
}

module.exports = {
  fetchAvatarDataUrl,
  isSafeAvatarDataUrl,
  normalizeNickname,
  parseBilibiliProfile,
  refreshAccountProfile,
  shouldRefreshAccountProfile
};
