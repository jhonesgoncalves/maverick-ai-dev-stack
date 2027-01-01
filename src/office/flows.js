import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdirSync, watch, writeFileSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { clearTimeout, setTimeout } from 'node:timers';
import { URL } from 'node:url';
import { parseJson, pretty } from '../core/util.js';
import { git } from '../loop/git.js';
import { maverickHome } from '../core/home.js';
import { after, before, fieldsOf, fingerprint, FLOW_LIMITS, issuesOf, miniature, portsOf, powersOf, tidy, validFlow, versionOf } from './flow-model.js';
import { FLOWS, fromLibrary } from './flow-library.js';
import { dueSince, nextTimes } from './schedule.js';
import { act, catalog, messages, redact, send, SERVICES, tryConnection, validConnection } from './services.js';
import { asList, asText, judge, render, valueOf, OPERATORS } from './template.js';

// Runs flows. Every step's result is written down before the next one starts, so a run survives a
// restart, an approval that takes days and a bot that waits for its plan. Work for bots goes through
// the office's queue and its limits; this file never starts a bot itself.

const ENDED = new Set(['done', 'failed', 'cancelled']), CLOSED = new Set(['done', 'failed', 'skipped', 'cancelled']), KEEP = 150;
// What cannot be repeated without asking when the HQ stopped in the middle of it.
const OUTSIDE = new Set(['service', 'http', 'notify', 'command', 'change', 'backlog']);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const clip = (value, max) => { const line = String(value ?? '').replace(/\s+/g, ' ').trim(); return line.length > max ? `${line.slice(0, max - 1)}…` : line; };
// The way out a step took, kept apart from its results: a result may have any name.
const PORT = Symbol('port');
/** Shortens what is long inside a result and keeps its shape, so a big answer never hides a branch or a status. */
const trim = (value, max = 60000, depth = 0) => (typeof value === 'string' ? value.slice(0, max) : Array.isArray(value) ? value.slice(0, 200).map(item => trim(item, Math.min(max, 8000), depth + 1)) : value && typeof value === 'object' ? (depth > 6 ? null : Object.fromEntries(Object.entries(value).slice(0, 200).map(([key, item]) => [key, trim(item, depth > 1 ? Math.min(max, 8000) : max, depth + 1)]))) : value);
const OUTER = new Set(['webhook', 'message']);
/** `src/**` and `*.md` as a test over paths from the project's root. */
export const globs = patterns => { const tests = String(patterns).split(/[,\n]/).map(item => item.trim()).filter(Boolean).slice(0, 20).map(item => new RegExp(`^${item.replace(/^\.?\//, '').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?/g, '\0').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replaceAll('\0', '(?:.*/)?')}${item.endsWith('/') || item.endsWith('**') ? '.*' : ''}$`)); return path => tests.some(test => test.test(path)); };

/** What is yours and this machine's: keys, what is on, and runs. Outside the project, where no pull can write and no bot looks. */
export const privateDir = cwd => join(maverickHome(), 'hq', `${basename(cwd).replace(/[^\w.-]+/g, '-').slice(0, 40)}-${createHash('sha256').update(cwd).digest('hex').slice(0, 12)}`);

export async function createFlows({ cwd, root, office, emit, now, request = {}, settle = 2500 }) {
  const state = privateDir(cwd), dir = join(root, 'flows'), runsDir = join(state, 'runs'), flows = new Map(), runs = new Map(), saving = new Map(), watchers = { files: null, changed: new Set(), timer: null };
  let problems = [], connections = new Map(), local = { on: {}, tokens: {}, pins: {}, failures: {}, looked: null, commit: null, telegram: {}, queue: {} }, closed = false, pulsing = false; const calls = new Map(), seen = new Map(), cooled = new Map(), wanted = new Set(), aborts = new Map(), starting = new Set(), unsaved = new WeakSet(); let reserved = 0;
  const off = () => closed || !office.owned();
  /** False for a run of before this HQ lost the office: whatever it still does must not count. */
  const alive = run => !off() && runs.get(run.id) === run;

  /* ── Files ────────────────────────────────────────────────────── */
  const atomic = async (path, body, mode) => { const temporary = `${path}.${randomUUID().slice(0, 8)}.tmp`; await writeFile(temporary, body, mode ? { mode } : undefined); if (closed) { await rm(temporary, { force: true }); return; } await rename(temporary, path); };
  async function load() {
    const found = new Map(), wrong = [];
    for (const file of (await readdir(dir).catch(() => [])).filter(name => name.endsWith('.json')).sort().slice(0, 200)) { try { const flow = validFlow(JSON.parse(await readFile(join(dir, file), 'utf8'))); if (`${flow.id}.json` !== file) throw new Error(`its id is ${flow.id}, so the file must be ${flow.id}.json`); found.set(flow.id, flow); } catch (error) { wrong.push(`flows/${file}: ${error.message}`); } }
    flows.clear(); for (const [id, flow] of found) flows.set(id, flow); problems = wrong; watchFiles();
  }
  const keep = async () => { if (!off()) { await mkdir(state, { recursive: true }); await atomic(join(state, 'flows.json'), pretty(local), 0o600); } };
  const keepConnections = async () => { await mkdir(state, { recursive: true }); await atomic(join(state, 'connections.json'), pretty([...connections.values()]), 0o600); };
  /** Written soon after every change, and always the newest state of the run. */
  const write = run => { if (!alive(run)) return Promise.resolve(); const entry = saving.get(run.id) || { again: false, work: null }; saving.set(run.id, entry); if (entry.work) { entry.again = true; return entry.work; } entry.work = (async () => { do { entry.again = false; await mkdir(runsDir, { recursive: true }).then(() => alive(run) && atomic(join(runsDir, `${run.id}.json`), JSON.stringify(run), 0o600)).then(() => unsaved.delete(run), () => unsaved.add(run)); } while (entry.again && alive(run)); if (saving.get(run.id) === entry) saving.delete(run.id); })(); return entry.work; };
  const brief = run => ({ id: run.id, flow: run.flow.id, name: run.flow.name, status: run.status, trigger: run.trigger.kind, mode: run.mode, test: run.test || false, startedAt: run.startedAt, endedAt: run.endedAt, error: run.error || null, parent: run.parent?.run || null, steps: Object.fromEntries(Object.entries(run.steps).map(([id, step]) => [id, { status: step.status, startedAt: step.startedAt, endedAt: step.endedAt, error: step.error || null, port: step.port || null, attempts: step.attempts, progress: step.progress || null, ask: step.ask || null, reused: step.reused || false }])) });
  const changed = run => { if (!alive(run)) return; write(run); emit({ kind: 'run', run: brief(run) }); };
  const around = () => ({ bots: office.bots(), flows: [...flows.values()], connections: [...connections.values()], commands: wanted.size ? [...wanted] : [] });
  async function commands() { const list = await office.commands(); wanted.clear(); for (const item of list) wanted.add(item); return list; }
  /** Everything a flow does, with the flows it runs and what its bots may touch. A pull that changes any of it turns the flow off. */
  const sealOf = (flow, seen = new Set()) => { if (seen.has(flow.id)) return ''; seen.add(flow.id); const used = new Set(flow.nodes.flatMap(item => [item.config.bot, item.config.checker, ...(item.config.bots || [])]).filter(Boolean)), bots = office.bots().filter(bot => used.has(bot.id)).map(bot => `${bot.id}:${bot.permission}:${bot.workspace}`).sort(), inner = flow.nodes.filter(item => item.type === 'flow').map(item => flows.get(item.config.flow)).filter(Boolean).map(other => sealOf(other, seen)); return createHash('sha256').update(JSON.stringify([fingerprint(flow), bots, inner])).digest('hex').slice(0, 24); };
  const isOn = flow => local.on[flow.id] === sealOf(flow), allOn = () => [...flows.values()].filter(isOn).map(flow => flow.id);
  /** You changed a bot or a flow here, so what was on stays on. */
  async function keepOn(ids) { let moved = false; for (const id of ids) { const flow = flows.get(id); if (flow && local.on[id] !== sealOf(flow)) { local.on[id] = sealOf(flow); moved = true; } } if (moved) await keep(); }
  const errors = flow => issuesOf(flow, around()).filter(issue => issue.kind === 'error');

  /* ── Starting ─────────────────────────────────────────────────── */
  async function start(flow, { trigger = { kind: 'manual' }, from = null, inputs = {}, parent = null, test = null, steps = {}, pins = {}, outside = false } = {}) {
    if (parent && parent.depth >= FLOW_LIMITS.depth) throw fail(`Flows inside flows stop at ${FLOW_LIMITS.depth} levels.`);
    if ([...runs.values()].filter(run => !ENDED.has(run.status) && !run.parent).length + reserved >= FLOW_LIMITS.active && !parent) throw fail(`${FLOW_LIMITS.active} flows are running already. Wait for one to end.`, 409);
    const values = {}; for (const input of flow.inputs) { const value = String(inputs[input.key] ?? '').trim().slice(0, 20000) || input.value; if (input.required && !value && !test) throw fail(`Fill in "${input.label || input.key}".`); values[input.key] = value; }
    const begins = from || flow.nodes.find(item => item.type === 'trigger' && item.config.kind === 'manual')?.id || flow.nodes.find(item => item.type === 'trigger')?.id; if (!begins) throw fail('This flow has no start.');
    let mode; reserved++; try { mode = parent && runs.get(parent.run)?.mode === 'rehearsal' ? 'rehearsal' : await office.mode(); } finally { reserved--; } if (off()) throw fail('Another HQ has this project now.', 409);
    const at = now().toISOString(), run = { id: randomUUID().slice(0, 8), flow: globalThis.structuredClone(flow), status: 'running', mode, outside: outside || OUTER.has(trigger.kind), trigger: trim(trigger), input: values, parent, test, startedAt: at, endedAt: null, error: null, count: 0, pins, steps: {} };
    for (const item of flow.nodes) if (item.type !== 'note') run.steps[item.id] = steps[item.id] ? { ...globalThis.structuredClone(steps[item.id]), ...(steps[item.id].status !== 'pending' && { reused: true }) } : item.type === 'trigger' ? { status: item.id === begins ? 'done' : 'skipped', port: 'out', startedAt: at, endedAt: at, output: trigger } : { status: 'pending', attempts: 0 };
    if (test) for (const [id, step] of Object.entries(run.steps)) if (id !== test && step.status === 'pending') step.status = 'skipped';
    runs.set(run.id, run); await write(run); changed(run); office.say('flow-started', { title: flow.name, flow: flow.id, run: run.id }); advance(run); return run;
  }
  const dataOf = run => { const at = new Date(now()); return { ...Object.fromEntries(Object.entries(run.steps).filter(([, step]) => step.output !== undefined).map(([id, step]) => [id, step.output])), input: run.input, trigger: run.trigger, now: at.toLocaleString(), today: `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`, run: { id: run.id }, flow: { name: run.flow.name } }; };
  const nodeOf = (run, id) => run.flow.nodes.find(item => item.id === id);

  /** Starts every step whose turn came, marks the ones no path reaches, and ends the run when nothing is left. */
  function advance(run) {
    if (!alive(run) || ENDED.has(run.status) || office.paused()) return;
    for (let moved = true; moved;) {
      moved = false;
      for (const item of run.flow.nodes) {
        const step = run.steps[item.id]; if (step?.status !== 'pending') continue;
        const ways = run.test ? [] : run.flow.edges.filter(edge => edge.to === item.id).map(edge => { const source = run.steps[edge.from]; return !CLOSED.has(source.status) ? 'open' : source.status === 'done' && source.port === edge.port ? 'taken' : 'closed'; });
        const any = item.type === 'join' && item.config.mode === 'any'; if (!run.test) { if (any ? !ways.includes('taken') && ways.includes('open') : ways.includes('open')) continue; if (!ways.includes('taken')) { step.status = 'skipped'; moved = true; continue; } }
        if (item.off) { const sources = run.flow.edges.filter(edge => edge.to === item.id && run.steps[edge.from].status === 'done'); Object.assign(step, { status: 'done', port: portsOf(item)[0], output: run.steps[sources[0]?.from]?.output ?? {}, endedAt: now().toISOString() }); moved = true; continue; }
        if (run.pins?.[item.id]) { Object.assign(step, { status: 'done', ...run.pins[item.id], reused: true, pinned: true, endedAt: now().toISOString() }); moved = true; continue; }
        if (++run.count > FLOW_LIMITS.steps) { end(run, 'failed', `A flow runs at most ${FLOW_LIMITS.steps} steps.`); return; } moved = true; begin(run, item, step);
        if (ENDED.has(run.status)) return;
      }
    }
    if (!Object.values(run.steps).some(step => !CLOSED.has(step.status))) { const bad = Object.values(run.steps).find(step => step.status === 'failed'); end(run, bad ? 'failed' : 'done', bad?.error || null); } else changed(run);
  }
  /** It may or may not have happened. Repeating it by itself could send or change something twice. */
  const doubt = (item, step) => { delete step.doubt; step.status = 'waiting'; step.ask = { title: item.name || item.id, uncertain: true, at: now().toISOString(), message: `"${item.name || item.id}" was cut off while it was running, so I cannot tell whether it happened. Do it again?`, buttons: [{ id: 'again', label: 'Do it again' }, { id: 'skip', label: 'It happened, go on' }] }; };
  function begin(run, item, step) {
    if (step.doubt && run.mode !== 'rehearsal') { doubt(item, step); changed(run); office.say('flow-asks', { title: run.flow.name, flow: run.flow.id, run: run.id, text: step.ask.message }); return; } delete step.doubt;
    Object.assign(step, { status: 'running', startedAt: step.startedAt || now().toISOString(), attempts: (step.attempts || 0) + 1, error: null, ask: null }); const attempt = step.attempts, mine = () => alive(run) && !ENDED.has(run.status) && run.steps[item.id] === step && step.attempts === attempt && ['running', 'waiting'].includes(step.status);
    // Written before it acts: after a crash we know this step may have reached the outside.
    write(run).then(async () => { if (run.mode !== 'rehearsal' && await office.mode() === 'rehearsal') run.mode = 'rehearsal'; }).then(() => { // Without a note on disk, a crash could make this happen twice.
      if (unsaved.has(run) && OUTSIDE.has(item.type) && run.mode !== 'rehearsal') throw fail('The HQ cannot write its files, so it does not do this step.'); }).then(() => (mine() ? STEPS[item.type](run, item, step, dataOf(run), mine) : undefined)).then(result => { if (result && mine()) finish(run, item, step, result); }).catch(error => { if (mine()) broke(run, item, step, error.message); });
  }
  function finish(run, item, step, output) { if (!alive(run) || CLOSED.has(step.status)) return; Object.assign(step, { status: 'done', port: output[PORT] ?? 'out', output: trim(output), endedAt: now().toISOString(), ask: null, progress: null }); changed(run); advance(run); }
  /** A step that did not work: again if it may, then whatever the step says to do. */
  function broke(run, item, step, message, final = false) {
    if (!alive(run) || CLOSED.has(step.status)) return;
    step.error = clip(message, 600); step.ask = null; step.progress = null; delete step.jobs; delete step.work; delete step.expect; delete step.child;
    if (!final && step.attempts <= item.retry) { step.status = 'again'; step.progress = 'trying again soon'; changed(run); setTimeout(() => { if (!closed && step.status === 'again' && !ENDED.has(run.status)) { step.status = 'pending'; step.progress = null; advance(run); } }, office.pace() * 5000 * 2 ** (step.attempts - 1)).unref(); return; }
    step.endedAt = now().toISOString(); if (item.onError === 'continue') { Object.assign(step, { status: 'done', port: portsOf(item)[0], output: { error: step.error, text: '' } }); changed(run); advance(run); return; } if (item.onError === 'branch') { Object.assign(step, { status: 'done', port: 'error', output: { error: step.error, text: step.error } }); changed(run); advance(run); return; }
    step.status = 'failed'; end(run, 'failed', `${item.name || item.id}: ${step.error}`);
  }
  function end(run, status, error = null) {
    if (ENDED.has(run.status) || !alive(run)) return; run.status = status; run.error = error; run.endedAt = now().toISOString(); aborts.get(run.id)?.abort(); aborts.delete(run.id); cooled.set(run.flow.id, now().getTime());
    for (const step of Object.values(run.steps)) { if (CLOSED.has(step.status)) continue; for (const job of step.jobs || []) office.cancel(job); if (step.child && runs.has(step.child)) cancel(step.child); step.status = step.status === 'pending' ? 'skipped' : 'cancelled'; step.ask = null; step.endedAt = run.endedAt; }
    const last = run.flow.nodes.map(item => run.steps[item.id]).filter(step => step?.status === 'done' && step.output && !step.reused && step.endedAt).sort((a, b) => a.endedAt.localeCompare(b.endedAt)).at(-1); run.result = { text: asText(last?.output?.text ?? '').slice(0, 20000) };
    changed(run); office.say(status === 'done' ? 'flow-done' : status === 'failed' ? 'flow-failed' : 'flow-cancelled', { title: run.flow.name, flow: run.flow.id, run: run.id, text: clip(error, 160) });
    if (run.trigger.kind !== 'manual' && !run.parent && !run.test) { const bad = status === 'failed' ? (local.failures[run.flow.id] || 0) + 1 : 0; local.failures[run.flow.id] = bad; if (bad >= 5 && local.on[run.flow.id]) { delete local.on[run.flow.id]; local.failures[run.flow.id] = 0; office.alert(`The flow "${run.flow.name}"`, 'was turned off: it failed five times in a row'); emit({ kind: 'flows' }); } else if (status === 'failed') office.alert(`The flow "${run.flow.name}"`, 'stopped'); keep().catch(() => {}); }
    if (run.parent) { const above = runs.get(run.parent.run), step = above?.steps[run.parent.step], item = above && nodeOf(above, run.parent.step); if (step?.child === run.id && !CLOSED.has(step.status)) { if (status === 'done') finish(above, item, step, { text: run.result.text, run: run.id }); else broke(above, item, step, error || 'The other flow was cancelled.', status === 'cancelled'); } }
    prune(); drain();
  }
  function prune() { const old = [...runs.values()].filter(run => ENDED.has(run.status)).sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(KEEP); for (const run of old) { runs.delete(run.id); rm(join(runsDir, `${run.id}.json`), { force: true }).catch(() => {}); } }

  /* ── What each step does ──────────────────────────────────────── */
  /** Lets a cancelled run, or a closing HQ, stop a request or a command on its way. */
  const signalOf = run => { let found = aborts.get(run.id); if (!found) aborts.set(run.id, found = new globalThis.AbortController()); return found.signal; };
  const fillIn = (text, data) => render(text, data), rehearse = (run, what) => (run.mode === 'rehearsal' ? { text: `Rehearsal: this is where the flow would ${what}.`, rehearsal: true } : null);
  const hire = (run, item, step, options) => { const job = office.spawn({ ...options, rehearse: run.mode === 'rehearsal', flow: { run: run.id, step: item.id, name: run.flow.name, outside: run.outside } }); (step.jobs ||= []).push(job.id); changed(run); return job; };
  const jobOutput = job => scrub({ ...job.result?.data, text: job.text, summary: job.result?.summary || clip(job.text, 400), files: job.branch?.files?.map(file => file.path) || job.result?.files || [], branch: job.branch?.files?.length ? job.branch.name : '', job: job.id });
  /** Keys of connections, wherever a bot may have picked them up. */
  const scrub = value => (typeof value === 'string' ? [...connections.values()].reduce((text, connection) => redact(text, connection), value) : Array.isArray(value) ? value.map(scrub) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, scrub(item)])) : value);
  const madeBy = (run, id) => { const output = id && run.steps[id]?.output; if (id && !output?.job) throw fail('The step it takes the change from did not run.'); return output?.job || null; };
  const STEPS = {
    trigger: () => ({}), join: (run, item) => ({ count: run.flow.edges.filter(edge => edge.to === item.id && run.steps[edge.from].status === 'done').length }),
    if: (_run, item, _step, data) => { const yes = judge(item.config.rules, item.config.match, data); return { [PORT]: yes ? 'yes' : 'no', result: yes }; },
    choose: (_run, item, _step, data) => { const value = valueOf(item.config.value, data), found = item.config.cases.find(one => OPERATORS.is(value, one.value)); return { [PORT]: found?.id || 'else', path: found?.value || '' }; },
    set: (_run, item, _step, data) => Object.fromEntries(item.config.fields.map(field => [field.key, valueOf(field.value, data)])),
    wait: (run, item, step) => { if (run.mode === 'rehearsal') return {}; const at = now(); let until = new Date(at.getTime() + item.config.minutes * 60000); if (item.config.until) { const [hour, minute] = item.config.until.split(':').map(Number); until = new Date(at); until.setHours(hour, minute, 0, 0); if (until <= at) until.setDate(until.getDate() + 1); } step.status = 'waiting'; step.until = until.toISOString(); step.progress = `until ${until.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`; changed(run); },
    bot: (run, item, step, data) => { hire(run, item, step, { agent: item.config.bot, title: item.name || KIND(item), text: fillIn(item.config.prompt, data), fields: item.config.outputs, after: [madeBy(run, item.config.on)].filter(Boolean) }); },
    each: (run, item, step, data) => { const list = asList(valueOf(item.config.list, data)); if (list.length > FLOW_LIMITS.items) throw fail(`The list has ${list.length} items and a step takes at most ${FLOW_LIMITS.items}.`); if (!list.length) return { items: [], text: '', count: 0, failed: 0 }; step.work = list.map(value => ({ value, job: null, status: 'pending', output: null })); more(run, item, step); return undefined; },
    refine: (run, item, step, data) => { step.round = 1; step.part = 'make'; step.progress = `round 1 of ${item.config.rounds}`; step.expect = hire(run, item, step, { agent: item.config.bot, title: item.name || KIND(item), text: `${fillIn(item.config.prompt, data)}\n\nAnother teammate checks your work against this:\n${fillIn(item.config.criteria, data)}` }).id; },
    meeting: (run, item, step, data) => { const job = office.meeting({ bots: item.config.bots, text: fillIn(item.config.prompt, data), rounds: item.config.rounds, rehearse: run.mode === 'rehearsal', flow: { run: run.id, step: item.id, name: run.flow.name, outside: run.outside } }); step.jobs = [job.id]; changed(run); },
    ask: (run, item, step, data) => { wonder(run, item, step, { message: fillIn(item.config.message, data), buttons: item.config.buttons, write: item.config.write, hours: item.config.hours }); },
    flow: async (run, item, step, data) => { const other = flows.get(item.config.flow); if (!other) throw fail('That flow does not exist any more.'); if (errors(other).length) throw fail(`"${other.name}" is not ready: ${errors(other)[0].message}`); const child = await start(other, { outside: run.outside, trigger: { kind: 'flow', from: run.flow.name }, inputs: Object.fromEntries(Object.entries(item.config.values).map(([key, value]) => [key, fillIn(value, data)])), parent: { run: run.id, step: item.id, depth: (run.parent?.depth || 0) + 1 } }); if (!ENDED.has(child.status)) { step.child = child.id; changed(run); return undefined; } if (child.status !== 'done') throw fail(child.error || 'The other flow did not finish.'); return { text: child.result.text, run: child.id }; },
    command: async (run, item) => { const other = rehearse(run, `run "${item.config.command}"`); if (other) return { ...other, ok: true, code: 0, [PORT]: 'pass' }; if (!(await commands()).includes(item.config.command)) throw fail(`This project has no command "${item.config.command}".`); const result = await office.command(item.config.command, { job: madeBy(run, item.config.on), run: run.id, minutes: item.config.minutes, signal: signalOf(run) }); return { [PORT]: result.ok ? 'pass' : 'fail', ok: result.ok, code: result.code, text: result.output }; },
    change: async (run, item, step, data) => {
      const from = run.steps[item.config.on]?.output; if (!from) throw fail('The step it takes the change from did not run.');
      // A list leaves one branch per item. What is already in your project is not taken twice.
      const jobs = (from.items ? from.items.map(one => one?.job) : [from.job]).filter(id => { const branch = id && office.job(id)?.branch; return branch?.files?.length && branch.state === 'open'; }), many = jobs.length > 1, what = item.config.action === 'apply' ? `apply ${many ? `these ${jobs.length} changes` : 'the change'} to your project` : `push ${many ? `${jobs.length} branches and open their pull requests` : 'the branch and open a pull request'}`, other = rehearse(run, what); if (other) return { ...other, done: false }; if (!jobs.length) return { done: false, text: 'There was no change to use.' }; if (item.config.ask && !step.allowed) { wonder(run, item, step, { message: `May I ${what}?\n\n${from.summary || from.text}`, buttons: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }], inner: true }); return undefined; }
      const urls = []; for (const [index, job] of jobs.entries()) try { urls.push(await office.useChange(job, item.config.action, clip(fillIn(item.config.title, data), 190))); } catch (error) { throw fail(`${many ? `${index} of ${jobs.length} went in. Then: ` : ''}${error.message}`); }
      return { done: true, url: urls.filter(Boolean).join('\n'), text: item.config.action === 'apply' ? `${many ? `${jobs.length} changes are` : 'The change is'} in your project, not committed.` : `Opened: ${urls.join(', ')}` };
    },
    backlog: async (run, item, _step, data) => { const other = rehearse(run, 'add a job to the backlog'); if (other) return other; const job = await office.backlog({ agent: item.config.bot, text: fillIn(item.config.text, data), source: { kind: 'flow', name: run.flow.name }, outside: run.outside }); return { job: job.id, text: job.title }; },
    notify: async (run, item, _step, data) => { const text = fillIn(item.config.text, data); if (!item.config.connection) { if (run.mode !== 'rehearsal') office.tell(run.flow.name, clip(text, 220)); return { text }; } return { ...(rehearse(run, 'send this') || await use(run, item.config.connection, 'send', { text, subject: run.flow.name })), text }; },
    service: async (run, item, _step, data) => { const other = rehearse(run, `use ${connections.get(item.config.connection)?.name || 'the connection'}`); if (other) return other; return use(run, item.config.connection, item.config.action, Object.fromEntries(Object.entries(item.config.values).map(([key, value]) => [key, fillIn(value, data)]))); },
    http: async (run, item, _step, data) => { const { method, connection } = item.config, url = fillUrl(item.config.url, data), other = rehearse(run, `call ${clip(url, 80)}`); if (other) return { ...other, status: 200, data: {} }; const headers = Object.fromEntries(item.config.headers.split('\n').map(line => line.split(/:\s*(.*)/s)).filter(([name, value]) => name?.trim() && value !== undefined).map(([name, value]) => [name.trim(), fillIn(value, data).replace(/[\r\n]+/g, ' ').trim()])), body = method === 'GET' ? undefined : fillBody(item.config.body, data) || undefined; const answer = await send({ method, url, headers, body, type: Object.entries(headers).find(([name]) => name.toLowerCase() === 'content-type')?.[1] || (body && parseJson(body) ? 'application/json' : undefined) }, { ...request, signal: signalOf(run), connection: connection ? connectionOf(connection) : null }); if (!answer.ok) throw fail(`It answered ${answer.status}: ${clip(answer.text, 200)}`); return { status: answer.status, text: answer.text.slice(0, 60000), data: answer.data }; }
  };
  /** An address with data in it. The server and the number of path parts are the ones you wrote, whatever the data says. */
  function fillUrl(template, data) { const shape = new URL(template.replace(/\{\{[^}]*\}\}/g, 'x')), url = new URL(template.replace(/\{\{[^}]*\}\}/g, spot => encodeURIComponent(fillIn(spot, data)))); if (url.origin !== shape.origin || url.pathname.split('/').length !== shape.pathname.split('/').length) throw fail('What an earlier step gave would change where this address goes.'); return url.href; }
  /** JSON keeps its shape whatever the data holds: quotes and line breaks in a result cannot break it. */
  function fillBody(template, data) { const shape = parseJson(template); if (!shape || typeof shape !== 'object') return fillIn(template, data); const fillAll = value => (typeof value === 'string' ? valueOf(value, data) ?? '' : Array.isArray(value) ? value.map(fillAll) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fillAll(item)])) : value); return JSON.stringify(fillAll(shape)); }
  const KIND = item => item.name || item.id;
  const connectionOf = id => { const found = connections.get(id); if (!found) throw fail('That connection does not exist here.'); return found; };
  const use = async (run, id, action, values) => { const connection = connectionOf(id), service = SERVICES[connection.service]; if (action === 'send' && !service.actions.send) throw fail(`${connection.name} cannot send messages.`); if (connection.service === 'email' && !values.to) values.to = /<([^>]+)>/.exec(connection.values.from)?.[1] || connection.values.from; return act(connection, action, values, { ...request, signal: signalOf(run) }); };
  function wonder(run, item, step, ask) { const { hours = 0, ...rest } = ask; step.status = 'waiting'; step.ask = { title: KIND(item), ...rest, message: String(rest.message).slice(0, 8000), at: now().toISOString(), ...(hours && { until: new Date(now().getTime() + hours * 3600e3).toISOString() }) }; changed(run); if (run.mode !== 'rehearsal') office.alert(`The flow "${run.flow.name}"`, 'has a question for you'); office.say('flow-asks', { title: run.flow.name, flow: run.flow.id, run: run.id, text: clip(rest.message, 160) }); }
  /** Keeps as many items of a list going as the step allows. */
  function more(run, item, step) {
    const data = dataOf(run), busy = step.work.filter(one => one.status === 'running').length, left = step.work.filter(one => one.status === 'pending');
    for (const one of left.slice(0, Math.max(0, item.config.parallel - busy))) { const index = step.work.indexOf(one); try { one.status = 'running'; one.job = hire(run, item, step, { agent: item.config.bot, title: `${KIND(item)} ${index + 1} of ${step.work.length}`, text: fillIn(item.config.prompt, { ...data, item: one.value }), fields: item.config.outputs, copies: item.config.parallel }).id; } catch (error) { one.status = 'failed'; one.error = error.message; one.job = null; if (!item.config.keep) { for (const other of step.work) if (other.status === 'running') office.cancel(other.job); broke(run, item, step, error.message); return; } } }
    if (left.length && !step.work.some(one => one.status === 'running') && step.work.some(one => one.status === 'pending')) { more(run, item, step); return; }
    const ready = step.work.filter(one => ['done', 'failed'].includes(one.status)).length; step.progress = `${ready} of ${step.work.length}`; changed(run);
    if (ready === step.work.length) { const good = step.work.filter(one => one.status === 'done'); finish(run, item, step, { items: step.work.map(one => one.output || { error: one.error, text: '' }), text: step.work.map((one, index) => `### ${index + 1}. ${clip(asText(one.value?.title ?? one.value), 100)}\n\n${one.status === 'done' ? one.output.text : `Failed: ${one.error}`}`).join('\n\n'), count: good.length, failed: step.work.length - good.length }); }
  }
  /** The maker goes on in the same conversation and on the same branch, with what the checker said. */
  function sendBack(run, item, step) { office.again(step.maker, `Your work does not pass yet:\n\n${step.notes}\n\nFix it.`).then(job => { if (CLOSED.has(step.status)) return; step.expect = step.maker; changed(run); jobChanged(job); }).catch(error => { if (!CLOSED.has(step.status)) broke(run, item, step, error.message); }); }
  /** The office tells us a job of a flow moved. */
  function jobChanged(job) { const run = runs.get(job.flow.run), step = run?.steps[job.flow.step]; try { jobMoved(job); } catch (error) { if (step) broke(run, nodeOf(run, job.flow.step), step, error.message); } }
  function jobMoved(job) {
    const run = runs.get(job.flow.run), step = run?.steps[job.flow.step], item = run && nodeOf(run, job.flow.step); if (!step || ENDED.has(run.status) || !['running', 'waiting'].includes(step.status) || !step.jobs?.includes(job.id) || !alive(run)) return; if (job.mode === 'rehearsal') run.mode = 'rehearsal';
    if (job.status === 'needs-you') { step.status = 'waiting'; changed(run); return; } if (['queued', 'running', 'waiting'].includes(job.status)) { if (step.status === 'waiting') { step.status = 'running'; changed(run); } return; } if (!['done', 'failed', 'cancelled'].includes(job.status)) return;
    step.status = 'running'; const ok = job.status === 'done', error = job.error || (job.status === 'cancelled' ? 'The job was cancelled.' : 'The job failed.');
    if (item.type === 'each') { const one = step.work.find(entry => entry.job === job.id); if (!one || one.status !== 'running') return; one.status = ok ? 'done' : 'failed'; if (ok) one.output = trim(jobOutput(job), 20000); else one.error = error; if (!ok && !item.config.keep) { for (const other of step.work) if (other.status === 'running') office.cancel(other.job); broke(run, item, step, error); return; } more(run, item, step); return; }
    if (!ok) { broke(run, item, step, error, job.status === 'cancelled'); return; } if (item.type === 'meeting') { finish(run, item, step, { text: job.text, summary: job.result?.summary || '', tasks: (job.proposals || []).map(task => `${task.title}: ${task.brief}`), job: job.id }); return; }
    if (item.type === 'refine') {
      if (job.id !== step.expect) return;
      if (step.part === 'make') { step.part = 'check'; step.maker = job.id; step.made = trim(jobOutput(job)); step.expect = hire(run, item, step, { agent: item.config.checker, readOnly: true, title: `Check: ${KIND(item)}`, after: [job.id], text: `Check a teammate's work. What was asked:\n\n${fillIn(item.config.prompt, dataOf(run))}\n\nIt has to meet this:\n${fillIn(item.config.criteria, dataOf(run))}\n\nPass it only when it meets all of it. Otherwise say exactly what to change.`, fields: [{ key: 'pass', type: 'yes-no', about: 'whether it meets everything' }, { key: 'notes', type: 'text', about: 'what has to change, or why it passes' }] }).id; return; }
      const { pass, notes = '' } = job.result?.data || {}; if (pass === true || step.round >= item.config.rounds) { finish(run, item, step, { ...step.made, [PORT]: pass === true ? 'pass' : 'gave-up', notes, rounds: step.round }); return; }
step.round++; step.part = 'make'; step.expect = null; step.progress = `round ${step.round} of ${item.config.rounds}`; step.notes = notes || job.text; changed(run); sendBack(run, item, step); return;
    }
    finish(run, item, step, jobOutput(job));
  }

  /* ── Your answers and orders ──────────────────────────────────── */
  const runOf = id => { const run = runs.get(String(id || '')); if (!run) throw fail('That run does not exist any more.', 404); return run; };
  function answer(id, stepId, button, text = '') {
    const run = runOf(id), step = run.steps[String(stepId)], item = nodeOf(run, String(stepId)); if (!step?.ask || step.status !== 'waiting') throw fail('That was already answered.', 409); const chosen = step.ask.buttons.find(one => one.id === button); if (!chosen) throw fail('Choose one of the answers.'); const { ask } = step; step.ask = null;
    if (ask.uncertain) { if (button === 'again') { step.status = 'pending'; changed(run); advance(run); } else finish(run, item, step, { text: '', skipped: true, [PORT]: portsOf(item)[0] }); return brief(run); }
    if (ask.inner) { if (button === 'yes') { step.allowed = true; step.status = 'pending'; changed(run); advance(run); } else finish(run, item, step, { done: false, text: 'You said no.' }); return brief(run); } finish(run, item, step, { [PORT]: chosen.id, button: chosen.label, text: String(text).slice(0, 12000) }); return brief(run);
  }
  function cancel(id) { const run = runOf(id); end(run, 'cancelled', 'You stopped it.'); return brief(run); }
  const flowOf = id => { const flow = flows.get(String(id || '')); if (!flow) throw fail('That flow does not exist.', 404); return flow; };
  async function launch(id, { inputs = {}, pins = false } = {}) { const flow = flowOf(id); await commands(); const wrong = errors(flow); if (wrong.length) throw fail(`It is not ready: ${wrong[0].message}`); return brief(await start(flow, { inputs, pins: pins ? local.pins[flow.id] || {} : {} })); }
  /** Runs one step alone, with what the steps before it gave last time. */
  async function test(id, nodeId) { const flow = flowOf(id), item = flow.nodes.find(one => one.id === nodeId); if (!item || ['trigger', 'note', 'join'].includes(item.type)) throw fail('This step cannot be tried alone.'); await commands(); const wrong = errors(flow).find(issue => issue.node === nodeId); if (wrong) throw fail(wrong.message); const last = lastValues(flow), steps = {}; for (const one of before(flow, nodeId)) if (last[one]) steps[one] = last[one]; const source = [...runs.values()].filter(run => run.flow.id === flow.id).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0]; return brief(await start(flow, { test: nodeId, steps, inputs: source?.input || {}, outside: Boolean(source?.outside), trigger: source ? { ...source.trigger, kind: 'manual' } : { kind: 'manual' } })); }
  /** A new run that keeps the results of everything that does not come after the chosen step. */
  async function replay(id, nodeId) { const old = runOf(id); if (!ENDED.has(old.status)) throw fail('Wait for this run to end, or stop it first.', 409); const flow = flowOf(old.flow.id), from = flow.nodes.find(item => item.id === nodeId); if (!from) throw fail('That step is not in the flow any more.'); await commands(); const wrong = errors(flow); if (wrong.length) throw fail(`It is not ready: ${wrong[0].message}`); const again = after(flow, nodeId), steps = {}; for (const item of flow.nodes) if (!again.has(item.id) && ['done', 'skipped'].includes(old.steps[item.id]?.status)) steps[item.id] = old.steps[item.id]; else if (!again.has(item.id) && OUTSIDE.has(item.type) && old.steps[item.id]?.attempts) steps[item.id] = { status: 'pending', attempts: 0, doubt: true }; return brief(await start(flow, { steps, outside: Boolean(old.outside), inputs: old.input, trigger: old.trigger.kind === 'flow' ? { kind: 'manual' } : old.trigger, from: Object.keys(old.steps).find(key => nodeOf(old, key)?.type === 'trigger' && old.steps[key].status === 'done') })); }
  const lastValues = flow => { const found = { ...Object.fromEntries(Object.entries(local.pins[flow.id] || {}).map(([id, pin]) => [id, { status: 'done', ...pin }])) }; for (const run of [...runs.values()].filter(item => item.flow.id === flow.id).sort((a, b) => b.startedAt.localeCompare(a.startedAt))) for (const [id, step] of Object.entries(run.steps)) if (!found[id] && step.status === 'done' && step.output !== undefined) found[id] = { status: 'done', port: step.port, output: step.output }; return found; };
  async function pin(id, nodeId, on, output) { const flow = flowOf(id), mine = (local.pins[flow.id] ||= {}); if (!on) delete mine[nodeId]; else { const item = flow.nodes.find(one => one.id === nodeId); if (!item) throw fail('That step does not exist.'); const last = lastValues(flow)[nodeId], value = output === undefined ? last?.output : output; if (value === undefined) throw fail('Run this step once first, or write what it should give.'); if (JSON.stringify(value).length > 100000) throw fail('That is too much to pin.'); mine[nodeId] = { port: portsOf(item).includes(last?.port) ? last.port : portsOf(item)[0], output: value }; } await keep(); return { pins: local.pins[flow.id] }; }

  async function save(input, { create = false, base = null } = {}) {
    const flow = validFlow(input); if (base) { await load(); const there = flows.get(flow.id); if (there && versionOf(there) !== base) throw fail('This flow was changed somewhere else since you opened it.', 409); } if (create && flows.has(flow.id)) { const base = flow.id.slice(0, 34); let n = 2; while (flows.has(`${base}-${n}`)) n++; flow.id = `${base}-${n}`; if ([...flows.values()].some(other => other.name === flow.name)) flow.name = `${flow.name.slice(0, 54)} ${n}`; } if (create && flows.size >= 100) throw fail('An office has at most 100 flows.');
    const old = flows.get(flow.id), wasOn = old && isOn(old), others = allOn().filter(id => id !== flow.id); await commands(); await mkdir(dir, { recursive: true }); await atomic(join(dir, `${flow.id}.json`), pretty(flow)); flows.set(flow.id, flow);
    // You changed it here, so it stays on; a change that breaks it turns it off.
    if (wasOn) { if (errors(flow).length) delete local.on[flow.id]; else local.on[flow.id] = sealOf(flow); await keep(); } await keepOn(others); watchFiles(); emit({ kind: 'flows' }); return { flow, version: versionOf(flow), issues: issuesOf(flow, around()), on: isOn(flow) };
  }
  async function remove(id) { const flow = flowOf(id); delete local.queue[flow.id]; delete local.on[flow.id]; for (const run of runs.values()) if (run.flow.id === flow.id && !ENDED.has(run.status)) cancel(run.id); await rm(join(dir, `${flow.id}.json`), { force: true }); flows.delete(flow.id); for (const key of ['on', 'tokens', 'pins', 'failures']) delete local[key][flow.id]; await keep(); watchFiles(); emit({ kind: 'flows' }); return { deleted: flow.id }; }
  async function turn(id, on) {
    const flow = flowOf(id); if (!on) { delete local.on[flow.id]; await keep(); watchFiles(); emit({ kind: 'flows' }); return { on: false }; }
    await commands(); const wrong = errors(flow); if (wrong.length) throw fail(`It is not ready: ${wrong[0].message}`); if (!flow.nodes.some(item => item.type === 'trigger' && item.config.kind !== 'manual')) throw fail('It only starts by hand. Give its start a time or an event first.');
    local.on[flow.id] = sealOf(flow); local.failures[flow.id] = 0; if (flow.nodes.some(item => item.type === 'trigger' && item.config.kind === 'webhook')) local.tokens[flow.id] ||= randomBytes(24).toString('base64url'); await followCommit(true); await keep(); watchFiles(); emit({ kind: 'flows' }); return { on: true };
  }
  const entry = async id => { const found = FLOWS.find(item => item.id === id); if (!found) throw fail('That flow is not in the library.', 404); return save(fromLibrary(found, { bots: office.bots(), roles: office.roles }), { create: true }); };
  /** A flow someone else made: saved, never on, with what it can do said out loud. */
  async function bring(input) { let flow; try { flow = validFlow(input); } catch (error) { throw fail(`This file is not a flow the HQ can read: ${error.message}`); } const saved = await save(flow, { create: true }); return { ...saved, powers: powersOf(saved.flow, around()) }; }

  /* ── Connections ──────────────────────────────────────────────── */
  const shown = connection => ({ id: connection.id, service: connection.service, name: connection.name, checked: connection.checked || null, problem: connection.problem || null, values: Object.fromEntries(SERVICES[connection.service].fields.map(item => [item.key, item.secret ? (connection.values[item.key] ? '•••' : '') : connection.values[item.key]])), used: [...flows.values()].filter(flow => flow.nodes.some(item => item.config.connection === connection.id)).map(flow => flow.name) });
  async function connect(input) { const old = input.id ? connectionOf(input.id) : null; if (!old && connections.size >= 40) throw fail('At most 40 connections.'); const clean = validConnection({ ...input, service: old?.service || input.service }, old); if (old) { const id = old.id; connections.set(id, { id, ...clean }); } else { const base = clean.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || clean.service; let id = base; for (let n = 2; connections.has(id); n++) id = `${base}-${n}`; connections.set(id, { id, ...clean }); input = { ...input, id }; } await keepConnections(); emit({ kind: 'flows' }); return shown(connections.get(input.id)); }
  async function disconnect(id) { connectionOf(id); connections.delete(id); delete local.telegram[id]; await keepConnections(); await keep(); emit({ kind: 'flows' }); return { deleted: id }; }
  async function check(id) { const connection = connectionOf(id); try { const result = await tryConnection(connection, request); Object.assign(connection, { checked: now().toISOString(), problem: null }); return result; } catch (error) { connection.problem = redact(error.message, connection); throw error; } finally { await keepConnections(); emit({ kind: 'flows' }); } }
  /** Who wrote to the Telegram bot lately, so you pick your own chat instead of hunting for a number. */
  async function chats(id) { const connection = connectionOf(id); if (connection.service !== 'telegram') throw fail('Only Telegram needs this.'); const found = new Map(); for (const message of await messages(connection, 0, request)) found.set(message.chat, message.from || message.chat); return { chats: [...found].map(([chat, from]) => ({ chat, from })) }; }

  /* ── Triggers ─────────────────────────────────────────────────── */
  const live = (kind, more = () => true) => [...flows.values()].filter(isOn).flatMap(flow => flow.nodes.filter(item => item.type === 'trigger' && !item.off && item.config.kind === kind && more(item.config, flow)).map(item => [flow, item]));
  const busy = flow => starting.has(flow.id) || [...runs.values()].some(run => run.flow.id === flow.id && !ENDED.has(run.status) && !run.test);
  /** Starts a flow for an event. Says what became of it: a run, a place in the queue, or why not. */
  async function fire(flow, item, trigger, outside = false) {
    if (off() || office.paused()) return { refused: 'The office is paused.' };
    const wait = async () => { const list = (local.queue[flow.id] ||= []); if (list.length >= 20) { office.say('flow-skipped', { title: flow.name, flow: flow.id, text: '20 starts wait already' }); return { refused: 'Too many starts wait already.' }; } list.push({ item: item.id, trigger: trim(trigger), outside }); await keep(); return { queued: true }; };
    if (busy(flow) || local.queue[flow.id]?.length) { if (flow.overlap === 'queue') return wait(); office.say('flow-skipped', { title: flow.name, flow: flow.id, text: 'the last run is still going' }); return { refused: 'The last run is still going.' }; }
    return launchFor(flow, item, trigger, outside, wait);
  }
  // Marked as starting before anything is awaited, so events that arrive together cannot all get in.
  async function launchFor(flow, item, trigger, outside, full) {
    starting.add(flow.id);
    try { await commands(); const wrong = errors(flow); if (wrong.length) throw fail(wrong[0].message); return { run: await start(flow, { from: item.id, trigger, outside }) }; } catch (error) { if (error.status === 409 && full && flow.overlap === 'queue') return await full(); office.say('flow-failed', { title: flow.name, flow: flow.id, text: clip(error.message, 160) }); return { refused: error.message, full: error.status === 409 }; } finally { starting.delete(flow.id); }
  }
  /** Gives waiting starts their turn. One leaves the queue only once it runs. */
  function drain() {
    if (off() || office.paused()) return;
    for (const [id, list] of Object.entries(local.queue)) { const flow = flows.get(id); if (!list.length || !flow || !isOn(flow)) { delete local.queue[id]; keep().catch(() => {}); continue; } if (busy(flow)) continue; const { item, trigger, outside } = list[0], node = flow.nodes.find(one => one.id === item); if (!node) { list.shift(); continue; } launchFor(flow, node, trigger, outside).then(async done => { if (done.full) return; list.shift(); await keep(); }).catch(() => {}); }
  }
  async function followCommit(force = false) { if (!force && !live('commit').length) return null; const head = await git(cwd, ['rev-parse', '-q', '--verify', 'HEAD']); if (!head.ok) return null; const sha = head.stdout.trim(), old = local.commit; local.commit = sha; return old && old !== sha && !force ? [old, sha] : null; }
  function watchFiles() {
    const need = !off() && live('files').length > 0; if (need === Boolean(watchers.files)) return; if (!need) { watchers.files.close(); watchers.files = null; clearTimeout(watchers.timer); return; }
    try { watchers.files = watch(cwd, { recursive: true }, (_event, name) => { const path = String(name || '').replaceAll('\\', '/'); if (!path || /(^|\/)(\.git|node_modules|\.maverick)(\/|$)/.test(path)) return; if (watchers.changed.size < 500) watchers.changed.add(path); clearTimeout(watchers.timer); watchers.timer = setTimeout(filesChanged, settle); watchers.timer.unref(); }); watchers.files.on('error', () => { watchers.files?.close(); watchers.files = null; }); } catch { watchers.files = null; }
  }
  function filesChanged() { const paths = [...watchers.changed]; watchers.changed.clear(); for (const [flow, item] of live('files')) { const match = globs(item.config.paths), mine = paths.filter(match).sort(); // What the flow itself just changed does not start it again.
      if (mine.length && !busy(flow) && now().getTime() - (cooled.get(flow.id) || 0) > 2 * settle) fire(flow, item, { kind: 'files', files: mine.join('\n'), count: mine.length }); } }
  /** A job outside any flow ended: some flows wait for that. */
  function jobEnded(job) { for (const [flow, item] of live('job', config => (!config.bot || config.bot === job.agent) && (config.result === 'any' || config.result === job.status))) fire(flow, item, { kind: 'job', title: job.title, bot: job.name, status: job.status, text: job.text, summary: job.result?.summary || job.error || '' }, Boolean(job.outside)); }
  async function pulse() {
    if (off() || pulsing) return; pulsing = true;
    try {
      const at = now(), since = local.looked ? new Date(local.looked) : at;
      for (const run of runs.values()) if (!ENDED.has(run.status)) for (const [id, step] of Object.entries(run.steps)) { if (step.status === 'waiting' && step.until && new Date(step.until) <= at) { delete step.until; finish(run, nodeOf(run, id), step, {}); } else if (step.status === 'waiting' && step.ask?.until && new Date(step.ask.until) <= at) finish(run, nodeOf(run, id), step, { [PORT]: 'late', button: '', text: '' }); }
      if (office.paused()) { if (!local.looked) { local.looked = at.toISOString(); await keep(); } return; } local.looked = at.toISOString(); drain(); const late = at.getTime() - since.getTime() > 120000;
      for (const [flow, item] of live('schedule', config => !late || config.schedule.catchUp)) { const due = dueSince(item.config.schedule, since, at); if (due) fire(flow, item, { kind: 'schedule', time: due.toLocaleString(), ...(late && { late: true }) }); } if (late) for (const [flow] of live('schedule', config => !config.schedule.catchUp && dueSince(config.schedule, since, new Date(at.getTime() - 60000)))) office.say('flow-skipped', { title: flow.name, flow: flow.id, text: 'the HQ was closed or paused at its time' });
      const moved = await followCommit(); if (moved) { const log = await git(cwd, ['log', '--format=%h %an: %s', '-30', `${moved[0]}..${moved[1]}`]); if (log.stdout.trim()) for (const [flow, item] of live('commit')) fire(flow, item, { kind: 'commit', commit: moved[1], range: `${moved[0].slice(0, 12)}..${moved[1].slice(0, 12)}`, commits: log.stdout.trim() }); }
      const heard = new Map(live('message').map(([, item]) => [item.config.connection, null])); for (const id of heard.keys()) { const connection = connections.get(id); if (connection?.service !== 'telegram' || !connection.values.chat) continue; const first = local.telegram[id] === undefined; try { for (const message of await messages(connection, first ? -1 : local.telegram[id], request)) { local.telegram[id] = Math.max(local.telegram[id] || 0, message.id); if (first || message.chat !== String(connection.values.chat) || !message.text) continue; for (const [flow, item] of live('message', config => config.connection === id && (!config.contains || message.text.toLowerCase().includes(config.contains.toLowerCase())))) fire(flow, item, { kind: 'message', text: message.text, from: message.from }); } local.telegram[id] ??= 0; connection.problem = null; } catch (error) { connection.problem = error.message; } }
      await keep();
    } finally { pulsing = false; }
  }
  /** A program on this machine calls a flow. Wrong name and wrong token look the same from outside. */
  async function hook(id, token, body, key) {
    const flow = flows.get(id), mine = flow && isOn(flow) && local.tokens[id], digest = value => createHash('sha256').update(String(value)).digest(); if (!timingSafeEqual(digest(token || ''), digest(mine || randomBytes(16))) || !mine) throw fail('Not found', 404);
    const minute = Math.floor(now().getTime() / 60000), used = calls.get(id)?.minute === minute ? calls.get(id).count : 0; if (used >= 30) throw fail('Too many calls. Try again in a minute.', 429); calls.set(id, { minute, count: used + 1 }); const start = live('webhook').find(([one]) => one === flow)?.[1]; if (!start) throw fail('Not found', 404); const given = { kind: 'webhook', data: trim(body), text: asText(body).slice(0, 20000) };
    const mark = key && `${id}:${String(key).slice(0, 200)}`; if (mark && seen.has(mark)) return { run: seen.get(mark), repeated: true }; if (mark) { for (const old of [...seen.keys()].slice(0, Math.max(0, seen.size - 500))) seen.delete(old); seen.set(mark, null); }
    const made = await fire(flow, start, given, true); if (made.refused) { if (mark) seen.delete(mark); throw fail(made.refused, office.paused() ? 503 : 409); } if (mark) seen.set(mark, made.run?.id || null); return made.queued ? { run: null, queued: true } : { run: made.run.id };
  }

  const library = FLOWS.map(entry => { const flow = fromLibrary(entry, { bots: [], roles: office.roles }); return { id: flow.id, name: flow.name, description: flow.description, map: miniature(flow) }; });

  /* ── Reading ──────────────────────────────────────────────────── */
  const upcoming = flow => (isOn(flow) ? flow.nodes.filter(item => item.type === 'trigger' && !item.off && item.config.kind === 'schedule').flatMap(item => nextTimes(item.config.schedule, now(), 3)).sort((a, b) => a - b).slice(0, 3).map(at => at.toISOString()) : []);
  async function overview() {
    await load(); await commands(); const list = [...runs.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return { flows: [...flows.values()].map(flow => ({ id: flow.id, name: flow.name, description: flow.description, map: miniature(flow), steps: flow.nodes.filter(item => !['note', 'trigger'].includes(item.type)).length, triggers: flow.nodes.filter(item => item.type === 'trigger').map(item => item.config.kind), schedules: flow.nodes.filter(item => item.type === 'trigger' && item.config.kind === 'schedule').map(item => item.config.schedule), bots: [...new Set(flow.nodes.flatMap(item => [item.config.bot, item.config.checker, ...(item.config.bots || [])]).filter(Boolean))], inputs: flow.inputs, on: isOn(flow), changedElsewhere: Boolean(local.on[flow.id]) && !isOn(flow), ready: !errors(flow).length, next: upcoming(flow), last: list.filter(run => run.flow.id === flow.id && !run.test).slice(0, 10).map(run => ({ id: run.id, status: run.status, startedAt: run.startedAt })) })), problems, runs: list.slice(0, 60).map(brief), connections: [...connections.values()].map(shown), library,
      routines: office.routines().map(item => ({ ...item, next: item.on && item.schedule ? nextTimes(item.schedule, now(), 3).map(at => at.toISOString()) : [] })), services: catalog() };
  }
  async function detail(id) { await load(); await commands(); const flow = flowOf(id); return { flow, version: versionOf(flow), issues: issuesOf(flow, around()), on: isOn(flow), powers: powersOf(flow, around()), pins: local.pins[flow.id] || {}, values: Object.fromEntries(Object.entries(lastValues(flow)).map(([key, step]) => [key, trim(step.output, 4000)])), fields: Object.fromEntries(flow.nodes.map(item => [item.id, fieldsOf(item)])), commands: [...wanted], hook: local.tokens[flow.id] ? { path: `/api/hooks/${flow.id}`, token: local.tokens[flow.id] } : null, runs: [...runs.values()].filter(run => run.flow.id === flow.id).sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 30).map(brief), next: upcoming(flow) }; }
  const asks = () => [...runs.values()].filter(run => !ENDED.has(run.status)).flatMap(run => Object.entries(run.steps).filter(([, step]) => step.status === 'waiting' && step.ask).map(([id, step]) => ({ run: run.id, step: id, flow: run.flow.id, name: run.flow.name, title: nodeOf(run, id).name || id, ...step.ask })));
  const review = input => { const flow = validFlow(input); return { flow, issues: issuesOf(flow, around()), fields: Object.fromEntries(flow.nodes.map(item => [item.id, fieldsOf(item)])), ports: Object.fromEntries(flow.nodes.map(item => [item.id, portsOf(item)])) }; };

  /* ── Opening and closing ──────────────────────────────────────── */
  async function open() {
    runs.clear(); await load(); local = { ...local, ...parseJson(await readFile(join(state, 'flows.json'), 'utf8').catch(() => '')) }; connections = new Map((parseJson(await readFile(join(state, 'connections.json'), 'utf8').catch(() => '')) || []).filter(item => item?.id && Object.hasOwn(SERVICES, item.service)).map(item => [item.id, item]));
    for (const file of (await readdir(runsDir).catch(() => [])).filter(name => /^[0-9a-f]{8}\.json$/.test(name))) { const run = parseJson(await readFile(join(runsDir, file), 'utf8').catch(() => '')); if (run?.id && run.flow?.nodes) runs.set(run.id, run); }
    for (const run of runs.values()) if (!ENDED.has(run.status)) for (const [id, step] of Object.entries(run.steps)) {
      const item = nodeOf(run, id); if (step.status === 'again') step.status = 'pending'; if (step.status !== 'running' || step.jobs?.length || step.child) continue;
if (OUTSIDE.has(item.type) && run.mode !== 'rehearsal') doubt(item, step); else step.status = 'pending';
    }
    watchFiles(); await followCommit(!local.commit);
  }
  /** Goes on with what was waiting, after opening or a pause. */
  function resume() {
    for (const run of [...runs.values()]) {
      if (ENDED.has(run.status)) continue;
      for (const [id, step] of Object.entries(run.steps)) try {
        if (!['running', 'waiting'].includes(step.status)) continue; const item = nodeOf(run, id), child = step.child && runs.get(step.child);
        if (step.child && (!child || ENDED.has(child.status))) { if (child?.status === 'done') finish(run, item, step, { text: child.result?.text || '', run: child.id }); else broke(run, item, step, child?.error || 'The other flow is gone.'); continue; }
        if (item.type === 'refine' && step.jobs && step.expect === null && office.job(step.maker)) { sendBack(run, item, step); continue; }
        for (const jobId of step.jobs || []) { const job = office.job(jobId); if (job) { jobChanged(job); continue; } // Its job was never saved, so nothing came of it yet.
          if (item.type === 'each') { const one = step.work?.find(entry => entry.job === jobId); if (one?.status === 'running') Object.assign(one, { status: 'pending', job: null }); } else if (jobId === (step.expect ?? jobId)) { for (const key of ['jobs', 'expect', 'part', 'maker']) delete step[key]; step.status = 'pending'; break; } }
        if (item.type === 'each' && step.work && step.status === 'running') more(run, item, step);
      } catch (error) { broke(run, nodeOf(run, id), step, error.message); }
      advance(run);
    }
    drain();
  }
  function close() {
    // Synchronous on purpose, as in the office: the process may be about to exit.
    if (!off()) try { mkdirSync(runsDir, { recursive: true }); for (const id of saving.keys()) if (runs.has(id)) writeFileSync(join(runsDir, `${id}.json`), JSON.stringify(runs.get(id)), { mode: 0o600 }); } catch { /* the folder is gone */ }
    for (const controller of aborts.values()) controller.abort();
    closed = true; watchers.files?.close(); clearTimeout(watchers.timer);
  }
  /** Open work that would go on by itself: a question or a wait is not. */
  const unfinished = () => [...runs.values()].some(run => !ENDED.has(run.status) && Object.values(run.steps).some(step => ['running', 'pending', 'again'].includes(step.status)) && !Object.values(run.steps).some(step => step.status === 'waiting'));
  const holds = id => [...runs.values()].some(run => !ENDED.has(run.status) && Object.values(run.steps).some(step => step.jobs?.includes(id) || step.output?.job === id));
  /** Another process has the office: stop what is on its way, and let nothing it answers count. */
  function halt() { for (const controller of aborts.values()) controller.abort(); aborts.clear(); runs.clear(); watchFiles(); }
  return { halt, scrub, allOn, keepOn, open, close, resume, unfinished, holds, pulse, jobChanged, jobEnded, overview, detail, asks, review, save, remove, turn, launch, test, replay, pin, answer, cancel, entry, bring, connect, disconnect, check, chats, hook, run: id => ({ ...brief(runOf(id)), flow: runOf(id).flow, input: runOf(id).input, trigger: runOf(id).trigger, steps: runOf(id).steps }), tidy: input => ({ layout: tidy(validFlow(input)) }), times: schedule => ({ next: nextTimes(schedule, now(), 5).map(at => at.toISOString()) }), powers: id => powersOf(flowOf(id), around()), exists: id => flows.has(id), around, waiting: () => Promise.all([...saving.values()].map(item => item.work)) };
}
