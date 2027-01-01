import { randomUUID } from 'node:crypto';
import { appendFile, chmod, mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { exists, parseJson, pretty } from '../core/util.js';
import { missionFile, readMissions } from './desk.js';
import { botSchema, ID, LIMITS, settingsSchema } from './model.js';

// `.maverick/office/` holds what a team shares (office.json, bots/*.md, KNOWLEDGE.md). `state/`
// inside it holds what happened here (jobs, events, notes, transcripts) and is git-ignored,
// because transcripts and notes can contain anything a bot read.

const LOCK_STALE_MS = 120000;
const FRONT = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
const issues = error => error.issues.map(issue => `${issue.path.join('.') || 'bot'} ${issue.message}`).join('; ');

/** Parses a bot with readable errors instead of a schema dump. */
export function validBot(value) {
  const parsed = botSchema.safeParse(value);
  if (!parsed.success) throw Object.assign(new Error(issues(parsed.error)), { status: 400 });
  return parsed.data;
}
export function validSettings(value) {
  const parsed = settingsSchema.safeParse(value);
  if (!parsed.success) throw Object.assign(new Error(issues(parsed.error)), { status: 400 });
  return parsed.data;
}
export function botFile(bot) {
  const { instructions, ...config } = bot;
  return `---\n${stringify(config)}---\n\n${instructions}\n`;
}
export function parseBot(body) {
  const match = FRONT.exec(body);
  if (!match) throw new Error('a bot file starts with front matter between --- lines');
  return validBot({ ...parse(match[1]), instructions: match[2].trim() });
}

async function atomic(path, body) {
  const temporary = `${path}.${randomUUID().slice(0, 8)}.tmp`;
  await writeFile(temporary, body); await rename(temporary, path);
}

export function createStore(cwd) {
  const root = join(cwd, '.maverick', 'office'), bots = join(root, 'bots'), state = join(root, 'state');
  let ready = null;
  const prepare = () => (ready ??= (async () => {
    await mkdir(bots, { recursive: true }); await mkdir(join(state, 'events'), { recursive: true }); await mkdir(join(state, 'notes'), { recursive: true });
    if (!await exists(join(root, '.gitignore'))) await writeFile(join(root, '.gitignore'), '# Jobs, notes, events and transcripts stay on this machine: they can contain anything a bot read.\nstate/\n');
  })());
  const notesPath = id => { if (!ID.test(id)) throw new Error('invalid bot id'); return join(state, 'notes', `${id}.json`); };
  return {
    root, state, prepare, runs: join(state, 'runs'),
    exists: () => exists(root),
    async settings() { const body = await readFile(join(root, 'office.json'), 'utf8').catch(() => null); return validSettings(body === null ? {} : JSON.parse(body)); },
    async saveSettings(value) { await prepare(); const old = await readFile(join(root, 'office.json'), 'utf8').catch(() => null); if (old !== null && !settingsSchema.safeParse(parseJson(old)).success) await rename(join(root, 'office.json'), join(root, `office.unreadable-${Date.now()}.json`)); await atomic(join(root, 'office.json'), pretty(value)); },
    /** Every readable bot, and the files that could not be read: one broken file never closes the office. */
    async bots() {
      const items = [], problems = [];
      for (const file of (await readdir(bots).catch(() => [])).filter(name => name.endsWith('.md')).sort()) {
        try { const bot = parseBot(await readFile(join(bots, file), 'utf8')); if (`${bot.id}.md` !== file) throw new Error(`its id is ${bot.id}, so the file must be ${bot.id}.md`); items.push(bot); } catch (error) { problems.push(`${file}: ${error.message}`); }
      }
      return { items: items.slice(0, LIMITS.bots), problems };
    },
    /** True when a file has this id, even one that cannot be read: hiring never replaces it. */
    hasBot: id => exists(join(bots, `${id}.md`)),
    async saveBot(bot) { await prepare(); await atomic(join(bots, `${bot.id}.md`), botFile(bot)); },
    async removeBot(id) { await rm(join(bots, `${id}.md`), { force: true }); await rm(notesPath(id), { force: true }); },
    knowledge: () => readFile(join(root, 'KNOWLEDGE.md'), 'utf8').catch(() => ''),
    async saveKnowledge(body) { await prepare(); await atomic(join(root, 'KNOWLEDGE.md'), body); },
    async notes(id) { const items = parseJson(await readFile(notesPath(id), 'utf8').catch(() => '[]')); return Array.isArray(items) ? items.filter(item => typeof item?.text === 'string') : []; },
    async saveNotes(id, items) { await prepare(); await atomic(notesPath(id), pretty(items.slice(-LIMITS.notes))); },
    missions: () => readMissions(join(root, 'missions')),
    async saveMission(mission) { await prepare(); await mkdir(join(root, 'missions'), { recursive: true }); await atomic(join(root, 'missions', `${mission.id}.md`), missionFile(mission)); },
    async removeMission(id) { if (!ID.test(id)) throw new Error('invalid mission id'); await rm(join(root, 'missions', `${id}.md`), { force: true }); },
    files: id => join(state, 'files', id),
    /** What belongs to you and this machine only, such as the address alerts go to. */
    async local() { return parseJson(await readFile(join(state, 'local.json'), 'utf8').catch(() => '')) || {}; },
    async saveLocal(value) { await prepare(); await atomic(join(state, 'local.json'), pretty(value)); await chmod(join(state, 'local.json'), 0o600).catch(() => {}); },
    /** The jobs of last time. A file that cannot be read is set aside, never written over. */
    async loadState() {
      const path = join(state, 'jobs.json'), body = await readFile(path, 'utf8').catch(() => null); if (body === null) return {};
      const value = parseJson(body); if (value && typeof value === 'object') return value;
      const aside = `jobs.unreadable-${Date.now()}.json`; await rename(path, join(state, aside)).catch(() => {}); return { problem: `jobs.json could not be read. It was kept as state/${aside}, and the office starts with an empty list.` };
    },
    async saveState(value) { await prepare(); await atomic(join(state, 'jobs.json'), JSON.stringify(value)); },
    async log(event) { await prepare(); await appendFile(join(state, 'events', `${day(event.at)}.jsonl`), `${JSON.stringify(event)}\n`); },
    async days() { return (await readdir(join(state, 'events')).catch(() => [])).filter(name => /^\d{4}-\d\d-\d\d\.jsonl$/.test(name)).map(name => name.slice(0, 10)).sort().reverse(); },
    async events(date) {
      if (!/^\d{4}-\d\d-\d\d$/.test(date)) throw Object.assign(new Error('a day looks like 2026-10-13'), { status: 400 });
      return (await readFile(join(state, 'events', `${date}.jsonl`), 'utf8').catch(() => '')).split('\n').filter(Boolean).map(parseJson).filter(Boolean);
    },
    async prune(keep = 30) { for (const date of (await this.days()).slice(keep)) await rm(join(state, 'events', `${date}.jsonl`), { force: true }); },
    /** One process runs an office at a time. A lock is taken over when its process is gone or stopped renewing it. */
    async lock() {
      await prepare();
      const path = join(state, 'lock.json');
      for (let attempt = 0; attempt < 2; attempt++) {
        try { await writeFile(path, JSON.stringify({ pid: process.pid }), { flag: 'wx' }); return true; } catch (error) { if (error.code !== 'EEXIST') throw error; }
        const owner = parseJson(await readFile(path, 'utf8').catch(() => ''))?.pid;
        const age = Date.now() - ((await stat(path).catch(() => null))?.mtimeMs || 0);
        if (owner && age < LOCK_STALE_MS) { try { process.kill(owner, 0); return false; } catch (error) { if (error.code === 'EPERM') return false; } }
        await rm(path, { force: true });
      }
      return false;
    },
    /** Renews the lock; false when another process took it, for example while this machine slept. */
    async renew() { const path = join(state, 'lock.json'); const pid = parseJson(await readFile(path, 'utf8').catch(() => ''))?.pid; if (!pid) return this.lock(); if (pid !== process.pid) return false; const at = new Date(); await utimes(path, at, at).catch(() => {}); return true; },
    /** Writes where this office can be opened, for `maverick hq` and Lens to find it. */
    async announce(url) { const path = join(state, 'lock.json'); if (parseJson(await readFile(path, 'utf8').catch(() => ''))?.pid === process.pid) await writeFile(path, JSON.stringify({ pid: process.pid, url })); },
    /** The process that runs this office, if one does: `{ pid, url }`. */
    async running() { const path = join(state, 'lock.json'), lock = parseJson(await readFile(path, 'utf8').catch(() => '')); if (!lock?.pid || Date.now() - ((await stat(path).catch(() => null))?.mtimeMs || 0) > LOCK_STALE_MS) return null; try { process.kill(lock.pid, 0); } catch (error) { if (error.code !== 'EPERM') return null; } return lock; },
    unlock: () => rm(join(state, 'lock.json'), { force: true })
  };
}

/** The local calendar day of a moment: limits and replays follow the human's day, not UTC. */
export function day(at = new Date()) {
  const date = new Date(at), pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
