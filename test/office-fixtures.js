import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createOffice } from '../src/office/engine.js';

process.env.MAVERICK_HOME = await mkdtemp(join(tmpdir(), 'maverick-office-home-'));
export const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
export const say = (text, reply = {}) => `${text}\n\n\`\`\`office\n${JSON.stringify({ status: 'done', summary: text, ...reply })}\n\`\`\``;

export async function project({ repo = false, config = {} } = {}) {
  const cwd = await mkdtemp(join(tmpdir(), 'maverick-office-'));
  await mkdir(join(cwd, '.maverick'));
  await writeFile(join(cwd, '.maverick/config.json'), JSON.stringify({ version: 1, runtime: { trusted: ['fake'], maxPermission: 'edit', default: { provider: 'fake' }, custom: [{ id: 'fake', command: 'node -v', permissions: ['read-only', 'edit', 'full'] }], ...config } }));
  await writeFile(join(cwd, 'a.txt'), 'one\n');
  if (repo) { git(cwd, 'init', '-q', '-b', 'main'); git(cwd, 'add', '.'); git(cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init'); }
  return cwd;
}
/** An office whose provider is `answer(call)`: the real queue, prompts and git, without a CLI. */
export async function open(cwd, answer, options = {}) {
  const calls = [], events = [];
  const run = async call => {
    const entry = { bot: call.meta.bot, prompt: call.prompt, permission: call.permission, workdir: call.workdir, signal: call.signal }; calls.push(entry);
    call.onEvent({ type: 'tool', name: 'Read', detail: 'a.txt' });
    const result = await answer(entry, calls.filter(item => item.bot === entry.bot).length);
    return call.signal?.aborted ? { ok: false, problems: ['aborted'], text: '' } : { ok: true, problems: [], durationMs: 5, cost: 0.01, usage: { totalTokens: 10 }, ...(typeof result === 'string' ? { text: result } : result) };
  };
  const alerts = [], notifier = { desktop: (...args) => alerts.push(['desktop', ...args]), push: async (...args) => { alerts.push(['push', ...args]); } };
  const office = await createOffice({ cwd, run, pace: 0, notifier, emit: event => events.push(event), ...options });
  return { office, calls, events, alerts };
}
export const until = async (office, id, statuses = ['done', 'failed', 'cancelled', 'needs-you']) => { for (let i = 0; i < 3000; i++) { const job = await office.detail(id); if (statuses.includes(job.status)) return job; await sleep(10); } throw new Error(`still ${(await office.detail(id)).status}`); };
export const hire = (office, name, extra = {}) => office.saveBot({ name, role: `${name} role`, ...extra });
export const commit = (cwd, message = 'c') => { git(cwd, 'add', '-A', '--', ':!.maverick/office'); git(cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', message); };
/** Waits until nothing runs or is about to: a busy machine only makes this slower, never wrong. */
export const quiet = async office => { for (let i = 0, calm = 0; i < 2000 && calm < 3; i++) { await sleep(10); calm = (await office.snapshot()).jobs.some(job => job.status === 'running' || (job.status === 'queued' && !job.hold)) ? 0 : calm + 1; } };
/** A port nobody uses right now. */
export const freePort = () => new Promise(done => { const probe = createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => done(port)); }); });
