import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { buildProjectIndex, createIndexCache } from '../src/core/lens-index.js';
import { buildGraph, createResolver } from '../src/intel/graph.js';
import { startLens } from '../src/lens/server.js';

async function project(files) {
  const cwd = await mkdtemp(join(tmpdir(), 'maverick-lens-refresh-'));
  for (const [path, body] of Object.entries(files)) { await mkdir(join(cwd, path, '..'), { recursive: true }); await writeFile(join(cwd, path), body); }
  return cwd;
}
async function lens(cwd, options = {}) {
  const port = 40000 + Math.floor(Math.random() * 20000), server = await startLens({ cwd, port, ...options }), base = `http://127.0.0.1:${port}`;
  const token = (await (await globalThis.fetch(base)).text()).match(/name="lens-token" content="(\w+)"/)[1];
  const abort = new globalThis.AbortController(), events = { changed: 0 };
  const listen = async () => {
    const response = await globalThis.fetch(`${base}/api/events`, { signal: abort.signal });
    (async () => { for await (const chunk of response.body) events.changed += (Buffer.from(chunk).toString().match(/event: changed/g) || []).length; })().catch(() => {});
  };
  return { events, listen, get: path => globalThis.fetch(base + path).then(res => res.json()), post: path => globalThis.fetch(base + path, { method: 'POST', headers: { 'x-lens-token': token }, body: '{}' }), close: async () => { abort.abort(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(cwd, { recursive: true, force: true }); } };
}

test('concurrent refreshes share one follow-up build and still see the latest change', async () => {
  const app = await lens(await project({ 'a.js': 'export const a = 1;' }), { watch: false });
  try {
    await app.listen();
    const before = (await app.get('/api/project')).generatedAt;
    const replies = await Promise.all(Array.from({ length: 12 }, () => app.post('/api/refresh')));
    assert.ok(replies.every(reply => reply.status === 204));
    await sleep(100);
    // All twelve may not arrive while the first build runs, but they can never each start one.
    assert.ok(app.events.changed >= 1 && app.events.changed < 12, `${app.events.changed} builds`);
    assert.notEqual((await app.get('/api/project')).generatedAt, before);
  } finally { await app.close(); }
});

test('file changes rebuild on demand when no page is open, and ignored folders never do', async () => {
  const cwd = await project({ 'a.js': 'export const a = 1;', 'dist/x.js': '', '.claude/worktrees/w/a.js': '' }), app = await lens(cwd);
  try {
    await sleep(700); // events for the files just created may still arrive
    const first = await app.get('/api/project');
    await writeFile(join(cwd, 'dist/x.js'), '1'); await writeFile(join(cwd, '.claude/worktrees/w/a.js'), '1');
    await sleep(900);
    assert.equal((await app.get('/api/project')).generatedAt, first.generatedAt);
    await writeFile(join(cwd, 'b.js'), "import './a.js';");
    let next; for (let i = 0; i < 40; i++) { await sleep(150); next = await app.get('/api/project'); if (next.modules.length > 1) break; }
    assert.deepEqual(next.modules.map(item => item.path), ['a.js', 'b.js']);
  } finally { await app.close(); }
});

test('a cached index equals a fresh one after edits, additions and removals', async () => {
  const cwd = await project({ 'a.js': "import './b.js';", 'b.js': '', 'A.cs': 'namespace App.Core;\n', 'B.cs': 'using App.Core;\n', 'docs/one.md': '# One\ntext', 'docs/two.md': '# Two' });
  try {
    const cache = createIndexCache(), plain = async options => { const index = await buildProjectIndex(cwd, options); delete index.generatedAt; return index; };
    assert.deepEqual(await plain({ cache }), await plain());
    await writeFile(join(cwd, 'a.js'), "import './c.js';\n"); await writeFile(join(cwd, 'c.js'), ''); await rm(join(cwd, 'b.js'));
    await writeFile(join(cwd, 'docs/one.md'), '# Changed\ntext'); await rm(join(cwd, 'docs/two.md'));
    await utimes(join(cwd, 'a.js'), new Date(), new Date(Date.now() + 5000));
    const cached = await plain({ cache });
    assert.deepEqual(cached, await plain());
    assert.deepEqual(cached.couplings.map(item => `${item.from}>${item.to}`).sort(), ['B.cs>A.cs', 'a.js>c.js']);
    assert.deepEqual(cached.docs.map(item => item.title), ['Changed']);
    assert.equal(cache.docs.size, 1);
    const sources = new Map(), graph = await buildGraph(cwd, { sources });
    assert.deepEqual((await createResolver(cwd, graph.files, sources))('C#', 'App.Core', 'B.cs'), ['A.cs']);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test('a huge document is cut, and documents of other checkouts are left out', async () => {
  const cwd = await project({ 'big.txt': `# Big\n${'x'.repeat(2 * 1024 * 1024)}`, 'small.md': '# Small', '.claude/worktrees/w/README.md': '# Copy' });
  try {
    const { docs } = await buildProjectIndex(cwd), big = docs.find(item => item.path === 'big.txt');
    assert.deepEqual(docs.map(item => item.path).sort(), ['big.txt', 'small.md']);
    assert.equal(big.content.length, 256 * 1024); assert.equal(big.truncated, true); assert.equal(big.title, 'Big');
    assert.equal((await readFile(join(cwd, 'big.txt'), 'utf8')).length, 2 * 1024 * 1024 + 6);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});
