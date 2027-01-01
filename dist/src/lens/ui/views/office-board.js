import { $, $$, api, esc, icon, pill, plural, timeAgo } from '../lib.js';

// The two flat views of the office: the board, where work is planned, and the numbers.

const COLUMNS = [
  { id: 'backlog', title: 'Backlog', hint: 'Ideas and issues. Nothing here runs until you start it.' },
  { id: 'queue', title: 'Up next', hint: 'Starts as soon as its bot is free.' },
  { id: 'working', title: 'Working', hint: 'Nobody is working right now.' },
  { id: 'you', title: 'Needs you', hint: 'Questions, approvals and failures come here.' },
  { id: 'done', title: 'Done', hint: 'Finished jobs land here.' }
];
const columnOf = job => (job.status === 'backlog' ? 'backlog' : job.status === 'queued' ? 'queue' : job.status === 'needs-you' || (job.status === 'failed' && !job.seen) ? 'you' : ['running', 'waiting'].includes(job.status) ? 'working' : 'done');
export const holdText = (job, nameOf) => (job.hold?.kind === 'engine' ? `Its AI reached the plan limit. Goes on at ${new Date(job.hold.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : job.hold?.kind === 'limit' ? `${nameOf(job.hold.bot)} reached its runs for today` : '');
export function checksPill(checks) {
  if (!checks?.length) return ''; const failed = checks.filter(check => check.status === 'fail').length, before = checks.filter(check => check.status === 'before').length;
  return failed ? pill(`${plural(failed, 'check')} failing`, 'bad') : before ? pill(`checks: ${before} failed before`, 'warn') : pill('checks pass', 'ok');
}

export function board(office, { faceOf, nameOf }) {
  const ids = new Set(office.jobs.map(job => job.id)), children = new Map(); for (const job of office.jobs) if (job.parent && ids.has(job.parent)) children.set(job.parent, [...(children.get(job.parent) || []), job]);
  const shown = office.jobs.filter(job => !job.parent || !ids.has(job.parent) || job.status === 'needs-you' || (job.status === 'failed' && !job.seen)), lanes = Object.fromEntries(COLUMNS.map(column => [column.id, []])); for (const job of shown) lanes[columnOf(job)].push(job); lanes.queue.reverse();
  const card = job => {
    const parts = (children.get(job.id) || []).filter(item => item.kind !== 'review'), done = parts.filter(item => item.status === 'done').length, people = [...new Set(job.participants || [job.agent, ...parts.map(item => item.agent)])].slice(0, 5), hold = holdText(job, nameOf);
    return `<article class="of-card ${job.status}" data-card="${esc(job.id)}" ${job.status === 'backlog' ? 'draggable="true"' : ''}><button class="of-cardopen" data-act="job" data-id="${esc(job.id)}"><b>${esc(job.title)}</b>${job.ask || job.error ? `<span>${esc(job.ask?.text || job.error)}</span>` : ''}${hold ? `<span>${icon('clock')}${esc(hold)}</span>` : ''}</button>
      ${parts.length ? `<div class="of-parts" title="${done} of ${parts.length} parts done"><i style="width:${Math.round(done / parts.length * 100)}%"></i></div>` : ''}
      <footer><span class="faces">${people.map(id => faceOf(id, 26)).join('')}</span>${job.source?.kind === 'issue' ? pill(`#${job.source.number}`, 'info') : ''}${checksPill(job.checks)}${job.branch?.fileCount ? pill(plural(job.branch.fileCount, 'file')) : ''}${job.pullRequest ? pill('PR', 'accent') : ''}${job.status === 'backlog' ? `<button class="btn sm primary" data-act="start" data-id="${esc(job.id)}">Start</button>` : `<small>${esc(job.status === 'running' ? 'now' : timeAgo(job.endedAt || job.createdAt))}</small>`}</footer></article>`;
  };
  return `<div class="of-board">${COLUMNS.map(column => { const list = lanes[column.id], cut = column.id === 'done' ? list.slice(0, 40) : list; return `<section class="of-lane" data-lane="${column.id}"><header><h3>${column.title}</h3><em>${list.length || ''}</em>${column.id === 'backlog' ? `<button class="icon-btn" data-act="idea-new" title="Add an idea" aria-label="Add an idea">${icon('plus')}</button><button class="icon-btn" data-act="issues" title="Bring issues from GitHub" aria-label="Bring issues from GitHub">${icon('pr')}</button>` : ''}</header><div>${cut.map(card).join('') || `<p class="of-dim">${column.hint}</p>`}</div></section>`; }).join('')}</div>`;
}
/** Dragging a card out of the backlog starts it. */
export function wireBoard(root, start) {
  let held = null; const lane = event => event.target.closest?.('.of-lane:is([data-lane=queue], [data-lane=working])');
  root.addEventListener('dragstart', event => { held = event.target.closest?.('[data-card]')?.dataset.card || null; if (held) event.dataTransfer.effectAllowed = 'move'; });
  root.addEventListener('dragover', event => { const over = lane(event); $$('.of-lane.over', root).forEach(el => el !== over && el.classList.remove('over')); if (held && over) { event.preventDefault(); over.classList.add('over'); } });
  root.addEventListener('dragend', () => { held = null; $$('.of-lane.over', root).forEach(el => el.classList.remove('over')); });
  root.addEventListener('drop', event => { if (held && lane(event)) { event.preventDefault(); start(held); } held = null; $$('.of-lane.over', root).forEach(el => el.classList.remove('over')); });
}

/* ── Numbers ─────────────────────────────────────────────────────── */
const money = value => `$${Number(value || 0).toFixed(value >= 100 ? 0 : 2)}`, short = value => (value >= 1e6 ? `${(value / 1e6).toFixed(1)}M` : value >= 1000 ? `${Math.round(value / 1000)}k` : String(Math.round(value || 0)));
export async function numbers(span, faceOf) {
  const { days, bots } = await api(`/api/office/numbers?days=${span}`), sum = key => days.reduce((total, day) => total + day[key], 0), all = key => bots.reduce((total, bot) => total + (bot[key] || 0), 0), done = all('done'), back = all('back'), most = Math.max(1, ...days.map(day => day.runs)), step = most > 50 ? 25 : most > 20 ? 10 : most > 8 ? 5 : most > 4 ? 2 : 1, top = Math.ceil(most / step) * step, unknown = days.some(day => day.costUnknown), label = date => new Date(`${date}T12:00`).toLocaleDateString([], { day: 'numeric', month: 'short' });
  return `<div class="of-numbers"><header><div><h2>Numbers</h2><p>Live work only. Rehearsals are not counted.</p></div><div class="seg">${[7, 14, 30, 90].map(days => `<button data-act="span" data-span="${days}" class="${days === span ? 'on' : ''}">${days} days</button>`).join('')}</div></header>
    <dl class="of-tiles"><div><dt>Jobs and reviews finished</dt><dd>${done}</dd></div><div><dt>Sent back to fix</dt><dd>${back}</dd><small>by a check or a reviewer</small></div><div><dt>Changes you applied</dt><dd>${all('applied')}</dd></div><div><dt>Cost reported</dt><dd>${money(sum('cost'))}${unknown ? '+' : ''}</dd><small>${unknown ? 'some AIs do not report it' : 'by the AIs'}</small></div></dl>
    ${sum('runs') ? `<section><h3>Runs a day</h3><div class="of-chart" role="img" aria-label="Runs a day over ${span} days, ${sum('runs')} in all. The table below has the numbers by bot."><div class="of-axis">${Array.from({ length: top / step + 1 }, (_, i) => top - i * step).map(value => `<span>${value}</span>`).join('')}</div><div class="of-bars">${days.map(day => `<div tabindex="0" data-tip="${esc(`${label(day.day)}: ${plural(day.runs, 'run')}, ${short(day.tokens)} tokens, ${money(day.cost)}${day.costUnknown ? '+' : ''}`)}"><i style="height:${day.runs / top * 100}%"></i></div>`).join('')}</div><div class="of-ticks">${[days[0], days[Math.floor((days.length - 1) / 2)], days.at(-1)].map(day => `<span>${esc(label(day.day))}</span>`).join('')}</div></div></section>
    <section><h3>By bot</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Bot</th><th>Runs</th><th>Finished</th><th>Sent back</th><th>Failed</th><th>Applied</th><th>Tokens</th><th>Cost</th></tr></thead><tbody>${bots.map(bot => `<tr><td><span class="of-who">${faceOf(bot.id, 28)}<b>${esc(bot.name)}</b></span></td>${[bot.runs, bot.done, bot.back, bot.failed, bot.applied].map(value => `<td>${value || 0}</td>`).join('')}<td>${short(bot.tokens)}</td><td>${money(bot.cost)}</td></tr>`).join('')}</tbody></table></div></section>` : '<div class="of-none"><p>No live runs in these days. Once bots work with a real AI, this page shows who did what and what it cost.</p></div>'}</div>`;
}

/* ── Reading a change, and commenting on its lines ───────────────── */
export function parsePatch(patch) {
  const files = []; let file = null, oldLine = 0, newLine = 0;
  for (const row of String(patch).split('\n')) {
    if (row.startsWith('diff --git ')) { file = { path: row.replace(/^diff --git a\/.* b\//, ''), rows: [], added: 0, deleted: 0, note: '' }; files.push(file); continue; } if (!file) continue;
    if (!file.rows.length && !row.startsWith('@@')) { if (row.startsWith('+++ b/')) file.path = row.slice(6).replace(/\t$/, ''); else if (row.startsWith('--- a/')) file.old = row.slice(6).replace(/\t$/, ''); else if (row.startsWith('new file')) file.note = 'new'; else if (row.startsWith('deleted file')) { file.note = 'deleted'; } else if (/^Binary files/.test(row)) file.note = 'binary'; continue; }
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)/.exec(row); if (hunk) { oldLine = Number(hunk[1]); newLine = Number(hunk[2]); file.rows.push({ kind: 'hunk', text: hunk[3].trim() }); continue; }
    if (row[0] === '+') { file.rows.push({ kind: 'add', now: newLine++, text: row.slice(1) }); file.added++; } else if (row[0] === '-') { file.rows.push({ kind: 'del', was: oldLine++, text: row.slice(1) }); file.deleted++; } else if (row[0] === ' ') file.rows.push({ kind: 'same', was: oldLine++, now: newLine++, text: row.slice(1) });
  }
  return files;
}
const notes = new Map();
/** Opens the change of a job. Comments wait here until you send them all at once. */
export async function changeView(id, { sheet, name, sent }) {
  let job, files = [], lastOnly = false; const mine = notes.get(id) || []; notes.set(id, mine);
  const overlay = sheet('of-diffview', 'The change', '<header><div><h2>The change</h2><p class="of-diffsum"></p></div><label class="switch of-last hidden"><input type="checkbox"><i></i><span>Only the last round</span></label></header><div class="body"></div><footer><span class="of-count"></span><button type="button" class="btn ghost" data-close>Close</button><button class="btn primary" data-send disabled>Send</button></footer>'), body = $('.body', overlay);
  const noteHtml = (note, index) => `<div class="of-linenote" data-note="${index}"><p>${esc(note.text)}</p><button class="icon-btn" data-drop="${index}" aria-label="Delete this comment">${icon('x')}</button></div>`;
  const sync = () => { $('.of-count', overlay).textContent = job?.status === 'running' ? `${name} is working on it. This is the last round that was saved.` : mine.length ? '' : 'Click a line to comment on it.'; const send = $('[data-send]', overlay); send.disabled = !mine.length || job?.status === 'running'; send.textContent = mine.length ? `Send ${plural(mine.length, 'comment')} to ${name}` : 'Send'; };
  const draw = () => {
    $('.of-diffsum', overlay).textContent = `${plural(files.length, 'file')}, ${files.reduce((sum, file) => sum + file.added, 0)} lines added and ${files.reduce((sum, file) => sum + file.deleted, 0)} removed.`;
    body.innerHTML = files.map((file, f) => `<details class="of-file" ${files.length < 12 || f < 4 ? 'open' : ''}><summary><code>${esc(file.path)}</code>${file.note ? pill(file.note) : ''}<em><i>+${file.added}</i> <u>−${file.deleted}</u></em></summary>${file.rows.length ? `<div class="of-rows" role="list">${file.rows.map((row, r) => { if (row.kind === 'hunk') return `<div class="h">${esc(row.text) || '…'}</div>`; const here = mine.map((note, index) => [note, index]).filter(([note]) => note.path === file.path && note.side === (row.now ? 'now' : 'was') && note.line === (row.now || row.was)); return `<button class="${{ add: 'a', del: 'd', same: '' }[row.kind]}" data-row="${f}:${r}" role="listitem"><span>${row.was || ''}</span><span>${row.now || ''}</span><code>${row.kind === 'add' ? '+' : row.kind === 'del' ? '−' : ' '}${esc(row.text)}</code></button>${here.map(([note, index]) => noteHtml(note, index)).join('')}`; }).join('')}</div>` : `<p class="of-dim">${file.note === 'binary' ? 'Not text, so it cannot be shown.' : 'Nothing to show.'}</p>`}</details>`).join('') + (job.diff?.truncated ? '<p class="of-dim">The change is longer than this. Read the rest on the branch.</p>' : ''); sync();
  };
  const load = async () => { job = await api(`/api/office/job?id=${encodeURIComponent(id)}${lastOnly ? '&last=1' : ''}`); files = parsePatch(job.diff?.patch || ''); $('.of-last', overlay).classList.toggle('hidden', (job.branch?.turns?.length || 0) < 2); draw(); };
  overlay.addEventListener('change', event => { if (event.target.closest('.of-last')) { lastOnly = event.target.checked; load(); } });
  const commentOn = button => {
    $('.of-write', overlay)?.remove(); const [f, r] = button.dataset.row.split(':').map(Number), file = files[f], row = file.rows[r], box = document.createElement('form'); box.className = 'of-write'; box.innerHTML = '<textarea rows="2" maxlength="2000" placeholder="What should change here?" aria-label="Comment on this line"></textarea><button type="button" class="btn sm ghost" data-nevermind>Cancel</button><button class="btn sm primary">Add</button>'; button.after(box); const field = $('textarea', box); field.focus();
    const add = () => { const text = field.value.trim(); if (!text) return field.focus(); mine.push({ path: file.path, side: row.now ? 'now' : 'was', line: row.now || row.was, code: row.text.trim().slice(0, 160), text }); const top = body.scrollTop; draw(); body.scrollTop = top; return undefined; };
    box.addEventListener('submit', event => { event.preventDefault(); add(); }); field.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); add(); } if (event.key === 'Escape') { event.stopPropagation(); box.remove(); button.focus(); } });
  };
  overlay.addEventListener('click', async event => {
    const row = event.target.closest('[data-row]'), drop = event.target.closest('[data-drop]'), send = event.target.closest('[data-send]'); if (event.target.closest('[data-nevermind]')) $('.of-write', overlay).remove(); else if (row) { if (!String(window.getSelection())) commentOn(row); } else if (drop) { mine.splice(Number(drop.dataset.drop), 1); const top = body.scrollTop; draw(); body.scrollTop = top; } else if (send) {
      send.disabled = true; const text = `Comments on your change:\n\n${mine.map(note => `- \`${note.path}:${note.line}\`${note.side === 'was' ? ' (a line you removed)' : ''}, \`${note.code.replace(/`/g, "'") || 'blank line'}\`\n  ${note.text.replace(/\n/g, '\n  ')}`).join('\n')}\n\nAddress each one, or say why not.`;
      try { await sent(text); notes.delete(id); overlay.remove(); } catch { send.disabled = false; }
    }
  });
  await load();
}
