import { chmod, lstat, mkdir, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { exists, parseJson } from '../core/util.js';
import { homePath } from '../core/home.js';
import { executeCommand } from '../core/project-tools.js';
import { git, repoInfo } from '../loop/git.js';

// A bot that edits works on `maverick/office/<bot>-<job>`, in a git worktree outside the repository
// that exists only while it runs. The branch is the result: you read it, apply it or discard it.
// Nothing here pushes, and the checkout changes only when a human applies a branch.

const IDENTITY = { GIT_AUTHOR_NAME: 'Maverick Office', GIT_AUTHOR_EMAIL: 'office@maverick.invalid', GIT_COMMITTER_NAME: 'Maverick Office', GIT_COMMITTER_EMAIL: 'office@maverick.invalid' };
const PATCH_SHOWN = 400000;
const fail = (message, status = 409) => Object.assign(new Error(message), { status });
// Project files only: a branch never carries Maverick's own state.
// The user's diff settings (no prefixes, external tools, text conversion) must not change a patch that is applied.
const PLAIN = ['--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-relative', '--src-prefix=a/', '--dst-prefix=b/'];
const FILES = ['--', ':/', ':(exclude,top).maverick', ':(exclude,glob)**/.maverick/**'];

async function must(cwd, args, options) {
  const result = await git(cwd, args, options);
  if (!result.ok) throw fail(`git ${args[0]} failed: ${result.stderr.trim().split('\n').slice(-2).join(' ') || `exit ${result.code}`}`);
  return result.stdout;
}

async function repository(cwd) {
  const info = await repoInfo(cwd);
  if (!info.repo || !info.head) throw fail('This bot works on its own branch, which needs a git repository with at least one commit. Create one, or let the bot work in the project instead.');
  return info;
}

/** A checkout for one run. `branch` continues or creates a branch; `detach` opens a ref read-only for a reviewer. */
export async function openWorkspace(cwd, { id, branch, startPoint, ref, detach = false, setup = [], signal }) {
  const info = await repository(cwd); let path = homePath(info.root, 'office', id), force = [];
  // A checkout still here means the last run was cut short: save its work, or leave it where it is.
  if (await exists(path)) { try { if (!detach) await commitWorkspace(path, 'Work recovered from an interrupted run'); await closeWorkspace(cwd, path); } catch { path = `${path}-${Date.now()}`; force = ['--force']; } }
  await mkdir(dirname(path), { recursive: true });
  const known = (await git(cwd, ['rev-parse', '--verify', '-q', `refs/heads/${branch}`])).ok;
  if (detach) await must(cwd, ['worktree', 'add', '-q', '--detach', path, ref || `refs/heads/${branch}`]);
  else if (known) await must(cwd, ['worktree', 'add', '-q', ...force, path, branch]);
  else await must(cwd, ['worktree', 'add', '-q', '-b', branch, path, startPoint || 'HEAD']);
  const base = (await must(path, ['rev-parse', 'HEAD'])).trim(), workdir = join(path, info.prefix || '');
  for (const command of detach ? [] : setup) {
    if (signal?.aborted) break;
    const result = await executeCommand(workdir, command, '', 4000, { timeoutMs: 20 * 60000, signal });
    if (!result.ok) { await closeWorkspace(cwd, path); throw fail(`The workspace setup failed: ${command}`); }
  }
  return { path, workdir, base, created: !known, root: info.root, prefix: info.prefix || '' };
}

export async function closeWorkspace(cwd, path) {
  await git(cwd, ['worktree', 'remove', '--force', path]);
  await rm(path, { recursive: true, force: true }); await rm(lentPath(path), { force: true });
  await git(cwd, ['worktree', 'prune']);
}

/** What was lent to a checkout, listed beside it and not inside: a bot cannot edit the list, and a crash does not lose it. */
const lentPath = path => `${path}.lent.json`;
export async function noteLent(path, paths) { const before = parseJson(await readFile(lentPath(path), 'utf8').catch(() => '')) || []; await writeFile(lentPath(path), JSON.stringify([...new Set([...before, ...paths])])); }

/** Commits what the run left in its worktree. Hooks and signing are skipped: this commit is the office's, not yours. */
export async function commitWorkspace(path, message) {
  // Excluding an ignored folder by pathspec makes `git add` fail, so Maverick's files are unstaged instead.
  await must(path, ['add', '-A']);
  await git(path, ['reset', '-q', '--', ':(top).maverick', ':(glob)**/.maverick/**']);
  // Whatever the ignore rules say by now: lent packages and files never leave in a commit.
  const lent = parseJson(await readFile(lentPath(path), 'utf8').catch(() => '')) || []; if (lent.length) await must(path, ['reset', '-q', '--', ...lent.map(item => `:(top,literal)${item.replaceAll('\\', '/')}`)]);
  if ((await git(path, ['diff', '--cached', '--quiet'])).ok) return false;
  await must(path, ['commit', '-q', '--no-verify', '--no-gpg-sign', '-F', '-'], { env: IDENTITY, input: message });
  return true;
}

/** Brings another bot's branch into a checkout. False, with nothing changed, when the two conflict. */
export async function mergeBranch(path, name) {
  const merged = await git(path, ['merge', '-q', '--no-edit', '--no-verify', '--no-gpg-sign', `refs/heads/${name}`], { env: IDENTITY });
  if (!merged.ok) await git(path, ['merge', '--abort']);
  return merged.ok;
}
export const headOf = async (cwd, name) => (await must(cwd, ['rev-parse', `refs/heads/${name}`])).trim();
/** Moves a branch nobody has checked out back to an earlier commit of its own. */
export async function moveBranch(cwd, name, to) { const from = await headOf(cwd, name); if (!(await git(cwd, ['merge-base', '--is-ancestor', to, from])).ok) throw fail('That point is not part of this branch.'); await must(cwd, ['update-ref', `refs/heads/${name}`, to, from]); }
/** Takes an applied change out of the working copy again. Refused when those lines changed since. */
export async function unapply(cwd, { from, to }) {
  const info = await repository(cwd), patch = await must(info.root, ['diff', '--binary', ...PLAIN, from, to, ...FILES], { encoding: null });
  const check = await git(info.root, ['apply', '-R', '--check', '--whitespace=nowarn', '-'], { input: patch });
  if (!check.ok) throw fail('These files changed after you applied this, so it cannot be undone by itself. Undo it with git instead.');
  await must(info.root, ['apply', '-R', '--whitespace=nowarn', '-'], { input: patch });
}

/** What a branch changes since a commit: files with line counts. */
export async function branchStat(cwd, { name, from }) {
  const lines = (await must(cwd, ['-c', 'core.quotePath=false', 'diff', '--numstat', ...PLAIN, from, `refs/heads/${name}`, ...FILES])).split('\n').filter(Boolean);
  const files = lines.map(line => { const [added, deleted, ...path] = line.split('\t'); return { path: path.join('\t'), added: Number(added) || 0, deleted: Number(deleted) || 0 }; });
  return { files, added: files.reduce((sum, file) => sum + file.added, 0), deleted: files.reduce((sum, file) => sum + file.deleted, 0) };
}

export async function branchPatch(cwd, { name, from }) {
  const patch = await must(cwd, ['-c', 'core.quotePath=false', '-c', 'diff.suppressBlankEmpty=false', 'diff', ...PLAIN, from, `refs/heads/${name}`, ...FILES]);
  return { patch: patch.slice(0, PATCH_SHOWN), truncated: patch.length > PATCH_SHOWN };
}

/** The files a change touches, as they are now, and how to put them back. */
async function remember(root, paths) { const kept = []; for (const path of paths) { const full = join(root, path), info = await lstat(full).catch(() => null); kept.push({ full, mode: info?.mode, link: info?.isSymbolicLink() ? await readlink(full) : null, data: info?.isFile() ? await readFile(full) : null, folder: Boolean(info?.isDirectory()) }); } return kept; }
async function restore(kept) { for (const item of kept) { if (item.folder) continue; await rm(item.full, { force: true }).catch(() => {}); if (item.link !== null) await symlink(item.link, item.full); else if (item.data) { await mkdir(dirname(item.full), { recursive: true }); await writeFile(item.full, item.data); await chmod(item.full, item.mode); } } }

/** Puts a branch's change in the working copy, uncommitted. All of it applies cleanly, or nothing changes. */
export async function applyBranch(cwd, { name, from }) {
  const info = await repository(cwd), head = (await must(cwd, ['rev-parse', `refs/heads/${name}`])).trim();
  const patch = await must(info.root, ['diff', '--binary', ...PLAIN, from, head, ...FILES], { encoding: null });
  if (!patch.length) throw fail('This branch has nothing new to apply.');
  const check = await git(info.root, ['apply', '--check', '--whitespace=nowarn', '-'], { input: patch });
  if (!check.ok) throw fail(`The change does not apply cleanly to your working copy. Merge the branch ${name} yourself, or ask the bot to redo it. (${check.stderr.trim().split('\n')[0]})`);
  // The check can pass and writing still fail half way (a folder where a file goes, a full disk): put everything back.
  const before = await remember(info.root, (await branchStat(cwd, { name, from })).files.map(file => file.path));
  try { await must(info.root, ['apply', '--whitespace=nowarn', '-'], { input: patch }); } catch (error) { await restore(before); throw error; }
  return head;
}

export async function deleteBranch(cwd, name) { if ((await git(cwd, ['rev-parse', '--verify', '-q', `refs/heads/${name}`])).ok) await must(cwd, ['branch', '-D', name]); }
