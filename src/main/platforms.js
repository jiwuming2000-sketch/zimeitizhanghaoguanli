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
    authCookieNames: ['kuaishou.server.web_st', 'kuaishou.server.web_ph', 'userId']
  }
});

function getPlatform(platformId) {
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
  const authNames = new Set(platform.authCookieNames.map((name) => name.toLowerCase()));
  const hasAuthCookie = cookies.some(
    (cookie) => cookie && typeof cookie.name === 'string' && authNames.has(cookie.name.toLowerCase())
  );

  // The non-root creator paths are post-login destinations for these adapters.
  // Ambiguous roots (and Kuaishou's public /profile page) additionally require a
  // known authentication cookie so a public login shell cannot become a false success.
  const isCreatorRoot = url.pathname === '/' || url.pathname === '';
  const isKuaishouProfile = platformId === 'kuaishou' && /^\/profile\/?$/i.test(url.pathname);
  const trustedSuccessPath =
    hasSuccessPath && (!platform.successPathRequiresCookie || hasAuthCookie);
  return trustedSuccessPath || (hasAuthCookie && (isCreatorRoot || isKuaishouProfile));
}

module.exports = {
  detectAuthenticated,
  getPlatform,
  isAllowedPlatformUrl,
  listPlatforms
};
