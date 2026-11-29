'use strict';
/*
 * Memory store + persona: behaviour that the prompt depends on.
 * Uses a fake clock so recency and pruning are deterministic.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { MemoryStore, jaccard, tokenSet, KINDS } = require('../../src/main/memory');
const { personaVoice, personaId, PERSONAS } = require('../../src/main/persona');
const P = require('../../src/main/prompts');

const DAY = 24 * 60 * 60 * 1000;
const T0 = 1_800_000_000_000;

function storeAt(now = T0, extra = {}) {
  let clock = now;
  const store = new MemoryStore(Object.assign({ now: () => clock }, extra));
  store.setClock = (t) => {
    clock = t;
  };
  return store;
}

test('remember stores a typed record with timestamps', () => {
  const m = storeAt();
  const { record, duplicate } = m.remember('prefers tea over coffee', { kind: 'preference' });
  assert.equal(duplicate, false);
  assert.equal(record.kind, 'preference');
  assert.equal(record.text, 'prefers tea over coffee');
  assert.equal(record.createdAt, T0);
  assert.equal(record.uses, 0);
  assert.ok(record.id.startsWith('m'));
  assert.equal(m.records.length, 1);
});

test('empty and oversized input is handled', () => {
  const m = storeAt();
  assert.equal(m.remember('   ').record, null);
  const long = m.remember('x'.repeat(900)).record;
  assert.equal(long.text.length, 400);
});

test('a rephrased fact merges instead of duplicating', () => {
  const m = storeAt();
  m.remember('prefers tea over coffee');
  const { record, duplicate } = m.remember('prefers tea over coffee.');
  assert.equal(duplicate, true);
  assert.equal(m.records.length, 1);
  assert.equal(record.weight, 1.5, 'weight climbs on repeat');
});

test('a different fact does not merge', () => {
  const m = storeAt();
  m.remember('prefers tea over coffee');
  m.remember('works as a backend engineer');
  assert.equal(m.records.length, 2);
});

test('recall ranks the relevant memory first and ignores the rest', () => {
  const m = storeAt();
  m.remember('works as a backend engineer');
  m.remember('has a sister named hina');
  m.remember('prefers tea over coffee in the morning');
  const hits = m.recall('what does he drink in the morning');
  assert.ok(hits.length >= 1);
  assert.match(hits[0].text, /tea/);
  assert.ok(hits.every((h) => h.score > 0));
});

test('recall with no query returns the most recent', () => {
  const m = storeAt();
  m.remember('first fact');
  m.setClock(T0 + 1000);
  m.remember('second fact');
  const hits = m.recall('');
  assert.equal(hits[0].text, 'second fact');
});

test('recall touches usage counters, but not when touch is off', () => {
  const m = storeAt();
  const { record } = m.remember('prefers tea');
  m.recall('tea');
  assert.equal(m.get(record.id).uses, 1);
  m.recall('tea', { touch: false });
  assert.equal(m.get(record.id).uses, 1);
});

test('recall honours kinds and limit', () => {
  const m = storeAt();
  m.remember('likes dark mode', { kind: 'preference' });
  m.remember('lives in karachi', { kind: 'identity' });
  const prefs = m.recall('likes dark mode karachi', { kinds: ['preference'] });
  assert.equal(prefs.length, 1);
  assert.equal(prefs[0].kind, 'preference');
  assert.equal(m.recall('', { limit: 1 }).length, 1);
});

test('forget works by id and by text', () => {
  const m = storeAt();
  const a = m.remember('prefers tea over coffee').record;
  m.remember('works as a backend engineer');
  assert.equal(m.forget(a.id), 1);
  assert.equal(m.records.length, 1);
  assert.equal(m.forget('backend engineer'), 1);
  assert.equal(m.records.length, 0);
  assert.equal(m.forget('nothing matches this'), 0);
});

test('consolidate absorbs near-duplicates that arrived by different routes', () => {
  const m = storeAt();
  m.remember('name is rana aliyan');
  // push a near-duplicate straight in, bypassing merge-on-write
  m.records.push(Object.assign({}, m.records[0], { id: 'dup1', text: 'name is rana aliyan ashraf', weight: 1 }));
  assert.equal(m.records.length, 2);
  const absorbed = m.consolidate();
  assert.equal(absorbed, 1);
  assert.equal(m.records.length, 1);
  assert.match(m.records[0].text, /ashraf/);
});

test('prune drops expired records and stale unused ones', () => {
  const m = storeAt();
  const fresh = m.remember('fresh fact').record;
  const expired = m.remember('temporary thing for today', { expiresAt: T0 + DAY }).record;
  const stale = m.remember('an old throwaway detail').record;
  stale.updatedAt = T0 - 200 * DAY;
  stale.weight = 0.5;
  m.setClock(T0 + 2 * DAY);
  const dropped = m.prune();
  assert.equal(dropped, 2);
  assert.deepEqual(m.records.map((r) => r.id), [fresh.id]);
  assert.ok(!m.get(expired.id));
});

test('adoptLegacy imports the old string array and is idempotent', () => {
  const m = storeAt();
  assert.equal(m.adoptLegacy(['likes tea', 'name is sam']), 2);
  assert.equal(m.adoptLegacy(['likes tea', 'name is sam']), 0, 'second run adds nothing');
  assert.equal(m.records.length, 2);
  assert.ok(m.records.every((r) => r.source === 'legacy'));
});

test('the record cap keeps the most useful memories', () => {
  const m = storeAt(T0, { maxRecords: 3 });
  const keep = m.remember('the important one').record;
  keep.weight = 5;
  keep.uses = 9;
  for (let i = 0; i < 5; i += 1) {
    m.setClock(T0 + i);
    m.remember(['filler alpha', 'filler bravo', 'filler charlie', 'filler delta', 'filler echo'][i]);
  }
  assert.equal(m.records.length, 3);
  assert.ok(m.get(keep.id), 'the weighted record survives');
});

test('render groups by kind and only includes relevant memories', () => {
  const m = storeAt();
  m.remember('name is rana', { kind: 'identity' });
  m.remember('prefers tea over coffee', { kind: 'preference' });
  m.remember('is building a desktop agent called clickaa', { kind: 'project' });
  const block = m.render({ query: 'what am i building' });
  assert.match(block, /^project:/m);
  assert.match(block, /clickaa/);
  assert.ok(!/name is rana/.test(block), 'unrelated identity memory stays out');
  assert.equal(m.render({ query: 'zzzz nothing here' }), '');
});

test('persistence round trips through a real file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clicky-mem-'));
  const file = path.join(dir, 'memory.json');
  const a = new MemoryStore({ file, now: () => T0 });
  a.remember('prefers tea', { kind: 'preference' });
  a.save();
  const b = new MemoryStore({ file, now: () => T0 }).load();
  assert.equal(b.records.length, 1);
  assert.equal(b.records[0].text, 'prefers tea');
  assert.equal(b.records[0].kind, 'preference');
  // a corrupt file degrades to empty rather than throwing
  fs.writeFileSync(file, '{not json');
  assert.equal(new MemoryStore({ file }).load().records.length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('jaccard is the similarity primitive and stays in range', () => {
  assert.equal(jaccard(tokenSet('tea coffee'), tokenSet('tea coffee')), 1);
  assert.equal(jaccard(tokenSet('tea coffee'), tokenSet('engineer backend')), 0);
  assert.equal(jaccard(tokenSet(''), tokenSet('anything')), 0);
  const mid = jaccard(tokenSet('prefers tea over coffee'), tokenSet('prefers tea'));
  assert.ok(mid > 0.5 && mid < 1);
});

test('persona ids fall back safely and both personas exist', () => {
  assert.equal(personaId('jarvis'), 'jarvis');
  assert.equal(personaId('JARVIS'), 'jarvis');
  assert.equal(personaId('nonsense'), 'clicky');
  assert.deepEqual(Object.keys(PERSONAS).sort(), ['clicky', 'jarvis']);
});

test('jarvis voice is formal, addresses the user, and drops the casual style line', () => {
  const v = personaVoice('jarvis', { userName: 'Rana' });
  assert.match(v, /jarvis/);
  assert.match(v, /"Rana"/);
  assert.ok(!/all lowercase, casual, warm/.test(v));
  const sir = personaVoice('jarvis', {});
  assert.match(sir, /"sir"/);
});

test('clicky voice keeps the original character', () => {
  const v = personaVoice('clicky', { shortcutText: 'control+alt' });
  assert.match(v, /you're clicky/);
  assert.match(v, /all lowercase, casual, warm/);
  assert.match(v, /control\+alt/);
});

test('prompts accept a persona and a memory block', () => {
  const jarvis = P.buildTalkSystemPrompt({ persona: 'jarvis', userName: 'Rana', memoryBlock: 'preference:\n- prefers tea' });
  assert.match(jarvis, /jarvis/);
  assert.match(jarvis, /prefers tea/);
  assert.match(jarvis, /\[POINT:x,y:label\]/, 'tag contract survives a persona change');

  const clicky = P.buildTalkSystemPrompt({ memoryFacts: ['likes tea'] });
  assert.match(clicky, /you're clicky/);
  assert.match(clicky, /likes tea/, 'legacy flat facts still render');

  const agent = P.buildAgentSystemPrompt({ jobName: 'x', persona: 'jarvis', memoryBlock: 'project:\n- clickaa' });
  assert.match(agent, /jarvis/);
  assert.match(agent, /clickaa/);
  assert.match(agent, /click_element/);
});

test('the agent advertises recall alongside remember', () => {
  assert.ok(P.AGENT_TOOL_NAMES.safe.includes('remember'));
  assert.ok(P.AGENT_TOOL_NAMES.safe.includes('recall'));
  assert.ok(KINDS.includes('project'));
});
