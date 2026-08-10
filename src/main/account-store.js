'use strict';

const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { getPlatform } = require('./platforms');

const VALID_STATUSES = new Set(['pending', 'connected', 'needs_login', 'error']);

class AccountStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.accounts = [];
    this.writeQueue = Promise.resolve();
  }

  async load() {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      this.accounts = Array.isArray(parsed.accounts)
        ? parsed.accounts.filter((account) => this.#isStoredAccount(account))
        : [];
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      this.accounts = [];
      await this.#persist();
    }
    return this.list();
  }

  list() {
    return this.accounts.map((account) => ({ ...account }));
  }

  get(accountId) {
    const account = this.accounts.find(({ id }) => id === accountId);
    return account ? { ...account } : null;
  }

  async create({ platformId, label }) {
    if (!getPlatform(platformId)) throw new Error('不支持的媒体平台');

    const now = new Date().toISOString();
    const id = randomUUID();
    const safeLabel = typeof label === 'string' ? label.trim().slice(0, 40) : '';
    const account = {
      id,
      platformId,
      label: safeLabel,
      groupId: 'default',
      sessionPartition: `persist:media-account-${id}`,
      status: 'pending',
      lastUrl: '',
      errorMessage: '',
      createdAt: now,
      updatedAt: now,
      lastCheckedAt: null
    };

    this.accounts.push(account);
    await this.#persist();
    return { ...account };
  }

  async update(accountId, changes) {
    const index = this.accounts.findIndex(({ id }) => id === accountId);
    if (index === -1) throw new Error('账号不存在');

    const allowed = {};
    if (typeof changes.label === 'string') allowed.label = changes.label.trim().slice(0, 40);
    if (VALID_STATUSES.has(changes.status)) allowed.status = changes.status;
    if (typeof changes.lastUrl === 'string') allowed.lastUrl = changes.lastUrl.slice(0, 2048);
    if (typeof changes.errorMessage === 'string') {
      allowed.errorMessage = changes.errorMessage.trim().slice(0, 240);
    }
    if (changes.lastCheckedAt === null || typeof changes.lastCheckedAt === 'string') {
      allowed.lastCheckedAt = changes.lastCheckedAt;
    }

    this.accounts[index] = {
      ...this.accounts[index],
      ...allowed,
      updatedAt: new Date().toISOString()
    };
    await this.#persist();
    return { ...this.accounts[index] };
  }

  async remove(accountId) {
    const index = this.accounts.findIndex(({ id }) => id === accountId);
    if (index === -1) return false;
    this.accounts.splice(index, 1);
    await this.#persist();
    return true;
  }

  #isStoredAccount(account) {
    return Boolean(
      account &&
        typeof account.id === 'string' &&
        getPlatform(account.platformId) &&
        typeof account.sessionPartition === 'string' &&
        account.sessionPartition === `persist:media-account-${account.id}` &&
        VALID_STATUSES.has(account.status)
    );
  }

  async #persist() {
    const payload = `${JSON.stringify({ version: 1, accounts: this.accounts }, null, 2)}\n`;
    this.writeQueue = this.writeQueue.then(() => fs.writeFile(this.filePath, payload, 'utf8'));
    await this.writeQueue;
  }
}

module.exports = { AccountStore };
