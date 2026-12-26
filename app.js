// Carnivel Dex: the screens. The game logic is in core.js.
(async function () {
'use strict';
const { createDex, readSave } = window.CarnivelDex;
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const main = $('#main');

const TYPE_COLORS = {
  Normal: '#9fa19f', Fighting: '#d56723', Flying: '#81b9ef', Poison: '#9141cb', Ground: '#915121',
  Rock: '#afa981', Bug: '#91a119', Ghost: '#704170', Steel: '#60a1b8', Fire: '#e62829', Water: '#2980ef',
  Grass: '#3fa129', Electric: '#d8b000', Psychic: '#ef4179', Ice: '#3dcef3', Dragon: '#5060e1',
  Dark: '#624d4e', Fairy: '#ef70ef', Stellar: '#40b5a5',
};
const MODES = ['Any Pokémon', 'Legendaries stay legendary', 'Similar strength (BST)', 'Same evolution stage'];
const STAT_NAMES = ['HP', 'Atk', 'Def', 'SpA', 'SpD', 'Spe'];

const [data, sprites] = await Promise.all([
  fetch('data.json').then(r => r.json()),
  fetch('sprites.json').then(r => r.json()).catch(() => ({})),
]);
const dex = createDex(data);
const S = data.species, A = data.abilities, T = data.types, M = data.moves, I = data.items;
const WG = data.const.wonderGuard;

// "Meowstic" + MEOWSTIC_F -> "F"; "Charizard" + CHARIZARD_MEGA_X -> "Mega X".
function formLabel(id) {
  const s = S[id], want = s.name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const parts = s.key.split('_');
  let got = '', i = 0;
  while (i < parts.length && got.length < want.length) got += parts[i++];
  if (got !== want) return '';
  return parts.slice(i).map(p => p.charAt(0) + p.slice(1).toLowerCase()).join(' ');
}
const LABELS = {};
for (const id in S) LABELS[id] = formLabel(id);
const isMega = id => /_MEGA(_|$)|_PRIMAL$/.test(S[id].key);
const bst = id => S[id].st.reduce((a, b) => a + b, 0);
const nameHtml = id => `<span class="name">${esc(S[id].name)}</span>${LABELS[id] ? ` <span class="form">${esc(LABELS[id])}</span>` : ''}`;
const plainName = id => S[id].name + (LABELS[id] ? ' (' + LABELS[id] + ')' : '');
const typeList = id => { const [a, b] = S[id].ty; return b !== a ? [a, b] : [a]; };
const typeTag = t => `<span class="type" style="background:${TYPE_COLORS[T[t]] || '#666'}">${esc(T[t])}</span>`;
const typesHtml = id => `<div class="types">${typeList(id).map(typeTag).join('')}</div>`;
const gradeHtml = total => { const g = dex.grade(total); return `<div class="grade g-${g}">${g}<small>${total}</small></div>`; };
const spriteHtml = (id, shiny, cls = 'spr') => {
  const sp = sprites[id];
  return sp ? `<img class="${cls}" src="sprites/${sp[shiny ? 1 : 0]}.png" alt="" loading="lazy" decoding="async">` : `<div class="${cls}"></div>`;
};

// Learnsets: [[move, level]...], [moves], [moves].
function learnset(id) {
  const [lv, tm, egg] = S[id].learn || [-1, -1, -1];
  const level = [];
  if (lv >= 0) for (let i = 0; i < data.lists[lv].length; i += 2) level.push([data.lists[lv][i], data.lists[lv][i + 1]]);
  return { level, tm: tm >= 0 ? data.lists[tm] : [], egg: egg >= 0 ? data.lists[egg] : [] };
}
function learnsMove(id, move, how) {
  const l = learnset(id);
  return (how !== 'tm' && how !== 'egg' && l.level.some(([m]) => m === move))
      || (how !== 'level' && how !== 'egg' && l.tm.includes(move))
      || (how !== 'level' && how !== 'tm' && l.egg.includes(move));
}

// ---- State ----
const APP_VERSION = 'v15'; // the same as VERSION in sw.js (deploy.sh checks)
let save = null;
try { save = JSON.parse(localStorage.getItem('carnivel-save')); } catch (e) { save = null; }
let cfg = null, scores = null, startersInfo = null;
const state = {
  tab: save ? 'starters' : 'save', q: '', shown: 100,
  filters: [],               // {kind: 'ability'|'move'|'item'|'type', id, label}
  types: [], moveHow: 'all', mega: 'any', evolved: 'any', minGrade: 0, wg: false,
  minStat: 0, minStatKey: 'bst', sort: 'dex', desc: false,
};

function computeAll() {
  for (const k in HAY) delete HAY[k];
  cfg = { seed: save.seed >>> 0, abilities: save.abilities, mode: save.mode || 0, shinyStarters: save.shinyStarters };
  scores = {};
  for (const id in S) if (!S[id].gmax) scores[id] = dex.score(cfg, +id);
  startersInfo = dex.starters(cfg);
}

function abilityChips(fs, best) {
  return fs.abilities.map((a, i) => {
    const wg = a === WG;
    const isBest = fs.abilityScores[i] > 0 && fs.abilityScores[i] === Math.max(...fs.abilityScores);
    return `<span class="ab${wg ? ' wg' : ''}${best && isBest && !wg ? ' best' : ''}">${esc(A[a] || '—')}${best ? `<span class="pts">+${fs.abilityScores[i]}</span>` : ''}</span>`;
  }).join('');
}
const statStrip = id => `<div class="strip">${S[id].st.map((v, i) => `<div><b>${v}</b><span>${STAT_NAMES[i]}</span></div>`).join('')}<div class="tot"><b>${bst(id)}</b><span>BST</span></div></div>`;

// ---- Starters ----
function renderStarters() {
  let h = '';
  if (!save.randomizer) h += `<div class="warn">The randomizer is off in this save, so the lab gives the normal starters.</div>`;
  if (save.monotype) h += `<div class="warn">This save uses monotype starters, which aren’t randomized. The randomized list is shown for reference.</div>`;
  h += `<div class="note">Rating = stats + the best ability (yellow), across the forms it can change into. Tap one for the breakdown.</div>
    <div class="note">Not what the game shows? Save in the game, export the save and load it here again.</div>`;
  const roles = ['Grass', 'Fire', 'Water'];
  dex.labGrid().forEach((row, gen) => {
    h += `<div class="gen">Gen ${gen + 1}${save.starterGen === gen ? '<span class="now">Current in your save</span>' : ''}</div><div class="grid">`;
    row.forEach((orig, k) => {
      const id = save.randomizer ? startersInfo.bySpecies[orig] : orig;
      const sc = scores[id] || dex.score(cfg, id);
      const shiny = dex.starterShiny(cfg, orig);
      h += `<div class="card item" data-id="${id}"${shiny ? ' data-shiny="1"' : ''}>
        <div class="row">${spriteHtml(id, shiny)}<div style="flex:1;min-width:0">
          <div class="sub">${roles[k]} ball · ${esc(S[orig].name)}${shiny ? ' · <span class="shiny">★ Shiny</span>' : ''}</div>
          ${nameHtml(id)}${typesHtml(id)}</div>${gradeHtml(sc.total)}</div>
        <div class="abils">${abilityChips(sc.forms[0], true)}</div>
        ${sc.best.species !== id ? `<div class="note">Rated as ${esc(plainName(sc.best.species))}: ${sc.best.abilities.map(a => esc(A[a])).join(' / ')}</div>` : ''}
      </div>`;
    });
    h += `</div>`;
  });
  main.innerHTML = h;
}

// ---- Search suggestions (Pokemon, abilities, moves, items, types) ----
const SUGGEST = [];
for (const id in S) if (!S[id].gmax) SUGGEST.push({ kind: 'pokemon', id: +id, label: plainName(id) });
const abilityInUse = new Set();
for (const id in S) for (const a of S[id].ab) abilityInUse.add(a);
for (const a of data.whitelist) abilityInUse.add(a);
abilityInUse.add(WG);
if (data.const.lightningReflexes) abilityInUse.add(data.const.lightningReflexes);
for (const a in A) if (abilityInUse.has(+a) && +a) SUGGEST.push({ kind: 'ability', id: +a, label: A[a] });
for (const m in M) if (M[m] && M[m] !== '-') SUGGEST.push({ kind: 'move', id: +m, label: M[m] });
for (const i in I) SUGGEST.push({ kind: 'item', id: +i, label: I[i] });
for (const t in T) if (+t && T[t] !== '???' && T[t] !== 'Stellar') SUGGEST.push({ kind: 'type', id: +t, label: T[t] });
const KIND_LABEL = { pokemon: 'Pokémon', ability: 'Ability', move: 'Move', item: 'Item', type: 'Type' };
const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
for (const s of SUGGEST) s.n = norm(s.label);
function suggestions(q) {
  const n = norm(q);
  if (!n) return [];
  const starts = [], has = [];
  for (const s of SUGGEST) {
    if (s.n.startsWith(n)) starts.push(s);
    else if (s.n.includes(n)) has.push(s);
  }
  const order = { ability: 0, type: 1, pokemon: 2, move: 3, item: 4 };
  const by = (a, b) => order[a.kind] - order[b.kind] || a.label.length - b.label.length;
  return [...starts.sort(by), ...has.sort(by)].slice(0, 10);
}

// ---- Dex ----
const SORTS = [['dex', 'Dex #'], ['name', 'Name'], ['score', 'Rating'], ['bst', 'BST'], ['0', 'HP'], ['1', 'Atk'], ['2', 'Def'], ['3', 'SpA'], ['4', 'SpD'], ['5', 'Spe']];
const sortValue = (id, key) => key === 'bst' ? bst(id) : key === 'score' ? scores[id].total : S[id].st[+key];
function itemSpecies(item) {
  const out = new Set();
  for (const id in S) {
    if ((S[id].held || []).includes(item)) out.add(+id);
    for (const [it, target] of S[id].formItems || []) if (it === item) { out.add(+id); out.add(target); }
  }
  return out;
}
// Free text matches the name, abilities, types, moves and items.
const HAY = {};
function haystack(id) {
  if (!HAY[id]) {
    const s = S[id], l = learnset(id);
    const moves = new Set([...l.level.map(([m]) => m), ...l.tm, ...l.egg]);
    HAY[id] = ['', plainName(id), ...scores[id].forms[0].abilities.map(a => A[a] || ''), ...typeList(id).map(t => T[t]),
      ...[...moves].map(m => M[m] || ''), ...(s.held || []).map(i => I[i]), ...(s.formItems || []).map(([i]) => I[i]), '']
      .map(norm).join('|');
  }
  return HAY[id];
}
function dexMatches() {
  const q = norm(state.q);
  const itemSets = state.filters.filter(f => f.kind === 'item').map(f => itemSpecies(f.id));
  const out = [];
  for (const id in scores) {
    const s = S[id], sc = scores[id];
    if (sc.total < state.minGrade) continue;
    if (state.wg && !sc.forms[0].abilities.includes(WG)) continue;
    if (state.mega === 'only' && !isMega(id)) continue;
    if (state.mega === 'hide' && isMega(id)) continue;
    if (state.evolved === 'only' && !s.fe) continue;
    if (state.evolved === 'hide' && s.fe) continue;
    if (state.types.length && !state.types.every(t => s.ty.includes(t))) continue;
    if (state.minStat && sortValue(id, state.minStatKey) < state.minStat) continue;
    let ok = true;
    for (const f of state.filters) {
      if (f.kind === 'ability' && !sc.forms[0].abilities.includes(f.id)) ok = false;
      else if (f.kind === 'type' && !s.ty.includes(f.id)) ok = false;
      else if (f.kind === 'move' && !learnsMove(id, f.id, state.moveHow)) ok = false;
      if (!ok) break;
    }
    if (!ok || itemSets.some(set => !set.has(+id))) continue;
    if (q && !haystack(id).includes(q)) continue;
    out.push(+id);
  }
  const k = state.sort, dir = state.desc ? -1 : 1;
  out.sort((a, b) => {
    let d = 0;
    if (k === 'name') d = plainName(a).localeCompare(plainName(b));
    else if (k !== 'dex') d = sortValue(a, k) - sortValue(b, k);
    return dir * (d || S[a].dex - S[b].dex || a - b);
  });
  return out;
}
function activeFilterCount() {
  return state.types.length + (state.moveHow !== 'all') + (state.mega !== 'any') + (state.evolved !== 'any')
    + (state.minGrade > 0) + state.wg + (state.minStat > 0);
}
function renderDex() {
  const fc = activeFilterCount();
  main.innerHTML = `
    <div class="searchrow">
      <div class="searchbox"><input type="search" id="q" placeholder="Search Pokémon, ability, move, item, type" value="${esc(state.q)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
        <div class="suggest" id="suggest" hidden></div></div>
      <button class="iconbtn${fc ? ' on' : ''}" id="filterbtn" aria-label="Filters"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M7 12h10M10 18h4"/></svg>${fc ? `<i>${fc}</i>` : ''}</button>
    </div>
    <div class="chips" id="active"></div>
    <div class="chips sortbar" id="sorts">${SORTS.map(([k, l]) => `<button class="sort${state.sort === k ? ' on' : ''}" data-sort="${k}">${l}${state.sort === k ? (state.desc ? ' ↓' : ' ↑') : ''}</button>`).join('')}</div>
    <div id="results"></div>`;
  const q = $('#q'), sug = $('#suggest');
  const showSuggest = () => {
    const list = suggestions(q.value);
    sug.hidden = !list.length;
    sug.innerHTML = list.map((s, i) => `<button data-i="${i}">${s.kind === 'pokemon' ? spriteHtml(s.id, false, 'mini') : ''}<span>${esc(s.label)}</span><em>${KIND_LABEL[s.kind]}</em></button>`).join('');
    sug._list = list;
  };
  q.addEventListener('input', () => { state.q = q.value; state.shown = 100; showSuggest(); renderResults(); });
  q.addEventListener('focus', showSuggest);
  q.addEventListener('keydown', e => { if (e.key === 'Enter') { q.blur(); sug.hidden = true; } });
  sug.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const s = sug._list[+b.dataset.i];
    sug.hidden = true; q.value = ''; state.q = '';
    if (s.kind === 'pokemon') { renderResults(); openDetail(s.id); return; }
    if (!state.filters.some(f => f.kind === s.kind && f.id === s.id)) state.filters.push({ kind: s.kind, id: s.id, label: s.label });
    state.shown = 100; renderActive(); renderResults();
  });
  $('#sorts').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (state.sort === b.dataset.sort) state.desc = !state.desc;
    else { state.sort = b.dataset.sort; state.desc = !['dex', 'name'].includes(b.dataset.sort); }
    renderDex();
  });
  $('#filterbtn').onclick = openFilters;
  renderActive();
  renderResults();
}
function renderActive() {
  const chips = state.filters.map((f, i) => `<button class="chip on removable" data-f="${i}">${KIND_LABEL[f.kind]}: ${esc(f.label)} ✕</button>`);
  if (state.filters.some(f => f.kind === 'move') && state.moveHow !== 'all')
    chips.push(`<span class="chip">${{ level: 'Level-up', tm: 'TM / Tutor', egg: 'Egg' }[state.moveHow]} moves only</span>`);
  const el = $('#active');
  el.innerHTML = chips.join('');
  el.hidden = !chips.length;
  el.onclick = e => {
    const b = e.target.closest('[data-f]'); if (!b) return;
    state.filters.splice(+b.dataset.f, 1); renderActive(); renderResults();
  };
}
function renderResults() {
  const list = dexMatches();
  let r = `<div class="count">${list.length} Pokémon</div><div class="list">`;
  for (const id of list.slice(0, state.shown)) {
    r += `<div class="card item" data-id="${id}"><div class="row">${spriteHtml(id, false)}<div style="flex:1;min-width:0">
      <div class="sub">#${String(S[id].dex).padStart(4, '0')}</div>${nameHtml(id)}${typesHtml(id)}</div>${gradeHtml(scores[id].total)}</div>
      <div class="abils">${abilityChips(scores[id].forms[0], false)}</div>${statStrip(id)}</div>`;
  }
  r += `</div>`;
  if (list.length > state.shown) r += `<div style="text-align:center;margin:14px"><button id="more">Show more</button></div>`;
  if (!list.length) r = `<div class="empty">Nothing matches.</div>`;
  $('#results').innerHTML = r;
  const more = $('#more');
  if (more) more.onclick = () => { state.shown += 200; renderResults(); };
}

// ---- Filter sheet ----
const seg = (name, value, opts) => `<div class="seg" data-name="${name}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(value) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
function openFilters() {
  const types = Object.keys(T).map(Number).filter(t => t && T[t] !== '???' && T[t] !== 'Stellar');
  const h = `<button class="close" id="close">Done</button><h2>Filters</h2>
    <div class="section">Type</div>
    <div class="typegrid">${types.map(t => `<button data-type="${t}" class="tsel${state.types.includes(t) ? ' on' : ''}" style="--c:${TYPE_COLORS[T[t]]}">${esc(T[t])}</button>`).join('')}</div>
    <div class="section">Move searches count moves learned by</div>${seg('moveHow', state.moveHow, [['all', 'Any way'], ['level', 'Level-up'], ['tm', 'TM / Tutor'], ['egg', 'Egg']])}
    <div class="section">Mega forms</div>${seg('mega', state.mega, [['any', 'Show'], ['only', 'Only Megas'], ['hide', 'Hide']])}
    <div class="section">Fully evolved</div>${seg('evolved', state.evolved, [['any', 'Any'], ['only', 'Only'], ['hide', 'Not evolved']])}
    <div class="section">Grade</div>${seg('minGrade', state.minGrade, [[0, 'All'], [130, 'A+'], [150, 'S+'], [165, 'SS+'], [180, 'SSS']])}
    <div class="section">Ability</div>${seg('wg', state.wg ? 1 : 0, [[0, 'Any'], [1, 'Has Wonder Guard']])}
    <div class="section">Minimum stat</div>
    ${seg('minStatKey', state.minStatKey, [['bst', 'BST'], ...STAT_NAMES.map((n, i) => [String(i), n])])}
    <div class="row" style="margin-top:8px"><input type="range" id="minstat" min="0" max="${state.minStatKey === 'bst' ? 780 : 255}" step="${state.minStatKey === 'bst' ? 10 : 5}" value="${state.minStat}" style="flex:1"><b id="minval" style="width:44px;text-align:right">${state.minStat || 'Any'}</b></div>
    <div style="margin-top:18px;display:flex;gap:8px"><button id="reset" style="flex:1">Clear filters</button><button class="btn primary" id="apply" style="flex:1">Show results</button></div>`;
  $('#sheet').innerHTML = h;
  const sheet = $('#sheet');
  sheet.onclick = e => {
    const t = e.target.closest('[data-type]');
    if (t) { const n = +t.dataset.type; state.types = state.types.includes(n) ? state.types.filter(x => x !== n) : [...state.types, n].slice(-2); openFilters(); return; }
    const b = e.target.closest('.seg button');
    if (b) {
      const name = b.parentElement.dataset.name, v = b.dataset.v;
      if (name === 'minGrade') state.minGrade = +v;
      else if (name === 'wg') state.wg = v === '1';
      else if (name === 'minStatKey') { state.minStatKey = v; state.minStat = 0; }
      else state[name] = v;
      openFilters(); return;
    }
  };
  $('#minstat').oninput = e => { state.minStat = +e.target.value; $('#minval').textContent = state.minStat || 'Any'; };
  $('#reset').onclick = () => { Object.assign(state, { types: [], moveHow: 'all', mega: 'any', evolved: 'any', minGrade: 0, wg: false, minStat: 0, minStatKey: 'bst' }); openFilters(); };
  const done = () => { $('#detail').close(); state.shown = 100; renderDex(); };
  $('#close').onclick = done;
  $('#apply').onclick = done;
  if (!$('#detail').open) { $('#detail').showModal(); $('#detail').onclose = () => { if (state.tab === 'dex') renderDex(); $('#detail').onclose = null; }; }
}

// ---- Detail sheet ----
// Tappable rows (<details>): abilities and moves open to show their description.
const CATEGORY = [['Physical', 'phys'], ['Special', 'spec'], ['Status', 'stat']];
function abilityRows(fs) {
  const bestAb = Math.max(...fs.abilityScores);
  const slot = ['Ability 1', 'Ability 2', 'Hidden ability'];
  return fs.abilities.map((a, i) => `<details class="xrow${a === WG ? ' wgrow' : ''}"><summary>
      <span class="xname">${esc(A[a] || '\u2014')}${fs.abilityScores[i] === bestAb && bestAb > 0 ? ' <span class="star">\u2605</span>' : ''}</span>
      <span class="sub">${slot[i]}</span><span class="pts">+${fs.abilityScores[i]}</span></summary>
      <p>${esc((data.abilityDesc || {})[a] || 'No description.')}</p></details>`).join('');
}
function moveRow(m, lead) {
  const info = (data.moveInfo || {})[m] || [0, 2, 0, 0, 0, 0];
  const [type, cat, power, acc, pp, prio] = info;
  const [catName, catCls] = CATEGORY[cat] || CATEGORY[2];
  return `<details class="xrow mv"><summary>
      ${lead != null ? `<span class="lv">${lead}</span>` : ''}
      <span class="xname">${esc(M[m] || '?')}<span class="mstats"><span class="type mt" style="background:${TYPE_COLORS[T[type]] || '#666'}">${esc(T[type] || '')}</span><span class="cat ${catCls}">${catName}</span></span></span>
      <span class="nums"><b>${power > 1 ? power : '\u2014'}</b><b>${acc ? acc + '%' : '\u2014'}</b><b>${pp}</b></span></summary>
      <p>${esc((data.moveDesc || {})[m] || '')}${prio ? ` <span class="sub">Priority ${prio > 0 ? '+' + prio : prio}.</span>` : ''}</p></details>`;
}
const moveHeader = lead => `<div class="mvhead">${lead ? '<span class="lv"></span>' : ''}<span class="xname">Move</span><span class="nums"><b>Pow</b><b>Acc</b><b>PP</b></span></div>`;
const byName = ms => [...ms].sort((a, b) => (M[a] || '').localeCompare(M[b] || ''));

function openDetail(id, shiny = false) {
  const s = S[id], sc = scores[id] || dex.score(cfg, id);
  const weak = dex.weakTypes(id).map(typeTag).join('');
  const l = learnset(id);
  const items = [...(s.held || []).map(i => `${esc(I[i])} <span class="sub">(held in the wild)</span>`),
                 ...(s.formItems || []).map(([i, t]) => `${esc(I[i])} <span class="sub">→ ${esc(plainName(t))}</span>`)];
  let h = `<button class="close" id="close">Done</button>
    <div class="hero">${spriteHtml(id, shiny, 'big')}<button class="shinybtn${shiny ? ' on' : ''}" id="shinytoggle">★ Shiny</button></div>
    <div class="sub">#${String(s.dex).padStart(4, '0')}</div><h2>${esc(s.name)}</h2>
    ${LABELS[id] ? `<div class="form">${esc(LABELS[id])}</div>` : ''}${typesHtml(id)}
    <div class="row" style="margin-top:12px">${gradeHtml(sc.total)}<div class="sub">Grade ${dex.grade(sc.total)}, rating ${sc.total}.<br>The best form’s stats + its best ability${sc.gmax ? ', +15 for Gigantamax' : ''}.</div></div>
    <div class="stats">${s.st.map((v, i) => `<span class="sub">${STAT_NAMES[i]}</span><b>${v}</b><div class="bar"><i style="width:${Math.min(100, v / 2)}%"></i></div>`).join('')}
    <span class="sub">Total</span><b>${bst(id)}</b><span></span></div>
    <div class="section">Abilities <span class="hint">tap for details</span></div>${abilityRows(sc.forms[0])}
    <div class="section">Weak to</div><div class="types" style="flex-wrap:wrap">${weak || '<span class="sub">Nothing</span>'}</div>
    <div class="section">Rating breakdown</div>`;
  for (const f of sc.forms) {
    const bestAb = Math.max(...f.abilityScores);
    h += `<div class="formbox${f === sc.best ? ' best' : ''} item" data-id="${f.species}"><div class="row">${spriteHtml(f.species, false, 'mini')}<div style="flex:1">${nameHtml(f.species)}</div><b>${f.total}</b></div>
      <table class="br"><tr><td>Stats</td><td>${f.stats}</td></tr>
      ${f.abilities.map((a, i) => `<tr><td>${a === WG ? '<b style="color:#d9c2ff">' + esc(A[a]) + '</b>' : esc(A[a] || '—')}${f.abilityScores[i] === bestAb && bestAb > 0 ? ' ★' : ''}</td><td>+${f.abilityScores[i]}</td></tr>`).join('')}
      </table></div>`;
  }
  if (sc.gmax) h += `<div class="formbox"><div class="row"><div style="flex:1">Can Gigantamax</div><b>+${sc.gmax}</b></div></div>`;
  h += `<div class="note">★ = the ability counted. You can switch to any of the three with the Ability cheat or an Ability Capsule/Patch.</div>`;
  if (items.length) h += `<div class="section">Items</div><div class="movelist">${items.join('<br>')}</div>`;
  if (l.level.length) h += `<div class="section">Level-up moves <span class="hint">tap for details</span></div>${moveHeader(true)}${l.level.map(([m, lv]) => moveRow(m, lv === 0 ? 'Evo' : lv)).join('')}`;
  if (l.tm.length) h += `<div class="section">TM / Tutor moves (${l.tm.length})</div>${moveHeader(false)}${byName(l.tm).map(m => moveRow(m)).join('')}`;
  if (l.egg.length) h += `<div class="section">Egg moves</div>${moveHeader(false)}${byName(l.egg).map(m => moveRow(m)).join('')}`;
  $('#sheet').innerHTML = h;
  $('#close').onclick = () => $('#detail').close();
  $('#shinytoggle').onclick = () => { const top = $('#sheet').scrollTop; openDetail(id, !shiny); $('#sheet').scrollTop = top; };
  $('#sheet').onclick = e => {
    if (e.target.closest('details')) return;
    const f = e.target.closest('.formbox.item');
    if (f && +f.dataset.id !== id) openDetail(+f.dataset.id);
  };
  if (!$('#detail').open) $('#detail').showModal();
  $('#sheet').scrollTop = 0;
}
document.addEventListener('pointerdown', e => {
  const sug = $('#suggest');
  if (sug && !e.target.closest('.searchbox')) sug.hidden = true;
});
$('#detail').addEventListener('click', e => { if (e.target.id === 'detail') e.target.close(); });
main.addEventListener('click', e => {
  const item = e.target.closest('.item');
  if (item) openDetail(+item.dataset.id, item.dataset.shiny === '1');
});

// ---- Save ----
function renderSave() {
  let h = `<div class="welcome">`;
  if (save) {
    h += `<div class="card" style="text-align:left">
      <div class="sub">Loaded save</div><div class="name">${esc(save.name || '?')}</div>
      <div class="sub">Trainer ID ${String(save.publicId).padStart(5, '0')} · seed ${(save.seed >>> 0).toString(16).toUpperCase().padStart(8, '0')}</div>
      <table class="br">
        <tr><td>Randomizer</td><td>${save.randomizer ? 'On' : 'Off'}</td></tr>
        <tr><td>Random abilities</td><td>${save.abilities ? 'On' : 'Off'}</td></tr>
        <tr><td>Species mode</td><td>${esc(MODES[save.mode] || 'Not set')}</td></tr>
        <tr><td>Shiny starters cheat</td><td>${save.shinyStarters ? 'On' : 'Off'}</td></tr>
      </table></div>
      <p>Load your save again after a <b>reroll</b> in the lab, a new game, or a change to the randomizer settings. Each reroll gives you a new Trainer ID. Save in the game first, then export.</p>`;
  } else {
    h += `<h2>Load your save</h2><p>Abilities, ratings and starters all come from your Trainer ID, which is in your save file. It’s read on this device and never uploaded.</p>`;
  }
  h += `<button class="btn primary" id="load">${save ? 'Load a different save' : 'Choose .sav file'}</button>
    <p class="note">In Delta: open the game list, long-press the game, choose <b>Export Save File</b> and save it to Files. Then choose it here.</p>
    <p id="err" class="warn" hidden></p><p class="note">Carnivel Dex ${APP_VERSION}</p></div>`;
  main.innerHTML = h;
  $('#load').onclick = () => $('#file').click();
}
$('#file').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    save = readSave(await f.arrayBuffer(), data);
    localStorage.setItem('carnivel-save', JSON.stringify(save));
    computeAll(); updateHeader(); go('starters');
  } catch (err) {
    const el = $('#err'); if (el) { el.hidden = false; el.textContent = err.message; }
  }
});

function updateHeader() {
  $('#trainer').innerHTML = save
    ? `<b>${esc(save.name || '?')}</b> · ID ${String(save.publicId).padStart(5, '0')}${save.abilities ? '' : ' · abilities not randomized'}`
    : 'No save loaded';
}
function go(tab) {
  if (!save && tab !== 'save') tab = 'save';
  state.tab = tab;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  if (tab === 'starters') renderStarters();
  else if (tab === 'dex') renderDex();
  else renderSave();
  window.scrollTo(0, 0);
}
$('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) go(b.dataset.tab); });

if (save) computeAll();
updateHeader();
go(state.tab);
// iOS keeps a Home Screen app in memory for days, so look for a new version every time
// it is opened, and reload once the new one has taken over (its files are all cached by then).
if ('serviceWorker' in navigator) {
  const sw = navigator.serviceWorker;
  let hadVersion = !!sw.controller, reloading = false;
  sw.addEventListener('controllerchange', () => {
    if (hadVersion && !reloading) { reloading = true; location.reload(); }
    hadVersion = true;
  });
  sw.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch(() => {});
}
})();
