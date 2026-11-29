'use strict';
/*
 * The providers the agent can be pointed at, and what each one needs.
 *
 * HeyClicky makes you sign in and meters you on their server. This app has no
 * account at all: the setup page collects the keys and everything runs locally
 * against the endpoint you chose. Only the model key is required; the rest are
 * optional and degrade to a local fallback.
 */
const PROVIDERS = [
  {
    id: 'model',
    name: 'Model',
    required: true,
    env: ['GROQ_API_KEY', 'OPENAI_API_KEY'],
    hint: 'The brain. Groq, OpenAI, OpenRouter, or any OpenAI-compatible endpoint. A free Groq key works: console.groq.com/keys',
    fields: { key: true, baseUrl: true, model: true },
  },
  {
    id: 'search',
    name: 'Web search',
    required: false,
    env: ['BRAVE_API_KEY'],
    hint: 'Brave Search. Optional: without it web search falls back to DuckDuckGo, which needs no key.',
    fields: { key: true },
  },
  {
    id: 'stt',
    name: 'Speech to text',
    required: false,
    env: ['OPENAI_API_KEY'],
    hint: 'Optional. Whisper on the model endpoint is used by default, so this is only needed if you want a different transcriber.',
    fields: { key: true },
  },
  {
    id: 'tts',
    name: 'Text to speech',
    required: false,
    env: ['ELEVENLABS_API_KEY'],
    hint: 'Optional. A Groq voice or an offline Windows voice is used by default.',
    fields: { key: true },
  },
];

const PROVIDER_IDS = PROVIDERS.map((p) => p.id);

function provider(id) {
  return PROVIDERS.find((p) => p.id === id) || null;
}

module.exports = { PROVIDERS, PROVIDER_IDS, provider };
