import { esc, icon } from '../lib.js';
import { colorOf, heightOf, iconOf, KINDS, portsOf, WIDTH } from './kinds.js';

// The sheet of paper a flow is drawn on: panning, zooming, moving steps and pulling lines between
// them. It draws what it is given and reports what you did; it never changes the flow itself.

const SNAP = 20, SVG = 'http://www.w3.org/2000/svg', snap = value => Math.round(value / SNAP) * SNAP;
const portY = (node, port) => { const ports = portsOf(node), at = ports.findIndex(([id]) => id === port); return ports.length < 2 ? 42 : 84 + Math.max(0, at) * 26 + 13; };
const curve = (x1, y1, x2, y2) => { const pull = x2 > x1 ? Math.max(40, (x2 - x1) / 2) : Math.min(260, 90 + (x1 - x2) / 3); return `M${x1} ${y1}C${x1 + pull} ${y1} ${x2 - pull} ${y2} ${x2} ${y2}`; };

export function createCanvas(root, on) {
  root.innerHTML = `<div class="fl-world"><svg class="fl-lines" aria-hidden="true"><g class="fl-edges"></g><path class="fl-temp hidden"/></svg><div class="fl-nodes"></div></div><div class="fl-marquee hidden"></div>`;
  const world = root.querySelector('.fl-world'), edges = root.querySelector('.fl-edges'), temp = root.querySelector('.fl-temp'), layer = root.querySelector('.fl-nodes'), marquee = root.querySelector('.fl-marquee');
  const view = { x: 60, y: 200, k: 1 }, cards = new Map(), drawn = new Map(); let state = { flow: { nodes: [], edges: [], layout: {} }, sel: new Set(), edge: null, run: null, issues: new Map(), face: () => '', context: {}, locked: false }, drag = null, moving = null;
  const at = id => (moving?.spots.get(id)) || state.flow.layout[id] || [0, 0], toWorld = (x, y) => { const box = root.getBoundingClientRect(); return [(x - box.left - view.x) / view.k, (y - box.top - view.y) / view.k]; };
  function place() { world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`; root.style.setProperty('--grid', `${SNAP * view.k}px`); root.style.setProperty('--gx', `${view.x}px`); root.style.setProperty('--gy', `${view.y}px`); on.view?.(view.k); }
  function glide(next) { world.style.transition = 'transform .28s ease'; Object.assign(view, next); place(); setTimeout(() => { world.style.transition = ''; }, 300); }

  function card(node) {
    const kind = KINDS[node.type], step = state.run?.steps?.[node.id], ports = portsOf(node), issues = state.issues.get(node.id) || [], bad = issues.some(item => item.kind === 'error'), status = step && step.status !== 'pending' ? step.status : '';
    if (node.type === 'note') return [`fl-note ${state.sel.has(node.id) ? 'on' : ''}`, `<p>${esc(node.config.text || 'Write something')}</p>`];
    const took = step?.startedAt && step.endedAt && node.type !== 'trigger' ? Math.max(0, new Date(step.endedAt) - new Date(step.startedAt)) : null, mark = { running: '<span class="spin"></span>', waiting: step?.ask ? icon('help') : icon('clock'), again: icon('refresh'), done: icon('check'), failed: icon('x'), cancelled: icon('stop'), skipped: icon('minus') }[status];
    return [`fl-node ${node.type === 'trigger' ? 'start' : ''} ${state.sel.has(node.id) ? 'on' : ''} ${node.off ? 'off' : ''} ${status ? `is-${status}` : ''} ${step?.ask ? 'asks' : ''}`,
      `<header><span class="fl-ico">${icon(iconOf(node))}</span><b>${esc(node.name || kind.title)}</b>${mark ? `<span class="fl-mark" title="${esc(step.error || status)}">${mark}</span>` : bad || issues.length ? `<span class="fl-mark ${bad ? 'bad' : 'warn'}" title="${esc(issues[0].message)}">${icon('alert')}</span>` : ''}</header>
      <div class="fl-sum">${state.face(node)}<span>${esc(step?.progress || (took !== null && status === 'done' ? `${took < 950 ? '<1s' : took < 90000 ? `${Math.round(took / 1000)}s` : `${Math.round(took / 60000)} min`}${step.reused ? ', kept from before' : ''} · ` : '') + kind.line(node.config, state.context) || kind.about)}</span></div>
      ${ports.length > 1 ? `<ul>${ports.map(([id, words]) => `<li class="${step?.port === id && status === 'done' ? 'took' : ''} ${id === 'error' ? 'err' : ''}">${esc(words)}</li>`).join('')}</ul>` : ''}
      ${node.type !== 'trigger' ? '<i class="fl-in"></i>' : ''}${ports.map(([id, words]) => `<button class="fl-out" data-port="${esc(id)}" style="top:${portY(node, id)}px" tabindex="-1" aria-label="Add a step after ${esc(words || node.name || kind.title)}">${icon('plus')}</button>`).join('')}`];
  }
  function draw() {
    const seen = new Set();
    for (const node of state.flow.nodes) {
      seen.add(node.id); let el = cards.get(node.id); if (!el) { el = document.createElement('div'); el.dataset.node = node.id; el.tabIndex = 0; el.setAttribute('role', 'button'); cards.set(node.id, el); layer.append(el); }
      const [name, html] = card(node), key = `${name}|${html}|${node.type}`; if (drawn.get(node.id) !== key) { drawn.set(node.id, key); el.className = name; el.innerHTML = html; el.style.setProperty('--c', colorOf(node.type)); el.style.width = `${WIDTH}px`; if (node.type !== 'note') el.style.height = `${heightOf(node)}px`; el.setAttribute('aria-label', `${node.name || KINDS[node.type].title}. ${KINDS[node.type].title}`); on.painted?.(el); }
      el.setAttribute('aria-pressed', state.sel.has(node.id));
    }
    for (const [id, el] of cards) if (!seen.has(id)) { el.remove(); cards.delete(id); drawn.delete(id); }
    spots();
  }
  function spots() {
    for (const node of state.flow.nodes) { const [x, y] = at(node.id); cards.get(node.id).style.transform = `translate(${x}px, ${y}px)`; }
    const nodes = new Map(state.flow.nodes.map(node => [node.id, node])), steps = state.run?.steps, wanted = new Map();
    for (const edge of state.flow.edges) {
      const a = nodes.get(edge.from), b = nodes.get(edge.to); if (!a || !b) continue; const [ax, ay] = at(a.id), [bx, by] = at(b.id), y1 = ay + portY(a, edge.port), x1 = ax + WIDTH, y2 = by + 42, key = `${edge.from}:${edge.port}:${edge.to}`, source = steps?.[edge.from], taken = source?.status === 'done' && source.port === edge.port, flowing = taken && ['running', 'waiting', 'again'].includes(steps[edge.to]?.status);
      wanted.set(key, { d: curve(x1, y1, bx, y2), mid: [(x1 + bx) / 2, (y1 + y2) / 2], name: `fl-edge ${state.edge === key ? 'on' : ''} ${flowing ? 'flowing' : taken ? 'taken' : source ? 'idle' : ''} ${edge.port === 'error' ? 'err' : ''}` });
    }
    for (const g of [...edges.children]) if (!wanted.has(g.dataset.edge)) g.remove();
    const have = new Map([...edges.children].map(g => [g.dataset.edge, g]));
    for (const [key, { d, mid, name }] of wanted) {
      let g = have.get(key); if (!g) { g = document.createElementNS(SVG, 'g'); g.dataset.edge = key; g.innerHTML = '<path class="hit"/><path class="line"/><path class="tip" d="M-9 -6L0 0L-9 6"/><g class="mid"><circle r="12"/><path d="M-5 0H5M0 -5V5"/></g>'; edges.append(g); }
      g.setAttribute('class', name); g.children[0].setAttribute('d', d); g.children[1].setAttribute('d', d); const end = d.match(/(-?[\d.]+) (-?[\d.]+)$/); g.children[2].setAttribute('transform', `translate(${end[1]} ${end[2]})`); g.children[3].setAttribute('transform', `translate(${mid[0]} ${mid[1]})`);
    }
  }

  /* ── Hands ────────────────────────────────────────────────────── */
  const under = (x, y) => document.elementsFromPoint(x, y).find(el => el.closest?.('[data-node]') && root.contains(el))?.closest('[data-node]')?.dataset.node;
  root.addEventListener('pointerdown', event => {
    if (event.button > 1) return; const port = event.target.closest('.fl-out'), node = event.target.closest('[data-node]'), edge = event.target.closest('[data-edge]'); root.setPointerCapture(event.pointerId); root.focus({ preventScroll: true });
    const from = { x: event.clientX, y: event.clientY, moved: false };
    if (port && !state.locked) { drag = { ...from, kind: 'wire', id: node.dataset.node, port: port.dataset.port }; return; }
    if (node && event.button === 0) { const { node: id } = node.dataset; if (!state.sel.has(id)) on.select(event.shiftKey || event.metaKey || event.ctrlKey ? [...state.sel, id] : [id]); else if (event.shiftKey) on.select([...state.sel].filter(item => item !== id)); drag = { ...from, kind: 'move', id, start: new Map([...state.sel].map(item => [item, state.flow.layout[item] || [0, 0]])) }; return; }
    if (edge) { drag = { ...from, kind: 'edge', key: edge.dataset.edge, plus: Boolean(event.target.closest('.mid')) }; return; }
    drag = event.shiftKey && !state.locked ? { ...from, kind: 'box' } : { ...from, kind: 'pan', view: { ...view } };
  });
  root.addEventListener('pointermove', event => {
    if (!drag) return; const dx = event.clientX - drag.x, dy = event.clientY - drag.y; if (!drag.moved && Math.hypot(dx, dy) < 4) return; drag.moved = true;
    if (drag.kind === 'pan') { view.x = drag.view.x + dx; view.y = drag.view.y + dy; root.classList.add('panning'); place(); }
    if (drag.kind === 'move' && !state.locked) { moving = { spots: new Map([...drag.start].map(([id, [x, y]]) => [id, [snap(x + dx / view.k), snap(y + dy / view.k)]])) }; spots(); }
    if (drag.kind === 'wire') { const node = state.flow.nodes.find(item => item.id === drag.id), [x, y] = at(drag.id), [mx, my] = toWorld(event.clientX, event.clientY), over = under(event.clientX, event.clientY), good = over && over !== drag.id && on.accepts(drag.id, over); temp.setAttribute('d', curve(x + WIDTH, y + portY(node, drag.port), mx, my)); temp.setAttribute('class', `fl-temp ${over && !good ? 'no' : ''}`); for (const [id, el] of cards) el.classList.toggle('target', id === over && good); drag.over = good ? over : null; drag.bad = over && !good; }
    if (drag.kind === 'box') { const box = root.getBoundingClientRect(), left = Math.min(drag.x, event.clientX), top = Math.min(drag.y, event.clientY); marquee.classList.remove('hidden'); Object.assign(marquee.style, { left: `${left - box.left}px`, top: `${top - box.top}px`, width: `${Math.abs(dx)}px`, height: `${Math.abs(dy)}px` }); }
  });
  const release = event => {
    if (!drag) return; const done = drag; drag = null; root.classList.remove('panning'); temp.setAttribute('class', 'fl-temp hidden'); marquee.classList.add('hidden'); for (const el of cards.values()) el.classList.remove('target'); const moved = moving; moving = null;
    if (event.type === 'pointercancel') { spots(); return; }
    if (done.kind === 'move' && moved) on.move(Object.fromEntries(moved.spots)); else if (done.kind === 'move' && !event.shiftKey && !event.metaKey && !event.ctrlKey) on.select([done.id], true);
    if (done.kind === 'pan' && !done.moved) on.select([]);
    if (done.kind === 'edge' && !done.moved) { if (done.plus && !state.locked) on.splice(done.key, event.clientX, event.clientY); else on.edge(done.key); }
    if (done.kind === 'wire') { if (done.over) on.connect(done.id, done.port, done.over); else if (!done.bad) on.extend(done.id, done.port, done.moved ? toWorld(event.clientX, event.clientY) : null, event.clientX, event.clientY); }
    if (done.kind === 'box' && done.moved) { const [x1, y1] = toWorld(Math.min(done.x, event.clientX), Math.min(done.y, event.clientY)), [x2, y2] = toWorld(Math.max(done.x, event.clientX), Math.max(done.y, event.clientY)); on.select(state.flow.nodes.filter(node => { const [x, y] = at(node.id); return x < x2 && x + WIDTH > x1 && y < y2 && y + heightOf(node) > y1; }).map(node => node.id)); }
  };
  root.addEventListener('pointerup', release); root.addEventListener('pointercancel', release);
  root.addEventListener('dblclick', event => { if (!state.locked && !event.target.closest('[data-node], [data-edge]')) on.add(toWorld(event.clientX, event.clientY), event.clientX, event.clientY); });
  root.addEventListener('wheel', event => { event.preventDefault(); if (event.ctrlKey || event.metaKey) zoom(Math.exp(-event.deltaY * 0.01), event.clientX, event.clientY); else { view.x -= event.deltaX; view.y -= event.deltaY; place(); } }, { passive: false });
  root.addEventListener('focusin', event => { const id = event.target.closest?.('[data-node]')?.dataset.node; if (id && event.target.matches(':focus-visible') && !drag) { reveal(id); on.select([id]); } });

  function zoom(by, x, y) { const box = root.getBoundingClientRect(), px = (x ?? box.left + box.width / 2) - box.left, py = (y ?? box.top + box.height / 2) - box.top, k = Math.min(1.8, Math.max(0.25, view.k * by)); view.x = px - (px - view.x) * k / view.k; view.y = py - (py - view.y) * k / view.k; view.k = k; place(); }
  function fit(animate = true) {
    const { nodes } = state.flow, box = root.getBoundingClientRect(); if (!nodes.length || !box.width) return; const xs = nodes.map(node => at(node.id)[0]), ys = nodes.map(node => at(node.id)[1]), left = Math.min(...xs), top = Math.min(...ys), w = Math.max(...xs) + WIDTH - left, h = Math.max(...nodes.map(node => at(node.id)[1] + heightOf(node))) - top, k = Math.min(1.1, Math.max(0.25, Math.min((box.width - 120) / w, (box.height - 190) / h)));
    const next = { k, x: (box.width - w * k) / 2 - left * k, y: (box.height - 50 - h * k) / 2 - top * k }; if (animate) glide(next); else { Object.assign(view, next); place(); }
  }
  /** Moves the paper only when a step is out of sight. */
  function reveal(id) { const node = state.flow.nodes.find(item => item.id === id); if (!node) return; const box = root.getBoundingClientRect(), [x, y] = at(id), sx = x * view.k + view.x, sy = y * view.k + view.y, next = { ...view }; if (sx < 30 || sx + WIDTH * view.k > box.width - 30) next.x = box.width / 2 - (x + WIDTH / 2) * view.k; if (sy < 30 || sy + 120 > box.height - 90) next.y = box.height / 2 - (y + 50) * view.k; if (next.x !== view.x || next.y !== view.y) glide(next); }
  place();
  return { update(next) { state = { ...state, ...next }; draw(); }, fit, zoom, reveal, center: () => { const box = root.getBoundingClientRect(); return toWorld(box.left + box.width / 2, box.top + box.height / 2).map(snap); }, screenOf: id => { const box = root.getBoundingClientRect(), [x, y] = at(id); return [box.left + x * view.k + view.x, box.top + y * view.k + view.y]; }, focus: id => cards.get(id)?.focus({ preventScroll: true }), snap };
}
