import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { cp, readFile } from 'node:fs/promises';
import { basename, extname, join, relative } from 'node:path';
import { clearInterval, clearTimeout, setInterval, setTimeout } from 'node:timers';
import { loadConfig } from '../core/config.js';
import { openPullRequest } from '../core/pull-request.js';
import { detectStack, selectVerificationCommands } from '../core/stack.js';
import { commandAvailable, parseJson } from '../core/util.js';
import { resolveRun } from '../runtime/policy.js';
import { providersFor, resolveBin, shellFor } from '../runtime/providers.js';
import { runAgent } from '../runtime/session.js';
import { git } from '../loop/git.js';
import { desktop, push, pushTarget } from './alerts.js';
import { guessRole, MISSIONS, ROLES, TEAMS } from './catalog.js';
import { executeCommand } from '../core/project-tools.js';
import { failureReport, furnish, runChecks } from './checks.js';
import { FILE_TYPES, fill, issueText, limitedUntil, readFiles, readIssues, readSkills, validMission, writeFiles } from './desk.js';
import { KINDS as STEPS, repairIds, tidy, validFlow } from './flow-model.js';
import { FLOWS, fromLibrary } from './flow-library.js';
import { createFlows } from './flows.js';
import { activityOf, ID, LIMITS, lookFor, parseReply, readFields, slugify } from './model.js';
import { draftPrompt, flowPrompt, jobPrompt, meetingPrompt } from './prompt.js';
import { rehearse, rehearsedMinutes, rehearsedSpeech } from './rehearsal.js';
import { createStore, day, validBot, validSettings } from './store.js';
import { applyBranch, branchPatch, branchStat, closeWorkspace, commitWorkspace, deleteBranch, headOf, mergeBranch, moveBranch, openWorkspace, unapply } from './workspace.js';

// The office: a queue of jobs, the bots that do them and one scheduler. Bots never start each other.
// A run ends with a request (delegate, ask, remember) and the office decides, so every limit lives
// here. A job that waits for others holds no process and spends nothing.

const SETTLED = new Set(['done', 'failed', 'cancelled']);
const VERB = { reading: 'Reading', writing: 'Editing', running: 'Running', browsing: 'Looking up' };
// The start of a path inside a bot's private checkout: what follows is the file in the project.
const PRIVATE = /^\S*\/office\/[^/\s]+\/[0-9a-f]{8}(?:-\d+)?\//;
const KEEP_JOBS = 400, LIVE_EVENTS = 400, FEED = 80;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const clip = (value, max) => { const text = String(value ?? '').replace(/\s+/g, ' ').trim(); return text.length > max ? `${text.slice(0, max - 1)}…` : text; };
const body = (value, max = 12000) => { const text = typeof value === 'string' ? value.trim().slice(0, max) : ''; if (!text) throw fail('Write what you want first.'); return text; };

export async function createOffice({ cwd, emit = () => {}, pace = 1, now = () => new Date(), run = runAgent, watched = () => false, issues = readIssues, notifier = { desktop, push }, request = {}, idle = false }) {
  const store = createStore(cwd);
  let local = await store.local(), settings = null, settingsProblem = null, team = new Map(), problems = [];
  const jobs = new Map(), presence = new Map(), active = new Map(), feed = [], noteCount = new Map();
  let saveProblem = null, stateProblem = null, days = {}, paused = false, notice = null, closed = false, owner = false, saveTimer = null, ticking = false, again = false, pauseReason = null;
  const locked = new Set(); // jobs whose branch is being applied, pushed or moved
  const held = new Map(); // engine id -> when its plan limit ends
  let defaultEngine = null, lastCommit = null, flows = null;
  /** office.json as it is now. While it cannot be read, the last good one stays in use. */
  async function loadSettings() { try { settings = await store.settings(); settingsProblem = null; } catch (error) { settings ??= validSettings({ mode: 'rehearsal' }); /* never live on settings nobody could read */ settingsProblem = `office.json: ${error.message}`; } }
  await loadSettings();
  const ticked = new Map(); // routine key -> the slot it last ran in
  const armed = new Map(); // routine key -> what was switched on here, on this machine
  const keyOf = (person, routine) => `${person.id}/${routine.id}`;
  // A routine that arrives with a pull, or whose bot gained access that way, waits for an OK here.
  const fingerprint = (person, routine) => JSON.stringify([routine.prompt, routine.every, routine.at, routine.enabled, routine.weekday, person.permission, person.workspace]);
  const isArmed = (person, routine) => armed.get(keyOf(person, routine)) === fingerprint(person, routine);

  async function loadTeam() {
    const loaded = await store.bots(); team = new Map(loaded.items.map(bot => [bot.id, bot])); problems = loaded.problems;
    for (const bot of team.values()) noteCount.set(bot.id, (await store.notes(bot.id)).length);
  }

  /* ── State and events ─────────────────────────────────────────── */
  const snapshotState = () => {
    const settled = [...jobs.values()].filter(job => SETTLED.has(job.status)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    // A settled job goes only when nothing open still refers to its mission.
    const open = new Set([...jobs.values()].filter(job => !SETTLED.has(job.status)).map(job => job.mission));
    for (const job of settled.slice(0, Math.max(0, settled.length - KEEP_JOBS))) if (!open.has(job.mission) && job.branch?.state !== 'open' && !flows?.holds(job.id)) jobs.delete(job.id);
    return { version: 1, jobs: [...jobs.values()], days: Object.fromEntries(Object.entries(days).sort().slice(-90)), paused, pauseReason, ticked: [...ticked], armed: [...armed], held: [...held], lastCommit };
  };
  const save = () => { if (!closed && owner) saveTimer ??= setTimeout(() => { saveTimer = null; store.saveState(snapshotState()).then(() => { saveProblem = null; }, error => { saveProblem = `The office cannot save its jobs: ${error.message}`; emit({ kind: 'team' }); }); }, 250); };
  let logging = Promise.resolve();
  const log = event => { if (owner) logging = logging.then(() => store.log(event)).catch(() => {}); };
  /** One fact about the office: shown in the feed, drawn in the room and kept for the replay. */
  function say(type, data = {}) {
    const event = { at: now().toISOString(), type, ...data };
    feed.push(event); if (feed.length > FEED) feed.shift();
    log(event); emit({ kind: 'feed', event });
  }
  function reach(title, text) {
    if (local.desktop !== false) notifier.desktop(title, text);
    if (local.pushUrl) Promise.resolve(notifier.push(local.pushUrl, title, text)).then(() => { local.pushProblem = null; }, error => { local.pushProblem = error.message; });
  }
  /** Tells you away from the page: only when nobody is looking at it, and only what you can act on. */
  function alert(what, job) { if (job.mode !== 'rehearsal' && !watched()) reach(`${nameOf(job.agent)} ${what}`, clip(job.title, 90)); }
  function setPresence(id, state, activity = '', extra = {}) {
    const before = presence.get(id), next = { state, activity: clip(activity, 90), since: before?.state === state ? before.since : now().toISOString(), ...extra };
    if (before && before.state === next.state && before.activity === next.activity && before.job === next.job && before.speaking === next.speaking) return;
    presence.set(id, next); emit({ kind: 'presence', id, presence: next });
    if (before?.state !== next.state || before?.speaking !== next.speaking) log({ at: now().toISOString(), type: 'presence', bot: id, state: next.state, activity: next.activity, ...(next.speaking && { speaking: true }) });
  }
  const jobsOf = id => [...jobs.values()].filter(job => job.agent === id);
  /** A bot at rest still shows what it is waiting for: a human, or teammates. */
  const livesOf = id => [...new Set(active.values())].filter(live => (live.job.kind === 'meeting' ? live.job.participants.includes(id) : live.job.agent === id)), working = id => livesOf(id).length > 0;
  function rest(id) {
    if (working(id)) return;
    const bot = team.get(id); if (!bot) { presence.delete(id); return; }
    if (!bot.enabled) return setPresence(id, 'off', 'Off duty');
    const mine = jobsOf(id), asking = mine.find(job => job.status === 'needs-you'), failed = mine.filter(job => job.status === 'failed' && !job.seen).at(-1), waiting = mine.find(job => job.status === 'waiting');
    if (asking) return setPresence(id, 'needs-you', asking.ask?.text || asking.title, { job: asking.id });
    if (failed) return setPresence(id, 'error', failed.error || failed.title, { job: failed.id });
    if (waiting) return setPresence(id, 'waiting', `Waiting for the team: ${waiting.title}`, { job: waiting.id });
    return setPresence(id, 'idle');
  }
  const settleAll = () => { for (const id of team.keys()) rest(id); };
  const light = job => ({ ...job, thread: undefined, messages: job.thread.length, last: clip(job.thread.at(-1)?.text, 220), branch: job.branch && { ...job.branch, files: undefined, turns: undefined, turnCount: job.branch.turns?.length || 0, fileCount: job.branch.files?.length || 0 }, checks: job.checks?.map(({ output: _output, ...check }) => check) });
  const touch = job => { job.updatedAt = now().toISOString(); save(); emit({ kind: 'job', job: light(job), today: totals() }); if (job.flow) globalThis.queueMicrotask(() => flows?.jobChanged(flowJob(job))); };
  const post = (job, from, text, extra = {}) => { job.thread.push({ from, text: String(text).slice(0, 40000), at: now().toISOString(), ...extra }); if (job.thread.length > 200) job.thread.splice(1, job.thread.length - 200); };
  const nameOf = id => (id === 'you' ? 'Human' : id === 'office' ? 'Office' : id === 'routine' ? 'Routine' : id === 'flow' ? 'Flow' : team.get(id)?.name || id);
  const totals = () => { const { bots: _bots, ...sum } = today(); return sum; };
  const today = () => (days[day(now())] ||= { jobs: 0, cost: 0, tokens: 0 });
  /** What a bot did today, for the numbers and its own limit. */
  const tally = (id, key, by = 1) => { const mine = ((today().bots ||= {})[id] ||= { runs: 0, cost: 0, tokens: 0, done: 0, failed: 0, back: 0, applied: 0 }); mine[key] = (mine[key] || 0) + by; };

  /* ── Jobs ─────────────────────────────────────────────────────── */
  function bot(id) { const found = team.get(String(id || '')); if (!found) throw fail('That bot is not in this office.', 404); return found; }
  function get(id) { const job = jobs.get(String(id || '')); if (!job) throw fail('That job does not exist any more.', 404); return job; }
  function requireOwner() { if (!owner) throw fail('Maverick HQ is already running for this project. Use that window, or stop it with: maverick hq stop', 409); }

  function newJob({ agent, title, text, from = 'you', kind = 'job', parent = null, after = [], ...rest }) {
    const id = randomUUID().slice(0, 8), at = now().toISOString();
    const job = { id, kind, title: clip(title || text, 90), agent, from, status: 'queued', parent: parent?.id || null, mission: parent?.mission || id, depth: parent ? parent.depth + 1 : 0, after, thread: [{ from, text, at }], ask: null, result: null, branch: null, error: null, rounds: 0, rejections: 0, rehearse: parent?.mode === 'rehearsal', cost: 0, tokens: 0, runs: [], createdAt: at, updatedAt: at, startedAt: null, endedAt: null, ...rest };
    jobs.set(id, job); return job;
  }
  const attach = async (job, files) => { const saved = await writeFiles(store.files(job.id), files); return saved.map(file => ({ ...file, path: relative(cwd, join(store.files(job.id), file.name)) })); };
  async function create({ agent, text, title, files, later = false, source, outside = false }) {
    requireOwner();
    const target = agent ? bot(agent) : [...team.values()].find(item => item.lead && item.enabled) || [...team.values()].find(item => item.enabled);
    if (!target) throw fail('Hire a bot first.');
    if (!later && !target.enabled) throw fail(`${target.name} is off duty. Turn them on first.`);
    const ready = readFiles(files), job = newJob({ agent: target.id, text: body(text), title, ...(source && { source }), ...(outside && { outside: true }) });
    // Out of the queue until its files are written.
    job.status = 'backlog'; if (ready.length) { try { job.thread[0].files = await attach(job, ready); } catch (error) { jobs.delete(job.id); throw error; } }
    if (later) { touch(job); return light(job); }
    return start(job.id);
  }
  /** Takes a job from the backlog into the queue. */
  function start(id) { requireOwner(); const job = get(id); if (job.status !== 'backlog') throw fail('This job already started.', 409); if (!bot(job.agent).enabled) throw fail(`${nameOf(job.agent)} is off duty. Turn them on, or give this to someone else.`); job.status = 'queued'; say('assigned', { bot: job.agent, job: job.id, title: job.title }); touch(job); tick(); return light(job); }
  function edit(id, { agent, text, title }) { requireOwner(); const job = get(id); if (job.status !== 'backlog') throw fail('Only a job in the backlog can be changed. Reply to it instead.', 409); if (agent) job.agent = bot(agent).id; if (text !== undefined) job.thread[0].text = body(text); if (title !== undefined) job.title = clip(body(title), 90); touch(job); return light(job); }
  function drop(id) { requireOwner(); const job = get(id); if (job.status !== 'backlog') throw fail('Only a job in the backlog can be deleted.', 409); jobs.delete(id); rmSync(store.files(id), { recursive: true, force: true }); save(); emit({ kind: 'gone', id }); return { deleted: id }; }
  /** Issues of the repository, as jobs in the backlog. Nothing starts: you decide when, and who. */
  async function bringIssues(numbers, agent) {
    requireOwner(); const wanted = new Set((Array.isArray(numbers) ? numbers : []).map(Number)), known = new Set([...jobs.values()].map(job => job.source?.url).filter(Boolean)), list = (await issues(cwd)).filter(item => wanted.has(item.number) && !known.has(item.url)), added = [];
    for (const issue of list) added.push(await create({ agent, title: `#${issue.number} ${issue.title}`, text: issueText(issue), later: true, source: { kind: 'issue', number: issue.number, url: issue.url } }));
    return { added };
  }
  async function listIssues() { const known = new Set([...jobs.values()].map(job => job.source?.url)); return { issues: (await issues(cwd)).map(({ body: text, ...issue }) => ({ ...issue, excerpt: clip(text, 160), here: known.has(issue.url) })) }; }
  /** How many runs a job takes from one bot: in a meeting, its turns, and the minutes for whoever leads. */
  const turnsOf = (job, id) => (job.kind === 'meeting' ? job.plannedRounds + (job.agent === id ? 1 : 0) : 1);
  function meeting({ bots: ids, text, rounds }, flow = null) {
    requireOwner();
    const people = [...new Set(Array.isArray(ids) ? ids : [])].map(bot);
    if (people.length < 2 || people.length > LIMITS.meetingBots) throw fail(`A meeting has 2 to ${LIMITS.meetingBots} bots.`);
    if (people.some(person => !person.enabled)) throw fail('Everyone invited has to be on duty.');
    const planned = { kind: 'meeting', agent: people[0].id, plannedRounds: Math.min(3, Math.max(1, Math.trunc(Number(rounds)) || 1)) }, short = people.find(person => person.dailyRuns && turnsOf(planned, person.id) > person.dailyRuns); if (short) throw fail(`${short.name} may run ${short.dailyRuns} times a day and this meeting needs ${turnsOf(planned, short.id)}.`);
    const job = newJob({ agent: people[0].id, kind: 'meeting', text: body(text), participants: people.map(person => person.id), plannedRounds: Math.min(3, Math.max(1, Math.trunc(Number(rounds)) || 1)), proposals: [], ...(flow && { flow, from: 'flow', rehearse: flow.rehearse, ...(flow.outside && { outside: true }) }) });
    say('meeting', { bot: people[0].id, with: job.participants, job: job.id, title: job.title }); touch(job); tick(); return light(job);
  }
  /** Starts a job suggested in a meeting; each suggestion starts once. */
  function accept(id, index) {
    requireOwner();
    const source = get(id), proposal = source.proposals?.[Number(index)];
    if (!proposal || proposal.job) throw fail('That suggestion was already used.');
    const job = newJob({ agent: bot(proposal.to).id, title: proposal.title, text: `${proposal.brief}\n\n(Agreed in the meeting "${source.title}". Minutes: ${source.result?.summary || ''})`, ...(source.outside && { outside: true }) });
    proposal.job = job.id; say('assigned', { bot: job.agent, job: job.id, title: job.title }); touch(source); touch(job); tick(); return light(job);
  }
  /** You asked for this run yourself: it is no longer part of a rehearsal, nor something only a bot wanted. */
  const direct = job => { job.rehearse = false; job.approved = true; };
  const modeOf = async job => (job.rehearse ? 'rehearsal' : modeNow());
  function requeue(job) { job.status = 'queued'; job.ask = null; job.error = null; job.endedAt = null; job.unread = false; touch(job); rest(job.agent); tick(); }
  async function reply(id, text, files) {
    requireOwner();
    const job = get(id), message = body(text), ready = readFiles(files);
    if (job.kind !== 'job') throw fail('You can answer a job, not a meeting or a review.');
    if (job.ask?.kind === 'approve') throw fail('Approve or decline this job first.');
    if (job.status === 'backlog') throw fail('Start this job first.');
    bot(job.agent); const saved = await attach(job, ready); post(job, 'you', message, saved.length ? { files: saved } : {}); job.rounds = 0; job.fixes = 0; job.rejections = 0; direct(job); say('assigned', { bot: job.agent, job: job.id, title: job.title });
    // Work in progress reads it when the current run ends; anything else picks the job up again.
    if (job.status === 'running' || job.status === 'waiting') { job.unread = true; touch(job); } else requeue(job);
    return light(job);
  }
  /** The human's answer to a job another bot wants to start with write access. */
  function decide(id, approve) {
    requireOwner();
    const job = get(id);
    if (job.status !== 'needs-you' || job.ask?.kind !== 'approve') throw fail('This job is not waiting for an approval.', 409);
    if (approve) { job.approved = true; requeue(job); return light(job); }
    post(job, 'office', 'The human declined this job.'); finish(job, 'cancelled', { error: 'You declined it.' }); return light(job);
  }
  function retry(id) {
    requireOwner();
    const job = get(id); if (!['failed', 'cancelled'].includes(job.status)) throw fail('Only a failed or cancelled job can be tried again.');
    bot(job.agent); direct(job); job.fixes = 0; job.holds = 0; requeue(job); return light(job);
  }
  function cancel(id) {
    requireOwner();
    const job = get(id); if (SETTLED.has(job.status) || job.status === 'backlog') return light(job);
    for (const child of [...jobs.values()].filter(item => item.parent === job.id && !SETTLED.has(item.status))) { child.orphan = true; cancel(child.id); }
    const live = [...active.values()].find(item => item.job === job);
    if (live) { live.reason = 'cancel'; live.controller.abort(); } else finish(job, 'cancelled', { error: 'You cancelled it.' });
    return light(job);
  }

  /** Ends a job and tells whoever waits for it. */
  function finish(job, status, { error = null } = {}) {
    job.status = status; job.error = error; job.ask = null; job.seen = Boolean(job.flow); job.endedAt = now().toISOString();
    if (status === 'done') { if (job.mode === 'live' && !job.counted) { job.counted = true; tally(job.agent, 'done'); } say('done', { bot: job.agent, job: job.id, title: job.title, text: clip(job.result?.summary, 160) }); if (!job.parent && !job.flow) alert('finished', job); }
    if (status === 'failed') { if (job.mode === 'live') tally(job.agent, 'failed'); say('failed', { bot: job.agent, job: job.id, title: job.title, text: clip(error, 160) }); if (!job.parent && !job.flow) alert('got stuck', job); }
    touch(job); rest(job.agent); if (!job.flow && !job.parent && job.kind === 'job') flows?.jobEnded({ ...light(job), name: nameOf(job.agent), text: job.thread.findLast(message => message.from === job.agent)?.text || '' });
    const parent = job.parent && jobs.get(job.parent);
    if (parent?.status === 'waiting' && !job.orphan) { say('returned', { bot: job.agent, to: parent.agent, job: job.id, title: job.title }); resume(parent); }
    tick();
  }
  function ask(job, kind, text, questions = []) {
    job.status = 'needs-you'; job.ask = { kind, text: clip(text, 300), questions }; job.endedAt = now().toISOString();
    say('asks', { bot: job.agent, job: job.id, title: job.title, text: clip(text, 160) }); alert('needs you', job); touch(job); rest(job.agent);
  }

  const resultText = job => `### ${job.title} (${nameOf(job.agent)}): ${job.status}\n\n${job.status === 'done' ? job.thread.findLast(message => message.from === job.agent)?.text || job.result?.summary || '' : job.error || 'No result.'}${job.branch?.files?.length ? `\n\nChanged on the branch \`${job.branch.name}\`: ${job.branch.files.slice(0, 30).map(file => file.path).join(', ')}` : ''}`;
  /** Wakes a waiting job once everything it asked for has ended. */
  function resume(parent) {
    const children = (parent.waitingFor || []).map(id => jobs.get(id)).filter(Boolean);
    if (children.some(child => !SETTLED.has(child.status))) return;
    parent.waitingFor = [];
    const review = children.find(child => child.kind === 'review');
    if (!review) {
      for (const child of children) post(parent, child.agent, resultText(child).slice(0, 12000), { job: child.id });
      parent.resumed = true; return requeue(parent);
    }
    const notes = review.thread.findLast(message => message.from === review.agent)?.text || '';
    if (review.status !== 'done') { post(parent, 'office', `The review did not finish (${review.error || review.status}), so nobody has checked this change.`); parent.reviewed = 'skipped'; return conclude(parent); }
    post(parent, review.agent, notes || review.result?.summary || 'Reviewed.', { job: review.id });
    if (review.result?.verdict === 'approve') { parent.reviewed = 'approved'; return conclude(parent); }
    parent.rounds++; parent.reviewed = 'changes'; if (parent.mode === 'live') tally(parent.agent, 'back');
    if (parent.rounds >= settings.reviewRounds) return ask(parent, 'question', `${nameOf(review.agent)} still wants changes after ${parent.rounds} review${parent.rounds === 1 ? '' : 's'}. Tell me how to go on.`);
    parent.resumed = true; return requeue(parent);
  }
  const conclude = job => (job.unread ? requeue(job) : finish(job, 'done'));

  const lineage = job => { const ids = []; for (let current = job; current; current = current.parent && jobs.get(current.parent)) ids.push(current.agent); return ids; };
  const writesProject = item => item.permission !== 'read-only' && item.workspace === 'project';
  /** Turns a bot's request into jobs. Whatever breaks a limit is refused, with the reason in the conversation. */
  function delegate(job, requests) {
    const refused = [], created = [], positions = new Map(), above = lineage(job);
    for (const [index, request] of requests.entries()) {
      const wanted = request.to.toLowerCase(), target = team.get(wanted) || [...team.values()].find(item => item.name.toLowerCase() === wanted);
      const size = [...jobs.values()].filter(item => item.mission === job.mission).length;
      const reason = !target ? 'nobody here has that id' : !target.enabled ? 'off duty' : above.includes(target.id) ? 'already part of this chain' : job.depth + 1 >= LIMITS.depth ? `hand-offs stop at ${LIMITS.depth} levels` : size >= LIMITS.jobsPerMission ? `a mission has at most ${LIMITS.jobsPerMission} jobs` : null;
      if (reason) { refused.push(`${request.to} (${request.title}): ${reason}`); continue; }
      const child = newJob({ agent: target.id, title: request.title, text: request.brief, from: job.agent, parent: job, ...(job.outside && { outside: true }), after: (request.after || []).filter(at => positions.has(at)).map(at => positions.get(at)) });
      positions.set(index, child.id); created.push(child);
      say('delegated', { bot: job.agent, to: target.id, job: child.id, title: child.title });
      // A worker's words must not put unattended edits in your files: you approve those.
      const risky = writesProject(target) || target.permission === 'full';
      if ((risky ? settings.approveDelegatedWrites || job.outside : job.outside && target.permission !== 'read-only') && job.mode !== 'rehearsal') ask(child, 'approve', `${nameOf(job.agent)} wants ${target.name} to do this with ${target.permission} access${target.workspace === 'project' ? ' in your project folder' : ' on a branch'}.`);
      else touch(child);
    }
    if (refused.length) post(job, 'office', `Not handed over:\n${refused.map(item => `- ${item}`).join('\n')}`);
    return created;
  }

  /* ── Running ──────────────────────────────────────────────────── */
  async function engineInfo() {
    const config = await loadConfig(cwd), trusted = config.runtime?.trusted || []; defaultEngine = config.runtime?.default?.provider || null;
    return { config, ready: providersFor(config).some(provider => trusted.includes(provider.id) && commandAvailable(resolveBin(provider, config, cwd), cwd)) };
  }
  async function modeNow() { return settings.mode !== 'auto' ? settings.mode : (await engineInfo()).ready ? 'live' : 'rehearsal'; }

  /** One provider run through the same trust list, permission ceiling, hooks and transcripts as `maverick agent run`. */
  async function callProvider({ person, job, permission, workdir, prompt, signal, onEvent }) {
    const config = await loadConfig(cwd);
    const plan = resolveRun(config, { provider: person.provider, model: person.model, effort: person.effort, permission, stage: permission === 'read-only' ? 'fix' : 'build' }, providersFor(config));
    if (job) job.engine = plan.provider.id;
    const commands = permission === 'read-only' ? [] : selectVerificationCommands(await detectStack(workdir), config);
    const finalPrompt = prompt({ commands, shell: shellFor(plan.provider, plan.permission) });
    return run({ cwd, workdir, config, task: 'office', provider: plan.provider, model: plan.model, effort: plan.effort, permission: plan.permission, commands, prompt: finalPrompt, timeoutMs: settings.minutesPerJob * 60000, signal, meta: { role: 'office', bot: person.id, job: job?.id }, transcriptDir: store.runs, onEvent });
  }
  function count(job, result, who = job.agent) {
    const ledger = today(), cost = Number(result.cost) || 0, tokens = result.usage?.totalTokens || 0;
    job.cost += cost; job.tokens += tokens; ledger.cost += cost; ledger.tokens += tokens; if (job.mode === 'live' && who) { tally(who, 'runs'); tally(who, 'cost', cost); tally(who, 'tokens', tokens); }
    // A provider that reports no cost must not look free.
    if (job.mode === 'live' && typeof result.cost !== 'number') { job.costUnknown = true; ledger.costUnknown = true; }
    if (result.transcript) job.runs.push({ at: now().toISOString(), file: relative(cwd, result.transcript), durationMs: result.durationMs });
  }
  const watcher = (live, person, job, state) => event => {
    live.events.push({ at: now().toISOString(), bot: person.id, ...event }); if (live.events.length > LIVE_EVENTS) live.events.shift();
    emit({ kind: 'line', job: job.id, event: live.events.at(-1) });
    if (state) return;
    if (event.type === 'tool') { const kind = activityOf(event.name); setPresence(person.id, kind, event.detail ? `${VERB[kind]} ${event.detail.replace(PRIVATE, '').replace(`${cwd}/`, '')}` : event.name, { job: job.id }); }
    else if (event.type === 'text' && event.text?.trim()) setPresence(person.id, 'thinking', parseReply(event.text).prose || 'Finishing up', { job: job.id });
  };

  async function startJob(job, live) {
    const person = live.person, { signal } = live.controller;
    job.mode = await modeOf(job); const rehearsal = job.mode === 'rehearsal';
    signal.throwIfAborted();
    live.counted = true; if (!rehearsal) today().jobs++;
    const readOnly = person.permission === 'read-only' || job.kind === 'review' || Boolean(job.readOnly);
    const built = job.flow && readOnly ? jobs.get(job.after[0])?.branch : null, reviewed = job.kind === 'review' ? jobs.get(job.parent)?.branch : built?.state === 'open' && built.files?.length ? built : null, ownBranch = !readOnly && person.workspace === 'branch';
    let space = null, result = null, failure = null; job.checks = null;
    try {
      const upstream = job.after.map(id => jobs.get(id)).filter(Boolean), config = await loadConfig(cwd);
      if (!rehearsal && reviewed) space = await openWorkspace(cwd, { id: job.id, branch: reviewed.name, detach: true });
      if (!rehearsal && ownBranch) {
        const [source, ...others] = upstream.filter(item => item.branch?.state === 'open' && item.branch.files?.length).map(item => item.branch);
        const fresh = !job.branch || job.branch.state === 'discarded';
        const name = fresh ? `maverick/office/${person.id}-${job.id}${job.branch ? `-${job.runs.length}` : ''}` : job.branch.name;
        space = await openWorkspace(cwd, { id: job.id, branch: name, startPoint: source && `refs/heads/${source.name}`, setup: config.loop?.setup || [], signal });
        if (fresh) job.branch = { name, from: space.base, state: 'open', files: [], added: 0, deleted: 0, ...(source && { on: source.name }) };
        // Work that waited for several branches starts from all of them.
        if (fresh) for (const other of others) if (!await mergeBranch(space.path, other.name)) post(job, 'office', `The branch ${other.name} conflicts with ${source.name}, so its change is not in this checkout.`);
        // What it changes is measured from here, with the work of the others already in.
        if (fresh && others.length) job.branch.from = await headOf(cwd, job.branch.name);
        await furnish(cwd, { copy: person.permission === 'full', root: space.root, prefix: space.prefix, path: space.path, link: settings.linkDependencies && !config.loop?.setup?.length, files: settings.copyFiles });
      }
      // A private checkout does not have the files you attached; the folder they go to is never committed.
      if (space && job.thread.some(message => message.files?.length)) await cp(store.files(job.id), join(space.workdir, relative(cwd, store.files(job.id))), { recursive: true });
      const skills = person.skills.length ? (await readSkills(cwd)).filter(skill => person.skills.includes(skill.id)).slice(0, 6) : [];
      const [notes, knowledge] = await Promise.all([store.notes(person.id), store.knowledge()]);
      const reviewing = reviewed && !rehearsal ? { ...reviewed, ...await branchPatch(cwd, reviewed) } : null;
      const onEvent = watcher(live, person, job);
      signal.throwIfAborted();
      result = rehearsal ? await rehearse({ bot: person, team: [...team.values()], job, signal, onEvent, pace })
        : await callProvider({ person, job, permission: readOnly ? 'read-only' : person.permission, workdir: space?.workdir || cwd, signal, onEvent,
          prompt: ({ commands, shell }) => jobPrompt({ bot: person, team: [...team.values()], notes, knowledge, job, nameOf, language: config.language?.docs, context: { skills, readOnly, commands, shell, branch: ownBranch ? job.branch.name : null, reviewing, canDelegate: job.kind === 'job' && job.depth + 1 < LIMITS.depth, upstream: upstream.map(item => resultText(item).slice(0, 8000)) } }) });
      count(job, result);
    } catch (error) { failure = error; }
    // Work is saved even when the run failed or was stopped: the branch shows how far it got. A
    // checkout that cannot be saved is never deleted.
    let keep = null;
    if (space && ownBranch) {
      try { const saved = await commitWorkspace(space.path, `${person.name}: ${job.title}\n\nOffice job ${job.id}.`); Object.assign(job.branch, await branchStat(cwd, job.branch)); if (job.branch.files.length) job.branch.state = 'open'; if (saved) (job.branch.turns ||= []).push({ sha: await headOf(cwd, job.branch.name), at: now().toISOString() }); } catch (error) { keep = error; }
    }
    if (!failure && !keep && result?.ok && !rehearsal) { try { await check(job, person, space, parseReply(result.text).reply, live); } catch (error) { failure = error; } }
    if (space && !keep) await closeWorkspace(cwd, space.path).catch(() => {});
    if (failure) { if (keep) post(job, 'office', `The files are still in ${space.path}.`); throw failure; }
    if (keep) { const { prose } = parseReply(result.text); if (prose) post(job, job.agent, prose); throw new Error(`The work is done but could not be saved to its branch. The files are in ${space.path} (${keep.message})`); }
    return result;
  }

  /** Runs the project's checks on finished work. What already failed before this change is not held against the bot. */
  async function check(job, person, space, answer, live) {
    if (!person.checks || !settings.checkRounds || job.kind !== 'job' || person.permission === 'read-only' || (answer && (answer.status !== 'done' || answer.delegate.length))) return;
    const own = person.workspace === 'branch'; if (own ? !job.branch?.files?.length : !answer?.files.length) return;
    const config = await loadConfig(cwd), where = own ? space.workdir : cwd, commands = selectVerificationCommands(await detectStack(where), config).slice(0, 8); if (!commands.length) return;
    const { signal } = live.controller, options = { signal, timeoutMs: Math.min(15, settings.minutesPerJob) * 60000, onStart: command => setPresence(person.id, 'running', `Checking: ${command}`, { job: job.id }) };
    const setup = { root: space?.root, prefix: space?.prefix, link: settings.linkDependencies && !config.loop?.setup?.length, copy: person.permission === 'full', files: settings.copyFiles };
    job.checks = await runChecks(where, commands, options);
    const same = (a, b) => a.command === b.command && (a.cwd || '') === (b.cwd || ''), failing = job.checks.filter(item => item.status === 'fail');
    if (own && failing.length && !signal.aborted) {
      const before = await openWorkspace(cwd, { id: `${job.id}-0`, ref: job.branch.from, detach: true });
      try { await furnish(cwd, { ...setup, path: before.path }); for (const item of await runChecks(before.workdir, commands.filter(command => failing.some(check => same(check, command))), options)) if (item.status === 'fail') job.checks.find(check => same(check, item)).status = 'before'; } finally { await closeWorkspace(cwd, before.path).catch(() => {}); }
    }
    signal.throwIfAborted();
  }

  function outcome(job, result, person) {
    if (result.text) result = { ...result, text: flows.scrub(result.text) };
    const { reply: answer, prose } = parseReply(result.text);
    if (!result.ok) {
      const error = result.problems.join('; ') || 'The run failed.', until = limitedUntil(error, now());
      // An engine that ran out is not the bot's failure: the work waits for it instead of failing job after job.
      if (until && job.mode === 'live' && (job.holds = (job.holds || 0) + 1) <= 12) { held.set(job.engine, until.toISOString()); say('held', { bot: job.agent, job: job.id, title: job.title, text: until.toISOString() }); return requeue(job); }
      return finish(job, 'failed', { error });
    }
    job.holds = 0;
    const summary = answer?.summary || clip(prose, 400) || 'Finished without a message.';
    post(job, job.agent, prose || summary, job.mode === 'rehearsal' ? { rehearsal: true } : {});
    job.result = { summary, files: answer?.files || [], ...(answer?.verdict && { verdict: answer.verdict }) };
    // Words from outside leave nothing behind that a later job would trust.
    if (answer?.remember.length && job.mode === 'live' && !job.outside) remember(job.agent, answer.remember, job.id).catch(() => {});
    if (job.kind === 'review') { if (!answer?.verdict) { job.result.verdict = undefined; return finish(job, 'failed', { error: 'The review ended without a verdict.' }); } return finish(job, 'done'); }
    if (job.fields?.length && (!answer || answer.status === 'done') && !answer?.delegate.length) {
      const { values, missing } = readFields(job.fields, answer?.data);
      if (missing.length) { if ((job.asked = (job.asked || 0) + 1) > 1) return finish(job, 'failed', { error: `The answer came without ${missing.join(', ')}.` }); post(job, 'office', `Your block has no usable value for: ${missing.join(', ')}. Answer again, with all of "data" filled in.`); return requeue(job); }
      job.result.data = values;
    }
    if (answer && answer.status !== 'done') return ask(job, 'question', answer.questions[0] || summary, answer.questions);
    if (answer?.delegate.length) {
      const children = delegate(job, answer.delegate);
      if (children.length) { job.status = 'waiting'; job.waitingFor = children.map(child => child.id); touch(job); rest(job.agent); return undefined; }
      // Nothing could be handed over: one more turn to do it alone, then the answer stands.
      if (job.rejections++ < 1) return requeue(job);
    }
    if (job.checks?.some(item => item.status === 'fail')) {
      job.fixes = (job.fixes || 0) + 1; tally(job.agent, 'back'); post(job, 'office', failureReport(job.checks));
      if (job.fixes > settings.checkRounds) return ask(job, 'question', `The project's checks still fail after ${settings.checkRounds} ${settings.checkRounds === 1 ? 'fix' : 'fixes'}. Tell me how to go on, or take the change as it is.`);
      job.resumed = true; return requeue(job);
    }
    const reviewer = person.reviewer && team.get(person.reviewer);
    const changed = job.mode === 'rehearsal' ? person.permission !== 'read-only' : job.branch?.state === 'open' && job.branch.files.length > 0;
    if (reviewer?.enabled && reviewer.id !== person.id && changed) {
      const review = newJob({ agent: reviewer.id, kind: 'review', title: `Review: ${job.title}`, text: `Review the change ${person.name} made for this job:\n\n${job.thread[0].text.slice(0, 6000)}`, from: person.id, parent: job });
      job.status = 'waiting'; job.waitingFor = [review.id]; say('review', { bot: person.id, to: reviewer.id, job: review.id, title: review.title }); touch(job); touch(review); rest(job.agent); return undefined;
    }
    return conclude(job);
  }

  async function runMeeting(job, live) {
    const people = job.participants.map(id => team.get(id)).filter(Boolean), { signal } = live.controller, config = await loadConfig(cwd), knowledge = await store.knowledge();
    job.mode = await modeOf(job); const rehearsal = job.mode === 'rehearsal', needed = people.length * job.plannedRounds + 1;
    live.counted = true;
    if (!rehearsal && today().jobs + needed > settings.dailyJobs) throw fail(`This meeting needs ${needed} runs and today has ${Math.max(0, settings.dailyJobs - today().jobs)} left.`, 409);
    const said = () => job.thread.slice(1).map(message => `**${nameOf(message.from)}:** ${message.text}`).join('\n\n').slice(-24000);
    const turn = async (person, minutes, round) => {
      signal.throwIfAborted();
      // Every turn is a run, so the limits are checked at every turn.
      if (!rehearsal) { const reached = overLimit(); if (reached) throw fail(reached, 409); today().jobs++; }
      for (const other of people) setPresence(other.id, 'meeting', job.title, { job: job.id, with: job.participants, ...(other === person && { speaking: true }) });
      const onEvent = watcher(live, person, job, 'meeting');
      const result = rehearsal ? await rehearse({ bot: person, team: people, job, signal, onEvent, pace, speech: minutes ? rehearsedMinutes(job, people) : rehearsedSpeech(person, job, round) })
        : await callProvider({ person, job, permission: 'read-only', workdir: cwd, signal, onEvent, prompt: () => meetingPrompt({ bot: person, job, people, transcript: said(), knowledge, language: config.language?.docs, minutes }) });
      count(job, result, person.id);
      if (!result.ok) throw fail(`${person.name}: ${result.problems.join('; ') || 'the run failed'}`);
      const parsed = parseReply(result.text);
      post(job, person.id, parsed.prose || parsed.reply?.summary || '…', { ...(minutes && { minutes: true }), ...(rehearsal && { rehearsal: true }) });
      say('said', { bot: person.id, job: job.id, text: clip(parsed.prose, 160) }); touch(job);
      return parsed;
    };
    for (let round = 0; round < job.plannedRounds; round++) for (const person of people) await turn(person, false, round);
    const { reply: answer, prose } = await turn(people[0], true, 0);
    job.proposals = (answer?.delegate || []).flatMap(item => { const target = team.get(item.to.toLowerCase()) || [...team.values()].find(mate => mate.name.toLowerCase() === item.to.toLowerCase()); return target ? [{ to: target.id, title: item.title, brief: item.brief }] : []; });
    job.result = { summary: answer?.summary || clip(prose, 400), files: [] };
  }

  async function launch(job, keys) {
    const people = job.kind === 'meeting' ? job.participants : [job.agent], live = { job, person: team.get(job.agent), controller: new globalThis.AbortController(), events: [] };
    for (const key of keys) active.set(key, live);
    for (const id of people) { setPresence(id, job.kind === 'meeting' ? 'meeting' : 'thinking', job.title, { job: job.id }); }
    job.status = 'running'; job.hold = null; job.startedAt = now().toISOString(); job.endedAt = null; touch(job); say('started', { bot: job.agent, job: job.id, title: job.title });
    let result = null, error = null;
    try { if (job.kind === 'meeting') await runMeeting(job, live); else result = await startJob(job, live); } catch (caught) { error = caught; }
    for (const key of keys) active.delete(key);
    if (closed || live.reason === 'lost') return; // whoever has the office now runs this job
    if (live.reason === 'stop') { job.status = 'queued'; job.startedAt = null; touch(job); } else if (live.reason === 'cancel') finish(job, 'cancelled', { error: 'You cancelled it.' });
    else if (error) { const until = job.kind === 'meeting' && job.mode === 'live' && limitedUntil(error.message, now()); if (until && job.engine && (job.holds = (job.holds || 0) + 1) <= 12) { held.set(job.engine, until.toISOString()); job.thread.length = 1; requeue(job); } else finish(job, 'failed', { error: error.message }); }
    else if (job.kind === 'meeting') finish(job, 'done');
    else try { outcome(job, result, live.person); } catch (caught) { finish(job, 'failed', { error: caught.message }); }
    people.forEach(rest); tick();
  }

  /** Why nothing more may run today, or null. `starting` are runs on their way that the ledger does not have yet. */
  function overLimit(starting = 0) {
    const ledger = today();
    if (ledger.jobs + starting >= settings.dailyJobs) return `Today's limit of ${settings.dailyJobs} runs is reached. Queued jobs start tomorrow, or raise the limit in Settings.`;
    return settings.dailyCostUsd && ledger.cost >= settings.dailyCostUsd ? `Today's budget of $${settings.dailyCostUsd} is spent. Queued jobs start tomorrow, or raise it in Settings.` : null;
  }
  /** A bot does one job at a time, except the items of a flow's list: those may run side by side, each on its own branch. */
  function seat(job) {
    const mine = livesOf(job.agent); if (!mine.length) return job.agent; if (!(job.copies > 1) || mine.length >= job.copies || writesProject(team.get(job.agent)) || mine.some(live => live.job.flow?.run !== job.flow.run || live.job.flow?.step !== job.flow.step)) return null;
    for (let n = 1; n <= job.copies; n++) { const key = n > 1 ? `${job.agent}~${n}` : job.agent; if (!active.has(key)) return key; } return null;
  }
  /** Starts everything that can start. Re-entrant calls collapse into one more pass. */
  function tick() {
    if (closed || paused || idle || !owner) return;
    if (ticking) { again = true; return; }
    ticking = true;
    try {
      do {
        again = false;
        const ledger = today(), running = new Set([...active.values()]), before = notice;
        // Runs that just started and are not in the ledger yet count too.
        notice = overLimit([...running].filter(live => !live.counted).length);
        if (notice !== before) emit({ kind: 'notice', notice });
        if (notice && settings.mode !== 'rehearsal') break;
        // Half-finished work goes first, then your own requests, then routines; older first.
        const rank = job => (job.resumed ? 0 : job.parent ? 1 : job.from === 'you' ? 2 : 3);
        const queue = [...jobs.values()].filter(job => job.status === 'queued').sort((a, b) => rank(a) - rank(b) || a.createdAt.localeCompare(b.createdAt));
        for (const [engine, until] of held) if (new Date(until) <= now()) held.delete(engine);
        for (const job of queue) {
          if (running.size >= settings.concurrency) break;
          if (settings.mode !== 'rehearsal' && ledger.jobs + [...running].filter(live => !live.counted).length >= settings.dailyJobs) { again = true; break; }
          const people = job.kind === 'meeting' ? job.participants : [job.agent];
          // A bot whose file is missing or broken for now keeps its queue; removing a bot cancels its jobs.
          if (locked.has(job.id) || people.some(id => !team.get(id)?.enabled)) continue;
          const keys = job.kind === 'meeting' ? people : [seat(job)]; if (keys.some(key => !key || active.has(key)) || (job.kind === 'meeting' && people.some(working))) continue;
          if (settings.mode !== 'rehearsal' && !job.rehearse) {
            const stopped = people.map(id => held.get(team.get(id).provider || (id === job.agent && job.engine) || defaultEngine)).find(Boolean), full = people.find(id => team.get(id).dailyRuns && (ledger.bots?.[id]?.runs || 0) + livesOf(id).length + turnsOf(job, id) > team.get(id).dailyRuns), why = stopped ? { kind: 'engine', until: stopped } : full ? { kind: 'limit', bot: full } : null;
            if (JSON.stringify(job.hold || null) !== JSON.stringify(why)) { job.hold = why; emit({ kind: 'job', job: light(job) }); } if (why) continue;
          }
          const needed = job.after.map(id => jobs.get(id)).filter(Boolean), broken = needed.find(item => ['failed', 'cancelled'].includes(item.status));
          if (broken) { finish(job, 'cancelled', { error: `It needed "${broken.title}", which was ${broken.status}.` }); continue; }
          if (needed.some(item => item.status !== 'done')) continue;
          // Two bots never write in your project folder at the same time.
          if (job.kind === 'job' && writesProject(team.get(job.agent)) && [...running].some(live => live.job.kind === 'job' && writesProject(team.get(live.job.agent) || {}))) continue;
          launch(job, keys); running.add(active.get(keys[0]));
        }
      } while (again);
    } finally { ticking = false; }
  }

  /* ── Team, notes and settings ─────────────────────────────────── */
  async function saveBot(input) {
    requireOwner();
    const existing = input.id ? team.get(input.id) : null;
    let id = existing?.id;
    if (!id) {
      if (team.size >= LIMITS.bots) throw fail(`An office has at most ${LIMITS.bots} bots.`);
      const base = slugify(input.name); id = base; for (let n = 2; team.has(id) || await store.hasBot(id); n++) id = `${base}-${n}`;
    }
    const clean = Object.fromEntries(Object.entries({ ...existing, ...input, id }).filter(([, value]) => value !== null && value !== ''));
    const next = validBot({ ...clean, look: input.look || existing?.look || lookFor(input.name) });
    if (next.reviewer && (next.reviewer === id || !team.has(next.reviewer))) throw fail('The reviewer has to be another bot in this office.');
    const { config } = await engineInfo();
    if (next.provider && !providersFor(config).some(provider => provider.id === next.provider)) throw fail(`There is no provider called ${next.provider}.`);
    const wereOn = flows.allOn(); await store.saveBot(next); team.set(id, next); await flows.keepOn(wereOn);
    if (input.routines) { for (const key of armed.keys()) if (key.startsWith(`${id}/`)) armed.delete(key); for (const routine of next.routines) if (routine.enabled) armed.set(keyOf(next, routine), fingerprint(next, routine)); await followCommits(); routines(); save(); } noteCount.set(id, noteCount.get(id) || 0);
    if (!existing) say('hired', { bot: id, title: `${next.name}, ${next.role}` });
    emit({ kind: 'team' }); rest(id); tick(); return next;
  }
  async function removeBot(id) {
    requireOwner();
    const gone = bot(id);
    for (const job of [...jobs.values()].filter(item => !SETTLED.has(item.status) && (item.agent === id || item.participants?.includes(id)))) cancel(job.id);
    team.delete(id); presence.delete(id); noteCount.delete(id);
    for (const other of team.values()) if (other.reviewer === id) { const { reviewer: _old, ...kept } = other; await store.saveBot(kept); team.set(other.id, kept); }
    if (settings.layout[id]) { const { [id]: _spot, ...layout } = settings.layout; settings = { ...settings, layout }; await store.saveSettings(settings); }
    await store.removeBot(id); say('left', { bot: id, title: gone.name }); emit({ kind: 'team' }); return { removed: id };
  }
  async function hireTeam(teamId) {
    requireOwner();
    const template = TEAMS.find(item => item.id === teamId); if (!template) throw fail('That team does not exist.', 404);
    if (team.size + template.roles.length > LIMITS.bots) throw fail(`An office has at most ${LIMITS.bots} bots.`);
    const hired = new Map();
    const named = roleId => { const { category: _c, tagline: _t, id: _i, ...role } = ROLES.find(item => item.id === roleId); return role; };
    for (const roleId of template.roles) { const role = named(roleId), taken = new Set([...team.values()].map(item => item.name)); let name = role.name; for (let n = 2; taken.has(name); n++) name = `${role.name} ${n}`; hired.set(roleId, await saveBot({ ...role, name })); }
    for (const [from, to] of Object.entries(template.reviewers)) await saveBot({ id: hired.get(from).id, reviewer: hired.get(to).id });
    return { hired: [...hired.values()].map(item => item.id) };
  }
  async function remember(id, texts, source = null) {
    const notes = await store.notes(id), known = new Set(notes.map(note => note.text));
    for (const text of texts) if (!known.has(text)) notes.push({ id: randomUUID().slice(0, 8), text: text.slice(0, LIMITS.noteLength), at: now().toISOString(), job: source });
    await store.saveNotes(id, notes); noteCount.set(id, Math.min(notes.length, LIMITS.notes)); emit({ kind: 'team' });
  }
  async function forget(id, note) { requireOwner(); bot(id); const notes = (await store.notes(id)).filter(item => item.id !== note); await store.saveNotes(id, notes); noteCount.set(id, notes.length); emit({ kind: 'team' }); return { notes }; }
  async function addNote(id, text) { requireOwner(); bot(id); await remember(id, [clip(body(text, LIMITS.noteLength), LIMITS.noteLength)]); return { notes: await store.notes(id) }; }
  async function saveSettings(patch) {
    requireOwner();
    const { knowledge, ...rest } = patch;
    if (typeof knowledge === 'string') { if (knowledge.length > LIMITS.knowledge) throw fail(`What every bot should know has at most ${LIMITS.knowledge} characters, because every job reads it.`); await store.saveKnowledge(knowledge); }
    settings = validSettings(Object.fromEntries(Object.entries({ ...settings, ...rest, version: 1 }).filter(([, value]) => value !== null)));
    await store.saveSettings(settings); emit({ kind: 'team' }); tick(); return settings;
  }
  function pause(value) { requireOwner(); paused = Boolean(value); pauseReason = null; save(); emit({ kind: 'paused', paused, pauseReason }); if (!paused) { tick(); flows?.resume(); } return { paused }; }
  /** Stops every run now. The jobs go back to the queue, which stays paused until you open it. */
  function stopAll() { requireOwner(); paused = true; pauseReason = 'You stopped everything. The jobs are back in the queue.'; const lives = new Set(active.values()); for (const live of lives) { live.reason ??= 'stop'; live.controller.abort(); } save(); emit({ kind: 'paused', paused, pauseReason }); return { stopped: lives.size }; }
  async function apply(id) {
    requireOwner();
    const job = get(id); if (job.branch?.state !== 'open' || !job.branch.files.length) throw fail('This job has no change to apply.');
    if (job.status === 'running') throw fail('Wait for the run to finish first.', 409);
    const head = await applyBranch(cwd, job.branch);
    // A later run on this branch is compared with what you already took.
    Object.assign(job.branch, { state: 'applied', applied: { from: job.branch.from, to: head, files: job.branch.files.length, turns: job.branch.turns || [], at: now().toISOString() }, from: head, turns: [], files: [], added: 0, deleted: 0 }); tally(job.agent, 'applied');
    say('applied', { bot: job.agent, job: job.id, title: job.title }); touch(job); return light(job);
  }
  const resting = job => { if (job.status === 'running') throw fail('Wait for the run to finish first.', 409); };
  /** One thing at a time with a branch: no run starts on it meanwhile, and no second action. */
  const alone = action => async (id, ...rest) => { const job = get(id); if (locked.has(job.id)) throw fail('Something is already happening with this change. Try again in a moment.', 409); locked.add(job.id); try { return await action(id, ...rest); } finally { locked.delete(job.id); tick(); } };
  /** Takes back the last change you applied, while those lines are still as it left them. */
  async function undo(id) {
    requireOwner(); const job = get(id), last = job.branch?.applied; resting(job); if (!last?.to) throw fail('There is nothing to undo.');
    await unapply(cwd, last); tally(job.agent, 'applied', -1); const gone = job.branch.state === 'discarded'; Object.assign(job.branch, { from: last.from, applied: null, turns: gone ? [] : [...(last.turns || []), ...(job.branch.turns || [])] }); if (!gone) { job.branch.state = 'open'; Object.assign(job.branch, await branchStat(cwd, job.branch)); } say('undone', { bot: job.agent, job: job.id, title: job.title }); touch(job); return light(job);
  }
  /** Drops what the last run changed on its branch. */
  async function rewind(id) {
    requireOwner(); const job = get(id), turns = job.branch?.turns || []; resting(job); if (job.branch?.state !== 'open' || !turns.length) throw fail('There is no earlier version to go back to.');
    if (job.pullRequest) throw fail('This branch is already pushed, so its history stays. Ask the bot to take the change back instead.');
    await moveBranch(cwd, job.branch.name, turns.at(-2)?.sha || job.branch.from); turns.pop(); Object.assign(job.branch, await branchStat(cwd, job.branch)); job.checks = null; job.reviewed = null; post(job, 'office', 'The human took back the last round of changes. The branch is as it was before it.'); touch(job); return light(job);
  }
  /** Pushes the branch and opens its pull request with the repository's own CLI. Only ever on your click. */
  async function pullRequest(id, { title, text, draft }) {
    requireOwner(); const job = get(id); resting(job); if (!job.branch || job.branch.state === 'discarded' || !(job.branch.files.length || job.branch.applied)) throw fail('This job has no change to open a pull request with.');
    const config = await loadConfig(cwd), space = await openWorkspace(cwd, { id: `${job.id}-1`, branch: job.branch.name });
    try { const opened = await openPullRequest(space.workdir, { task: job.id, title: clip(body(title || job.title), 200), body: String(text || job.result?.summary || '').slice(0, 20000), settings: { ...config.pr, commit: false, draft: Boolean(draft) }, timeoutMs: 120000 }); job.pullRequest = { url: opened.url, number: opened.number || null, opened: Boolean(opened.opened), reason: opened.reason || null, at: now().toISOString() }; } finally { await closeWorkspace(cwd, space.path).catch(() => {}); }
    say('pull-request', { bot: job.agent, job: job.id, title: job.title }); touch(job); return light(job);
  }
  async function discard(id) {
    requireOwner();
    const job = get(id); if (!job.branch || job.branch.state === 'discarded') throw fail('This job has no branch.');
    if (!SETTLED.has(job.status) && job.status !== 'needs-you') throw fail('Cancel the job or wait for it to finish first.', 409);
    await deleteBranch(cwd, job.branch.name); Object.assign(job.branch, { state: 'discarded', files: [], added: 0, deleted: 0 }); touch(job); return light(job);
  }
  function seen(id) { const job = get(id); if (job.status === 'failed' && !job.seen) { job.seen = true; touch(job); rest(job.agent); } return light(job); }
  /** A bot drafted from a sentence. Nothing is saved: the human reviews the form first. */
  async function draft(description) {
    const text = body(description, 2000), role = guessRole(text), fallback = { ...role, name: role.name, instructions: `${role.instructions}\n\nWhat you were hired for: ${text}` };
    for (const key of ['id', 'category', 'tagline', 'lead']) delete fallback[key];
    if (await modeNow() === 'rehearsal') return { bot: fallback, source: 'template' };
    requireOwner();
    const reached = overLimit(); if (reached) throw fail(reached, 409);
    const counted = { cost: 0, tokens: 0, runs: [], mode: 'live' }; today().jobs++;
    const result = await callProvider({ person: { id: 'draft' }, permission: 'read-only', workdir: cwd, prompt: () => draftPrompt(text, [...new Set([...team.values()].map(item => item.room)), 'Studio']), onEvent: () => {} });
    count(counted, result); save();
    const answer = parseJson((result.text || '').match(/```(?:json)?\s*\n([\s\S]*?)```/)?.[1] || '');
    if (!result.ok || typeof answer?.name !== 'string' || typeof answer.instructions !== 'string') return { bot: fallback, source: 'template' };
    const name = clip(answer.name, 32);
    return { bot: { ...fallback, name, role: clip(answer.role, 60) || role.role, room: clip(answer.room, 28) || role.room, permission: answer.edits === true ? 'edit' : 'read-only', workspace: 'branch', instructions: answer.instructions.slice(0, 8000), look: lookFor(name) }, source: 'model' };
  }

  /* ── Routines ─────────────────────────────────────────────────── */
  function slotOf(routine, at) {
    const [hour, minute] = routine.at.split(':').map(Number), due = at.getHours() * 60 + at.getMinutes() >= hour * 60 + minute, weekday = at.getDay();
    if (routine.every === 'commit') return lastCommit;
    if (routine.every === 'hour') return at.getMinutes() >= minute ? `${day(at)}T${at.getHours()}` : null;
    if (!due || (routine.every === 'weekday' && (weekday === 0 || weekday === 6)) || (routine.every === 'week' && weekday !== routine.weekday)) return null;
    return day(at);
  }
  /** Runs what became due while the office is open. A time that passed before it opened is skipped, never caught up. */
  function routines(first = false) {
    if (!owner || closed) return;
    const at = now();
    for (const person of team.values()) for (const routine of person.routines) {
      const key = keyOf(person, routine), slot = slotOf(routine, at), known = ticked.has(key);
      if (known && (!slot || ticked.get(key) === slot)) continue;
      if (!slot && routine.every === 'commit') continue; // no commit seen yet: nothing to compare with
      const before = ticked.get(key); ticked.set(key, slot || 'none'); save();
      // A new routine starts with its next time, not with one that already passed today.
      if (!slot || !known || first || paused || !routine.enabled || !person.enabled || !isArmed(person, routine)) continue;
      if (jobsOf(person.id).some(job => job.routine === routine.id && !SETTLED.has(job.status))) continue; // the last one is still open
      const job = newJob({ agent: person.id, title: routine.title, text: routine.every === 'commit' ? `${routine.prompt}\n\n(New commits: ${String(before).slice(0, 12)}..${slot.slice(0, 12)}. See them with git log.)` : routine.prompt, from: 'routine', routine: routine.id });
      say('assigned', { bot: person.id, job: job.id, title: job.title, routine: true }); touch(job);
    }
    tick();
  }

  /* ── Reading ──────────────────────────────────────────────────── */
  async function snapshot() {
    // Bot files and office.json can be edited by hand or arrive with a pull.
    if (!owner) await hold();
    await loadTeam(); await loadSettings(); settleAll();
    const [{ config, ready }, knowledge, replayDays, missions, skills] = await Promise.all([engineInfo(), store.knowledge(), store.days(), store.missions(), readSkills(cwd)]);
    return { settings, mode: await modeNow(), ready, owner, maxPermission: config.runtime?.maxPermission || 'edit', bots: [...team.values()].map(item => ({ ...item, notes: noteCount.get(item.id) || 0, waiting: item.routines.filter(routine => routine.enabled && !isArmed(item, routine)).map(routine => routine.id) })), problems: [...problems, ...missions.problems, settingsProblem, stateProblem, saveProblem].filter(Boolean), missions: missions.items, skills: skills.map(({ text: _text, ...skill }) => skill), alerts: { desktop: local.desktop !== false, push: local.pushUrl ? pushTarget(local.pushUrl).host : null, problem: local.pushProblem || null }, held: Object.fromEntries(held), jobs: [...jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 300).map(light), asks: flows.asks(), presence: Object.fromEntries(presence), feed: [...feed], today: totals(), paused, pauseReason, notice, knowledge, replayDays, limits: LIMITS };
  }
  async function detail(id, { last = false } = {}) {
    const job = get(id), turns = job.branch?.turns || [], from = last && turns.length > 1 ? turns.at(-2).sha : job.branch?.from, live = [...active.values()].find(item => item.job === job);
    const patch = job.branch?.state === 'open' && job.branch.files.length ? await branchPatch(cwd, { ...job.branch, from }).catch(() => ({ patch: '', truncated: false })) : null;
    return { ...job, children: [...jobs.values()].filter(item => item.parent === job.id).map(light), events: live?.events || [], diff: patch && { ...patch, last: last && turns.length > 1 } };
  }
  /** What happened in a finished run, from its transcript. */
  async function transcript(id, index) { const item = get(id).runs[Number(index)]; if (!item) throw fail('That run does not exist.', 404); const text = await readFile(join(store.runs, basename(item.file)), 'utf8').catch(() => { throw fail('Its transcript is gone.', 404); }); return { ...item, events: text.split('\n').filter(Boolean).map(parseJson).filter(Boolean).slice(-2000) }; }
  async function file(id, name) { const wanted = String(name || ''), item = get(id).thread.flatMap(message => message.files || []).find(entry => entry.name === wanted); if (!item) throw fail('That file does not exist.', 404); return { type: FILE_TYPES[extname(wanted).toLowerCase()], data: await readFile(join(store.files(id), wanted)) }; }
  /** Looks through jobs, conversations, notes, missions and bots. Everything stays in memory: no index, nothing leaves. */
  async function search(query) {
    const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8), found = []; if (!words.length) return { results: [] };
    const look = (text, hit) => { const plain = String(text || ''), low = plain.toLowerCase(); if (!words.every(word => low.includes(word))) return false; const at = Math.max(0, low.indexOf(words[0]) - 50); found.push({ ...hit, excerpt: clip(`${at ? '…' : ''}${plain.slice(at, at + 200)}`, 190) }); return true; };
    for (const person of team.values()) if (!look(`${person.name} ${person.role} ${person.room}`, { kind: 'bot', id: person.id, title: person.name, score: 4 })) look(person.instructions, { kind: 'bot', id: person.id, title: person.name, score: 1 });
    for (const job of jobs.values()) if (!look(job.title, { kind: 'job', id: job.id, title: job.title, at: job.updatedAt, score: 3 })) for (const message of [...job.thread].reverse()) if (look(message.text, { kind: 'job', id: job.id, title: job.title, at: message.at, by: message.from, score: 2 })) break;
    for (const person of team.values()) for (const note of await store.notes(person.id)) look(note.text, { kind: 'note', id: person.id, title: `${person.name}'s note`, at: note.at, score: 1 });
    return { results: found.sort((a, b) => b.score - a.score || String(b.at || '').localeCompare(String(a.at || ''))).slice(0, 40) };
  }
  /** What each bot did over some days, from the ledger the limits use. Rehearsals are not counted. */
  function numbers(span = 14) {
    const count = Math.min(90, Math.max(1, Math.trunc(Number(span)) || 14)), list = Array.from({ length: count }, (_, index) => { const at = new Date(now()); at.setDate(at.getDate() - (count - 1 - index)); return day(at); }), bots = {};
    for (const date of list) for (const [id, mine] of Object.entries(days[date]?.bots || {})) { const sum = (bots[id] ||= {}); for (const [key, value] of Object.entries(mine)) sum[key] = (sum[key] || 0) + value; }
    return { days: list.map(date => ({ day: date, runs: days[date]?.jobs || 0, cost: days[date]?.cost || 0, tokens: days[date]?.tokens || 0, costUnknown: Boolean(days[date]?.costUnknown) })), bots: Object.entries(bots).map(([id, sum]) => ({ id, name: nameOf(id), ...sum })).sort((a, b) => (b.runs || 0) - (a.runs || 0)) };
  }

  /* ── Missions, alerts, sharing ────────────────────────────────── */
  async function mission({ id, values, agent, files }) {
    requireOwner(); const own = (await store.missions()).items.find(item => item.id === id), stock = MISSIONS.find(item => item.id === id), chosen = own || stock; if (!chosen) throw fail('That mission does not exist.', 404);
    const role = stock && !own && ROLES.find(item => item.id === stock.role)?.role, to = agent || (own?.to && team.has(own.to) ? own.to : [...team.values()].find(person => person.enabled && person.role === role)?.id);
    return create({ agent: to, text: fill(chosen.text, values), title: chosen.title, files });
  }
  async function saveMission(input) { requireOwner(); const taken = new Set((await store.missions()).items.map(item => item.id)), base = slugify(input.title || ''); let id = input.id; if (!id) { id = base; for (let n = 2; taken.has(id); n++) id = `${base}-${n}`; } const clean = validMission({ ...input, id }); await store.saveMission(clean); emit({ kind: 'team' }); return clean; }
  async function removeMission(id) { requireOwner(); await store.removeMission(String(id)); emit({ kind: 'team' }); return { deleted: id }; }
  async function alerts({ desktop: wanted, pushUrl }) { requireOwner(); const next = { ...local, ...(typeof wanted === 'boolean' && { desktop: wanted }) }; if (pushUrl !== undefined) { const address = String(pushUrl || '').trim(); if (address) pushTarget(address); next.pushUrl = address || undefined; next.pushProblem = null; } local = next; await store.saveLocal(local); return { desktop: local.desktop !== false, push: local.pushUrl ? pushTarget(local.pushUrl).host : null }; }
  async function testAlert() { requireOwner(); if (local.desktop !== false) notifier.desktop('Maverick HQ', 'Alerts reach you here.'); if (local.pushUrl) await notifier.push(local.pushUrl, 'Maverick HQ', 'Alerts reach you here.'); return { sent: true }; }
  /** The team as one file: bots and missions. Notes, jobs, alerts and anything you typed to a bot stay home. */
  async function exportTeam() { return { format: 'maverick-hq/team', version: 1, name: settings.name, bots: [...team.values()], missions: (await store.missions()).items }; }
  /** Adds a team someone shared. Everyone arrives off duty and reading only, so you look before they work. */
  async function importTeam(file) {
    requireOwner(); if (file?.format !== 'maverick-hq/team' || !Array.isArray(file.bots) || file.bots.length > LIMITS.bots) throw fail('That is not a team exported from Maverick HQ.'); if (team.size + file.bots.length > LIMITS.bots) throw fail(`An office has at most ${LIMITS.bots} bots.`);
    const { config } = await engineInfo(), known = new Set(providersFor(config).map(provider => provider.id));
    // An engine this machine does not have is left out, so a team arrives whole or not at all.
    const clean = file.bots.map(item => { const { provider, model, effort, ...rest } = validBot(item); return { ...rest, ...(provider && known.has(provider) && { provider, model, effort }) }; }), missions = (Array.isArray(file.missions) ? file.missions : []).slice(0, 100).map(validMission), names = new Map();
    for (const item of clean) { const { id, reviewer: _reviewer, routines: list, ...rest } = item, saved = await saveBot({ ...rest, enabled: false, permission: 'read-only', routines: list.map(routine => ({ ...routine, enabled: false })) }); names.set(id, saved.id); }
    for (const item of clean) if (item.reviewer && names.has(item.reviewer) && names.get(item.reviewer) !== names.get(item.id)) await saveBot({ id: names.get(item.id), reviewer: names.get(item.reviewer) });
    for (const item of missions) await saveMission({ ...item, id: undefined, to: names.get(item.to) }); return { added: [...names.values()], missions: missions.length };
  }

  /* ── Flows ────────────────────────────────────────────────────── */
  /** What a flow may run: the project's checks and the scripts of its package, by name and never as free text. */
  async function commandList() {
    const config = await loadConfig(cwd), found = new Map(), stack = await detectStack(cwd); for (const item of selectVerificationCommands(stack, config)) found.set(item.cwd ? `${item.command} (${item.cwd})` : item.command, { command: item.command, cwd: item.cwd || '' });
    const scripts = parseJson(await readFile(join(cwd, 'package.json'), 'utf8').catch(() => ''))?.scripts, manager = stack.ecosystems.find(item => item.id === 'node')?.packageManager || 'npm';
    for (const name of Object.keys(scripts || {})) if (/^[\w:.-]{1,60}$/.test(name)) { const command = `${manager} run ${name}`; if (!found.has(command)) found.set(command, { command, cwd: '' }); }
    return found;
  }
  flows = await createFlows({ cwd, root: store.root, emit, now, request, office: {
    roles: ROLES, owned: () => owner && !closed && !idle, bots: () => [...team.values()], paused: () => paused, pace: () => pace, mode: modeNow, say, tell: (title, text) => { say('told', { title, text }); reach(title, text); }, alert: (who, what) => { if (!watched()) reach(who, what); },
    commands: async () => [...(await commandList()).keys()], job: id => { const job = jobs.get(id); return job && flowJob(job); }, cancel: id => { if (owner && jobs.has(id)) cancel(id); },
    spawn({ agent, title, text, fields, after = [], flow, copies, readOnly, rehearse: dry }) {
      const person = bot(agent); if (!person.enabled) throw fail(`${person.name} is off duty.`); const job = newJob({ agent: person.id, title, text: body(text, 60000), from: 'flow', after, flow: { run: flow.run, step: flow.step, name: flow.name }, ...(fields?.length && { fields }), ...(copies > 1 && { copies }), ...(readOnly && { readOnly }), ...(flow.outside && { outside: true }), rehearse: Boolean(dry) });
      say('assigned', { bot: person.id, job: job.id, title: job.title, flow: flow.name });
      // Words from outside never start edits by themselves, whatever the bot may do.
      if (flow.outside && person.permission !== 'read-only' && !readOnly && !dry) ask(job, 'approve', `The flow "${flow.name}" started from outside and wants ${person.name} to do this with ${person.permission} access.`); else touch(job); tick(); return job;
    },
    meeting: ({ flow, rehearse: dry, ...options }) => meeting(options, { run: flow.run, step: flow.step, name: flow.name, outside: flow.outside, rehearse: Boolean(dry) }),
    async again(id, text) { const job = get(id); post(job, 'flow', text); job.rounds = 0; job.fixes = 0; job.rejections = 0; job.asked = 0; job.resumed = true; requeue(job); return flowJob(job); },
    routines: () => [...team.values()].flatMap(person => person.routines.map(item => { const [hour, minute] = item.at.split(':').map(Number), days = item.every === 'weekday' ? [1, 2, 3, 4, 5] : item.every === 'week' ? [item.weekday] : [0, 1, 2, 3, 4, 5, 6]; return { bot: person.id, id: item.id, title: item.title, every: item.every, on: item.enabled && person.enabled && isArmed(person, item), schedule: item.every === 'commit' ? null : item.every === 'hour' ? { every: 'hour', minute, days } : { every: 'day', times: [`${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`], days } }; })),
    backlog: options => create({ ...options, later: true }),
    async useChange(id, action, title) { if (action === 'apply') { await alone(apply)(id); return ''; } const done = await alone(pullRequest)(id, { title }); if (!done.pullRequest?.url) throw fail(done.pullRequest?.reason || 'The pull request was not opened.'); return done.pullRequest.url; },
    async command(name, { job: id, run: runId, minutes, signal }) {
      const item = (await commandList()).get(name), options = { timeoutMs: minutes * 60000, signal }; if (!item) throw fail(`This project has no command "${name}".`); const branch = id && jobs.get(id)?.branch; if (!branch?.files?.length || branch.state !== 'open') { const done = await executeCommand(cwd, item.command, item.cwd, 20000, options); return { ok: done.ok, code: done.code ?? null, output: String(done.output || '').trim() }; }
      const config = await loadConfig(cwd), space = await openWorkspace(cwd, { id: `${runId}-${randomUUID().slice(0, 4).replace(/\D/g, '7')}`, branch: branch.name, detach: true });
      try { await furnish(cwd, { root: space.root, prefix: space.prefix, path: space.path, link: settings.linkDependencies && !config.loop?.setup?.length, files: settings.copyFiles }); const done = await executeCommand(space.workdir, item.command, item.cwd, 20000, options); return { ok: done.ok, code: done.code ?? null, output: String(done.output || '').trim() }; } finally { await closeWorkspace(cwd, space.path).catch(() => {}); }
    }
  } });
  const flowJob = job => ({ ...job, text: job.thread.findLast(message => message.from === job.agent)?.text || job.result?.summary || '' });
  /** Every flow action that changes something needs the office to be ours. */
  const flowActions = Object.fromEntries(['save', 'remove', 'turn', 'launch', 'test', 'replay', 'pin', 'answer', 'cancel', 'entry', 'bring', 'connect', 'disconnect', 'check', 'chats', 'hook'].map(name => [name, (...args) => { requireOwner(); return flows[name](...args); }]));

  /** A flow drafted from a sentence. Nothing is saved: it opens in the builder, where you read it first. */
  async function draftFlow(description) {
    const text = body(description, 3000), words = new Set(text.toLowerCase().match(/[\p{L}]{4,}/gu) || []), scored = FLOWS.map(entry => [entry, `${entry.name} ${entry.description}`.toLowerCase().match(/[\p{L}]{4,}/gu).filter(word => words.has(word)).length]).sort((a, b) => b[1] - a[1]);
    const near = () => ({ flow: { ...fromLibrary(scored[0][0], { bots: [...team.values()], roles: ROLES }), description: text.slice(0, 400) }, source: 'library' }); requireOwner(); if (await modeNow() === 'rehearsal') return near();
    const reached = overLimit(); if (reached) throw fail(reached, 409); const counted = { cost: 0, tokens: 0, runs: [], mode: 'live' }; today().jobs++; const around = await flows.overview(), known = [...(await commandList()).keys()];
    const kinds = Object.entries(STEPS).filter(([id]) => id !== 'note').map(([id, kind]) => { const config = kind.config.parse({}); return `- ${id} (${kind.title}): ${JSON.stringify(config)} ports: ${kind.ports(config).join(', ')}`; }).join('\n');
    // A draft that breaks the format gets one more try, with what was wrong.
    for (let wrong = '', round = 0; round < 2; round++) {
      if (round) { if (overLimit()) break; today().jobs++; }
      const result = await callProvider({ person: { id: 'draft' }, permission: 'read-only', workdir: cwd, prompt: () => `${flowPrompt(text, { bots: [...team.values()], kinds, commands: known, connections: around.connections })}${wrong ? `\n\nYour last answer could not be used: ${wrong}. Answer again, with that fixed.` : ''}`, onEvent: () => {} }); count(counted, result); save();
      const answer = result.ok && parseJson((result.text || '').match(/```(?:json)?\s*\n([\s\S]*?)```/)?.[1] || ''); if (!answer) { wrong = 'it had no json block'; continue; }
      try { const flow = validFlow({ ...repairIds(answer), schema: undefined, id: slugify(answer.name || 'flow') }); if (flow.nodes.length < 2) throw new Error('it has no steps'); return { flow: { ...flow, layout: tidy(flow) }, source: 'model' }; } catch (error) { wrong = error.message; }
    }
    return near();
  }

  async function open(locked = false) {
    owner = locked || await store.lock();
    await loadTeam();
    const state = await store.loadState(); stateProblem = state.problem || null; local = await store.local(); jobs.clear(); feed.length = 0;
    for (const job of state.jobs || []) {
      if (job.status === 'running') { job.status = 'queued'; if (owner) post(job, 'office', 'The HQ closed while this was running, so it starts again.'); }
      jobs.set(job.id, job);
    }
    days = state.days || {}; paused = Boolean(state.paused); pauseReason = state.pauseReason || null;
    for (const [key, slot] of state.ticked || []) ticked.set(key, slot);
    // A state file that came with the repository was not written here, so it cannot switch routines on.
    const foreign = (await git(cwd, ['ls-files', '--', join(store.state, 'jobs.json')])).stdout?.trim(); if (!foreign) for (const [key, value] of state.armed || []) armed.set(key, value);
    for (const [key, value] of state.held || []) held.set(key, value);
    lastCommit = state.lastCommit || null; await followCommits();
    // Work left from last time never starts spending on its own.
    await flows.open();
    if (!idle && ([...jobs.values()].some(job => job.status === 'queued') || (owner && flows.unfinished())) && !paused) { paused = true; pauseReason = 'There are jobs from last time in the queue. Open the office to go on.'; }
    feed.push(...(await store.events(day(now()))).filter(event => event.type !== 'presence').slice(-FEED));
    settleAll(); routines(true); store.prune().catch(() => {}); if (owner) { save(); if (!paused) flows.resume(); }
  }
  await open();
  /** Keeps the lock while this is the office, and takes the office over once the other window is gone. */
  async function hold() {
    if (closed) return;
    if (owner) { if (!await store.renew()) { owner = false; for (const live of new Set(active.values())) { live.reason = 'lost'; live.controller.abort(); } flows.halt(); emit({ kind: 'team' }); } return; }
    if (await store.lock()) { await open(true); emit({ kind: 'team' }); }
  }
  /** Where your branch is, looked at only when a routine waits for commits. Reading it costs nothing. */
  async function followCommits() { if (![...team.values()].some(person => person.routines.some(routine => routine.every === 'commit' && routine.enabled))) return; const head = await git(cwd, ['rev-parse', '-q', '--verify', 'HEAD']); if (head.ok) lastCommit = head.stdout.trim(); }
  const timer = setInterval(() => { hold().then(followCommits).then(() => routines()).then(() => flows.pulse()).catch(() => {}); }, 20000); timer.unref();

  function close() {
    if (closed) return;
    // Synchronous on purpose: the process may be about to exit.
    if (owner) {
      try { mkdirSync(store.state, { recursive: true }); writeFileSync(join(store.state, 'jobs.json'), JSON.stringify(snapshotState())); rmSync(join(store.state, 'lock.json'), { force: true }); } catch { /* the folder is gone */ }
    }
    flows.close(); closed = true; clearInterval(timer); clearTimeout(saveTimer);
    for (const live of new Set(active.values())) live.controller.abort();
  }
  return { flows: { ...flowActions, overview: flows.overview, detail: flows.detail, run: flows.run, review: flows.review, tidy: flows.tidy, times: flows.times, draft: draftFlow, pulse: flows.pulse, waiting: flows.waiting }, transcript, file, search, numbers, start, edit, drop, bringIssues, listIssues, undo: alone(undo), rewind: alone(rewind), pullRequest: alone(pullRequest), mission, saveMission, removeMission, alerts, testAlert, exportTeam, importTeam, followCommits, snapshot, detail, create, meeting, accept, reply, decide, retry, cancel, seen, saveBot, removeBot, hireTeam, saveSettings, pause, stopAll, apply: alone(apply), discard: alone(discard), draft, addNote, forget, notes: async id => { bot(id); return { notes: await store.notes(id) }; }, replay: async date => ({ day: date, events: await store.events(date) }), close, announce: url => store.announce(url), isOwner: () => owner, get team() { return team; }, routines, ID };
}
