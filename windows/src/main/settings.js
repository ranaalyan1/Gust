'use strict';
const fs = require('fs');
const path = require('path');

const DEFAULT_SETTINGS = {
  groqBaseUrl: 'https://api.groq.com/openai/v1',
  groqApiKeyEncrypted: '', // legacy single-key slot, read as keys.model
  keysEncrypted: {}, // provider id -> encrypted key
  modelMode: 'fast', // fast = no reasoning, deep = thinking
  visionModel: 'qwen/qwen3.8-27b',
  agentModel: 'qwen/qwen3.8-27b',
  sttModel: 'whisper-large-v3-turbo',
  ttsProvider: 'groq', // groq | windows
  ttsModel: 'canopylabs/orpheus-v1-english',
  ttsVoice: 'autumn',
  captions: true,
  pushToTalkShortcut: 'ctrl+alt',
  cursorEnabled: true,
  hasCompletedOnboarding: false,
  launchAtLogin: true,
  coordinateSpace: 'normalized',
  useAccessibilityGrounding: true,
  hideFromCapture: true,
  playOnboardingMusic: true,
  micGranted: false,
  userName: '',
  persona: 'clicky', // clicky | jarvis (see persona.js)
  memoryEngine: {
    maxRecords: 500,
    recallLimit: 14, // how many memories ride along with one question
  },
  agent: {
    allowDrive: true,
    driveApproval: 'ask', // ask | auto
    commandApproval: 'ask', // ask | never
    maxSteps: 60,
  },
  routines: [],
  memory: [],
  jobs: [],
  chat: [],
};

function isPlainObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

function clone(value) {
  if (Array.isArray(value)) return value.map(clone);
  if (isPlainObject(value)) {
    const out = {};
    for (const k of Object.keys(value)) out[k] = clone(value[k]);
    return out;
  }
  return value;
}

function deepMerge(base, patch) {
  const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
  for (const key of Object.keys(patch || {})) {
    const v = patch[key];
    if (isPlainObject(v) && isPlainObject(out[key])) out[key] = deepMerge(out[key], v);
    else out[key] = v;
  }
  return out;
}

class SettingsStore {
  constructor(file, safeStorage, env = process.env) {
    this.file = file;
    this.safeStorage = safeStorage || null;
    this.env = env;
    this.data = clone(DEFAULT_SETTINGS);
    this.listeners = new Set();
    this._load();
  }

  _load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = deepMerge(clone(DEFAULT_SETTINGS), parsed);
    } catch (_) {
      this.data = clone(DEFAULT_SETTINGS);
    }
  }

  _save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _emit() {
    for (const fn of this.listeners) {
      try {
        fn(this.getPublic());
      } catch (_) {
        /* ignore */
      }
    }
  }

  get(key) {
    return this.data[key];
  }

  all() {
    return this.data;
  }

  set(patch) {
    this.data = deepMerge(this.data, patch);
    this._save();
    this._emit();
    return this.getPublic();
  }

  _encrypt(value) {
    const trimmed = String(value || '').trim();
    if (!trimmed) return '';
    if (this.safeStorage && this.safeStorage.isEncryptionAvailable()) {
      return this.safeStorage.encryptString(trimmed).toString('base64');
    }
    return 'plain:' + Buffer.from(trimmed, 'utf8').toString('base64');
  }

  _decrypt(enc) {
    if (!enc) return '';
    try {
      if (enc.startsWith('plain:')) return Buffer.from(enc.slice(6), 'base64').toString('utf8');
      if (this.safeStorage && this.safeStorage.isEncryptionAvailable()) {
        return this.safeStorage.decryptString(Buffer.from(enc, 'base64'));
      }
    } catch (_) {
      /* fallthrough */
    }
    return '';
  }

  /** Env var first, then the vault, then the legacy single-key slot. */
  getKey(id) {
    const { provider } = require('./providers');
    const spec = provider(id);
    for (const name of (spec && spec.env) || []) {
      const v = this.env && this.env[name];
      if (v && String(v).trim()) return String(v).trim();
    }
    const stored = (this.data.keysEncrypted || {})[id];
    if (stored) return this._decrypt(stored);
    if (id === 'model') return this._decrypt(this.data.groqApiKeyEncrypted);
    return '';
  }

  setKey(id, value) {
    if (!this.data.keysEncrypted) this.data.keysEncrypted = {};
    this.data.keysEncrypted[id] = this._encrypt(value);
    if (id === 'model') this.data.groqApiKeyEncrypted = ''; // migrated into the vault
    this._save();
    this._emit();
    return this.keysPublic();
  }

  hasKey(id) {
    return !!this.getKey(id);
  }

  /** What the renderer is allowed to see: presence, never the value. */
  keysPublic() {
    const { PROVIDERS } = require('./providers');
    const out = {};
    for (const spec of PROVIDERS) {
      out[spec.id] = {
        set: this.hasKey(spec.id),
        fromEnv: !!(spec.env || []).some((n) => this.env && String(this.env[n] || '').trim()),
      };
    }
    return out;
  }

  // Backwards-compatible aliases: the model provider is the old "api key".
  getApiKey() {
    return this.getKey('model');
  }

  setApiKey(key) {
    return this.setKey('model', key);
  }

  hasApiKey() {
    return this.hasKey('model');
  }

  getPublic() {
    const copy = JSON.parse(JSON.stringify(this.data));
    delete copy.groqApiKeyEncrypted;
    delete copy.keysEncrypted;
    delete copy.chat;
    copy.hasApiKey = this.hasApiKey();
    copy.keys = this.keysPublic();
    copy.apiKeyFromEnv = !!(this.env && this.env.GROQ_API_KEY);
    return copy;
  }

  reset() {
    this.data = clone(DEFAULT_SETTINGS);
    this._save();
    this._emit();
  }
}

module.exports = { SettingsStore, DEFAULT_SETTINGS, deepMerge };
