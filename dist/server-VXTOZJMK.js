import {
  allRuns,
  createAgentHub,
  exclusive,
  hqStatus,
  openHq,
  requireSlug,
  runAction,
  setAutoApprove,
  taskArtifact,
  taskDetail
} from "./chunk-OA2HRYSB.js";
import {
  main
} from "./chunk-MJZJE3QF.js";
import {
  buildProjectIndex,
  cacheProjectIndex,
  createIndexCache
} from "./chunk-DTKJZ66G.js";
import "./chunk-4XD2SDHZ.js";
import {
  ADAPTERS,
  answerExplainBack,
  buildDevtools,
  detectAdapters,
  listArenas,
  listWorkGraphs,
  postMergeIncidents,
  replayRecorded,
  serializeDevtools
} from "./chunk-V6CSKYJV.js";
import "./chunk-RODFFZI3.js";
import {
  interval,
  lockHolders,
  loopStatus,
  readState as readState2,
  requestStop,
  scorecard,
  verifyLoop
} from "./chunk-GVQ5XC7C.js";
import {
  RUBRICS,
  calibration,
  findFlow,
  loadRubric,
  readLedger,
  readState,
  recordApproval,
  runFlow,
  sealPaths,
  sealReport
} from "./chunk-2MD2KQHR.js";
import {
  LOOP_ID,
  loopIds,
  loopPaths
} from "./chunk-CJM6UDEI.js";
import "./chunk-E43JDYVF.js";
import "./chunk-ATAGVRHD.js";
import {
  IGNORED_DIRS,
  captureOutput,
  getTask,
  listTasks,
  loadConfig
} from "./chunk-45BDD3Y3.js";
import "./chunk-5ZWVM3IA.js";
import "./chunk-YL4AI5AN.js";

// src/lens/server.js
import { createServer } from "http";
import { randomBytes } from "crypto";
import { readFile as readFile2 } from "fs/promises";
import { join as join3 } from "path";
import { URL } from "url";
import { clearTimeout as clearTimeout2, setTimeout as setTimeout2 } from "timers";

// src/lens/loops.js
import { join, sep } from "path";
import { clearTimeout, setTimeout } from "timers";
var MAX_LOOPS = 100;
var MAX_ITERATIONS = 200;
var TASK = /^[a-z0-9][a-z0-9-]{1,80}$/;
var fail = (status, message) => Object.assign(new Error(message), { status });
function summary(task, state, live) {
  const last = state.iterations.at(-1);
  return {
    task,
    id: state.loopId,
    lane: state.lane || null,
    kind: state.arena ? `arena ${state.arena.competitor}` : state.fork ? `fork of #${state.fork.from?.iteration}` : state.lane ? `lane ${state.lane}` : null,
    status: state.status,
    reason: state.reason,
    live: Boolean(live),
    mode: state.mode,
    flow: state.flow?.name,
    iteration: state.iterations.length,
    accepted: state.spent?.accepted || 0,
    maxIterations: state.budgets?.maxIterations ?? null,
    subtask: state.inFlight?.scope && state.inFlight.scope !== "goal" ? state.inFlight.scope : last?.subtask?.id || null,
    score: state.checkpoint?.score ? { passed: state.checkpoint.score.passed, blocking: state.checkpoint.score.blocking, failing: state.checkpoint.score.failingCount, subtasksDone: state.checkpoint.score.subtasksDone, subtasksTotal: state.checkpoint.score.subtasksTotal } : null,
    spent: state.spent,
    budgets: state.budgets,
    providers: [...new Set(state.iterations.map((item) => item.provider))],
    rung: state.escalation?.rung || null,
    holdout: state.sealed ? { sealId: state.sealed.sealId, feedback: state.sealed.feedback, queries: state.sealed.queries, final: state.status === "running" ? null : state.sealed.final && { passed: state.sealed.final.passed, total: state.sealed.final.total, OI: state.sealed.final.OI } } : null,
    tainted: state.checkpoint?.tainted || null,
    quarantined: (state.quarantine || []).reduce((sum, item) => sum + (item.count ?? item.notes?.length ?? 0), 0),
    startedAt: state.createdAt,
    updatedAt: state.updatedAt,
    endedAt: state.endedAt
  };
}
function createLoopHub({ cwd, broadcast, onEnd = () => {
} }) {
  const seen = /* @__PURE__ */ new Map(), timers = /* @__PURE__ */ new Map();
  const taskDir = async (task) => {
    if (!TASK.test(String(task || ""))) throw fail(400, "A valid task id is required.");
    return (await getTask(cwd, task)).dir;
  };
  const loopId = (id) => {
    if (!LOOP_ID.test(String(id || ""))) throw fail(400, "A valid loop id is required.");
    return id;
  };
  return {
    /** Every loop of every task, newest activity first. */
    async list() {
      const config = await loadConfig(cwd), loops = [], graphs = [], arenas = [];
      for (const { task } of await listTasks(cwd, config).catch(() => [])) {
        const dir = join(cwd, config.taskRoot, task), holders = await lockHolders(dir);
        for (const record of (await listWorkGraphs(dir)).slice(0, 10)) graphs.push({ task, id: record.id, outcome: record.outcome, reason: record.reason, branch: record.branch, startedAt: record.startedAt, metrics: record.metrics, waves: record.waves.map((wave) => ({ n: wave.n, lanes: wave.lanes.map((lane) => ({ name: lane.name, subtasks: lane.subtasks, outcome: lane.outcome || null, merged: lane.merged ?? null, loopId: lane.loopId || null })), predicted: wave.predicted.map((item) => ({ a: item.a, b: item.b, kinds: item.reasons.map((reason) => reason.kind) })), real: wave.real.map((item) => ({ kind: item.kind, lane: item.lane || null, subtasks: item.subtasks || [], files: item.files || [], predicted: item.predicted })) })) });
        for (const record of (await listArenas(dir)).slice(0, 10)) arenas.push({ task, id: record.id, subtask: record.subtask, createdAt: record.createdAt, ranking: record.ranking, decision: record.decision, competitors: record.competitors.map((item) => ({ id: item.id, provider: item.provider, outcome: item.evidence?.outcome, oracle: item.evidence?.oracle, judge: item.evidence?.judge?.status || null, diff: item.evidence?.diff?.lines ?? null, loopId: item.loopId })) });
        for (const id of (await loopIds(dir)).slice(0, 10)) {
          const state = await readState2(dir, id).catch(() => null);
          if (state) loops.push(summary(task, state, holders.some((holder) => holder.loopId === id) && state.status === "running"));
        }
      }
      return { loops: loops.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, MAX_LOOPS), graphs: graphs.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt))).slice(0, 20), arenas: arenas.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 20) };
    },
    async detail(task, id) {
      const dir = await taskDir(task), info = await loopStatus(dir, loopId(id));
      if (!info) throw fail(404, "Loop not found.");
      const { state } = info;
      const decisions = (await readLedger(loopPaths(dir, id).ledger)).filter((entry) => entry.type === "decision").slice(-50).map(({ data }) => ({ id: data.id, n: data.n, rubric: data.rubric, version: data.version, tier: data.tier, answer: data.answer, probability: data.probability, threshold: data.threshold, advisory: data.advisory, needsHuman: data.needsHuman, calibration: data.calibration, eligible: data.eligible }));
      return { task, live: Boolean(info.running), stopPending: info.stopPending, forecast: info.forecast, next: info.next, decisions, summary: summary(task, state, info.running), state: { ...state, iterations: state.iterations.slice(-MAX_ITERATIONS).map((item) => ({ ...item, findings: (item.findings || []).slice(0, 50) })) } };
    },
    async ledger(task, id) {
      return verifyLoop(cwd, await taskDir(task), loopId(id));
    },
    /** The flight recorder: the recorded loop through the policy functions under other settings. Read-only. */
    async replay(task, id, set = []) {
      await taskDir(task);
      try {
        return await replayRecorded(cwd, task, { loop: loopId(id), set: set.slice(0, 20).map(String) });
      } catch (error) {
        throw error.status ? error : fail(400, error.message);
      }
    },
    async stop(task, id, reason) {
      const dir = await taskDir(task), state = await readState2(dir, loopId(id));
      if (!state) throw fail(404, "Loop not found.");
      const holders = await lockHolders(dir);
      if (state.status !== "running" || !holders.some((holder) => holder.loopId === id)) throw fail(409, "This loop is not running.");
      await requestStop(dir, { loopId: id, reason: typeof reason === "string" && reason.trim() ? reason.trim().slice(0, 200) : void 0, by: "Lens" });
      return { requested: true, live: true };
    },
    /** A file under a task's loops/ changed: tell the page, and on a terminal transition refresh the project. */
    onFileChange(name) {
      const parts = String(name).split(/[\\/]/), at = parts.lastIndexOf("loops");
      if (at < 1 || !LOOP_ID.test(parts[at + 1] || "") || parts[at + 2] !== "state.json") return;
      const task = parts[at - 1], id = parts[at + 1], key = `${task}${sep}${id}`;
      clearTimeout(timers.get(key));
      timers.set(key, setTimeout(async () => {
        timers.delete(key);
        const dir = await taskDir(task).catch(() => null), state = dir && await readState2(dir, id).catch(() => null);
        if (!state) return;
        const before = seen.get(key);
        seen.set(key, state.status);
        broadcast("loop", { task, id, status: state.status, iteration: state.iterations.length, phase: state.inFlight?.phase || null });
        if (before === "running" && state.status !== "running") {
          broadcast("loop-end", { task, id, status: state.status });
          onEnd();
        }
      }, 200));
    },
    close() {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    }
  };
}

// src/lens/system.js
var fail2 = (message, status = 400) => Object.assign(new Error(message), { status });
var REF = /^[a-z]+\/[a-z0-9][a-z0-9._-]*$/;
var LANG = /^[a-z]{2}(?:-[A-Z]{2})?$/;
function parse(output) {
  const start = output.search(/[[{]/);
  if (start < 0) return null;
  try {
    return JSON.parse(output.slice(start));
  } catch {
    return null;
  }
}
async function json(main2, cwd, argv) {
  return exclusive(async () => {
    try {
      const { output } = await captureOutput(() => main2([...argv, "--json"], cwd));
      return { ok: true, data: parse(output), output };
    } catch (error) {
      return { ok: false, data: parse(error.output || ""), output: error.output || "", error: error.message };
    }
  });
}
async function capabilities(main2, cwd) {
  const [catalog, installed, detected] = await Promise.all([json(main2, cwd, ["catalog"]), json(main2, cwd, ["installed"]), detectAdapters(cwd).catch(() => [])]);
  const found = new Set((detected || []).map((adapter) => adapter.id || adapter));
  return {
    catalog: catalog.data || [],
    installed: Array.isArray(installed.data) ? installed.data : [],
    adapters: ADAPTERS.map((adapter) => ({ id: adapter.id, name: adapter.name, home: adapter.home, detected: found.has(adapter.id) })),
    errors: [catalog, installed].filter((result) => !result.ok).map((result) => result.error)
  };
}
async function capability(main2, cwd, ref) {
  if (!REF.test(String(ref || ""))) throw fail2("A capability reference like skill/maverick-build is required.");
  const result = await json(main2, cwd, ["catalog", "show", ref]);
  if (!result.ok) throw fail2(result.error, 404);
  return result.data;
}
async function changeCapabilities(main2, cwd, body) {
  const action = String(body.action || ""), refs = Array.isArray(body.refs) ? body.refs.map(String) : [];
  if (!["add", "remove", "sync"].includes(action)) throw fail2("action must be add, remove or sync");
  if (action !== "sync" && (!refs.length || refs.some((ref) => !REF.test(ref)))) throw fail2("Name at least one capability, like skill/maverick-build.");
  const to = Array.isArray(body.to) ? body.to.map(String) : [];
  if (to.some((id) => !ADAPTERS.some((adapter) => adapter.id === id))) throw fail2(`Unknown tool; use ${ADAPTERS.map((adapter) => adapter.id).join(", ")}`);
  const argv = [action, ...action === "sync" ? [] : refs, ...action === "add" && to.length ? ["--to", to.join(",")] : [], ...body.allowExec && action === "add" ? ["--allow-exec"] : [], ...body.force ? ["--force"] : [], body.apply ? "--yes" : "--dry-run"];
  const result = await json(main2, cwd, argv);
  return { ...result, command: `maverick ${argv.join(" ")}` };
}
async function settings(main2, cwd) {
  const [config, doctor, language, stack] = await Promise.all([json(main2, cwd, ["config", "show"]), json(main2, cwd, ["doctor"]), json(main2, cwd, ["language"]), json(main2, cwd, ["stack"])]);
  return { config: config.data, configError: config.ok ? null : config.error, doctor: doctor.data, language: language.data, stack: stack.data };
}
async function changeSettings(main2, cwd, body) {
  if (body.action === "language") {
    const docs = String(body.docs || ""), code = String(body.code || "");
    if (!LANG.test(docs) || !LANG.test(code)) throw fail2("Languages are codes like en, pt-BR or es.");
    const result = await json(main2, cwd, ["language", docs, code]);
    return { ...result, command: `maverick language ${docs} ${code}` };
  }
  if (body.action === "adapter") {
    const id = String(body.id || "");
    if (!/^[a-z][a-z0-9-]*$/.test(id)) throw fail2("An adapter id is required.");
    const result = await json(main2, cwd, ["adapter", "install", id]);
    return { ...result, command: `maverick adapter install ${id}` };
  }
  throw fail2("action must be language or adapter");
}

// src/lens/decide.js
import { readdir, readFile } from "fs/promises";
import { join as join2 } from "path";
async function decisionDashboard(cwd) {
  const config = await loadConfig(cwd);
  const rubrics = await Promise.all(Object.keys(RUBRICS).map(async (id) => ({ id, ...await calibration(cwd, await loadRubric(cwd, id)) })));
  return { scorecard: await scorecard(cwd, config), rubrics };
}
async function holdoutDashboard(cwd) {
  const config = await loadConfig(cwd), tasks = [], warnings = [];
  const dirs = await readdir(join2(cwd, config.taskRoot), { withFileTypes: true }).catch(() => []);
  for (const dir of dirs.filter((d) => d.isDirectory())) {
    try {
      const report = await sealReport({ cwd, task: dir.name, taskDir: join2(cwd, config.taskRoot, dir.name), config });
      if (!report.sealed) continue;
      const sealed = report.sealed, entries = await readLedger(sealPaths(cwd, dir.name, sealed.sealId).ledger);
      const last = entries.findLast((e) => e.type === "seal-run");
      const loopDirs = await readdir(join2(cwd, config.taskRoot, dir.name, "loops"), { withFileTypes: true }).catch(() => []);
      const loops = await Promise.all(loopDirs.filter((d) => d.isDirectory()).map((d) => readFile(join2(cwd, config.taskRoot, dir.name, "loops", d.name, "state.json"), "utf8").then(JSON.parse).catch(() => null)));
      const spent = loops.filter(Boolean).reduce((sum, loop) => ({ cost: sum.cost + (loop.spent?.costUsd || 0), time: sum.time + (loop.spent?.activeMs || 0), unknown: sum.unknown + (loop.spent?.costUnknown || 0) }), { cost: 0, time: 0, unknown: 0 });
      const durationMs = entries.filter((e) => e.type === "seal-run").reduce((sum, e) => sum + (e.data.durationMs || 0), 0);
      const extraCost = sealed.authoring?.costUsd != null && (sealed.review?.costUsd != null || !sealed.review) ? sealed.authoring.costUsd + (sealed.review?.costUsd || 0) : null;
      tasks.push({ task: dir.name, state: report.state, sealId: sealed.sealId, surface: sealed.surface, tests: sealed.tests, discriminating: sealed.discriminating, baseFailureRate: sealed.tests ? sealed.discriminating / sealed.tests : null, queries: report.queries, suspended: sealed.suspended?.length || 0, amended: Boolean(sealed.amendedFrom), review: sealed.review || null, approval: sealed.approval || null, ledgerValid: report.ledger.ok, S: last?.data.S ?? null, OI: last?.data.OI ?? null, durationMs, overhead: { cost: spent.cost && !spent.unknown && extraCost !== null ? extraCost / spent.cost : null, time: spent.time && sealed.authoring ? (durationMs + sealed.authoring.durationMs) / spent.time : null } });
    } catch (error) {
      warnings.push(`${dir.name}: ${error.message}`);
    }
  }
  const history = await postMergeIncidents(cwd, config.autonomy?.windowDays || 30), merged = [...new Set(history.commits.map((c) => c.task).filter(Boolean))];
  const cohorts = [true, false].map((sealed) => {
    const group = merged.filter((task) => tasks.some((t) => t.task === task) === sealed);
    return { sealed, tasks: group.length, defects: interval(group.filter((task) => history.incidents.some((i) => i.task === task)).length, group.length), observational: true };
  });
  return { tasks, warnings, cohorts, amendmentRate: tasks.length ? tasks.filter((t) => t.amended).length / tasks.length : null, targets: { baseFailureRate: 0.9, amendmentRate: 0.2, overhead: 0.15 } };
}

// src/lens/server.js
var ui = new URL("./ui/", import.meta.url);
var page = new URL("./index.html", ui);
var TYPES = { ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" };
var ASSET = /^\/(?:[a-z0-9-]+\/)?[a-z0-9-]+\.(?:js|css|svg)$/;
var LOOPBACK = /* @__PURE__ */ new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
async function requestBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    return {};
  }
}
function json2(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
var hostOf = (value) => String(value || "").replace(/:\d+$/, "").toLowerCase();
var unwatched = (name) => {
  const parts = String(name).split(/[\\/]/);
  return parts.some((part, at) => (part === ".maverick" ? ["cache", "office"].includes(parts[at + 1]) : IGNORED_DIRS.has(part)) || part === "worktrees" && at > 0 && parts[at - 1].startsWith("."));
};
var SETTLE_MS = 300;
var MAX_PAUSE_MS = 3e4;
async function startLens({ cwd, host = "127.0.0.1", port = 4173, watch = true } = {}) {
  if (!LOOPBACK.has(host)) throw new Error("Lens host must be loopback-only");
  if (!Number.isInteger(Number(port)) || Number(port) < 1 || Number(port) > 65535) throw new Error("Lens port must be between 1 and 65535");
  const token = randomBytes(24).toString("hex");
  const cache = createIndexCache();
  let body = null, timer = null;
  let homes = /* @__PURE__ */ new Map(), taskRoots = [], follow = () => {
  };
  const buildIndex = async () => {
    const index = await buildProjectIndex(cwd, { cache, worktrees: true }), next = Buffer.from(JSON.stringify(index));
    await cacheProjectIndex(cwd, index, next);
    body = next;
    homes = new Map(index.tasks.filter((task) => task.worktree).map((task) => [task.id, task.worktree]));
    taskRoots = index.worktrees.map((item) => item.taskRoot);
    follow(taskRoots);
  };
  const local = (task) => {
    const home = homes.get(String(task || ""));
    if (home) throw Object.assign(new Error(`This task is being worked on in the ${home.name} worktree, so Lens shows it read-only here. Run Maverick in ${home.path} to change it.`), { status: 409 });
    return task;
  };
  await buildIndex();
  let devtools = null, building = null, version = 0, generation = 0;
  const clients = /* @__PURE__ */ new Set();
  const broadcast = (event, data = {}) => {
    for (const client of clients) client.write(`event: ${event}
data: ${JSON.stringify({ version, ...data })}

`);
  };
  const analysis = () => {
    if (devtools) return Promise.resolve(devtools);
    if (!building) {
      const started = generation;
      building = buildDevtools(cwd).then((report) => {
        const result = { report, body: Buffer.from(JSON.stringify(serializeDevtools(report))) };
        building = null;
        if (started === generation) devtools = result;
        return result;
      }, (error) => {
        building = null;
        throw error;
      });
    }
    return building;
  };
  const discardAnalysis = () => {
    devtools = null;
    generation++;
  };
  let running = null, queued = null, stale = false, pauseUntil = 0;
  const rebuild = async () => {
    const started = Date.now();
    stale = false;
    try {
      await buildIndex();
    } catch (error) {
      stale = true;
      throw error;
    } finally {
      const spent = Date.now() - started;
      pauseUntil = Date.now() + Math.min(spent * 4, MAX_PAUSE_MS);
    }
    discardAnalysis();
    version++;
    broadcast("changed");
  };
  const refresh = () => {
    if (!running) return running = rebuild().finally(() => {
      running = null;
    });
    return queued ??= running.catch(() => {
    }).then(() => {
      queued = null;
      return refresh();
    });
  };
  const onProjectChange = () => {
    timer ??= setTimeout2(() => {
      timer = null;
      if (clients.size) refresh().catch(() => {
      });
      else {
        stale = true;
        discardAnalysis();
      }
    }, Math.max(SETTLE_MS, pauseUntil - Date.now()));
  };
  const agents = createAgentHub({ cwd, main, broadcast, onFinish: () => refresh().catch(() => {
  }) });
  const loops = createLoopHub({ cwd, broadcast, onEnd: () => refresh().catch(() => {
  }) });
  const server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    if (!LOOPBACK.has(hostOf(req.headers.host))) {
      res.writeHead(421);
      return res.end("Misdirected request");
    }
    if (req.method === "POST" && (req.headers["x-lens-token"] !== token || req.headers.origin && !LOOPBACK.has(hostOf(new URL(req.headers.origin).host)))) return json2(res, 403, { error: "Missing or invalid Lens token." });
    try {
      if (url.pathname === "/api/project") {
        if (stale) await refresh();
        return json2(res, 200, body);
      }
      if (url.pathname === "/api/task-flow") {
        const task = String(url.searchParams.get("task") || "");
        if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(task)) return json2(res, 400, { error: "A valid task id is required." });
        const name = String(url.searchParams.get("flow") || "ship");
        const [flow, item] = await Promise.all([findFlow(cwd, name), getTask(cwd, task)]);
        const state = await readState(item.dir, flow.name);
        return json2(res, 200, { task, flow: { name: flow.name, description: flow.description, contract: flow.contract, gates: flow.gates }, state, lastRun: state.runs.at(-1) || null });
      }
      if (url.pathname === "/api/task") {
        const task = url.searchParams.get("task");
        return json2(res, 200, await taskDetail(cwd, task, homes.get(task)));
      }
      if (url.pathname === "/api/explain/answer" && req.method === "POST") {
        const body2 = await requestBody(req);
        requireSlug(body2.task);
        local(body2.task);
        const state = await answerExplainBack(cwd, body2.task, String(body2.id || ""), String(body2.text || ""), typeof body2.by === "string" && body2.by.trim() ? body2.by.trim() : void 0);
        await refresh();
        return json2(res, 200, state);
      }
      if (url.pathname === "/api/artifact") {
        const task = url.searchParams.get("task");
        return json2(res, 200, await taskArtifact(cwd, task, url.searchParams.get("file"), homes.get(task)));
      }
      if (url.pathname === "/api/runs") return json2(res, 200, { runs: await allRuns(cwd) });
      if (url.pathname === "/api/action" && req.method === "POST") {
        const body2 = await requestBody(req);
        requireSlug(body2.task);
        local(body2.task);
        const result = await runAction(cwd, main, body2);
        await refresh();
        return json2(res, 200, result);
      }
      if (url.pathname === "/api/agents" && req.method === "GET") return json2(res, 200, await agents.providers());
      if (url.pathname === "/api/agents/runs") return json2(res, 200, await agents.runs());
      if (url.pathname === "/api/agents/run" && req.method === "GET") return json2(res, 200, agents.get(url.searchParams.get("id")));
      if (url.pathname === "/api/agents/transcript") return json2(res, 200, await agents.transcript(url.searchParams.get("task"), url.searchParams.get("file")));
      if (url.pathname === "/api/agents/run" && req.method === "POST") {
        const body2 = await requestBody(req);
        local(body2.task);
        const run = await agents.start(body2);
        await refresh();
        return json2(res, 202, run);
      }
      if (url.pathname === "/api/agents/stop" && req.method === "POST") return json2(res, 200, agents.stop((await requestBody(req)).id));
      if (url.pathname === "/api/agents/models") return json2(res, 200, await agents.models(url.searchParams.get("provider")));
      if (url.pathname === "/api/agents/stage" && req.method === "POST") {
        const result = await agents.setStage(await requestBody(req));
        await refresh();
        return json2(res, 200, result);
      }
      if (url.pathname === "/api/agents/trust" && req.method === "POST") {
        const result = await agents.trust(await requestBody(req));
        await refresh();
        return json2(res, 200, result);
      }
      if (url.pathname === "/api/hq" && req.method === "GET") return json2(res, 200, await hqStatus(cwd));
      if (url.pathname === "/api/hq/open" && req.method === "POST") return json2(res, 200, await openHq(cwd));
      if (url.pathname === "/api/loops" && req.method === "GET") return json2(res, 200, await loops.list());
      if (url.pathname === "/api/loop" && req.method === "GET") return json2(res, 200, await loops.detail(url.searchParams.get("task"), url.searchParams.get("id")));
      if (url.pathname === "/api/loop/replay" && req.method === "GET") return json2(res, 200, await loops.replay(url.searchParams.get("task"), url.searchParams.get("id"), url.searchParams.getAll("set")));
      if (url.pathname === "/api/loop/ledger" && req.method === "GET") return json2(res, 200, await loops.ledger(url.searchParams.get("task"), url.searchParams.get("id")));
      if (url.pathname === "/api/loops/stop" && req.method === "POST") {
        const body2 = await requestBody(req);
        return json2(res, 202, await loops.stop(body2.task, body2.id, body2.reason));
      }
      if (url.pathname === "/api/capabilities" && req.method === "GET") return json2(res, 200, await capabilities(main, cwd));
      if (url.pathname === "/api/capability") return json2(res, 200, await capability(main, cwd, url.searchParams.get("ref")));
      if (url.pathname === "/api/capabilities" && req.method === "POST") {
        const result = await changeCapabilities(main, cwd, await requestBody(req));
        if (result.ok && result.data?.applied !== false) await refresh();
        return json2(res, 200, result);
      }
      if (url.pathname === "/api/scorecard" && req.method === "GET") return json2(res, 200, await decisionDashboard(cwd));
      if (url.pathname === "/api/holdouts" && req.method === "GET") return json2(res, 200, await holdoutDashboard(cwd));
      if (url.pathname === "/api/settings" && req.method === "GET") return json2(res, 200, await settings(main, cwd));
      if (url.pathname === "/api/settings" && req.method === "POST") {
        const result = await changeSettings(main, cwd, await requestBody(req));
        await refresh();
        return json2(res, 200, result);
      }
      if (url.pathname === "/api/devtools") {
        if (url.searchParams.has("refresh")) discardAnalysis();
        return json2(res, 200, (await analysis()).body);
      }
      if (url.pathname === "/api/source") {
        const { report } = await analysis(), file = url.searchParams.get("file") || "";
        const known = report.fileIndex.has(file) || report.routes.items.some((route) => route.file === file) || report.integrations.manifests.includes(file);
        if (!known) return json2(res, 404, { error: "Unknown file." });
        const text = await readFile2(join3(report.root, file), "utf8").catch(() => null);
        if (text === null) return json2(res, 404, { error: "File not readable." });
        const lines = text.split("\n");
        return json2(res, 200, { file, root: report.root, lines: lines.length > 4e3 ? lines.slice(0, 4e3) : lines, truncated: lines.length > 4e3, imports: report.edges.filter((edge) => edge[0] === file).map((edge) => edge[1]), importedBy: report.edges.filter((edge) => edge[1] === file).map((edge) => edge[0]) });
      }
      if (url.pathname === "/api/events") {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
        res.write(`event: ready
data: ${JSON.stringify({ version })}

`);
        clients.add(res);
        req.once("close", () => clients.delete(res));
        if (stale) refresh().catch(() => {
        });
        return void 0;
      }
      if (url.pathname === "/api/refresh" && req.method === "POST") {
        await refresh();
        res.writeHead(204);
        return res.end();
      }
      if (url.pathname === "/api/improvements" && req.method === "POST") {
        const body2 = await requestBody(req), slug = String(body2.slug || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 81);
        if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(slug)) return json2(res, 400, { error: "A valid improvement title is required." });
        const idea = [body2.title, body2.detail].filter((value) => typeof value === "string" && value.trim()).join(". ") || slug, workflow = ["strict", "spec-driven"].includes(body2.preset) ? body2.preset : "standard";
        try {
          await exclusive(() => main(["new", idea, "--slug", slug, "--no-launch", ...workflow === "standard" ? [] : ["--workflow", workflow]], cwd));
          await refresh();
          return json2(res, 201, { slug, preset: workflow });
        } catch (error) {
          return json2(res, 409, { error: error.message });
        }
      }
      if (url.pathname === "/api/task-flow/run" && req.method === "POST") {
        const body2 = await requestBody(req), task = String(body2.task || ""), name = String(body2.flow || "ship");
        if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(task)) return json2(res, 400, { error: "A valid task id is required." });
        local(task);
        const [flow, item] = await Promise.all([findFlow(cwd, name), getTask(cwd, task)]);
        const invoke = async (argv) => main(argv, cwd);
        const result = await exclusive(() => runFlow({ cwd, task, taskDir: item.dir, invoke }, flow, { reset: Boolean(body2.reset), autoApprove: body2.autoApprove === true }));
        await refresh();
        return json2(res, 200, { flow: flow.name, task, run: result.run, next: result.next, notes: result.notes });
      }
      if (url.pathname === "/api/task-flow/auto-approve" && req.method === "POST") {
        const result = await setAutoApprove(cwd, main, await requestBody(req));
        await refresh();
        return json2(res, 200, result);
      }
      if (url.pathname === "/api/task-flow/approval" && req.method === "POST") {
        const body2 = await requestBody(req), task = String(body2.task || ""), name = String(body2.flow || "ship"), gateId = String(body2.gate || ""), decision = body2.decision === "reject" ? "reject" : "approve";
        if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(task)) return json2(res, 400, { error: "A valid task id is required." });
        if (decision === "reject" && (typeof body2.reason !== "string" || !body2.reason.trim())) return json2(res, 400, { error: "A rejection needs a reason." });
        local(task);
        const [flow, item] = await Promise.all([findFlow(cwd, name), getTask(cwd, task)]);
        if (!flow.gates.some((candidate) => candidate.id === gateId && ["approval", "judge"].includes(candidate.type))) return json2(res, 404, { error: "Approval gate not found." });
        const by = typeof body2.by === "string" && body2.by.trim().slice(0, 80) || "human", reason = typeof body2.reason === "string" && body2.reason.trim() ? body2.reason.trim().slice(0, 500) : void 0;
        const invoke = async (argv) => main(argv, cwd);
        const { approval, run, next } = await exclusive(() => recordApproval({ cwd, task, taskDir: item.dir, invoke }, flow, gateId, { decision, by, reason }));
        await refresh();
        return json2(res, 200, { approval, outcome: run?.outcome || null, next });
      }
      if (req.method === "GET" && ASSET.test(url.pathname)) {
        const body2 = await readFile2(new URL(`.${url.pathname}`, ui)).catch(() => null);
        if (body2 !== null) {
          res.writeHead(200, { "content-type": TYPES[url.pathname.slice(url.pathname.lastIndexOf("."))], "cache-control": "no-store" });
          return res.end(body2);
        }
      }
      if (url.pathname === "/") {
        const html = (await readFile2(page, "utf8")).replace('<meta charset="utf-8">', `<meta charset="utf-8"><meta name="lens-token" content="${token}">`);
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'" });
        return res.end(html);
      }
      res.writeHead(404);
      res.end("Not found");
    } catch (error) {
      if (!res.headersSent) json2(res, error.status || (/not found/i.test(error.message) ? 404 : 500), { error: error.message });
    }
  });
  if (watch) {
    const { watch: fsWatch } = await import("fs");
    const watcher = fsWatch(cwd, { recursive: true }, (_event, name) => {
      if (name && unwatched(name)) return;
      if (name && /[\\/]loops[\\/]/.test(String(name))) {
        loops.onFileChange(name);
        return;
      }
      onProjectChange();
    });
    const watched = /* @__PURE__ */ new Map();
    follow = (roots) => {
      for (const [dir, item] of watched) if (!roots.includes(dir)) {
        item.close();
        watched.delete(dir);
      }
      for (const dir of roots) if (!watched.has(dir)) {
        try {
          const item = fsWatch(dir, { recursive: true }, (_event, name) => {
            if (!name || !/(?:^|[\\/])(?:loops|evidence)[\\/]/.test(String(name))) onProjectChange();
          });
          item.on("error", () => {
            item.close();
            watched.delete(dir);
          });
          watched.set(dir, item);
        } catch {
        }
      }
    };
    follow(taskRoots);
    server.once("close", () => {
      clearTimeout2(timer);
      watcher.close();
      for (const item of watched.values()) item.close();
      for (const client of clients) client.end();
    });
  }
  server.once("close", () => {
    agents.close();
    loops.close();
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(Number(port), host, resolve);
  });
  return server;
}
export {
  startLens
};
