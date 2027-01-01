import { IDEAS, MISSIONS, ROLES, TEAMS } from '../office/catalog.js';
import { createOffice } from '../office/engine.js';
import { EXTRAS, HAIR_COLORS, HAIRS, KINDS, ROUTINE_EVERY, SHIRTS, SKINS, THEMES } from '../office/model.js';

// The HTTP side of the office: one office per HQ process. Every change is a POST and carries
// the token only the page of that process knows.

const CATALOG = { missions: MISSIONS, roles: ROLES, teams: TEAMS, ideas: IDEAS, themes: THEMES, look: { kind: KINDS, skin: SKINS, hair: HAIRS, hairColor: HAIR_COLORS, shirt: SHIRTS, extra: EXTRAS }, every: ROUTINE_EVERY };
const pick = (body, keys) => Object.fromEntries(keys.filter(key => key in body).map(key => [key, body[key]]));
const BOT = ['id', 'name', 'role', 'room', 'lead', 'look', 'provider', 'model', 'effort', 'permission', 'workspace', 'reviewer', 'routines', 'enabled', 'instructions', 'checks', 'skills', 'dailyRuns'];
const SETTINGS = ['name', 'theme', 'mode', 'concurrency', 'dailyJobs', 'dailyCostUsd', 'minutesPerJob', 'approveDelegatedWrites', 'reviewRounds', 'checkRounds', 'linkDependencies', 'copyFiles', 'layout', 'knowledge'];

export function createOfficeHub({ cwd, broadcast, options = {} }) {
  let opening = null, office = null;
  const open = () => (opening ??= createOffice({ cwd, emit: event => broadcast('office', event), ...options }).then(value => (office = value), error => { opening = null; throw error; }));
  const posts = {
    bot: (o, b) => o.saveBot(pick(b, BOT)), 'bot/remove': (o, b) => o.removeBot(b.id), team: (o, b) => o.hireTeam(b.team), draft: (o, b) => o.draft(b.text),
    job: (o, b) => o.create(pick(b, ['agent', 'text', 'title', 'files', 'later'])), meeting: (o, b) => o.meeting(b), 'job/reply': (o, b) => o.reply(b.id, b.text, b.files), 'job/start': (o, b) => o.start(b.id), 'job/edit': (o, b) => o.edit(b.id, b), 'job/drop': (o, b) => o.drop(b.id), 'job/undo': (o, b) => o.undo(b.id), 'job/rewind': (o, b) => o.rewind(b.id), 'job/pr': (o, b) => o.pullRequest(b.id, b),
    mission: (o, b) => o.mission(b), 'mission/save': (o, b) => o.saveMission(b), 'mission/remove': (o, b) => o.removeMission(b.id), issues: (o, b) => o.bringIssues(b.numbers, b.agent), alerts: (o, b) => o.alerts(b), 'alerts/test': o => o.testAlert(), import: (o, b) => o.importTeam(b.team), 'job/decide': (o, b) => o.decide(b.id, b.approve === true), 'job/retry': (o, b) => o.retry(b.id), 'job/cancel': (o, b) => o.cancel(b.id),
    'job/seen': (o, b) => o.seen(b.id), 'job/apply': (o, b) => o.apply(b.id), 'job/discard': (o, b) => o.discard(b.id), 'job/accept': (o, b) => o.accept(b.id, b.index),
    pause: (o, b) => o.pause(b.paused), stop: o => o.stopAll(), settings: (o, b) => o.saveSettings(pick(b, SETTINGS)), note: (o, b) => o.addNote(b.id, b.text), 'note/remove': (o, b) => o.forget(b.id, b.note)
  };
  const gets = {
    '': async o => ({ ...await o.snapshot(), catalog: CATALOG }), job: (o, q) => o.detail(q.get('id'), { last: q.get('last') === '1' }), run: (o, q) => o.transcript(q.get('id'), q.get('index')), search: (o, q) => o.search(q.get('q')), numbers: (o, q) => o.numbers(q.get('days')), issues: o => o.listIssues(), export: o => o.exportTeam(), notes: (o, q) => o.notes(q.get('id')), replay: (o, q) => o.replay(String(q.get('day') || ''))
  };
  return {
    /** Handles `/api/office…`; undefined when the path is not one of ours. */
    async handle(method, path, query, body) {
      const handler = (method === 'POST' ? posts : gets)[path];
      if (!handler || !['GET', 'POST'].includes(method)) throw Object.assign(new Error('Unknown office request.'), { status: 404 });
      return handler(await open(), method === 'POST' ? await body() : query);
    },
    open,
    file: async (id, name) => (await open()).file(id, name),
    async close() { if (opening) await opening.catch(() => {}); office?.close(); }
  };
}
