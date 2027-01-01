// Captures Maverick Lens screenshots for the docs site from the fictional lens:example project.
// Usage: npm run docs:shots [-- <name>…]   (names limit it to some shots; needs Playwright's Chromium: npx playwright install chromium)
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { startHqDemo } from './hq-demo.mjs';

const port = 4176;
const base = `http://127.0.0.1:${port}/`, hq = `http://127.0.0.1:${port + 10}/`;
const out = 'site/public/screens';
const office = (page, path, body) => page.evaluate(([path, body]) => globalThis.fetch(`/api/office/${path}`, { method: 'POST', headers: { 'x-lens-token': globalThis.document.querySelector('meta[name=lens-token]').content }, body: JSON.stringify(body) }).then(reply => reply.json()), [path, body]);
const until = async (page, ready) => { for (let i = 0; i < 100; i++) { if (ready(await page.evaluate(() => globalThis.fetch('/api/office').then(reply => reply.json())))) return; await page.waitForTimeout(400); } throw new Error('the office did not get there in time'); };
// Maverick HQ rehearses in the example project, so these jobs are simulated. The order matters: each shot builds on the last.
const shots = [
  ['hq', { app: 'hq', after: async page => { await office(page, 'job', { text: 'Add cursor pagination to the orders endpoint' }); await page.waitForTimeout(13500); } }],
  ['hq-work', { app: 'hq', after: async page => { await page.click('[data-tab=work]'); await page.waitForTimeout(5000); } }],
  ['hq-needs-you', { app: 'hq', after: async page => { await office(page, 'job', { agent: 'quill', text: 'Ask me which tone the release notes should have' }); await page.waitForFunction(() => globalThis.document.querySelector('.of-tabs em.hot'), null, { timeout: 40000 }); await page.click('[data-tab=inbox]'); await page.waitForTimeout(6000); } }],
  ['hq-meeting', { app: 'hq', after: async page => { await until(page, state => !state.jobs.some(job => ['queued', 'running'].includes(job.status))); const job = await office(page, 'meeting', { bots: ['maestro', 'blue', 'bolt', 'hawk'], text: 'Is the pagination change ready to release?' }); await page.click('[data-tab=work]'); await page.click(`[data-act=job][data-id="${job.id}"]`); await page.waitForTimeout(8500); } }],
  ['hq-hire', { app: 'hq', after: page => page.click('[data-act=hire]') }],
  ['hq-bot', { app: 'hq', after: async page => { await page.click('[data-act=hire]'); await page.click('[data-role=frontend]'); } }],
  ['hq-settings', { app: 'hq', after: page => page.click('[data-act=settings]') }],
  ['hq-mission', { app: 'hq', after: async page => { await page.click('[data-act=missions]'); await page.click('[data-run=bug]'); await page.fill('[name=b0]', 'The export button downloads an empty file'); await page.fill('[name=b1]', 'A CSV with the orders on the screen'); } }],
  ['hq-board', { app: 'hq', after: async page => { for (const [agent, text] of [['bolt', 'Export orders as CSV'], ['tess', 'Cover the refund rules with tests'], ['blue', 'Plan the move to Postgres 17']]) await office(page, 'job', { agent, text, later: true }); await office(page, 'job', { agent: 'bolt', text: 'Totals ignore the quantity' }); await office(page, 'job', { agent: 'tess', text: 'Find flaky tests' }); await page.click('[data-view=board]'); await page.waitForTimeout(1500); } }],
  ['hq-flow', { app: 'hq', after: async page => { await office(page, 'flow/library', { id: 'bug-to-fix' }); await page.click('[data-view=flows]'); await page.click('.fl-open[data-id=bug-to-fix]'); await page.click('[data-node=fix]'); await page.waitForTimeout(600); } }],
  ['hq-flow-run', { app: 'hq', after: async page => { await office(page, 'flow/library', { id: 'bug-to-fix' }); const list = await page.evaluate(() => globalThis.fetch('/api/office/flows').then(reply => reply.json())), { id } = list.flows.find(item => item.name.startsWith('From bug')), run = await office(page, 'flow/run', { id, inputs: { bug: 'The total is wrong with two items' } }); await page.click('[data-view=flows]'); await page.click(`.fl-open[data-id=${id}]`); await page.waitForSelector('.fl-runbar .of-ask', { timeout: 60000 }); await office(page, 'flow/answer', { run: run.id, step: 'ask', button: 'apply' }); await page.waitForSelector('.fl-now.done'); await page.click('[data-node=fix]'); await page.waitForTimeout(600); } }],
  ['hq-flow-results', { app: 'hq', after: async page => { const { id } = (await page.evaluate(() => globalThis.fetch('/api/office/flows').then(reply => reply.json()))).flows.find(item => item.last.length); await page.click('[data-view=flows]'); await page.click(`.fl-open[data-id=${id}]`); await page.click('[data-node=ask]'); await page.click('.fl-field [data-fl=pick]'); await page.waitForTimeout(500); } }],
  ['hq-routines', { app: 'hq', after: async page => { const at = plus => { const time = new Date(Date.now() + plus * 36e5); return `${String(time.getHours()).padStart(2, '0')}:00`; }, all = [0, 1, 2, 3, 4, 5, 6]; for (const [entry, times] of [['morning-brief', [at(3)]], ['weekly-safety', [at(9)]], ['weekly-meeting', [at(15)]]]) { const { flow } = await office(page, 'flow/library', { id: entry }); flow.nodes[0].config.schedule = { every: 'day', times, days: all }; await office(page, 'flow', { flow }); await office(page, 'flow/turn', { id: flow.id, on: true }); } const { flow } = await office(page, 'flow/library', { id: 'watch-commits' }); await office(page, 'flow/turn', { id: flow.id, on: true }); await page.click('[data-view=flows]'); await page.click('.fl-tabs [data-tab=routines]'); await page.waitForTimeout(500); } }],
  ['hq-connections', { app: 'hq', after: async page => { await page.click('[data-view=flows]'); await page.click('.fl-tabs [data-tab=connections]'); await page.waitForTimeout(300); } }],
  // These two need bots that really change files: a disposable project with a script that plays the AI.
  ['hq-change', { app: 'demo', after: async page => { const job = await office(page, 'job', { agent: 'bolt', text: 'Paginate the orders list' }); await until(page, state => state.jobs.find(item => item.id === job.id).status === 'done'); await page.click('[data-tab=work]'); await page.click(`[data-act=job][data-id="${job.id}"]`); await page.click('[data-act=read]'); await page.click('.of-rows .a >> nth=2'); await page.fill('.of-write textarea', 'What if that order was deleted? Start from the top instead of skipping everything.'); await page.keyboard.press('Enter'); } }],
  ['hq-numbers', { app: 'demo', after: async page => { await page.click('[data-view=numbers]'); await page.waitForSelector('.of-bars'); } }],
  ['hq-engines', { app: 'hq', after: page => page.click('[data-act=engines]') }],
  ['hq-photo', { app: 'hq', after: async page => { await page.click('[data-act=photo]'); await page.click('[data-size=story]'); await page.waitForTimeout(1200); } }],
  ['hq-night', { app: 'hq', after: async page => { await office(page, 'settings', { theme: 'night' }); await office(page, 'job', { text: 'Write the release notes' }); await page.waitForTimeout(12000); } }],
  ['hq-blueprint', { app: 'hq', after: async page => { await office(page, 'settings', { theme: 'blueprint' }); await page.waitForTimeout(3000); } }],
  ['lens-inbox', { hash: '/inbox' }],
  ['lens-tasks', { hash: '/tasks' }],
  ['lens-board', { hash: '/tasks?view=board' }],
  ['lens-task', { hash: '/tasks/add-orders-pagination' }],
  ['lens-subtasks', { hash: '/tasks/add-orders-pagination/subtasks' }],
  ['lens-gates', { hash: '/tasks/fix-order-export/gates' }],
  ['lens-gates-failing', { hash: '/tasks/harden-payment-webhooks/gates' }],
  ['lens-runs', { hash: '/runs?kind=agents' }],
  ['lens-flow-runs', { hash: '/runs?kind=flows' }],
  ['lens-agents', { hash: '/agents' }],
  ['lens-new-task', { hash: '/inbox', after: page => page.keyboard.press('n') }],
  ['lens-palette', { hash: '/inbox', after: page => page.keyboard.press('Meta+K') }],
  ['lens-capabilities', { hash: '/capabilities' }],
  ['lens-settings', { hash: '/settings' }],
  ['lens-scorecard', { hash: '/scorecard' }],
  ['lens-holdouts', { hash: '/holdouts' }],
  ['lens-loops', { hash: '/loops' }],
  ['lens-yield', { hash: '/loops/add-orders-pagination/20261012-090000-f002' }],
  ['lens-holdout-gap', { hash: '/loops/repair-cursor-boundary/20261012-110000-f004' }],
  ['lens-cli', { hash: '/cli' }],
  ['devtools-overview', { hash: 'devtools/overview' }],
  ['devtools-routes', { hash: 'devtools/routes' }],
  ['devtools-route-detail', { hash: 'devtools/routes', after: page => page.getByText('/api/orders/export').first().click() }],
  ['devtools-palette', { hash: 'devtools/overview', after: page => page.keyboard.press('Meta+K') }],
  ['devtools-coupling', { hash: 'devtools/coupling' }],
  ['devtools-hotspots', { hash: 'devtools/hotspots' }],
  ['devtools-impact', { hash: 'devtools/impact' }],
  ['devtools-integrations', { hash: 'devtools/integrations' }],
  ['devtools-team', { hash: 'devtools/team' }],
  ['devtools-findings', { hash: 'devtools/findings' }]
];

const wanted = process.argv.slice(2);
const chosen = shots.filter(([name]) => !wanted.length || wanted.some(item => name.startsWith(item)));
const demo = chosen.some(([, target]) => target.app === 'demo') ? await startHqDemo({ port: port + 20 }) : null;
const server = spawn(process.execPath, ['scripts/lens-example.mjs'], { env: { ...process.env, LENS_EXAMPLE_PORT: String(port), LENS_EXAMPLE_NO_OPEN: '1' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((resolve, reject) => {
  server.stdout.on('data', chunk => String(chunk).includes('is running') && resolve());
  server.once('exit', code => reject(new Error(`lens:example exited with ${code}`)));
});

await mkdir(out, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'dark' });
  for (const [name, target] of chosen) {
    await page.goto("about:blank");
    await page.goto(target.app === 'demo' ? demo.address : target.app ? hq : `${base}#${target.hash}`);
    await page.waitForSelector(target.app ? '.of-body' : '#app');
    if (target.app) await page.waitForTimeout(600);
    else if (target.hash.startsWith('devtools')) await page.waitForSelector('#devtools-root .dt', { state: 'attached', timeout: 10000 });
    else await page.waitForSelector('#view .page', { timeout: 10000 });
    await page.waitForTimeout(900);
    if (target.after) { await target.after(page); await page.waitForTimeout(600); }
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log(`✓ ${name}`);
  }
} finally {
  await browser.close();
  server.kill(); await demo?.stop();
}
