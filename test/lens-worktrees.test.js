import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { main } from '../src/cli.js';
import { captureOutput } from '../src/core/util.js';
import { buildProjectIndex } from '../src/core/lens-index.js';
import { startLens } from '../src/lens/server.js';
import { planTask } from './fixtures.js';

process.env.MAVERICK_HOME = await mkdtemp(join(tmpdir(), 'maverick-home-'));

const exec = promisify(execFile);
const identity = { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' };
const git = (cwd, ...args) => exec('git', args, { cwd, env: { ...process.env, ...identity } });
const maverick = (cwd, ...argv) => captureOutput(() => main(argv, cwd));

// A repository with two committed tasks: `orders` (planned, its one subtask pending) and `shipped`
// (finished), plus a worktree on the branch `feat`, where agents usually keep theirs.
async function repository() {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), 'maverick-lens-worktrees-')));
  await git(cwd, 'init', '-q', '-b', 'main');
  for (const slug of ['orders', 'shipped']) { await maverick(cwd, 'new', `Task ${slug}`, '--slug', slug, '--no-launch'); await planTask(cwd, slug); }
  await maverick(cwd, 'done', 'shipped', '--force', '--no-contracts');
  await git(cwd, 'add', '-A'); await git(cwd, 'commit', '-q', '-m', 'plan the tasks');
  const feat = join(cwd, '.claude/worktrees/feat');
  await git(cwd, 'worktree', 'add', '-q', '-b', 'feat', feat);
  return { cwd, feat };
}
const taskOf = async (cwd, id, options = { worktrees: true }) => (await buildProjectIndex(cwd, options)).tasks.find(task => task.id === id);

test('a task that a worktree has further along is shown from there', async () => {
  const { cwd, feat } = await repository();
  try {
    // The same files in both checkouts: a tie keeps the copy here.
    assert.equal((await taskOf(cwd, 'orders')).worktree, undefined);

    await maverick(feat, 'subtask', 'set', 'orders', '01', 'done', '--force');
    const there = await taskOf(cwd, 'orders');
    assert.deepEqual([there.stage, there.subtasks.done, there.worktree], ['verify', 1, { name: 'feat', branch: 'feat', path: feat, dir: join(feat, '.maverick/tasks/orders') }]);

    // An index built without the option (the MCP server's) reads this checkout only.
    const here = await taskOf(cwd, 'orders', {});
    assert.deepEqual([here.stage, here.subtasks.done, here.worktree], ['build', 0, undefined]);

    // A task finished here stays finished, whatever a worktree says.
    await maverick(feat, 'reopen', 'shipped');
    const shipped = await taskOf(cwd, 'shipped');
    assert.deepEqual([shipped.stage, shipped.worktree], ['done', undefined]);

    // A task only the worktree has is listed after the tasks of this checkout.
    await maverick(feat, 'new', 'Only there', '--slug', 'only-there', '--no-launch');
    const index = await buildProjectIndex(cwd, { worktrees: true });
    assert.deepEqual(index.tasks.map(task => task.id).sort(), ['only-there', 'orders', 'shipped']);
    assert.deepEqual([index.tasks.at(-1).id, index.tasks.at(-1).worktree.name], ['only-there', 'feat']);
    assert.deepEqual(index.worktrees, [{ name: 'feat', branch: 'feat', path: feat, taskRoot: join(feat, '.maverick/tasks') }]);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test('a worktree whose commit is already here brings nothing back, unless its task files changed since', async () => {
  const { cwd, feat } = await repository();
  try {
    await maverick(feat, 'subtask', 'set', 'orders', '01', 'done', '--force');
    await git(feat, 'add', '-A'); await git(feat, 'commit', '-q', '-m', 'build the orders task');
    // Committed there and not merged: this checkout does not have it yet.
    assert.equal((await taskOf(cwd, 'orders')).worktree.name, 'feat');

    await git(cwd, 'merge', '-q', '--ff-only', 'feat');
    assert.deepEqual([(await taskOf(cwd, 'orders')).stage, (await taskOf(cwd, 'orders')).worktree], ['verify', undefined]);

    // The subtask is reopened here: the merged worktree still says done, and must not win.
    await maverick(cwd, 'subtask', 'set', 'orders', '01', 'pending');
    const reopened = await taskOf(cwd, 'orders');
    assert.deepEqual([reopened.stage, reopened.subtasks.done, reopened.worktree], ['build', 0, undefined]);

    // New work in the worktree, not committed yet, counts again.
    await writeFile(join(feat, '.maverick/tasks/orders/EVIDENCE.md'), '# Evidence\n');
    const again = await taskOf(cwd, 'orders');
    assert.deepEqual([again.stage, again.worktree.name], ['review', 'feat']);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test('Lens shows a worktree task read-only and follows its files', async () => {
  const { cwd, feat } = await repository();
  await maverick(feat, 'subtask', 'set', 'orders', '01', 'done', '--force');
  await writeFile(join(feat, '.maverick/tasks/orders/NOTES.md'), '# Notes\nWritten in the worktree.\n');
  const port = 40000 + Math.floor(Math.random() * 20000), server = await startLens({ cwd, port }), base = `http://127.0.0.1:${port}`;
  try {
    const token = (await (await globalThis.fetch(base)).text()).match(/name="lens-token" content="(\w+)"/)[1];
    const get = path => globalThis.fetch(base + path).then(reply => reply.json());
    const post = (path, body) => globalThis.fetch(base + path, { method: 'POST', headers: { 'x-lens-token': token, 'content-type': 'application/json' }, body: JSON.stringify(body) });

    const detail = await get('/api/task?task=orders');
    assert.deepEqual([detail.stage, detail.subtasks[0].status, detail.worktree], ['verify', 'done', { name: 'feat', branch: 'feat', path: feat }]);
    assert.match((await get('/api/artifact?task=orders&file=NOTES.md')).content, /Written in the worktree/);
    assert.equal((await get('/api/task?task=shipped')).worktree, null);

    // Nothing changes the task from here: its files and its code are in the worktree.
    for (const [path, body] of [['/api/action', { action: 'verify', task: 'orders' }], ['/api/action', { action: 'subtask-set', task: 'orders', id: '01', status: 'pending' }], ['/api/task-flow/run', { task: 'orders' }], ['/api/task-flow/approval', { task: 'orders', gate: 'human-review' }], ['/api/agents/run', { task: 'orders', subtask: '01' }], ['/api/explain/answer', { task: 'orders', id: 'Q1', text: 'answer' }]]) {
      const reply = await post(path, body);
      assert.equal(reply.status, 409, path);
      assert.match((await reply.json()).error, /worked on in the feat worktree/);
    }
    assert.equal((await taskOf(feat, 'orders', {})).subtasks.done, 1);

    // The worktree is inside a dot folder Lens does not watch, but its task files are followed.
    await sleep(700); // events for the files just created may still arrive
    await writeFile(join(feat, '.maverick/tasks/orders/EVIDENCE.md'), '# Evidence\n');
    let task; for (let i = 0; i < 40; i++) { await sleep(150); task = (await get('/api/project')).tasks.find(item => item.id === 'orders'); if (task.stage !== 'verify') break; }
    assert.deepEqual([task.stage, task.worktree.name], ['review', 'feat']);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(cwd, { recursive: true, force: true }); }
});
