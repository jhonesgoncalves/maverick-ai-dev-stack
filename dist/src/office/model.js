import { z } from 'zod';
import { EFFORTS, PERMISSIONS } from '../core/enums.js';

// What an office is made of. A bot is a Markdown file with front matter in `.maverick/office/bots/`:
// the front matter is its configuration, the body is its instructions. Both are versioned with the
// project, so a team is reviewed and shared like any other file. Runtime state never goes there.

export const ID = /^[a-z0-9][a-z0-9-]{0,40}$/;
export const THEMES = ['maverick', 'daylight', 'sunset', 'night', 'blueprint'];
/** Where a bot that can edit works: on a git branch of its own, or directly in the project. */
export const WORKSPACES = ['branch', 'project'];
/** A character is drawn from these choices: no images, so a bot file says all there is about its face. */
export const KINDS = ['person', 'robot'];
export const SKINS = ['#FFE0C7', '#F6C79D', '#DFA06E', '#B97845', '#8A5530', '#5B3620'];
export const HAIRS = ['short', 'side', 'bob', 'long', 'bun', 'ponytail', 'curly', 'afro', 'mohawk', 'bald'];
export const HAIR_COLORS = ['#2B2320', '#5A3825', '#9A5B2E', '#D9482B', '#E9B44C', '#A9A7A5', '#7C4DBE', '#2F8F9D'];
export const SHIRTS = ['#FF6B00', '#F2B632', '#E5533D', '#EE7FA3', '#9B7BEA', '#4C83F0', '#48B5E8', '#2FB5A0', '#58B368', '#A9B83E', '#F3EBDD', '#6B7385'];
export const EXTRAS = ['none', 'glasses', 'headphones', 'beard', 'cap', 'beanie', 'crown', 'bow', 'flower', 'scarf'];
export const ROUTINE_EVERY = ['hour', 'day', 'weekday', 'week', 'commit'];

/** Hard limits no setting can lift: they end delegation cycles and runaway missions. */
export const LIMITS = { depth: 3, jobsPerMission: 16, bots: 40, notes: 40, noteLength: 300, knowledge: 20000, meetingBots: 6, maxConcurrency: 12 };

const line = max => z.string().trim().min(1).max(max).refine(value => !/[\r\n]/.test(value), 'must be a single line');
export const lookSchema = z.object({ kind: z.enum(KINDS), skin: z.enum(SKINS), hair: z.enum(HAIRS), hairColor: z.enum(HAIR_COLORS), shirt: z.enum(SHIRTS), extra: z.enum(EXTRAS) });
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'use a time such as 09:00');
export const routineSchema = z.object({ id: z.string().regex(ID), title: line(80), prompt: z.string().trim().min(1).max(4000), every: z.enum(ROUTINE_EVERY), at: time.default('09:00'), weekday: z.number().int().min(0).max(6).default(1), enabled: z.boolean().default(false) });

export const botSchema = z.object({
  id: z.string().regex(ID),
  name: line(32),
  role: line(60),
  room: line(28).default('Studio'),
  lead: z.boolean().default(false),
  look: lookSchema,
  provider: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).optional(),
  model: z.string().regex(/^[\w.:/@-]+$/, 'has no spaces or shell characters').max(120).optional(),
  effort: z.enum(EFFORTS).optional(),
  permission: z.enum(PERMISSIONS).default('read-only'),
  workspace: z.enum(WORKSPACES).default('branch'),
  reviewer: z.string().regex(ID).optional(),
  // The project's checks decide when a change of this bot is done.
  checks: z.boolean().default(true),
  skills: z.array(z.string().regex(/^[\w.-]{1,64}$/)).max(6).default([]),
  dailyRuns: z.number().int().min(1).max(1000).optional(),
  routines: z.array(routineSchema).max(8).default([]),
  enabled: z.boolean().default(true),
  instructions: z.string().trim().max(8000).default('')
});

export const settingsSchema = z.object({
  version: z.literal(1).default(1),
  name: line(28).default('Maverick HQ'),
  // The first version called its only light room "paper" and wrote it for everyone: that was not a choice.
  theme: z.preprocess(value => (value === 'paper' ? 'maverick' : value), z.enum(THEMES)).default('maverick'),
  // `auto`: live once a provider is trusted and installed, rehearsal until then.
  mode: z.enum(['auto', 'live', 'rehearsal']).default('auto'),
  concurrency: z.number().int().min(1).max(LIMITS.maxConcurrency).default(3),
  dailyJobs: z.number().int().min(1).max(1000).default(60),
  dailyCostUsd: z.number().positive().max(10000).optional(),
  minutesPerJob: z.number().positive().max(240).default(20),
  approveDelegatedWrites: z.boolean().default(true),
  reviewRounds: z.number().int().min(1).max(4).default(2),
  checkRounds: z.number().int().min(0).max(5).default(2),
  linkDependencies: z.boolean().default(true),
  // Git-ignored files a bot's private checkout needs, such as .env.test. Empty on purpose: they may hold secrets.
  copyFiles: z.array(z.string().min(1).max(200).refine(value => !/^[/\\~]|^[a-zA-Z]:|(^|[/\\])\.\.([/\\]|$)/.test(value), 'must be a path inside the project')).max(20).default([]),
  // Desks moved by hand, by bot id, in floor tiles.
  layout: z.record(z.string().regex(ID), z.object({ x: z.number().int().min(0).max(80), y: z.number().int().min(0).max(80) })).default({})
});

const text = max => z.string().trim().max(max).catch('');
const list = (item, max) => z.array(item).catch([]).transform(items => items.slice(0, max));
/** What a bot may ask the office for. The bot proposes; the office validates and executes. */
export const replySchema = z.object({
  status: z.enum(['done', 'needs-input', 'blocked']).catch('done'),
  summary: text(2000),
  questions: list(z.string().trim().min(1).max(600), 6),
  files: list(z.string().max(300), 200),
  remember: list(z.string().trim().min(1).max(LIMITS.noteLength), 5),
  verdict: z.enum(['approve', 'changes']).optional().catch(undefined),
  data: z.record(z.string().max(40), z.unknown()).catch({}),
  delegate: list(z.object({ to: z.string().min(1).max(60), title: z.string().trim().min(1).max(120), brief: z.string().trim().min(1).max(6000), after: list(z.number().int().min(0).max(20), 8).optional() }), 8)
});

/** The last `office` block of an answer, and the text around it. A missing or broken block is `null`, never an error. */
export function parseReply(answer = '') {
  const source = String(answer), blocks = [...source.matchAll(/```office\s*\n([\s\S]*?)```/g)];
  const prose = source.replace(/```office\s*\n[\s\S]*?(?:```|$)/g, '').trim();
  if (!blocks.length) return { reply: null, prose };
  try { const parsed = replySchema.safeParse(JSON.parse(blocks.at(-1)[1])); return { reply: parsed.success ? parsed.data : null, prose }; } catch { return { reply: null, prose }; }
}

export const slugify = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 36) || 'bot';

/** A stable look from a name, so a new bot has a face before anyone configures one. */
export function lookFor(seed) {
  let hash = 2166136261;
  for (const char of String(seed)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  const pick = (items, shift) => items[(hash >>> shift) % items.length];
  return { kind: 'person', skin: pick(SKINS, 3), hair: pick(HAIRS.slice(0, 9), 7), hairColor: pick(HAIR_COLORS.slice(0, 6), 11), shirt: pick(SHIRTS, 15), extra: pick(EXTRAS, 20) };
}

/** The activity a tool call shows in the room. Names differ per CLI, so they are matched loosely. */
export function activityOf(name = '') {
  const tool = String(name).toLowerCase();
  if (/web|fetch|browser|search_web|url/.test(tool)) return 'browsing';
  if (/edit|write|patch|replace|create|file_change|notebook/.test(tool)) return 'writing';
  if (/bash|shell|exec|command|terminal|run/.test(tool)) return 'running';
  return 'reading';
}

/** What a flow asked a bot to fill in, with its types, and the names of what is missing. Nothing is guessed. */
export function readFields(fields, data) {
  const values = {}, missing = [];
  for (const { key, type, options } of fields) {
    const given = data?.[key]; let value;
    if (type === 'text') value = typeof given === 'string' ? given.slice(0, 20000) : given === undefined || given === null ? undefined : JSON.stringify(given).slice(0, 20000);
    else if (type === 'number') { const parsed = given === null || given === '' || typeof given === 'boolean' ? NaN : Number(given); value = Number.isFinite(parsed) ? parsed : undefined; }
    else if (type === 'yes-no') value = typeof given === 'boolean' ? given : /^(yes|true)$/i.test(given) ? true : /^(no|false)$/i.test(given) ? false : undefined;
    else if (type === 'list') value = Array.isArray(given) ? given.slice(0, 100) : undefined;
    else value = options.find(option => option.toLowerCase() === String(given ?? '').trim().toLowerCase());
    if (value === undefined) missing.push(key); else values[key] = value;
  }
  return { values, missing };
}
