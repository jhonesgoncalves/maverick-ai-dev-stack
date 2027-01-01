import { $, $$, api, clock, copy, dialog, esc, icon, markdown, pill, plural, timeAgo, toast } from '../lib.js';
import { paintPortraits } from '../office/bot.js';
import { board, changeView, checksPill, holdText, numbers, wireBoard } from './office-board.js';
import { alerts, bringIssues, editMission, finder, missions, newIdea, pullRequest, runView, share } from './office-tools.js';
import { createScene } from '../office/scene.js';
import { STATES, WORKING } from '../office/themes.js';
import { editBot, engines, hire, legend, meetingForm, officeSettings, photoBooth, sheet } from './office-forms.js';

// The page of Maverick HQ: the room, the bar to give work and the panel beside it.

const ui = { view: 'room', span: 14, numbers: '', files: [], tab: 'team', bot: null, job: null, detail: null, notes: null, draft: {}, to: '', arranging: false, replay: null, root: null };
let project = {}, office = null, scene = null, timer = null, loadingAgain = null;
export const officeState = () => office;

const JOB = { backlog: ['', 'Backlog'], queued: ['info', 'Queued'], running: ['accent', 'Working'], waiting: ['', 'Waiting for the team'], 'needs-you': ['warn', 'Needs you'], done: ['ok', 'Done'], failed: ['bad', 'Failed'], cancelled: ['', 'Cancelled'] };
const botOf = id => office.bots.find(bot => bot.id === id);
const nameOf = id => (id === 'you' ? 'You' : id === 'office' ? 'Office' : id === 'routine' ? 'Routine' : botOf(id)?.name || id);
export const face = (look, size = 36, extra = '') => `<canvas class="of-face" width="${size}" height="${size}" style="width:${size}px;height:${size}px" data-bot="${esc(JSON.stringify(look))}" ${extra} aria-hidden="true"></canvas>`;
const faceOf = (id, size, mood = '') => { const bot = botOf(id); return bot ? face(bot.look, size, mood && `data-mood="${mood}"`) : `<span class="of-face you" style="width:${size}px;height:${size}px">${icon(id === 'you' ? 'user' : 'clock')}</span>`; };
const moodOf = state => (state === 'error' ? 'error' : state === 'off' ? 'asleep' : state === 'needs-you' ? 'calm' : WORKING.has(state) ? 'busy' : 'happy');
export const accessOf = bot => (bot.permission === 'read-only' ? 'Reads only' : bot.permission === 'full' ? (bot.workspace === 'branch' ? 'Full access, own branch' : 'Full access') : bot.workspace === 'branch' ? 'Edits on its own branch' : 'Edits your project');
const inbox = () => office.jobs.filter(job => job.status === 'needs-you' || (job.status === 'failed' && !job.seen));
const money = value => `$${Number(value || 0).toFixed(value >= 10 ? 0 : 2)}`;

export async function loadOffice() { office = await api('/api/office'); return office; }
function stats() {
  const today = new Date().toDateString(), byBot = {}; for (const job of office.jobs) if (job.status === 'done') byBot[job.agent] = (byBot[job.agent] || 0) + 1;
  return { asking: inbox().length, done: office.jobs.filter(job => job.status === 'done' && job.endedAt && new Date(job.endedAt).toDateString() === today).length, byBot };
}

/* ── Page ────────────────────────────────────────────────────────── */
/** The address says what is open (`#/bot/<id>`, `#/job/<id>`), so it can be bookmarked. */
function readAddress() { const [, kind, id] = location.hash.split('/'); ui.job = kind === 'job' && id ? decodeURIComponent(id) : null; ui.bot = kind === 'bot' && id ? decodeURIComponent(id) : null; }
export async function render() {
  [project] = await Promise.all([api('/api/project'), loadOffice()]); readAddress(); document.title = `${office.settings.name} · ${project.name}`; document.documentElement.dataset.room = office.settings.theme;
  return `<div class="office"><header class="of-top"></header><main class="of-stage"><canvas class="of-canvas" aria-label="The office. Every bot is also listed in the Team panel." role="img"></canvas>
    <div class="of-notes-bar"></div><div class="of-bottom"></div><div class="of-flat hidden"></div><div class="of-empty-slot"></div>
    <div class="of-tools" role="toolbar" aria-label="Room"><button class="icon-btn" data-act="zoom" data-by="1.25" title="Zoom in" aria-label="Zoom in">${icon('plus')}</button><button class="icon-btn" data-act="zoom" data-by="0.8" title="Zoom out" aria-label="Zoom out">${icon('minus')}</button><button class="icon-btn" data-act="fit" title="Show the whole room" aria-label="Show the whole room">${icon('expand')}</button><button class="icon-btn" data-act="arrange" title="Move desks" aria-label="Move desks" aria-pressed="false">${icon('grid')}</button><button class="icon-btn" data-act="photo" title="Photo or video" aria-label="Photo or video">${icon('camera')}</button><button class="icon-btn" data-act="legend" title="What the signs mean" aria-label="What the signs mean">${icon('help')}</button></div></main>
    <aside class="of-side" aria-label="Office panel"><div class="of-tabs" role="tablist"></div><div class="of-body"></div></aside></div>`;
}
export function after(root) {
  scene?.stop(); ui.root = root;
  scene = createScene($('.of-canvas', root), { onPick: hit => { if (!hit) return open({}); return hit.you ? open({ tab: 'inbox' }) : open({ bot: hit.bot }); }, onMove: async (id, spot) => { try { office.settings = await api('/api/office/settings', { layout: { ...office.settings.layout, [id]: spot } }); scene.update({ settings: office.settings }); } catch (error) { toast(error.message, 'bad'); } } });
  wireBoard($('.of-flat', root), id => send('job/start', { id })); wireDrop(root);
  syncScene(); if (ui.job) loadJob(ui.job); if (ui.bot) { scene.select(ui.bot); loadNotes(ui.bot); } paint();
}
const syncScene = () => scene?.update({ bots: office.bots, settings: office.settings, ...(ui.replay ? {} : { presence: office.presence }), stats: stats() });

/* ── Live events ─────────────────────────────────────────────────── */
const soon = () => { clearTimeout(timer); timer = setTimeout(paint, 90); };
/** One event of the office, as the server streams it. */
export function receive(event) {
  if (!office) return;
  if (event.kind === 'presence') office.presence[event.id] = event.presence;
  if (event.today) office.today = event.today;
  if (event.kind === 'job') { const at = office.jobs.findIndex(job => job.id === event.job.id); if (at < 0) office.jobs.unshift(event.job); else office.jobs[at] = event.job; if (ui.job === event.job.id || ui.detail?.id === event.job.parent) loadJob(ui.job); }
  if (event.kind === 'line' && ui.detail?.id === event.job) { ui.detail.events.push(event.event); if (ui.detail.events.length > 400) ui.detail.events.shift(); }
  if (event.kind === 'feed') { office.feed.push(event.event); if (office.feed.length > 80) office.feed.shift(); if (!ui.replay) scene?.event(event.event); if (event.event.type === 'asks' && !document.hidden) toast(`${nameOf(event.event.bot)} needs you`, 'warn'); }
  if (event.kind === 'gone') { office.jobs = office.jobs.filter(job => job.id !== event.id); if (ui.job === event.id) open({}); }
  if (event.kind === 'paused') Object.assign(office, { paused: event.paused, pauseReason: event.pauseReason });
  if (event.kind === 'notice') office.notice = event.notice;
  if (event.kind === 'team') { clearTimeout(loadingAgain); loadingAgain = setTimeout(refresh, 120); return; }
  if (ui.root) { syncScene(); soon(); }
}
export async function refresh() { await loadOffice().catch(() => {}); if (ui.root) { document.documentElement.dataset.room = office.settings.theme; syncScene(); if (ui.bot) loadNotes(ui.bot); paint(); } }
async function loadJob(id) { if (!id) return; try { const detail = await api(`/api/office/job?id=${encodeURIComponent(id)}`); if (ui.job === id) { ui.detail = detail; paint(); } } catch { if (ui.job === id) { ui.job = null; ui.detail = null; paint(); } } }
async function loadNotes(id) { const { notes } = await api(`/api/office/notes?id=${encodeURIComponent(id)}`).catch(() => ({ notes: [] })); if (ui.bot === id) { ui.notes = notes; paint(); } }

export function open({ tab, bot = null, job = null }) {
  if (tab) ui.tab = tab;
  Object.assign(ui, { bot, job, detail: null, notes: null }); history.replaceState(null, '', bot ? `#/bot/${encodeURIComponent(bot)}` : job ? `#/job/${encodeURIComponent(job)}` : '#/'); scene?.select(bot || (job && office.jobs.find(item => item.id === job)?.agent) || null);
  if (bot) { ui.to = bot; loadNotes(bot); }
  if (job) { loadJob(job); if (office.jobs.find(item => item.id === job)?.status === 'failed') api('/api/office/job/seen', { id: job }).catch(() => {}); }
  ui.root?.querySelector('.of-body')?.scrollTo(0, 0); paint();
}

/** When you last looked, for the summary of what happened since. */
ui.since = localStorage.getItem('hq-seen'); window.addEventListener('pagehide', () => localStorage.setItem('hq-seen', new Date().toISOString()));

/* ── Painting ────────────────────────────────────────────────────── */
const last = new WeakMap();
/** Replaces a region only when its HTML changed, keeping what is being typed, the focus and the scroll. */
function put(el, html) {
  if (!el || last.get(el) === html) return; last.set(el, html);
  const typed = new Map($$('[data-keep]', el).map(input => [input.dataset.keep, [input.value, input === document.activeElement, input.selectionStart]])), openOnes = new Set($$('details[open]', el).map(item => item.dataset.key)), thread = $('.of-scroll', el), stuck = thread && thread.scrollHeight - thread.scrollTop - thread.clientHeight < 40, offset = thread?.scrollTop;
  el.innerHTML = html;
  for (const input of $$('[data-keep]', el)) { const before = typed.get(input.dataset.keep) || [ui.draft[input.dataset.keep]]; if (before[0] === undefined) continue; if (input.tagName !== 'SELECT' || [...input.options].some(option => option.value === before[0])) input.value = before[0]; if (before[1]) { input.focus(); if (before[2] != null && input.setSelectionRange) input.setSelectionRange(before[2], before[2]); } }
  for (const item of $$('details', el)) if (openOnes.has(item.dataset.key)) item.open = true;
  const scroll = $('.of-scroll', el); if (scroll) scroll.scrollTop = thread && !stuck ? offset : scroll.scrollHeight;
  paintPortraits(el);
}
function paint() {
  if (!ui.root || !office) return; const root = ui.root;
  put($('.of-top', root), topBar()); put($('.of-notes-bar', root), noteBar()); put($('.of-bottom', root), ui.replay ? replayBar() : sayBar()); put($('.of-empty-slot', root), office.bots.length || ui.replay ? '' : emptyOffice()); const flat = ui.view !== 'room' && !ui.replay && office.bots.length > 0; $('.of-flat', root).classList.toggle('hidden', !flat); $('.of-stage', root).classList.toggle('flat', flat); $('.of-stage', root).classList.toggle('plain', flat && ui.view === 'numbers'); if (flat) put($('.of-flat', root), ui.view === 'board' ? board(office, { faceOf, nameOf }) : ui.numbers);
  const asking = inbox().length, tabs = [['team', 'Team', office.bots.length], ['work', 'Work', office.jobs.filter(job => ['queued', 'running', 'waiting'].includes(job.status)).length], ['inbox', 'Needs you', asking], ['day', 'Today', '']];
  put($('.of-tabs', root), tabs.map(([id, label, count]) => `<button role="tab" data-act="tab" data-tab="${id}" aria-selected="${ui.tab === id && !ui.bot && !ui.job}" class="${ui.tab === id && !ui.bot && !ui.job ? 'on' : ''}">${label}${count ? `<em class="${id === 'inbox' ? 'hot' : ''}">${count}</em>` : ''}</button>`).join(''));
  put($('.of-body', root), ui.job ? jobPanel() : ui.bot && botOf(ui.bot) ? botPanel(botOf(ui.bot)) : { team: teamPanel, work: workPanel, inbox: inboxPanel, day: dayPanel }[ui.tab]());
}

function topBar() {
  const busy = office.bots.filter(bot => WORKING.has(office.presence[bot.id]?.state)).length, asking = inbox().length, rehearsal = office.mode === 'rehearsal', running = office.jobs.some(job => job.status === 'running');
  return `<div class="of-brand"><svg viewBox="0 0 512 512" aria-hidden="true"><path d="M80 384V177c0-16 19-24 30-13l174 174c12 12 12 31 0 43s-31 12-43 0L133 273v58z"/><path d="M432 384V177c0-16-19-24-30-13L282 284l40 40 57-57v64z"/></svg><span><b>Maverick HQ</b><small title="${esc(project.root)}">${esc(project.name)}</small></span></div>
    <div class="of-chips"><button class="of-chip mode ${rehearsal ? 'rehearsal' : 'real'}" data-act="mode" title="${rehearsal ? 'Simulated bots: no model runs and nothing is spent' : 'Bots call your AI tools'}"><i></i>${rehearsal ? 'Rehearsal' : 'Live'}</button>
      ${office.bots.length ? `<span class="of-chip"><b>${busy}</b> working</span>${asking ? `<button class="of-chip ask" data-act="tab" data-tab="inbox"><b>${asking}</b> need${asking === 1 ? 's' : ''} you</button>` : ''}<span class="of-chip quiet" title="Runs started today of the daily limit, and the cost providers reported${office.today.costUnknown ? '. Some runs did not report a cost, so the real total is higher.' : ''}">${office.today.jobs} of ${office.settings.dailyJobs} runs, ${money(office.today.cost)}${office.today.costUnknown ? '+' : ''}</span>` : ''}</div>
    ${office.bots.length ? `<div class="seg of-views" role="group" aria-label="View">${[['room', 'Room', 'office'], ['board', 'Board', 'kanban'], ['numbers', 'Numbers', 'runs']].map(([id, label, name]) => `<button data-act="view" data-view="${id}" class="${ui.view === id ? 'on' : ''}" aria-pressed="${ui.view === id}">${icon(name)}<span>${label}</span></button>`).join('')}</div>` : ''}
    <div class="of-actions">${office.bots.length ? `<button class="btn" data-act="find" aria-label="Search" title="Search (⌘K)">${icon('search')}</button>${running ? `<button class="btn" data-act="stop" aria-label="Stop all" title="Stop all">${icon('stop')}<span>Stop all</span></button>` : ''}<button class="btn" data-act="pause" aria-label="${office.paused ? 'Open the office' : 'Pause'}" title="${office.paused ? 'Open the office' : 'Pause'}">${icon(office.paused ? 'play' : 'pause')}<span>${office.paused ? 'Open the office' : 'Pause'}</span></button><button class="btn" data-act="meeting" aria-label="Call a meeting" title="Call a meeting">${icon('users')}<span>Meeting</span></button>` : ''}<button class="btn" data-act="alerts" aria-label="Alerts" title="Alerts">${icon('bell')}</button><button class="btn" data-act="engines" aria-label="AI engines" title="Which AI tools bots may use">${icon('bolt')}</button><button class="btn" data-act="settings" aria-label="Settings" title="Settings">${icon('gear')}</button><button class="btn primary" data-act="hire">${icon('plus')}<span>Hire</span></button></div>`;
}
function noteBar() {
  return `${!office.owner ? `<div class="of-note warn">${icon('alert')}Another process took over this office. Reload the page to go to it.</div>` : office.paused ? `<div class="of-note">${icon('pause')}<span><b>Paused.</b> ${esc(office.pauseReason || 'New jobs wait in the queue until you open the office.')}</span></div>` : office.notice ? `<div class="of-note warn">${icon('alert')}${esc(office.notice)}</div>` : Object.keys(office.held || {}).length ? `<div class="of-note warn">${icon('clock')}<span>${Object.entries(office.held).map(([engine, until]) => `<b>${esc(engine)}</b> reached its plan limit. Its bots go on at ${esc(clock(until))}.`).join(' ')}</span></div>` : office.problems.length ? `<div class="of-note warn">${icon('alert')}<span>Could not read ${esc(office.problems.join(' · '))}</span></div>` : ''}`;
}
function sayBar() {
  if (!office.bots.length) return '';
  const lead = office.bots.find(bot => bot.lead && bot.enabled) || office.bots.find(bot => bot.enabled), to = office.bots.find(bot => bot.id === ui.to && bot.enabled) || lead; ui.to = to?.id || '';
  const roles = new Set(office.bots.map(bot => bot.id)), ideas = office.jobs.length ? [] : office.catalog.ideas.map(idea => { const role = office.catalog.roles.find(item => item.id === idea.to), bot = office.bots.find(item => item.role === role.role); return bot && roles.has(bot.id) && { ...idea, bot }; }).filter(Boolean).slice(0, 3);
  return `${ui.arranging ? '<div class="of-hint">Drag a desk to a free spot. It is saved as you drop it.</div>' : ''}${ideas.length ? `<div class="of-ideas">${ideas.map(idea => `<button data-act="idea" data-bot="${esc(idea.bot.id)}" data-text="${esc(idea.text)}">${face(idea.bot.look, 22)}<span>${esc(idea.text)}</span></button>`).join('')}</div>` : ''}
    <div class="of-sayhead"><button class="of-missionbtn" data-act="missions">${icon('flow')}Missions</button>${ui.files.map((file, index) => `<span class="of-filechip">${icon('file')}${esc(file.name)}<button data-act="unattach" data-index="${index}" aria-label="Remove ${esc(file.name)}">${icon('x')}</button></span>`).join('')}</div><form class="of-say" data-form="say"><label class="of-to">${to ? face(to.look, 30) : ''}<span class="sr">Who does it</span><select data-change="to" aria-label="Who does it">${office.bots.map(bot => `<option value="${esc(bot.id)}" ${bot === to ? 'selected' : ''} ${bot.enabled ? '' : 'disabled'}>${esc(bot.name)}${bot.lead ? ' (lead)' : ''}</option>`).join('')}</select></label><textarea data-keep="say" data-say rows="1" maxlength="12000" placeholder="${to?.lead ? `Give ${esc(to.name)} a goal for the team…` : `Ask ${esc(to?.name || 'a bot')} for something…`}" aria-label="What should be done"></textarea><button type="button" class="icon-btn" data-act="attach" title="Attach files" aria-label="Attach files">${icon('clip')}</button><button type="button" class="icon-btn" data-act="later" title="Keep for later, in the backlog" aria-label="Keep for later, in the backlog">${icon('list')}</button><button class="btn primary" type="submit" aria-label="Send">${icon('send')}</button></form>`;
}
function emptyOffice() {
  return `<div class="of-welcome"><h1>Build your team</h1><p>Hire bots, give them a goal and watch them work side by side. Each bot is a file in your project: you choose its AI, its instructions and what it may touch.</p>
    <div class="of-teams">${office.catalog.teams.slice(0, 3).map(team => `<button data-act="team" data-team="${esc(team.id)}"><span class="faces">${team.roles.slice(0, 6).map(id => face(office.catalog.roles.find(role => role.id === id).look, 40)).join('')}</span><b>${esc(team.name)}</b><small>${esc(team.tagline)}</small><em>Hire ${plural(team.roles.length, 'bot')}</em></button>`).join('')}</div>
    <button class="btn ghost" data-act="hire">Or choose bots one by one</button></div>`;
}

const empty = (text, button = '') => `<div class="of-none"><p>${text}</p>${button}</div>`;
function teamPanel() {
  const rooms = new Map(); for (const bot of office.bots) rooms.set(bot.room, [...(rooms.get(bot.room) || []), bot]);
  if (!office.bots.length) return empty('Nobody works here yet.', `<button class="btn primary" data-act="hire">${icon('plus')}Hire a bot</button>`);
  return [...rooms].map(([room, bots]) => `<h4>${esc(room)}</h4>${bots.map(bot => { const info = office.presence[bot.id] || { state: 'idle' }, state = STATES[info.state] || STATES.idle; return `<button class="of-bot" data-act="bot" data-id="${esc(bot.id)}">${faceOf(bot.id, 42, moodOf(info.state))}<span><b>${esc(bot.name)}${bot.lead ? '<i>lead</i>' : ''}</b><small>${esc(bot.role)}</small></span><span class="of-state" style="--c:${state.color}">${esc(state.label)}</span></button>`; }).join('')}`).join('');
}
const jobRow = job => { const [tone, label] = JOB[job.status]; return `<button class="of-job" data-act="job" data-id="${esc(job.id)}">${job.status === 'running' ? '<span class="spin"></span>' : `<span class="dot ${tone}"></span>`}<span><b>${esc(job.title)}</b><small>${esc(job.kind === 'meeting' ? `${job.participants.map(nameOf).join(', ')}` : nameOf(job.agent))} · ${esc(label.toLowerCase())} · ${esc(timeAgo(job.endedAt || job.createdAt))}${job.branch?.fileCount ? ` · ${plural(job.branch.fileCount, 'file')}` : ''}</small></span></button>`; };
function workPanel() {
  if (!office.jobs.length) return empty('No jobs yet. Write one in the bar under the room.');
  const ids = new Set(office.jobs.map(job => job.id)), top = office.jobs.filter(job => !job.parent || !ids.has(job.parent)), tree = job => `${jobRow(job)}${(() => { const inner = office.jobs.filter(item => item.parent === job.id).reverse(); return inner.length ? `<div class="of-inner">${inner.map(tree).join('')}</div>` : ''; })()}`;
  const live = top.filter(job => ['queued', 'running', 'waiting', 'needs-you'].includes(job.status)), later = top.filter(job => job.status === 'backlog'), rest = top.filter(job => !live.includes(job) && !later.includes(job)).slice(0, 60);
  return `${live.length ? `<h4>Open</h4>${live.map(tree).join('')}` : ''}${later.length ? `<h4>Backlog</h4>${later.map(tree).join('')}` : ''}${rest.length ? `<h4>Finished</h4>${rest.map(tree).join('')}` : ''}`;
}
function inboxPanel() {
  const items = inbox(); if (!items.length) return empty('Nothing needs you. When a bot has a question, wants an approval or gets stuck, it comes to your desk.');
  return items.map(job => `<article class="of-ask ${job.status === 'failed' ? 'bad' : ''}"><header>${faceOf(job.agent, 34, job.status === 'failed' ? 'error' : 'calm')}<span><b>${esc(nameOf(job.agent))}</b><small>${esc(job.title)}</small></span></header><p>${esc(job.status === 'failed' ? job.error : job.ask?.text)}</p><footer>${job.status === 'failed' ? `<button class="btn sm" data-act="retry" data-id="${esc(job.id)}">${icon('refresh')}Try again</button><button class="btn sm ghost" data-act="seen" data-id="${esc(job.id)}">Dismiss</button>` : job.ask?.kind === 'approve' ? `<button class="btn sm ok" data-act="decide" data-id="${esc(job.id)}" data-yes="1">${icon('check')}Approve</button><button class="btn sm" data-act="decide" data-id="${esc(job.id)}">Decline</button><button class="btn sm ghost" data-act="job" data-id="${esc(job.id)}">Read it</button>` : `<button class="btn sm primary" data-act="job" data-id="${esc(job.id)}">Answer</button>`}</footer></article>`).join('');
}
const FEED = { assigned: (e, n) => (e.routine ? `${n}'s routine started` : `You gave ${n} a job`), started: (_e, n) => `${n} started`, delegated: (e, n) => `${n} handed work to ${esc(nameOf(e.to))}`, returned: (e, n) => `${n} reported back to ${esc(nameOf(e.to))}`, review: (e, n) => `${n} asked ${esc(nameOf(e.to))} for a review`, done: (_e, n) => `${n} finished`, failed: (_e, n) => `${n} got stuck`, asks: (_e, n) => `${n} needs you`, hired: (_e, n) => `${n} joined the team`, left: e => `${esc(e.title)} left the office`, meeting: (_e, n) => `${n} called a meeting`, said: (_e, n) => `${n} spoke`, applied: (_e, n) => `You applied ${n}'s change`, undone: (_e, n) => `You took back ${n}'s change`, 'pull-request': (_e, n) => `You opened a pull request with ${n}'s change`, held: (_e, n) => `${n} waits: its AI reached the plan limit` };
const TONE = { done: 'ok', applied: 'ok', failed: 'bad', asks: 'warn', delegated: 'accent', review: 'info', returned: 'ok' };
function dayPanel() {
  const feed = [...office.feed].filter(event => event.type !== 'started').reverse().slice(0, 60);
  const since = ui.since, fresh = office.jobs.filter(job => since && job.endedAt > since && !job.parent), ok = fresh.filter(job => job.status === 'done'), stuck = fresh.filter(job => job.status === 'failed');
  return `${fresh.length ? `<section class="of-digest"><h4>Since your last visit</h4><p>${[ok.length && `${plural(ok.length, 'job')} finished`, stuck.length && `${stuck.length} got stuck`, inbox().length && `${inbox().length} ${inbox().length === 1 ? 'needs' : 'need'} you`].filter(Boolean).join(', ')}.</p>${fresh.slice(0, 5).map(jobRow).join('')}</section>` : ''}<div class="of-replay-call"><label>Replay a day<select data-keep="day" class="select" id="of-day">${office.replayDays.map(day => `<option>${esc(day)}</option>`).join('')}</select></label><button class="btn sm" data-act="replay" ${office.replayDays.length ? '' : 'disabled'}>${icon('play')}Play</button></div>
    ${feed.length ? `<div class="feed of-feed">${feed.map(event => `<div class="feed-item"><span class="dot ${TONE[event.type] || ''}"></span><div><p><b>${(FEED[event.type] || (() => esc(event.type)))(event, esc(nameOf(event.bot)))}</b>${event.title && !['left', 'hired'].includes(event.type) ? ` ${event.job ? `<button class="of-link" data-act="job" data-id="${esc(event.job)}">${esc(event.title)}</button>` : esc(event.title)}` : ''}</p><small>${esc(clock(event.at))}</small></div></div>`).join('')}</div>` : empty('What happens in the office today shows up here.')}`;
}
const back = `<button class="btn ghost sm of-back" data-act="back">${icon('chev')}Back</button>`;
function botPanel(bot) {
  const info = office.presence[bot.id] || { state: 'idle' }, state = STATES[info.state] || STATES.idle, jobs = office.jobs.filter(job => job.agent === bot.id).slice(0, 12);
  return `${back}<div class="of-hero" style="--bot:${esc(bot.look.shirt)}">${face(bot.look, 104, `data-full data-mood="${moodOf(info.state)}"`)}<div><h2>${esc(bot.name)}</h2><p>${esc(bot.role)}</p><span class="of-state" style="--c:${state.color}">${esc(state.label)}</span></div></div>
    ${info.activity ? `<p class="of-now">${info.job ? `<button class="of-link" data-act="job" data-id="${esc(info.job)}">${esc(info.activity)}</button>` : esc(info.activity)}</p>` : ''}
    <div class="of-row"><button class="btn sm primary" data-act="ask-bot" data-id="${esc(bot.id)}" ${bot.enabled ? '' : 'disabled'}>${icon('send')}Give a job</button><button class="btn sm" data-act="edit" data-id="${esc(bot.id)}">${icon('gear')}Configure</button><button class="btn sm ghost" data-act="duty" data-id="${esc(bot.id)}">${bot.enabled ? 'Send off duty' : 'Bring back'}</button></div>
    <dl class="of-facts"><dt>Engine</dt><dd>${esc(bot.provider || 'Repository default')}${bot.model ? ` · ${esc(bot.model)}` : ''}${bot.effort ? ` · ${esc(bot.effort)}` : ''}</dd><dt>Access</dt><dd>${esc(accessOf(bot))}</dd>${bot.reviewer ? `<dt>Reviewed by</dt><dd>${esc(nameOf(bot.reviewer))}</dd>` : ''}${bot.routines.length ? `<dt>Routines</dt><dd>${bot.routines.map(routine => `${esc(routine.title)} (${bot.waiting.includes(routine.id) ? `waiting for you` : routine.enabled ? `every ${routine.every === 'commit' ? 'new commit' : esc(routine.every)}${['hour', 'commit'].includes(routine.every) ? '' : ` at ${esc(routine.at)}`}` : 'off'})`).join('<br>')}${bot.waiting.length ? `<p class="of-dim">A routine that came with the project, or changed there, runs here only after you allow it.</p><button class="btn sm" data-act="arm" data-id="${esc(bot.id)}">Allow on this machine</button>` : ''}</dd>` : ''}${bot.skills.length ? `<dt>Skills</dt><dd>${bot.skills.map(esc).join(', ')}</dd>` : ''}${bot.dailyRuns ? `<dt>Limit</dt><dd>${bot.dailyRuns} runs a day</dd>` : ''}<dt>File</dt><dd><code>.maverick/office/bots/${esc(bot.id)}.md</code></dd></dl>
    <h4>Notes it keeps</h4>${ui.notes?.length ? `<ul class="of-notes">${ui.notes.map(note => `<li><span>${esc(note.text)}</span><button class="icon-btn" data-act="forget" data-id="${esc(bot.id)}" data-note="${esc(note.id)}" aria-label="Forget this note">${icon('x')}</button></li>`).join('')}</ul>` : '<p class="of-dim">Nothing yet. Bots write down lasting facts they learn, and you can add your own.</p>'}
    <form class="of-note-add" data-form="note" data-id="${esc(bot.id)}"><input data-keep="note-${esc(bot.id)}" name="text" maxlength="300" placeholder="Something ${esc(bot.name)} should always know" aria-label="New note"><button class="btn sm">Add</button></form>
    <h4>Jobs</h4>${jobs.map(jobRow).join('') || '<p class="of-dim">No jobs yet.</p>'}`;
}

const line = event => (event.type === 'tool' ? `<div class="tool">→ ${esc(event.name)}${event.detail ? ` <span class="dim">${esc(event.detail)}</span>` : ''}</div>` : event.type === 'text' ? `<div>${esc(event.text.replace(/```office[\s\S]*$/, '').trim().slice(0, 600))}</div>` : event.type === 'error' ? `<div class="bad">! ${esc(event.message)}</div>` : '');
function jobPanel() {
  const job = ui.detail; if (!job || job.id !== ui.job) return `${back}<div class="skeleton" style="height:220px"></div>`;
  const [tone, label] = JOB[job.status], open = ['queued', 'running', 'waiting', 'needs-you'].includes(job.status), people = job.kind === 'meeting' ? job.participants : [job.agent], parent = job.parent && office.jobs.find(item => item.id === job.parent);
  if (job.status === 'backlog') return `${back}<div class="of-jobhead"><h2>${esc(job.title)}</h2><div class="chip-row">${pill('Backlog')}${job.source ? `<a class="pill info" href="${esc(job.source.url)}" target="_blank" rel="noreferrer">#${job.source.number} on GitHub</a>` : ''}</div></div>
    <form class="of-plan" data-form="plan" data-id="${esc(job.id)}"><label>Who does it<select class="select" name="agent" data-keep="plan-agent-${esc(job.id)}">${office.bots.map(bot => `<option value="${esc(bot.id)}" ${bot.id === job.agent ? 'selected' : ''} ${bot.enabled ? '' : 'disabled'}>${esc(bot.name)}, ${esc(bot.role)}</option>`).join('')}</select></label><label>What to do<textarea name="text" data-keep="plan-${esc(job.id)}" rows="12" maxlength="12000">${esc(job.thread[0].text)}</textarea></label><div class="of-row"><button class="btn primary" name="go" value="start">${icon('play')}Start now</button><button class="btn" name="go" value="save">Save</button><button type="button" class="btn ghost" data-act="drop" data-id="${esc(job.id)}">Delete</button></div></form>`;
  const change = job.branch && job.branch.state !== 'discarded' ? job.branch : null, files = change?.files.length || 0, canUndo = change?.applied?.to, still = job.status === 'running' ? 'disabled' : '';
  const branch = change ? `<section class="of-change"><header>${icon('branch')}<span><b>${files ? `${plural(files, 'file')} changed` : canUndo ? `Applied ${plural(change.applied.files, 'file')} to your project` : 'No files changed'}</b><small class="mono">${esc(change.name)}</small></span>${files ? `<em><i>+${change.added}</i> <u>−${change.deleted}</u></em>` : ''}</header>
      ${job.checks?.length ? `<ul class="of-checks">${job.checks.map(check => `<li class="${check.status}">${icon(check.status === 'pass' ? 'check' : check.status === 'fail' ? 'x' : 'alert')}<code>${esc(check.command)}</code><small>${check.status === 'before' ? 'failed before this change too' : `${(check.ms / 1000).toFixed(1)}s`}</small>${check.output ? `<details data-key="out-${esc(check.command)}"><summary>Output</summary><pre>${esc(check.output)}</pre></details>` : ''}</li>`).join('')}</ul>` : ''}
      ${files ? `<ul>${change.files.slice(0, 12).map(file => `<li><span class="mono">${esc(file.path)}</span><em><i>+${file.added}</i> <u>−${file.deleted}</u></em></li>`).join('')}${files > 12 ? `<li>and ${files - 12} more</li>` : ''}</ul>` : ''}${job.reviewed === 'approved' ? `<p class="of-dim">${icon('check')}Approved by its reviewer</p>` : job.reviewed === 'skipped' ? '<p class="of-dim">The review did not finish, so nobody checked this.</p>' : ''}${job.pullRequest ? `<p class="of-dim">${icon('pr')}${job.pullRequest.url ? `<a href="${esc(job.pullRequest.url)}" target="_blank" rel="noreferrer">${job.pullRequest.opened ? `Pull request${job.pullRequest.number ? ` #${job.pullRequest.number}` : ''}` : 'Open the pull request on its page'}</a>` : 'The branch is pushed.'}${job.pullRequest.opened ? '' : ` ${esc(job.pullRequest.reason || '')}`}</p>` : ''}
      <footer>${files ? `<button class="btn sm primary" data-act="read" data-id="${esc(job.id)}">Read and comment</button><button class="btn sm" data-act="apply" data-id="${esc(job.id)}" ${still}>Apply</button><button class="btn sm" data-act="pr" data-id="${esc(job.id)}" ${still}>${icon('pr')}Pull request</button>${change.turns?.length ? `<button class="btn sm ghost" data-act="rewind" data-id="${esc(job.id)}" ${still}>Drop the last round</button>` : ''}<button class="btn sm ghost" data-act="copy" data-text="git merge ${esc(change.name)}">Copy merge command</button>` : ''}${canUndo ? `<button class="btn sm" data-act="undo" data-id="${esc(job.id)}" ${still}>${icon('undo')}Undo in my project</button>` : ''}${files ? `<button class="btn sm ghost" data-act="discard" data-id="${esc(job.id)}" ${open && job.status !== 'needs-you' ? 'disabled' : ''}>Discard</button>` : ''}</footer></section>` : '';
  return `${parent ? `<button class="btn ghost sm of-back" data-act="job" data-id="${esc(parent.id)}">${icon('chev')}${esc(parent.title.slice(0, 40))}</button>` : back}
    <div class="of-jobhead"><div class="of-people">${people.map(id => faceOf(id, 32)).join('')}</div><h2>${esc(job.title)}</h2><div class="chip-row">${pill(label, tone)}${job.kind !== 'job' ? pill(job.kind) : ''}${job.mode === 'rehearsal' ? pill('rehearsal') : ''}${job.cost ? pill(money(job.cost)) : ''}${job.tokens ? pill(`${Math.round(job.tokens / 1000)}k tokens`) : ''}${checksPill(job.checks)}${job.source ? `<a class="pill info" href="${esc(job.source.url)}" target="_blank" rel="noreferrer">#${job.source.number}</a>` : ''}</div>${job.hold ? `<p class="of-dim">${icon('clock')}${esc(holdText(job, nameOf))}</p>` : ''}</div>
    ${job.status === 'failed' || (job.status === 'cancelled' && job.error) ? `<div class="banner" style="margin:0 0 12px">${icon('alert')}${esc(job.error)}</div>` : ''}
    <div class="of-thread">${job.thread.map(message => `<article class="${message.from === 'you' ? 'you' : ''}">${faceOf(message.from, 26)}<div><header><b>${esc(nameOf(message.from))}</b><small>${esc(clock(message.at))}</small>${message.minutes ? pill('minutes', 'accent') : ''}</header>${message.from === 'office' && message.text.length > 260 ? `<details class="of-long" data-key="m-${esc(message.at)}"><summary>${esc(message.text.split('\n')[0].slice(0, 160))}</summary><div class="md">${markdown(message.text.split('\n').slice(1).join('\n'))}</div></details>` : `<div class="md">${markdown(message.text)}</div>`}${message.files?.length ? `<div class="of-files">${message.files.map(file => { const at = `/api/office/file?id=${encodeURIComponent(job.id)}&name=${encodeURIComponent(file.name)}`; return /\.(png|jpe?g|gif|webp)$/i.test(file.name) ? `<a href="${at}" target="_blank"><img src="${at}" alt="${esc(file.name)}" loading="lazy"></a>` : `<a class="of-filechip" href="${at}">${icon('file')}${esc(file.name)}</a>`; }).join('')}</div>` : ''}</div></article>`).join('')}</div>
    ${job.status === 'running' ? `<div class="term of-live of-scroll" aria-live="off">${job.events.slice(-120).map(line).join('') || '<span class="dim">Starting…</span>'}<span class="caret"></span></div>` : ''}
    ${job.status === 'queued' && job.after.length ? `<p class="of-dim">Waits for ${job.after.map(id => `<button class="of-link" data-act="job" data-id="${esc(id)}">${esc(office.jobs.find(item => item.id === id)?.title || id)}</button>`).join(', ')}</p>` : ''}
    ${job.ask ? `<div class="of-ask"><p>${esc(job.ask.questions?.length > 1 ? '' : job.ask.text)}</p>${job.ask.questions?.length > 1 ? `<ol>${job.ask.questions.map(question => `<li>${esc(question)}</li>`).join('')}</ol>` : ''}${job.ask.kind === 'approve' ? `<footer><button class="btn sm ok" data-act="decide" data-id="${esc(job.id)}" data-yes="1">${icon('check')}Approve</button><button class="btn sm" data-act="decide" data-id="${esc(job.id)}">Decline</button></footer>` : ''}</div>` : ''}
    ${branch}
    ${job.proposals?.length ? `<section class="of-proposals"><h4>Suggested next</h4>${job.proposals.map((item, index) => `<div>${faceOf(item.to, 28)}<span><b>${esc(item.title)}</b><small>${esc(nameOf(item.to))}</small></span>${item.job ? `<button class="btn sm ghost" data-act="job" data-id="${esc(item.job)}">Open</button>` : `<button class="btn sm" data-act="accept" data-id="${esc(job.id)}" data-index="${index}">Start</button>`}</div>`).join('')}</section>` : ''}
    ${job.children.length ? `<h4>Handed over</h4>${job.children.map(jobRow).join('')}` : ''}
    ${job.kind === 'job' && job.ask?.kind !== 'approve' ? `<form class="of-reply" data-form="reply" data-id="${esc(job.id)}"><textarea data-keep="reply-${esc(job.id)}" name="text" rows="2" maxlength="12000" placeholder="${job.ask ? 'Your answer' : open ? 'Add something. It is read when the current step ends.' : `Ask ${esc(nameOf(job.agent))} to go on`}" aria-label="Reply"></textarea><button class="btn sm primary">Send</button></form>` : ''}
    <div class="of-row">${open ? `<button class="btn sm ghost" data-act="cancel" data-id="${esc(job.id)}">${icon('stop')}Cancel this job</button>` : ['failed', 'cancelled'].includes(job.status) ? `<button class="btn sm" data-act="retry" data-id="${esc(job.id)}">${icon('refresh')}Try again</button>` : ''}</div>
    ${job.status !== 'running' && job.kind === 'job' ? `<button class="btn sm ghost" data-act="keep-mission" data-id="${esc(job.id)}">${icon('flow')}Save as a mission</button>` : ''}${job.runs.length ? `<details class="of-runs" data-key="runs"><summary>Step by step</summary>${job.runs.map((run, index) => `<button class="of-link" data-act="run" data-id="${esc(job.id)}" data-index="${index}">Run ${index + 1}, ${esc(clock(run.at))}, ${Math.round((run.durationMs || 0) / 1000)}s</button>`).join('')}</details>` : ''}`;
}

/* ── Replay ──────────────────────────────────────────────────────── */
async function startReplay(day) {
  const { events } = await api(`/api/office/replay?day=${encodeURIComponent(day)}`); if (!events.length) return toast('Nothing was recorded that day', 'warn');
  // Quiet stretches are shortened to two seconds so a whole day is watchable.
  let at = 0, before = null; const timeline = events.map(event => { const time = new Date(event.at).getTime(); if (before !== null) at += Math.min(2000, Math.max(0, time - before)); before = time; return { at, event }; });
  ui.replay = { day, timeline, length: at || 1, now: 0, index: 0, speed: 1, playing: true, presence: {}, timer: null, last: Date.now() }; scene?.update({ presence: {} });
  ui.replay.timer = setInterval(tickReplay, 60); return paint();
}
function tickReplay() {
  const replay = ui.replay; if (!replay) return; const now = Date.now(), passed = now - replay.last; replay.last = now; if (!replay.playing) return;
  replay.now = Math.min(replay.length, replay.now + passed * replay.speed);
  while (replay.index < replay.timeline.length && replay.timeline[replay.index].at <= replay.now) { const { event } = replay.timeline[replay.index++]; if (event.type === 'presence') { replay.presence = { ...replay.presence, [event.bot]: { state: event.state, activity: event.activity, speaking: event.speaking, since: event.at, job: 'replay' } }; scene?.update({ presence: replay.presence }); } else scene?.event(event); replay.clock = event.at; }
  const bar = $('#of-seek', ui.root || document); if (bar) { bar.value = Math.round(replay.now / replay.length * 1000); $('#of-time').textContent = clock(replay.clock); } if (replay.now >= replay.length && replay.playing) { replay.playing = false; paint(); }
}
function seekReplay(share) { const replay = ui.replay; replay.now = share * replay.length; replay.index = 0; replay.presence = {}; while (replay.index < replay.timeline.length && replay.timeline[replay.index].at <= replay.now) { const { event } = replay.timeline[replay.index++]; replay.clock = event.at; if (event.type === 'presence') replay.presence[event.bot] = { state: event.state, activity: event.activity, speaking: event.speaking, since: event.at, job: 'replay' }; } scene?.update({ presence: { ...replay.presence } }); }
function stopReplay() { if (ui.replay) clearInterval(ui.replay.timer); ui.replay = null; }
const replayBar = () => `<div class="of-player"><button class="icon-btn" data-act="replay-toggle" aria-label="${ui.replay.playing ? 'Pause' : 'Play'}">${icon(ui.replay.playing ? 'pause' : 'play')}</button><b>${esc(ui.replay.day)}</b><span id="of-time" class="mono">${esc(clock(ui.replay.clock))}</span><input type="range" id="of-seek" min="0" max="1000" value="${Math.round(ui.replay.now / ui.replay.length * 1000)}" data-input="seek" aria-label="Position in the day"><div class="seg">${[1, 4, 12].map(speed => `<button data-act="speed" data-speed="${speed}" class="${ui.replay.speed === speed ? 'on' : ''}">${speed}x</button>`).join('')}</div><button class="btn sm" data-act="replay-stop">Back to now</button></div>`;

/* ── Actions ─────────────────────────────────────────────────────── */
async function send(path, body, done) { try { const result = await api(`/api/office/${path}`, body); if (done) toast(done); return result; } catch (error) { toast(error.message, 'bad'); return null; } }
/** Reads files to attach. They stay in the page until the message is sent. */
async function addFiles(list) {
  for (const file of [...list].slice(0, 6 - ui.files.length)) { if (file.size > 5 * 1024 * 1024) { toast(`${file.name} is larger than 5 MB`, 'warn'); continue; } const data = await new Promise((done, failed) => { const reader = new window.FileReader(); reader.onload = () => done(String(reader.result).split(',')[1] || ''); reader.onerror = failed; reader.readAsDataURL(file); }); ui.files.push({ name: file.name || `pasted-${ui.files.length + 1}.png`, data }); } paint();
}
function wireDrop(root) { const has = event => [...(event.dataTransfer?.types || [])].includes('Files'), stage = $('.of-stage', root); stage.addEventListener('dragover', event => { if (has(event)) event.preventDefault(); }); stage.addEventListener('drop', event => { if (has(event)) { event.preventDefault(); addFiles(event.dataTransfer.files); } }); }
document.addEventListener('paste', event => { if (event.target.closest?.('.of-say') && event.clipboardData?.files.length) { event.preventDefault(); addFiles(event.clipboardData.files); } });
async function submit(form, { later = false, go = '' } = {}) {
  if (form.dataset.form === 'plan') { const { id } = form.dataset, saved = await send('job/edit', { id, text: form.text.value, agent: form.agent.value }); if (!saved) return; delete ui.draft[`plan-${id}`]; delete ui.draft[`plan-agent-${id}`]; if (go === 'save') toast('Saved'); else await send('job/start', { id }); return; }
  const field = $('textarea, input', form), text = field.value.trim(); if (!text) return field.focus();
  const button = $('button:not([type=button])', form); button.disabled = true;
  const sent = form.dataset.form === 'say' ? await send('job', { agent: ui.to || undefined, text, later, ...(ui.files.length && { files: ui.files }) }) : form.dataset.form === 'reply' ? await send('job/reply', { id: form.dataset.id, text }) : await send('note', { id: form.dataset.id, text });
  button.disabled = false; if (!sent) return undefined;
  delete ui.draft[field.dataset.keep];
  const now = $(`[data-keep="${field.dataset.keep}"]`, ui.root || document); if (now) { now.value = ''; now.style.height = ''; now.focus(); }
  if (form.dataset.form === 'say') { ui.files = []; if (later) { toast('In the backlog'); paint(); } else open({ job: sent.id }); } else if (form.dataset.form === 'note') loadNotes(form.dataset.id); return undefined;
}
document.addEventListener('submit', event => { const form = event.target.closest?.('.office [data-form]'); if (form) { event.preventDefault(); submit(form, { go: event.submitter?.value }); } });
document.addEventListener('keydown', event => { const field = event.target.closest?.('.office textarea'); if (field && !field.closest('.of-plan') && event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); field.form.requestSubmit(); } if (event.key === 'Escape' && ui.root && !document.querySelector('.overlay') && (ui.bot || ui.job)) { if (event.target.matches?.('input, textarea') && event.target.value) event.target.blur(); else open({}); } });
document.addEventListener('keydown', event => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && ui.root) { event.preventDefault(); actions.find(); } });
document.addEventListener('input', event => { if (event.target.dataset?.keep && event.target.closest('.office')) ui.draft[event.target.dataset.keep] = event.target.value; if (event.target.matches?.('[data-say]')) { event.target.style.height = 'auto'; event.target.style.height = `${Math.min(140, event.target.scrollHeight)}px`; } });

async function goLive() {
  if (office.mode === 'live') { if (await dialog({ title: 'Switch to rehearsal?', text: 'New jobs will be simulated: no model runs, nothing is spent and no file changes. Jobs already running finish normally.', confirm: 'Rehearse' })) { await send('settings', { mode: 'rehearsal' }); await refresh(); } return; }
  if (!office.ready) { if (await dialog({ title: 'Connect an AI first', text: 'Bots work through an AI tool installed on this machine, such as Claude Code, Codex or Gemini CLI. Choose which ones they may use in this project, then go live.', confirm: 'Choose an AI' })) engines(); return; }
  if (await dialog({ title: 'Go live?', text: `New jobs will call your AI tools and use your plan or credits, up to ${office.settings.dailyJobs} runs a day and ${office.settings.concurrency} at a time. Change the limits in the office settings.`, confirm: 'Go live' })) { await send('settings', { mode: 'live' }); await refresh(); }
}
async function showNumbers() { ui.numbers ||= '<div class="of-loading"><span class="spin"></span></div>'; paint(); try { ui.numbers = await numbers(ui.span, faceOf); } catch (error) { ui.numbers = `<div class="of-none"><p>${esc(error.message)}</p></div>`; } paint(); }
const COMMANDS = () => [['office', 'Show the room', () => actions.view({ dataset: { view: 'room' } })], ['kanban', 'Show the board', () => actions.view({ dataset: { view: 'board' } })], ['runs', 'Show the numbers', () => actions.view({ dataset: { view: 'numbers' } })], ['plus', 'Hire a bot', hire], ['flow', 'Start a mission', missions], ['users', 'Call a meeting', meetingForm], ['list', 'Add an idea to the backlog', newIdea], ['pr', 'Bring issues from GitHub', bringIssues], ['bolt', 'Choose AI engines', engines], ['bell', 'Set up alerts', alerts], ['external', 'Share the team, or bring one', share], ['camera', 'Take a photo or a video', () => photoBooth(scene)], ['gear', 'Open settings', officeSettings]].map(([name, title, run]) => ({ icon: name, title, run }));
export const actions = {
  view: el => { ui.view = el.dataset.view; if (ui.view === 'numbers') showNumbers(); else paint(); }, span: el => { ui.span = Number(el.dataset.span); showNumbers(); },
  find: () => finder(COMMANDS()), missions: () => missions(), alerts: () => alerts(), issues: () => bringIssues(), 'idea-new': () => newIdea(), share: () => share(),
  attach: () => { const input = document.createElement('input'); input.type = 'file'; input.multiple = true; input.addEventListener('change', () => addFiles(input.files)); input.click(); }, unattach: el => { ui.files.splice(Number(el.dataset.index), 1); paint(); }, later: el => submit(el.closest('form'), { later: true }),
  start: async el => { await send('job/start', { id: el.dataset.id }); }, drop: async el => { if (await dialog({ title: 'Delete this from the backlog?', text: 'It is gone for good. If it came from an issue, the issue stays on GitHub.', confirm: 'Delete', tone: 'bad' })) send('job/drop', { id: el.dataset.id }); },
  read: el => { const job = office.jobs.find(item => item.id === el.dataset.id); changeView(job.id, { sheet, name: nameOf(job.agent), sent: async text => { const ok = await send('job/reply', { id: job.id, text }, 'Comments sent'); if (!ok) throw new Error('not sent'); } }).catch(error => toast(error.message, 'bad')); },
  pr: () => pullRequest(ui.detail), run: el => runView(el.dataset.id, el.dataset.index), 'keep-mission': () => editMission({ title: ui.detail.title, text: ui.detail.thread[0].text, to: ui.detail.agent }),
  undo: async el => { if (await dialog({ title: 'Take this change out of your project?', text: 'The files go back to how they were before you applied it. The work stays on its branch. If you edited those lines since, nothing is undone.', confirm: 'Undo' })) send('job/undo', { id: el.dataset.id }, 'Taken back'); },
  rewind: async el => { if (await dialog({ title: 'Drop the last round?', text: 'The branch goes back to how it was before the last run. What that run changed is lost.', confirm: 'Drop it', tone: 'bad' })) send('job/rewind', { id: el.dataset.id }, 'Back to the round before'); },
  tab: el => open({ tab: el.dataset.tab }), back: () => open({}), bot: el => open({ bot: el.dataset.id }), job: el => open({ job: el.dataset.id }),
  to: el => { ui.to = el.value; paint(); }, idea: el => { ui.to = el.dataset.bot; paint(); const field = $('[data-say]'); field.value = el.dataset.text; field.focus(); },
  'ask-bot': el => { ui.to = el.dataset.id; paint(); $('[data-say]')?.focus(); },
  hire: () => hire(), edit: el => editBot(botOf(el.dataset.id)), meeting: () => meetingForm(), settings: () => officeSettings(), engines: () => engines(), legend: () => legend(), photo: () => photoBooth(scene),
  team: async el => { el.disabled = true; const hired = await send('team', { team: el.dataset.team }, 'Your team is here'); if (!hired) el.disabled = false; await refresh(); },
  zoom: el => scene?.zoom(Number(el.dataset.by)), fit: () => scene?.fit(), arrange: el => { ui.arranging = !ui.arranging; scene?.arrange(ui.arranging); el.setAttribute('aria-pressed', ui.arranging); el.classList.toggle('on', ui.arranging); paint(); },
  mode: () => goLive(), pause: async () => { await send('pause', { paused: !office.paused }); }, stop: async () => { await send('stop', {}, 'Everything stopped. The jobs are back in the queue.'); },
  duty: async el => { const bot = botOf(el.dataset.id); await send('bot', { id: bot.id, enabled: !bot.enabled }); await refresh(); }, forget: async el => { await send('note/remove', { id: el.dataset.id, note: el.dataset.note }); loadNotes(el.dataset.id); },
  arm: async el => { const bot = botOf(el.dataset.id); await send('bot', { id: bot.id, routines: bot.routines }, 'Routines are on'); await refresh(); },
  decide: async el => { await send('job/decide', { id: el.dataset.id, approve: Boolean(el.dataset.yes) }, el.dataset.yes ? 'Approved' : 'Declined'); }, retry: async el => { await send('job/retry', { id: el.dataset.id }); }, seen: async el => { await send('job/seen', { id: el.dataset.id }); },
  cancel: async el => { if (await dialog({ title: 'Cancel this job?', text: 'It stops now, and so do the jobs it handed over. Files already changed on its branch are kept.', confirm: 'Cancel the job', tone: 'bad' })) send('job/cancel', { id: el.dataset.id }); },
  apply: async el => { if (await dialog({ title: 'Apply this change?', text: 'The files go into your project folder as uncommitted changes, so you can read, test and commit them yourself. If anything conflicts, nothing is applied.', confirm: 'Apply' })) send('job/apply', { id: el.dataset.id }, 'Applied to your project'); },
  discard: async el => { if (await dialog({ title: 'Discard this change?', text: 'The branch is deleted and its work is lost.', confirm: 'Discard', tone: 'bad' })) send('job/discard', { id: el.dataset.id }, 'Discarded'); },
  accept: async el => { await send('job/accept', { id: el.dataset.id, index: Number(el.dataset.index) }, 'Job started'); loadJob(ui.job); }, copy: el => copy(el.dataset.text),
  replay: () => { const day = $('#of-day')?.value; if (day) startReplay(day).catch(error => toast(error.message, 'bad')); }, 'replay-toggle': () => { const replay = ui.replay; if (replay.now >= replay.length) seekReplay(0); replay.playing = !replay.playing; paint(); }, 'replay-stop': () => { stopReplay(); syncScene(); paint(); }, speed: el => { ui.replay.speed = Number(el.dataset.speed); paint(); }, seek: el => seekReplay(Number(el.value) / 1000)
};
