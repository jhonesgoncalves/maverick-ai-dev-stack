import {
  main
} from "./chunk-5AWJAFYX.js";
import {
  EXTRAS,
  FLOW_LIMITS,
  HAIRS,
  HAIR_COLORS,
  IDEAS,
  KINDS,
  KINDS2,
  MISSIONS,
  ROLES,
  ROUTINE_EVERY,
  SHIRTS,
  SKINS,
  TEAMS,
  THEMES,
  createOffice,
  createStore,
  readExplainBack
} from "./chunk-E2ZJHTZH.js";
import {
  autoApproves,
  findFlow,
  loadFlows,
  readState,
  runFlow,
  selectSubtask,
  startAgentRun
} from "./chunk-C7EVUOWF.js";
import {
  AGENT_STAGES,
  RECOMMENDED,
  STAGE_IDS,
  acIds,
  pathReferences,
  providersFor,
  resolveBin,
  resolveRun,
  runProcess,
  stageDefaults,
  stageOf
} from "./chunk-ATAGVRHD.js";
import {
  STATUSES,
  captureOutput,
  commandAvailable,
  getTask,
  listTasks,
  loadConfig,
  loadGraph,
  packageRoot,
  packageVersion,
  requirePreset,
  sectionBody,
  setStatus,
  taskMeta,
  taskStage
} from "./chunk-45BDD3Y3.js";
import {
  EFFORTS,
  PERMISSIONS
} from "./chunk-5ZWVM3IA.js";

// src/lens/hq.js
import { spawn } from "child_process";
import { randomBytes } from "crypto";
import { closeSync, openSync } from "fs";
import { mkdir, readFile as readFile4, realpath } from "fs/promises";
import { createServer } from "http";
import { basename, join as join3 } from "path";
import { setTimeout as sleep } from "timers/promises";
import { URL as URL2 } from "url";

// src/lens/agents.js
import { randomUUID } from "crypto";
import { readFile as readFile2, readdir as readdir2 } from "fs/promises";
import { join as join2, relative as relative2 } from "path";

// src/runtime/models.js
var cache = /* @__PURE__ */ new Map();
var TTL = 10 * 60 * 1e3;
async function listModels(provider, config, cwd) {
  const recommended = [...new Set(Object.values(RECOMMENDED[provider.id] || {}).map((entry) => entry.model).filter(Boolean))];
  const fallback = { source: "suggested", models: [.../* @__PURE__ */ new Set([...recommended, ...provider.models?.suggested || []])].map((id) => ({ id })) };
  const bin = resolveBin(provider, config, cwd);
  if (!provider.models?.list || !commandAvailable(bin, cwd)) return fallback;
  const key = `${provider.id}:${bin}:${cwd}`, hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  let text2 = "";
  const result = await runProcess({ bin, args: provider.models.list, cwd, timeoutMs: 2e4, onLine: (line) => {
    text2 += `${line}
`;
  } });
  let value = fallback;
  try {
    if (result.code === 0) {
      const models = provider.models.parse(text2);
      if (models.length) value = { source: "cli", models };
    }
  } catch {
  }
  cache.set(key, { at: Date.now(), value });
  return value;
}

// src/lens/api.js
import { readFile, readdir, stat } from "fs/promises";
import { join, relative } from "path";
var SLUG = /^[a-z0-9][a-z0-9-]{1,80}$/;
var PLAN = /^(?:PRD|SPEC|TECHSPEC|TASK)\.md$/;
var read = (path) => readFile(path, "utf8").catch(() => "");
var bullets = (text2) => String(text2).split("\n").map((line) => line.match(/^\s*[-*]\s+(?:\[[ xX]\]\s*)?(.+)$/)?.[1]?.trim()).filter(Boolean);
function requireSlug(value) {
  const slug = String(value || "");
  if (!SLUG.test(slug)) throw Object.assign(new Error("A valid task id is required."), { status: 400 });
  return slug;
}
var queue = Promise.resolve();
function exclusive(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {
  });
  return run;
}
async function artifactList(dir) {
  const files = [];
  const add = async (path, kind) => {
    const info = await stat(path).catch(() => null);
    if (info?.isFile()) files.push({ file: relative(dir, path), kind, size: info.size, updated: info.mtime.toISOString() });
  };
  for (const name of (await readdir(dir).catch(() => [])).filter((name2) => name2.endsWith(".md")).sort()) await add(join(dir, name), PLAN.test(name) ? "plan" : name === "REVIEW.md" ? "review" : "report");
  for (const name of (await readdir(join(dir, "subtasks")).catch(() => [])).filter((name2) => name2.endsWith(".md")).sort()) await add(join(dir, "subtasks", name), "subtask");
  return files;
}
async function taskFlows(cwd, dir, preset, stage) {
  const [{ flows }, config] = await Promise.all([loadFlows(cwd), loadConfig(cwd).catch(() => null)]), result = [];
  const offered = (name) => name === "ship" || name === "spec" && preset.id === "spec-driven" || name === "pr" && ["pr", "done"].includes(stage);
  for (const flow of flows) {
    const state = await readState(dir, flow.name);
    if (!state.runs.length && !offered(flow.name)) continue;
    const gates = [...flow.gates];
    if (state.runs.at(-1)?.results.some((r) => r.id === "autonomy-judge") && !gates.some((g) => g.id === "autonomy-judge")) gates.push({ id: "autonomy-judge", type: "judge", severity: "block", description: "Independent judge required by the reviewed autonomy policy." });
    result.push({
      name: flow.name,
      description: flow.description,
      source: flow.source,
      contract: flow.contract,
      gates: gates.map((gate) => ({ id: gate.id, type: gate.type, run: gate.run, severity: gate.severity, description: gate.description, prompt: gate.prompt })),
      // A v2 flow is drawn as its DAG, each node colored by its output in the last run.
      ...flow.nodes && { graph: { nodes: flow.nodes.map((item) => ({ id: item.id, type: item.type, ...item.outcome && { outcome: item.outcome }, ...item.rubric && { rubric: item.rubric }, ...item.type === "agent" && { permission: item.permission } })), edges: flow.edges.map((edge) => ({ from: edge.from, to: edge.to, when: [edge.when].flat() })) } },
      status: state.status || "not run",
      approvals: state.approvals || {},
      autoApprove: autoApproves(config, flow.name),
      lastRun: state.runs.at(-1) || null,
      history: state.runs.slice(-10).map((run) => ({ at: run.at, outcome: run.outcome, iteration: run.iteration }))
    });
  }
  const first = ["pr", "done"].includes(stage) && result.some((flow) => flow.name === "pr") ? "pr" : "ship";
  return result.sort((a, b) => a.name === first ? -1 : b.name === first ? 1 : a.name.localeCompare(b.name));
}
function activityOf(flows, artifacts, meta = {}) {
  const tone = { done: "ok", revise: "bad", stalled: "bad", exhausted: "bad", "awaiting-approval": "warn" };
  const items = [];
  for (const flow of flows) {
    for (const run of flow.history) items.push({ at: run.at, tone: tone[run.outcome] || "info", text: `${flow.name} flow ran`, detail: run.outcome.replace(/-/g, " ") });
    for (const [gate, approval] of Object.entries(flow.approvals)) items.push({ at: approval.at, tone: approval.decision === "approve" ? "accent" : "bad", text: `${approval.by} ${approval.decision === "approve" ? "approved" : "requested changes on"} ${gate}`, detail: approval.reason || "" });
  }
  for (const artifact of artifacts.filter((item) => item.kind !== "report")) items.push({ at: artifact.updated, tone: "info", text: `${artifact.file} updated`, detail: "" });
  if (meta.pullRequest?.at) items.push({ at: meta.pullRequest.at, tone: "ok", text: meta.pullRequest.opened ? `Pull request${meta.pullRequest.number ? ` #${meta.pullRequest.number}` : ""} opened` : `${meta.pullRequest.branch} pushed`, detail: meta.pullRequest.url || "" });
  if (meta.done?.at) items.push({ at: meta.done.at, tone: "ok", text: `${meta.done.by} finished the task`, detail: meta.done.note || "" });
  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40);
}
async function locate(cwd, slug, home) {
  requireSlug(slug);
  if (!home) return getTask(cwd, slug);
  const meta = { idea: slug.replace(/-/g, " "), ...await taskMeta(home.dir) };
  return { dir: home.dir, meta, preset: requirePreset(meta.workflow || "standard") };
}
async function taskDetail(cwd, slug, home) {
  const { dir, preset, meta } = await locate(cwd, slug, home);
  const status = await taskStage(dir, preset, slug);
  const [graph, artifacts, flows] = await Promise.all([loadGraph(dir), artifactList(dir), taskFlows(cwd, dir, preset, status.stage)]);
  const [prd, spec, techspec] = await Promise.all(["PRD.md", "SPEC.md", "TECHSPEC.md"].map((file) => read(join(dir, file))));
  const tested = acIds(sectionBody(techspec, "Test Plan")), specified = acIds(spec);
  const criteria = sectionBody(prd, "Acceptance Criteria").split("\n").filter((line) => acIds(line).length).map((line) => {
    const id = acIds(line)[0];
    return { id, text: line.replace(/^\s*[-*]\s*(?:\[[ xX]\]\s*)?/, "").replace(new RegExp(`^\\**${id}\\**\\s*[:\u2014-]?\\s*`), "").trim(), specified: specified.includes(id), tested: tested.includes(id), tasks: graph.items.filter((item) => acIds(item.body).includes(id)).map((item) => item.id) };
  });
  const subtasks = graph.items.map((item) => ({ id: item.id, file: item.file, title: item.title, status: item.status, ready: item.ready, type: item.type || null, complexity: item.complexity || null, dependsOn: item.dependsOn, checklist: { total: item.checklist.total, done: item.checklist.done }, criteria: acIds(item.body), files: pathReferences(sectionBody(item.body, "Files"), { includeNew: true }) }));
  const title = meta.idea || prd.match(/^#\s+(.+)$/m)?.[1]?.replace(/^PRD\s*[—-]\s*/, "").trim() || slug;
  return {
    id: slug,
    title,
    workflow: preset.id,
    stages: preset.stages,
    stage: status.stage,
    next: status.next,
    created: meta.createdAt || null,
    goal: sectionBody(prd, "Overview").trim(),
    goals: bullets(sectionBody(prd, "Goals")),
    nonGoals: bullets(sectionBody(prd, "Non-Goals")),
    scope: pathReferences([sectionBody(techspec, "File References"), sectionBody(techspec, "Impact")].join("\n"), { includeNew: true }),
    criteria,
    subtasks,
    subtaskProblems: graph.problems,
    statuses: STATUSES,
    artifacts,
    flows,
    evidence: artifacts.some((item) => item.file === "EVIDENCE.md"),
    activity: activityOf(flows, artifacts, meta),
    pullRequest: meta.pullRequest || null,
    done: meta.done || null,
    worktree: home ? { name: home.name, branch: home.branch, path: home.path } : null,
    // The review: the proof tree per criterion (maverick attention) and the explain-back questions.
    proofTree: await readFile(join(dir, "review-budget.json"), "utf8").then(JSON.parse).catch(() => null),
    explainBack: await readExplainBack(dir)
  };
}
async function taskArtifact(cwd, slug, file, home) {
  const { dir } = await locate(cwd, slug, home);
  const name = String(file || "");
  if (!/^(?:subtasks\/)?[\w.-]+\.md$/.test(name) || name.includes("..")) throw Object.assign(new Error("Unknown artifact."), { status: 400 });
  const text2 = await readFile(join(dir, name), "utf8").catch(() => null);
  if (text2 === null) throw Object.assign(new Error("Artifact not found."), { status: 404 });
  return { file: name, content: text2 };
}
async function allRuns(cwd) {
  const config = await loadConfig(cwd), runs = [];
  for (const task of await listTasks(cwd, config).catch(() => [])) {
    const slug = task.task, dir = join(cwd, config.taskRoot, slug);
    for (const name of (await readdir(join(dir, "flows")).catch(() => [])).filter((file) => file.endsWith(".json"))) {
      const state = JSON.parse(await read(join(dir, "flows", name)) || "{}");
      for (const run of state.runs || []) runs.push({ task: slug, flow: state.flow || name.replace(/\.json$/, ""), at: run.at, outcome: run.outcome, iteration: run.iteration, results: (run.results || []).map((result) => ({ id: result.id, type: result.type, severity: result.severity, status: result.status, issues: result.issues || [], summary: result.summary || "" })) });
    }
  }
  return runs.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200);
}
var TASK_COMMANDS = { validate: [], verify: [], guard: [], security: [], deps: [], readiness: [], review: ["--diff"], checkpoint: [], pr: [] };
async function runAction(cwd, main2, body) {
  const action = String(body.action || ""), task = requireSlug(body.task);
  let argv;
  if (TASK_COMMANDS[action]) argv = [action, task, ...TASK_COMMANDS[action]];
  else if (action === "subtask-set") {
    const id = String(body.id || ""), status = String(body.status || "");
    if (!/^\d{2,3}$/.test(id) || !STATUSES.includes(status)) throw Object.assign(new Error("A subtask id and a valid status are required."), { status: 400 });
    argv = ["subtask", "set", task, id, status, ...body.force && status === "done" ? ["--force"] : []];
  } else if (action === "done") {
    const text2 = (value, max) => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : "";
    const by = text2(body.by, 80), note = text2(body.note, 500);
    argv = ["done", task, ...by ? ["--by", by] : [], ...note ? ["--note", note] : [], ...body.force ? ["--force"] : []];
  } else if (action === "reopen") argv = ["reopen", task];
  else if (action === "flow-run") {
    const flow = await findFlow(cwd, String(body.flow || "ship")), { dir } = await getTask(cwd, task);
    return exclusive(async () => {
      try {
        const result = await runFlow({ cwd, task, taskDir: dir, invoke: (argv2) => main2(argv2, cwd) }, flow, { reset: Boolean(body.reset), autoApprove: body.autoApprove === true });
        return { ok: true, action, run: result.run, next: result.next, notes: result.notes };
      } catch (error) {
        return { ok: false, action, error: error.message };
      }
    });
  } else throw Object.assign(new Error(`Unknown action: ${action || "(none)"}`), { status: 400 });
  return exclusive(async () => {
    try {
      const { output } = await captureOutput(() => main2(argv, cwd));
      return { ok: true, action, command: `maverick ${argv.join(" ")}`, output };
    } catch (error) {
      return { ok: false, action, command: `maverick ${argv.join(" ")}`, output: error.output || "", error: error.message };
    }
  });
}
async function setAutoApprove(cwd, main2, body) {
  const flow = String(body.flow || "");
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(flow)) throw Object.assign(new Error("A flow name is required."), { status: 400 });
  const argv = ["flow", "auto-approve", flow, body.enabled ? "on" : "off"];
  return exclusive(async () => {
    try {
      const { output } = await captureOutput(() => main2([...argv, "--json"], cwd));
      return { ok: true, command: `maverick ${argv.join(" ")}`, ...JSON.parse(output) };
    } catch (error) {
      return { ok: false, command: `maverick ${argv.join(" ")}`, error: error.message };
    }
  });
}

// src/lens/agents.js
var fail = (message, status = 400) => Object.assign(new Error(message), { status });
var text = (value, max) => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : void 0;
var parseLines = (body) => body.split("\n").filter(Boolean).map((line) => {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}).filter(Boolean);
var MAX_EVENTS = 3e3;
function createAgentHub({ cwd, main: main2, broadcast = () => {
}, onFinish = () => {
} }) {
  const live = /* @__PURE__ */ new Map();
  const view = (run) => {
    const { controller, ...rest } = run;
    return { ...rest, events: void 0, eventCount: run.events.length };
  };
  async function providers() {
    const config = await loadConfig(cwd), trusted = config.runtime?.trusted || [];
    return {
      providers: providersFor(config).map((provider) => {
        const bin = resolveBin(provider, config, cwd);
        return { id: provider.id, name: provider.name, bin, installed: commandAvailable(bin, cwd), trusted: trusted.includes(provider.id), permissions: PERMISSIONS.filter((level) => provider.permissions[level] === true), efforts: provider.efforts || [], recommended: RECOMMENDED[provider.id] || {}, custom: Boolean(provider.custom) };
      }),
      stages: AGENT_STAGES,
      stageDefaults: stageDefaults(config, providersFor(config), STAGE_IDS),
      configuredStages: config.runtime?.stages || {},
      permissions: PERMISSIONS,
      efforts: EFFORTS,
      maxPermission: config.runtime?.maxPermission || "edit",
      default: config.runtime?.default || null,
      routes: config.runtime?.routes || [],
      timeoutMinutes: config.runtime?.timeoutMinutes || 30
    };
  }
  async function trust(body) {
    const provider = text(body.provider, 60), max = text(body.maxPermission, 20);
    if (!provider || !/^[a-z0-9][a-z0-9-]*$/.test(provider)) throw fail("A provider id is required.");
    if (max && !PERMISSIONS.includes(max)) throw fail(`maxPermission must be one of ${PERMISSIONS.join(", ")}`);
    const argv = ["agent", body.trusted === false ? "untrust" : "trust", provider, "--yes", ...max && body.trusted !== false ? ["--max-permission", max] : []];
    return exclusive(async () => {
      try {
        const { output } = await captureOutput(() => main2(argv, cwd));
        return { ok: true, command: `maverick ${argv.join(" ")}`, output };
      } catch (error) {
        return { ok: false, command: `maverick ${argv.join(" ")}`, output: error.output || "", error: error.message };
      }
    });
  }
  async function models(id) {
    const config = await loadConfig(cwd), provider = providersFor(config).find((item) => item.id === id);
    if (!provider) throw fail("Unknown provider.", 404);
    return { provider: provider.id, efforts: provider.efforts || [], ...await listModels(provider, config, cwd) };
  }
  async function setStage(body) {
    const stage = text(body.stage, 20);
    if (!STAGE_IDS.includes(stage)) throw fail(`stage must be one of ${STAGE_IDS.join(", ")}`);
    const provider = text(body.provider, 60), model = typeof body.model === "string" ? body.model.trim().slice(0, 120) : void 0, effort = typeof body.effort === "string" ? body.effort.trim() : void 0;
    if (provider && !/^[a-z0-9][a-z0-9-]*$/.test(provider)) throw fail("Unknown provider.");
    if (model && !/^[\w.:/@-]+$/.test(model)) throw fail("A model id has no spaces or shell characters.");
    if (effort && !EFFORTS.includes(effort)) throw fail(`effort must be one of ${EFFORTS.join(", ")}`);
    const argv = ["agent", "stage", stage, ...body.reset ? ["--reset"] : [...provider ? ["--provider", provider] : [], ...model !== void 0 ? ["--model", model] : [], ...effort !== void 0 ? ["--effort", effort] : []], "--json"];
    return exclusive(async () => {
      try {
        const { output } = await captureOutput(() => main2(argv, cwd));
        return { ok: true, command: `maverick ${argv.slice(0, -1).join(" ")}`, data: JSON.parse(output) };
      } catch (error) {
        return { ok: false, command: `maverick ${argv.slice(0, -1).join(" ")}`, error: error.message };
      }
    });
  }
  async function start(body) {
    const task = requireSlug(body.task), { dir } = await getTask(cwd, task), config = await loadConfig(cwd);
    if ([...live.values()].some((run2) => run2.task === task && run2.status === "running")) throw fail(`An agent is already running on ${task}. Stop it or wait for it to finish.`, 409);
    const invalid = (error) => {
      throw fail(error.message);
    };
    const subtask = body.subtask ? await selectSubtask(dir, String(body.subtask)).catch(invalid) : void 0;
    const issues = Array.isArray(body.issues) ? body.issues.filter((item) => typeof item === "string").slice(0, 50).map((item) => item.slice(0, 500)) : void 0;
    const options = { provider: text(body.provider, 60), model: text(body.model, 120), effort: text(body.effort, 20), permission: text(body.permission, 20) };
    let plan;
    try {
      plan = resolveRun(config, { ...options, subtask, stage: stageOf({ issues }) }, providersFor(config));
    } catch (error) {
      invalid(error);
    }
    if (subtask?.status === "pending") await setStatus(dir, task, subtask.id, "in-progress");
    const controller = new globalThis.AbortController();
    const run = { id: randomUUID(), task, subtask: subtask?.id || null, subtaskTitle: subtask?.title || null, provider: plan.provider.id, providerName: plan.provider.name, model: plan.model || null, effort: plan.effort || null, stage: plan.stage, permission: plan.permission, kind: issues?.length ? "fix" : subtask ? "subtask" : "task", instruction: text(body.prompt, 4e3) || null, status: "running", startedAt: (/* @__PURE__ */ new Date()).toISOString(), endedAt: null, events: [], result: null, controller };
    live.set(run.id, run);
    const onEvent = (event) => {
      const item = { at: (/* @__PURE__ */ new Date()).toISOString(), ...event };
      run.events.push(item);
      if (run.events.length > MAX_EVENTS) run.events.splice(0, run.events.length - MAX_EVENTS);
      broadcast("agent", { id: run.id, event: item });
    };
    startAgentRun(cwd, { slug: task, dir, config, subtask, instruction: run.instruction || void 0, issues, options, onEvent, signal: controller.signal }).then(({ run: result }) => {
      run.status = controller.signal.aborted ? "stopped" : result.ok ? "ok" : "failed";
      run.result = { ok: result.ok, problems: result.problems, warnings: result.warnings || [], status: result.result?.status || null, summary: result.result?.summary || null, questions: result.result?.questions || [], filesChanged: result.result?.filesChanged || [], disputes: result.result?.disputes || [], durationMs: result.durationMs, cost: result.cost ?? null, transcript: relative2(cwd, result.transcript) };
    }).catch((error) => {
      run.status = controller.signal.aborted ? "stopped" : "failed";
      run.result = { ok: false, problems: [error.message], warnings: [], questions: [], filesChanged: [] };
      onEvent({ type: "error", message: error.message });
    }).finally(() => {
      run.endedAt = (/* @__PURE__ */ new Date()).toISOString();
      broadcast("agent-end", { id: run.id, status: run.status });
      onFinish();
    });
    return view(run);
  }
  function stop(id) {
    const run = live.get(String(id || ""));
    if (!run) throw fail("Unknown run.", 404);
    if (run.status === "running") run.controller.abort();
    return view(run);
  }
  function get(id) {
    const run = live.get(String(id || ""));
    if (!run) throw fail("Unknown run.", 404);
    return { ...view(run), events: run.events };
  }
  async function runs() {
    const config = await loadConfig(cwd), history = [];
    const running = [...live.values()].filter((run) => run.status === "running");
    for (const { task } of await listTasks(cwd, config).catch(() => [])) {
      const dir = join2(cwd, config.taskRoot, task, "runs");
      for (const file of (await readdir2(dir).catch(() => [])).filter((name) => name.endsWith(".jsonl"))) {
        const events = parseLines(await readFile2(join2(dir, file), "utf8").catch(() => ""));
        const first = events.find((event) => event.type === "start"), end = events.findLast((event) => event.type === "end"), result = events.findLast((event) => event.type === "result");
        if (!end && running.some((run) => run.task === task && run.provider === first?.provider)) continue;
        history.push({ task, file, provider: first?.provider || file.replace(/^.*-/, "").replace(/\.jsonl$/, ""), model: first?.model || null, permission: first?.permission || null, at: first?.at || null, ok: end?.ok ?? null, status: end?.status ?? null, durationMs: end?.durationMs ?? null, cost: result?.cost ?? null, problems: end?.problems || [], tools: events.filter((event) => event.type === "tool").length });
      }
    }
    return { live: [...live.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).map(view), history: history.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 200) };
  }
  async function transcript(task, file) {
    const slug = requireSlug(task), name = String(file || "");
    if (!/^[\w.-]+\.jsonl$/.test(name)) throw fail("Unknown transcript.");
    const { dir } = await getTask(cwd, slug);
    const body = await readFile2(join2(dir, "runs", name), "utf8").catch(() => null);
    if (body === null) throw fail("Transcript not found.", 404);
    return { task: slug, file: name, events: parseLines(body).slice(-MAX_EVENTS) };
  }
  function close() {
    for (const run of live.values()) if (run.status === "running") run.controller.abort();
  }
  return { providers, models, setStage, trust, start, stop, get, runs, transcript, close };
}

// src/lens/hq-office.js
var CATALOG = { missions: MISSIONS, roles: ROLES, teams: TEAMS, ideas: IDEAS, themes: THEMES, look: { kind: KINDS, skin: SKINS, hair: HAIRS, hairColor: HAIR_COLORS, shirt: SHIRTS, extra: EXTRAS }, every: ROUTINE_EVERY, steps: Object.fromEntries(Object.entries(KINDS2).map(([id, kind]) => [id, { title: kind.title, config: kind.config.parse({}) }])), flowLimits: FLOW_LIMITS };
var pick = (body, keys) => Object.fromEntries(keys.filter((key) => key in body).map((key) => [key, body[key]]));
var BOT = ["id", "name", "role", "room", "lead", "look", "provider", "model", "effort", "permission", "workspace", "reviewer", "routines", "enabled", "instructions", "checks", "skills", "dailyRuns"];
var SETTINGS = ["name", "theme", "mode", "concurrency", "dailyJobs", "dailyCostUsd", "minutesPerJob", "approveDelegatedWrites", "reviewRounds", "checkRounds", "linkDependencies", "copyFiles", "layout", "knowledge"];
function createOfficeHub({ cwd, broadcast, options = {} }) {
  let opening = null, office = null;
  const open = () => opening ??= createOffice({ cwd, emit: (event) => broadcast("office", event), ...options }).then((value) => office = value, (error) => {
    opening = null;
    throw error;
  });
  const posts = {
    bot: (o, b) => o.saveBot(pick(b, BOT)),
    "bot/remove": (o, b) => o.removeBot(b.id),
    team: (o, b) => o.hireTeam(b.team),
    draft: (o, b) => o.draft(b.text),
    job: (o, b) => o.create(pick(b, ["agent", "text", "title", "files", "later"])),
    meeting: (o, b) => o.meeting(b),
    "job/reply": (o, b) => o.reply(b.id, b.text, b.files),
    "job/start": (o, b) => o.start(b.id),
    "job/edit": (o, b) => o.edit(b.id, b),
    "job/drop": (o, b) => o.drop(b.id),
    "job/undo": (o, b) => o.undo(b.id),
    "job/rewind": (o, b) => o.rewind(b.id),
    "job/pr": (o, b) => o.pullRequest(b.id, b),
    mission: (o, b) => o.mission(b),
    "mission/save": (o, b) => o.saveMission(b),
    "mission/remove": (o, b) => o.removeMission(b.id),
    issues: (o, b) => o.bringIssues(b.numbers, b.agent),
    alerts: (o, b) => o.alerts(b),
    "alerts/test": (o) => o.testAlert(),
    import: (o, b) => o.importTeam(b.team),
    "job/decide": (o, b) => o.decide(b.id, b.approve === true),
    "job/retry": (o, b) => o.retry(b.id),
    "job/cancel": (o, b) => o.cancel(b.id),
    "job/seen": (o, b) => o.seen(b.id),
    "job/apply": (o, b) => o.apply(b.id),
    "job/discard": (o, b) => o.discard(b.id),
    "job/accept": (o, b) => o.accept(b.id, b.index),
    pause: (o, b) => o.pause(b.paused),
    stop: (o) => o.stopAll(),
    settings: (o, b) => o.saveSettings(pick(b, SETTINGS)),
    note: (o, b) => o.addNote(b.id, b.text),
    flow: (o, b) => o.flows.save(b.flow, { create: b.create === true, base: typeof b.base === "string" ? b.base : null }),
    "flow/remove": (o, b) => o.flows.remove(b.id),
    "flow/turn": (o, b) => o.flows.turn(b.id, b.on === true),
    "flow/run": (o, b) => o.flows.launch(b.id, { inputs: b.inputs || {}, pins: b.pins === true }),
    "flow/test": (o, b) => o.flows.test(b.id, b.node),
    "flow/replay": (o, b) => o.flows.replay(b.run, b.node),
    "flow/pin": (o, b) => o.flows.pin(b.id, b.node, b.on === true, b.output),
    "flow/library": (o, b) => o.flows.entry(b.id),
    "flow/import": (o, b) => o.flows.bring(b.flow),
    "flow/draft": (o, b) => o.flows.draft(b.text),
    "flow/review": (o, b) => o.flows.review(b.flow),
    "flow/tidy": (o, b) => o.flows.tidy(b.flow),
    "flow/times": (o, b) => o.flows.times(b.schedule || {}),
    "flow/answer": (o, b) => o.flows.answer(b.run, b.step, b.button, b.text),
    "flow/cancel": (o, b) => o.flows.cancel(b.run),
    connection: (o, b) => o.flows.connect(pick(b, ["id", "service", "name", "values"])),
    "connection/remove": (o, b) => o.flows.disconnect(b.id),
    "connection/test": (o, b) => o.flows.check(b.id),
    "connection/chats": (o, b) => o.flows.chats(b.id),
    "note/remove": (o, b) => o.forget(b.id, b.note)
  };
  const gets = {
    "": async (o) => ({ ...await o.snapshot(), catalog: CATALOG }),
    job: (o, q) => o.detail(q.get("id"), { last: q.get("last") === "1" }),
    run: (o, q) => o.transcript(q.get("id"), q.get("index")),
    search: (o, q) => o.search(q.get("q")),
    numbers: (o, q) => o.numbers(q.get("days")),
    issues: (o) => o.listIssues(),
    export: (o) => o.exportTeam(),
    notes: (o, q) => o.notes(q.get("id")),
    flows: (o) => o.flows.overview(),
    flow: (o, q) => o.flows.detail(q.get("id")),
    "flow/log": (o, q) => o.flows.run(q.get("id")),
    replay: (o, q) => o.replay(String(q.get("day") || ""))
  };
  return {
    /** Handles `/api/office…`; undefined when the path is not one of ours. */
    async handle(method, path, query, body) {
      const handler = (method === "POST" ? posts : gets)[path];
      if (!handler || !["GET", "POST"].includes(method)) throw Object.assign(new Error("Unknown office request."), { status: 404 });
      return handler(await open(), method === "POST" ? await body() : query);
    },
    open,
    hook: async (id, token, body, key) => (await open()).flows.hook(id, token, body, key),
    file: async (id, name) => (await open()).file(id, name),
    async close() {
      if (opening) await opening.catch(() => {
      });
      office?.close();
    }
  };
}

// src/lens/local-http.js
import { readFile as readFile3 } from "fs/promises";
import { URL } from "url";
var LOOPBACK = /* @__PURE__ */ new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
var TYPES = { ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" };
var ASSET = /^\/(?:[a-z0-9-]+\/)?[a-z0-9-]+\.(?:js|css|svg)$/;
var POLICY = "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; frame-ancestors 'none'";
var hostOf = (value) => String(value || "").replace(/:\d+$/, "").toLowerCase();
var isLoopback = (host) => LOOPBACK.has(hostOf(host));
function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}
async function requestBody(req, limit = 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= limit) chunks.push(chunk);
  }
  if (size > limit) throw Object.assign(new Error("That is too long."), { status: 413 });
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    return {};
  }
}
function refused(req, res, token) {
  if (!isLoopback(req.headers.host)) {
    res.writeHead(421);
    res.end("Misdirected request");
    return true;
  }
  let origin = null;
  try {
    origin = req.headers.origin && new URL(req.headers.origin).host;
  } catch {
    origin = "invalid";
  }
  if (req.method !== "GET" && (req.headers["x-lens-token"] !== token || origin && !isLoopback(origin))) {
    json(res, 403, { error: "Missing or invalid token. Reload the page." });
    return true;
  }
  return false;
}
async function asset(res, ui2, pathname) {
  if (!ASSET.test(pathname)) return false;
  const body = await readFile3(new URL(`.${pathname}`, ui2)).catch(() => null);
  if (body === null) return false;
  res.writeHead(200, { "content-type": TYPES[pathname.slice(pathname.lastIndexOf("."))], "cache-control": "no-store" });
  res.end(body);
  return true;
}
function page(res, html, token) {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": POLICY });
  res.end(html.replace('<meta charset="utf-8">', `<meta charset="utf-8"><meta name="lens-token" content="${token}">`));
}

// src/lens/hq.js
var ui = new URL2("./ui/", import.meta.url);
var HQ_PORT = 4180;
var PORTS = 40;
async function listen(server, host, port) {
  const first = port ?? HQ_PORT;
  for (let next = first; ; next++) {
    try {
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(next, host, () => {
          server.off("error", reject);
          resolve();
        });
      });
      return next;
    } catch (error) {
      if (error.code !== "EADDRINUSE" || port !== void 0 || next - first >= PORTS) throw error.code === "EADDRINUSE" ? new Error(`port ${next} is in use; choose another with --port`) : error;
    }
  }
}
async function startHq({ cwd, host = "127.0.0.1", port, options = {} } = {}) {
  if (!isLoopback(host)) throw new Error("HQ host must be loopback-only");
  if (port !== void 0 && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new Error("HQ port must be between 1 and 65535");
  const token = randomBytes(24).toString("hex"), root = await realpath(cwd), clients = /* @__PURE__ */ new Map(), visible = /* @__PURE__ */ new Map();
  const broadcast = (event, data = {}) => {
    for (const client of clients.keys()) client.write(`event: ${event}
data: ${JSON.stringify(data)}

`);
  };
  const office = createOfficeHub({ cwd, broadcast, options: { ...options, watched: () => [...clients.values()].some((page2) => visible.get(page2)) } }), agents = createAgentHub({ cwd, main });
  const engine = await office.open();
  if (!engine.isOwner()) {
    await office.close();
    throw Object.assign(new Error("Maverick HQ is already running for this project"), { code: "HQ_RUNNING" });
  }
  const server = createServer(async (req, res) => {
    const url = new URL2(req.url || "/", "http://localhost"), path = url.pathname;
    try {
      const hook = req.method === "POST" && /^\/api\/hooks\/([a-z0-9][a-z0-9-]{0,40})$/.exec(path);
      if (hook) {
        if (!isLoopback(req.headers.host) || req.headers.origin || req.headers["sec-fetch-site"]) return json(res, 403, { error: "Not allowed" });
        const secret = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
        return json(res, 202, await office.hook(hook[1], secret, await requestBody(req), req.headers["idempotency-key"]));
      }
      if (refused(req, res, token)) return void 0;
      if (path === "/api/health") return json(res, 200, { app: "maverick-hq", pid: process.pid, root, version: packageVersion });
      if (path === "/api/project") return json(res, 200, { name: basename(root), root, version: packageVersion });
      if (path === "/api/office/visible" && req.method === "POST") {
        const body = await requestBody(req);
        if (/^[\w-]{8,40}$/.test(body.page || "")) visible.set(body.page, body.visible === true);
        return json(res, 200, {});
      }
      if (path === "/api/office/file" && req.method === "GET") {
        const { type, data } = await office.file(url.searchParams.get("id"), url.searchParams.get("name")), image = type.startsWith("image/");
        res.writeHead(200, { "content-type": image ? type : "application/octet-stream", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", "cache-control": "no-store", ...!image && { "content-disposition": "attachment" } });
        return res.end(data);
      }
      if (/^\/api\/office(?:\/|$)/.test(path)) return json(res, 200, await office.handle(req.method, path.slice("/api/office/".length), url.searchParams, () => requestBody(req, /\/(?:job|mission|job\/reply)$/.test(path) ? 45 * 1024 * 1024 : void 0)));
      if (path === "/api/agents" && req.method === "GET") return json(res, 200, await agents.providers());
      if (path === "/api/agents/models" && req.method === "GET") return json(res, 200, await agents.models(url.searchParams.get("provider")));
      if (path === "/api/agents/trust" && req.method === "POST") return json(res, 200, await agents.trust(await requestBody(req)));
      if (path === "/api/events") {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
        res.write("event: ready\ndata: {}\n\n");
        const pageId = url.searchParams.get("page");
        clients.set(res, pageId);
        req.once("close", () => {
          clients.delete(res);
          visible.delete(pageId);
        });
        return void 0;
      }
      if (path === "/" && req.method === "GET") {
        const [html, lens] = await Promise.all([readFile4(new URL2("./hq.html", ui), "utf8"), readFile4(new URL2("./index.html", ui), "utf8")]);
        return page(res, html.replace("<!-- icons -->", lens.match(/<svg width="0"[\s\S]*?\n<\/svg>/)?.[0] || ""), token);
      }
      if (req.method === "GET" && await asset(res, ui, path)) return void 0;
      return json(res, 404, { error: "Not found" });
    } catch (error) {
      if (!res.headersSent) json(res, error.status || (/not found/i.test(error.message) ? 404 : 500), { error: error.message });
      return void 0;
    }
  });
  let chosen;
  try {
    chosen = await listen(server, host, port);
  } catch (error) {
    await office.close();
    throw error;
  }
  const address = `http://${host}:${chosen}`;
  await engine.announce(address);
  let stopping = null;
  const stop = () => stopping ??= (async () => {
    await office.close();
    agents.close();
    for (const client of clients.keys()) client.end();
    await new Promise((done) => {
      server.close(done);
      server.closeAllConnections();
    });
  })();
  return { server, address, stop };
}
async function hqStatus(cwd) {
  const lock = await createStore(cwd).running();
  if (!lock?.url || !isLoopback(new URL2(lock.url).host)) return { running: false };
  try {
    const health = await (await globalThis.fetch(`${lock.url}/api/health`, { signal: globalThis.AbortSignal.timeout(1500) })).json();
    if (health.app === "maverick-hq" && health.pid === lock.pid && health.root === await realpath(cwd)) return { running: true, url: lock.url, pid: lock.pid, version: health.version };
  } catch {
  }
  return { running: false };
}
async function openHq(cwd, { port } = {}) {
  const now = await hqStatus(cwd);
  if (now.running) return { ...now, started: false };
  const state = createStore(cwd).state, log = join3(state, "hq.log");
  await mkdir(state, { recursive: true });
  await createStore(cwd).prepare();
  const out = openSync(log, "w"), child = spawn(process.execPath, [join3(packageRoot, "bin", "maverick.js"), "hq", "serve", ...port ? ["--port", String(port)] : []], { cwd, detached: true, stdio: ["ignore", out, out] });
  closeSync(out);
  child.unref();
  let gone = false;
  child.once("exit", () => {
    gone = true;
  });
  child.once("error", () => {
    gone = true;
  });
  for (let i = 0; i < 80; i++) {
    await sleep(150);
    const status = await hqStatus(cwd);
    if (status.running) return { ...status, started: true };
    if (gone) break;
  }
  throw Object.assign(new Error(`Maverick HQ did not start: ${(await readFile4(log, "utf8").catch(() => "")).trim().split("\n").at(-1) || "no output"}`), { status: 500 });
}
async function stopHq(cwd) {
  const status = await hqStatus(cwd);
  if (!status.running) return { stopped: false };
  process.kill(status.pid, "SIGTERM");
  for (let i = 0; i < 60; i++) {
    await sleep(100);
    if (!(await hqStatus(cwd)).running) return { stopped: true, pid: status.pid };
  }
  throw new Error(`Maverick HQ (process ${status.pid}) did not stop`);
}

export {
  requireSlug,
  exclusive,
  taskDetail,
  taskArtifact,
  allRuns,
  runAction,
  setAutoApprove,
  createAgentHub,
  HQ_PORT,
  startHq,
  hqStatus,
  openHq,
  stopHq
};
