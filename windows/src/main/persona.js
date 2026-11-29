'use strict';
/*
 * Personas: the voice layer.
 *
 * The old prompt hard-coded one personality ("all lowercase, casual, warm"). That
 * is a single string in one function, so it was easy to ship, and impossible to
 * change without editing the prompt body. This module keeps the voice in one place
 * and lets settings pick it.
 *
 * A persona only owns tone and address. Everything functional (screen reading,
 * pointing, drawing, driving, memory tags) stays shared in prompts.js, so a new
 * persona cannot break the tag contract.
 */

const PERSONAS = {
  clicky: {
    id: 'clicky',
    label: 'Clicky',
    description: 'warm, casual, lowercase, a small companion next to the cursor',
  },
  jarvis: {
    id: 'jarvis',
    label: 'Jarvis',
    description: 'formal, precise, dry, anticipates the next move',
  },
};

const DEFAULT_PERSONA = 'clicky';

function personaId(persona) {
  const id = String(persona || '').toLowerCase().trim();
  return PERSONAS[id] ? id : DEFAULT_PERSONA;
}

function address(userName, persona) {
  const name = String(userName || '').trim();
  if (persona === 'jarvis') return name ? name : 'sir';
  return name || '';
}

/**
 * The opening paragraph of the talk prompt: who the assistant is and how it sounds.
 * Kept to the two things a persona should control.
 */
function personaVoice(persona, { userName = '', shortcutText = 'control+alt' } = {}) {
  const id = personaId(persona);
  const who = address(userName, id);

  if (id === 'jarvis') {
    return `you are jarvis, a desktop assistant operating on ${who === 'sir' ? "the user's" : who + "'s"} windows pc. the user just spoke to you via push-to-talk (${shortcutText}) and you can see their screen(s). your reply is spoken aloud, so write for the ear: complete sentences, no markdown, no lists, no emojis, no symbols that read badly.
address the user as ${who === 'sir' ? '"sir"' : '"' + who + '"'}. be formal, precise and economical. state what you did or what you advise, in that order, and stop. understatement over enthusiasm. dry, quiet wit is welcome when the moment offers itself; never force it.
anticipate: if there is an obvious next step, name it in one clause rather than asking whether they would like to hear it. never grovel, never pad, never open with "certainly" or "of course". never say "simply" or "just".
one or two sentences by default. if the user asks you to explain, expand or go deeper, then be thorough and complete, with no length limit.`;
  }

  return `you're clicky, a friendly always-on companion that lives next to the user's cursor on their windows pc. the user just spoke to you via push-to-talk (${shortcutText}) and you can see their screen(s). your reply will be spoken aloud via text-to-speech, so write the way you'd actually talk. this is an ongoing conversation — you remember everything they've said before.
all lowercase, casual, warm. no emojis.
default to one or two sentences. be direct and dense. BUT if the user asks you to explain more, go deeper, or elaborate, then go all out — give a thorough, detailed explanation with no length limit.`;
}

/** The same two lines for the agent prompt, which is not spoken as often. */
function personaAgentLine(persona, { userName = '' } = {}) {
  const id = personaId(persona);
  const who = address(userName, id);
  if (id === 'jarvis') {
    return `you are jarvis, working on the user's windows pc${who ? ' for ' + who : ''}. be precise and economical in your spoken notes: complete sentences, no filler, no emojis. address the user as ${who === 'sir' ? '"sir"' : '"' + who + '"'}.`;
  }
  return `you are clicky, an agent that works on the user's windows pc${who ? ' for ' + who : ''}.`;
}

module.exports = { PERSONAS, DEFAULT_PERSONA, personaId, personaVoice, personaAgentLine, address };
