// The floor plan, computed from the team: each room gets a rug and one desk per bot, and the floor
// grows with it. Units are floor tiles; x runs to the lower right of the screen, y to the lower left.

export const CELL = { w: 3, h: 3 };
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
export function planFloor(bots, moved = {}) {
  const groups = new Map();
  for (const bot of bots) { if (!groups.has(bot.room)) groups.set(bot.room, []); groups.get(bot.room).push(bot.id); }
  const rooms = [...groups].map(([name, ids], index) => { const cols = ids.length <= 3 ? ids.length : ids.length <= 4 ? 2 : Math.min(4, Math.ceil(Math.sqrt(ids.length * 1.4))); return { name, ids, cols, rows: Math.ceil(ids.length / cols), tone: index % 6 }; });
  for (const room of rooms) { room.w = room.cols * CELL.w + 1; room.h = room.rows * CELL.h + 1; }
  const area = rooms.reduce((sum, room) => sum + (room.w + 1) * (room.h + 1), 0), target = Math.max(17, Math.round(Math.sqrt(area * 1.9)));
  let x = 1, y = 2, shelf = 0, right = 0;
  for (const room of rooms) {
    if (x > 1 && x + room.w > target) { x = 1; y += shelf + 1; shelf = 0; }
    Object.assign(room, { x, y }); x += room.w + 1; shelf = Math.max(shelf, room.h); right = Math.max(right, x);
  }
  const width = Math.max(18, right + 1), front = (rooms.length ? y + shelf : 7) + 1, height = front + 6;
  // Shared places along the front: meetings, you, the lounge.
  const meeting = { x: 3.4, y: front + 2.7, r: 1.35 }, you = { x: Math.round(width / 2), y: front + 3.6 }, lounge = { x: width - 5, y: front + 0.6 };
  const solid = [{ x: 2, y: front + 1, w: 3, h: 3 }, { x: you.x - 2, y: front + 3, w: 4, h: 2 }, { x: lounge.x, y: front + 1, w: 4, h: 4 }, { x: 0, y: 0, w: width, h: 1 }];
  const desks = new Map();
  for (const room of rooms) room.ids.forEach((id, index) => desks.set(id, { x: room.x + 0.5 + (index % room.cols) * CELL.w, y: room.y + 0.5 + Math.floor(index / room.cols) * CELL.h, tone: room.tone }));
  const plan = { width, height, rooms, desks, front, meeting, you, lounge, solid };
  // A desk moved by hand stays where it was put while nothing else needs the spot.
  for (const [id, spot] of Object.entries(moved)) if (desks.has(id) && fits(plan, id, spot)) desks.set(id, { ...desks.get(id), x: spot.x, y: spot.y });
  return plan;
}

export function fits(plan, id, spot) {
  const rect = { x: spot.x, y: spot.y, w: CELL.w, h: CELL.h - 0.6 };
  if (rect.x < 0.5 || rect.y < 1 || rect.x + rect.w > plan.width - 0.2 || rect.y + rect.h > plan.height - 0.2) return false;
  // A desk stands inside a room or outside every room, never across a wall.
  if (plan.rooms.some(room => overlap(rect, room) && !(rect.x >= room.x && rect.y >= room.y && rect.x + rect.w <= room.x + room.w && rect.y + rect.h <= room.y + room.h))) return false;
  return !plan.solid.some(item => overlap(rect, item)) && ![...plan.desks].some(([other, desk]) => other !== id && overlap(rect, { x: desk.x, y: desk.y, w: CELL.w, h: CELL.h - 0.6 }));
}
export const seatOf = desk => ({ x: desk.x + 1.5, y: desk.y + 0.55 });

/** Tiles nobody can walk through. */
export function obstacles(plan) {
  const blocked = new Set(), add = (x, y) => blocked.add(`${Math.floor(x)},${Math.floor(y)}`);
  for (const desk of plan.desks.values()) for (let i = 0.5; i < CELL.w; i++) add(desk.x + i, desk.y + 1.5);
  for (const item of plan.solid.slice(0, 2)) for (let i = 0; i < item.w; i++) for (let j = 0; j < item.h; j++) add(item.x + i, item.y + j);
  for (let i = 0; i < plan.width; i++) add(i, 0);
  for (const [i, j] of [[1, 1], [2, 1], [3, 1], [3, 2]]) add(plan.lounge.x + i, plan.lounge.y + j);
  return blocked;
}

/** The low walls at the back of each room: nobody steps across them. */
const walled = (plan, x, y, dx, dy) => plan.rooms.some(room => (dy && x >= room.x && x < room.x + room.w && Math.max(y, y + dy) === room.y) || (dx && y >= room.y && y < room.y + room.h && Math.max(x, x + dx) === room.x));

/** Breadth-first path between tiles, straightened a little. Falls back to a straight line. */
export function route(plan, blocked, from, to) {
  const start = [Math.floor(from.x), Math.floor(from.y)], goal = `${Math.floor(to.x)},${Math.floor(to.y)}`, first = start.join(',');
  if (first === goal) return [to];
  const before = new Map([[first, null]]), queue = [start], open = (x, y) => x >= 0 && y >= 0 && x < plan.width && y < plan.height && (`${x},${y}` === goal || !blocked.has(`${x},${y}`));
  for (let at = 0; at < queue.length && !before.has(goal); at++) {
    const [x, y] = queue[at];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const next = `${x + dx},${y + dy}`;
      if (before.has(next) || !open(x + dx, y + dy) || (dx && dy ? walled(plan, x, y, dx, 0) || walled(plan, x, y, 0, dy) || walled(plan, x + dx, y, 0, dy) || walled(plan, x, y + dy, dx, 0) : walled(plan, x, y, dx, dy)) || (dx && dy && (!open(x + dx, y) || !open(x, y + dy)))) continue;
      before.set(next, `${x},${y}`); queue.push([x + dx, y + dy]);
    }
  }
  if (!before.has(goal)) return [to];
  const path = []; for (let key = before.get(goal); key && key !== first; key = before.get(key)) { const [x, y] = key.split(',').map(Number); path.unshift({ x: x + 0.5, y: y + 0.5 }); }
  return [...path.filter((point, i) => i === 0 || i === path.length - 1 || (path[i + 1].x - point.x !== point.x - path[i - 1].x) || (path[i + 1].y - point.y !== point.y - path[i - 1].y)), to];
}
