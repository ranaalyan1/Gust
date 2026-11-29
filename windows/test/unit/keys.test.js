'use strict';
/*
 * The key vault and the provider list that the setup page renders.
 * No safeStorage here, so keys take the documented plain-base64 fallback path.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { SettingsStore } = require('../../src/main/settings');
const { PROVIDERS, provider, PROVIDER_IDS } = require('../../src/main/providers');

function storeWith(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clicky-keys-'));
  return { store: new SettingsStore(path.join(dir, 's.json'), null, env), dir };
}

test('keys round trip through the vault', () => {
  const { store } = storeWith();
  assert.equal(store.getKey('model'), '');
  store.setKey('model', 'gsk_abc');
  assert.equal(store.getKey('model'), 'gsk_abc');
  assert.equal(store.hasKey('model'), true);
  store.setKey('model', '');
  assert.equal(store.hasKey('model'), false);
});

test('each provider gets its own slot', () => {
  const { store } = storeWith();
  store.setKey('model', 'm-key');
  store.setKey('search', 'b-key');
  assert.equal(store.getKey('model'), 'm-key');
  assert.equal(store.getKey('search'), 'b-key');
  assert.equal(store.getKey('tts'), '');
});

test('an environment variable wins over a stored key', () => {
  const { store } = storeWith({ GROQ_API_KEY: 'from-env' });
  store.setKey('model', 'from-vault');
  assert.equal(store.getKey('model'), 'from-env');
  assert.equal(store.keysPublic().model.fromEnv, true);
});

test('the legacy single-key slot is still readable as the model key', () => {
  const { store } = storeWith();
  store.setApiKey('legacy-key');
  assert.equal(store.getKey('model'), 'legacy-key');
  assert.equal(store.getApiKey(), 'legacy-key');
  // writing through the new path clears the legacy slot
  store.setKey('model', 'new-key');
  assert.equal(store.all().groqApiKeyEncrypted, '');
  assert.equal(store.getKey('model'), 'new-key');
});

test('the public settings expose presence, never a key value', () => {
  const { store } = storeWith();
  store.setKey('model', 'super-secret');
  const pub = store.getPublic();
  assert.equal(pub.keys.model.set, true);
  assert.equal(pub.keys.search.set, false);
  const json = JSON.stringify(pub);
  assert.ok(!json.includes('super-secret'), 'key must not leak into renderer settings');
  assert.ok(!('keysEncrypted' in pub));
  assert.ok(!('groqApiKeyEncrypted' in pub));
});

test('keys survive a reload from disk', () => {
  const { store, dir } = storeWith();
  store.setKey('search', 'brave-key');
  const again = new SettingsStore(path.join(dir, 's.json'), null, {});
  assert.equal(again.getKey('search'), 'brave-key');
});

test('the provider list is coherent: model required, the rest optional', () => {
  assert.deepEqual(PROVIDER_IDS, ['model', 'search', 'stt', 'tts']);
  assert.equal(provider('model').required, true);
  for (const p of PROVIDERS) {
    assert.ok(p.name && p.hint, p.id + ' needs a name and a hint');
    assert.ok(Array.isArray(p.env) && p.env.length, p.id + ' needs an env fallback');
  }
  assert.equal(provider('nope'), null);
});

test('there is no sign-in surface left in the settings defaults', () => {
  const { store } = storeWith();
  const all = store.all();
  assert.ok(!('hasSubmittedEmail' in all));
  assert.ok(!('email' in all));
});
