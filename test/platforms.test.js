'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  detectAuthenticated,
  getAccountPlatform,
  getPlatform,
  hasAuthenticationCookie,
  isAllowedAccountUrl,
  isAllowedPlatformUrl,
  listPlatforms,
  normalizeCustomUrl
} = require('../src/main/platforms');

test('the five requested platforms are exposed in display order', () => {
  assert.deepEqual(
    listPlatforms().map(({ id }) => id),
    ['douyin', 'xiaohongshu', 'bilibili', 'kuaishou', 'shipinhao']
  );
});

test('platform lookup rejects unknown ids', () => {
  assert.equal(getPlatform('douyin').name, '抖音');
  assert.equal(getPlatform('shipinhao').name, '视频号');
  assert.equal(getPlatform('unknown'), null);
});

test('WeChat Channels uses its official HTTPS creator entry', () => {
  assert.equal(
    isAllowedPlatformUrl('shipinhao', 'https://channels.weixin.qq.com/platform'),
    true
  );
  assert.equal(
    isAllowedPlatformUrl('shipinhao', 'https://channels.weixin.qq.com.evil.example/platform'),
    false
  );
});

test('custom platform accepts only normalized HTTPS URLs', () => {
  assert.equal(normalizeCustomUrl(' https://example.com/login#step '), 'https://example.com/login');
  assert.throws(() => normalizeCustomUrl('http://example.com/login'), /仅支持 HTTPS/);
  assert.throws(() => normalizeCustomUrl('https://user:secret@example.com/'), /网址无效/);
  assert.throws(() => normalizeCustomUrl('not-a-url'), /完整有效/);

  const account = { platformId: 'custom', customUrl: 'https://example.com/login' };
  assert.equal(getAccountPlatform(account).name, 'example.com');
  assert.equal(isAllowedAccountUrl(account, 'https://accounts.example.net/callback'), true);
  assert.equal(isAllowedAccountUrl(account, 'http://example.com/'), false);
});

test('official domains and subdomains are allowed without suffix confusion', () => {
  assert.equal(isAllowedPlatformUrl('douyin', 'https://creator.douyin.com/'), true);
  assert.equal(isAllowedPlatformUrl('douyin', 'https://passport.douyin.com/login'), true);
  assert.equal(isAllowedPlatformUrl('douyin', 'https://douyin.com.evil.example/login'), false);
  assert.equal(isAllowedPlatformUrl('douyin', 'http://creator.douyin.com/'), false);
  assert.equal(isAllowedPlatformUrl('douyin', 'javascript:alert(1)'), false);
  assert.equal(isAllowedPlatformUrl('unknown', 'https://creator.douyin.com/'), false);
});

test('a confirmed post-login creator path is an authenticated signal', () => {
  assert.equal(
    detectAuthenticated('xiaohongshu', 'https://creator.xiaohongshu.com/new/home', []),
    true
  );
});

test('known auth cookie plus creator path is treated as logged in', () => {
  assert.equal(
    detectAuthenticated('xiaohongshu', 'https://creator.xiaohongshu.com/new/home', [
      { name: 'web_session' }
    ]),
    true
  );
  assert.equal(
    detectAuthenticated('bilibili', 'https://member.bilibili.com/platform/home', [
      { name: 'SESSDATA' }
    ]),
    true
  );
});

test('background session checks recognize only known authentication cookie names', () => {
  assert.equal(hasAuthenticationCookie('bilibili', [{ name: 'SESSDATA' }]), true);
  assert.equal(hasAuthenticationCookie('bilibili', [{ name: 'unrelated' }]), false);
  assert.equal(hasAuthenticationCookie('shipinhao', [{ name: 'session' }]), false);
  assert.equal(hasAuthenticationCookie('unknown', [{ name: 'SESSDATA' }]), false);
});

test('Bilibili creator entry requires its authentication cookie', () => {
  assert.equal(
    detectAuthenticated('bilibili', 'https://member.bilibili.com/platform/home', []),
    false
  );
  assert.equal(
    detectAuthenticated('bilibili', 'https://member.bilibili.com/platform/home', [
      { name: 'SESSDATA' }
    ]),
    true
  );
});

test('navigation-only related domains can never assert authentication', () => {
  assert.equal(
    detectAuthenticated('douyin', 'https://example.bytedance.com/creator-micro/home', []),
    false
  );
  assert.equal(
    detectAuthenticated('xiaohongshu', 'https://static.xhscdn.com/new/home', []),
    false
  );
  assert.equal(
    detectAuthenticated('bilibili', 'https://example.biligame.com/platform/home', [
      { name: 'SESSDATA' }
    ]),
    false
  );
  assert.equal(
    detectAuthenticated('kuaishou', 'https://example.gifshow.com/dashboard', [
      { name: 'kuaishou.server.web_st' }
    ]),
    false
  );
});

test('login paths and unrelated official pages do not count as authenticated', () => {
  assert.equal(
    detectAuthenticated('xiaohongshu', 'https://creator.xiaohongshu.com/login', [
      { name: 'web_session' }
    ]),
    false
  );
  assert.equal(
    detectAuthenticated('bilibili', 'https://www.bilibili.com/video/BV1', [
      { name: 'SESSDATA' }
    ]),
    false
  );
});

test('Kuaishou creator root requires its auth cookie', () => {
  assert.equal(detectAuthenticated('kuaishou', 'https://cp.kuaishou.com/', []), false);
  assert.equal(detectAuthenticated('kuaishou', 'https://cp.kuaishou.com/profile', []), false);
  assert.equal(
    detectAuthenticated('kuaishou', 'https://cp.kuaishou.com/profile', [
      { name: 'kuaishou.server.web_st' }
    ]),
    true
  );
});
