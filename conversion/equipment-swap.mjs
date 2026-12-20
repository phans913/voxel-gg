import { heroes } from './obt-catalog.mjs';
import { baseItems, exclusiveWeapons, heroBases, itemAffixes, sets, sealBonuses, riftSeals, seal4Mult, uniqueEffects, levels, grades, budgets, exclusiveAttackBonus, ampTierLevels, gradeScale } from './obt-equipment.mjs';

export const slots = ['weapon', 'helmet', 'armor', 'gloves', 'boots', 'accessory'];
const primaryFields = ['strength', 'intelligence', 'agility', 'vitality', 'luck', 'intuition'];
const commonWeapons = ['common_phys', 'common_mag'];
export const baseFields = [
  'strength', 'agility', 'luck', 'intuition', 'intelligence', 'vitality', 'innate_agility',
  'invested_strength', 'invested_intelligence', 'base_phys_atk', 'base_mag_atk',
  'base_atk_speed', 'base_crit_chance', 'base_crit_mult', 'base_aspect_out',
  'base_hp', 'base_mp', 'base_cdr', 'base_defense', 'base_mres', 'base_dmg_red_cap', 'invested_vitality',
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
  const factor = grades[grade - 1].mult * (1 + enhancement * 0.02);
  for (const [stat, budget, share] of def.stats) {
    let value = share;
    if (budget) {
      value = budgets[budget] * 1.3 ** (step - 3) * share * factor;
      if (weapon && budget === 'atk') {
        value *= step === 0 ? 0.5 : 0.7;
        if (exclusive) value *= 1 + (exclusiveAttackBonus[grade] ?? 0);
      }
      value = Math.floor(value + 0.0001);
    }
    if (stat === 'atk_speed_pct') add(state.mods, 'atk_speed', 0, value);
    else if (stat === 'max_hp_pct') add(state.mods, 'max_hp', 0, value);
    else if (stat === 'defense_pct') add(state.mods, 'defense', 0, value);
    else if (stat === 'atk') {
      add(state.mods, 'phys_atk', value, 0);
      add(state.mods, 'mag_atk', value, 0);
    } else add(state.mods, stat, value, 0);
  }
  const lines = list(item.lines, field + '.lines');
  const lineBounds = grades[grade - 1].affixes;
  check(lines.length >= lineBounds[0] && lines.length <= lineBounds[1], 'incompleteOrInvalidLines', field);
  const seen = new Set();
  for (const line of lines) {
    const factor = 1 + 0.05 * Math.floor(enhancement / 5);
    applyLine(state.mods, line, factor, slot, field + '.lines');
    const [min,max] = itemAffixes[line.affixId].ranges[itemLevel];
    const raw = line.amountKind === 'roll' ? line.amount : line.amount / factor;
    // Display-rounded effective values carry the game's tooltip precision.
    const tolerance = line.amountKind === 'roll' ? 1e-7 : (itemAffixes[line.affixId].fmt === 'flat' ? .5 : .05) / factor;
    check(raw >= min - tolerance - 1e-7 && raw <= max + tolerance + 1e-7, 'invalidAmount', field + '.lines');
    const group = itemAffixes[line.affixId].group || line.affixId;
    check(!seen.has(group), 'duplicateLine', field);
    seen.add(group);
  }
  const uniqueDef = item.uniqueId ? uniqueEffects[item.uniqueId] : null;
  check(item.uniqueId === null || Object.hasOwn(uniqueEffects, item.uniqueId), 'unknownUnique', field + '.uniqueId');
  const resolvedSetId = (!weapon && grade >= 3 && uniqueDef?.family && uniqueDef.slot === slot)
    ? uniqueDef.family
    : (item.setId && Object.hasOwn(sets, item.setId) ? item.setId : null);
  check(item.setId === null || item.setId === undefined || Object.hasOwn(sets, item.setId), 'unknownSet', field + '.setId');
  if (resolvedSetId) {
    check(!weapon && grade >= 3, 'invalidSet', field);
    state.counts[resolvedSetId] = (state.counts[resolvedSetId] ?? 0) + 1;
  }
  if (item.uniqueId) {
    const u = uniqueDef;
    const minGrade = (!weapon && u.family) ? 3 : 4;
    check(grade >= minGrade && (u.base === item.baseId || u.slot === slot || (u.common && commonWeapons.includes(item.baseId))),
      'ineligibleUnique', field);
    takeUnique(state, item.uniqueId, grade, 0);
  }
  const engravings = list(item.engravings, field + '.engravings');
  check(engravings.length <= (weapon && grade >= 4 ? (grade === 8 ? 2 : 1) : 0), 'invalidEngravings', field);
  const occupied = new Set([item.uniqueId]);
  for (const e of engravings) {
    check(e && Object.hasOwn(uniqueEffects, e.id) && uniqueEffects[e.id].base &&
      (!exclusive || uniqueEffects[e.id].base === item.baseId) && !occupied.has(e.id) &&
      Number.isInteger(e.grade) && e.grade >= 5 && e.grade <= 7, 'invalidEngraving', field);
    occupied.add(e.id);
    const awaken = e.awaken;
    check(Number.isInteger(awaken) && awaken >= 0 && awaken <= 5 && Object.hasOwn(e, 'amplification'),
      'engravingGrowthRequired', field + '.engravings');
    if (e.amplification !== null) {
      const a = e.amplification, def = itemAffixes[a?.affixId];
      const bounds = def?.ranges[ampTierLevels[e.grade - 3]];
      check(bounds && a.amountKind === 'effective' && Number.isFinite(a.amount) &&
        a.amount >= bounds[0] - 1e-7 && a.amount <= bounds[1] + 1e-7 &&
        (def.fmt !== 'flat' || Number.isInteger(a.amount)), 'invalidAmplification', field + '.engravings');
    }
    if (uniqueEffects[e.id].base === exclusiveWeapons[heroId]) {
      takeUnique(state, e.id, e.grade, awaken);
      const tier = e.grade - 5;
      state.engravingFinalPct += 5 * tier + (tier + 1) * awaken;
      if (e.amplification) applyLine(state.mods, e.amplification, 1, null, field + '.engravings');
    }
  }
  const seals = list(item.seals, field + '.seals');
  check(seals.length <= (weapon ? 0 : grade === 8 ? 2 : 1), 'invalidSeals', field);
  for (const seal of seals) {
    const validSeal = Object.hasOwn(sealBonuses, seal?.id) || Object.hasOwn(riftSeals, seal?.id);
    check(seal && validSeal && Number.isInteger(seal.step) &&
      seal.step >= 0 && seal.step < 8, 'invalidSeal', field);
    (state.sealTiers[seal.id] ??= []).push(seal.step);
    if (seal.line !== null) applyLine(state.mods, seal.line, 1, null, field + '.seals.line');
  }
}

function takeUnique(state, id, grade, awaken) {
  const previous = state.uniques[id];
  if (!previous || grade > previous.grade || (grade === previous.grade && awaken > previous.awaken))
    state.uniques[id] = { grade, awaken };
}

// ItemFx.value_of. The field g2, for example, has its own awakening rule aw2.
export function uniqueValue(id, grade, awaken = 0, key = 'g') {
  const d = uniqueEffects[id];
  const minGrade = d?.family ? 3 : 4;
  if (!d || !Number.isInteger(grade) || grade < minGrade || grade > 8 ||
      !Number.isInteger(awaken) || awaken < 0 || awaken > 5) return null;
  if (Array.isArray(d[key])) {
    const base = d[key][Math.max(0, Math.min(grade - 4, d[key].length - 1))];
    const rule = d['aw' + key.replace(/^g/, '')] ?? (key === 'g' ? 'scale' : 'none');
    const factor = 1 + .05 * awaken;
    return rule === 'scale' ? base * factor : rule === 'inv' ? base / factor : base;
  }
  if (key !== 'g') return 0;
  if (grade <= 4 && d.legendary !== undefined) return d.legendary;
  if (d.mythic !== undefined) return d.v + (d.mythic - d.v) * (gradeScale[grade] - 1);
  const value = (d.v ?? 0) * (d.gs === 'half' ? 1 + (gradeScale[grade] - 1) / 2 : gradeScale[grade]);
  return d.int ? Math.round(value) : value;
}

function applySets(state) {
  // v1.16.0 ItemFx.set_stat_mods (items/item_fx.gd:740-748)
  if (state.counts.set_elder >= 2) {
    add(state.mods, 'heal_power', 0.06, 0);
    add(state.mods, 'shield_taken', 0.06, 0);
  }
  if (state.counts.set_dune >= 2) add(state.mods, 'move_speed', 0, 0.08);
  const conditionalEffects = [];
  for (const [id, count] of Object.entries(state.counts)) {
    const def = sets[id];
    if (!def) continue;
    for (const step of [2, 3, 5]) {
      const desc = def['p' + step];
      if (count >= step && desc) {
        conditionalEffects.push({ kind: `set${step}`, id, step, name: def.name, description: desc });
      }
    }
  }
  for (const [id, tiers] of Object.entries(state.sealTiers)) {
    tiers.sort((a, b) => b - a);
    if (Object.hasOwn(riftSeals, id)) {
      const rs = riftSeals[id];
      if (tiers.length >= 2) {
        const val = (tiers.length >= 4 ? Math.max(rs.v2, rs.v4) : rs.v2) / 100;
        add(state.mods, rs.stat, val, 0);
      }
      continue;
    }
    const seal = sealBonuses[id];
    if (tiers.length >= 2 && seal) {
      const baseV = seal.v2[tiers[1]];
      const rawV = tiers.length >= 4 ? Math.max(baseV, seal.v2[tiers[3]] * (seal4Mult ?? 1.5)) : baseV;
      const value = rawV * seal.scale2;
      for (const [stat, mode] of seal.stat2) add(state.mods, stat, mode === 'flat' ? value : 0, mode === 'pct' ? value : 0);
    }
  }
  for (const [id, source] of Object.entries(state.uniques)) {
    conditionalEffects.push({ kind: 'unique', id, ...source, value: uniqueValue(id, source.grade, source.awaken), name: uniqueEffects[id].name });
  }
  return conditionalEffects;
}

function offense(base, mods, hero) {
  const mod = (key, initial) => (initial + (mods.get(key)?.flat ?? 0)) * (1 + (mods.get(key)?.pct ?? 0));
  const round = v => Math.sign(v) * Math.round(Math.abs(v));
  const primaryFactor = mod('all_primary', 1);
  const primary = key => round(mod(key, base[key]) * primaryFactor);
  const str = primary('strength'), agi = primary('agility'), luk = primary('luck');
  const int = primary('intelligence'), itu = primary('intuition'), vit = primary('vitality');
  const speedCap = base.base_atk_speed * Math.max(3, mod('atk_speed_cap', 3));
  const speedAgi = round(mod('agility', base.agility - base.innate_agility) * primaryFactor + base.innate_agility * (primaryFactor - 1));
  const invested = n => 1 + Math.floor(Math.max(0, n) / 10) * 0.01;
  const rawMp = mod('max_mp', base.base_mp + int * 2);
  const mp = base.fury ? 100 : base.manaless ? 0 : rawMp;
  const rawCrit = mod('crit_chance', base.base_crit_chance + luk * 0.0015);
  const cdr = Math.max(0, Math.min(.75, mod('cdr', base.base_cdr + itu * .001)));
  const defense = mod('defense', base.base_defense + vit * 1.0);
  const magAtk = mod('mag_atk', base.base_mag_atk + int * 2.5 + itu + luk) * invested(base.invested_intelligence) * (base.cdr_to_mag ? 1 + cdr : 1);
  const magToPhys = mod('mag_to_phys', base.base_mag_to_phys ?? 0);
  const defToPhys = mod('def_to_phys', base.base_def_to_phys ?? 0);
  const physAtk = mod('phys_atk', base.base_phys_atk + str * 2.5 + agi + luk + itu) * invested(base.invested_strength)
    + (magToPhys !== 0 ? magAtk * magToPhys : 0)
    + (defToPhys !== 0 ? defense * defToPhys : 0);
  const stats = {
    phys_atk: physAtk,
    mag_atk: magAtk,
    mag_to_phys: magToPhys,
    def_to_phys: defToPhys,
    armor_pen: Math.max(0, Math.min(0.9, mod('armor_pen', base.base_armor_pen ?? 0))),
    basic_mag_add: mod('basic_mag_add', 0),
    basic_dmg: mod('basic_dmg', 0),
    skill_dmg: mod('skill_dmg', 0),
    defense,
    crit_chance: Math.min(1, rawCrit),
    crit_mult: mod('crit_mult', base.base_crit_mult + luk * 0.003) + Math.max(0, rawCrit - 1) * mod('crit_overflow', 0),
    atk_speed: Math.min(speedCap, mod('atk_speed', base.base_atk_speed * (1 + speedAgi * 0.005))),
    speed_cap: speedCap,
    aspect_out: base.base_aspect_out + (mods.get('asp_dmg_' + hero.aspect)?.flat ?? 0) + (mods.get('asp_dmg_all')?.flat ?? 0),
    boss_dmg: mod('boss_dmg', 0), elite_dmg: mod('elite_dmg', 0), normal_dmg: mod('normal_dmg', 0),
    dmg_amp: mod('dmg_amp', 0), cdr: base.cdr_to_mag ? 0 : cdr, converted_cdr: base.cdr_to_mag ? cdr : 0,
    strength: str, intelligence: int, agility: agi, vitality: vit, luck: luk, intuition: itu,
    mres: mod('mres', base.base_mres + vit * .5 + itu * .5),
    dmg_red: Math.max(0, Math.min(Math.max(0, Math.min(.9,base.base_dmg_red_cap)), mod('dmg_red', .01 * Math.floor(base.invested_vitality / 10)))) - mod('dmg_red_shred',0),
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
  const state = { mods: new Map(), uniques: {}, counts: {}, sealTiers: {}, engravingFinalPct: 0 };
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
  return { stateKey, stats: offense(input.base, state.mods, hero), effects, engravingFinalPct: state.engravingFinalPct,
    modifiers: Object.fromEntries(state.mods), setCounts: state.counts, sealTiers: state.sealTiers };
}

function withBase(input, hero) {
  if (input.base == null) {
    const native = heroBases[hero.id];
    const base = { ...native, innate_agility: native.agility };
    for (const stat of primaryFields) {
      const points = input.allocated?.[stat];
      check(Number.isSafeInteger(points) && points >= 0 && points <= 200, 'allocationRequired', 'allocated.' + stat);
      base[stat] += points;
    }
    base.invested_strength = input.allocated.strength;
    base.invested_intelligence = input.allocated.intelligence;
    base.invested_vitality = input.allocated.vitality;
    check(primaryFields.reduce((sum, k) => sum + input.allocated[k], 0) <= (input.level - 1) * 5,
      'allocationOverBudget', 'allocated');
    input = { ...input, base };
  }
  for (const key of baseFields) number(input.base?.[key], 'base.' + key);
  for (const flag of ['blood_mage','fury','manaless','cdr_to_mag'])
    check(typeof input.base[flag] === 'boolean', 'missingOrInvalid', 'base.' + flag);
  return input;
}

export function investmentSnapshot(input = {}) {
  try {
    const hero = heroes.find(h => h.id === input.heroId);
    check(hero && Number.isInteger(input.level) && input.level >= 1 && input.level <= 99, 'missingOrInvalid', 'heroId/level');
    check(input.equipped && typeof input.equipped === 'object', 'equipmentRequired', 'equipped');
    const state = buildSide(withBase(input, hero), input.equipped, hero);
    return { status: 'ready', heroId: hero.id, level: input.level, ...state, issues: [] };
  } catch (e) {
    if (!(e instanceof InputIssue)) throw e;
    return { status: 'inputRequired', stats: null, issues: [{field: e.field, code: e.code}] };
  }
}

// equipped[slot] 자체가 A다. B 쪽도 원본 기초값과 다른 다섯 부위부터 다시 조립한다.
export function rebuildEquipmentSwap(input = {}) {
  try {
    const hero = heroes.find(row => row.id === input.heroId);
    check(hero && Number.isInteger(input.level) && input.level >= 1 && input.level <= 99, 'missingOrInvalid', 'heroId/level');
    check(slots.includes(input.slot), 'missingOrInvalid', 'slot');
    check(input.equipped?.[input.slot], 'equippedItemRequired', 'equipped.' + input.slot);
    check(input.candidate, 'candidateRequired', 'candidate');
    input = withBase(input, hero);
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
