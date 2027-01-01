import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';

// What every local Maverick server does the same way: loopback only, a token on every write, static
// files by checked name and a strict page policy. See site/lens/security.md.

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const TYPES = { '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const ASSET = /^\/(?:[a-z0-9-]+\/)?[a-z0-9-]+\.(?:js|css|svg)$/;
const POLICY = "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; frame-ancestors 'none'";
const hostOf = value => String(value || '').replace(/:\d+$/, '').toLowerCase();

export const isLoopback = host => LOOPBACK.has(hostOf(host));
export function json(res, status, body) { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); }
export async function requestBody(req, limit = 1024 * 1024) {
  const chunks = []; let size = 0;
  // The rest of a body that is too long is read and dropped, so the page gets the answer and not a broken connection.
  for await (const chunk of req) { size += chunk.length; if (size <= limit) chunks.push(chunk); }
  if (size > limit) throw Object.assign(new Error('That is too long.'), { status: 413 });
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { return {}; }
}
/** Refuses what does not come from this machine's own page. True when the request was answered here. */
export function refused(req, res, token) {
  if (!isLoopback(req.headers.host)) { res.writeHead(421); res.end('Misdirected request'); return true; }
  let origin = null; try { origin = req.headers.origin && new URL(req.headers.origin).host; } catch { origin = 'invalid'; }
  if (req.method !== 'GET' && (req.headers['x-lens-token'] !== token || (origin && !isLoopback(origin)))) { json(res, 403, { error: 'Missing or invalid token. Reload the page.' }); return true; }
  return false;
}
export async function asset(res, ui, pathname) {
  if (!ASSET.test(pathname)) return false;
  const body = await readFile(new URL(`.${pathname}`, ui)).catch(() => null); if (body === null) return false;
  res.writeHead(200, { 'content-type': TYPES[pathname.slice(pathname.lastIndexOf('.'))], 'cache-control': 'no-store' }); res.end(body); return true;
}
export function page(res, html, token) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': POLICY }); res.end(html.replace('<meta charset="utf-8">', `<meta charset="utf-8"><meta name="lens-token" content="${token}">`)); }
