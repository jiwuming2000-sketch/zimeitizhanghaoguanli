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

test('updates are allow-listed and persist after reload', async () => {
  await withStore(async ({ store, filePath }) => {
    const created = await store.create({ platformId: 'bilibili', label: '' });
    await store.update(created.id, {
      status: 'connected',
      label: 'B站主账号',
      lastUrl: 'https://member.bilibili.com/platform/home',
      password: 'must-not-be-stored'
    });

    const reloaded = new AccountStore(filePath);
    await reloaded.load();
    const account = reloaded.get(created.id);
    assert.equal(account.status, 'connected');
    assert.equal(account.label, 'B站主账号');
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
