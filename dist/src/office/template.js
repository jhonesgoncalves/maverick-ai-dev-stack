// {{step.field}} in the texts of a flow. Only a lookup: nothing is evaluated, only own properties
// are read, and what is put in is never looked at again, so text from outside cannot ask for more.

const SPOT = /\{\{\s*([A-Za-z0-9_][\w-]*(?:\.[\w-]+)*)\s*(?:\|([^{}]{0,200}))?\}\}/g, BANNED = new Set(['__proto__', 'prototype', 'constructor']);
export function lookup(data, path) { let value = data; for (const key of path.split('.')) { if (BANNED.has(key) || value === null || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined; value = value[key]; } return value; }
export const asText = value => (value === undefined || value === null ? '' : typeof value === 'string' ? value : typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value));
export const references = text => [...String(text ?? '').matchAll(SPOT)].map(match => match[1]);
/** The text with every spot filled; `missing` collects what had neither a value nor a fallback. */
export const render = (text, data, missing = []) => String(text ?? '').replace(SPOT, (_all, path, fallback) => { const value = lookup(data, path); if (value === undefined || value === null || value === '') { if (fallback === undefined) missing.push(path); return fallback?.trim() ?? ''; } return asText(value); });
/** A value keeps its type when the whole text is one spot; otherwise it is text. */
export function valueOf(text, data) { const only = /^\s*\{\{\s*([\w.-]+)\s*\}\}\s*$/.exec(String(text ?? '')); return only ? lookup(data, only[1]) : render(text, data); }
/** A list from whatever a step gave: a list, JSON, or lines of text with their bullets removed. */
export function asList(value) {
  if (Array.isArray(value)) return value; if (value === undefined || value === null || value === '') return []; if (typeof value === 'object') return Object.values(value);
  try { const parsed = JSON.parse(value); if (Array.isArray(parsed)) return parsed; } catch { /* lines, then */ } return String(value).split('\n').map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
}
const number = value => { const parsed = typeof value === 'number' ? value : Number(String(value).replace(/[^\d.,-]/g, '').replace(',', '.')); return Number.isFinite(parsed) ? parsed : NaN; };
const truthy = value => (typeof value === 'string' ? !['', 'false', 'no', 'não', 'nao', '0', 'null'].includes(value.trim().toLowerCase()) : Array.isArray(value) ? value.length > 0 : Boolean(value));
export const OPERATORS = { is: (a, b) => asText(a).trim().toLowerCase() === asText(b).trim().toLowerCase(), 'is-not': (a, b) => !OPERATORS.is(a, b), contains: (a, b) => (Array.isArray(a) ? a.some(item => OPERATORS.is(item, b)) : asText(a).toLowerCase().includes(asText(b).toLowerCase())), 'contains-not': (a, b) => !OPERATORS.contains(a, b), more: (a, b) => number(a) > number(b), less: (a, b) => number(a) < number(b), yes: a => truthy(a), no: a => !truthy(a), empty: a => asText(a).trim() === '' || (Array.isArray(a) && !a.length), filled: a => !OPERATORS.empty(a) };
export const judge = (rules, match, data) => rules[match === 'any' ? 'some' : 'every'](rule => OPERATORS[rule.op](valueOf(rule.left, data), valueOf(rule.right, data)));
