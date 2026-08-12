'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { AccountStore } = require('../src/main/account-store');

async function withStore(run) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'media-account-store-'));
  const filePath = path.join(directory, 'accounts.json');
  try {
    const store = new AccountStore(filePath);
    await store.load();
    await run({ store, filePath });
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

test('loading an empty store creates a versioned data file', async () => {
  await withStore(async ({ store, filePath }) => {
    assert.deepEqual(store.list(), []);
    const saved = JSON.parse(await fs.readFile(filePath, 'utf8'));
    assert.equal(saved.version, 1);
    assert.deepEqual(saved.accounts, []);
  });
});

test('same-platform accounts receive different persistent partitions', async () => {
  await withStore(async ({ store }) => {
    const first = await store.create({ platformId: 'douyin', label: ' 主账号 ' });
    const second = await store.create({ platformId: 'douyin', label: '副账号' });

    assert.equal(first.label, '主账号');
    assert.notEqual(first.id, second.id);
    assert.notEqual(first.sessionPartition, second.sessionPartition);
    assert.equal(first.sessionPartition, `persist:media-account-${first.id}`);
    assert.equal(first.groupId, 'default');
  });
});

test('unknown platforms are rejected', async () => {
  await withStore(async ({ store }) => {
    await assert.rejects(
      store.create({ platformId: 'unknown', label: 'test' }),
      /不支持的媒体平台/
    );
  });
});

test('custom platform URL is validated and persists with its isolated session', async () => {
  await withStore(async ({ store, filePath }) => {
    const created = await store.create({
      platformId: 'custom',
      label: '',
      customUrl: 'https://studio.example.com/login'
    });
    assert.equal(created.customUrl, 'https://studio.example.com/login');
    assert.equal(created.status, 'pending');
    assert.equal(created.sessionPartition, `persist:media-account-${created.id}`);

    const reloaded = new AccountStore(filePath);
    await reloaded.load();
    assert.equal(reloaded.get(created.id).customUrl, created.customUrl);
    await assert.rejects(
      store.create({ platformId: 'custom', customUrl: 'http://example.com' }),
      /仅支持 HTTPS/
    );
  });
});

test('updates are allow-listed and persist after reload', async () => {
  await withStore(async ({ store, filePath }) => {
    const created = await store.create({ platformId: 'bilibili', label: '' });
    await store.update(created.id, {
      status: 'connected',
      label: 'B站主账号',
      lastUrl: 'https://member.bilibili.com/platform/home',
      avatarDataUrl: 'data:image/png;base64,aGVsbG8=',
      profileUpdatedAt: '2026-08-12T08:00:00.000Z',
      password: 'must-not-be-stored'
    });

    const reloaded = new AccountStore(filePath);
    await reloaded.load();
    const account = reloaded.get(created.id);
    assert.equal(account.status, 'connected');
    assert.equal(account.label, 'B站主账号');
    assert.equal(account.avatarDataUrl, 'data:image/png;base64,aGVsbG8=');
    assert.equal(account.profileUpdatedAt, '2026-08-12T08:00:00.000Z');
    assert.equal('password' in account, false);
  });
});

test('remove deletes metadata from the persisted store', async () => {
  await withStore(async ({ store, filePath }) => {
    const created = await store.create({ platformId: 'kuaishou', label: '' });
    assert.equal(await store.remove(created.id), true);
    assert.equal(await store.remove(created.id), false);

    const saved = JSON.parse(await fs.readFile(filePath, 'utf8'));
    assert.deepEqual(saved.accounts, []);
  });
});

test('reorder persists top, up and down account movement', async () => {
  await withStore(async ({ store, filePath }) => {
    const first = await store.create({ platformId: 'douyin', label: '一' });
    const second = await store.create({ platformId: 'bilibili', label: '二' });
    const third = await store.create({ platformId: 'kuaishou', label: '三' });

    assert.equal(await store.reorder(third.id, 'top'), true);
    assert.equal(await store.reorder(second.id, 'up'), true);
    assert.equal(await store.reorder(third.id, 'down'), true);
    assert.deepEqual(store.list().map(({ id }) => id), [second.id, third.id, first.id]);
    assert.equal(await store.reorder(second.id, 'up'), false);

    const reloaded = new AccountStore(filePath);
    await reloaded.load();
    assert.deepEqual(reloaded.list().map(({ id }) => id), [second.id, third.id, first.id]);
    await assert.rejects(() => store.reorder(first.id, 'sideways'), /不支持的排序操作/);
  });
});
