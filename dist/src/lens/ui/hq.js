// Maverick HQ: one page, one room. It paints itself from the events its server streams.
import { $, closeOverlays, esc } from './lib.js';
import * as office from './views/office.js';

const view = $('#view'), page = window.crypto.randomUUID();
/** Tells the server whether someone is looking, so alerts come only when nobody is. */
const watching = () => fetch('/api/office/visible', { method: 'POST', keepalive: true, headers: { 'x-lens-token': $('meta[name=lens-token]').content }, body: JSON.stringify({ page, visible: !document.hidden }) }).catch(() => {});
document.addEventListener('visibilitychange', watching);
async function start() {
  try { const html = await office.render(); view.innerHTML = html; office.after(view); } catch (error) { view.innerHTML = `<div class="of-loading"><p>The office could not open: ${esc(error.message)}</p><button class="btn" id="again">Try again</button></div>`; $('#again').addEventListener('click', start); }
}
let lost = false;
function listen() {
  const source = new EventSource(`/api/events?page=${page}`);
  source.addEventListener('office', event => { try { office.receive(JSON.parse(event.data)); } catch { /* malformed event */ } });
  source.onerror = () => { lost = true; document.body.classList.add('offline'); };
  // A server that came back has a new token, and events were missed meanwhile: start over.
  source.onopen = () => { document.body.classList.remove('offline'); if (lost) location.reload(); watching(); };
}
for (const [type, key] of [['click', 'act'], ['change', 'change'], ['input', 'input']]) document.addEventListener(type, event => {
  const el = event.target.closest(`[data-${key}]`); if (!el || el.closest('.overlay')) return;
  const action = office.actions[el.dataset[key]]; if (action) { if (type === 'click') event.preventDefault(); action(el); }
});
document.addEventListener('keydown', event => { if (event.key === 'Escape') closeOverlays(); });
start().then(listen);
