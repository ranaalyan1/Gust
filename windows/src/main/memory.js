'use strict';
/*
 * Memory: the long-term store the companion and the agent both read from.
 *
 * Replaces the old `settings.memory` string array (last 40 facts, injected in
 * full into every prompt) with a small structured store:
 *
 *   - typed records (identity, preference, person, project, routine, event, note)
 *   - near-duplicate merging on write, so the same fact said twice stays one record
 *   - relevance recall (idf-weighted token overlap, length normalised) instead of
 *     dumping everything into the prompt
 *   - recency and usage boosts, so what actually gets used stays near the surface
 *   - consolidation and pruning, so the store does not grow without bound
 *
 * Deliberately dependency free and synchronous: it is a few hundred records, and
 * making it testable without Electron matters more than sharding it.
 */
const fs = require('fs');
const path = require('path');

const DAY = 24 * 60 * 60 * 1000;
const VERSION = 2;
const MAX_TEXT = 400;
const DEFAULT_MAX_RECORDS = 500;
const MERGE_SIMILARITY = 0.7;

const KINDS = ['identity', 'preference', 'person', 'project', 'routine', 'event', 'note'];

// Words that carry no retrieval signal. Kept small on purpose: over-filtering
// hurts recall more than a few noisy tokens do.
const STOP = new Set(
  ('a an the is are was were be been being am of to in on at for with and or but if then than that this these those ' +
    'it its i you he she they we my your his her their me him them do does did done have has had will would can could ' +
    'should may might must not no yes so as by from about into over under again just very really also too there here ' +
    'what when where which who whom why how').split(' ')
);

function normalize(text) {
  return String(text == null ? '' : text)
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(text) {
  const out = [];
  for (const t of normalize(text).split(' ')) {
    if (t.length > 1 && !STOP.has(t)) out.push(t);
  }
  return out;
}

function tokenSet(text) {
  return new Set(tokens(text));
}

function jaccard(a, b) {
  const A = a instanceof Set ? a : tokenSet(a);
  const B = b instanceof Set ? b : tokenSet(b);
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const t of A) if (B.has(t)) shared += 1;
  return shared / (A.size + B.size - shared);
}

function clampKind(kind) {
  return KINDS.includes(kind) ? kind : 'note';
}

function newId(now) {
  return 'm' + now.toString(36) + Math.random().toString(36).slice(2, 6);
}

function cleanText(text) {
  return String(text == null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
}

class MemoryStore {
  /**
   * @param {object} opts
   * @param {string} opts.file       path to the json file (usually in userData)
   * @param {Function} [opts.now]    injectable clock, ms since epoch
   * @param {number} [opts.maxRecords]
   */
  constructor(opts = {}) {
    this.file = opts.file || null;
    this.now = opts.now || (() => Date.now());
    this.maxRecords = opts.maxRecords || DEFAULT_MAX_RECORDS;
    this.records = [];
    this._loaded = false;
  }

  // ------------------------------------------------------------------ persistence

  load() {
    this._loaded = true;
    if (!this.file) return this;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const list = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.records) ? parsed.records : [];
      this.records = list.map((r) => this._coerce(r)).filter(Boolean);
    } catch (_) {
      this.records = [];
    }
    return this;
  }

  save() {
    if (!this.file) return this;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ version: VERSION, records: this.records }, null, 2));
    fs.renameSync(tmp, this.file);
    return this;
  }

  _coerce(raw) {
    if (!raw || typeof raw !== 'object') {
      // tolerate the legacy shape: a bare string in the array
      const text = cleanText(raw);
      if (!text) return null;
      const ts = this.now();
      return { id: newId(ts), text, kind: 'note', tags: [], weight: 1, uses: 0, createdAt: ts, updatedAt: ts, lastUsedAt: 0, source: 'legacy' };
    }
    const text = cleanText(raw.text);
    if (!text) return null;
    const ts = Number(raw.createdAt) || this.now();
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : newId(ts),
      text,
      kind: clampKind(raw.kind),
      tags: Array.isArray(raw.tags) ? raw.tags.filter((t) => typeof t === 'string').slice(0, 12) : [],
      weight: Number.isFinite(raw.weight) ? Number(raw.weight) : 1,
      uses: Number.isFinite(raw.uses) ? Number(raw.uses) : 0,
      createdAt: ts,
      updatedAt: Number(raw.updatedAt) || ts,
      lastUsedAt: Number(raw.lastUsedAt) || 0,
      source: typeof raw.source === 'string' ? raw.source : 'unknown',
      ...(Number.isFinite(raw.expiresAt) ? { expiresAt: Number(raw.expiresAt) } : {}),
    };
  }

  // ------------------------------------------------------------------ write path

  /**
   * Store a fact. A near-duplicate merges into the existing record instead of
   * creating a second one: the longer text wins, tags union, weight climbs.
   * @returns {{record: object, duplicate: boolean}}
   */
  remember(text, opts = {}) {
    const clean = cleanText(text);
    if (!clean) return { record: null, duplicate: false };
    const ts = this.now();
    const kind = clampKind(opts.kind);
    const tags = Array.isArray(opts.tags) ? opts.tags.filter((t) => typeof t === 'string').slice(0, 12) : [];
    const incoming = tokenSet(clean);

    let best = null;
    let bestScore = 0;
    for (const rec of this.records) {
      const score = jaccard(incoming, tokenSet(rec.text));
      if (score > bestScore) {
        bestScore = score;
        best = rec;
      }
    }

    if (best && bestScore >= MERGE_SIMILARITY) {
      if (clean.length > best.text.length) best.text = clean;
      best.weight = Math.min((best.weight || 1) + 0.5, 5);
      best.updatedAt = ts;
      if (opts.kind && clampKind(opts.kind) !== 'note') best.kind = kind;
      for (const t of tags) if (!best.tags.includes(t)) best.tags.push(t);
      best.tags = best.tags.slice(0, 12);
      this._enforceLimit(ts);
      return { record: best, duplicate: true };
    }

    const record = {
      id: newId(ts),
      text: clean,
      kind,
      tags,
      weight: 1,
      uses: 0,
      createdAt: ts,
      updatedAt: ts,
      lastUsedAt: 0,
      source: typeof opts.source === 'string' ? opts.source : 'user',
      ...(Number.isFinite(opts.expiresAt) ? { expiresAt: Number(opts.expiresAt) } : {}),
    };
    this.records.push(record);
    this._enforceLimit(ts);
    return { record, duplicate: false };
  }

  /** Import the old flat string array. Idempotent thanks to merge-on-write. */
  adoptLegacy(list) {
    if (!Array.isArray(list)) return 0;
    let added = 0;
    for (const item of list) {
      const { record, duplicate } = this.remember(item, { source: 'legacy' });
      if (record && !duplicate) added += 1;
    }
    return added;
  }

  /** Remove by id, or by text/query when given a non-id string. */
  forget(idOrQuery) {
    const key = String(idOrQuery == null ? '' : idOrQuery).trim();
    if (!key) return 0;
    const before = this.records.length;
    this.records = this.records.filter((r) => r.id !== key);
    if (this.records.length !== before) return before - this.records.length;
    const matches = this.recall(key, { limit: 1 });
    if (!matches.length) return 0;
    this.records = this.records.filter((r) => r.id !== matches[0].id);
    return 1;
  }

  /** Merge clusters of near-duplicates. Returns how many records were absorbed. */
  consolidate() {
    const ts = this.now();
    let absorbed = 0;
    let merged = true;
    while (merged) {
      merged = false;
      outer: for (let i = 0; i < this.records.length; i += 1) {
        for (let j = i + 1; j < this.records.length; j += 1) {
          const a = this.records[i];
          const b = this.records[j];
          if (jaccard(tokenSet(a.text), tokenSet(b.text)) < MERGE_SIMILARITY) continue;
          const keep = b.text.length > a.text.length ? b : a;
          const drop = keep === a ? b : a;
          keep.text = keep.text.length >= drop.text.length ? keep.text : drop.text;
          keep.weight = Math.min((keep.weight || 1) + (drop.weight || 1) * 0.5, 5);
          keep.uses = Math.max(keep.uses || 0, drop.uses || 0);
          keep.createdAt = Math.min(keep.createdAt, drop.createdAt);
          keep.updatedAt = ts;
          for (const t of drop.tags || []) if (!keep.tags.includes(t)) keep.tags.push(t);
          this.records = this.records.filter((r) => r !== drop);
          absorbed += 1;
          merged = true;
          break outer;
        }
      }
    }
    return absorbed;
  }

  /** Drop expired records and stale never-used ones, then enforce the cap. */
  prune() {
    const ts = this.now();
    const before = this.records.length;
    this.records = this.records.filter((r) => {
      if (Number.isFinite(r.expiresAt) && r.expiresAt <= ts) return false;
      const stale = (r.uses || 0) === 0 && (r.weight || 1) < 0.75 && ts - (r.updatedAt || r.createdAt) > 90 * DAY;
      return !stale;
    });
    this._enforceLimit(ts);
    return before - this.records.length;
  }

  _enforceLimit(ts) {
    if (this.records.length <= this.maxRecords) return;
    const ranked = this.records
      .map((r) => ({ r, s: (r.weight || 1) * (1 + Math.min(r.uses || 0, 10)) * Math.exp(-Math.max(0, ts - (r.updatedAt || r.createdAt)) / (90 * DAY)) }))
      .sort((x, y) => y.s - x.s);
    this.records = ranked.slice(0, this.maxRecords).map((x) => x.r);
  }

  // ------------------------------------------------------------------ read path

  /**
   * Rank records against a query. An empty query returns the most recent records,
   * which is what the settings panel wants.
   */
  recall(query, opts = {}) {
    const limit = Math.max(1, Math.min(Number(opts.limit) || 12, 100));
    const kinds = Array.isArray(opts.kinds) && opts.kinds.length ? new Set(opts.kinds.map(clampKind)) : null;
    const ts = this.now();
    const pool = kinds ? this.records.filter((r) => kinds.has(r.kind)) : this.records.slice();
    const qText = normalize(query);
    const qTokens = tokens(query);

    if (!qText) {
      return pool
        .slice()
        .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt))
        .slice(0, limit)
        .map((record) => ({ ...record, score: 0 }));
    }

    const N = pool.length || 1;
    const df = new Map();
    for (const rec of pool) {
      const set = tokenSet(rec.text);
      for (const t of qTokens) if (set.has(t)) df.set(t, (df.get(t) || 0) + 1);
    }

    const scored = [];
    for (const rec of pool) {
      const recTokens = tokens(rec.text);
      if (!recTokens.length) continue;
      const set = new Set(recTokens);
      let overlap = 0;
      for (const t of qTokens) {
        if (set.has(t)) overlap += Math.log(1 + N / (1 + (df.get(t) || 0)));
      }
      const phrase = qText.length > 3 && normalize(rec.text).includes(qText);
      if (!overlap && !phrase) continue;
      const recency = Math.exp(-Math.max(0, ts - (rec.updatedAt || rec.createdAt)) / (45 * DAY));
      const usage = Math.min(rec.uses || 0, 10) / 10;
      const weight = Math.min(rec.weight || 1, 5) / 5;
      const score = overlap / Math.sqrt(recTokens.length) + 0.15 * recency + 0.1 * usage + 0.05 * weight + (phrase ? 1.5 : 0);
      scored.push({ ...rec, score: Number(score.toFixed(4)) });
    }

    scored.sort((a, b) => b.score - a.score || (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
    const out = scored.slice(0, limit);
    if (opts.touch !== false) {
      for (const hit of out) {
        const rec = this.records.find((r) => r.id === hit.id);
        if (!rec) continue;
        rec.uses = (rec.uses || 0) + 1;
        rec.lastUsedAt = ts;
      }
    }
    return out;
  }

  list(opts = {}) {
    const limit = Math.max(1, Math.min(Number(opts.limit) || this.maxRecords, this.maxRecords));
    const kinds = Array.isArray(opts.kinds) && opts.kinds.length ? new Set(opts.kinds.map(clampKind)) : null;
    return this.records
      .filter((r) => !kinds || kinds.has(r.kind))
      .slice()
      .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt))
      .slice(0, limit);
  }

  get(id) {
    return this.records.find((r) => r.id === id) || null;
  }

  /** The block injected into a prompt: only what is relevant, grouped by kind. */
  render(opts = {}) {
    const limit = Number(opts.limit) || 14;
    const hits = this.recall(opts.query || '', { limit, touch: false });
    if (!hits.length) return '';
    const byKind = new Map();
    for (const hit of hits) {
      if (!byKind.has(hit.kind)) byKind.set(hit.kind, []);
      byKind.get(hit.kind).push(hit);
    }
    const order = KINDS.filter((k) => byKind.has(k));
    const lines = [];
    for (const kind of order) {
      const group = byKind.get(kind);
      lines.push(kind + ':');
      for (const rec of group) lines.push('- ' + rec.text);
    }
    return lines.join('\n');
  }
}

module.exports = {
  MemoryStore,
  KINDS,
  normalize,
  tokens,
  tokenSet,
  jaccard,
  MAX_TEXT,
  MERGE_SIMILARITY,
  DEFAULT_MAX_RECORDS,
};
