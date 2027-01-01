import { copyFile, cp, lstat, mkdir, readdir, rm, symlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { executeCommand } from '../core/project-tools.js';
import { exists } from '../core/util.js';
import { git } from '../loop/git.js';
import { runProcess } from '../runtime/process.js';
import { noteLent } from './workspace.js';

// The office runs the project's own checks on a bot's work, so "done" means they passed and not
// that a bot said so. They run in the bot's private checkout, which borrows the dependencies you
// already installed.

const SKIPPED = new Set(['.cache', '.vite', '.vite-temp']);
/**
 * Lends installed packages to a checkout: a folder of its own whose entries are links. Installing or
 * deleting there removes links, never your packages. A bot that can run any command could still write
 * through a link, so it gets a copy instead (free of space where the disk can share blocks), or nothing.
 */
async function lend(from, to, copy) {
  if (copy) {
    const args = process.platform === 'darwin' ? ['-cR', from, to] : process.platform === 'linux' ? ['-R', '--reflink=always', from, to] : null, done = args && await runProcess({ bin: 'cp', args, timeoutMs: 120000 });
    if (done?.code !== 0) await rm(to, { recursive: true, force: true }); return;
  }
  await mkdir(to);
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (SKIPPED.has(entry.name)) continue; const source = join(from, entry.name), target = join(to, entry.name);
    if (entry.name === '.bin' || (entry.name.startsWith('@') && entry.isDirectory())) { await mkdir(target); for (const name of await readdir(source)) await symlink(join(source, name), join(target, name)).catch(() => {}); } else if (entry.isFile()) await copyFile(source, target); else await symlink(source, target, 'junction').catch(() => {});
  }
}
/** Gives a fresh checkout what a commit does not carry: installed packages and the ignored files you listed. Nothing lent is ever committed. */
export async function furnish(cwd, { root, prefix = '', path, link = true, copy = false, files = [] }) {
  const lent = [], wanted = [];
  if (link) for (const place of new Set(['', prefix])) wanted.push([join(root, place, 'node_modules'), join(place, 'node_modules')]);
  // Noted before it exists in the checkout, so a crash in between cannot leave it unlisted.
  for (const [from, to] of wanted) if (await exists(from) && await exists(dirname(join(path, to))) && !await lstat(join(path, to)).catch(() => null)) lent.push(to);
  for (const file of files) if (await exists(join(cwd, file)) && !await exists(join(path, prefix, file)) && (await git(cwd, ['check-ignore', '-q', '--', file])).ok) lent.push(join(prefix, file));
  if (!lent.length) return; await noteLent(path, lent);
  for (const [from, to] of wanted) if (lent.includes(to)) await lend(from, join(path, to), copy);
  for (const file of files) if (lent.includes(join(prefix, file))) { await mkdir(dirname(join(path, prefix, file)), { recursive: true }); await cp(join(cwd, file), join(path, prefix, file)); }
}

export async function runChecks(workdir, commands, { signal, timeoutMs, onStart = () => {} }) {
  const results = [];
  for (const item of commands) {
    if (signal?.aborted) break;
    onStart(item.command); const started = Date.now(), done = await executeCommand(workdir, item.command, item.cwd || '', 6000, { timeoutMs, signal });
    results.push({ command: item.command, ...(item.cwd && { cwd: item.cwd }), status: done.ok ? 'pass' : 'fail', ms: Date.now() - started, output: done.ok ? '' : String(done.output || '').trim().slice(-4000) });
  }
  return results;
}

/** What the bot reads when its work does not pass. */
export const failureReport = checks => `The project's checks fail on your change. Fix the cause; do not change a test or a check only to make it pass.\n\n${checks.filter(check => check.status === 'fail').map(check => `\`${check.command}\`\n\n\`\`\`text\n${check.output.replace(/```/g, "'''") || 'no output'}\n\`\`\``).join('\n\n')}`;
