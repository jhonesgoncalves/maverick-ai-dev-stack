import { execFile } from 'node:child_process';
import { readdir, realpath } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { requirePreset } from './presets.js';
import { taskStage } from './pipeline.js';
import { exists, readJson } from './util.js';

// A task is often planned in one checkout and built in a git worktree of its own. Each checkout has
// its own copy of the task files, so the one where nobody is working shows a stage that is behind.
// This finds, for a checkout, the tasks that another worktree has further along, or that only
// another worktree has.

const exec = promisify(execFile);
/** Git's output, or null when the command fails or answers no (exit code 1). */
const git = (cwd, args) => exec('git', args, { cwd }).then(result => result.stdout, () => null);

/** The other worktrees of the repository `cwd` is in, each with the folder that matches `cwd` in it. */
export async function otherWorktrees(cwd) {
  const [list, top, prefix] = await Promise.all([git(cwd, ['worktree', 'list', '--porcelain']), git(cwd, ['rev-parse', '--show-toplevel']), git(cwd, ['rev-parse', '--show-prefix'])]);
  if (!list || !top) return [];
  const here = await realpath(top.trim()).catch(() => top.trim()), inside = (prefix || '').trim(), found = [];
  for (const block of list.split(/\n\n+/)) {
    const path = block.match(/^worktree (.+)$/m)?.[1];
    if (!path || /^bare$/m.test(block)) continue;
    // Git still lists a worktree whose folder was removed by hand.
    const root = await realpath(path).catch(() => null);
    if (!root || root === here) continue;
    const branch = block.match(/^branch refs\/heads\/(.+)$/m)?.[1] || null;
    found.push({ name: branch || basename(root), branch, path: root, head: block.match(/^HEAD ([0-9a-f]+)$/m)?.[1] || '', cwd: join(root, inside) });
  }
  return found;
}

/** How far a task copy is: the place of its stage in the workflow, then its finished subtasks. */
const progress = (stage, stages, done) => [stage === 'done' ? Infinity : stages.indexOf(stage), done];
const ahead = (a, b) => (a[0] !== b[0] ? a[0] > b[0] : a[1] > b[1]);

// A worktree whose commit this checkout already contains has nothing this checkout lacks, unless
// files of the task are changed there and not committed. Without this, a task reopened here would
// come back as finished from the old worktree that finished it.
async function hasNews(cwd, worktree, dir) {
  worktree.contained ??= Boolean(worktree.head) && (await git(cwd, ['merge-base', '--is-ancestor', worktree.head, 'HEAD'])) !== null;
  return !worktree.contained || Boolean((await git(worktree.cwd, ['status', '--porcelain', '--', dir]))?.trim());
}

/**
 * The tasks to show from another worktree: `homes` maps the task id to the worktree and the task
 * folder to read. `tasks` are the tasks of this checkout ({ id, stage, stages, subtasks: { done } });
 * a tie keeps the copy here, and a task finished here stays finished.
 */
export async function tasksInWorktrees(cwd, taskRoot, tasks) {
  const worktrees = await otherWorktrees(cwd), local = new Map(tasks.map(task => [task.id, task])), best = new Map();
  for (const worktree of worktrees) {
    const base = join(worktree.cwd, taskRoot);
    for (const entry of await readdir(base, { withFileTypes: true }).catch(() => [])) {
      const mine = local.get(entry.name);
      if (!entry.isDirectory() || mine?.stage === 'done') continue;
      const dir = join(base, entry.name);
      try {
        // A folder with only local leftovers (loop state, evidence) is not a task.
        const recorded = await exists(join(dir, 'TASK.json'));
        if (!recorded && !await exists(join(dir, 'PRD.md'))) continue;
        const preset = requirePreset((recorded ? await readJson(join(dir, 'TASK.json')) : {}).workflow || 'standard');
        const state = await taskStage(dir, preset, entry.name), at = progress(state.stage, preset.stages, state.tasks.done);
        if (mine && !ahead(at, progress(mine.stage, mine.stages, mine.subtasks?.done || 0))) continue;
        if (best.has(entry.name) && !ahead(at, best.get(entry.name).at)) continue;
        if (await hasNews(cwd, worktree, dir)) best.set(entry.name, { at, home: { name: worktree.name, branch: worktree.branch, path: worktree.path, dir } });
      } catch { /* a copy that cannot be read (broken TASK.json, unknown workflow) is not shown */ }
    }
  }
  return { worktrees, homes: new Map([...best].map(([id, { home }]) => [id, home])) };
}
