import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, openSync } from 'node:fs';
import { mkdir, readFile, realpath } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { URL } from 'node:url';
import { main } from '../cli.js';
import { packageRoot, packageVersion } from '../core/util.js';
import { createStore } from '../office/store.js';
import { createAgentHub } from './agents.js';
import { createOfficeHub } from './hq-office.js';
import { asset, isLoopback, json, page, refused, requestBody } from './local-http.js';

// Maverick HQ: the office as an app of its own. It needs no Lens and no browser: bots and routines
// go on while its process runs, in a terminal or in the background. One HQ runs per project.

const ui = new URL('./ui/', import.meta.url);
export const HQ_PORT = 4180;
const PORTS = 40;

async function listen(server, host, port) {
  const first = port ?? HQ_PORT;
  for (let next = first; ; next++) {
    try { await new Promise((resolve, reject) => { server.once('error', reject); server.listen(next, host, () => { server.off('error', reject); resolve(); }); }); return next; }
    // A port you chose is yours to fix; the usual one moves on, so several projects can have their HQ open.
    catch (error) { if (error.code !== 'EADDRINUSE' || port !== undefined || next - first >= PORTS) throw error.code === 'EADDRINUSE' ? new Error(`port ${next} is in use; choose another with --port`) : error; }
  }
}

export async function startHq({ cwd, host = '127.0.0.1', port, options = {} } = {}) {
  if (!isLoopback(host)) throw new Error('HQ host must be loopback-only');
  if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new Error('HQ port must be between 1 and 65535');
  const token = randomBytes(24).toString('hex'), root = await realpath(cwd), clients = new Map(), visible = new Map();
  const broadcast = (event, data = {}) => { for (const client of clients.keys()) client.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
  const office = createOfficeHub({ cwd, broadcast, options: { ...options, watched: () => [...clients.values()].some(page => visible.get(page)) } }), agents = createAgentHub({ cwd, main });
  const engine = await office.open();
  if (!engine.isOwner()) { await office.close(); throw Object.assign(new Error('Maverick HQ is already running for this project'), { code: 'HQ_RUNNING' }); }
  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost'), path = url.pathname;
    try {
      // Programs on this machine start a flow with its own token. A browser always says where it comes from, so no web page can.
      const hook = req.method === 'POST' && /^\/api\/hooks\/([a-z0-9][a-z0-9-]{0,40})$/.exec(path);
      if (hook) {
        if (!isLoopback(req.headers.host) || req.headers.origin || req.headers['sec-fetch-site']) return json(res, 403, { error: 'Not allowed' });
        const secret = String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''); return json(res, 202, await office.hook(hook[1], secret, await requestBody(req), req.headers['idempotency-key']));
      }
      if (refused(req, res, token)) return undefined;
      if (path === '/api/health') return json(res, 200, { app: 'maverick-hq', pid: process.pid, root, version: packageVersion });
      if (path === '/api/project') return json(res, 200, { name: basename(root), root, version: packageVersion });
      // Which pages someone is looking at: alerts are for when nobody is.
      if (path === '/api/office/visible' && req.method === 'POST') { const body = await requestBody(req); if (/^[\w-]{8,40}$/.test(body.page || '')) visible.set(body.page, body.visible === true); return json(res, 200, {}); }
      if (path === '/api/office/file' && req.method === 'GET') {
        const { type, data } = await office.file(url.searchParams.get('id'), url.searchParams.get('name')), image = type.startsWith('image/');
        res.writeHead(200, { 'content-type': image ? type : 'application/octet-stream', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", 'cache-control': 'no-store', ...(!image && { 'content-disposition': 'attachment' }) }); return res.end(data);
      }
      if (/^\/api\/office(?:\/|$)/.test(path)) return json(res, 200, await office.handle(req.method, path.slice('/api/office/'.length), url.searchParams, () => requestBody(req, /\/(?:job|mission|job\/reply)$/.test(path) ? 45 * 1024 * 1024 : undefined)));
      if (path === '/api/agents' && req.method === 'GET') return json(res, 200, await agents.providers());
      if (path === '/api/agents/models' && req.method === 'GET') return json(res, 200, await agents.models(url.searchParams.get('provider')));
      if (path === '/api/agents/trust' && req.method === 'POST') return json(res, 200, await agents.trust(await requestBody(req)));
      if (path === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' }); res.write('event: ready\ndata: {}\n\n');
        const pageId = url.searchParams.get('page'); clients.set(res, pageId); req.once('close', () => { clients.delete(res); visible.delete(pageId); }); return undefined;
      }
      if (path === '/' && req.method === 'GET') {
        // The icons are the ones of Lens: one set, kept in its page.
        const [html, lens] = await Promise.all([readFile(new URL('./hq.html', ui), 'utf8'), readFile(new URL('./index.html', ui), 'utf8')]);
        return page(res, html.replace('<!-- icons -->', lens.match(/<svg width="0"[\s\S]*?\n<\/svg>/)?.[0] || ''), token);
      }
      if (req.method === 'GET' && await asset(res, ui, path)) return undefined;
      return json(res, 404, { error: 'Not found' });
    } catch (error) { if (!res.headersSent) json(res, error.status || (/not found/i.test(error.message) ? 404 : 500), { error: error.message }); return undefined; }
  });
  let chosen; try { chosen = await listen(server, host, port); } catch (error) { await office.close(); throw error; }
  const address = `http://${host}:${chosen}`; await engine.announce(address);
  let stopping = null;
  /** Ends open pages, stops the runs (their jobs go back to the queue) and frees the office. */
  const stop = () => (stopping ??= (async () => { await office.close(); agents.close(); for (const client of clients.keys()) client.end(); await new Promise(done => { server.close(done); server.closeAllConnections(); }); })());
  return { server, address, stop };
}

/** Who answers at the address in the lock. A stale file or another program on that port is not an HQ. */
export async function hqStatus(cwd) {
  const lock = await createStore(cwd).running(); if (!lock?.url || !isLoopback(new URL(lock.url).host)) return { running: false };
  try { const health = await (await globalThis.fetch(`${lock.url}/api/health`, { signal: globalThis.AbortSignal.timeout(1500) })).json(); if (health.app === 'maverick-hq' && health.pid === lock.pid && health.root === await realpath(cwd)) return { running: true, url: lock.url, pid: lock.pid, version: health.version }; } catch { /* not answering */ }
  return { running: false };
}
/** Starts an HQ that outlives this process, unless one runs already. Its output goes to a log in the office folder. */
export async function openHq(cwd, { port } = {}) {
  const now = await hqStatus(cwd); if (now.running) return { ...now, started: false };
  const state = createStore(cwd).state, log = join(state, 'hq.log'); await mkdir(state, { recursive: true }); await createStore(cwd).prepare();
  const out = openSync(log, 'w'), child = spawn(process.execPath, [join(packageRoot, 'bin', 'maverick.js'), 'hq', 'serve', ...(port ? ['--port', String(port)] : [])], { cwd, detached: true, stdio: ['ignore', out, out] }); closeSync(out); child.unref();
  let gone = false; child.once('exit', () => { gone = true; }); child.once('error', () => { gone = true; });
  for (let i = 0; i < 80; i++) { await sleep(150); const status = await hqStatus(cwd); if (status.running) return { ...status, started: true }; if (gone) break; }
  throw Object.assign(new Error(`Maverick HQ did not start: ${(await readFile(log, 'utf8').catch(() => '')).trim().split('\n').at(-1) || 'no output'}`), { status: 500 });
}
/** Stops the HQ of this project, and only a process that proved to be it. */
export async function stopHq(cwd) {
  const status = await hqStatus(cwd); if (!status.running) return { stopped: false };
  process.kill(status.pid, 'SIGTERM');
  for (let i = 0; i < 60; i++) { await sleep(100); if (!(await hqStatus(cwd)).running) return { stopped: true, pid: status.pid }; }
  throw new Error(`Maverick HQ (process ${status.pid}) did not stop`);
}
