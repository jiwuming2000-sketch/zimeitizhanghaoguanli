'use strict';

const PLATFORM_DEFINITIONS = Object.freeze({
  douyin: {
    id: 'douyin',
    name: '抖音',
    iconText: '抖',
    color: '#171717',
    loginUrl: 'https://creator.douyin.com/',
    homeUrl: 'https://creator.douyin.com/creator-micro/home',
    authenticationHosts: ['creator.douyin.com'],
    successPathRequiresCookie: false,
    allowedHostSuffixes: ['douyin.com', 'bytedance.com', 'snssdk.com'],
    successPaths: [/^\/creator-micro\/(home|content|data|manage)/i],
    loginPaths: [/\/login/i, /\/passport/i],
    profileSelectors: {
      nickname: ['[class*="user-name"]', '[class*="userName"]', '[class*="nickname"]'],
      avatar: ['[class*="avatar"] img', 'img[class*="avatar"]']
    },
    profileImageHostSuffixes: ['douyin.com', 'douyinpic.com', 'byteimg.com'],
    authCookieNames: [
      'sessionid',
      'sessionid_ss',
      'sid_guard',
      'sid_tt',
      'uid_tt',
      'uid_tt_ss',
      'passport_auth_status',
      'passport_auth_status_ss'
    ]
  },
  xiaohongshu: {
    id: 'xiaohongshu',
    name: '小红书',
    iconText: '红',
    color: '#ff2442',
    loginUrl: 'https://creator.xiaohongshu.com/',
    homeUrl: 'https://creator.xiaohongshu.com/new/home',
    authenticationHosts: ['creator.xiaohongshu.com'],
    successPathRequiresCookie: false,
    allowedHostSuffixes: ['xiaohongshu.com', 'xhscdn.com'],
    successPaths: [/^\/new\/(home|note-manager|publish)/i],
    loginPaths: [/\/login/i],
    profileSelectors: {
      nickname: ['[class*="user-name"]', '[class*="userName"]', '[class*="nickname"]'],
      avatar: ['[class*="avatar"] img', 'img[class*="avatar"]']
    },
    profileImageHostSuffixes: ['xiaohongshu.com', 'xhscdn.com'],
    authCookieNames: [
      'web_session',
      'websectiga',
      'access-token-creator',
      'galaxy_creator_session_id'
    ]
  },
  bilibili: {
    id: 'bilibili',
    name: 'B站',
    iconText: 'B',
    color: '#00aeec',
    loginUrl: 'https://member.bilibili.com/platform/home',
    homeUrl: 'https://member.bilibili.com/platform/home',
    authenticationHosts: ['member.bilibili.com'],
    successPathRequiresCookie: true,
    allowedHostSuffixes: ['bilibili.com', 'biligame.com'],
    successPaths: [/^\/platform\/(home|upload|manage)/i],
    loginPaths: [/\/login/i, /\/passport/i],
    profileSelectors: {
      nickname: ['.user-name', '.nickname', '[class*="userName"]', '[class*="user-name"]'],
      avatar: ['.avatar img', '[class*="avatar"] img', 'img[class*="avatar"]']
    },
    profileImageHostSuffixes: ['bilibili.com', 'hdslb.com'],
    authCookieNames: ['SESSDATA', 'DedeUserID', 'bili_jct']
  },
  kuaishou: {
    id: 'kuaishou',
    name: '快手',
    iconText: '快',
    color: '#ff5000',
    loginUrl: 'https://cp.kuaishou.com/',
    homeUrl: 'https://cp.kuaishou.com/',
    authenticationHosts: ['cp.kuaishou.com'],
    successPathRequiresCookie: true,
    allowedHostSuffixes: ['kuaishou.com', 'gifshow.com'],
    successPaths: [/^\/(article|dashboard|data|manage)/i],
    loginPaths: [/\/login/i, /\/passport/i],
    profileSelectors: {
      nickname: ['[class*="user-name"]', '[class*="userName"]', '[class*="nickname"]'],
      avatar: ['[class*="avatar"] img', 'img[class*="avatar"]']
    },
    profileImageHostSuffixes: ['kuaishou.com', 'gifshow.com', 'kwimgs.com'],
    authCookieNames: ['kuaishou.server.web_st', 'kuaishou.server.web_ph', 'userId']
  },
  shipinhao: {
    id: 'shipinhao',
    name: '视频号',
    iconText: '视',
    color: '#07c160',
    loginUrl: 'https://channels.weixin.qq.com/platform',
    homeUrl: 'https://channels.weixin.qq.com/platform',
    authenticationHosts: ['channels.weixin.qq.com'],
    manualAuthentication: true,
    successPathRequiresCookie: true,
    allowedHostSuffixes: ['weixin.qq.com', 'qq.com'],
    successPaths: [],
    loginPaths: [],
    profileSelectors: {
      nickname: ['[class*="nickname"]', '[class*="user-name"]', '[class*="userName"]'],
      avatar: ['[class*="avatar"] img', 'img[class*="avatar"]']
    },
    profileImageHostSuffixes: ['weixin.qq.com', 'qlogo.cn'],
    authCookieNames: []
  }
});

const CUSTOM_PLATFORM_DEFINITION = Object.freeze({
  id: 'custom',
  name: '自定义平台',
  iconText: '自',
  color: '#68707c',
  manualAuthentication: true,
  loginPaths: []
});

function getPlatform(platformId) {
  if (platformId === 'custom') return CUSTOM_PLATFORM_DEFINITION;
  return PLATFORM_DEFINITIONS[platformId] || null;
}

function listPlatforms() {
  return Object.values(PLATFORM_DEFINITIONS).map(({ id, name, iconText, color }) => ({
    id,
    name,
    iconText,
    color
  }));
}

function normalizeCustomUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    throw new Error('请输入自定义平台网址');
  }
  if (rawUrl.trim().length > 2048) throw new Error('自定义平台网址过长');

  let url;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new Error('请输入完整有效的网址');
  }
  if (url.protocol !== 'https:') throw new Error('自定义平台仅支持 HTTPS 网址');
  if (!url.hostname || url.username || url.password) throw new Error('自定义平台网址无效');
  url.hash = '';
  return url.href;
}

function getAccountPlatform(account) {
  if (!account || typeof account !== 'object') return null;
  const platform = getPlatform(account.platformId);
  if (!platform || account.platformId !== 'custom') return platform;

  try {
    const customUrl = normalizeCustomUrl(account.customUrl);
    const url = new URL(customUrl);
    return {
      ...platform,
      name: url.hostname,
      loginUrl: customUrl,
      homeUrl: customUrl
    };
  } catch {
    return null;
  }
}

function isAllowedAccountUrl(account, rawUrl) {
  if (!account || typeof account !== 'object') return false;
  if (account.platformId !== 'custom') return isAllowedPlatformUrl(account.platformId, rawUrl);
  try {
    const url = new URL(rawUrl);
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function isAllowedPlatformUrl(platformId, rawUrl) {
  const platform = getPlatform(platformId);
  if (!platform) return false;

  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'https:') return false;
    const hostname = url.hostname.toLowerCase();
    return platform.allowedHostSuffixes.some(
      (suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`)
    );
  } catch {
    return false;
  }
}

function detectAuthenticated(platformId, rawUrl, cookies = []) {
  const platform = getPlatform(platformId);
  if (!platform || !isAllowedPlatformUrl(platformId, rawUrl)) return false;

  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }

  if (!platform.authenticationHosts.includes(url.hostname.toLowerCase())) return false;
  if (platform.loginPaths.some((pattern) => pattern.test(url.pathname))) return false;

  const hasSuccessPath = platform.successPaths.some((pattern) => pattern.test(url.pathname));
  const hasAuthCookie = hasAuthenticationCookie(platformId, cookies);

  // The non-root creator paths are post-login destinations for these adapters.
  // Ambiguous roots (and Kuaishou's public /profile page) additionally require a
  // known authentication cookie so a public login shell cannot become a false success.
  const isCreatorRoot = url.pathname === '/' || url.pathname === '';
  const isKuaishouProfile = platformId === 'kuaishou' && /^\/profile\/?$/i.test(url.pathname);
  const trustedSuccessPath =
    hasSuccessPath && (!platform.successPathRequiresCookie || hasAuthCookie);
  return trustedSuccessPath || (hasAuthCookie && (isCreatorRoot || isKuaishouProfile));
}

function hasAuthenticationCookie(platformId, cookies = []) {
  const platform = getPlatform(platformId);
  if (!platform || !Array.isArray(platform.authCookieNames) || platform.authCookieNames.length === 0) {
    return false;
  }
  const authNames = new Set(platform.authCookieNames.map((name) => name.toLowerCase()));
  return cookies.some(
    (cookie) => cookie && typeof cookie.name === 'string' && authNames.has(cookie.name.toLowerCase())
  );
}

module.exports = {
  detectAuthenticated,
  getAccountPlatform,
  getPlatform,
  hasAuthenticationCookie,
  isAllowedAccountUrl,
  isAllowedPlatformUrl,
  listPlatforms,
  normalizeCustomUrl
};
