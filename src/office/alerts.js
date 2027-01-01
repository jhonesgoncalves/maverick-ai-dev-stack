import { spawn } from 'node:child_process';
import { URL } from 'node:url';

// Telling you when nobody is looking at the page: a notification on this computer, and, if you set
// an address, a message to it. The text is only who and what; never code, answers or paths.

const quiet = (bin, args) => { try { const child = spawn(bin, args, { stdio: 'ignore', detached: false }); child.on('error', () => {}); child.unref(); } catch { /* no notifier on this system */ } };
export function desktop(title, text) {
  // The words travel as arguments, never inside a script.
  if (process.platform === 'darwin') quiet('osascript', ['-e', 'on run argv', '-e', 'display notification (item 2 of argv) with title (item 1 of argv)', '-e', 'end run', title, text]);
  else if (process.platform === 'linux') quiet('notify-send', ['--app-name=Maverick HQ', '--', title, text]);
}

/** An address for alerts: https, or this machine. Slack, Discord, Teams and ntfy are recognized by their host. */
export function pushTarget(address) {
  let url; try { url = new URL(address); } catch { throw Object.assign(new Error('That is not a web address.'), { status: 400 }); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw Object.assign(new Error('Use an https:// address.'), { status: 400 });
  if (url.username || url.password) throw Object.assign(new Error('Leave user names and passwords out of the address.'), { status: 400 });
  const host = url.hostname, kind = host === 'hooks.slack.com' || host.endsWith('.webhook.office.com') ? 'text' : /(^|\.)discord(app)?\.com$/.test(host) ? 'discord' : host === 'ntfy.sh' || host.startsWith('ntfy.') ? 'ntfy' : 'json';
  return { url, kind, host };
}
export async function push(address, title, text) {
  const { url, kind } = pushTarget(address), line = `${title}: ${text}`;
  const body = kind === 'ntfy' ? line : JSON.stringify(kind === 'text' ? { text: line } : kind === 'discord' ? { content: line, allowed_mentions: { parse: [] } } : { title, text });
  const response = await globalThis.fetch(url, { method: 'POST', headers: { 'content-type': kind === 'ntfy' ? 'text/plain; charset=utf-8' : 'application/json' }, body, redirect: 'error', signal: globalThis.AbortSignal.timeout(8000) });
  if (!response.ok) throw Object.assign(new Error(`The address answered ${response.status}.`), { status: 502 });
}
