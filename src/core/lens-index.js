import { mkdir, open, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { commandRegistry } from './command-registry.js';
import { loadConfig } from './config.js';
import { buildGraph } from '../intel/graph.js';
import { churn, rankHotspots } from '../intel/hotspots.js';
import { presets, requirePreset } from './presets.js';
import { taskStage } from './pipeline.js';
import { INSTRUCTION_ADAPTERS } from './instruction-adapters.js';
import { inspectProject } from './project-tools.js';
import { IGNORED_DIRS, packageVersion, sectionBody } from './util.js';
import { loadGraph } from '../subtasks/graph.js';
import { tasksInWorktrees } from './task-worktrees.js';

const exec = promisify(execFile);
async function text(p) { try { return await readFile(p, 'utf8'); } catch { return ''; } }
async function entries(dir) { try { return await readdir(dir, { withFileTypes: true }); } catch { return []; } }
const section = (body, heading) => sectionBody(body, heading);
function title(body, fallback) { return body.match(/^#\s+(.+)$/m)?.[1]?.replace(/—.*$/, '').trim() || fallback; }
async function walk(root, visitor, depth = 0) { if (depth > 8) return; for (const entry of await entries(root)) { if ((IGNORED_DIRS.has(entry.name) && entry.name !== '.maverick') || (entry.name === 'cache' && root.endsWith('.maverick')) || (entry.name === 'worktrees' && /[\\/]\.[^\\/]+$/.test(root))) continue; const path = join(root, entry.name); if (entry.isDirectory()) await walk(path, visitor, depth + 1); else if (entry.isFile()) await visitor(path, entry); } }
// Documents are shown in the Library, so their text travels with the index: one huge log saved
// as .txt, or thousands of notes, must not make the index itself huge.
const MAX_DOC_BYTES = 256 * 1024, MAX_DOCS_BYTES = 24 * 1024 * 1024;
async function readDoc(path, size) {
  if (size <= MAX_DOC_BYTES) return text(path);
  const file = await open(path).catch(() => null); if (!file) return '';
  try { const { buffer, bytesRead } = await file.read(Buffer.alloc(MAX_DOC_BYTES), 0, MAX_DOC_BYTES, 0); return buffer.toString('utf8', 0, bytesRead); } catch { return ''; } finally { await file.close(); }
}
function describeDoc(rel, path, body, size) {
  const item = { path: rel, title: title(body, rel), excerpt: body.replace(/^---[\s\S]*?---/, '').replace(/\s+/g, ' ').slice(0, 220), content: body, type: /(?:^|\/)(?:PRD|TECHSPEC|SPEC)\.md$/i.test(path) ? 'SPEC' : /(?:^|\/)ADR[-_]?\d|architecture.*decision/i.test(rel) ? 'ADR' : 'DOC', ...(size > MAX_DOC_BYTES && { truncated: true }) };
  return { item, spec: item.type === 'SPEC' ? { status: /\b(?:FILL ME|TODO|TBD)\b/.test(body) ? 'draft' : 'documented', acceptanceCriteria: section(body, 'Acceptance Criteria'), openQuestions: section(body, 'Open Questions') } : null };
}
async function git(cwd, args) { try { return (await exec('git', args, { cwd })).stdout.trim(); } catch { return ''; } }
async function subtaskSummary(dir) { try { const graph = await loadGraph(dir); return { total: graph.items.length, done: graph.items.filter(item => item.status === 'done').length, ready: graph.items.filter(item => item.ready).map(item => item.id), problems: graph.problems.length }; } catch { return { total: 0, done: 0, ready: [], problems: 1 }; } }
async function flowSummary(dir) { const states = []; for (const entry of await entries(join(dir, 'flows'))) if (entry.name.endsWith('.json')) { try { const state = JSON.parse(await text(join(dir, 'flows', entry.name))); states.push({ flow: state.flow, status: state.status || 'not run', runs: state.runs?.length || 0 }); } catch { /* ignore unreadable state */ } } return states; }
/** What a long-lived caller keeps between builds, so a rebuild reads only the files that changed. */
export const createIndexCache = () => ({ scans: new Map(), docs: new Map() });
/** What the index says about one task, read from its folder. */
async function describeTask(dir, id) {
  const meta = JSON.parse((await text(join(dir, 'TASK.json'))) || '{}'), preset = requirePreset(meta.workflow || 'standard');
  const [prd, spec] = await Promise.all([text(join(dir, 'PRD.md')), text(join(dir, 'TECHSPEC.md'))]);
  const files = (await entries(dir)).filter(x => x.isFile()).map(x => x.name), reports = files.filter(x => /EVIDENCE|FINDINGS|SECURITY|DEPENDENCY|SCOPE|HANDOFF|READINESS|CHECKPOINT|POLICY/i.test(x));
  const state = await taskStage(dir, preset, id);
  return { id, title: meta.idea || title(prd, id), idea: meta.idea || '', preset: preset.id, stages: preset.stages, stage: state.stage, next: state.next, goal: section(prd, 'Overview'), acceptanceCriteria: section(prd, 'Acceptance Criteria'), scope: section(spec, 'File References'), outOfScope: section(prd, 'Non-Goals'), verification: section(spec, 'Test Plan'), artifacts: files, reports, validation: files.includes('EVIDENCE.md') ? 'evidence captured' : 'verification pending', subtasks: await subtaskSummary(dir), flows: await flowSummary(dir), pullRequest: meta.pullRequest || null, done: meta.done || null, updated: (await stat(dir)).mtime.toISOString() };
}
/**
 * Builds the project index. Pass one `cache` from createIndexCache() to every build of the same project.
 * With `worktrees`, a task that another git worktree has further along, or that only another worktree
 * has, is described from there and carries `worktree` ({ name, branch, path, dir }).
 */
export async function buildProjectIndex(cwd, { cache = createIndexCache(), worktrees = false } = {}) {
  const root = resolve(cwd), [config, project] = await Promise.all([loadConfig(root), inspectProject(root)]);
  const taskBase = join(root, config.taskRoot); const tasks = [];
  for (const entry of await entries(taskBase)) if (entry.isDirectory()) tasks.push(await describeTask(join(taskBase, entry.name), entry.name));
  let others = null;
  if (worktrees) {
    const found = await tasksInWorktrees(root, config.taskRoot, tasks), only = [];
    for (const [id, home] of found.homes) {
      const task = { ...await describeTask(home.dir, id), worktree: home }, at = tasks.findIndex(item => item.id === id);
      if (at < 0) only.push(task); else tasks[at] = task;
    }
    tasks.push(...only.sort((a, b) => a.id.localeCompare(b.id)));
    others = found.worktrees.map(item => ({ name: item.name, branch: item.branch, path: item.path, taskRoot: join(item.cwd, config.taskRoot) }));
  }
  const docs = []; const adrs = []; const specs = [];
  const read = new Map(); let docBytes = 0;
  await walk(root, async path => {
    if (!/\.(md|mdx|txt)$/i.test(path)) return;
    const rel = relative(root, path), info = await stat(path).catch(() => null); if (!info) return;
    const stamp = `${info.mtimeMs}:${info.size}`, known = cache.docs.get(rel);
    const doc = known?.stamp === stamp ? known : { stamp, ...describeDoc(rel, path, await readDoc(path, info.size), info.size) };
    docBytes += Math.min(info.size, MAX_DOC_BYTES);
    if (docBytes > MAX_DOCS_BYTES && !doc.item.omitted) doc.item = JSON.parse(JSON.stringify({ ...doc.item, content: '', truncated: true, omitted: true }));
    read.set(rel, doc); docs.push(doc.item);
    if (doc.item.type === 'SPEC') specs.push({ ...doc.item, ...doc.spec });
    if (doc.item.type === 'ADR') adrs.push(doc.item);
  });
  cache.docs = read;
  const status = await git(root, ['status', '--short', '--', '.']); const log = await git(root, ['log', '-5', '--pretty=format:%h %s']); const branch = await git(root, ['branch', '--show-current']);
  const adapters = await Promise.all(INSTRUCTION_ADAPTERS.map(async x => ({ id: x.id, name: x.name, target: x.target, installed: Boolean(await stat(join(root, x.target)).catch(() => null)), status: config.adapter === x.id ? 'active' : 'available' })));
  const agents = (await entries(join(root, 'agents'))).filter(x => x.isFile()).map(x => ({ name: x.name.replace(/^\d+-/, '').replace(/-agent\.md$/, '').replace(/-/g, ' '), path: `agents/${x.name}` }));
  const workflows = (await entries(join(root, 'workflows'))).filter(x => x.isFile()).map(x => ({ name: x.name.replace(/\.md$/, ''), path: `workflows/${x.name}` }));
  const lab = await Promise.all((await entries(join(root, 'lab'))).filter(x => x.isFile()).map(async x => ({ name: x.name, path: `lab/${x.name}`, content: (await text(join(root, 'lab', x.name))).slice(0, 100000) })));
  const signals = tasks.flatMap(t => !t.done && t.validation === 'verification pending' ? [{ level: 'warning', text: `${t.id}: verification evidence is missing.` }] : []).concat(specs.filter(s => /\b(?:FILL ME|TODO|TBD)\b/.test(s.openQuestions)).map(s => ({ level: 'warning', text: `${s.title}: unresolved questions.` })));
  // Modules and couplings come from the resolved import graph, shared with `maverick graph`.
  const [graph, counts] = await Promise.all([buildGraph(root, { scans: cache.scans }), churn(root)]);
  const modules = graph.nodes.map(node => ({ path: node.id, language: node.language, kind: node.test ? 'test' : 'module', confidence: 'Detected', fanIn: node.fanIn, fanOut: node.fanOut, instability: node.instability, imports: graph.out.get(node.id) }));
  const couplings = graph.edges.map(edge => ({ from: edge.from, to: edge.to, strength: edge.dynamic ? 'lazy import' : 'static import' }));
  const hotspots = rankHotspots(graph, counts, 10);
  const improvements = [
    ...graph.cycles.slice(0, 3).map((cycle, index) => ({ id: `cycle-${index}`, title: `Break import cycle through ${cycle[0]}`, detail: `${cycle.length} files import each other: ${cycle.slice(0, 4).join(', ')}${cycle.length > 4 ? '…' : ''}.`, kind: 'architecture', preset: 'strict' })),
    ...signals.map((signal, index) => ({ id: `signal-${index}`, title: `Resolve ${signal.text.split(':')[0]}`, detail: signal.text, kind: 'quality', preset: 'strict' })),
    ...specs.filter(spec => spec.status === 'draft').map(spec => ({ id: `spec-${spec.path.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`, title: `Complete specification: ${spec.title}`, detail: 'Unresolved specification content was detected.', kind: 'specification', preset: 'standard' })),
    ...tasks.filter(task => !task.done && task.validation !== 'evidence captured').map(task => ({ id: `evidence-${task.id}`, title: `Capture verification for ${task.id}`, detail: 'The task has no EVIDENCE.md yet.', kind: 'verification', preset: task.preset || 'standard' }))
  ].slice(0, 12);
  const capabilities = [{ id: 'workflow', name: 'Idea to tasks pipeline', category: 'workflow', description: 'maverick new turns an idea into a PRD, a technical spec and a task graph with your AI agent, then builds, verifies and reviews it.', status: 'available', commands: ['new', 'instructions', 'generate', 'validate', 'subtask', 'flow'] }, { id: 'project-map', name: 'Project intelligence', category: 'project-intelligence', description: 'Languages, frameworks, verification commands, resolved import graph, cycles, impact, hotspots and a read-only MCP server for any stack.', status: 'available', commands: ['map', 'stack', 'graph', 'impact', 'hotspots', 'mcp', 'doctor'] }, { id: 'review', name: 'Evidence and review gates', category: 'review', description: 'Verification, scope, security, dependencies and merge readiness.', status: 'available', commands: ['verify', 'review', 'guard', 'security', 'deps', 'readiness'] }, { id: 'governance', name: 'Governance and handoff', category: 'automation', description: 'Policy, handoff, learnings, PR draft and CI generator.', status: 'available', commands: ['policy', 'handoff', 'learn', 'pr', 'ci'] }, { id: 'adapters', name: 'AI adapters', category: 'adapter', description: 'Local adapter templates for supported coding tools.', status: 'available', commands: ['adapter'] }, { id: 'agent-runtime', name: 'Agent runtime', category: 'automation', description: 'Headless Claude Code, Codex, Cursor, Gemini CLI, Antigravity, Copilot CLI, Kiro, OpenCode or custom agents with trusted providers, permission ceilings, routing by subtask type, hooks and transcripts.', status: 'available', commands: ['agent', 'flow'] }, { id: 'capabilities', name: 'Capability manager', category: 'adapter', description: 'Install skills, agents, commands and MCP servers into Claude Code, Codex, Cursor, Copilot, Gemini CLI, Antigravity, Windsurf, Kiro and OpenCode with a lockfile and drift detection.', status: 'available', commands: ['catalog', 'add', 'remove', 'installed', 'sync'] }, { id: 'lab', name: 'Maverick Lab', category: 'lab', description: 'Experiments and measurement scorecards.', status: lab.length ? 'available' : 'not configured', commands: [] }];
  return { generatedAt: new Date().toISOString(), project: { ...project, root, version: packageVersion, activePreset: config.workflow.default, activeAdapter: config.adapter, packageManager: project.packageManagers[0] || 'unknown' }, commands: commandRegistry, presets: Object.values(presets).map(p => ({ ...p, usageCount: tasks.filter(t => t.preset === p.id).length, source: 'built-in' })), tasks, ...(others && { worktrees: others }), specs, docs, adrs, modules, couplings, graph: { health: graph.health, cycles: graph.cycles, hubs: graph.hubs, hotspots, truncated: Boolean(graph.truncated) }, improvements, git: { branch: branch || 'not a Git repository', changes: status.split('\n').filter(Boolean), commits: log.split('\n').filter(Boolean) }, adapters, agents, workflows, lab, capabilities, signals };
}
export async function cacheProjectIndex(cwd, index, body = JSON.stringify(index)) { const dir = join(cwd, '.maverick', 'cache'); await mkdir(dir, { recursive: true }); const path = join(dir, 'project-index.json'); await writeFile(path, body); return path; }
