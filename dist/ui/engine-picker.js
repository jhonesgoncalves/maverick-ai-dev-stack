import { api, esc } from './lib.js';

/* ── Model and reasoning pickers, shared by Lens and the HQ ── */
const modelLists = new Map();
/** The models a provider offers, fetched once per page load; the server caches the CLI's answer. */
function modelsFor(id) {
  if (!modelLists.has(id)) modelLists.set(id, api(`/api/agents/models?provider=${encodeURIComponent(id)}`).catch(() => ({ models: [] })));
  return modelLists.get(id);
}
const CUSTOM = '__custom';
/**
 * Fills every model picker inside root with its provider's full model list. A select, not a
 * datalist: a datalist filters its options by the text already in the field, so a prefilled
 * "opus" would hide every other model. "Custom model…" reveals a field for any other id.
 */
export async function fillModelLists(root) {
  await Promise.all([...root.querySelectorAll('.model-pick')].map(async pick => {
    const select = pick.querySelector('select'), custom = pick.querySelector('input'), value = pick.dataset.value || '';
    const { models = [] } = await modelsFor(pick.dataset.models);
    const listed = models.some(m => m.id === value);
    select.innerHTML = `<option value="">provider default</option>${models.map(m => `<option value="${esc(m.id)}">${esc(m.id)}${m.name && m.name !== m.id ? ` — ${esc(m.name)}` : ''}</option>`).join('')}${value && !listed ? `<option value="${esc(value)}">${esc(value)}</option>` : ''}<option value="${CUSTOM}">Custom model…</option>`;
    select.value = value;
    select.onchange = () => {
      const other = select.value === CUSTOM;
      custom.classList.toggle('hidden', !other);
      if (other) { custom.value = ''; custom.focus(); }
    };
  }));
}
/** The model a picker holds: the selected one, or the typed id when "Custom model…" is chosen. */
export const readModel = root => { const select = root.querySelector('.model-pick select'); return (select?.value === CUSTOM ? root.querySelector('.model-pick input').value : select?.value || '').trim(); };
export const effortSelect = (provider, value, attrs = '') => provider.efforts.length
  ? `<select class="select" ${attrs}><option value="">provider default</option>${provider.efforts.map(level => `<option value="${level}" ${level === value ? 'selected' : ''}>${level}</option>`).join('')}</select>`
  : `<select class="select" ${attrs} disabled title="This agent has no reasoning setting"><option value="">not configurable</option></select>`;
export const modelInput = (provider, value, attrs = '') => `<span class="model-pick" data-models="${esc(provider.id)}" data-value="${esc(value)}" style="display:flex;flex-direction:column;gap:6px"><select class="select mono" ${attrs}><option value="${esc(value)}">${esc(value || 'provider default')}</option></select><input class="select mono hidden" ${attrs.replace(/aria-label="[^"]*"/, '')} placeholder="model id, e.g. claude-opus-5-5" autocomplete="off" spellcheck="false" aria-label="Custom model id"></span>`;
