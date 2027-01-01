import { Pen } from './pen.js';
import { alpha, mix } from './themes.js';

// The people of the headquarters, in ink and flat color, about 70 units tall with the feet at 0,0.
// The same drawing is the character in the room and the portrait everywhere else.

const TAU = Math.PI * 2;
const MOODS = { calm: {}, busy: { look: [0, 1.6] }, thinking: { look: [1.6, -1.8], mouth: 'flat' }, happy: { eyes: 'smile', mouth: 'open' }, error: { eyes: 'worry', mouth: 'wave' }, asleep: { eyes: 'shut', mouth: 'small' }, talking: { mouth: 'talk' } };

function hairBack(pen, style, fill, back) {
  const { ctx } = pen;
  if (style === 'long') pen.path('M-15-4C-19 6-19 17-15 21C-6 24 6 24 15 21C19 17 19 6 15-4z', fill);
  if (style === 'bob') pen.path('M-16-5C-20 6-18 12-13 13L13 13C18 12 20 6 16-5z', fill);
  if (style === 'ponytail') pen.path(back ? 'M-4-6C-9 4-8 16 0 22C8 16 9 4 4-6z' : 'M11-10C24-12 27 2 20 15C17 8 16 2 10 0z', fill);
  if (style === 'afro') { ctx.beginPath(); for (let i = 0; i < 11; i++) { const a = i / 11 * TAU; ctx.moveTo(Math.cos(a) * 14 + 8.5, -4 + Math.sin(a) * 13); ctx.arc(Math.cos(a) * 14, -4 + Math.sin(a) * 13, 8.5, 0, TAU); } pen.finish(fill); ctx.beginPath(); ctx.arc(0, -4, 17.5, 0, TAU); ctx.fillStyle = fill; ctx.fill(); }
  if (style === 'curly') { ctx.beginPath(); for (const [x, y, r] of [[-15, -4, 6], [-16, 5, 6], [-13, 12, 5], [15, -4, 6], [16, 5, 6], [13, 12, 5]]) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); } pen.finish(fill); }
  if (style === 'bun') { pen.oval(0, -19, 6.5, 6, fill); }
}
function hairFront(pen, style, fill, back, turn) {
  const { ctx } = pen, shine = mix(fill, '#ffffff', 0.25);
  if (style === 'bald') return;
  if (back) { ctx.beginPath(); ctx.arc(0, 0, 14.6, 0, TAU); if (style !== 'mohawk') pen.finish(fill); }
  const top = { short: 'M-14.8 0C-17-13-7-17.5 1-17C11-17 17-10 14.8 0C12-3 11-7 8-9C2-6-8-6-11-8C-12-5-13-3-14.8 0z', side: 'M-14.8 1C-18-12-7-19 3-17.5C13-17 17-8 14.8 1C13-3 12-5 10-7C3-4-3-5-7-10C-9-5-12-3-14.8 1z', bob: 'M-15.5 5C-19-12-8-18 0-17.5C9-18 19-12 15.5 5C13 0 12-4 11-6C4-7-4-7-11-6C-12-4-13 0-15.5 5z', long: 'M-15.5 6C-19-12-8-18 0-17.5C9-18 19-12 15.5 6C13-1 9-7 0-11C-9-7-13-1-15.5 6z', bun: 'M-14.8 0C-17-12-8-16.500 0-16.500C8-16.500 17-12 14.8 0C11-6 6-9 0-9C-6-9-11-6-14.8 0z', ponytail: 'M-14.8 0C-17-12-8-17 0-17C9-17 17-12 14.8 0C12-5 8-7 4-8C-3-8-10-6-14.8 0z', curly: null, afro: null, mohawk: 'M-5-12C-7-22-3-27 0-28C4-27 8-22 5-12C2-14-2-14-5-12z' }[style];
  if (top && (!back || style === 'mohawk')) { ctx.save(); if (style !== 'mohawk') ctx.translate(turn * -0.8, 0); pen.path(top, fill); ctx.restore(); }
  if (style === 'curly') { ctx.beginPath(); for (const [x, y, r] of [[-11, -10, 6], [-4, -14, 6.5], [5, -14, 6.5], [12, -9, 6]]) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); } pen.finish(fill); ctx.beginPath(); ctx.ellipse(0, -11, 12, 4.5, 0, 0, TAU); ctx.fillStyle = fill; ctx.fill(); }
  if (style === 'afro' && !back) pen.path('M-14-3C-12-10-6-12 0-12C6-12 12-10 14-3C17-14 8-20 0-20C-8-20-17-14-14-3z', fill, fill);
  if (!back && ['short', 'side', 'bob', 'long', 'ponytail', 'bun'].includes(style)) { ctx.beginPath(); ctx.arc(-3, -3, 10.5, Math.PI * 1.18, Math.PI * 1.42); pen.finish(null, shine, 1.8); }
}
function face(pen, mood, t, seed, turn, skin) {
  const { ctx } = pen, feel = MOODS[mood] || {}, blink = ((t * 0.8 + seed) % 4.3) < 0.12, [lx, ly] = feel.look || [0, 0], shift = turn * 4;
  ctx.save(); ctx.translate(shift, 1.5); ctx.fillStyle = alpha('#F0604D', 0.33); for (const side of [-1, 1]) { ctx.beginPath(); ctx.ellipse(side * 8.4 - shift * 0.3, 4.6, 2.9, 1.9, 0, 0, TAU); ctx.fill(); }
  ctx.strokeStyle = ctx.fillStyle = '#26221f'; ctx.lineWidth = 1.7;
  for (const side of [-1, 1]) {
    const x = side * 5.2 - (side === Math.sign(turn) ? turn * 1.1 : 0); ctx.beginPath();
    if (feel.eyes === 'smile') { ctx.arc(x, 1.4, 2.5, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke(); } else if (feel.eyes === 'shut' || blink) { ctx.arc(x, -0.6, 2.4, Math.PI * 0.12, Math.PI * 0.88); ctx.stroke(); } else { ctx.ellipse(x + lx * 0.6, ly * 0.6, 1.65, 2.15, 0, 0, TAU); ctx.fill(); }
    if (feel.eyes === 'worry') { ctx.beginPath(); ctx.moveTo(x - side * 2.8, -5.8); ctx.lineTo(x + side * 2.4, -4); ctx.stroke(); } else if (mood === 'thinking' && side > 0) { ctx.beginPath(); ctx.moveTo(x - 2.4, -5); ctx.quadraticCurveTo(x, -7, x + 2.6, -5.4); ctx.stroke(); }
  }
  ctx.beginPath();
  if (feel.mouth === 'open') { ctx.arc(0, 5.4, 3, 0, Math.PI); ctx.closePath(); ctx.fillStyle = '#8E2F2A'; ctx.fill(); ctx.stroke(); } else if (feel.mouth === 'talk') { ctx.ellipse(0, 6.6, 2.1, 1.2 + Math.abs(Math.sin(t * 9 + seed)) * 1.7, 0, 0, TAU); ctx.fillStyle = '#8E2F2A'; ctx.fill(); ctx.stroke(); } else if (feel.mouth === 'flat') { ctx.moveTo(-2, 6.8); ctx.lineTo(2.4, 6.2); ctx.stroke(); } else if (feel.mouth === 'wave') { ctx.moveTo(-3, 7.4); ctx.quadraticCurveTo(-1.5, 5.2, 0, 7); ctx.quadraticCurveTo(1.5, 8.6, 3, 6.4); ctx.stroke(); } else if (feel.mouth === 'small') { ctx.ellipse(0, 7, 1.3, 1.5, 0, 0, TAU); ctx.stroke(); } else { ctx.arc(0, 4.2, 3, Math.PI * 0.18, Math.PI * 0.82); ctx.stroke(); }
  ctx.fillStyle = mix(skin, '#8A3B1E', 0.3); ctx.beginPath(); ctx.arc(turn * 1.2, 3.2, 0.9, 0, TAU); ctx.fill(); ctx.restore();
}
function robotHead(pen, look, mood, t, seed, back) {
  const { ctx } = pen, light = mix(look.shirt, '#ffffff', 0.72); pen.line(0, -14, Math.sin(t * 2 + seed), -21, 2); pen.oval(Math.sin(t * 2 + seed), -23, 3, 3, '#FF6B00');
  for (const side of [-1, 1]) pen.box(side * 15 - 2.5, -4, 5, 9, mix(look.shirt, '#ffffff', 0.25), { r: 2 }); pen.box(-15, -14, 30, 27, '#E7EAEE', { r: 7 }); if (back) return;
  pen.box(-11.5, -9, 23, 16, '#2A2D36', { r: 5 }); ctx.strokeStyle = ctx.fillStyle = light; ctx.lineWidth = 2; const shut = mood === 'asleep' || ((t * 0.8 + seed) % 4.3) < 0.12;
  for (const side of [-1, 1]) { ctx.beginPath(); if (mood === 'error') { ctx.moveTo(side * 5 - 2, -3); ctx.lineTo(side * 5 + 2, 1); ctx.moveTo(side * 5 + 2, -3); ctx.lineTo(side * 5 - 2, 1); ctx.stroke(); } else if (mood === 'happy') { ctx.arc(side * 5, 0.6, 2.4, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke(); } else if (shut) { ctx.moveTo(side * 5 - 2, -1); ctx.lineTo(side * 5 + 2, -1); ctx.stroke(); } else { ctx.ellipse(side * 5, -1, 2, 2.8, 0, 0, TAU); ctx.fill(); } }
}
function extra(pen, kind, shirt, turn, back) {
  const { ctx } = pen;
  if (kind === 'glasses' && !back) { ctx.save(); ctx.translate(turn * 4, 1.5); for (const side of [-1, 1]) { ctx.beginPath(); ctx.arc(side * 5.4, 0, 4.3, 0, TAU); pen.finish('rgba(255,255,255,.28)', '#26221f', 1.6); } ctx.beginPath(); ctx.moveTo(-1.1, 0); ctx.lineTo(1.1, 0); pen.finish(null, '#26221f', 1.6); ctx.restore(); }
  if (kind === 'headphones') { ctx.beginPath(); ctx.arc(0, -1, 17, Math.PI * 1.05, Math.PI * 1.95); pen.finish(null, pen.ink, 5); ctx.beginPath(); ctx.arc(0, -1, 17, Math.PI * 1.05, Math.PI * 1.95); pen.finish(null, mix(shirt, '#ffffff', 0.45), 2.4); for (const side of [-1, 1]) pen.box(side * 16 - 3.5, -4, 7, 12, mix(shirt, '#26221f', 0.12), { r: 3.5 }); }
  if (kind === 'cap') { pen.path('M-15-5C-16-17-7-20 0-20C8-20 16-17 15-5C6-8-6-8-15-5z', mix(shirt, '#26221f', 0.18)); if (!back) pen.path(turn < 0 ? 'M12-6C0-10-14-9-24-4C-16-2-4-3 12-6z' : 'M-12-6C0-10 14-9 24-4C16-2 4-3-12-6z', mix(shirt, '#26221f', 0.34)); }
  if (kind === 'beanie') { pen.path('M-15-4C-17-18-7-22 0-22C7-22 17-18 15-4z', mix(shirt, '#ffffff', 0.35)); pen.box(-16, -9, 32, 7, mix(shirt, '#ffffff', 0.62), { r: 3 }); pen.oval(0, -24, 4, 4, '#FFFDF8'); }
  if (kind === 'crown') pen.path('M-10-13L-12-25L-5-19L0-27L5-19L12-25L10-13z', '#FFC83D');
  if (kind === 'bow') { ctx.save(); ctx.translate(9, -14); ctx.rotate(0.3); pen.path('M0 0C-4-8-12-8-11 0C-12 6-4 6 0 0C4-8 12-8 11 0C12 6 4 6 0 0z', '#EE5A6F'); pen.oval(0, 0, 2.6, 2.6, '#FFC83D'); ctx.restore(); }
  if (kind === 'flower') { ctx.save(); ctx.translate(-11, -11); ctx.beginPath(); for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; ctx.moveTo(Math.cos(a) * 4 + 3, Math.sin(a) * 4); ctx.arc(Math.cos(a) * 4, Math.sin(a) * 4, 3, 0, TAU); } pen.finish('#FFFDF8', pen.ink, 1.4); pen.oval(0, 0, 2.4, 2.4, '#FFC83D', null); ctx.restore(); }

}

/**
 * `pose`: stand, walk, sit, type, think, raise, talk, cheer, sleep, sip, hold. `turn`: -1 left,
 * 0 front, 1 right. With `layer` 'body' or 'arms' a seated person is drawn around a desk.
 */
export function drawBot(ctx, { look, t = 0, seed = 0, pose = 'stand', mood = 'calm', turn = 0, back = false, ink = '#26282F', shadow = null, layer = 'all' }) {
  const pen = new Pen(ctx, ink, 1.9).seed(seed + 3), robot = look.kind === 'robot', skin = robot ? '#E7EAEE' : look.skin, sitting = ['type', 'think', 'sit', 'sleep'].includes(pose), walking = pose === 'walk', stride = walking ? Math.sin(t * 10 + seed) : 0, breath = Math.sin(t * 1.9 + seed) * 0.6, jump = pose === 'cheer' ? Math.abs(Math.sin(t * 7)) * 10 : walking ? Math.abs(stride) * 1.8 : 0, sleeve = mix(look.shirt, '#26221f', 0.12);
  ctx.save();
  if (shadow && layer !== 'arms') { ctx.fillStyle = shadow; ctx.beginPath(); ctx.ellipse(0, 1, 15, 4.5, 0, 0, TAU); ctx.fill(); }
  ctx.translate(0, -jump);
  const arm = (side, x, y) => { const sx = side * 9.5, sy = -28 + breath; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo((sx + x) / 2 + side * 3.5, (sy + y) / 2 + 2, x, y); pen.finish(null, ink, 9.4); ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo((sx + x) / 2 + side * 3.5, (sy + y) / 2 + 2, x, y); pen.finish(null, sleeve, 5.8); pen.oval(x, y, 3.5, 3.5, skin); };
  const beat = Math.sin(t * 15 + seed) * 1.7, wave = Math.sin(t * 6 + seed) * 3.5;
  const arms = () => {
    if (pose === 'type') { arm(-1, -6.5, -17 + beat); arm(1, 6.500, -17 - beat); } else if (pose === 'think') { arm(-1, -8, -15); arm(1, 6, -34); } else if (pose === 'raise') { arm(-1, -13, -15); arm(1, 17 + wave, -60); } else if (pose === 'talk') { arm(-1, -15, -22 + wave); arm(1, 16, -27 - wave); } else if (pose === 'cheer') { arm(-1, -17, -58); arm(1, 17, -58); }
    else if (pose === 'sip') { const up = Math.sin(t * 0.8 + seed) > 0.3; arm(-1, -13, -15); arm(1, up ? 7 : 11, up ? -36 : -23); pen.box(up ? 3 : 7.5, up ? -43 : -30, 8, 8, '#FFFDF8', { r: 2 }); } else if (pose === 'hold') { arm(-1, turn * 9 - 4, -21); arm(1, turn * 9 + 5, -21); pen.box(turn * 9 - 6, -32, 13, 16, '#FFFDF8', { r: 1.5 }); for (const y of [-28, -25, -22]) pen.line(turn * 9 - 3, y, turn * 9 + 4, y, 1); } else if (pose === 'sleep') { arm(-1, -10, -16); arm(1, 10, -16); } else if (pose === 'sit') { arm(-1, -7, -15); arm(1, 7, -15); } else { arm(-1, -12.5 + stride * 4, -14); arm(1, 12.5 + stride * 4, -14); }
  };
  if (layer === 'arms') { arms(); ctx.restore(); return; }
  if (!sitting || layer === 'all') for (const side of [-1, 1]) { const lift = Math.max(0, side * stride) * 4, x = side * 4.6 + side * stride * 3; pen.box(side * 4.6 - 3.9, -15, 7.8, 12 - lift, robot ? '#B9C0CB' : '#4B5268', { r: 2 }); pen.path(`M${x - 4.5}${-1 - lift}C${x - 4.5}${-6 - lift} ${x + 4.5}${-6 - lift} ${x + 5 + turn * 2}${-1 - lift}z`, '#33302E'); }
  if (!robot) { ctx.save(); ctx.translate(0, -47 + breath); hairBack(pen, look.hair, look.hairColor, back); ctx.restore(); }
  pen.path(`M-11.500${-31 + breath}C-13-22-12.5-14-11-11C-5-9.500 5-9.500 11-11C12.5-14 13-22 11.500${-31 + breath}C7-36-7-36-11.500${-31 + breath}z`, look.shirt);
  if (!back) { if (robot) { pen.box(-5, -26, 10, 8, mix(look.shirt, '#ffffff', 0.5), { r: 2, width: 1.3 }); } else pen.path('M-5-34C-3-29 3-29 5-34', mix(look.shirt, '#ffffff', 0.45), ink, 1.4); ctx.beginPath(); ctx.moveTo(-8, -17); ctx.quadraticCurveTo(0, -15, 8, -17); pen.finish(null, alpha('#26221f', 0.22), 1.4); }
  if (look.extra === 'scarf') { pen.box(-10, -37 + breath, 20, 7, mix('#E5533D', look.shirt, 0.12), { r: 3.5 }); pen.box(3, -32 + breath, 6, 12, mix('#E5533D', look.shirt, 0.12), { r: 2 }); }
  if (layer === 'all') arms();
  // Head.
  ctx.translate(0, -47 + breath + (pose === 'sleep' ? 7 : 0)); ctx.rotate(pose === 'sleep' ? 0.24 : mood === 'thinking' ? 0.07 : walking ? stride * 0.03 : Math.sin(t * 0.7 + seed) * 0.03);
  if (robot) robotHead(pen, look, mood, t, seed, back);
  else {
    for (const side of [-1, 1]) if (!['bob', 'long', 'curly', 'afro'].includes(look.hair)) pen.oval(side * 14 - turn * 1.5, 2, 2.8, 3.6, skin);
    ctx.beginPath(); ctx.ellipse(0, 0, 14.6, 14, 0, 0, TAU); pen.finish(skin);
    if (look.extra === 'beard' && !back) pen.path('M-14 2C-15 13-7 19 0 19C7 19 15 13 14 2C10 7 6 4 0 4C-6 4-10 7-14 2z', look.hair === 'bald' ? mix(look.hairColor, '#000000', 0.1) : look.hairColor);
    if (!back) face(pen, mood, t, seed, turn, skin);
    hairFront(pen, look.hair, look.hairColor, back, turn);
  }
  extra(pen, look.extra, look.shirt, turn, back);
  ctx.restore();
}

/** Paints every `<canvas data-bot='look json'>` under a root. */
export function paintPortraits(root) { for (const canvas of root.querySelectorAll('canvas[data-bot]')) portrait(canvas, JSON.parse(canvas.dataset.bot), { mood: canvas.dataset.mood }); }
export function portrait(canvas, look, { mood = 'calm', t = 1.1, pose = 'stand' } = {}) {
  const size = canvas.clientWidth || Number(canvas.getAttribute('width')) || 40, ratio = Math.min(3, window.devicePixelRatio || 1), ctx = canvas.getContext('2d'), full = canvas.hasAttribute('data-full'), ink = window.getComputedStyle(canvas).getPropertyValue('--ink-fixed').trim() || '#26282F';
  canvas.width = canvas.height = Math.round(size * ratio); ctx.scale(size * ratio / 100, size * ratio / 100);
  ctx.fillStyle = mix(look.shirt, '#FFF8EC', 0.66); ctx.fillRect(0, 0, 100, 100); ctx.save();
  if (full) { ctx.fillStyle = mix(look.shirt, '#FFF8EC', 0.48); ctx.beginPath(); ctx.ellipse(50, 92, 42, 11, 0, 0, TAU); ctx.fill(); ctx.translate(50, 92); ctx.scale(1.16, 1.16); } else { ctx.translate(50, 154); ctx.scale(2.12, 2.12); }
  drawBot(ctx, { look, t, pose, mood: mood || 'calm', ink }); ctx.restore();
}
