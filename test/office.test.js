import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { ROLES, TEAMS, guessRole } from '../src/office/catalog.js';
import { lookFor, parseReply } from '../src/office/model.js';
import { botFile, parseBot, validBot } from '../src/office/store.js';
import { hqStatus, startHq, stopHq } from '../src/lens/hq.js';
import { startLens } from '../src/lens/server.js';
import { main } from '../src/cli.js';
import { captureOutput } from '../src/core/util.js';
import { freePort, git, hire, open, project, quiet, say, until } from './office-fixtures.js';

test('bots are Markdown files that survive a round trip, and broken ones are reported', async () => {
  for (const role of ROLES) { const { category: _c, tagline: _t, ...bot } = role; assert.deepEqual(parseBot(botFile(validBot(bot))), validBot(bot)); }
  for (const team of TEAMS) for (const id of [...team.roles, ...Object.keys(team.reviewers), ...Object.values(team.reviewers)]) assert.ok(ROLES.some(role => role.id === id), id);
  assert.deepEqual(lookFor('Nova'), lookFor('Nova'));
  assert.equal(guessRole('alguém para revisar meu código').id, 'reviewer');
  const cwd = await project(), { office } = await open(cwd, () => say('ok'));
  await hire(office, 'Zoé Lima'); await writeFile(join(cwd, '.maverick/office/bots/bad.md'), 'nothing here');
  const { bots, problems } = await office.snapshot();
  assert.deepEqual(bots.map(bot => bot.id), ['zoe-lima']); assert.match(problems[0], /bad\.md/);
  assert.equal(bots[0].permission, 'read-only', 'a bot never starts with write access by accident');
  assert.match(await readFile(join(cwd, '.maverick/office/.gitignore'), 'utf8'), /^state\/$/m);
  await assert.rejects(hire(office, 'X', { reviewer: 'nobody' }), /reviewer/); await assert.rejects(hire(office, 'X', { provider: 'nope' }), /no provider/);
  office.close();
});

test('the reply block is read leniently and never trusted beyond its shape', () => {
  assert.equal(parseReply('just text').reply, null);
  const { reply, prose } = parseReply(say('Hi', { delegate: 'nope', questions: [1, 'a'], status: 'weird', verdict: 'maybe' }));
  assert.equal(prose, 'Hi'); assert.deepEqual(reply.delegate, []); assert.equal(reply.status, 'done'); assert.equal(reply.verdict, undefined);
  assert.equal(parseReply('x\n```office\n{broken\n```').prose, 'x');
});

test('jobs run in parallel up to the limit, one per bot', async () => {
  const { office, calls } = await open(await project(), async () => { now++; peak = Math.max(peak, now); await sleep(40); now--; return say('ok'); });
  let now = 0, peak = 0;
  for (const name of ['a1', 'b1', 'c1']) await hire(office, name);
  await office.saveSettings({ concurrency: 2 });
  const jobs = await Promise.all(['a1', 'a1', 'b1', 'c1'].map(agent => office.create({ agent, text: 'go' })));
  for (const job of jobs) assert.equal((await until(office, job.id)).status, 'done');
  assert.equal(peak, 2); assert.equal(calls.length, 4);
  const { today } = await office.snapshot(); assert.equal(today.jobs, 4); assert.ok(Math.abs(today.cost - 0.04) < 1e-9);
  office.close();
});

test('a lead delegates, ordered jobs wait, and the results come back to the lead', async () => {
  const order = [], { office, calls } = await open(await project(), ({ bot }, turn) => {
    order.push(bot);
    if (bot === 'lead' && turn === 1) return say('split', { delegate: [{ to: 'ana', title: 'first', brief: 'do A' }, { to: 'Bob', title: 'second', brief: 'do B', after: [0] }, { to: 'ghost', title: 'x', brief: 'x' }, { to: 'lead', title: 'x', brief: 'x' }] });
    return say(`${bot} result`);
  });
  await hire(office, 'lead', { lead: true }); await hire(office, 'ana'); await hire(office, 'bob');
  const job = await until(office, (await office.create({ text: 'big goal' })).id);
  assert.equal(job.status, 'done'); assert.deepEqual(order, ['lead', 'ana', 'bob', 'lead']);
  assert.match(calls[2].prompt, /ana result/, 'a job that waited sees what it waited for');
  assert.match(calls[3].prompt, /bob result/); assert.match(calls[3].prompt, /ghost \(x\): nobody here/); assert.match(calls[3].prompt, /already part of this chain/);
  office.close();
});

test('delegation stops at the depth limit', async () => {
  const names = ['n0', 'n1', 'n2', 'n3'], { office, calls } = await open(await project(), ({ bot }, turn) => { const next = names[names.indexOf(bot) + 1]; return turn === 1 && next ? say('pass', { delegate: [{ to: next, title: 't', brief: 'b' }] }) : say('end'); });
  for (const name of names) await hire(office, name);
  assert.equal((await until(office, (await office.create({ agent: 'n0', text: 'x' })).id)).status, 'done');
  assert.ok(!calls.some(call => call.bot === 'n3')); office.close();
});

test('a bot works on its own branch; a human applies or discards it', async () => {
  const cwd = await project({ repo: true }), { office, calls } = await open(cwd, async ({ workdir }, turn) => { await writeFile(join(workdir, 'a.txt'), `one\n${'two\n'.repeat(turn)}`); await writeFile(join(workdir, 'new.txt'), 'n\n'); return say('changed'); });
  await hire(office, 'dev', { permission: 'edit' });
  let job = await until(office, (await office.create({ agent: 'dev', text: 'edit it' })).id);
  assert.equal(job.status, 'done'); assert.notEqual(calls[0].workdir, cwd);
  assert.deepEqual(job.branch.files.map(file => file.path), ['a.txt', 'new.txt']); assert.match(job.diff.patch, /\+two/);
  assert.equal(await readFile(join(cwd, 'a.txt'), 'utf8'), 'one\n', 'the checkout is untouched'); assert.equal(git(cwd, 'worktree', 'list').trim().split('\n').length, 1);
  await office.apply(job.id);
  assert.equal(await readFile(join(cwd, 'a.txt'), 'utf8'), 'one\ntwo\n'); await assert.rejects(office.apply(job.id), /no change/);
  await office.reply(job.id, 'more'); await sleep(20); job = await until(office, job.id);
  assert.equal(job.branch.added, 1, 'only what is new since it was applied'); await office.apply(job.id);
  assert.equal(await readFile(join(cwd, 'a.txt'), 'utf8'), 'one\ntwo\ntwo\n');
  await office.discard(job.id); assert.equal(git(cwd, 'branch', '--list', 'maverick/office/*').trim(), '');
  office.close();
});

test('a change that conflicts with your copy applies nothing', async () => {
  const cwd = await project({ repo: true }), { office } = await open(cwd, async ({ workdir }) => { await writeFile(join(workdir, 'a.txt'), 'bot\n'); await writeFile(join(workdir, 'b.txt'), 'b\n'); return say('ok'); });
  await hire(office, 'dev', { permission: 'edit' });
  const job = await until(office, (await office.create({ agent: 'dev', text: 'x' })).id);
  await writeFile(join(cwd, 'a.txt'), 'mine\n');
  await assert.rejects(office.apply(job.id), /does not apply cleanly/);
  assert.equal(await readFile(join(cwd, 'a.txt'), 'utf8'), 'mine\n'); assert.ok(!(await readdir(cwd)).includes('b.txt')); office.close();
});

test('a reviewer reads the branch, can send it back, and after the last round the human decides', async () => {
  const cwd = await project({ repo: true }), { office, calls } = await open(cwd, async ({ bot, workdir }, turn) => { if (bot === 'rev') return say(`fix ${turn}`, { verdict: 'changes' }); await writeFile(join(workdir, 'a.txt'), `v${turn}\n`); return say('built'); });
  await hire(office, 'rev', { permission: 'edit' }); await hire(office, 'dev', { permission: 'edit', reviewer: 'rev' });
  const job = await until(office, (await office.create({ agent: 'dev', text: 'x' })).id);
  assert.equal(job.status, 'needs-you'); assert.match(job.ask.text, /still wants changes after 2/);
  const reviews = calls.filter(call => call.bot === 'rev');
  assert.equal(reviews.length, 2); assert.equal(reviews[0].permission, 'read-only', 'a review never writes'); assert.match(reviews[0].prompt, /\+v1/); assert.match(calls[2].prompt, /fix 1/);
  office.close();
});

test('write access handed over by a bot waits for approval; project writers take turns', async () => {
  let writing = 0, peak = 0;
  const { office, calls } = await open(await project(), async ({ bot }, turn) => { if (bot === 'lead') return turn === 1 ? say('go', { delegate: [{ to: 'w1', title: 'a', brief: 'a' }, { to: 'w2', title: 'b', brief: 'b' }] }) : say('end'); writing++; peak = Math.max(peak, writing); await sleep(30); writing--; return say('ok'); });
  await hire(office, 'lead'); for (const name of ['w1', 'w2']) await hire(office, name, { permission: 'edit', workspace: 'project' });
  const parent = await office.create({ agent: 'lead', text: 'x' }); const waiting = await until(office, parent.id, ['waiting']);
  assert.ok(waiting.children.every(child => child.status === 'needs-you' && child.ask.kind === 'approve')); assert.equal(calls.length, 1);
  await assert.rejects(office.reply(waiting.children[0].id, 'hi'), /Approve or decline/);
  for (const child of waiting.children) office.decide(child.id, true);
  assert.equal((await until(office, parent.id, ['done'])).status, 'done'); assert.equal(peak, 1); office.close();
});

test('questions wait for the human at no cost, and an answer resumes the job', async () => {
  const { office, calls } = await open(await project(), (_call, turn) => (turn === 1 ? say('hm', { status: 'needs-input', questions: ['Red or blue?'] }) : say('thanks')));
  await hire(office, 'ana'); const job = await until(office, (await office.create({ agent: 'ana', text: 'x' })).id);
  assert.equal(job.ask.text, 'Red or blue?'); assert.equal((await office.snapshot()).presence.ana.state, 'needs-you');
  await office.reply(job.id, 'blue'); assert.equal((await until(office, job.id, ['done'])).status, 'done'); assert.match(calls[1].prompt, /\*\*Human:\*\* blue/); office.close();
});

test('cancel, stop all, and a restart never lose or silently restart work', async () => {
  const cwd = await project(), first = await open(cwd, ({ signal }) => new Promise(resolve => signal.addEventListener('abort', () => resolve(''))));
  await hire(first.office, 'ana'); await hire(first.office, 'bob');
  const one = await first.office.create({ agent: 'ana', text: '1' }), two = await first.office.create({ agent: 'bob', text: '2' }); await sleep(50);
  first.office.cancel(one.id); assert.equal((await until(first.office, one.id)).status, 'cancelled');
  first.office.stopAll(); await sleep(30); assert.equal((await first.office.detail(two.id)).status, 'queued');
  const rival = await open(cwd, () => say('no')); assert.equal((await rival.office.snapshot()).owner, false); await assert.rejects(rival.office.create({ agent: 'ana', text: 'x' }), /already running/); rival.office.close();
  first.office.pause(false); await sleep(50); first.office.close();
  const second = await open(cwd, () => say('ok')), state = await second.office.snapshot();
  assert.equal(state.paused, true); assert.match(state.pauseReason, /last time/); assert.equal(second.calls.length, 0);
  second.office.pause(false); assert.equal((await until(second.office, two.id)).status, 'done'); second.office.close();
});

const limited = async office => { for (let i = 0; i < 400; i++) { const { jobs, notice } = await office.snapshot(); if (notice && jobs.filter(job => job.status === 'done').length === 2) return; await sleep(25); } };
test('the daily limit holds and says so', async () => {
  const { office, calls } = await open(await project(), () => say('ok'));
  await hire(office, 'ana'); await hire(office, 'bob'); await hire(office, 'eve'); await office.saveSettings({ dailyJobs: 2 });
  await Promise.all(['ana', 'bob', 'eve'].map(agent => office.create({ agent, text: 'x' }))); await limited(office);
  assert.equal(calls.length, 2); const { notice, jobs } = await office.snapshot(); assert.match(notice, /limit of 2/); assert.equal(jobs.filter(job => job.status === 'queued').length, 1); office.close();
});

test('trust and the permission ceiling of the repository still decide', async () => {
  const { office, calls } = await open(await project({ config: { trusted: [] } }), () => say('ok'));
  await hire(office, 'ana'); await office.saveSettings({ mode: 'live' });
  assert.match((await until(office, (await office.create({ agent: 'ana', text: 'x' })).id)).error, /not trusted/);
  office.close(); assert.equal(calls.length, 0);
  const second = await open(await project({ config: { maxPermission: 'read-only' } }), () => say('ok')); await hire(second.office, 'ana', { permission: 'edit', workspace: 'project' });
  assert.match((await until(second.office, (await second.office.create({ agent: 'ana', text: 'x' })).id)).error, /exceeds runtime\.maxPermission/); second.office.close();
});

test('a rehearsal runs the whole team without calling a provider', async () => {
  const { office, calls } = await open(await project({ config: { trusted: [] } }), () => say('no'));
  await office.hireTeam('product-squad'); assert.equal((await office.snapshot()).mode, 'rehearsal');
  const job = await until(office, (await office.create({ text: 'ship it' })).id);
  assert.equal(job.status, 'done'); assert.ok(job.children.length >= 3); assert.equal(calls.length, 0);
  const { today, jobs } = await office.snapshot(); assert.equal(today.jobs, 0); assert.ok(jobs.some(item => item.kind === 'review')); office.close();
});

test('a meeting hears everyone, writes minutes and only suggests jobs', async () => {
  const { office, calls } = await open(await project(), (_call, turn) => (turn === 2 ? say('Minutes', { delegate: [{ to: 'bob', title: 'Do it', brief: 'now' }] }) : 'I think so.'));
  await hire(office, 'ana', { permission: 'edit' }); await hire(office, 'bob');
  const job = await until(office, office.meeting({ bots: ['ana', 'bob'], text: 'Plan?' }).id);
  assert.equal(job.status, 'done'); assert.deepEqual(calls.map(call => call.bot), ['ana', 'bob', 'ana']); assert.ok(calls.every(call => call.permission === 'read-only')); assert.match(calls[1].prompt, /I think so/);
  assert.equal((await office.snapshot()).jobs.length, 1, 'suggestions start nothing');
  office.accept(job.id, 0); assert.throws(() => office.accept(job.id, 0), /already/); office.close();
});

test('notes are kept, capped and can be forgotten; routines run only when due and on', async () => {
  let clock = new Date(2026, 9, 14, 8, 0);
  const { office, calls } = await open(await project(), () => say('ok', { remember: ['Uses pnpm'] }), { now: () => clock });
  await hire(office, 'ana', { routines: [{ id: 'daily', title: 'Daily', prompt: 'look', every: 'day', at: '09:00', enabled: true }, { id: 'off', title: 'Off', prompt: 'no', every: 'day', at: '09:00' }] });
  office.routines(); await sleep(20); assert.equal(calls.length, 0);
  clock = new Date(2026, 9, 14, 9, 1); office.routines(); office.routines(); await quiet(office); assert.equal(calls.length, 1);
  let { notes } = await office.notes('ana'); assert.equal(notes[0].text, 'Uses pnpm');
  ({ notes } = await office.forget('ana', notes[0].id)); assert.deepEqual(notes, []); office.close();
});

test('apply follows the right paths whatever the user set in git', async () => {
  const cwd = await project({ repo: true }); git(cwd, 'config', 'diff.noprefix', 'true'); git(cwd, 'config', 'diff.mnemonicPrefix', 'true');
  const { office } = await open(cwd, async ({ workdir }) => { await mkdir(join(workdir, 'src')); await writeFile(join(workdir, 'src/a.txt'), 'new\n'); return say('ok'); });
  await hire(office, 'dev', { permission: 'edit' });
  const job = await until(office, (await office.create({ agent: 'dev', text: 'x' })).id); await office.apply(job.id);
  assert.equal(await readFile(join(cwd, 'src/a.txt'), 'utf8'), 'new\n'); assert.equal(await readFile(join(cwd, 'a.txt'), 'utf8'), 'one\n'); office.close();
});

test('work is never lost: a run that breaks, an ignored .maverick folder, a checkout git cannot save', async () => {
  const cwd = await project({ repo: true }); await writeFile(join(cwd, '.gitignore'), '.maverick/\n'); git(cwd, 'add', '.gitignore'); git(cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'ignore');
  const { office } = await open(cwd, async ({ workdir }, turn) => {
    await writeFile(join(workdir, 'work.txt'), 'w\n'); await mkdir(join(workdir, '.maverick'), { recursive: true }); await writeFile(join(workdir, '.maverick/x'), 'x');
    if (turn === 1) throw new Error('disk full');
    if (turn === 3) { await mkdir(join(workdir, 'nested')); git(join(workdir, 'nested'), 'init', '-q'); }
    return say('the answer');
  });
  await hire(office, 'dev', { permission: 'edit' });
  const broken = await until(office, (await office.create({ agent: 'dev', text: '1' })).id); assert.match(broken.error, /disk full/); assert.deepEqual(broken.branch.files.map(file => file.path), ['work.txt']);
  const ignored = await until(office, (await office.create({ agent: 'dev', text: '2' })).id); assert.equal(ignored.status, 'done'); assert.deepEqual(ignored.branch.files.map(file => file.path), ['work.txt']);
  const unsaved = await until(office, (await office.create({ agent: 'dev', text: '3' })).id); assert.equal(unsaved.status, 'failed'); assert.ok(unsaved.thread.some(message => message.text === 'the answer'));
  assert.equal(await readFile(join(unsaved.error.match(/files are in (\S+)/)[1], 'work.txt'), 'utf8'), 'w\n'); office.close();
});

test('cancelling during the setup of a checkout never starts the provider', async () => {
  const cwd = await project({ repo: true, config: {} }), config = JSON.parse(await readFile(join(cwd, '.maverick/config.json'), 'utf8')); await writeFile(join(cwd, '.maverick/config.json'), JSON.stringify({ ...config, loop: { setup: ['sleep 5'] } }));
  const { office, calls } = await open(cwd, () => say('no')); await hire(office, 'dev', { permission: 'edit' });
  const job = await office.create({ agent: 'dev', text: 'x' }); await sleep(700); office.cancel(job.id); office.stopAll();
  assert.equal((await until(office, job.id)).status, 'cancelled', 'stopping everything does not bring a cancelled job back'); assert.equal(calls.length, 0); office.close();
});

test('a job that began in rehearsal stays there, so going live skips no approval', async () => {
  const { office, calls } = await open(await project(), () => say('live')); await office.saveSettings({ mode: 'rehearsal', concurrency: 1 });
  await hire(office, 'lead', { lead: true }); for (const name of ['w1', 'w2']) await hire(office, name, { permission: 'edit', workspace: 'project' });
  const job = await office.create({ text: 'x' }); await until(office, job.id, ['waiting', 'done']); await office.saveSettings({ mode: 'live' });
  const ended = await until(office, job.id, ['done']); assert.ok(ended.children.every(child => child.mode === 'rehearsal')); assert.ok(!calls.some(call => call.permission === 'edit')); office.close();
});

test('a bot file that breaks for a moment costs no work and is never overwritten', async () => {
  const cwd = await project(), { office } = await open(cwd, async () => { await sleep(120); return say('kept'); }), file = join(cwd, '.maverick/office/bots/ana.md'); await hire(office, 'ana');
  const first = await office.create({ agent: 'ana', text: '1' }), second = await office.create({ agent: 'ana', text: '2' }), good = await readFile(file, 'utf8'); await sleep(20);
  await writeFile(file, 'broken'); await office.snapshot(); assert.equal((await until(office, first.id)).status, 'done'); assert.equal((await office.detail(second.id)).status, 'queued');
  assert.equal((await hire(office, 'ana')).id, 'ana-2'); assert.equal(await readFile(file, 'utf8'), 'broken');
  await writeFile(file, good); await office.snapshot(); office.pause(false); assert.equal((await until(office, second.id)).status, 'done'); office.close();
});

test('meetings and drafts respect the daily limits', async () => {
  const { office, calls } = await open(await project(), () => say('hm')); for (const name of ['ana', 'bob']) await hire(office, name); await office.saveSettings({ dailyJobs: 2 });
  assert.match((await until(office, office.meeting({ bots: ['ana', 'bob'], text: 'x', rounds: 2 }).id)).error, /needs 5 runs and today has 2/); assert.equal(calls.length, 0);
  office.pause(true); await office.draft('a reviewer'); await office.draft('a reviewer'); await assert.rejects(office.draft('a reviewer'), /limit of 2/); office.close();
  const second = await open(await project(), () => say('hm')); for (const name of ['ana', 'bob']) await hire(second.office, name); await second.office.saveSettings({ dailyCostUsd: 0.015 });
  assert.match((await until(second.office, second.office.meeting({ bots: ['ana', 'bob'], text: 'x', rounds: 3 }).id)).error, /budget/); assert.equal(second.calls.length, 2); second.office.close();
});

test('a routine waits for its next time, and one that came with the project waits for your OK', async () => {
  let clock = new Date(2026, 9, 14, 15, 0); const cwd = await project(), { office, calls } = await open(cwd, () => say('ok'), { now: () => clock }), routine = { id: 'am', title: 'AM', prompt: 'look', every: 'day', at: '09:00', enabled: true };
  await hire(office, 'ana', { routines: [routine] }); office.routines(); await quiet(office); assert.equal(calls.length, 0, 'nine has already passed');
  await writeFile(join(cwd, '.maverick/office/bots/eve.md'), botFile(validBot({ id: 'eve', name: 'Eve', role: 'x', look: lookFor('eve'), routines: [routine] }))); await office.snapshot(); office.routines();
  clock = new Date(2026, 9, 15, 9, 5); office.routines(); await quiet(office); assert.deepEqual(calls.map(call => call.bot), ['ana']);
  assert.deepEqual((await office.snapshot()).bots.find(bot => bot.id === 'eve').waiting, ['am']); await office.saveBot({ id: 'eve', routines: [routine] });
  clock = new Date(2026, 9, 16, 9, 5); office.routines(); await quiet(office); assert.deepEqual(calls.map(call => call.bot).sort(), ['ana', 'ana', 'eve']); office.close();
});

test('a second window takes the office over once the first is gone, even after a crash', async () => {
  const cwd = await project(), first = await open(cwd, () => say('ok')); await hire(first.office, 'ana'); const second = await open(cwd, () => say('ok'));
  assert.equal((await second.office.snapshot()).owner, false); await until(first.office, (await first.office.create({ agent: 'ana', text: 'x' })).id); first.office.close();
  const state = await second.office.snapshot(); assert.equal(state.owner, true); assert.equal(state.jobs.length, 1, 'with the jobs the first one left'); second.office.close();
  const lock = join(cwd, '.maverick/office/state/lock.json'); await writeFile(lock, '{"pid":1}'); await utimes(lock, new Date(0), new Date(0));
  const third = await open(cwd, () => say('ok')); assert.equal((await third.office.snapshot()).owner, true); third.office.close();
});

test('the HQ runs on its own, needs its token to change anything and streams what happens', async () => {
  const cwd = await project({ config: { trusted: [] } }), hq = await startHq({ cwd, options: { pace: 0 } }), base = hq.address;
  try {
    const html = await (await globalThis.fetch(base)).text(), token = html.match(/name="lens-token" content="(\w+)"/)[1]; assert.match(html, /id="i-send"/, 'the icons are in the page');
    for (const path of ['/hq.js', '/hq.css', '/views/office.js', '/office/scene.js', '/engine-picker.js']) assert.equal((await globalThis.fetch(base + path)).status, 200, path);
    const post = (path, body, headers = { 'x-lens-token': token }) => globalThis.fetch(`${base}/api/${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
    assert.equal((await post('office/team', { team: 'duo' }, {})).status, 403); assert.equal((await post('office/team', { team: 'duo' }, { 'x-lens-token': token, origin: 'https://evil.example' })).status, 403); assert.equal((await post('office/settings', { knowledge: 'x'.repeat(2e6) })).status, 413);
    const abort = new globalThis.AbortController(), stream = await globalThis.fetch(`${base}/api/events`, { signal: abort.signal }); let seen = '';
    (async () => { for await (const chunk of stream.body) seen += Buffer.from(chunk).toString(); })().catch(() => {});
    assert.equal((await post('office/team', { team: 'duo' })).status, 200);
    const job = await (await post('office/job', { text: 'hello' })).json(); for (let i = 0; i < 400; i++) { if ((await (await globalThis.fetch(`${base}/api/office`)).json()).jobs.every(item => item.status === 'done')) break; await sleep(25); }
    const state = await (await globalThis.fetch(`${base}/api/office`)).json();
    assert.equal(state.bots.length, 2); assert.ok(state.catalog.roles.length >= 10); assert.equal(state.jobs.find(item => item.id === job.id).status, 'done'); assert.match(seen, /event: office/);
    assert.equal((await post('office/nope', {})).status, 404); assert.equal((await globalThis.fetch(`${base}/api/office/replay?day=../x`)).status, 400); assert.equal((await globalThis.fetch(`${base}/../package.json`)).status, 404);
    await assert.rejects(startHq({ cwd }), /already running/); assert.equal((await hqStatus(cwd)).url, base); assert.equal((await hqStatus(await project())).running, false);
    const lens = await startLens({ cwd, port: await freePort(), watch: false }), { port } = lens.address();
    assert.equal((await (await globalThis.fetch(`http://127.0.0.1:${port}/api/hq`)).json()).url, base, 'Lens knows the way to it'); assert.equal((await globalThis.fetch(`http://127.0.0.1:${port}/api/office`)).status, 404); lens.close(); lens.closeAllConnections();
    abort.abort();
  } finally { await hq.stop(); }
  assert.equal((await hqStatus(cwd)).running, false); await rm(cwd, { recursive: true, force: true });
});

test('two projects have their HQ open at once, and a port you choose is not swapped', async () => {
  const one = await startHq({ cwd: await project() }), two = await startHq({ cwd: await project() });
  try { assert.notEqual(one.address, two.address); await assert.rejects(startHq({ cwd: await project(), port: Number(new globalThis.URL(one.address).port) }), /in use/); } finally { await one.stop(); await two.stop(); }
});

test('hq status and stop never touch a process that is not the HQ', async () => {
  const cwd = await project(); await mkdir(join(cwd, '.maverick/office/state'), { recursive: true });
  await writeFile(join(cwd, '.maverick/office/state/lock.json'), JSON.stringify({ pid: process.ppid, url: 'http://127.0.0.1:9' }));
  assert.equal((await hqStatus(cwd)).running, false); assert.deepEqual(await stopHq(cwd), { stopped: false });
  const { output } = await captureOutput(() => main(['hq', 'status', '--json'], cwd)); assert.deepEqual(JSON.parse(output), { running: false });
});
