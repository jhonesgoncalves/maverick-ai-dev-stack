import {
  commandRegistry
} from "./chunk-NIB22BW4.js";
import {
  INSTRUCTION_ADAPTERS
} from "./chunk-O6ZZA6O2.js";
import {
  buildGraph,
  churn,
  inspectProject,
  rankHotspots
} from "./chunk-3GANE45I.js";
import {
  IGNORED_DIRS,
  exists,
  loadConfig,
  loadGraph,
  packageVersion,
  presets,
  readJson,
  requirePreset,
  sectionBody,
  taskStage
} from "./chunk-45BDD3Y3.js";

// src/core/lens-index.js
import { mkdir, open, readFile, readdir as readdir2, stat, writeFile } from "fs/promises";
import { join as join2, relative, resolve } from "path";
import { execFile as execFile2 } from "child_process";
import { promisify as promisify2 } from "util";

// src/core/task-worktrees.js
import { execFile } from "child_process";
import { readdir, realpath } from "fs/promises";
import { basename, join } from "path";
import { promisify } from "util";
var exec = promisify(execFile);
var git = (cwd, args) => exec("git", args, { cwd }).then((result) => result.stdout, () => null);
async function otherWorktrees(cwd) {
  const [list, top, prefix] = await Promise.all([git(cwd, ["worktree", "list", "--porcelain"]), git(cwd, ["rev-parse", "--show-toplevel"]), git(cwd, ["rev-parse", "--show-prefix"])]);
  if (!list || !top) return [];
  const here = await realpath(top.trim()).catch(() => top.trim()), inside = (prefix || "").trim(), found = [];
  for (const block of list.split(/\n\n+/)) {
    const path = block.match(/^worktree (.+)$/m)?.[1];
    if (!path || /^bare$/m.test(block)) continue;
    const root = await realpath(path).catch(() => null);
    if (!root || root === here) continue;
    const branch = block.match(/^branch refs\/heads\/(.+)$/m)?.[1] || null;
    found.push({ name: branch || basename(root), branch, path: root, head: block.match(/^HEAD ([0-9a-f]+)$/m)?.[1] || "", cwd: join(root, inside) });
  }
  return found;
}
var progress = (stage, stages, done) => [stage === "done" ? Infinity : stages.indexOf(stage), done];
var ahead = (a, b) => a[0] !== b[0] ? a[0] > b[0] : a[1] > b[1];
async function hasNews(cwd, worktree, dir) {
  worktree.contained ??= Boolean(worktree.head) && await git(cwd, ["merge-base", "--is-ancestor", worktree.head, "HEAD"]) !== null;
  return !worktree.contained || Boolean((await git(worktree.cwd, ["status", "--porcelain", "--", dir]))?.trim());
}
async function tasksInWorktrees(cwd, taskRoot, tasks) {
  const worktrees = await otherWorktrees(cwd), local = new Map(tasks.map((task) => [task.id, task])), best = /* @__PURE__ */ new Map();
  for (const worktree of worktrees) {
    const base = join(worktree.cwd, taskRoot);
    for (const entry of await readdir(base, { withFileTypes: true }).catch(() => [])) {
      const mine = local.get(entry.name);
      if (!entry.isDirectory() || mine?.stage === "done") continue;
      const dir = join(base, entry.name);
      try {
        const recorded = await exists(join(dir, "TASK.json"));
        if (!recorded && !await exists(join(dir, "PRD.md"))) continue;
        const preset = requirePreset((recorded ? await readJson(join(dir, "TASK.json")) : {}).workflow || "standard");
        const state = await taskStage(dir, preset, entry.name), at = progress(state.stage, preset.stages, state.tasks.done);
        if (mine && !ahead(at, progress(mine.stage, mine.stages, mine.subtasks?.done || 0))) continue;
        if (best.has(entry.name) && !ahead(at, best.get(entry.name).at)) continue;
        if (await hasNews(cwd, worktree, dir)) best.set(entry.name, { at, home: { name: worktree.name, branch: worktree.branch, path: worktree.path, dir } });
      } catch {
      }
    }
  }
  return { worktrees, homes: new Map([...best].map(([id, { home }]) => [id, home])) };
}

// src/core/lens-index.js
var exec2 = promisify2(execFile2);
async function text(p) {
  try {
    return await readFile(p, "utf8");
  } catch {
    return "";
  }
}
async function entries(dir) {
  try {
    return await readdir2(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}
var section = (body, heading) => sectionBody(body, heading);
function title(body, fallback) {
  return body.match(/^#\s+(.+)$/m)?.[1]?.replace(/—.*$/, "").trim() || fallback;
}
async function walk(root, visitor, depth = 0) {
  if (depth > 8) return;
  for (const entry of await entries(root)) {
    if (IGNORED_DIRS.has(entry.name) && entry.name !== ".maverick" || entry.name === "cache" && root.endsWith(".maverick") || entry.name === "worktrees" && /[\\/]\.[^\\/]+$/.test(root)) continue;
    const path = join2(root, entry.name);
    if (entry.isDirectory()) await walk(path, visitor, depth + 1);
    else if (entry.isFile()) await visitor(path, entry);
  }
}
var MAX_DOC_BYTES = 256 * 1024;
var MAX_DOCS_BYTES = 24 * 1024 * 1024;
async function readDoc(path, size) {
  if (size <= MAX_DOC_BYTES) return text(path);
  const file = await open(path).catch(() => null);
  if (!file) return "";
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(MAX_DOC_BYTES), 0, MAX_DOC_BYTES, 0);
    return buffer.toString("utf8", 0, bytesRead);
  } catch {
    return "";
  } finally {
    await file.close();
  }
}
function describeDoc(rel, path, body, size) {
  const item = { path: rel, title: title(body, rel), excerpt: body.replace(/^---[\s\S]*?---/, "").replace(/\s+/g, " ").slice(0, 220), content: body, type: /(?:^|\/)(?:PRD|TECHSPEC|SPEC)\.md$/i.test(path) ? "SPEC" : /(?:^|\/)ADR[-_]?\d|architecture.*decision/i.test(rel) ? "ADR" : "DOC", ...size > MAX_DOC_BYTES && { truncated: true } };
  return { item, spec: item.type === "SPEC" ? { status: /\b(?:FILL ME|TODO|TBD)\b/.test(body) ? "draft" : "documented", acceptanceCriteria: section(body, "Acceptance Criteria"), openQuestions: section(body, "Open Questions") } : null };
}
async function git2(cwd, args) {
  try {
    return (await exec2("git", args, { cwd })).stdout.trim();
  } catch {
    return "";
  }
}
async function subtaskSummary(dir) {
  try {
    const graph = await loadGraph(dir);
    return { total: graph.items.length, done: graph.items.filter((item) => item.status === "done").length, ready: graph.items.filter((item) => item.ready).map((item) => item.id), problems: graph.problems.length };
  } catch {
    return { total: 0, done: 0, ready: [], problems: 1 };
  }
}
async function flowSummary(dir) {
  const states = [];
  for (const entry of await entries(join2(dir, "flows"))) if (entry.name.endsWith(".json")) {
    try {
      const state = JSON.parse(await text(join2(dir, "flows", entry.name)));
      states.push({ flow: state.flow, status: state.status || "not run", runs: state.runs?.length || 0 });
    } catch {
    }
  }
  return states;
}
var createIndexCache = () => ({ scans: /* @__PURE__ */ new Map(), docs: /* @__PURE__ */ new Map() });
async function describeTask(dir, id) {
  const meta = JSON.parse(await text(join2(dir, "TASK.json")) || "{}"), preset = requirePreset(meta.workflow || "standard");
  const [prd, spec] = await Promise.all([text(join2(dir, "PRD.md")), text(join2(dir, "TECHSPEC.md"))]);
  const files = (await entries(dir)).filter((x) => x.isFile()).map((x) => x.name), reports = files.filter((x) => /EVIDENCE|FINDINGS|SECURITY|DEPENDENCY|SCOPE|HANDOFF|READINESS|CHECKPOINT|POLICY/i.test(x));
  const state = await taskStage(dir, preset, id);
  return { id, title: meta.idea || title(prd, id), idea: meta.idea || "", preset: preset.id, stages: preset.stages, stage: state.stage, next: state.next, goal: section(prd, "Overview"), acceptanceCriteria: section(prd, "Acceptance Criteria"), scope: section(spec, "File References"), outOfScope: section(prd, "Non-Goals"), verification: section(spec, "Test Plan"), artifacts: files, reports, validation: files.includes("EVIDENCE.md") ? "evidence captured" : "verification pending", subtasks: await subtaskSummary(dir), flows: await flowSummary(dir), pullRequest: meta.pullRequest || null, done: meta.done || null, updated: (await stat(dir)).mtime.toISOString() };
}
async function buildProjectIndex(cwd, { cache = createIndexCache(), worktrees = false } = {}) {
  const root = resolve(cwd), [config, project] = await Promise.all([loadConfig(root), inspectProject(root)]);
  const taskBase = join2(root, config.taskRoot);
  const tasks = [];
  for (const entry of await entries(taskBase)) if (entry.isDirectory()) tasks.push(await describeTask(join2(taskBase, entry.name), entry.name));
  let others = null;
  if (worktrees) {
    const found = await tasksInWorktrees(root, config.taskRoot, tasks), only = [];
    for (const [id, home] of found.homes) {
      const task = { ...await describeTask(home.dir, id), worktree: home }, at = tasks.findIndex((item) => item.id === id);
      if (at < 0) only.push(task);
      else tasks[at] = task;
    }
    tasks.push(...only.sort((a, b) => a.id.localeCompare(b.id)));
    others = found.worktrees.map((item) => ({ name: item.name, branch: item.branch, path: item.path, taskRoot: join2(item.cwd, config.taskRoot) }));
  }
  const docs = [];
  const adrs = [];
  const specs = [];
  const read = /* @__PURE__ */ new Map();
  let docBytes = 0;
  await walk(root, async (path) => {
    if (!/\.(md|mdx|txt)$/i.test(path)) return;
    const rel = relative(root, path), info = await stat(path).catch(() => null);
    if (!info) return;
    const stamp = `${info.mtimeMs}:${info.size}`, known = cache.docs.get(rel);
    const doc = known?.stamp === stamp ? known : { stamp, ...describeDoc(rel, path, await readDoc(path, info.size), info.size) };
    docBytes += Math.min(info.size, MAX_DOC_BYTES);
    if (docBytes > MAX_DOCS_BYTES && !doc.item.omitted) doc.item = JSON.parse(JSON.stringify({ ...doc.item, content: "", truncated: true, omitted: true }));
    read.set(rel, doc);
    docs.push(doc.item);
    if (doc.item.type === "SPEC") specs.push({ ...doc.item, ...doc.spec });
    if (doc.item.type === "ADR") adrs.push(doc.item);
  });
  cache.docs = read;
  const status = await git2(root, ["status", "--short", "--", "."]);
  const log = await git2(root, ["log", "-5", "--pretty=format:%h %s"]);
  const branch = await git2(root, ["branch", "--show-current"]);
  const adapters = await Promise.all(INSTRUCTION_ADAPTERS.map(async (x) => ({ id: x.id, name: x.name, target: x.target, installed: Boolean(await stat(join2(root, x.target)).catch(() => null)), status: config.adapter === x.id ? "active" : "available" })));
  const agents = (await entries(join2(root, "agents"))).filter((x) => x.isFile()).map((x) => ({ name: x.name.replace(/^\d+-/, "").replace(/-agent\.md$/, "").replace(/-/g, " "), path: `agents/${x.name}` }));
  const workflows = (await entries(join2(root, "workflows"))).filter((x) => x.isFile()).map((x) => ({ name: x.name.replace(/\.md$/, ""), path: `workflows/${x.name}` }));
  const lab = await Promise.all((await entries(join2(root, "lab"))).filter((x) => x.isFile()).map(async (x) => ({ name: x.name, path: `lab/${x.name}`, content: (await text(join2(root, "lab", x.name))).slice(0, 1e5) })));
  const signals = tasks.flatMap((t) => !t.done && t.validation === "verification pending" ? [{ level: "warning", text: `${t.id}: verification evidence is missing.` }] : []).concat(specs.filter((s) => /\b(?:FILL ME|TODO|TBD)\b/.test(s.openQuestions)).map((s) => ({ level: "warning", text: `${s.title}: unresolved questions.` })));
  const [graph, counts] = await Promise.all([buildGraph(root, { scans: cache.scans }), churn(root)]);
  const modules = graph.nodes.map((node) => ({ path: node.id, language: node.language, kind: node.test ? "test" : "module", confidence: "Detected", fanIn: node.fanIn, fanOut: node.fanOut, instability: node.instability, imports: graph.out.get(node.id) }));
  const couplings = graph.edges.map((edge) => ({ from: edge.from, to: edge.to, strength: edge.dynamic ? "lazy import" : "static import" }));
  const hotspots = rankHotspots(graph, counts, 10);
  const improvements = [
    ...graph.cycles.slice(0, 3).map((cycle, index) => ({ id: `cycle-${index}`, title: `Break import cycle through ${cycle[0]}`, detail: `${cycle.length} files import each other: ${cycle.slice(0, 4).join(", ")}${cycle.length > 4 ? "\u2026" : ""}.`, kind: "architecture", preset: "strict" })),
    ...signals.map((signal, index) => ({ id: `signal-${index}`, title: `Resolve ${signal.text.split(":")[0]}`, detail: signal.text, kind: "quality", preset: "strict" })),
    ...specs.filter((spec) => spec.status === "draft").map((spec) => ({ id: `spec-${spec.path.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`, title: `Complete specification: ${spec.title}`, detail: "Unresolved specification content was detected.", kind: "specification", preset: "standard" })),
    ...tasks.filter((task) => !task.done && task.validation !== "evidence captured").map((task) => ({ id: `evidence-${task.id}`, title: `Capture verification for ${task.id}`, detail: "The task has no EVIDENCE.md yet.", kind: "verification", preset: task.preset || "standard" }))
  ].slice(0, 12);
  const capabilities = [{ id: "workflow", name: "Idea to tasks pipeline", category: "workflow", description: "maverick new turns an idea into a PRD, a technical spec and a task graph with your AI agent, then builds, verifies and reviews it.", status: "available", commands: ["new", "instructions", "generate", "validate", "subtask", "flow"] }, { id: "project-map", name: "Project intelligence", category: "project-intelligence", description: "Languages, frameworks, verification commands, resolved import graph, cycles, impact, hotspots and a read-only MCP server for any stack.", status: "available", commands: ["map", "stack", "graph", "impact", "hotspots", "mcp", "doctor"] }, { id: "review", name: "Evidence and review gates", category: "review", description: "Verification, scope, security, dependencies and merge readiness.", status: "available", commands: ["verify", "review", "guard", "security", "deps", "readiness"] }, { id: "governance", name: "Governance and handoff", category: "automation", description: "Policy, handoff, learnings, PR draft and CI generator.", status: "available", commands: ["policy", "handoff", "learn", "pr", "ci"] }, { id: "adapters", name: "AI adapters", category: "adapter", description: "Local adapter templates for supported coding tools.", status: "available", commands: ["adapter"] }, { id: "agent-runtime", name: "Agent runtime", category: "automation", description: "Headless Claude Code, Codex, Cursor, Gemini CLI, Antigravity, Copilot CLI, Kiro, OpenCode or custom agents with trusted providers, permission ceilings, routing by subtask type, hooks and transcripts.", status: "available", commands: ["agent", "flow"] }, { id: "capabilities", name: "Capability manager", category: "adapter", description: "Install skills, agents, commands and MCP servers into Claude Code, Codex, Cursor, Copilot, Gemini CLI, Antigravity, Windsurf, Kiro and OpenCode with a lockfile and drift detection.", status: "available", commands: ["catalog", "add", "remove", "installed", "sync"] }, { id: "lab", name: "Maverick Lab", category: "lab", description: "Experiments and measurement scorecards.", status: lab.length ? "available" : "not configured", commands: [] }];
  return { generatedAt: (/* @__PURE__ */ new Date()).toISOString(), project: { ...project, root, version: packageVersion, activePreset: config.workflow.default, activeAdapter: config.adapter, packageManager: project.packageManagers[0] || "unknown" }, commands: commandRegistry, presets: Object.values(presets).map((p) => ({ ...p, usageCount: tasks.filter((t) => t.preset === p.id).length, source: "built-in" })), tasks, ...others && { worktrees: others }, specs, docs, adrs, modules, couplings, graph: { health: graph.health, cycles: graph.cycles, hubs: graph.hubs, hotspots, truncated: Boolean(graph.truncated) }, improvements, git: { branch: branch || "not a Git repository", changes: status.split("\n").filter(Boolean), commits: log.split("\n").filter(Boolean) }, adapters, agents, workflows, lab, capabilities, signals };
}
async function cacheProjectIndex(cwd, index, body = JSON.stringify(index)) {
  const dir = join2(cwd, ".maverick", "cache");
  await mkdir(dir, { recursive: true });
  const path = join2(dir, "project-index.json");
  await writeFile(path, body);
  return path;
}

export {
  createIndexCache,
  buildProjectIndex,
  cacheProjectIndex
};
