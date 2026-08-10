'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  detectAuthenticated,
  getPlatform,
  isAllowedPlatformUrl,
  listPlatforms
} = require('../src/main/platforms');

test('only the four requested platforms are exposed', () => {
  assert.deepEqual(
    listPlatforms().map(({ id }) => id),
    ['douyin', 'xiaohongshu', 'bilibili', 'kuaishou']
  );
});

test('platform lookup rejects unknown ids', () => {
  assert.equal(getPlatform('douyin').name, '抖音');
  assert.equal(getPlatform('unknown'), null);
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
