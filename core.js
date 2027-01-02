// Carnivel Dex: the game's randomizer and scoring, ported from src/randomizer.c.
// Every function here mirrors a C function of the same purpose; check.mjs
// compares the results against the game itself.
(function (root) {
'use strict';

const REASON_STARTER_AND_GIFT = 7;
const REASON_ABILITIES = 9;
const STREAM = 17;
const WONDER_GUARD_OLD_ODDS = 1028, WONDER_GUARD_ODDS = 1820; // rolled one after the other: 1 in 1820
const WONDER_GUARD_STREAM = 0x80000000;
const LIGHTNING_REFLEXES_STREAM = 0x40000000;
const WEATHER_BONUS_STREAM = 0x20000000;
const INVICTANT_ROLL = 0x414E5453;
// sStarterGroupWeights: first stage with S potential, first stage with A potential, single stage.
const STARTER_WEIGHTS = [50, 30, 15], GROUP_LEGENDARY = 3, GROUP_MYTHICAL = 4, LAB_BALLS = 27;
const STARTER_WEIGHT_FLOOR = 10;
const STARTER_GMAX_BONUS = 15;
const GIFT_SHINY_ODDS = 109;
const MON_RANDOM = 0, MON_RANDOM_TIERED = 4;
const UQ2 = 8192;
const TYPE_NORMAL = 1, TYPE_MYSTERY = 10;

// DexNav / starter grades (sDexNavRatingCutoffs).
const SSS_MIN_SCORE = 180, SSS_MIN_ABILITY_SCORE = 40;
const GRADES = [['SSS', SSS_MIN_SCORE], ['SS', 165], ['S', 150], ['A', 130], ['B', 115], ['C', 100], ['D', 85], ['F', 0]];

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

// GetHandedOutForm: drawn as the strong form, given to the player as the base form.
const HANDED_OUT = {
  PALAFIN_HERO: 'PALAFIN_ZERO', WISHIWASHI_SCHOOL: 'WISHIWASHI_SOLO', CHERRIM_SUNSHINE: 'CHERRIM_OVERCAST',
  ZYGARDE_COMPLETE: 'ZYGARDE_50_POWER_CONSTRUCT', TERAPAGOS_STELLAR: 'TERAPAGOS_TERASTAL',
};

function createDex(data) {
  const S = data.species;
  const C = data.const;
  const byKey = {};
  for (const id in S) byKey[S[id].key] = +id;
  const promote = {};
  for (const k in PROMOTE) promote[byKey[k]] = byKey[PROMOTE[k]];
  const handedOut = {};
  for (const k in HANDED_OUT) handedOut[byKey[k]] = byKey[HANDED_OUT[k]];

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
    species = S[species] ? S[species].pre : species; // GetAbilityRollSpecies
    if (cfg.abilities) {
      const seed = ((species << 8) | slot) >>> 0;
      const st = seedState(cfg.seed, REASON_ABILITIES, seed, species);
      const wg = seedState(cfg.seed, REASON_ABILITIES, (seed | WONDER_GUARD_STREAM) >>> 0, species);
      const lr = seedState(cfg.seed, REASON_ABILITIES, (seed | LIGHTNING_REFLEXES_STREAM) >>> 0, species);
      if (nextRange(wg, WONDER_GUARD_OLD_ODDS) === 0 && nextRange(wg, WONDER_GUARD_ODDS) < WONDER_GUARD_OLD_ODDS) return C.wonderGuard;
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
  function typeMult(s, atk) {
    const [t1, t2] = S[s].ty;
    let m = data.chart[atk][t1];
    if (t2 !== t1) m = (m * data.chart[atk][t2]) >>> 12;
    return m;
  }
  function forEachAttackType(fn) {
    for (let t = TYPE_NORMAL; t < C.numTypes; t++) if (t !== TYPE_MYSTERY) fn(t);
  }
  function weakTypes(s) {
    const out = [];
    forEachAttackType(t => { if (typeMult(s, t) >= UQ2) out.push(t); });
    return out;
  }
  // ratings.bin (rate_model.py): each Pokemon's whole score with each ability.
  // Ability 0 is the score without a useful one.
  const scoreWith = (s, a) => data.ratings[s * C.abilitiesCount + (a < C.abilitiesCount ? a : 0)];
  const baseScore = s => scoreWith(s, 0);
  const abilityScore = (s, a) => scoreWith(s, a) - baseScore(s); // below 0 for one that hurts it
  // GetStarterFormScore: with the best of its abilities. An empty slot is no way out of a bad one.
  function formScore(cfg, s) {
    const abil = abilitiesOf(cfg, s);
    const scores = abil.map(a => abilityScore(s, a));
    const real = scores.filter((_, i) => abil[i]);
    const bestAbility = real.length ? Math.max(...real) : 0;
    return { species: s, stats: baseScore(s), abilities: abil, abilityScores: scores, bestAbility,
             total: baseScore(s) + bestAbility };
  }
  // GetRandomStarterScore: the best of its own form and the forms it changes into.
  function score(cfg, s) {
    const forms = [s, ...S[s].forms].map(f => formScore(cfg, f));
    let best = forms[0];
    for (const f of forms) if (f.total > best.total) best = f;
    const gmax = S[s].hasGmax ? STARTER_GMAX_BONUS : 0;
    // rating: what is shown and graded. SSS also needs a great ability on that form
    // (SSS_MIN_ABILITY_SCORE in randomizer.c); total is what the starter draw uses.
    const rate = f => {
      const t = Math.min(f.total + gmax, 255);
      return t >= SSS_MIN_SCORE && f.bestAbility < SSS_MIN_ABILITY_SCORE ? SSS_MIN_SCORE - 1 : t;
    };
    return { total: Math.min(best.total + gmax, 255), rating: Math.max(...forms.map(rate)), best, forms, gmax };
  }
  // GetDexNavPotentialScore: its final evolution's rating (the best, if it has a choice). 0 if fully evolved.
  function finalEvolution(cfg, s, depth = 0) {
    let best = null;
    if (depth < 4) for (const t of S[s].evo || []) {
      const e = finalEvolution(cfg, t, depth + 1);
      if (!best || e.rating > best.rating) best = e;
    }
    return best || { species: s, rating: score(cfg, s).rating };
  }
  const potential = (cfg, s) => (S[s].evo || []).length ? finalEvolution(cfg, s).rating : 0;
  function grade(total) {
    for (const [g, min] of GRADES) if (total >= min) return g;
    return 'F';
  }

  // ---- Starters (BuildStarterPool / DrawFromStarterPool / GetUniqueMonList) ----
  const preEvolved = new Set();
  for (let s = 1; s < C.speciesEgg; s++) if (S[s] && (S[s].ok || S[promote[s]])) for (const t of S[s].evo || []) preEvolved.add(t);
  // FindStarterGroup: -1 for one that Birch never offers.
  function starterGroup(cfg, s) {
    const x = S[s];
    if (!x || !(x.ok || s === byKey.INVICTANT) || s === byKey.SHEDINJA || preEvolved.has(handedOut[s] || s)) return -1;
    if (x.leg && cfg.mode !== MON_RANDOM && cfg.mode !== MON_RANDOM_TIERED) return -1;
    const r = finalEvolution(cfg, s).rating;
    if (r < 130) return -1;
    if (x.leg === 2) return GROUP_MYTHICAL;
    if (x.leg) return r >= 150 ? GROUP_LEGENDARY : -1;
    if (x.fe) return 2;
    return r >= 150 ? 0 : 1;
  }
  function starterPool(cfg) {
    const pool = [[], [], [], [], []];
    for (let s = 1; s < C.speciesEgg; s++) {
      const g = starterGroup(cfg, s);
      if (g >= 0) pool[g].push(s);
    }
    return pool;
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
    const pool = starterPool(cfg);
    let ball = 0, legendaryBall, mythicalBall;
    const seen = new Set(), result = {};
    for (let i = 0; i < data.table.length; i++) {
      const orig = data.table[i];
      if (!lab.has(orig)) break; // the lab starters come first; nothing after them is drawn from the pool
      const cur = promote[orig] || orig;
      if (!S[cur] || !S[cur].ok) { result[orig] = handedOut[cur] || cur; continue; }
      // DrawFromStarterPool
      if (ball === 0) {
        legendaryBall = nextRange(st, LAB_BALLS);
        mythicalBall = nextRange(st, LAB_BALLS - 1);
        if (mythicalBall >= legendaryBall) mythicalBall++;
      }
      let roll = nextRange(st, STARTER_WEIGHTS.reduce((a, b) => a + b)), g = 0, pick = 0;
      while (roll >= STARTER_WEIGHTS[g]) roll -= STARTER_WEIGHTS[g++];
      if (ball === legendaryBall) g = GROUP_LEGENDARY;
      else if (ball === mythicalBall) g = GROUP_MYTHICAL;
      ball++;
      for (let tries = 0; tries <= STARTER_WEIGHTS.length && !pick; tries++) {
        const left = pool[g].filter(s => !seen.has(s));
        if (left.length) pick = left[nextRange(st, left.length)];
        g = g + 1 < STARTER_WEIGHTS.length ? g + 1 : 0;
      }
      seen.add(pick);
      result[orig] = handedOut[pick] || pick;
    }
    return { bySpecies: result };
  }
  // SetStarterPreview: is the starter offered for this original species shiny?
  function starterShiny(cfg, origSpecies) {
    if (cfg.shinyStarters) return true;
    const st = seedState(cfg.seed, REASON_STARTER_AND_GIFT, (0x5B1E0000 | origSpecies) >>> 0, 0);
    return (next(st) >>> 16) < GIFT_SHINY_ODDS;
  }
  const labGrid = () => LAB_STARTERS.map(row => row.map(k => byKey[k]));

  return { data, randomizeAbility, abilitiesOf, abilityScore, baseScore, formScore, score, potential, finalEvolution, starterGroup, grade,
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
