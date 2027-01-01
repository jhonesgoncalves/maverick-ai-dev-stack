import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { startHq } from '../src/lens/hq.js';
import { ROLES, TEAMS } from '../src/office/catalog.js';
import { createStore, day, validBot, validSettings } from '../src/office/store.js';

// A disposable project whose bots really edit files and really fail a test, through a small script
// that plays the AI. The docs use it for what a rehearsal cannot show: a change, its checks, numbers.

const BEFORE = `export function list(orders) {\n  return orders;\n}\n\nexport function total(order) {\n  return order.items.reduce((sum, item) => sum + item.price, 0);\n}\n`;
const after = broken => `/** One page of orders, newest first, after a cursor. */\nexport function list(orders, limit = 20, after = null) {\n  const start = after ? orders.findIndex(order => order.id === after) + 1 : 0;\n  return orders.slice(start, start + limit)${broken ? '.length' : ''};\n}\n\nexport function total(order) {\n  return order.items.reduce((sum, item) => sum + item.price * (item.quantity ?? 1), 0);\n}\n`;
const ACTOR = `import { readFileSync, writeFileSync } from 'node:fs';
const prompt = readFileSync(0, 'utf8'), end = (text, more = {}) => console.log(text + '\\n\\n\`\`\`office\\n' + JSON.stringify({ status: 'done', summary: text, ...more }) + '\\n\`\`\`');
await new Promise(done => setTimeout(done, 500));
if (prompt.includes('## The change to review')) end('I read the change. It does what was asked and the edge cases are covered.', { verdict: 'approve' });
else if (prompt.includes('You can read the project. You cannot')) end('Orders live in \`src/orders.js\`.');
else { const again = /checks fail on your change|Comments on your change/.test(prompt); writeFileSync('src/orders.js', again ? ${JSON.stringify(after(false))} : ${JSON.stringify(after(true))}); end(again ? 'The page is a list again, and the checks pass.' : 'Orders now come in pages of 20.', { files: ['src/orders.js'] }); }
`;

export async function startHqDemo({ port } = {}) {
  const sandbox = await mkdtemp(join(tmpdir(), 'maverick-hq-demo-')), cwd = join(sandbox, 'northstar-orders'), previous = process.env.MAVERICK_HOME;
  process.env.MAVERICK_HOME = join(sandbox, 'home');
  const write = async (path, body) => { await mkdir(dirname(join(cwd, path)), { recursive: true }); await writeFile(join(cwd, path), body); }, git = (...args) => execFileSync('git', args, { cwd, stdio: 'ignore' });
  await writeFile(join(sandbox, 'actor.mjs'), ACTOR, { flag: 'w' });
  await write('package.json', JSON.stringify({ name: 'northstar-orders', type: 'module', scripts: { test: 'node --test' } }, null, 2)); await write('src/orders.js', BEFORE);
  await write('src/orders.test.js', `import test from 'node:test';\nimport assert from 'node:assert';\nimport { list, total } from './orders.js';\n\ntest('lists', () => assert.ok(Array.isArray(list([1, 2], 1))));\ntest('totals', () => assert.equal(total({ items: [{ price: 2 }] }), 2));\n`);
  await write('.maverick/config.json', JSON.stringify({ version: 1, runtime: { trusted: ['demo'], maxPermission: 'edit', default: { provider: 'demo' }, custom: [{ id: 'demo', name: 'Demo', command: `"${process.execPath}" "${join(sandbox, 'actor.mjs')}"`, permissions: ['read-only', 'edit'] }] } }, null, 2));
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('-c', 'user.name=Ada Rivera', '-c', 'user.email=ada@northstar.example', 'commit', '-qm', 'feat: orders');
  const store = createStore(cwd), squad = TEAMS.find(team => team.id === 'product-squad'), role = id => ROLES.find(item => item.id === id), idOf = id => role(id).name.toLowerCase();
  await store.saveSettings(validSettings({ name: 'Northstar HQ', mode: 'live' }));
  for (const id of squad.roles) { const { category: _category, tagline: _tagline, ...bot } = role(id); await store.saveBot(validBot({ ...bot, id: idOf(id), ...(squad.reviewers[id] && { reviewer: idOf(squad.reviewers[id]) }) })); }
  // Two fictional weeks for the numbers.
  const days = {}; for (let back = 13; back > 0; back--) { const at = new Date(); at.setDate(at.getDate() - back); const weekend = [0, 6].includes(at.getDay()), scale = weekend ? 0 : 3 + (back * 7) % 6, bots = {}; let runs = 0, cost = 0, tokens = 0; for (const [index, id] of ['bolt', 'hawk', 'tess', 'maestro', 'quill', 'blue'].entries()) { const mine = Math.max(0, Math.round(scale * (1 - index * 0.14)) - (back + index) % 3); if (!mine) continue; bots[id] = { runs: mine, done: Math.ceil(mine * 0.7), back: index === 0 || index === 2 ? Math.floor(mine * 0.25) : 0, failed: (back + index) % 9 === 0 ? 1 : 0, applied: index === 0 ? Math.floor(mine * 0.5) : 0, tokens: mine * (84000 - index * 9000), cost: mine * (0.21 - index * 0.02) }; runs += mine; cost += bots[id].cost; tokens += bots[id].tokens; } days[day(at)] = { jobs: runs, cost, tokens, bots }; }
  await store.saveState({ version: 1, jobs: [], days });
  const hq = await startHq({ cwd, port, options: { notifier: { desktop() {}, push: async () => {} } } });
  return { address: hq.address, async stop() { await hq.stop(); if (previous === undefined) delete process.env.MAVERICK_HOME; else process.env.MAVERICK_HOME = previous; await rm(sandbox, { recursive: true, force: true }); } };
}
