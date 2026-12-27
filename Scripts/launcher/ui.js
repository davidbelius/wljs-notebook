const get = id => document.getElementById(id);
const preferencesKey = 'wljs.backend.preferences';
const labels = { wolfram: 'Wolfram Engine', symja: 'Symja', woxi: 'Woxi' };
const query = new URLSearchParams(location.search);
const returnPath = query.get('return') || '/';
let prefs = {};
try { prefs = JSON.parse(localStorage.getItem(preferencesKey)) || {}; } catch {}
let inventory = {};
let chosen = prefs.host || 'wolfram';
let busy = false;
let active;
let pending;
let discovering = false;
const form = document.querySelector('form');

const hosted = document.body.dataset.hosted === 'true';
const available = engine => engine?.available ?? Boolean(engine?.executable);
get('override-help').hidden = hosted;
if (!hosted) for (const [id, name] of Object.entries(labels)) {
  const label = document.createElement('label');
  label.textContent = name;
  const input = document.createElement('input');
  input.type = 'text';
  input.id = 'path-' + id;
  input.value = prefs.paths?.[id] || '';
  label.append(input);
  get('paths').append(label);
}
get('evaluator').value = prefs.evaluator === 'woxi' ? 'woxi' : 'host';
function paths() {
  return Object.fromEntries(Object.keys(labels).map(id => [id, get('path-' + id).value.trim()]));
}
async function api(route, body) {
  const response = await fetch('/api/' + route, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}
function update() {
  get('evaluator').disabled = busy || chosen === 'woxi';
  get('evaluator').options[1].disabled = !available(inventory.woxi);
  const hybrid = chosen !== 'woxi' && get('evaluator').value === 'woxi';
  get('start').disabled = busy || discovering || !available(inventory[chosen]) || (hybrid && !available(inventory.woxi));
  get('start').textContent = active?.url ? 'Switch WLJS backend' : 'Start WLJS';
  get('refresh').disabled = busy || discovering;
  get('choices').disabled = busy;
  get('cancel').hidden = !busy || (hosted && pending !== active?.attempt);
  get('return').hidden = !active?.url;
  if (active?.returnURL) get('return').href = active.returnURL;
}
async function discover() {
  discovering = true;
  update();
  try {
    inventory = await api('discover', hosted ? {} : { paths: paths() });
    const fieldset = get('choices');
    for (const child of [...fieldset.children].slice(1)) child.remove();
    if (!available(inventory[chosen])) chosen = Object.keys(inventory).find(id => available(inventory[id])) || chosen;
    for (const [id, engine] of Object.entries(inventory)) {
      const row = document.createElement('label');
      row.className = 'choice';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'backend';
      input.value = id;
      input.checked = id === chosen;
      input.disabled = !available(engine);
      input.addEventListener('change', () => { chosen = id; update(); });
      const copy = document.createElement('span');
      copy.textContent = engine.label + (id === 'wolfram' ? '' : ' · experimental');
      const status = document.createElement('small');
      status.textContent = engine.version || engine.error;
      copy.append(status);
      row.append(input, copy);
      fieldset.append(row);
    }
  } catch (error) {
    get('status').textContent = error.message;
  } finally {
    discovering = false;
    update();
  }
}
async function refresh() {
  try {
    active = await api('status?return=' + encodeURIComponent(returnPath));
    busy = active.busy;
    if (pending === active.attempt && active.phase === 'running' && !busy) {
      try {
        if (get('remember').checked) localStorage.setItem(preferencesKey, JSON.stringify(prefs));
        else localStorage.removeItem(preferencesKey);
      } catch {
        // A browser may disable storage while still allowing this launch.
      }
      location.assign(active.destination);
      return;
    }
    get('status').textContent = busy ? (({ starting: 'Starting WLJS…', switching: 'Switching WLJS backend…' })[active.phase] || 'Stopping startup…') :
      active.error || (active.url ? 'WLJS backend · ' + labels[active.host] + (active.host === active.evaluator ? '' : ' · Default notebook evaluator · Woxi') : '');
    get('log').textContent = active.log || '';
    get('log').hidden = !active.log || (!busy && active.phase === 'running');
    update();
  } catch (error) {
    get('status').textContent = error.message;
  }
}
get('refresh').addEventListener('click', discover);
get('evaluator').addEventListener('change', update);
get('cancel').addEventListener('click', async () => {
  try { await api('cancel', hosted ? { instance: active.instance, attempt: pending } : {}); pending = undefined; await refresh(); }
  catch (error) { get('status').textContent = error.message; }
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy || !active || get('start').disabled) return;
  if (active?.url && !confirm('Switching the WLJS backend restarts all notebook sessions and clears their definitions. Save all open notebooks first. Continue?')) return;
  const evaluator = chosen === 'woxi' || get('evaluator').value === 'host' ? chosen : 'woxi';
  prefs = { host: chosen, evaluator: chosen === 'woxi' ? 'host' : get('evaluator').value, ...(hosted ? {} : { paths: paths() }) };
  busy = true;
  update();
  try {
    ({ attempt: pending } = await api('start', { ...prefs, evaluator, returnPath, ...(hosted ? { instance: active.instance, attempt: active.attempt } : {}) }));
    await refresh();
  } catch (error) {
    busy = false;
    get('status').textContent = error.message;
    update();
  }
});
await Promise.all([discover(), refresh()]);
setInterval(refresh, 1000);
