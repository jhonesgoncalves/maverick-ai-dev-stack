import { createHash } from 'node:crypto';
import { URL } from 'node:url';
import { z } from 'zod';
import { ID } from './model.js';
import { SERVICES } from './services.js';
import { OPERATORS, references } from './template.js';

// A flow: steps and the lines between them, as one JSON file in `.maverick/office/flows/`. The file
// says what happens; whether it may start by itself is decided on each machine and never in the file.

export const FLOW_LIMITS = { nodes: 60, items: 50, steps: 200, active: 10, depth: 3, rounds: 5 };
const KEY = /^[a-z][a-z0-9-]{0,30}$/, RESERVED = ['input', 'trigger', 'item', 'now', 'today', 'run', 'flow'], TAKEN = ['text', 'summary', 'files', 'branch', 'job', 'error'];
const text = (max = 12000) => z.string().max(max).default(''), time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), bot = z.string().regex(ID).or(z.literal('')).default('');
const outputs = z.array(z.object({ key: z.string().regex(/^[a-z][\w]{0,30}$/i), type: z.enum(['text', 'number', 'yes-no', 'list', 'choice']), about: z.string().max(200).default(''), options: z.array(z.string().max(60)).max(12).default([]) })).max(12).default([]);
const rule = z.object({ left: text(2000), op: z.enum(Object.keys(OPERATORS)), right: text(2000) }), step = z.string().regex(KEY).or(z.literal('')).default('');

/** Every kind of step: what it is called, what can come out of it, and its settings. */
export const KINDS = {
  trigger: { title: 'Start', ports: () => ['out'], config: z.object({
    kind: z.enum(['manual', 'schedule', 'commit', 'files', 'job', 'webhook', 'message']).default('manual'),
    schedule: z.object({ every: z.enum(['minutes', 'hour', 'day']).default('day'), minutes: z.number().int().min(5).max(720).default(30), minute: z.number().int().min(0).max(59).default(0), times: z.array(time).max(12).default(['09:00']), days: z.array(z.number().int().min(0).max(6)).max(7).default([1, 2, 3, 4, 5]), from: time.optional(), to: time.optional(), catchUp: z.boolean().default(false) }).prefault({}),
    paths: text(1000), bot, result: z.enum(['done', 'failed', 'any']).default('done'), connection: text(60), contains: text(200) }) },
  bot: { title: 'Ask a bot', ports: () => ['out'], config: z.object({ bot, prompt: text(), outputs, on: step }) },
  each: { title: 'For each item', ports: () => ['out'], config: z.object({ list: text(4000), bot, prompt: text(), outputs, parallel: z.number().int().min(1).max(5).default(2), keep: z.boolean().default(true) }) },
  refine: { title: 'Repeat until it passes', ports: () => ['pass', 'gave-up'], config: z.object({ bot, prompt: text(), checker: bot, criteria: text(4000), rounds: z.number().int().min(1).max(FLOW_LIMITS.rounds).default(3) }) },
  meeting: { title: 'Call a meeting', ports: () => ['out'], config: z.object({ bots: z.array(z.string().regex(ID)).max(6).default([]), prompt: text(), rounds: z.number().int().min(1).max(3).default(1) }) },
  if: { title: 'Check a condition', ports: () => ['yes', 'no'], config: z.object({ match: z.enum(['all', 'any']).default('all'), rules: z.array(rule).min(1).max(10).default([{ left: '', op: 'yes', right: '' }]) }) },
  choose: { title: 'Choose a path', ports: config => [...config.cases.map(item => item.id), 'else'], config: z.object({ value: text(2000), cases: z.array(z.object({ id: z.string().regex(KEY), value: z.string().max(200) })).min(1).max(8).default([{ id: 'case-1', value: '' }]) }) },
  ask: { title: 'Ask me', ports: config => [...config.buttons.map(item => item.id), ...(config.hours ? ['late'] : [])], config: z.object({ message: text(4000), buttons: z.array(z.object({ id: z.string().regex(KEY), label: z.string().trim().max(40) })).min(1).max(5).default([{ id: 'yes', label: 'Go on' }, { id: 'no', label: 'Stop here' }]), write: z.boolean().default(false), hours: z.number().min(0).max(720).default(0) }) },
  join: { title: 'Wait for all', ports: () => ['out'], config: z.object({ mode: z.enum(['all', 'any']).default('all') }) },
  wait: { title: 'Wait', ports: () => ['out'], config: z.object({ minutes: z.number().min(0).max(43200).default(10), until: time.optional() }) },
  set: { title: 'Prepare data', ports: () => ['out'], config: z.object({ fields: z.array(z.object({ key: z.string().regex(/^[a-z][\w]{0,30}$/i), value: text() })).min(1).max(12).default([{ key: 'text', value: '' }]) }) },
  flow: { title: 'Run another flow', ports: () => ['out'], config: z.object({ flow: z.string().regex(ID).or(z.literal('')).default(''), values: z.record(z.string().max(40), z.string().max(12000)).default({}) }) },
  command: { title: 'Run a project command', ports: () => ['pass', 'fail'], config: z.object({ command: text(300), on: step, minutes: z.number().min(1).max(60).default(10) }) },
  change: { title: 'Use a change', ports: () => ['out'], config: z.object({ on: step, action: z.enum(['apply', 'pull-request']).default('apply'), ask: z.boolean().default(true), title: text(200) }) },
  backlog: { title: 'Add to the backlog', ports: () => ['out'], config: z.object({ bot, text: text() }) },
  notify: { title: 'Tell me', ports: () => ['out'], config: z.object({ connection: text(60), text: text(4000) }) },
  service: { title: 'Use a connection', ports: () => ['out'], config: z.object({ connection: text(60), action: text(60), values: z.record(z.string().max(40), z.string().max(12000)).default({}) }) },
  http: { title: 'Call an address', ports: () => ['out'], config: z.object({ method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).default('GET'), url: text(2000), headers: text(2000), body: text(), connection: text(60) }) },
  note: { title: 'Note', ports: () => [], config: z.object({ text: text(2000) }) }
};
const node = z.object({ id: z.string().regex(KEY), type: z.enum(Object.keys(KINDS)), name: z.string().trim().max(60).default(''), config: z.record(z.string(), z.unknown()).default({}), retry: z.number().int().min(0).max(3).default(0), onError: z.enum(['stop', 'continue', 'branch']).default('stop'), off: z.boolean().default(false) });
const schema = z.object({
  schema: z.literal('maverick.hq-flow/v1').default('maverick.hq-flow/v1'), id: z.string().regex(ID), name: z.string().trim().min(1).max(60), description: z.string().max(400).default(''),
  inputs: z.array(z.object({ key: z.string().regex(/^[a-z][\w]{0,30}$/i), label: z.string().trim().max(60).default(''), value: z.string().max(4000).default(''), required: z.boolean().default(true) })).max(10).default([]),
  overlap: z.enum(['skip', 'queue']).default('skip'), nodes: z.array(node).max(FLOW_LIMITS.nodes).default([]),
  edges: z.array(z.object({ from: z.string().regex(KEY), port: z.string().regex(KEY).default('out'), to: z.string().regex(KEY) })).max(200).default([]),
  layout: z.record(z.string().regex(KEY), z.tuple([z.number().finite(), z.number().finite()])).default({})
});
const problem = error => error.issues.slice(0, 4).map(issue => `${issue.path.join('.') || 'the flow'} ${issue.code === 'too_big' ? (issue.origin === 'array' ? `has more than ${issue.maximum} entries` : issue.origin === 'string' ? `is longer than ${issue.maximum} characters` : `is more than ${issue.maximum}`) : issue.code === 'too_small' ? 'is missing or too small' : issue.message}`).join('; ');
export const portsOf = item => [...KINDS[item.type].ports(item.config), ...(item.onError === 'branch' && !['trigger', 'note', 'join'].includes(item.type) ? ['error'] : [])];
/** A flow with every setting in place, or an error that names what is wrong. Unfinished flows are fine: see `issuesOf`. */
export function validFlow(input) {
  const parsed = schema.safeParse(input); if (!parsed.success) throw Object.assign(new Error(problem(parsed.error)), { status: 400 }); const flow = parsed.data, ids = new Set();
  for (const item of flow.nodes) { if (ids.has(item.id)) throw Object.assign(new Error(`Two steps are called ${item.id}.`), { status: 400 }); if (RESERVED.includes(item.id)) throw Object.assign(new Error(`A step cannot be called ${item.id}.`), { status: 400 }); ids.add(item.id); const config = KINDS[item.type].config.safeParse(item.config); if (!config.success) throw Object.assign(new Error(`${item.name || item.id}: ${problem(config.error)}`), { status: 400 }); item.config = config.data; }
  const byId = new Map(flow.nodes.map(item => [item.id, item])), seen = new Set();
  flow.edges = flow.edges.filter(edge => { const from = byId.get(edge.from), to = byId.get(edge.to), key = `${edge.from}:${edge.port}:${edge.to}`; return from && to && to.type !== 'trigger' && to.type !== 'note' && portsOf(from).includes(edge.port) && !seen.has(key) && seen.add(key); });
  flow.layout = Object.fromEntries(Object.entries(flow.layout).filter(([id]) => ids.has(id))); if (loops(flow)) throw Object.assign(new Error('The lines go in a circle. To repeat work, use the step "Repeat until it passes".'), { status: 400 }); return flow;
}
function loops(flow) { const waiting = new Map(flow.nodes.map(item => [item.id, flow.edges.filter(edge => edge.to === item.id).length])), ready = [...waiting].filter(([, count]) => !count).map(([id]) => id); let done = 0; while (ready.length) { const id = ready.pop(); done++; for (const edge of flow.edges) if (edge.from === id) { waiting.set(edge.to, waiting.get(edge.to) - 1); if (!waiting.get(edge.to)) ready.push(edge.to); } } return done < flow.nodes.length; }
export function before(flow, id) { const found = new Set(), look = [id]; while (look.length) { const at = look.pop(); for (const edge of flow.edges) if (edge.to === at && !found.has(edge.from)) { found.add(edge.from); look.push(edge.from); } } return found; }
export function after(flow, id) { const found = new Set([id]), look = [id]; while (look.length) { const at = look.pop(); for (const edge of flow.edges) if (edge.from === at && !found.has(edge.to)) { found.add(edge.to); look.push(edge.to); } } return found; }
/** All texts of a step that may hold {{spots}}. */
const textsOf = value => (typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(textsOf) : []);
/** What a step leaves for the ones after it. */
export function fieldsOf(item) {
  const own = (item.config.outputs || []).map(output => output.key), base = { bot: ['text', 'summary', 'files', 'branch'], each: ['items', 'text', 'count', 'failed'], refine: ['text', 'notes', 'rounds', 'branch'], meeting: ['text', 'summary', 'tasks'], if: ['result'], choose: ['path'], ask: ['button', 'text'], join: ['count'], wait: [], flow: ['text'], command: ['text', 'ok', 'code'], change: ['done', 'url'], backlog: ['job'], notify: [], http: ['text', 'status', 'data'] }[item.type] || [];
  const failing = item.onError === 'stop' ? [] : ['error']; if (item.type === 'set') return [...item.config.fields.map(field => field.key), ...failing]; if (item.type === 'service') return ['text', 'url', 'id', 'data', 'items', ...failing]; return [...own, ...base.filter(key => !own.includes(key)), ...failing];
}
/** True when data in an address can only come after its server. */
const fixedHost = url => { const hosts = ['aa1', 'bb2.cc'].map(value => { try { return new URL(url.replace(/\{\{[^}]*\}\}/g, value)).origin; } catch { return null; } }); return /^https?:\/\/[^/?#\\{]+([/?#]|$)/i.test(url.trim()) && Boolean(hosts[0]) && hosts[0] === hosts[1]; };
/** What keeps a flow from running, step by step, in words. `office` is what exists here. */
export function issuesOf(flow, office) {
  const found = [], say = (id, message, kind = 'error') => found.push({ node: id, message, kind }), byId = new Map(flow.nodes.map(item => [item.id, item])), real = flow.nodes.filter(item => item.type !== 'note'), starts = real.filter(item => item.type === 'trigger');
  if (!starts.length) say(null, 'Add a start.'); if (real.length === starts.length && starts.length) say(starts[0].id, 'Add a step after the start.');
  const reached = new Set(starts.flatMap(item => [...after(flow, item.id)]));
  for (const item of real) {
    const { config } = item, earlier = before(flow, item.id), need = (value, message) => { if (!String(value ?? '').trim()) say(item.id, message); };
    const bots = [['bot', 'bot'], ['each', 'bot'], ['refine', 'bot'], ['refine', 'checker'], ['backlog', 'bot']].filter(([type]) => type === item.type).map(([, key]) => config[key]); for (const id of item.type === 'meeting' ? config.bots : bots) if (!id) say(item.id, 'Choose a bot.'); else if (!office.bots.some(bot => bot.id === id)) say(item.id, `The bot ${id} is not in this office.`); else if (!office.bots.find(bot => bot.id === id).enabled) say(item.id, `${office.bots.find(bot => bot.id === id).name} is off duty.`, 'warning');
    if (!reached.has(item.id)) say(item.id, 'Nothing leads here, so it never runs.', 'warning');
    for (const output of config.outputs || []) if (TAKEN.includes(output.key)) say(item.id, `"${output.key}" is a name every step already uses. Choose another for that answer.`);
    if (['bot', 'each', 'refine', 'meeting'].includes(item.type)) need(config.prompt, 'Write what the bot should do.'); if (item.type === 'meeting' && config.bots.length < 2) say(item.id, 'Invite at least two bots.'); if (item.type === 'each') need(config.list, 'Choose the list to go through.'); if (item.type === 'refine') { need(config.criteria, 'Write what it has to meet.'); if (config.bot && config.bot === config.checker) say(item.id, 'Another bot should check the work.'); }
    if (item.type === 'if') for (const one of config.rules) need(one.left, 'Choose what to compare.'); if (item.type === 'choose') { need(config.value, 'Choose the value that decides.'); if (config.cases.some(one => !one.value.trim())) say(item.id, 'Write the value of every path.'); } if (item.type === 'ask') { need(config.message, 'Write what to ask.'); if (config.buttons.some(one => !one.label)) say(item.id, 'Name every button.'); } if (item.type === 'backlog') need(config.text, 'Write the job.'); if (item.type === 'notify') need(config.text, 'Write the message.');
    if (item.type === 'flow') { if (!config.flow) say(item.id, 'Choose a flow.'); else if (config.flow === flow.id) say(item.id, 'A flow cannot run itself.'); else if (!office.flows.some(other => other.id === config.flow)) say(item.id, 'That flow does not exist any more.'); }
    if (item.type === 'command') { if (!config.command) say(item.id, 'Choose a command.'); else if (!office.commands.includes(config.command)) say(item.id, `This project has no command "${config.command}".`); }
    for (const key of ['on']) if (['command', 'change', 'bot'].includes(item.type)) { const source = byId.get(config[key]); if (!config[key]) { if (item.type === 'change') say(item.id, 'Choose the step that made the change.'); } else if (!source || !['bot', 'refine', ...(item.type === 'change' ? ['each'] : [])].includes(source.type) || !earlier.has(source.id)) say(item.id, 'The step it takes the change from has to come before it, and be a bot.'); }
    if (item.type === 'http') { need(config.url, 'Write the address.'); if (config.url.includes('{{') && !fixedHost(config.url)) say(item.id, 'The server has to be written out. Use data only after it, in the path.'); if (config.connection && !office.connections.some(one => one.id === config.connection)) say(item.id, 'That connection does not exist here.'); }
    if (item.type === 'service' || (item.type === 'notify' && config.connection)) { const connection = office.connections.find(one => one.id === config.connection); if (!connection) say(item.id, config.connection ? 'That connection does not exist here.' : 'Choose a connection.'); else if (item.type === 'service') { const action = SERVICES[connection.service].actions[config.action]; if (!action) say(item.id, 'Choose what to do with it.'); else for (const field of action.fields) if (!field.value && !field.optional && !config.values[field.key]?.trim()) say(item.id, `Fill in ${field.label.toLowerCase()}.`); } }
    if (item.type === 'trigger') { if (config.kind === 'files') need(config.paths, 'Write which files to watch.'); if (config.kind === 'message' && office.connections.find(one => one.id === config.connection)?.service !== 'telegram') say(item.id, 'Choose a Telegram connection.'); if (config.kind === 'schedule' && !config.schedule.days.length) say(item.id, 'Choose at least one day.'); if (config.kind !== 'manual') for (const input of flow.inputs) if (input.required && !input.value) say(item.id, `It starts by itself, so "${input.label || input.key}" needs a suggestion to use.`); }
    for (const spot of new Set(textsOf(config).flatMap(references))) { const [root, key] = spot.split('.'); if (['trigger', 'now', 'today', 'run', 'flow'].includes(root)) continue; if (root === 'item') { if (item.type !== 'each') say(item.id, '{{item}} only works in "For each item".'); continue; } if (root === 'input') { if (!flow.inputs.some(input => input.key === key)) say(item.id, `The flow does not ask for "${key}".`); continue; } const source = byId.get(root); if (!source) say(item.id, `There is no step called "${root}".`); else if (!earlier.has(root)) say(item.id, `"${source.name || root}" does not come before this step.`); else if (key && !fieldsOf(source).includes(key)) say(item.id, `"${source.name || root}" does not give "${key}".`, ['service', 'flow', 'http'].includes(source.type) ? 'warning' : 'error'); }
  }
  return found;
}
/** What a flow does, without where its boxes are: turning it on covers exactly this. */
export const fingerprint = flow => { const { layout: _layout, description: _description, ...logic } = flow; return createHash('sha256').update(JSON.stringify({ ...logic, nodes: logic.nodes.filter(item => item.type !== 'note') })).digest('hex').slice(0, 24); };
/** The exact content of a flow, to tell whether someone saved it meanwhile. */
export const versionOf = flow => createHash('sha256').update(JSON.stringify(flow)).digest('hex').slice(0, 24);
/** What a flow can do that matters outside the office, for whoever turns it on or brings it in. */
export function powersOf(flow, office, seen = new Set([flow.id])) {
  const found = new Set(), bots = new Map(office.bots.map(bot => [bot.id, bot])); for (const item of flow.nodes) { const { config } = item; const inner = item.type === 'flow' && office.flows.find(one => one.id === config.flow); if (inner && !seen.has(inner.id)) { seen.add(inner.id); for (const power of powersOf(inner, office, seen)) found.add(power); } if (item.type === 'http') found.add(`calls ${config.url.replace(/\{\{[^}]*\}\}/g, '…').slice(0, 80)}`); if (item.type === 'service' || (item.type === 'notify' && config.connection)) found.add(`uses ${office.connections.find(one => one.id === config.connection)?.name || 'a connection'}`); if (item.type === 'command') found.add(`runs "${config.command}"`); if (item.type === 'change') found.add(`${config.action === 'apply' ? 'changes your files' : 'opens a pull request'}${config.ask || [...before(flow, item.id)].some(id => flow.nodes.find(one => one.id === id)?.type === 'ask') ? ', after asking you' : ' without asking'}`); for (const id of [config.bot, config.checker]) { const bot = bots.get(id); if (bot && bot.permission !== 'read-only') found.add(`lets ${bot.name} edit${bot.permission === 'full' ? ' and run any command' : ''}${bot.workspace === 'project' ? ' in your project folder' : ' on a branch'}`); } } return [...found];
}
/** Places the steps in columns, each after everything that leads to it. */
export function tidy(flow) {
  const column = new Map(), nodes = flow.nodes.filter(item => item.type !== 'note'), depth = id => { if (column.has(id)) return column.get(id); column.set(id, 0); const sources = flow.edges.filter(edge => edge.to === id); const value = sources.length ? Math.max(...sources.map(edge => depth(edge.from))) + 1 : 0; column.set(id, value); return value; }; nodes.forEach(item => depth(item.id));
  const columns = [], byId = new Map(nodes.map(item => [item.id, item])), layout = { ...flow.layout }, middle = new Map(); for (const item of nodes) (columns[column.get(item.id)] ||= []).push(item.id);
  columns.forEach((ids, x) => {
    const wish = id => { const sources = flow.edges.filter(edge => edge.to === id); return sources.reduce((sum, edge) => sum + (middle.get(edge.from) || 0) + portsOf(byId.get(edge.from)).indexOf(edge.port) * 26, 0) / (sources.length || 1); };
    if (x) ids.sort((a, b) => wish(a) - wish(b)); let y = -ids.reduce((sum, id) => sum + heightOf(byId.get(id)) + 44, -44) / 2; for (const id of ids) { layout[id] = [x * 320, Math.round(y / 20) * 20]; middle.set(id, y + 42); y += heightOf(byId.get(id)) + 44; }
  });
  return layout;
}
/** How tall a step is drawn: the page uses the same numbers. */
export const heightOf = item => { const ports = portsOf(item).length; return 84 + (ports > 1 ? ports * 26 + 8 : 0); };
/** A flow small enough to draw on a card. */
export const miniature = flow => ({ nodes: flow.nodes.filter(item => item.type !== 'note').map(item => [item.id, item.type, ...(flow.layout[item.id] || [0, 0])]), edges: flow.edges.map(edge => [edge.from, edge.to]) });
/** A drafted flow with ids this format takes. Lines and {{spots}} follow the new names. */
export function repairIds(draft) {
  const names = new Map(), taken = new Set(), nodes = (Array.isArray(draft?.nodes) ? draft.nodes : []).filter(item => item && typeof item === 'object');
  for (const item of nodes) { const old = String(item.id ?? ''), plain = old.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-$/g, '').slice(0, 26), base = plain && !RESERVED.includes(plain) ? plain : item.type === 'trigger' ? 'start' : 'step'; let id = base; for (let n = 2; taken.has(id); n++) id = `${base}-${n}`; taken.add(id); names.set(old, id); }
  const rename = value => (typeof value === 'string' ? value.replace(/\{\{(\s*)([\w-]+)/g, (all, space, id) => (names.has(id) && !RESERVED.includes(id) ? `{{${space}${names.get(id)}` : all)) : Array.isArray(value) ? value.map(rename) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rename(item)])) : value);
  return { ...draft, nodes: nodes.map(item => { const config = rename(item.config || {}); if (item.type === 'trigger' && config.schedule && !config.kind) config.kind = 'schedule'; if (names.has(config.on)) config.on = names.get(config.on); return { ...item, id: names.get(String(item.id ?? '')), config }; }), edges: (Array.isArray(draft?.edges) ? draft.edges : []).map(edge => ({ ...edge, from: names.get(String(edge?.from)) ?? '', to: names.get(String(edge?.to)) ?? '' })).filter(edge => edge.from && edge.to) };
}
