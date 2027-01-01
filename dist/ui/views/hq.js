import { api, esc, icon, toast } from '../lib.js';

// Maverick HQ runs on its own; Lens only knows the way there.
export const title = () => 'Maverick HQ';
export const crumbs = () => ['<b>Maverick HQ</b>'];
export async function render() {
  const hq = await api('/api/hq');
  return `<div class="page" style="max-width:720px"><div class="page-head"><div><h1>Maverick HQ</h1><p>The office where your AI bots work in parallel. It is an app of its own: bots and routines go on with Lens closed.</p></div></div>
    <section class="card"><div class="card-body" style="display:flex;gap:14px;align-items:center;flex-wrap:wrap"><span class="dot ${hq.running ? 'ok' : ''}"></span><div style="flex:1;min-width:220px"><b>${hq.running ? 'Running in the background' : 'Not running'}</b><div class="muted">${hq.running ? esc(hq.url) : 'Opening it starts a background process for this project.'}</div></div>
      ${hq.running ? `<a class="btn primary" href="${esc(hq.url)}" target="_blank" rel="noreferrer">${icon('external')}Open the HQ</a>` : `<button class="btn primary" data-act="open-hq">${icon('play')}Start and open</button>`}</div></section>
    <p class="muted">From a terminal: <code class="mono">maverick hq</code> opens it, <code class="mono">maverick hq start</code> and <code class="mono">maverick hq stop</code> run it in the background.</p></div>`;
}
export const actions = {
  'open-hq': async (el, ctx) => {
    // The tab opens with the click, before waiting, or the browser would block it.
    const tab = window.open('about:blank', '_blank'); el.disabled = true; el.innerHTML = '<span class="spin"></span>Starting…';
    try { const hq = await api('/api/hq/open', {}); if (tab) { tab.opener = null; tab.location = hq.url; } } catch (error) { tab?.close(); toast(error.message, 'bad'); }
    ctx.rerender();
  }
};
