'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  fetchAvatarDataUrl,
  isSafeAvatarDataUrl,
  normalizeNickname,
  parseBilibiliProfile,
  refreshAccountProfile,
  shouldRefreshAccountProfile
} = require('../src/main/profile-extractor');

test('Bilibili profile payload exposes only nickname and avatar when logged in', () => {
  assert.deepEqual(
    parseBilibiliProfile({
      data: { isLogin: true, uname: '测试昵称', face: 'https://i0.hdslb.com/avatar.png' }
    }),
    { nickname: '测试昵称', avatarUrl: 'https://i0.hdslb.com/avatar.png' }
  );
  assert.deepEqual(parseBilibiliProfile({ data: { isLogin: false } }), {});
});

test('nickname cleanup rejects platform placeholders', () => {
  assert.equal(normalizeNickname('  测试   昵称  ', 'B站'), '测试 昵称');
  assert.equal(normalizeNickname('B站账号', 'B站'), '');
});

test('avatar download accepts a small whitelisted image and rejects other hosts', async () => {
  const partitionSession = {
    async fetch() {
      return new Response(Buffer.from('avatar'), {
        status: 200,
        headers: { 'content-type': 'image/png' }
      });
    }
  };
  const dataUrl = await fetchAvatarDataUrl(
    'https://i0.hdslb.com/avatar.png',
    ['hdslb.com'],
    partitionSession
  );
  assert.equal(dataUrl, 'data:image/png;base64,YXZhdGFy');
  assert.equal(isSafeAvatarDataUrl(dataUrl), true);
  assert.equal(
    await fetchAvatarDataUrl('https://example.com/avatar.png', ['hdslb.com'], partitionSession),
    ''
  );
});

test('Bilibili profile refresh combines the isolated session profile and avatar', async () => {
  let requestCount = 0;
  const partitionSession = {
    async fetch() {
      requestCount += 1;
      if (requestCount === 1) {
        return new Response(
          JSON.stringify({
            data: {
              isLogin: true,
              uname: '测试昵称',
              face: 'http://i0.hdslb.com/avatar.png'
            }
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(Buffer.from('avatar'), {
        status: 200,
        headers: { 'content-type': 'image/png' }
      });
    }
  };
  const changes = await refreshAccountProfile({
    account: { platformId: 'bilibili', label: '', avatarDataUrl: '' },
    webContents: null,
    partitionSession
  });
  assert.equal(changes.label, '测试昵称');
  assert.equal(changes.avatarDataUrl, 'data:image/png;base64,YXZhdGFy');
  assert.match(changes.profileUpdatedAt, /^\d{4}-\d{2}-\d{2}T/);
});

test('profile refresh is skipped only for recent complete platform data', () => {
  const now = Date.parse('2026-08-12T10:00:00.000Z');
  const account = {
    platformId: 'bilibili',
    label: '测试昵称',
    avatarDataUrl: 'data:image/png;base64,YXZhdGFy',
    profileUpdatedAt: '2026-08-12T09:00:00.000Z'
  };
  assert.equal(shouldRefreshAccountProfile(account, now), false);
  assert.equal(shouldRefreshAccountProfile({ ...account, avatarDataUrl: '' }, now), true);
  assert.equal(shouldRefreshAccountProfile({ ...account, label: 'B站账号' }, now), true);
  assert.equal(shouldRefreshAccountProfile({ ...account, platformId: 'custom' }, now), false);
});
