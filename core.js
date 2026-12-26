// Carnivel Dex: the game's randomizer and scoring, ported from src/randomizer.c.
// Every function here mirrors a C function of the same purpose; check.mjs
// compares the results against the game itself.
(function (root) {
'use strict';

const REASON_STARTER_AND_GIFT = 7;
const REASON_ABILITIES = 9;
const STREAM = 17;
const WONDER_GUARD_ODDS = 1028;
const WONDER_GUARD_STREAM = 0x80000000;
const LIGHTNING_REFLEXES_STREAM = 0x40000000;
const WEATHER_BONUS_STREAM = 0x20000000;
const STARTER_POOL_SIZE = 150;
const STARTER_WEIGHT_FLOOR = 10;
const STARTER_GMAX_BONUS = 15;
const GIFT_SHINY_ODDS = 109;
const MON_RANDOM = 0;
const UQ4 = 16384, UQ2 = 8192, UQ1 = 4096;
const TYPE_NONE = 0, TYPE_NORMAL = 1, TYPE_FLYING = 3, TYPE_ROCK = 6, TYPE_MYSTERY = 10, TYPE_ELECTRIC = 14, TYPE_ICE = 16;

// DexNav / starter grades (sDexNavRatingCutoffs).
const GRADES = [['SSS', 180], ['SS', 165], ['S', 150], ['A', 130], ['B', 115], ['C', 100], ['D', 85], ['F', 0]];

// The lab's starters: 9 generations of grass / fire / water (ScrCmd_bufferstarterinfo).
const LAB_STARTERS = [
  ['BULBASAUR', 'CHARMANDER', 'SQUIRTLE'], ['CHIKORITA', 'CYNDAQUIL', 'TOTODILE'],
  ['TREECKO', 'TORCHIC', 'MUDKIP'], ['TURTWIG', 'CHIMCHAR', 'PIPLUP'],
  ['SNIVY', 'TEPIG', 'OSHAWOTT'], ['CHESPIN', 'FENNEKIN', 'FROAKIE'],
  ['ROWLET', 'LITTEN', 'POPPLIO'], ['GROOKEY', 'SCORBUNNY', 'SOBBLE'],
  ['SPRIGATITO', 'FUECOCO', 'QUAXLY'],
];

// PromoteRandomizerForm.
const PROMOTE = {
  PALAFIN_ZERO: 'PALAFIN_HERO', WISHIWASHI_SOLO: 'WISHIWASHI_SCHOOL',
  TERAPAGOS_NORMAL: 'TERAPAGOS_STELLAR', TERAPAGOS_TERASTAL: 'TERAPAGOS_STELLAR',
  KELDEO_ORDINARY: 'KELDEO_RESOLUTE', CHERRIM_OVERCAST: 'CHERRIM_SUNSHINE',
  ZYGARDE_50: 'ZYGARDE_COMPLETE', ZYGARDE_10_AURA_BREAK: 'ZYGARDE_COMPLETE',
  ZYGARDE_10_POWER_CONSTRUCT: 'ZYGARDE_COMPLETE', ZYGARDE_50_POWER_CONSTRUCT: 'ZYGARDE_COMPLETE',
  FLOETTE_RED: 'FLOETTE_ETERNAL', FLOETTE_YELLOW: 'FLOETTE_ETERNAL', FLOETTE_ORANGE: 'FLOETTE_ETERNAL',
  FLOETTE_BLUE: 'FLOETTE_ETERNAL', FLOETTE_WHITE: 'FLOETTE_ETERNAL',
};

function createDex(data) {
  const S = data.species;
  const C = data.const;
  const byKey = {};
  for (const id in S) byKey[S[id].key] = +id;
  const promote = {};
  for (const k in PROMOTE) promote[byKey[k]] = byKey[PROMOTE[k]];
  const rulesByAbility = {};
  for (const r of data.rules) (rulesByAbility[r[0]] = rulesByAbility[r[0]] || []).push(r);

  // ---- RNG (SFC32 with a stream) ----
  function next(st) {
    const result = (st.a + st.b + st.ctr) >>> 0;
    st.ctr = (st.ctr + STREAM) >>> 0;
    st.a = (st.b ^ (st.b >>> 9)) >>> 0;
    st.b = Math.imul(st.c, 9) >>> 0;
    st.c = (result + ((st.c << 21) | (st.c >>> 11))) >>> 0;
    return result;
  }
  function seedState(seed, reason, data1, data2) {
    const st = { a: (seed + reason) >>> 0, b: (seed ^ data2) >>> 0, c: data1 >>> 0, ctr: STREAM };
    for (let i = 0; i < 10; i++) next(st);
    return st;
  }
  function nextRange(st, range) {
    if (range < 2) return 0;
    let p = range - 1;
    p |= p >>> 1; p |= p >>> 2; p |= p >>> 4; p |= p >>> 8; p++;
    const mask = p - 1;
    let r;
    do { r = (next(st) & mask) >>> 0; } while (r >= range);
    return r;
  }

  // ---- Abilities (RandomizeAbility) ----
  // RollWeatherAbilityBonus: weather/terrain abilities that suit the species' types.
  function weatherBonus(cfg, species, seed) {
    const roll = nextRange(seedState(cfg.seed, REASON_ABILITIES, (seed | WEATHER_BONUS_STREAM) >>> 0, species), C.whitelistSize);
    const w = (data.weatherTypes || [])[roll];
    return w && w[1] & (1 << S[species].ty[0] | 1 << S[species].ty[1]) ? w[0] : 0;
  }
  function randomizeAbility(cfg, species, slot, original) {
    species = S[species] ? S[species].pre : species; // GetFormBeforeGigantamax
    if (cfg.abilities && original !== C.stanceChange) {
      const seed = ((species << 8) | slot) >>> 0;
      const st = seedState(cfg.seed, REASON_ABILITIES, seed, species);
      const wg = seedState(cfg.seed, REASON_ABILITIES, (seed | WONDER_GUARD_STREAM) >>> 0, species);
      const lr = seedState(cfg.seed, REASON_ABILITIES, (seed | LIGHTNING_REFLEXES_STREAM) >>> 0, species);
      if (nextRange(wg, WONDER_GUARD_ODDS) === 0) return C.wonderGuard;
      if (C.lightningReflexes && nextRange(lr, C.whitelistSize + 1) === 0) return C.lightningReflexes;
      const weather = weatherBonus(cfg, species, seed);
      if (weather) return weather;
      return data.whitelist[nextRange(st, C.whitelistSize)];
    }
    return original;
  }
  function abilitiesOf(cfg, species) {
    const s = S[species];
    return [0, 1, 2].map(slot => randomizeAbility(cfg, species, slot, s.ab[slot]));
  }

  // ---- Scoring ----
  const statScale = v => v <= 50 ? 0 : v >= 150 ? 100 : v - 50;
  const bestOffense = s => Math.max(S[s].st[1], S[s].st[3]);
  const bulk = s => Math.floor((S[s].st[0] + S[s].st[2] + S[s].st[4]) / 3);
  const hasType = (s, t) => t !== TYPE_NONE && (S[s].ty[0] === t || S[s].ty[1] === t);
  function typeMult(s, atk) {
    const [t1, t2] = S[s].ty;
    let m = data.chart[atk][t1];
    if (t2 !== t1) m = (m * data.chart[atk][t2]) >>> 12;
    return m;
  }
  function immunityValue(s, t) {
    if (t === TYPE_NONE) return 0;
    const m = typeMult(s, t);
    return m >= UQ4 ? 50 : m >= UQ2 ? 30 : m >= UQ1 ? 10 : m > 0 ? 3 : 0;
  }
  function halvingValue(s, t) {
    if (t === TYPE_NONE) return 0;
    const m = typeMult(s, t);
    return m >= UQ4 ? 30 : m >= UQ2 ? 18 : m >= UQ1 ? 6 : 1;
  }
  function forEachAttackType(fn) {
    for (let t = TYPE_NORMAL; t < C.numTypes; t++) if (t !== TYPE_MYSTERY) fn(t);
  }
  function weaknessCount(s) {
    let n = 0;
    forEachAttackType(t => { const m = typeMult(s, t); n += m >= UQ4 ? 2 : m >= UQ2 ? 1 : 0; });
    return n;
  }
  function weakTypes(s) {
    const out = [];
    forEachAttackType(t => { if (typeMult(s, t) >= UQ2) out.push(t); });
    return out;
  }
  function weatherSpeedValue(s) {
    const v = S[s].st[5];
    if (v >= 60 && v <= 95) return 40;
    if ((v >= 50 && v < 60) || (v > 95 && v <= 105)) return 20;
    return 5;
  }
  const statScore = s => Math.floor((bestOffense(s) * 2 + bulk(s) + S[s].st[5]) / 4);
  function wonderGuardValue(s, value) {
    const share = [100, 80, 55, 35, 20, 10];
    const n = weakTypes(s).length;
    if (n >= share.length) return 0;
    return Math.floor(Math.floor(Math.floor(value * share[n] / 100) * (40 + Math.floor(statScale(statScore(s)) * 60 / 100))) / 100);
  }
  function scoreRule(s, r) {
    const [, kind, t1, t2, value] = r;
    const st = S[s].st;
    switch (kind) {
      case 0: return value;
      case 1: return Math.floor(immunityValue(s, t1) * value / 100);
      case 2: return halvingValue(s, t1) + halvingValue(s, t2);
      case 3: return Math.floor(statScale(st[1]) * value / 100);
      case 4: return Math.floor(statScale(st[3]) * value / 100);
      case 5: return Math.floor(statScale(bestOffense(s)) * value / 100);
      case 6: {
        const full = Math.floor(statScale(bestOffense(s)) * value / 100);
        return (hasType(s, t1) || hasType(s, t2)) ? full : Math.floor(full / 4);
      }
      case 7: return Math.floor(weatherSpeedValue(s) * value / 100);
      case 8: return (hasType(s, t1) || hasType(s, t2)) ? value : Math.floor(value / 3);
      case 9: return Math.floor(statScale(bulk(s)) * value / 100);
      case 10: return Math.floor(statScale(Math.floor((st[0] + st[2]) / 2)) * value / 100);
      case 11: return Math.floor(statScale(Math.floor((st[0] + st[4]) / 2)) * value / 100);
      case 12: return Math.min(weaknessCount(s) * 6, 35);
      case 13: return wonderGuardValue(s, value);
      case 14: { // SlowSpeedDoublerValue
        const spe = st[5];
        const share = (spe <= 25 || spe >= 120) ? 10 : spe < 55 ? 10 + Math.floor((spe - 25) * 90 / 30)
          : spe <= 85 ? 100 : 100 - Math.floor((spe - 85) * 90 / 35);
        const strength = Math.max(statScale(bestOffense(s)), statScale(bulk(s)));
        return Math.floor(Math.floor(Math.floor(value * share / 100) * (40 + Math.floor(strength * 60 / 100))) / 100);
      }
      case 15: { // PrimalWeatherValue
        const boosted = hasType(s, t1);
        let score = boosted ? value : Math.floor(value / 3);
        if (hasType(s, t2)) score = boosted ? Math.floor(score / 2) : 0;
        return Math.min(score + immunityValue(s, t2), 80);
      }
      case 16: // strong winds: the Flying type's weaknesses go
        return hasType(s, TYPE_FLYING) ? halvingValue(s, TYPE_ELECTRIC) + halvingValue(s, TYPE_ICE) + halvingValue(s, TYPE_ROCK) : value;
    }
    return 0;
  }
  function abilityScore(s, ability) {
    if (!ability || ability >= C.abilitiesCount) return 0;
    let score = 0;
    for (const r of rulesByAbility[ability] || []) score += scoreRule(s, r);
    return score;
  }
  // GetStarterFormScore: stats + the best of its three abilities.
  function formScore(cfg, s) {
    const abil = abilitiesOf(cfg, s);
    const scores = abil.map(a => abilityScore(s, a));
    return { species: s, stats: statScore(s), abilities: abil, abilityScores: scores,
             total: statScore(s) + Math.max(...scores) };
  }
  // GetRandomStarterScore: the best of its own form and the forms it changes into.
  function score(cfg, s) {
    const forms = [s, ...S[s].forms].map(f => formScore(cfg, f));
    let best = forms[0];
    for (const f of forms) if (f.total > best.total) best = f;
    const gmax = S[s].hasGmax ? STARTER_GMAX_BONUS : 0;
    return { total: Math.min(best.total + gmax, 255), best, forms, gmax };
  }
  function grade(total) {
    for (const [g, min] of GRADES) if (total >= min) return g;
    return 'F';
  }

  // ---- Starters (BuildStarterPool / DrawFromStarterPool / GetUniqueMonList) ----
  function isStarterCandidate(s, mode) {
    const x = S[s];
    if (!x || s >= C.speciesEgg || !x.ok) return false;
    if (mode !== MON_RANDOM && x.leg) return false;
    return !!(x.fe || x.mega || x.hasGmax);
  }
  function starterPool(cfg) {
    const scores = {}, hist = new Array(256).fill(0);
    for (let s = 1; s < C.speciesEgg; s++) {
      if (!isStarterCandidate(s, cfg.mode)) continue;
      scores[s] = score(cfg, s).total || 1;
      hist[scores[s]]++;
    }
    let threshold, total = 0;
    for (threshold = 255; threshold > 1; threshold--) {
      total += hist[threshold];
      if (total >= STARTER_POOL_SIZE) break;
    }
    const pool = [];
    for (let s = 1; s < C.speciesEgg; s++)
      if (scores[s] && scores[s] >= threshold)
        pool.push({ s, w: Math.min(scores[s] - threshold + STARTER_WEIGHT_FLOOR, 255) });
    return { pool, cutoff: threshold };
  }
  // The 27 lab starters, in gStarterAndGiftMonTable order: { slot: species }.
  function starters(cfg) {
    let h = 5381;
    for (const o of data.table) {
      h = ((((h << 5) >>> 0) + h) >>> 0 ^ (o & 0xff)) >>> 0;
      h = ((((h << 5) >>> 0) + h) >>> 0 ^ (o >>> 8)) >>> 0;
    }
    const lab = new Set(LAB_STARTERS.flat().map(k => byKey[k]));
    const st = seedState(cfg.seed, REASON_STARTER_AND_GIFT, (h ^ 0x53544152) >>> 0, 0);
    const { pool, cutoff } = starterPool(cfg);
    const seen = new Set(), result = {};
    for (let i = 0; i < data.table.length; i++) {
      const orig = data.table[i];
      if (!lab.has(orig)) break; // the lab starters come first; nothing after them is drawn from the pool
      const cur = promote[orig] || orig;
      if (!S[cur] || !S[cur].ok) { result[orig] = cur; continue; }
      let tot = 0;
      for (const p of pool) if (!seen.has(p.s)) tot += p.w;
      let roll = nextRange(st, tot), pick = 0;
      for (const p of pool) {
        if (seen.has(p.s)) continue;
        if (roll < p.w) { pick = p.s; break; }
        roll -= p.w;
      }
      seen.add(pick);
      result[orig] = pick;
    }
    return { bySpecies: result, cutoff };
  }
  // SetStarterPreview: is the starter offered for this original species shiny?
  function starterShiny(cfg, origSpecies) {
    if (cfg.shinyStarters) return true;
    const st = seedState(cfg.seed, REASON_STARTER_AND_GIFT, (0x5B1E0000 | origSpecies) >>> 0, 0);
    return (next(st) >>> 16) < GIFT_SHINY_ODDS;
  }
  const labGrid = () => LAB_STARTERS.map(row => row.map(k => byKey[k]));

  return { data, randomizeAbility, abilitiesOf, abilityScore, statScore, formScore, score, grade,
           starters, starterShiny, labGrid, weakTypes, promote, GRADES };
}

// ---- Save file (.sav): Trainer ID and randomizer settings ----
function readSave(buf, data) {
  const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const L = data.save, best = {};
  for (let off = 0; off + 4096 <= b.length; off += 4096) {
    const id = v.getUint16(off + 4084, true), sig = v.getUint32(off + 4088, true), ctr = v.getUint32(off + 4092, true);
    if (sig === 0x08012025 && (!(id in best) || ctr >= best[id].ctr)) best[id] = { off, ctr };
  }
  if (!(0 in best)) throw new Error('This doesn’t look like a Pokémon Emerald save file.');
  const sb2 = best[0].off;
  const sb1 = new Uint8Array(L.sectorData * L.sb1End);
  for (let i = 1; i <= L.sb1End; i++)
    if (best[i]) sb1.set(b.subarray(best[i].off, best[i].off + L.sectorData), (i - 1) * L.sectorData);
  const flag = f => (sb1[L.flagsOff + (f >> 3)] >> (f & 7)) & 1;
  const vr = x => sb1[L.varsOff + 2 * (x - 0x4000)] | (sb1[L.varsOff + 2 * (x - 0x4000) + 1] << 8);
  const seed = v.getUint32(sb2 + L.tidOff, true);
  const chars = ' ÀÁÂÇÈÉÊËÌ';
  let name = '';
  for (let i = 0; i < 7; i++) {
    const c = b[sb2 + i];
    if (c === 0xff) break;
    if (c >= 0xbb && c <= 0xd4) name += String.fromCharCode(65 + c - 0xbb);
    else if (c >= 0xd5 && c <= 0xee) name += String.fromCharCode(97 + c - 0xd5);
    else if (c >= 0xa1 && c <= 0xaa) name += String(c - 0xa1);
    else name += c === 0 ? ' ' : '?';
  }
  return {
    name, seed, publicId: seed & 0xffff,
    randomizer: !!flag(L.flagRandomizer), abilities: !!flag(L.flagAbilities),
    shinyStarters: !!flag(L.flagShinyStarters), monotype: !!flag(L.flagMonotype),
    mode: vr(L.varMode), starterGen: vr(L.varStarterGen),
  };
}

root.CarnivelDex = { createDex, readSave };
})(typeof window !== 'undefined' ? window : globalThis);
