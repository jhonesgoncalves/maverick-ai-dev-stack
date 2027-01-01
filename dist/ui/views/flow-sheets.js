import { $, $$, api, esc, icon, toast } from '../lib.js';
import { closing, problem, sheet } from './office-forms.js';
import { scheduleFields, showNext, read, write } from '../flow/inspector.js';

// The dialogs around flows: connecting a service and making a routine in one go.

const TINT = { slack: '#E3B7F2', discord: '#B9C2FB', teams: '#C9C6F7', telegram: '#AEE0F8', ntfy: '#B8E8D8', email: '#F9D1B4', github: '#D8D3CB', gitlab: '#FFC79E', linear: '#C5C8F8', jira: '#B4D2FB', notion: '#E9E4DA', airtable: '#FBE08D', api: '#BFE8B4' };
export const badge = (service, name) => `<span class="fl-badge" style="background:${TINT[service] || '#E8E2D6'}">${service === 'api' ? icon('globe') : esc(name.slice(0, 2))}</span>`;

/** Pick a service, paste its key, test it. The key goes to this machine's own file and never comes back here. */
export function connect(x, { service = '', existing = null, done = () => {} } = {}) {
  const overlay = sheet('fl-connect', 'Connection', '<div></div>'), body = overlay.firstElementChild;
  const choose = () => { const groups = [...new Set(x.services.map(item => item.group))]; body.innerHTML = `<header><h2>Connect something</h2><p>Flows send and read through these. Keys stay on this machine, outside your project, in a file only you can read.</p>${closing}</header><div class="body">${groups.map(group => `<h4>${esc(group)}</h4><div class="fl-services">${x.services.filter(item => item.group === group).map(item => `<button type="button" data-service="${esc(item.id)}">${badge(item.id, item.name)}<b>${esc(item.name)}</b></button>`).join('')}</div>`).join('')}</div>`; };
  const form = id => {
    const kind = x.services.find(item => item.id === id); body.innerHTML = `<header class="fl-connecthead">${badge(id, kind.name)}<div><h2>${esc(existing ? existing.name : kind.name)}</h2><p>${esc(kind.help)}</p></div>${closing}</header><form class="body" autocomplete="off"><label>Name<input name="name" maxlength="40" value="${esc(existing?.name || kind.name)}"></label>
      ${kind.fields.map(field => (field.kind === 'yes' ? `<label class="switch"><input type="checkbox" name="${esc(field.key)}" ${existing?.values[field.key] ? 'checked' : ''}><i></i><span>${esc(field.label)}</span></label>` : `<label>${esc(field.label)}<input name="${esc(field.key)}" ${field.secret ? 'type="password" autocomplete="new-password"' : ''} value="${field.secret ? '' : esc(existing?.values[field.key] ?? field.value ?? '')}" placeholder="${esc(field.secret && existing?.values[field.key] ? 'Kept. Type to change it' : field.placeholder || '')}">${field.help ? `<small>${esc(field.help)}</small>` : ''}</label>${id === 'telegram' && field.key === 'chat' ? `<button type="button" class="btn sm" data-chats>${icon('search')}Find my chat</button><div class="fl-chats"></div>` : ''}`)).join('')}
      <div class="banner hidden of-error"></div><p class="fl-good hidden"></p></form><footer>${existing ? '<button type="button" class="btn ghost" data-forget>Disconnect</button>' : '<button type="button" class="btn ghost" data-back>Back</button>'}<span style="flex:1"></span><button type="button" class="btn" data-test>Save and test</button><button type="button" class="btn primary" data-save>Save</button></footer>`;
    const el = $('form', body), store = async () => { const values = Object.fromEntries(kind.fields.map(field => [field.key, field.kind === 'yes' ? el[field.key].checked : el[field.key].value])); const saved = await api('/api/office/connection', { id: existing?.id, service: id, name: el.name.value, values }); existing = saved; for (const field of kind.fields) if (field.secret && saved.values[field.key]) { el[field.key].value = ''; el[field.key].placeholder = 'Kept. Type to change it'; } done(saved); return saved; };
    const attempt = async (button, work) => { button.disabled = true; $('.of-error', body).classList.add('hidden'); $('.fl-good', body).classList.add('hidden'); try { await work(); } catch (error) { problem(body, error.message); } button.disabled = false; };
    $('[data-save]', body).addEventListener('click', event => attempt(event.target, async () => { await store(); overlay.remove(); toast('Connected'); })); el.addEventListener('submit', event => { event.preventDefault(); $('[data-save]', body).click(); });
    $('[data-test]', body).addEventListener('click', event => attempt(event.target, async () => { const saved = await store(), { text } = await api('/api/office/connection/test', { id: saved.id }), good = $('.fl-good', body); good.textContent = text; good.classList.remove('hidden'); }));
    $('[data-back]', body)?.addEventListener('click', choose); $('[data-forget]', body)?.addEventListener('click', event => attempt(event.target, async () => { if (event.target.dataset.sure !== '1') { event.target.dataset.sure = '1'; event.target.textContent = existing.used?.length ? `${existing.used.length} flow${existing.used.length === 1 ? '' : 's'} will stop working. Sure?` : 'Delete its key. Sure?'; return; } await api('/api/office/connection/remove', { id: existing.id }); done(null); overlay.remove(); toast('Disconnected'); }));
    $('[data-chats]', body)?.addEventListener('click', event => attempt(event.target, async () => { const saved = await store(), { chats } = await api('/api/office/connection/chats', { id: saved.id }), box = $('.fl-chats', body); box.innerHTML = chats.length ? chats.map(chat => `<button type="button" class="btn sm" data-chat="${esc(chat.chat)}">${esc(chat.from)}</button>`).join('') : '<small>No message yet. Write anything to your bot on Telegram, then press again.</small>'; for (const button of $$('[data-chat]', box)) button.addEventListener('click', () => { el.chat.value = button.dataset.chat; for (const other of $$('[data-chat]', box)) other.classList.toggle('primary', other === button); }); }));
    $('input[type=password]', el)?.focus();
  };
  body.addEventListener('click', event => { const pick = event.target.closest('[data-service]'); if (pick) form(pick.dataset.service); }); if (existing) form(existing.service); else if (service) form(service); else choose();
}

/** A routine is a flow with a schedule. This makes one from three answers. */
export function routine(x, { steps, done, bot = '', flow = '' }) {
  const state = { what: flow ? 'flow' : 'bot', bot: bot || x.bots.find(item => item.lead)?.id || x.bots[0]?.id || '', flow: flow || x.flows[0]?.id || '', text: '', tell: '', schedule: { ...structured(steps.trigger.config.schedule) } };
  const overlay = sheet('fl-routine', 'New routine', '<div></div>'), body = overlay.firstElementChild;
  const draw = () => {
    body.innerHTML = `<header><h2>New routine</h2><p>Something that happens by itself, on this machine, while the HQ is open.</p>${closing}</header><div class="body fl-form">
      <div class="seg" role="group" aria-label="What should happen"><button type="button" data-what="bot" class="${state.what === 'bot' ? 'on' : ''}">A bot does something</button><button type="button" data-what="flow" class="${state.what === 'flow' ? 'on' : ''}" ${x.flows.length ? '' : 'disabled'}>A flow runs</button></div>
      ${state.what === 'bot' ? `<div class="fl-people">${x.bots.map(person => `<button type="button" data-who="${esc(person.id)}" class="${person.id === state.bot ? 'on' : ''}" aria-pressed="${person.id === state.bot}">${x.face(person.look, 38)}<span>${esc(person.name)}</span></button>`).join('')}</div><textarea rows="4" data-path="text" maxlength="12000" placeholder="What should it do each time? For example: read yesterday's commits and tell me what looks unfinished" aria-label="What to do">${esc(state.text)}</textarea>
        <label>Then<select class="select" data-path="tell"><option value="">Keep the answer in the office</option><option value="-" ${state.tell === '-' ? 'selected' : ''}>Tell me on my desktop</option>${x.connections.filter(item => x.serviceOf(item.service)?.actions.some(action => action.id === 'send')).map(item => `<option value="${esc(item.id)}" ${state.tell === item.id ? 'selected' : ''}>Send it to ${esc(item.name)}</option>`).join('')}</select></label>`
    : `<label>Which flow<select class="select" data-path="flow">${x.flows.map(item => `<option value="${esc(item.id)}" ${item.id === state.flow ? 'selected' : ''}>${esc(item.name)}</option>`).join('')}</select></label>`}
      <h4>When</h4>${scheduleFields(state.schedule, 'schedule')}<div class="banner hidden of-error"></div></div><footer><button type="button" class="btn ghost" data-close>Cancel</button><button type="button" class="btn primary" data-make>${icon('clock')}Start the routine</button></footer>`;
    x.painted(body); showNext(body, state.schedule, 'schedule');
  };
  const change = (path, value) => { write(state, path, value); };
  body.addEventListener('input', event => { const { path } = event.target.dataset; if (!path) return; change(path, event.target.type === 'checkbox' ? event.target.checked : 'number' in event.target.dataset ? Number(event.target.value) : 'empty' in event.target.dataset && !event.target.value ? undefined : event.target.value); if (path.startsWith('schedule')) showNext(body, state.schedule, 'schedule'); });
  body.addEventListener('click', async event => {
    const what = event.target.closest('[data-what]'), who = event.target.closest('[data-who]'), act = event.target.closest('[data-fl]'); if (what) { state.what = what.dataset.what; draw(); } if (who) { state.bot = who.dataset.who; draw(); } if (act && scheduleAction(act, state)) draw();
    const make = event.target.closest('[data-make]'); if (!make) return; make.disabled = true;
    try {
      const trigger = { type: 'trigger', name: '', config: { kind: 'schedule', schedule: state.schedule } }; let id;
      if (state.what === 'bot') { const text = state.text.trim(); if (!text) throw new Error('Write what it should do.'); const line = text.split(/[\n.]/)[0], name = line.length > 44 ? line.slice(0, 44).replace(/\s+\S*$/, '') : line, nodes = [{ id: 'start', ...trigger }, { id: 'do', type: 'bot', name: '', config: { bot: state.bot, prompt: text } }], edges = [{ from: 'start', to: 'do' }], layout = { start: [0, 0], do: [320, 0] }; if (state.tell) { nodes.push({ id: 'tell', type: 'notify', name: '', config: { text: '{{do.text}}', connection: state.tell === '-' ? '' : state.tell } }); edges.push({ from: 'do', to: 'tell' }); layout.tell = [640, 0]; } ({ flow: { id } } = await api('/api/office/flow', { create: true, flow: { id: x.slug(name), name, nodes, edges, layout } })); }
      else { const { flow: given } = await api(`/api/office/flow?id=${encodeURIComponent(state.flow)}`), first = given.nodes.find(node => node.type === 'trigger'); ({ id } = given); const taken = new Set(given.nodes.map(node => node.id)); let key = 'routine'; for (let n = 2; taken.has(key); n++) key = `routine-${n}`; given.nodes.push({ id: key, ...trigger }); given.edges.push(...given.edges.filter(edge => edge.from === first?.id).map(edge => ({ ...edge, from: key }))); const [lx, ly] = given.layout[first?.id] || [0, 0]; given.layout[key] = [lx, ly + 140]; await api('/api/office/flow', { flow: given }); }
      try { await api('/api/office/flow/turn', { id, on: true }); } catch (error) { overlay.remove(); toast(error.message, 'warn'); done(id, false); return; } overlay.remove(); toast('The routine is on'); done(id, true);
    } catch (error) { make.disabled = false; problem(body, error.message); }
  });
  draw();
}
const structured = value => JSON.parse(JSON.stringify(value));
/** The buttons of a schedule, wherever it is edited. True when the form has to be drawn again. */
export function scheduleAction(el, target) {
  const { fl: action, path } = el.dataset; if (!action?.startsWith('sched-')) return false; const now = read(target, path);
  if (action === 'sched-every') write(target, path, el.dataset.value); if (action === 'sched-set') write(target, path, el.dataset.days.split(',').map(Number)); if (action === 'sched-time') write(target, path, [...(now?.length ? now : ['09:00']), '14:00']); if (action === 'sched-time-x') write(target, path, now.filter((_item, index) => index !== Number(el.dataset.index)));
  if (action === 'sched-day') { const day = Number(el.dataset.day), days = now?.length ? now : [0, 1, 2, 3, 4, 5, 6], next = days.includes(day) ? days.filter(item => item !== day) : [...days, day].sort(); write(target, path, next.length ? next : days); } return true;
}
