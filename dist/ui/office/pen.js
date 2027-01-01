// A pen that draws like a hand: lines bend a little, always the same way for the same seed, so a
// drawing that is painted again does not shiver.

export const HAND = '"Patrick Hand", "Segoe Print", "Chalkboard SE", "Comic Sans MS", cursive';
export const SANS = 'Inter, system-ui, sans-serif';

export class Pen {
  constructor(ctx, ink, width = 1.9) { this.ctx = ctx; this.ink = ink; this.width = width; this.state = 1; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; }
  seed(value) { this.state = (Math.abs(Math.floor(value)) * 48271 + 11) % 2147483647 || 1; return this; }
  next() { this.state = this.state * 48271 % 2147483647; return this.state / 2147483647; }
  drift(size) { return (this.next() * 2 - 1) * size; }
  finish(fill, stroke = this.ink, width = this.width) { const { ctx } = this; if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); } return this; }
  /** One side of a shape: nearly straight, with its middle pushed a little to a side. */
  to(x1, y1, x2, y2) { const length = Math.hypot(x2 - x1, y2 - y1) || 1, bow = this.drift(Math.min(1.3, 0.25 + length * 0.008)), nx = (y1 - y2) / length * bow * 2, ny = (x2 - x1) / length * bow * 2; this.ctx.quadraticCurveTo((x1 + x2) / 2 + nx, (y1 + y2) / 2 + ny, x2, y2); }
  line(x1, y1, x2, y2, width, stroke) { this.ctx.beginPath(); this.ctx.moveTo(x1, y1); this.to(x1, y1, x2, y2); return this.finish(null, stroke, width); }
  poly(points, fill, stroke, width) { const { ctx } = this; ctx.beginPath(); ctx.moveTo(...points[0]); points.forEach((point, i) => { const after = points[(i + 1) % points.length]; this.to(...point, ...after); }); ctx.closePath(); return this.finish(fill, stroke, width); }
  box(x, y, w, h, fill, { r = 4, stroke, width } = {}) {
    const { ctx } = this, c = [0.8, 1.2, 0.85, 1.15].map(k => Math.min(r * k, w / 2, h / 2));
    ctx.beginPath(); ctx.moveTo(x + c[0], y); this.to(x + c[0], y, x + w - c[1], y); ctx.quadraticCurveTo(x + w, y, x + w, y + c[1]); this.to(x + w, y + c[1], x + w, y + h - c[2]); ctx.quadraticCurveTo(x + w, y + h, x + w - c[2], y + h); this.to(x + w - c[2], y + h, x + c[3], y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - c[3]); this.to(x, y + h - c[3], x, y + c[0]); ctx.quadraticCurveTo(x, y, x + c[0], y); ctx.closePath(); return this.finish(fill, stroke, width);
  }
  oval(x, y, rx, ry, fill, stroke, width) { this.ctx.beginPath(); this.ctx.ellipse(x, y, rx, ry, this.drift(0.05), 0, Math.PI * 2); return this.finish(fill, stroke, width); }
  path(d, fill, stroke, width) { const shape = new window.Path2D(d), { ctx } = this; if (fill) { ctx.fillStyle = fill; ctx.fill(shape); } if (stroke !== null) { ctx.strokeStyle = stroke || this.ink; ctx.lineWidth = width || this.width; ctx.stroke(shape); } return this; }
  hatch(x, y, w, h, color, gap = 10) { const { ctx } = this; ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.beginPath(); for (let i = -h; i < w; i += gap) { const shift = this.drift(gap * 0.2); ctx.moveTo(x + i + shift, y + h); ctx.lineTo(x + i + shift + h * 0.8, y); } ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.stroke(); ctx.restore(); return this; }
  text(text, x, y, size, color = this.ink, { align = 'left', font = HAND, weight = 400 } = {}) { const { ctx } = this; ctx.font = `${weight} ${size}px ${font}`; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillStyle = color; ctx.fillText(text, x, y); ctx.textAlign = 'left'; return this; }
}
export const MARK = ['M80 384V177c0-16 19-24 30-13l174 174c12 12 12 31 0 43s-31 12-43 0L133 273v58z', 'M432 384V177c0-16-19-24-30-13L282 284l40 40 57-57v64z'];
export function mark(ctx, x, y, size, a = '#FF6B00', b = a) { ctx.save(); ctx.translate(x, y); ctx.scale(size / 360, size / 360); ctx.translate(-76, -158); ctx.fillStyle = a; ctx.fill(new window.Path2D(MARK[0])); ctx.fillStyle = b; ctx.fill(new window.Path2D(MARK[1])); ctx.restore(); }
