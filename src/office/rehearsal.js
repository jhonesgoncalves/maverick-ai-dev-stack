import { clearTimeout, setTimeout } from 'node:timers';

// Rehearsal runs the real office (queue, hand-offs, reviews, questions) with simulated bots: no
// model is called, no file is read or changed and nothing is spent. Every line says what it is.

const pause = (ms, signal) => new Promise(resolve => {
  if (signal?.aborted) return resolve();
  const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); };
  const timer = setTimeout(done, ms);
  signal?.addEventListener('abort', done, { once: true });
});
const block = value => `\n\n\`\`\`office\n${JSON.stringify({ status: 'done', summary: '', questions: [], files: [], remember: [], ...value })}\n\`\`\``;
const NOTE = '*Rehearsal: no model ran and nothing in your project changed.*';

const STEPS = {
  'read-only': [['text', 'Getting the picture first.'], ['Read', 'README.md'], ['Grep', 'the relevant names'], ['Read', 'the main modules'], ['text', 'Putting the answer together.']],
  edit: [['text', 'Reading what is there before I touch it.'], ['Read', 'the files around the change'], ['Edit', 'the implementation'], ['Edit', 'its test'], ['Bash', 'the project checks'], ['text', 'Checks pass in this rehearsal.']]
};

const SAMPLE = { text: () => 'Something said in rehearsal', number: () => 1, 'yes-no': () => true, list: () => ['First part', 'Second part', 'Third part'], choice: field => field.options[0] };
function script({ bot, team, job }) {
  const others = team.filter(item => item.id !== bot.id && item.enabled), resumed = job.thread.some(message => !['you', 'flow', 'routine', bot.id].includes(message.from));
  if (job.kind === 'review') return { verdict: 'approve', text: `I would read the diff here and answer with findings or an approval. In this rehearsal I approve.`, summary: 'Approved in rehearsal.' };
  if (bot.lead && !job.flow && !resumed && job.depth === 0 && others.length) {
    const pick = others.filter(item => !item.lead).slice(0, 4);
    const delegate = pick.map((mate, index) => ({ to: mate.id, title: `${mate.role}: part ${index + 1}`, brief: `Your part of "${job.title}".`, ...(index > 1 ? { after: [index - 2] } : {}) }));
    if (delegate.length) return { delegate, text: `I split this into ${delegate.length} jobs: ${pick.map(mate => mate.name).join(', ')}.`, summary: `Split into ${delegate.length} jobs.` };
  }
  if (/\b(ask me|question|pergunt)/i.test(job.thread.at(-1)?.text || '') && !resumed && job.thread.length === 1) return { status: 'needs-input', questions: ['Which option do you prefer, the quick one or the thorough one?'], text: 'I need one decision from you.', summary: 'Waiting for a decision.' };
  return { text: resumed ? `Everyone is back. Here is where I would bring the results of "${job.title}" together.` : `This is where my answer to "${job.title}" would be.`, summary: 'Finished in rehearsal.' };
}

/** One simulated run, with the same shape as a real one. `pace` scales its delays (0 in tests). */
export async function rehearse({ bot, team, job, signal, onEvent, pace = 1, speech = null }) {
  const started = Date.now(), steps = speech ? [['text', 'Listening, then taking the floor.']] : STEPS[bot.permission === 'read-only' || job.kind === 'review' ? 'read-only' : 'edit'];
  for (const [index, [name, detail]] of steps.entries()) {
    onEvent(name === 'text' ? { type: 'text', text: detail } : { type: 'tool', name, detail });
    await pause(pace * (1400 + ((bot.id.length * 37 + index * 53) % 11) * 170), signal);
    if (signal?.aborted) return { ok: false, problems: ['aborted'], text: '', durationMs: Date.now() - started };
  }
  if (speech) return { ok: true, problems: [], text: speech, durationMs: Date.now() - started, cost: 0 };
  const { text, ...reply } = script({ bot, team, job }); if (job.fields?.length) reply.data = Object.fromEntries(job.fields.map(field => [field.key, SAMPLE[field.type](field)]));
  return { ok: true, problems: [], text: `${text}\n\n${NOTE}${block(reply)}`, durationMs: Date.now() - started, cost: 0 };
}
export const rehearsedSpeech = (bot, job, round) => `${round ? 'Building on that: a' : 'A'}s ${bot.role.toLowerCase()}, this is where I would say what I see in "${job.title}". ${NOTE}`;
export const rehearsedMinutes = (job, people) => `Minutes of "${job.title}". ${people.map(person => person.name).join(', ')} spoke.\n\n${NOTE}${block({ summary: 'Minutes written in rehearsal.', delegate: people.slice(1, 3).map(person => ({ to: person.id, title: `Follow up: ${job.title}`.slice(0, 110), brief: `Take the next step we agreed on in "${job.title}".` })) })}`;
