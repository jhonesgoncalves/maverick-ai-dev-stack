import { drawBot } from './bot.js';
import { at, building, cat, chair, coffeeBar, coffeeTable, desk, plant, rack, roomSign, roomWall, roundTable, shadowOf, shelf, sofa, TILE, WALL, wallLife, yourDesk } from './furniture.js';
import { CELL, fits, obstacles, planFloor, route, seatOf } from './layout.js';
import { HAND, mark, Pen, SANS } from './pen.js';
import { alpha, mix, STATES, THEMES, WORKING } from './themes.js';

// The living room: where every bot is, what it is doing and the camera. It only reads presence and
// events that really happened; the one thing it makes up is where a free bot strolls.

const SPEED = 2.7;
const POSE = { thinking: ['think', 'thinking'], reading: ['type', 'busy'], writing: ['type', 'busy'], running: ['type', 'busy'], browsing: ['type', 'busy'], waiting: ['sit', 'calm'], error: ['sit', 'error'], off: ['sleep', 'asleep'], idle: ['sit', 'calm'] };
const hashOf = id => [...id].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 997, 7);
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function createScene(canvas, { onPick = () => {}, onMove = () => {} } = {}) {
  const ctx = canvas.getContext('2d'), actors = new Map(), flights = [], sparks = [], cache = { key: '', canvas: document.createElement('canvas') };
  let bots = [], presence = {}, settings = {}, stats = {}, plan = planFloor([]), blocked = obstacles(plan), theme = THEMES.maverick, width = 0, height = 0, ratio = 1;
  let cam = null, fitted = true, clock = 0, last = 0, frame = 0, selected = null, hovered = null, arranging = false, dragging = null, stopped = false, recorder = null;
  const stateOf = id => presence[id]?.state || 'idle', workingNow = () => bots.some(bot => WORKING.has(stateOf(bot.id)));

  /* ── Where everyone should be ─────────────────────────────────── */
  const hang = () => { const { lounge, width: w, front } = plan; return [{ x: lounge.x + 1.75, y: lounge.y + 1.5, pose: 'sit', z: 0.42 }, { x: lounge.x + 3.15, y: lounge.y + 1.5, pose: 'sit', z: 0.42 }, { x: lounge.x + 1.4, y: lounge.y + 3.8, pose: 'sip', turn: -1 }, { x: lounge.x - 0.9, y: lounge.y + 1.4, pose: 'sip', turn: 1 }, { x: w / 2 + 3.6, y: front + 0.5, pose: 'talk', turn: 1 }, { x: w / 2 + 4.6, y: front + 0.1, pose: 'stand', turn: -1 }, { x: 1.3, y: front + 0.5, pose: 'sip', turn: 1 }, { x: w / 2 - 3.6, y: front + 4.6, pose: 'stand' }]; };
  function target(actor) {
    const state = stateOf(actor.id), spot = plan.desks.get(actor.id); if (!spot) return null;
    const seat = { ...seatOf(spot), pose: 'sit', z: 0.34, desk: true };
    if (state === 'meeting') {
      const crowd = bots.filter(bot => stateOf(bot.id) === 'meeting' && presence[bot.id].job === presence[actor.id].job).map(bot => bot.id), angle = crowd.indexOf(actor.id) / crowd.length * Math.PI * 2 - 2.36, x = plan.meeting.x + Math.cos(angle) * 2.05, y = plan.meeting.y + Math.sin(angle) * 2.05, { speaking } = presence[actor.id];
      return { x, y, pose: speaking ? 'talk' : 'stand', turn: Math.max(-1, Math.min(1, (plan.meeting.x - x - (plan.meeting.y - y)) * 0.6)), back: plan.meeting.x - x + plan.meeting.y - y < -1.6, speaking };
    }
    if (state === 'needs-you') { const line = bots.filter(bot => stateOf(bot.id) === 'needs-you').sort((a, b) => String(presence[a.id].since).localeCompare(String(presence[b.id].since))).findIndex(bot => bot.id === actor.id), row = Math.floor(line / 4); return { x: plan.you.x - 1.5 + (line % 4) * 1.05 + row * 0.5, y: plan.you.y - 1.35 - row, pose: 'raise' }; }
    // A hand-over is carried in person, unless real work calls the bot back to its desk.
    if (actor.errand && !WORKING.has(state)) { const other = plan.desks.get(actor.errand.to); if (other) { return { x: other.x + 2.5, y: other.y + 2.5, pose: 'hold', turn: -1, back: true, errand: true }; } }
    if (STATES[state]?.desk) return seat;
    if (clock > actor.strollAt) {
      actor.strollAt = clock + 13 + (actor.seed * 7 + Math.floor(clock)) % 17; const free = hang().filter(place => ![...actors.values()].some(other => other !== actor && other.stroll && Math.hypot(other.stroll.x - place.x, other.stroll.y - place.y) < 0.6));
      actor.stroll = (actor.seed + Math.floor(clock / 5)) % 5 < 1 || !free.length ? null : free[(actor.seed + Math.floor(clock)) % free.length];
    }
    return actor.stroll || seat;
  }
  function place() {
    for (const id of actors.keys()) if (!plan.desks.has(id)) actors.delete(id);
    for (const bot of bots) {
      if (!actors.has(bot.id)) { const fresh = actors.size && clock > 1, seat = seatOf(plan.desks.get(bot.id)), seed = hashOf(bot.id); actors.set(bot.id, { id: bot.id, seed, x: fresh ? plan.width - 0.6 : seat.x, y: fresh ? plan.front + 0.4 : seat.y, path: [], turn: 0, strollAt: clock + 2 + seed % 8, stroll: null, cheer: fresh ? clock + 2 : 0 }); }
      actors.get(bot.id).bot = bot;
    }
  }
  function step(dt) {
    for (const actor of actors.values()) {
      const goal = target(actor); if (!goal) continue;
      const key = `${goal.x.toFixed(2)},${goal.y.toFixed(2)}`; if (actor.goal !== key) { actor.goal = key; actor.path = route(plan, blocked, actor, goal); actor.arrived = 0; }
      if (reduced()) Object.assign(actor, { x: goal.x, y: goal.y, path: [] });
      let left = SPEED * (goal.errand ? 1.35 : 1) * dt; actor.back = false;
      while (actor.path.length && left > 0) { const next = actor.path[0], dx = next.x - actor.x, dy = next.y - actor.y, far = Math.hypot(dx, dy); if (far <= left) { actor.x = next.x; actor.y = next.y; left -= far; actor.path.shift(); } else { actor.x += dx / far * left; actor.y += dy / far * left; left = 0; } if (far > 0.02) { const across = dx - dy; actor.turn = Math.abs(across) > 0.05 * far ? Math.sign(across) : 0; actor.back = dx + dy < -0.35 * far; } }
      actor.walking = actor.path.length > 0; actor.spot = actor.walking ? null : goal; if (!actor.walking) { actor.turn = goal.turn || 0; actor.back = Boolean(goal.back); if (goal.errand && !actor.arrived) actor.arrived = clock; if (goal.errand && clock - actor.arrived > 1.5) { actor.errand = null; actor.goal = null; } }
    }
    for (const item of flights) item.t += dt / item.time; for (const item of sparks) { item.t += dt; item.x += item.vx * dt; item.y += item.vy * dt; item.vy += 170 * dt; }
    for (const list of [flights, sparks]) for (let i = list.length - 1; i >= 0; i--) if (list[i].t >= (list[i].life || 1)) list.splice(i, 1);
  }

  /* ── Drawing ──────────────────────────────────────────────────── */
  const bounds = () => ({ left: -plan.height * TILE.w - 78, right: plan.width * TILE.w + 78, top: -WALL * TILE.z - 26, bottom: (plan.width + plan.height) * TILE.h + 76 });
  function fitInto(w, h, pad = { top: 60, right: 12, bottom: 78, left: 12 }) { const box = bounds(), scale = Math.min((w - pad.left - pad.right) / (box.right - box.left), (h - pad.top - pad.bottom) / (box.bottom - box.top), 2); return { scale, x: pad.left + (w - pad.left - pad.right) / 2 - (box.left + box.right) / 2 * scale, y: pad.top + (h - pad.top - pad.bottom) / 2 - (box.top + box.bottom) / 2 * scale }; }
  function paper(g, w, h, unit = 1) { g.fillStyle = theme.paper; g.fillRect(0, 0, w, h); g.fillStyle = alpha(theme.label || theme.ink, theme.name === 'Blueprint' ? 0.1 : 0.07); const gap = 26 * unit; if (theme.name === 'Blueprint') { for (let x = gap; x < w; x += gap) g.fillRect(x, 0, 1, h); for (let y = gap; y < h; y += gap) g.fillRect(0, y, w, 1); } else for (let x = gap; x < w; x += gap) for (let y = gap; y < h; y += gap) { g.beginPath(); g.arc(x, y, 1.1 * unit, 0, 7); g.fill(); } }
  function still(g, camera, density, cached) {
    if (!cached) return building(g, plan, theme, settings);
    const box = bounds(), scale = Math.min(camera.scale * density, 2.8), key = [theme.name, settings.name, plan.width, plan.height, scale.toFixed(3), JSON.stringify(plan.rooms.map(room => [room.x, room.y, room.w, room.h]))].join('|');
    if (cache.key !== key) { cache.key = key; cache.canvas.width = Math.ceil((box.right - box.left) * scale); cache.canvas.height = Math.ceil((box.bottom - box.top) * scale); const inner = cache.canvas.getContext('2d'); inner.setTransform(scale, 0, 0, scale, -box.left * scale, -box.top * scale); building(inner, plan, theme, settings); }
    return g.drawImage(cache.canvas, box.left, box.top, box.right - box.left, box.bottom - box.top);
  }
  function poseOf(actor) { const state = stateOf(actor.id), spot = actor.spot; if (actor.walking) return [actor.errand ? 'hold' : 'walk', 'calm']; if (actor.cheer > clock && !WORKING.has(state)) return ['cheer', 'happy']; if (spot?.desk) return POSE[state] || ['sit', 'calm']; return [spot?.pose || 'stand', spot?.speaking ? 'talking' : state === 'needs-you' ? 'calm' : 'happy']; }
  function person(g, actor, layer) { const [pose, mood] = poseOf(actor); g.save(); g.translate(...at(actor.x, actor.y, actor.spot?.z || 0)); g.scale(1.06, 1.06); if (actor.walking && actor.errand) g.translate(0, -Math.abs(Math.sin(clock * 10)) * 1.5); drawBot(g, { look: actor.bot.look, t: reduced() ? 1 : clock, seed: actor.seed, pose, mood, turn: actor.turn, back: actor.back, ink: theme.dark && theme.name !== 'Blueprint' ? '#14110F' : '#26282F', shadow: actor.spot?.z ? null : shadowOf(theme), layer }); g.restore(); }
  function world(g, camera, density, cached) {
    g.save(); g.transform(camera.scale, 0, 0, camera.scale, camera.x, camera.y); still(g, camera, density, cached);
    const pen = new Pen(g, theme.ink), t = reduced() ? 1 : clock, items = [], add = (y, draw) => items.push([y, draw]), { lounge, width: w, height: h, front, meeting, you } = plan, busy = workingNow();
    wallLife(pen, plan, theme, { busy: bots.filter(bot => WORKING.has(stateOf(bot.id))).length, asking: bots.filter(bot => stateOf(bot.id) === 'needs-you').length, done: stats.done || 0 });
    add(w / 2 + 1, () => shelf(pen.seed(21), theme, w / 2 - 0.4, 0.14)); add(w - 0.4, () => rack(pen.seed(22), theme, w - 1, 0.3, t, busy)); add(1.5, () => plant(pen.seed(23), theme, 0.6, 0.75, t, true)); add(front + 1, () => plant(pen.seed(24), theme, 0.6, front + 0.3, t)); add(h + 0.1, () => plant(pen.seed(25), theme, 0.6, h - 0.6, t, true)); add(w + h - 1, () => plant(pen.seed(26), theme, w - 0.6, h - 0.5, t));
    add(meeting.x + meeting.y, () => roundTable(pen.seed(27), theme, meeting)); add(you.x + you.y + 0.3, () => yourDesk(pen.seed(28), theme, you, stats.asking || 0)); add(you.x + you.y + 1.4, () => chair(pen.seed(29), theme, you.x + 0.75, you.y + 1.25, '#FF6B00'));
    add(lounge.x + lounge.y + 3, () => sofa(pen.seed(30), theme, lounge)); add(lounge.x + lounge.y + 5.2, () => coffeeTable(pen.seed(31), theme, lounge)); add(lounge.x + lounge.y + 4, () => coffeeBar(pen.seed(32), theme, lounge.x - 0.1, lounge.y + 2.5, t)); add(lounge.x + lounge.y + 8, () => cat(pen.seed(33), theme, lounge.x + 3.9, lounge.y + 4.1, t));
    for (const room of plan.rooms) { for (let i = 0; i < room.w; i++) add(room.x + i + room.y + 0.2, () => roomWall(pen.seed(room.x + i), theme, room, 'a', i)); for (let i = 0; i < room.h; i++) add(room.x + room.y + i + 0.2, () => roomWall(pen.seed(room.y + i), theme, room, 'b', i)); add(room.x + room.y + room.h + 0.9, () => roomSign(pen.seed(room.x + 5), theme, room)); }
    for (const actor of actors.values()) {
      const held = dragging?.id === actor.id, base = plan.desks.get(actor.id); if (!base) continue; const spot = held && dragging.spot ? { ...base, ...dragging.spot } : base, state = stateOf(actor.id), here = Boolean(actor.spot?.desk), light = here && STATES[state]?.desk && !['off', 'waiting'].includes(state) ? STATES[state].color : null, seat = seatOf(spot);
      add(seat.x + seat.y - 0.1, () => chair(pen.seed(actor.seed), theme, seat.x, seat.y, mix(theme.floors[spot.tone][1], '#8A8F9C', 0.35)));
      add(spot.x + spot.y + 3.05, () => desk(pen.seed(actor.seed), theme, spot, { light, color: actor.bot.look.shirt, papers: stats.byBot?.[actor.id] || 0, t, pet: actor.seed }));
      if (!held) add(actor.x + actor.y + (here ? 0.15 : actor.spot?.z ? 1.1 : 0), () => { if (here) { person(g, actor, 'body'); person(g, actor, 'arms'); } else person(g, actor, 'all'); });
      if (arranging) add(held ? 9999 : -1, () => { const edge = [at(spot.x, spot.y), at(spot.x + CELL.w, spot.y), at(spot.x + CELL.w, spot.y + CELL.h - 0.6), at(spot.x, spot.y + CELL.h - 0.6)], color = held && !dragging.ok ? '#E03E36' : '#FF6B00'; g.setLineDash([6, 5]); pen.poly(edge, alpha(color, held ? 0.24 : 0.1), color, 2); g.setLineDash([]); });
    }
    items.sort((a, b) => a[0] - b[0]).forEach(([, draw]) => draw());
    for (const item of flights) flight(pen, item); for (const item of sparks) { g.save(); g.globalAlpha = Math.max(0, 1 - item.t / item.life); g.translate(item.x, item.y); g.rotate(item.spin * item.t); g.fillStyle = item.color; g.strokeStyle = theme.ink; g.lineWidth = 0.8; g.beginPath(); g.rect(-3.5, -2, 7, 4); g.fill(); g.stroke(); g.restore(); }
    g.restore();
  }
  /** A paper plane with a dashed trail. */
  function flight(pen, item) {
    const g = pen.ctx, t = Math.min(1, item.t), ease = t * t * (3 - 2 * t), at = k => [item.from[0] + (item.to[0] - item.from[0]) * k, item.from[1] + (item.to[1] - item.from[1]) * k - Math.sin(Math.PI * k) * item.lift], [x, y] = at(ease), [px, py] = at(Math.max(0, ease - 0.02));
    g.save(); g.setLineDash([3, 8]); g.strokeStyle = item.color; g.lineWidth = 2.4; g.beginPath(); for (let i = 0; i <= 20; i++) g[i ? 'lineTo' : 'moveTo'](...at(ease * i / 20)); g.stroke(); g.setLineDash([]); g.translate(x, y); g.rotate(Math.atan2(y - py, x - px)); pen.seed(5).path('M14 0L-11-10L-6 0L-11 10z', '#FFFDF8', '#26282F'); pen.path('M14 0L-6 0L-8 5z', item.color, '#26282F', 1.4); g.restore();
  }

  /* ── Names and speech, in screen pixels so they stay readable ─── */
  const weight = id => { const state = stateOf(id); return id === selected ? 5 : state === 'needs-you' ? 4 : state === 'error' ? 3.5 : presence[id]?.speaking ? 3.4 : WORKING.has(state) && state !== 'meeting' ? 3 : id === hovered ? 2 : 0; };
  function icon(pen, name, x, y, s, color) {
    const g = pen.ctx; g.save(); g.translate(x, y); g.scale(s / 14, s / 14); pen.width = 1.7; const ink = theme.plain ? pen.ink : '#26282F';
    if (name === 'dots') for (const k of [-1, 0, 1]) { g.fillStyle = color; g.beginPath(); g.arc(k * 5, Math.sin(clock * 5 + k) * 1.4, 2, 0, 7); g.fill(); } else if (name === 'gear') { g.save(); g.rotate(clock * 1.5); for (let i = 0; i < 8; i++) { g.rotate(Math.PI / 4); pen.line(0, -4.500, 0, -7, 2.3, ink); } pen.oval(0, 0, 4.4, 4.4, color, ink, 1.5); g.restore(); } else if (name === 'pen') pen.path('M-6 6l1.500-4.500L4-7L7-4L-2 5z', color, ink, 1.5); else if (name === 'eye') { pen.path('M-7.500 0C-4-5.500 4-5.500 7.500 0C4 5.500-4 5.500-7.500 0z', '#fff', ink, 1.5); pen.oval(Math.sin(clock * 2) * 1.8, 0, 2.4, 2.4, color, null); } else if (name === 'talk') pen.path('M-7-6h14v9h-8l-4 4v-4h-2z', color, ink, 1.5); else if (name === 'glass') pen.path('M-5-7h10M-5 7h10M-4-7C-4-2 4 2 4 7M4-7C4-2-4 2-4 7', null, ink, 1.7); else if (name === 'hand') pen.path('M-5 1V-3.500q0-1.500 1.300-1.500t1.300 1.500V-6q0-1.500 1.300-1.500T.200-6v0q0-1.500 1.300-1.500T2.800-6v1.500q0-1.400 1.300-1.400T5.400-4.500V2.500Q5.400 7 .500 7Q-3 7-5 3.500L-7 .500q0-1.500 2 .5z', color, ink, 1.4); else if (name === 'alert') { pen.path('M0-7L8 6.500H-8z', color, ink, 1.5); pen.line(0, -2, 0, 2, 2, '#fff'); pen.oval(0, 4.3, 0.9, 0.9, '#fff', null); } else if (name === 'zzz') pen.text('z z', 0, 0, 13, ink, { align: 'center' });
    g.restore();
  }
  function labels(g, camera, w, scale = 1) {
    const pen = new Pen(g, theme.label || theme.ink, 1.8 * scale), taken = [], big = Math.max(0.8, Math.min(1.25, camera.scale * 1.05)) * scale, screen = (x, y) => [x * camera.scale + camera.x, y * camera.scale + camera.y], hit = box => taken.some(other => box.x < other.x + other.w + 2 && box.x + box.w + 2 > other.x && box.y < other.y + other.h + 2 && box.y + box.h + 2 > other.y);
    for (const actor of actors.values()) {
      if (dragging?.id === actor.id) continue; const here = actor.spot?.desk, spot = plan.desks.get(actor.id), [wx, wy] = here ? at(spot.x + 1.5, spot.y + 1.95, 0.25) : at(actor.x, actor.y), [x, y] = screen(wx, wy + 12), size = 12 * big; g.font = `600 ${size}px ${SANS}`; const tw = g.measureText(actor.bot.name).width, box = { x: x - tw / 2 - size * 0.7, y: y - size * 0.8, w: tw + size * 1.4, h: size * 1.65 };
      for (let i = 0; i < 3 && hit(box); i++) box.y += box.h + 1; taken.push(box); actor.label = box; pen.seed(actor.seed).box(box.x, box.y, box.w, box.h, actor.id === selected ? '#FF6B00' : theme.plate || theme.card, { r: box.h / 2, width: 1.5 * scale, stroke: theme.edge }); pen.text(actor.bot.name, x, box.y + box.h / 2 + 0.5, size, actor.id === selected ? '#090909' : theme.label || theme.ink, { align: 'center', font: SANS, weight: 600 });
    }
    for (const actor of [...actors.values()].sort((a, b) => weight(b.id) - weight(a.id))) {
      if (dragging?.id === actor.id) continue; const state = STATES[stateOf(actor.id)], info = presence[actor.id] || {}, [ax, ay] = at(actor.x, actor.y, actor.spot?.z || 0), [x, head] = screen(ax, ay - 76), loud = weight(actor.id) > 1 && !actor.walking, said = loud ? info.activity || (stateOf(actor.id) === 'idle' ? '' : state.label) : '', size = 12.5 * big;
      if (!said) { if (state.sign && actor.spot && stateOf(actor.id) !== 'meeting') { const r = size * 0.95, box = { x: x + 8 * camera.scale, y: head - r * 1.6, w: r * 2, h: r * 2 }; if (!hit(box)) { taken.push(box); pen.oval(box.x + r, box.y + r, r, r, theme.plate || '#FFFDF8', theme.edge || '#26282F', 1.5 * scale); icon(pen, state.sign, box.x + r, box.y + r, size * 0.95, state.color); } } continue; }
      g.font = `600 ${size}px ${SANS}`; const limit = Math.min(190 * big, w * 0.42), words = said.split(' '), rows = ['']; for (const word of words) { const next = `${rows.at(-1)} ${word}`.trim(); if (g.measureText(next).width <= limit || !rows.at(-1)) rows[rows.length - 1] = next; else rows.push(word); }
      const cut = text => { let next = text; while (next.length > 3 && g.measureText(`${next}…`).width > limit) next = next.slice(0, -1); return next === text ? text : `${next}…`; }, shown = rows.length > 2 ? [cut(rows[0]), cut(`${rows[1]}…`).replace(/…+$/, '…')] : rows.map(cut), tw = Math.max(...shown.map(row => g.measureText(row).width)), bw = tw + size * 3.1, bh = shown.length * size * 1.35 + size * 0.95, box = { x: Math.max(8, Math.min(w - bw - 8, x - Math.min(bw * 0.38, 70 * big))), y: head - bh - size * 0.85, w: bw, h: bh }, rest = box.y;
      for (let i = 0; i < 5 && hit(box); i++) box.y -= size * 1.9; if (hit(box) && actor.id !== selected) continue; taken.push(box);
      const alarm = stateOf(actor.id) === 'error', asks = stateOf(actor.id) === 'needs-you', fill = theme.plain ? (alarm ? '#2A1210' : asks ? '#2A1D0A' : theme.plate) : alarm ? '#FFE1DD' : stateOf(actor.id) === 'needs-you' ? '#FFE9BF' : '#FFFDF8', line = theme.plain ? (alarm ? '#EF5350' : asks ? '#F6AD55' : '#4A4A46') : alarm ? '#B3261E' : stateOf(actor.id) === 'needs-you' ? '#A85A00' : '#26282F'; pen.seed(actor.seed + 9);
      if (rest - box.y > 4) { g.setLineDash([4 * scale, 4 * scale]); pen.line(x, box.y + bh, x, head - 2, 1.5 * scale, theme.edge || theme.ink); g.setLineDash([]); }
      g.fillStyle = alpha('#000000', theme.dark ? 0.3 : 0.16); g.beginPath(); g.roundRect(box.x + 2 * scale, box.y + 3.5 * scale, bw, bh, 11 * big); g.fill(); pen.box(box.x, box.y, bw, bh, fill, { r: 11 * big, stroke: line }); const tx = Math.max(box.x + 14 * big, Math.min(box.x + bw - 22 * big, x - 4)); g.fillStyle = fill; g.strokeStyle = line; g.lineWidth = 1.8 * scale; g.beginPath(); g.moveTo(tx, box.y + bh - 1.2 * scale); g.lineTo(tx + 5 * big, box.y + bh + 9 * big); g.lineTo(tx + 12 * big, box.y + bh - 1.2 * scale); g.fill(); g.stroke();
      icon(pen, state.sign || 'dots', box.x + size * 1.15, box.y + size * 1.1, size * 1.02, state.color); shown.forEach((row, i) => pen.text(row, box.x + size * 2.2, box.y + size * 1.15 + i * size * 1.35, size, theme.label || '#26282F', { font: SANS, weight: 600 })); pen.width = 1.8 * scale;
    }
  }

  function paint() {
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0); if (fitted || !cam) cam = fitInto(width, height);
    paper(ctx, width, height); world(ctx, cam, ratio, true); labels(ctx, cam, width);
    if (recorder) { const progress = Math.min(1, (clock - recorder.started) / recorder.seconds); picture(recorder.g, recorder.canvas.width, recorder.canvas.height, 1 + (0.5 - Math.cos(progress * Math.PI * 2) / 2) * 0.28); }
  }
  /** One picture at any size, with the name of the office and the mark. */
  function picture(g, w, h, zoom = 1) {
    const unit = Math.min(w, h) / 1080, tall = h > w * 1.3, side = 34 * unit, crew = tall ? bots.slice(0, 12) : [], rows = Math.ceil(crew.length / (crew.length > 8 ? 4 : crew.length > 4 ? Math.ceil(crew.length / 2) : 4)), camera = fitInto(w, h, { top: (tall ? 130 : 90) * unit, bottom: (tall ? 330 + rows * 300 : 150) * unit, left: side, right: side }); camera.x = w / 2 - (w / 2 - camera.x) * zoom; const middle = h * (tall ? 0.34 : 0.5); camera.y = middle - (middle - camera.y) * zoom; camera.scale *= zoom;
    g.setTransform(1, 0, 0, 1, 0, 0); paper(g, w, h, 1.6 * unit); world(g, camera, 1, false); labels(g, camera, w, Math.max(1, 1.35 * unit));
    // A tall picture has room for the whole team, lined up under its office.
    crew.forEach((bot, i) => { const each = Math.ceil(crew.length / rows), row = Math.floor(i / each), inRow = Math.min(each, crew.length - row * each), x = w / 2 + (i % each - (inRow - 1) / 2) * Math.min(250, 960 / each) * unit, foot = h - (330 + (rows - row - 1) * 300) * unit, big = Math.min(2.9, 11 / each) * unit, crewPen = new Pen(g, theme.ink, 2.6 * unit).seed(i + 2); g.save(); g.translate(x, foot); g.scale(big, big); drawBot(g, { look: bot.look, t: clock + i * 0.7, seed: hashOf(bot.id), pose: ['stand', 'cheer', 'raise', 'sip'][i % 4], mood: 'happy', shadow: shadowOf(theme), ink: theme.dark && theme.name !== 'Blueprint' ? '#14110F' : '#26282F' }); g.restore(); g.font = `600 ${26 * unit}px ${SANS}`; const nw = g.measureText(bot.name).width + 34 * unit; crewPen.box(x - nw / 2, foot + 16 * unit, nw, 42 * unit, theme.card, { r: 21 * unit }); crewPen.text(bot.name, x, foot + 38 * unit, 26 * unit, theme.ink, { align: 'center', font: SANS, weight: 600 }); }); const y = h - (tall ? 150 : 82) * unit, pen = new Pen(g, theme.ink, 3 * unit).seed(4), name = settings.name || 'Maverick HQ'; g.font = `400 ${46 * unit}px ${HAND}`; const tw = g.measureText(name).width; pen.box(side + 12 * unit, y - 44 * unit, tw + 120 * unit, 78 * unit, '#FF6B00', { r: 14 * unit, stroke: '#26282F' }); mark(g, side + 34 * unit, y - 21 * unit, 52 * unit, '#26282F'); pen.text(name, side + 104 * unit, y - 3 * unit, 46 * unit, '#26282F'); pen.text(`${bots.length} ${bots.length === 1 ? 'bot' : 'bots'} at work with Maverick AI`, side + tw + 160 * unit, y, 30 * unit, theme.ink);
  }

  /* ── Loop and pointer ─────────────────────────────────────────── */
  const moving = () => flights.length || sparks.length || recorder || dragging || [...actors.values()].some(actor => actor.walking);
  function loop(now) { if (stopped) return; frame = window.requestAnimationFrame(loop); if (!canvas.isConnected || !width) return; const gap = now - last; if (gap < (moving() ? 24 : reduced() ? 400 : 55)) return; const dt = Math.min(0.1, gap / 1000); last = now; clock += dt; step(dt); paint(); }
  const resize = () => { const box = canvas.getBoundingClientRect(); if (!box.width) return; ratio = Math.min(2, window.devicePixelRatio || 1); width = box.width; height = box.height; canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio); paint(); };
  const observer = new window.ResizeObserver(resize); observer.observe(canvas); document.fonts?.load(`20px ${HAND}`).then(() => { cache.key = ''; }).catch(() => {});
  const inside = (box, px, py) => box && px > box.x && px < box.x + box.w && py > box.y && py < box.y + box.h, toWorld = (px, py) => { const x = (px - cam.x) / cam.scale, y = (py - cam.y) / cam.scale; return { x: (x / TILE.w + y / TILE.h) / 2, y: (y / TILE.h - x / TILE.w) / 2 }; }, point = event => { const box = canvas.getBoundingClientRect(); return [event.clientX - box.left, event.clientY - box.top]; };
  function pickAt(px, py) {
    const sx = (px - cam.x) / cam.scale, sy = (py - cam.y) / cam.scale, list = [...actors.values()].sort((a, b) => b.x + b.y - a.x - a.y), found = list.find(actor => inside(actor.label, px, py)) || list.find(actor => { const [x, y] = at(actor.x, actor.y, actor.spot?.z || 0); return Math.abs(sx - x) < 19 && sy < y + 4 && sy > y - 76; }); if (found) return { bot: found.id };
    const spot = toWorld(px, py); if (Math.abs(spot.x - plan.you.x) < 2 && Math.abs(spot.y - plan.you.y) < 1.1) return { you: true }; for (const [id, place] of plan.desks) if (spot.x > place.x && spot.x < place.x + 3 && spot.y > place.y && spot.y < place.y + 2.3) return { bot: id }; return null;
  }
  const pointers = new Map(); let press = null;
  canvas.addEventListener('pointerdown', event => { const [x, y] = point(event); canvas.setPointerCapture(event.pointerId); pointers.set(event.pointerId, [x, y]); press = { x, y, cam: { ...cam }, moved: false }; const held = arranging && pickAt(x, y)?.bot; if (held) { const from = toWorld(x, y), spot = plan.desks.get(held); dragging = { id: held, dx: from.x - spot.x, dy: from.y - spot.y, spot: null, ok: true }; } if (pointers.size === 2) { const [a, b] = [...pointers.values()]; press.pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); dragging = null; } });
  canvas.addEventListener('pointermove', event => {
    const [x, y] = point(event); if (!press) { const hit = pickAt(x, y); hovered = hit?.bot || null; canvas.style.cursor = hit ? arranging ? 'grab' : 'pointer' : 'default'; return; } pointers.set(event.pointerId, [x, y]);
    if (press.pinch && pointers.size === 2) { const [a, b] = [...pointers.values()]; zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, press.cam.scale * Math.hypot(a[0] - b[0], a[1] - b[1]) / press.pinch); return; }
    if (Math.hypot(x - press.x, y - press.y) > 4) press.moved = true; if (dragging) { const to = toWorld(x, y), spot = { x: Math.round(to.x - dragging.dx), y: Math.round(to.y - dragging.dy) }; dragging.spot = spot; dragging.ok = fits(plan, dragging.id, spot); } else if (press.moved) { fitted = false; cam = { ...cam, x: press.cam.x + x - press.x, y: press.cam.y + y - press.y }; }
  });
  const release = event => { pointers.delete(event.pointerId); if (!press) return; const { moved, x, y } = press; press = pointers.size ? press : null; if (dragging) { const { id, spot, ok } = dragging; dragging = null; if (spot && ok) onMove(id, spot); return; } if (!moved && event.type === 'pointerup') onPick(pickAt(x, y)); };
  canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release); canvas.addEventListener('pointerleave', () => { hovered = null; });
  function zoomAt(px, py, scale) { const next = Math.max(0.2, Math.min(3.2, scale)); cam = { scale: next, x: px - (px - cam.x) * next / cam.scale, y: py - (py - cam.y) * next / cam.scale }; fitted = false; }
  canvas.addEventListener('wheel', event => { event.preventDefault(); const [x, y] = point(event); if (event.ctrlKey || event.metaKey || Math.abs(event.deltaY) > Math.abs(event.deltaX)) zoomAt(x, y, cam.scale * Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0016))); else { fitted = false; cam.x -= event.deltaX; } }, { passive: false }); canvas.addEventListener('dblclick', () => { fitted = true; });

  const headOf = id => { const actor = actors.get(id); return actor ? at(actor.x, actor.y, 1.7) : at(plan.you.x, plan.you.y, 1.4); };
  function confetti(id, count = 30) { if (reduced()) return; const [x, y] = headOf(id), colors = ['#FF6B00', '#F2B632', '#58B368', '#48B5E8', '#EE7FA3', '#9B7BEA']; for (let i = 0; i < count; i++) sparks.push({ x, y, vx: (Math.random() - 0.5) * 170, vy: -50 - Math.random() * 130, t: 0, life: 1.1 + Math.random() * 0.7, spin: (Math.random() - 0.5) * 16, color: colors[i % colors.length] }); }
  const api = {
    update(next) { if (next.settings) { settings = next.settings; theme = THEMES[settings.theme] || THEMES.maverick; } if (next.presence) presence = next.presence; if (next.stats) stats = next.stats; if (next.bots || next.settings) { bots = next.bots || bots; plan = planFloor(bots, settings.layout); blocked = obstacles(plan); for (const actor of actors.values()) { actor.goal = null; actor.stroll = null; actor.errand = null; } place(); } },
    /** Plays a feed event: someone walks over with the work, a paper plane flies, or confetti falls. */
    event(event) {
      const fly = (from, to, color) => { if (reduced()) return; const a = headOf(from), b = headOf(to); flights.push({ from: a, to: b, color, t: 0, time: 1.5, lift: Math.min(120, 50 + Math.hypot(a[0] - b[0], a[1] - b[1]) * 0.16) }); };
      if (event.type === 'delegated') { const actor = actors.get(event.bot); if (actor && !actor.errand && actors.has(event.to)) { actor.errand = { to: event.to }; actor.goal = null; } else fly(event.bot, event.to, '#FF6B00'); } else if (event.type === 'returned') fly(event.bot, event.to, '#58B368'); else if (event.type === 'review') fly(event.bot, event.to, '#9B7BEA'); else if (event.type === 'assigned' && !event.routine) fly('you', event.bot, '#F2B632');
      else if (event.type === 'done') { const actor = actors.get(event.bot); if (actor) { actor.cheer = clock + 2.4; confetti(event.bot); } } else if (event.type === 'applied') confetti(event.bot, 60);
    },
    select(id) { selected = id; }, arrange(value) { arranging = value; }, fit() { fitted = true; }, zoom(factor) { zoomAt(width / 2, height / 2, cam.scale * factor); },
    photo(w, h) { const shot = document.createElement('canvas'); shot.width = w; shot.height = h; picture(shot.getContext('2d'), w, h); return new Promise(done => shot.toBlob(done, 'image/png')); },
    /** A short film with a slow camera move, recorded from the live room. */
    film(w, h, seconds = 8) {
      const type = ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(item => window.MediaRecorder?.isTypeSupported(item)); if (!type) return Promise.reject(new Error('This browser cannot record video.'));
      const film = document.createElement('canvas'); film.width = w; film.height = h; const g = film.getContext('2d'); picture(g, w, h); recorder = { canvas: film, g, started: clock, seconds }; const chunks = [], media = new window.MediaRecorder(film.captureStream(30), { mimeType: type, videoBitsPerSecond: 9000000 });
      return new Promise((done, failed) => { media.ondataavailable = event => event.data.size && chunks.push(event.data); media.onerror = () => { recorder = null; failed(new Error('The recording failed.')); }; media.onstop = () => { recorder = null; done({ blob: new window.Blob(chunks, { type }), extension: type.startsWith('video/mp4') ? 'mp4' : 'webm' }); }; media.start(); setTimeout(() => media.stop(), seconds * 1000); });
    },
    stop() { stopped = true; window.cancelAnimationFrame(frame); observer.disconnect(); }
  };
  frame = window.requestAnimationFrame(loop); resize(); return api;
}
