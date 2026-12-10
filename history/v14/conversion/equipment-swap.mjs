import { heroes } from './r110-catalog.mjs';
import { baseItems, exclusiveWeapons, heroBases, itemAffixes, sets, sealBonuses, uniqueEffects } from './r110-equipment.mjs';

export const slots = ['weapon', 'helmet', 'armor', 'gloves', 'boots', 'accessory'];
const levels = [1, 10, 20, 30, 40, 50, 60, 70, 80, 90, 99];
const gradeFactors = [0.77, 0.88, 1, 1.3, 1.48, 1.69, 1.93, 1.93];
const budgets = { atk: 310, hp: 800, def: 80, mres: 60, mp: 60 };
const commonWeapons = ['common_phys', 'common_mag'];
export const baseFields = [
  'strength', 'agility', 'luck', 'intuition', 'intelligence', 'vitality', 'innate_agility',
  'invested_strength', 'invested_intelligence', 'base_phys_atk', 'base_mag_atk',
  'base_atk_speed', 'base_crit_chance', 'base_crit_mult', 'base_aspect_out',
  'base_hp', 'base_mp', 'base_cdr',
];

class InputIssue extends Error {
  constructor(code, field) { super(field); this.code = code; this.field = field; }
}
function check(ok, code, field) {
  if (!ok) throw new InputIssue(code, field);
}
function number(value, field) {
  check(Number.isFinite(value), 'missingOrInvalid', field);
  return value;
}
function list(value, field) {
  check(Array.isArray(value), 'missingOrInvalid', field);
  return value;
}
function add(totals, stat, flat, pct) {
  const sum = totals.get(stat) ?? { flat: 0, pct: 0 };
  sum.flat += flat;
  sum.pct += pct;
  totals.set(stat, sum);
}
function applyLine(totals, line, factor, slot, field) {
  const id = line?.affixId;
  check(Object.hasOwn(itemAffixes, id), 'unknownAffix', field);
  const def = itemAffixes[id];
  if (slot !== null) check(def.slots.includes(slot), 'ineligibleSlot', field);
  const amount = number(line.amount, field + '.amount');
  check(amount >= 0, 'invalidAmount', field);
  check(['effective', 'roll'].includes(line.amountKind), 'amountKindRequired', field);
  const value = amount / (def.fmt === 'pct' ? 100 : 1) * (line.amountKind === 'roll' ? factor : 1);
  add(totals, def.stat, def.mode === 'flat' ? value : 0, def.mode === 'pct' ? value : 0);
}

function equipItem(state, item, slot, heroId, level) {
  const field = 'equipment.' + slot;
  check(item && Object.hasOwn(baseItems, item.baseId), 'unknownBase', field);
  const def = baseItems[item.baseId];
  check(def.slot === slot, 'ineligibleSlot', field);
  const weapon = slot === 'weapon';
  const exclusive = weapon && !commonWeapons.includes(item.baseId);
  if (exclusive) check(exclusiveWeapons[heroId] === item.baseId, 'ineligibleWeapon', field);
  const { grade, itemLevel, enhancement } = item;
  check(Number.isInteger(grade) && grade >= 1 && grade <= 8, 'invalidGrade', field);
  if (exclusive) check(grade >= 4, 'invalidGrade', field);
  check(levels.includes(itemLevel) && itemLevel <= level, 'ineligibleLevel', field);
  check(Number.isInteger(enhancement) && enhancement >= 0 && enhancement <= 15, 'invalidEnhancement', field);
  const step = levels.indexOf(itemLevel);
  const factor = gradeFactors[grade - 1] * (1 + enhancement * 0.02);
  for (const [stat, budget, share] of def.stats) {
    let value = share;
    if (budget) {
      value = budgets[budget] * 1.3 ** (step - 3) * share * factor;
      if (weapon && budget === 'atk') value *= step === 0 ? 0.5 : 0.7;
      value = Math.floor(value + 0.0001);
    }
    if (stat === 'atk_speed_pct') add(state.mods, 'atk_speed', 0, value);
    else if (stat === 'atk') {
      add(state.mods, 'phys_atk', value, 0);
      add(state.mods, 'mag_atk', value, 0);
    } else add(state.mods, stat, value, 0);
  }
  const lines = list(item.lines, field + '.lines');
  const lineBounds = [[0, 0], [1, 2], [1, 3], [2, 4], [3, 5], [4, 6], [6, 6], [7, 7]][grade - 1];
  check(lines.length >= lineBounds[0] && lines.length <= lineBounds[1], 'incompleteOrInvalidLines', field);
  const seen = new Set();
  for (const line of lines) {
    applyLine(state.mods, line, 1 + 0.05 * Math.floor(enhancement / 5), slot, field + '.lines');
    const group = itemAffixes[line.affixId].group || line.affixId;
    check(!seen.has(group), 'duplicateLine', field);
    seen.add(group);
  }
  check(item.setId === null || Object.hasOwn(sets, item.setId), 'unknownSet', field + '.setId');
  if (item.setId) {
    check(!weapon && grade >= 3, 'invalidSet', field);
    state.counts[item.setId] = (state.counts[item.setId] ?? 0) + 1;
  }
  check(item.uniqueId === null || Object.hasOwn(uniqueEffects, item.uniqueId), 'unknownUnique', field + '.uniqueId');
  if (item.uniqueId) {
    const u = uniqueEffects[item.uniqueId];
    check(grade >= 4 && (u.base === item.baseId || u.slot === slot || (u.common && commonWeapons.includes(item.baseId))),
      'ineligibleUnique', field);
    state.uniques[item.uniqueId] = Math.max(state.uniques[item.uniqueId] ?? 0, grade);
  }
  const engravings = list(item.engravings, field + '.engravings');
  check(engravings.length <= (weapon && grade >= 4 ? (grade === 8 ? 2 : 1) : 0), 'invalidEngravings', field);
  const occupied = new Set([item.uniqueId]);
  for (const e of engravings) {
    check(e && Object.hasOwn(uniqueEffects, e.id) && uniqueEffects[e.id].base &&
      (!exclusive || uniqueEffects[e.id].base === item.baseId) && !occupied.has(e.id) &&
      Number.isInteger(e.grade) && e.grade >= 5 && e.grade <= 7, 'invalidEngraving', field);
    occupied.add(e.id);
    if (uniqueEffects[e.id].base === exclusiveWeapons[heroId]) {
      state.uniques[e.id] = Math.max(state.uniques[e.id] ?? 0, e.grade);
    }
  }
  const seals = list(item.seals, field + '.seals');
  check(seals.length <= (weapon ? 0 : grade === 8 ? 2 : 1), 'invalidSeals', field);
  for (const seal of seals) {
    check(seal && Object.hasOwn(sealBonuses, seal.id) && Number.isInteger(seal.step) &&
      seal.step >= 0 && seal.step < 8, 'invalidSeal', field);
    (state.sealTiers[seal.id] ??= []).push(seal.step);
    if (seal.line !== null) applyLine(state.mods, seal.line, 1, null, field + '.seals.line');
  }
}

function applySets(state) {
  if (state.counts.set_dune >= 2) add(state.mods, 'crit_chance', 0.05, 0);
  if (state.counts.set_elder >= 2) add(state.mods, 'max_hp', 0, 0.08);
  const conditionalEffects = [];
  for (const [id, count] of Object.entries(state.counts)) {
    if (count >= 4) conditionalEffects.push({ kind: 'set4', id, description: sets[id].p4 });
  }
  for (const [id, tiers] of Object.entries(state.sealTiers)) {
    tiers.sort((a, b) => b - a);
    const seal = sealBonuses[id];
    if (tiers.length >= 2) {
      const value = seal.v2[tiers[1]] * seal.scale2;
      for (const [stat, mode] of seal.stat2) add(state.mods, stat, mode === 'flat' ? value : 0, mode === 'pct' ? value : 0);
    }
    if (tiers.length >= 4) conditionalEffects.push({ kind: 'seal4', id, step: tiers[3], description: seal.p4 });
  }
  for (const [id, grade] of Object.entries(state.uniques)) {
    conditionalEffects.push({ kind: 'unique', id, grade, name: uniqueEffects[id].name });
  }
  return conditionalEffects;
}

function offense(base, mods, hero) {
  const mod = (key, initial) => (initial + (mods.get(key)?.flat ?? 0)) * (1 + (mods.get(key)?.pct ?? 0));
  const round = v => Math.sign(v) * Math.round(Math.abs(v));
  const primary = key => round(mod(key, base[key]));
  const str = primary('strength'), agi = primary('agility'), luk = primary('luck');
  const int = primary('intelligence'), itu = primary('intuition'), vit = primary('vitality');
  const speedCap = base.base_atk_speed * Math.max(3, mod('atk_speed_cap', 3));
  const speedAgi = round(mod('agility', base.agility - base.innate_agility));
  const invested = n => 1 + Math.floor(Math.max(0, n) / 10) * 0.01;
  const mp = mod('max_mp', base.base_mp + int * 2);
  const stats = {
    phys_atk: mod('phys_atk', base.base_phys_atk + str * 2.5 + agi + luk + itu) * invested(base.invested_strength),
    mag_atk: mod('mag_atk', base.base_mag_atk + int * 2.5 + itu + luk) * invested(base.invested_intelligence),
    crit_chance: Math.min(1, mod('crit_chance', base.base_crit_chance + luk * 0.0015)),
    crit_mult: mod('crit_mult', base.base_crit_mult + luk * 0.003),
    atk_speed: Math.min(speedCap, mod('atk_speed', base.base_atk_speed * (1 + speedAgi * 0.005))),
    speed_cap: speedCap,
    aspect_out: base.base_aspect_out + (mods.get('asp_dmg_' + hero.aspect)?.flat ?? 0) + (mods.get('asp_dmg_all')?.flat ?? 0),
    boss_dmg: mod('boss_dmg', 0), elite_dmg: mod('elite_dmg', 0), normal_dmg: mod('normal_dmg', 0),
    dmg_amp: mod('dmg_amp', 0), cdr: Math.max(0, Math.min(0.75, mod('cdr', base.base_cdr + itu * 0.001))),
    max_hp: mod('max_hp', base.base_hp + str * 3 + vit * 10) + (base.blood_mage ? mp : 0),
    max_mp: base.blood_mage ? 0 : mp,
  };
  check(Object.values(stats).every(Number.isFinite), 'invalidStat', 'base');
  return stats;
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  }
  return value;
}

function buildSide(input, items, hero) {
  const state = { mods: new Map(), uniques: {}, counts: {}, sealTiers: {} };
  for (const row of list(input.otherModifiers, 'otherModifiers')) {
    check(row && typeof row.stat === 'string' && row.stat.length > 0, 'invalidModifier', 'otherModifiers');
    add(state.mods, row.stat, number(row.flat, row.stat), number(row.pct, row.stat));
  }
  for (const slot of slots) {
    check(Object.hasOwn(items, slot), 'slotNotRecorded', 'equipped.' + slot);
    if (items[slot] !== null) equipItem(state, items[slot], slot, hero.id, input.level);
  }
  const effects = applySets(state);
  const stateKey = JSON.stringify(canonical([hero.id, input.level, input.base, input.otherModifiers, items]));
  return { stateKey, stats: offense(input.base, state.mods, hero), effects,
    modifiers: Object.fromEntries(state.mods), setCounts: state.counts, sealTiers: state.sealTiers };
}

// equipped[slot] 자체가 A다. B 쪽도 원본 기초값과 다른 다섯 부위부터 다시 조립한다.
export function rebuildEquipmentSwap(input = {}) {
  try {
    const hero = heroes.find(row => row.id === input.heroId);
    check(hero && Number.isInteger(input.level) && input.level >= 1 && input.level <= 99, 'missingOrInvalid', 'heroId/level');
    check(slots.includes(input.slot), 'missingOrInvalid', 'slot');
    check(input.equipped?.[input.slot], 'equippedItemRequired', 'equipped.' + input.slot);
    check(input.candidate, 'candidateRequired', 'candidate');
    if (input.base == null) {
      const native = heroBases[hero.id];
      const base = { ...native, innate_agility: native.agility };
      for (const stat of ['strength', 'intelligence', 'agility', 'vitality', 'luck', 'intuition']) {
        const points = input.allocated?.[stat];
        check(Number.isSafeInteger(points) && points >= 0, 'allocationRequired', 'allocated.' + stat);
        base[stat] += points;
      }
      base.invested_strength = input.allocated.strength;
      base.invested_intelligence = input.allocated.intelligence;
      input = { ...input, base };
    }
    for (const key of baseFields) number(input.base?.[key], 'base.' + key);
    check(typeof input.base.blood_mage === 'boolean', 'missingOrInvalid', 'base.blood_mage');
    const before = buildSide(input, input.equipped, hero);
    const after = buildSide(input, { ...input.equipped, [input.slot]: input.candidate }, hero);
    return { status: 'ready', heroId: hero.id, level: input.level, slot: input.slot, before, after, issues: [] };
  } catch (e) {
    if (!(e instanceof InputIssue)) throw e;
    const ineligible = ['ineligibleSlot', 'ineligibleWeapon', 'ineligibleLevel', 'ineligibleUnique', 'duplicateLine'];
    const status = ineligible.includes(e.code) ? 'ineligible' : 'inputRequired';
    return { status, before: null, after: null, issues: [{ field: e.field, code: e.code }] };
  }
}
