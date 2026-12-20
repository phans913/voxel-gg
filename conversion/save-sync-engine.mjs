/**
 * 복셀피아(소숏농 RPG) OBT v1.14.0 (release 109 / P101~P109)
 * 브라우저 전용(무서버) save.json 파서 · 실제 스탯 합산 · 6대 스탯 효율(실전 공격속도·하이브리드·방어→물공·방관 포함) · 가방/창고 강화·재련 업그레이드 추천 엔진
 *
 * 근거 원문 (Voxelpia_OBT_v1.11.1_r101/client/releases/106-ea9c877f5a3d42769346c8e18ca6eb99):
 * - scripts/items/item.gdc, item_db.gdc, forge.gdc, item_fx.gdc, useal_awaken.gdc
 * - scripts/combat/stat_block.gdc (P106 mag_to_phys / basic_mag_add), damage_calc.gdc (P106 혼합 피해 / heretic), aspect.gdc
 * - scripts/character/rene_combat.gdc (P106 여신의 가호 / 이단 표식)
 * - scripts/core/game_state.gdc (P106 35인), meta.gdc
 * - scripts/progression/character_progress.gdc, rift_growth.gdc, passive_data.gdc
 * - scripts/gacha/gacha_state.gdc, album_defs.gdc (P106 110종)
 * - scripts/raid/wb_const.gdc, scripts/run/allout_def.gdc
 *
 * 보안/개인정보 원칙:
 * - 완전히 읽기 전용이며, 브라우저 로컬 메모리에서만 동작한다.
 * - `sig`, `online.slot_uid`, `online.profile_id`, `online.audit_*` 및 `online_credential.dat` 등 민감 필드는 절대 읽거나 보관·생성하지 않는다.
 */

import { heroes, affixes as catalogAffixes } from './obt-catalog.mjs';
import {
  baseItems,
  exclusiveWeapons,
  heroBases,
  itemAffixes,
  sets,
  armorSetSlots,
  armorSetSteps,
  armorLegacyMap,
  armorScrollPrice,
  sealBonuses,
  riftSeals,
  riftSealNames,
  seal4Mult,
  uniqueEffects,
  levels,
  grades,
  budgets,
  exclusiveAttackBonus,
  ampTierLevels,
} from './obt-equipment.mjs';
import { slots, uniqueValue } from './equipment-swap.mjs';
import {
  EXCLUSIVE_WEAPON_UNIQUE_IMPACTS,
  WEAPON_UNIQUE_IMPACTS_META,
  computeExclusiveUniqueImpact,
} from './weapon-unique-impacts.mjs';

export {
  EXCLUSIVE_WEAPON_UNIQUE_IMPACTS,
  WEAPON_UNIQUE_IMPACTS_META,
  computeExclusiveUniqueImpact,
};

export const ENGINE_VERSION = '1.8.0-r111';
export const ARMOR_SET_SLOTS = Object.freeze(Array.isArray(armorSetSlots) && armorSetSlots.length === 5
  ? [...armorSetSlots]
  : ['helmet', 'armor', 'gloves', 'boots', 'accessory']);
export const ARMOR_SET_STEPS = Object.freeze(Array.isArray(armorSetSteps) && armorSetSteps.length
  ? [...armorSetSteps]
  : [2, 3, 5]);
export const ARMOR_SET_IDS = Object.freeze(Object.keys(sets));
export const ARMOR_SCROLL_PRICE = Number.isFinite(Number(armorScrollPrice)) ? Number(armorScrollPrice) : 50;
export const ARMOR_PARTY_LIMIT = 0.08;
export const ARMOR_SET_MIN_GRADE = 3;
export const ARMOR_SCROLL_MIN_GRADE = 4;

export function getArmorFamilyForUnique(uid) {
  if (!uid) return null;
  const d = uniqueEffects[uid];
  if (!d || !d.family || !Object.hasOwn(sets, d.family)) return null;
  return d.family;
}

export function getArmorUniqueForFamilySlot(familyId, slot) {
  const idx = ARMOR_SET_SLOTS.indexOf(slot);
  if (idx < 0 || !familyId || !Object.hasOwn(sets, familyId)) return null;
  return sets[familyId]?.ids?.[idx] ?? null;
}

export function getLegacyArmorUniqueId(legacySetId, slot) {
  const idx = ARMOR_SET_SLOTS.indexOf(slot);
  if (idx < 0 || !legacySetId || !armorLegacyMap || !Object.hasOwn(armorLegacyMap, legacySetId)) return null;
  const mappedFamily = armorLegacyMap[legacySetId]?.[idx];
  return mappedFamily ? getArmorUniqueForFamilySlot(mappedFamily, slot) : null;
}

function fmtArmorNum(x) {
  const s = Number(x || 0).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return s || '0';
}

/**
 * v1.16.0 (r111) 방어구 고유 효과 등급별 수치 조회 (items/item_fx.gd:325-338)
 * - g/g2/g3 배열 인덱스: grade 3/4 -> idx 0, grade 5 -> idx 1, grade 6 -> idx 2, grade 7/8 -> idx 3
 */
export function getArmorUniqueValues(uid, grade = 4) {
  const d = uid ? uniqueEffects[uid] : null;
  if (!d || !Array.isArray(d.g)) {
    return { v1: 0, v2: 0, v3: 0, idx: 0, desc: d?.desc ?? '' };
  }
  const gInt = Math.trunc(Number(grade) || 4);
  const idx = Math.max(0, Math.min(gInt - 4, d.g.length - 1));
  const v1 = Number(d.g[idx] ?? 0);
  const v2 = Array.isArray(d.g2) ? Number(d.g2[Math.min(idx, d.g2.length - 1)] ?? 0) : 0;
  const v3 = Array.isArray(d.g3) ? Number(d.g3[Math.min(idx, d.g3.length - 1)] ?? 0) : 0;
  const desc = String(d.desc ?? '')
    .replaceAll('{v1}', fmtArmorNum(v1))
    .replaceAll('{v2}', fmtArmorNum(v2))
    .replaceAll('{v3}', fmtArmorNum(v3))
    .replaceAll('{v}', fmtArmorNum(v1));
  return { v1, v2, v3, idx, desc };
}
export const LIFESTEAL_AFFIX_ID = 'lifesteal';
export const LIFESTEAL_ELIGIBLE_SLOTS = Object.freeze(['weapon', 'armor', 'gloves', 'accessory']);

export function countItemLifestealLines(item) {
  if (!item || !Array.isArray(item.lines)) return 0;
  let cnt = 0;
  for (const l of item.lines) {
    if (l?.affixId === LIFESTEAL_AFFIX_ID) cnt += 1;
  }
  return cnt;
}

export function countLoadoutLifestealLines(equippedMap) {
  if (!equippedMap || typeof equippedMap !== 'object') return 0;
  let cnt = 0;
  for (const slot of LIFESTEAL_ELIGIBLE_SLOTS) {
    cnt += countItemLifestealLines(equippedMap[slot]);
  }
  return cnt;
}
export const COMMON_WEAPON_UNIQUE_IDS = Object.freeze([
  'u_cw_giant',
  'u_cw_reson',
  'u_cw_frost',
  'u_cw_flurry',
  'u_cw_bleed',
  'u_cw_momentum',
  'u_cw_reflux',
  'u_cw_ward',
]);
const COMMON_WEAPON_UNIQUE_SET = new Set(COMMON_WEAPON_UNIQUE_IDS);
export const RECOMMENDED_SAVE_PATH = '%APPDATA%\\Voxelpia';
export const ENH_MAX = 15;
export const ENH_FIXED_STEP = 0.02;
export const ENH_AFFIX_STEP = 0.05;
export const CRIT_CHANCE_CAP = 1.0;
export const CDR_CAP = 0.75;
export const ATK_SPEED_CAP_MULT = 3.0;
export const AFFIX_VERSION = 2;

const PRIMARY_STATS = ['strength', 'intelligence', 'agility', 'vitality', 'luck', 'intuition'];
const COMMON_WEAPONS = ['common_phys', 'common_mag'];
const SET_SLOTS = ['helmet', 'armor', 'gloves', 'boots', 'accessory'];
const TIER_FIRST_STEP = [1, 30, 50, 70, 90];
const TIER_MULT = [1.0, 1.41, 2.0, 2.83, 4.0];
const TIER_TOP_STEP = [20, 40, 60, 80, 99];
const OLD_REACH = new Set(['skill_reach', 'basic_reach']);

const HERO_MAP = new Map(heroes.map(h => [h.id, h]));

// raid/wb_const.gdc:34-37
const WB_OLD_TO_NEW = {
  vargon: 'wb_vargon',
  zeras: 'wb_vargon',
  gromtal: 'wb_zephyr',
  oneira: 'wb_aurel',
  mireroot: 'wb_valkar',
  jeokho: 'wb_pyrion',
};
const SEAL_ILVL = [40, 60, 80];
const SEAL_AFFIX_TIER = [1, 2, 2, 3, 3, 4, 4, 5];

// items/item_db.gdc:452-467 (v1 -> v2 affix migration)
const AFFIX_V1 = {
  phys_pct: [[0.065, 0.125], [0.088, 0.169], [0.111, 0.213], [0.133, 0.256], [0.156, 0.3]],
  mag_pct: [[0.065, 0.113], [0.088, 0.16], [0.111, 0.207], [0.133, 0.253], [0.156, 0.3]],
  atk_speed: [[0.038, 0.065], [0.05358, 0.09165], [0.076, 0.13], [0.10754, 0.18395], [0.152, 0.26]],
  crit_chance: [[0.027, 0.049], [0.03807, 0.06909], [0.054, 0.098], [0.07641, 0.13867], [0.108, 0.196]],
  crit_dmg: [[0.05, 0.1], [0.088, 0.175], [0.125, 0.25], [0.163, 0.325], [0.2, 0.4]],
  boss_dmg: [[0.04, 0.1], [0.0564, 0.141], [0.08, 0.2], [0.1132, 0.283], [0.16, 0.4]],
  elite_dmg: [[0.04, 0.1], [0.0564, 0.141], [0.08, 0.2], [0.1132, 0.283], [0.16, 0.4]],
  normal_dmg: [[0.04, 0.1], [0.0564, 0.141], [0.08, 0.2], [0.1132, 0.283], [0.16, 0.4]],
  cdr: [[0.01, 0.05], [0.033, 0.075], [0.055, 0.1], [0.078, 0.125], [0.1, 0.15]],
  skill_area_phys: [[5, 10], [8, 14], [10, 18], [13, 21], [15, 25]],
  skill_area_mag: [[5, 10], [8, 14], [10, 18], [13, 21], [15, 25]],
  reach: [[5, 10], [8, 14], [10, 18], [13, 21], [15, 25]],
  gold_bonus: [[0.05, 0.12], [0.05, 0.12], [0.05, 0.12], [0.05, 0.12], [0.05, 0.12]],
  drop: [[0.03, 0.08], [0.03, 0.08], [0.03, 0.08], [0.03, 0.08], [0.03, 0.08]],
};
const AFFIX_SNAP = 0.000501;

// items/forge.gdc:15-28
export const FORGE_COSTS = Object.freeze({
  ENH_MAT: [
    ['dust', 2], ['dust', 4], ['dust', 6], ['dust', 8], ['dust', 10],
    ['crystal', 1], ['crystal', 2], ['crystal', 3], ['crystal', 4], ['crystal', 5],
    ['core', 1], ['core', 1], ['core', 2], ['core', 2], ['core', 3],
  ],
  ENH_W: [2, 3, 4, 5, 6, 10, 12, 14, 16, 18, 28, 32, 36, 40, 44],
  ENH_UNIT: [45, 300, 1100, 3750, 7500],
  ENH_GRADE: [0.5, 0.6, 0.75, 1.0, 1.3, 1.6, 2.0],
  REFORGE_GOLD: [300, 2000, 6000, 15000, 30000],
  REFORGE_CRYSTAL: 2,
  RESET_COST: [[150, 3], [1000, 6], [3000, 12], [8000, 24], [15000, 40]],
});

// core/meta.gdc:875-931 (석상/성장 노드)
const STATUE_NODES = [
  ['atk1', 'atk', 0.005, 20, 1],
  ['atk_crit1', 'crit_dmg', 0.05, 1, 4],
  ['atk_boss1', 'boss_dmg', 0.04, 1, 4],
  ['atk2', 'atk', 0.005, 20, 1],
  ['atk_eye', 'crit', 0.005, 10, 1],
  ['atk_cdr', 'cdr', 0.005, 10, 1],
  ['atk_crit2', 'crit_dmg', 0.01, 15, 1],
  ['atk_boss2', 'boss_dmg', 0.06, 1, 6],
  ['hp1', 'hp', 0.005, 20, 1],
  ['comrade', 'comrade', 1.0, 3, 4],
  ['second_wind', 'second_wind', 1.0, 1, 12],
  ['hp2', 'hp', 0.005, 20, 1],
  ['armor', 'def', 0.01, 10, 1],
  ['ward', 'mres', 0.01, 10, 1],
  ['brace', 'dmg_red', 0.03, 1, 8],
  ['xp1', 'xp', 0.005, 30, 1],
  ['elite_xp', 'elite_xp', 0.1, 2, 4],
  ['xp2', 'xp', 0.005, 20, 1],
  ['potion', 'potion_xp', 0.01, 20, 1],
  ['boss_xp', 'boss_xp', 0.25, 1, 6],
  ['gold1', 'gold', 0.01, 20, 1],
  ['drop1', 'drop', 0.005, 30, 1],
  ['gold2', 'gold', 0.01, 20, 1],
  ['drop2', 'drop', 0.005, 20, 1],
  ['chest', 'bonus_chest', 0.1, 2, 6],
  ['bag', 'bag', 20.0, 10, 1],
  ['forge1', 'forge_gold', 0.01, 20, 1],
  ['salvage', 'salvage', 0.02, 25, 1],
  ['forge2', 'forge_gold', 0.005, 20, 1],
  ['craft', 'craft_gold', 0.01, 20, 1],
  ['enh_save', 'enh_save', 0.1, 2, 5],
  ['tower1', 'tower_time', 1.0, 15, 1],
  ['daily', 'move', 0.005, 10, 1],
  ['tower2', 'tower_time', 1.0, 15, 1],
  ['raid_drop', 'raid_drop', 0.01, 10, 1],
  ['raid_revive', 'raid_revive', 1.0, 1, 10],
];

const NODE_STATS = [
  ['atk', ['phys_atk', 'mag_atk'], true],
  ['hp', ['max_hp'], true],
  ['def', ['defense'], true],
  ['mres', ['mres'], true],
  ['crit_dmg', ['crit_mult'], false],
  ['crit', ['crit_chance'], false],
  ['boss_dmg', ['boss_dmg'], false],
  ['dmg_red', ['dmg_red'], false],
  ['cdr', ['cdr'], false],
  ['move', ['move_speed'], true],
];

// progression/rift_growth.gdc:8-53 (초월 레벨 · 4단계 16종 스탯 & 앨범 공통 테이블)
export const TR_CONSTANTS = Object.freeze({
  MAX_LEVEL: 300,
  STAT_CAP: 20,
  GATE: 30,
  XP_BASE: 100,
  XP_EXP: 2.2,
  LATE_FROM: 100,
  LATE_MULT: 1.03365,
  OLD_LEVEL: 200,
  OLD_LATE_MULT: 1.06,
  SAVE_VERSION: 2,
  RESET_GOLD: 3700,
});

export const TR_TIERS = Object.freeze([
  Object.freeze(['fight', 'awaken', 'vigor', 'wall']),
  Object.freeze(['assault', 'scorn', 'immune', 'haste']),
  Object.freeze(['edge', 'extend', 'dare', 'greed']),
  Object.freeze(['keen', 'focus', 'calm', 'harmony']),
]);

const TR_STATS = {
  fight: [['phys_atk', 20.0, 0.0], ['mag_atk', 20.0, 0.0]],
  awaken: [
    ['strength', 1.0, 0.0], ['intelligence', 1.0, 0.0], ['agility', 1.0, 0.0],
    ['vitality', 1.0, 0.0], ['luck', 1.0, 0.0], ['intuition', 1.0, 0.0],
  ],
  vigor: [['max_hp', 0.0, 0.03]],
  wall: [['dmg_red', 0.01, 0.0]],
  assault: [['phys_atk', 0.0, 0.01], ['mag_atk', 0.0, 0.01]],
  scorn: [['normal_dmg', 0.02, 0.0], ['elite_dmg', 0.02, 0.0]],
  immune: [['asp_res_all', 0.01, 0.0]],
  haste: [['move_speed', 0.0, 0.02], ['atk_speed', 0.0, 0.02]],
  edge: [['crit_chance', 0.01, 0.0]],
  extend: [['reach', 2.0, 0.0]],
  dare: [['boss_dmg', 0.02, 0.0]],
  greed: [['gold_bonus', 0.005, 0.0], ['drop_bonus', 0.0025, 0.0]],
  keen: [['crit_mult', 0.02, 0.0]],
  focus: [['skill_area_phys', 1.0, 0.0], ['skill_area_mag', 1.0, 0.0]],
  calm: [['cdr', 0.01, 0.0]],
  harmony: [['asp_dmg_all', 0.01, 0.0]],
};

export const TR_META = Object.freeze({
  fight:   { key: 'fight',   tier: 0, name: '투지', effect: '물리·마법 공격력 +20', perPtText: '물/마공 +20', category: 'dps', mods: TR_STATS.fight },
  awaken:  { key: 'awaken',  tier: 0, name: '각성', effect: '모든 스테이터스 +1', perPtText: '올스탯 +1', category: 'dps', mods: TR_STATS.awaken },
  vigor:   { key: 'vigor',   tier: 0, name: '활력', effect: '최대 체력 +3%', perPtText: '최대 HP +3%', category: 'sustain', mods: TR_STATS.vigor },
  wall:    { key: 'wall',    tier: 0, name: '철벽', effect: '받는 피해 감소 +1%', perPtText: '받피감 +1%p', category: 'sustain', mods: TR_STATS.wall },
  assault: { key: 'assault', tier: 1, name: '맹공', effect: '물리·마법 공격력 +1%', perPtText: '물/마공 +1%', category: 'dps', mods: TR_STATS.assault },
  scorn:   { key: 'scorn',   tier: 1, name: '멸시', effect: '일반·엘리트 피해 +2%', perPtText: '일반·엘리트 +2%', category: 'dps', mods: TR_STATS.scorn },
  immune:  { key: 'immune',  tier: 1, name: '면역', effect: '받는 모든 특성 피해 감소 +1%', perPtText: '특성 피해감소 +1%', category: 'sustain', mods: TR_STATS.immune },
  haste:   { key: 'haste',   tier: 1, name: '신속', effect: '이속·공속 +2%', perPtText: '공속·이속 +2%', category: 'dps', mods: TR_STATS.haste },
  edge:    { key: 'edge',    tier: 2, name: '예기', effect: '치명타 확률 +1%', perPtText: '치확 +1%p', category: 'dps', mods: TR_STATS.edge },
  extend:  { key: 'extend',  tier: 2, name: '확장', effect: '사정거리 +2', perPtText: '사정거리 +2', category: 'utility', mods: TR_STATS.extend },
  dare:    { key: 'dare',    tier: 2, name: '도전', effect: '보스 몬스터 피해 +2%', perPtText: '보스 피해 +2%', category: 'dps', mods: TR_STATS.dare },
  greed:   { key: 'greed',   tier: 2, name: '탐욕', effect: '골드 +0.5% · 드롭 +0.25%', perPtText: '골드+0.5% · 드롭+0.25%', category: 'farming', mods: TR_STATS.greed },
  keen:    { key: 'keen',    tier: 3, name: '첨예', effect: '치명타 피해 +2%', perPtText: '치피 +2%p', category: 'dps', mods: TR_STATS.keen },
  focus:   { key: 'focus',   tier: 3, name: '집중', effect: '물리·마법 스킬 범위 +1', perPtText: '스킬 범위 +1', category: 'utility', mods: TR_STATS.focus },
  calm:    { key: 'calm',    tier: 3, name: '명상', effect: '재사용 대기시간 감소 +1%', perPtText: '쿨감 +1%p', category: 'dps', mods: TR_STATS.calm },
  harmony: { key: 'harmony', tier: 3, name: '조화', effect: '모든 특성 피해 증가 +1%', perPtText: '모든 특성 피해 +1%', category: 'dps', mods: TR_STATS.harmony },
});

// rift_growth.gdc:69-70
export function trXpNeedFor(targetLevel) {
  const t = Math.max(1, Math.trunc(Number(targetLevel) || 1));
  return Math.round(
    TR_CONSTANTS.XP_BASE
    * Math.pow(Math.min(t, TR_CONSTANTS.LATE_FROM), TR_CONSTANTS.XP_EXP)
    * Math.pow(TR_CONSTANTS.LATE_MULT, Math.max(0, t - TR_CONSTANTS.LATE_FROM)),
  );
}

// rift_growth.gdc:82-91 (누적 레벨업 시뮬레이션 — 다단계 레벨업 시 단발 나눗셈 과대계상 방지)
export function trLevelsGainedFromXp(currentLevel, xpGain) {
  let lv = clamp(Math.trunc(Number(currentLevel) || 0), 0, TR_CONSTANTS.MAX_LEVEL);
  let rem = Math.max(0, Number(xpGain) || 0);
  if (lv >= TR_CONSTANTS.MAX_LEVEL || rem <= 0) return 0;
  let gained = 0;
  while (lv < TR_CONSTANTS.MAX_LEVEL && rem > 0) {
    const need = trXpNeedFor(lv + 1);
    if (need <= 0) break;
    if (rem < need) {
      gained += rem / need;
      rem = 0;
      break;
    }
    rem -= need;
    lv += 1;
    gained += 1;
  }
  return gained;
}

function trOldXpNeedFor(targetLevel) {
  const t = Math.max(1, Math.trunc(Number(targetLevel) || 1));
  return Math.round(
    TR_CONSTANTS.XP_BASE
    * Math.pow(t, TR_CONSTANTS.XP_EXP)
    * Math.pow(TR_CONSTANTS.OLD_LATE_MULT, Math.max(0, t - TR_CONSTANTS.LATE_FROM)),
  );
}

// rift_growth.gdc:159-177 (v1 -> v2 마이그레이션)
function convertOldTrLevel(oldLevel, oldXp) {
  const ol = clamp(Math.trunc(Number(oldLevel) || 0), 0, TR_CONSTANTS.OLD_LEVEL);
  const ox = Math.max(0, Math.trunc(Number(oldXp) || 0));
  if (ol <= TR_CONSTANTS.LATE_FROM) {
    return [ol, ol >= TR_CONSTANTS.MAX_LEVEL ? 0 : Math.min(ox, Math.max(0, trXpNeedFor(ol + 1) - 1))];
  }
  let pool = 0;
  for (let i = TR_CONSTANTS.LATE_FROM + 1; i <= ol; i += 1) pool += trOldXpNeedFor(i);
  pool += clamp(ox, 0, Math.max(0, trOldXpNeedFor(ol + 1) - 1));
  let lv = TR_CONSTANTS.LATE_FROM;
  while (lv < TR_CONSTANTS.MAX_LEVEL) {
    const n = trXpNeedFor(lv + 1);
    if (pool < n && ol < TR_CONSTANTS.OLD_LEVEL) break;
    pool = Math.max(0, pool - n);
    lv += 1;
  }
  return [lv, lv >= TR_CONSTANTS.MAX_LEVEL ? 0 : Math.trunc(pool)];
}

export function evaluateTrTiers(trAlloc = {}) {
  const tierSums = TR_TIERS.map(keys => keys.reduce((s, k) => s + Math.max(0, Math.trunc(Number(trAlloc?.[k] ?? 0))), 0));
  const tiersOpen = TR_TIERS.map((_, t) => t === 0 || (tierSums[t - 1] >= TR_CONSTANTS.GATE && (t === 1 || tierSums[t - 2] >= TR_CONSTANTS.GATE)));
  for (let t = 1; t < TR_TIERS.length; t += 1) {
    tiersOpen[t] = tiersOpen[t - 1] && tierSums[t - 1] >= TR_CONSTANTS.GATE;
  }
  const spent = tierSums.reduce((a, b) => a + b, 0);
  return { tierSums, tiersOpen, spent };
}

export function buildTrModifiers(trAlloc, trLevel = TR_CONSTANTS.MAX_LEVEL, { enforceGate = false } = {}) {
  const out = [];
  if (!trAlloc || typeof trAlloc !== 'object') return out;
  const lv = clamp(Math.trunc(Number(trLevel ?? 0)), 0, TR_CONSTANTS.MAX_LEVEL);
  if (lv <= 0) return out;
  const cleaned = {};
  for (const k of Object.keys(TR_STATS)) {
    const n = clamp(Math.trunc(Number(trAlloc[k] ?? 0)), 0, TR_CONSTANTS.STAT_CAP);
    if (n > 0) cleaned[k] = n;
  }
  if (enforceGate) {
    const { tiersOpen, spent } = evaluateTrTiers(cleaned);
    if (spent > lv) return out;
    for (let t = 0; t < TR_TIERS.length; t += 1) {
      if (!tiersOpen[t] && TR_TIERS[t].some(k => (cleaned[k] ?? 0) > 0)) return out;
    }
  }
  for (const [statKey, n] of Object.entries(cleaned)) {
    const mods = TR_STATS[statKey];
    if (!mods || n <= 0) continue;
    for (const [stat, flat, pct] of mods) {
      out.push({ source: `tr:${statKey}`, stat, flat: flat * n, pct: pct * n });
    }
  }
  return out;
}

// gacha/album_defs.gdc & gacha_state.gdc
const ALBUM_LIMIT_STEP = { 3: 0.2, 4: 0.2, 5: 0.1 };
const ALBUM_OTHER_ASPECT = 0.5;
const HERO_LIMIT_STEP = 0.02;

// core/meta.gdc:1252-1253 (몬스터 도감 처치 피해 배율)
export const CODEX_KILL_STEPS = Object.freeze({
  normal: [10, 100, 1000, 5000],
  boss: [1, 10, 50, 200],
  raid: [1, 5, 20, 50],
});
export const CODEX_KILL_BONUS = Object.freeze({
  normal: 0.01,
  boss: 0.01,
  raid: 0.005,
});

// run/allout_def.gdc:6-18 & combat/aspect.gdc:162-170
// pairs[round] = [aspect_strong(0.5x), aspect_weak(1.5x)]
export const ALLOUT_STAGES = Object.freeze({
  a: { id: 'a', name: '피의 사냥터', pairs: [['strife', 'psionic'], ['nature', 'holy']] },
  b: { id: 'b', name: '불타는 성소', pairs: [['element', 'strife'], ['holy', 'psionic']] },
  c: { id: 'c', name: '속삭이는 숲', pairs: [['nature', 'element'], ['psionic', 'strife']] },
  d: { id: 'd', name: '무너진 대성당', pairs: [['holy', 'nature'], ['strife', 'element']] },
  e: { id: 'e', name: '별이 지는 바다', pairs: [['psionic', 'holy'], ['element', 'nature']] },
});
export const ALLOUT_WEAK_MULT = 1.5;
export const ALLOUT_STRONG_MULT = 0.5;

const ASPECT_NAMES = {
  strife: '투쟁',
  element: '원소',
  nature: '자연',
  holy: '신성',
  psionic: '이능',
};

const SLOT_NAMES = {
  weapon: '무기',
  helmet: '투구',
  armor: '갑옷',
  gloves: '장갑',
  boots: '신발',
  accessory: '장신구',
};

// data/characters/*.tres에서 직접 추출한 139개 상시 패시브 (r108 40인; rene/lily/lucia 동적 패시브 제외)
const PASSIVE_DEFS = {"ami_p1":{"flat":0.006,"stat":"lifesteal"},"ami_p2":{"pct":0.03,"stat":"phys_atk"},"ami_p3":{"flat":0.015,"stat":"cdr"},"ami_p4":{"pct":0.02,"stat":"atk_speed"},"ariel_p1":{"flat":0.0015,"stat":"swarm_heal"},"ariel_p2":{"bonusFlat":0.03,"bonusPerRank":true,"bonusStat":"status_resist","flat":0.01,"stat":"dmg_red"},"ariel_p3":{"flat":0.003,"stat":"hurt_speed_stack"},"ariel_p4":{"flat":0.02,"stat":"ranged_null"},"baekjagyeong_p1":{"pct":0.02,"stat":"mag_atk"},"baekjagyeong_p2":{"pct":0.05,"stat":"mp_regen"},"baekjagyeong_p4":{"flat":0.015,"stat":"boss_dmg"},"baekriyeon_p1":{"pct":0.03,"stat":"phys_atk"},"baekriyeon_p2":{"flat":3.0,"stat":"skill_area_phys"},"baekriyeon_p3":{"bonusFlat":0.01,"bonusStat":"sal_crit","flat":0.07,"stat":"sal_power"},"baekriyeon_p4":{"pct":0.015,"stat":"atk_speed"},"batty_p1":{"pct":0.02,"stat":"atk_speed"},"batty_p2":{"pct":0.03,"stat":"phys_atk"},"batty_p3":{"bonusPct":0.005,"bonusPerRank":true,"bonusStat":"move_speed","pct":0.02,"stat":"max_hp"},"batty_p4":{"bonusFlat":0.02,"bonusPerRank":true,"bonusStat":"crit_mult","flat":0.01,"stat":"crit_chance"},"cecilia_p1":{"pct":0.03,"stat":"phys_atk"},"cecilia_p2":{"flat":0.03,"stat":"heal_power"},"cecilia_p3":{"flat":0.01,"stat":"dmg_red"},"cecilia_p4":{"pct":0.03,"stat":"max_hp"},"chloe_p1":{"flat":0.015,"stat":"crit_chance"},"chloe_p2":{"pct":0.025,"stat":"atk_speed"},"chloe_p3":{"flat":0.015,"stat":"boss_dmg"},"chloe_p4":{"pct":0.02,"stat":"move_speed"},"citrina_p1":{"pct":0.03,"stat":"phys_atk"},"citrina_p2":{"flat":3.0,"stat":"skill_area_phys"},"citrina_p3":{"flat":0.015,"stat":"crit_chance"},"citrina_p4":{"flat":0.015,"stat":"cdr"},"dangnarin_p1":{"pct":0.03,"stat":"mag_atk"},"dangnarin_p2":{"flat":0.04,"stat":"poison_dmg"},"dangnarin_p3":{"flat":0.02,"stat":"poisoned_dmg"},"dangnarin_p4":{"pct":0.04,"stat":"mres"},"edes_p1":{"pct":0.03,"stat":"phys_atk"},"edes_p2":{"pct":0.02,"stat":"atk_speed"},"edes_p3":{"bonusFlat":0.02,"bonusPerRank":true,"bonusStat":"crit_mult","flat":0.01,"stat":"crit_chance"},"edes_p4":{"bonusPct":0.015,"bonusPerRank":true,"bonusStat":"defense","pct":0.02,"stat":"max_hp"},"eliarnes_p1":{"pct":0.015,"stat":"atk_speed"},"eliarnes_p2":{"flat":0.01,"stat":"dmg_red"},"eliarnes_p3":{"flat":0.05,"stat":"brand_power"},"eliarnes_p4":{"flat":0.05,"stat":"brand_spread"},"elise_p1":{"pct":0.03,"stat":"mag_atk"},"elise_p2":{"flat":0.0005,"stat":"bloodlust"},"elise_p3":{"flat":0.05,"stat":"leech_power"},"elise_p4":{"pct":0.025,"stat":"max_hp"},"estea_p2":{"pct":0.03,"stat":"max_hp"},"estea_p3":{"flat":0.025,"stat":"crit_chance"},"estea_p4":{"pct":0.045,"stat":"phys_atk"},"goeunha_p1":{"flat":0.005,"stat":"low_hp_def"},"goeunha_p2":{"flat":0.05,"stat":"swap_cdr"},"goeunha_p3":{"bonusFlat":0.01,"bonusPerRank":true,"bonusStat":"dmg_red","pct":0.015,"stat":"atk_speed"},"goeunha_p4":{"bonusFlat":0.02,"bonusPerRank":true,"bonusStat":"elite_dmg","flat":0.02,"stat":"boss_dmg"},"hayeon_p1":{"flat":0.012,"stat":"party_aura"},"hayeon_p2":{"flat":0.009,"stat":"lifesteal"},"hayeon_p3":{"bonusFlat":0.02,"bonusPerRank":true,"bonusStat":"party_crit_dmg","flat":0.01,"stat":"party_crit"},"hayeon_p4":{"bonusFlat":5.0,"bonusStat":"fury_on_evade","flat":0.012,"stat":"evade"},"historie_p1":{"pct":0.03,"stat":"mag_atk"},"historie_p2":{"flat":0.04,"stat":"heal_power"},"historie_p3":{"flat":0.015,"stat":"cdr"},"historie_p4":{"pct":0.05,"stat":"mp_regen"},"jupiter_p1":{"bonusPct":0.012,"bonusPerRank":true,"bonusStat":"defense","hurtDef":0.0015,"pct":0.012,"stat":"max_hp"},"jupiter_p2":{"flat":0.018,"stat":"last_ward"},"jupiter_p3":{"flat":0.011,"stat":"evade"},"jupiter_p4":{"flat":0.018,"stat":"guard_chance"},"lily_p4":{"pct":0.03,"stat":"defense"},"lulu_p1":{"pct":0.03,"stat":"mag_atk"},"lulu_p2":{"flat":3.0,"stat":"skill_area_mag"},"lulu_p3":{"flat":0.015,"stat":"crit_chance"},"lulu_p4":{"flat":0.015,"stat":"cdr"},"luna_p1":{"pct":0.03,"stat":"mag_atk"},"luna_p2":{"flat":0.03,"stat":"heal_power"},"luna_p3":{"bonusFlat":0.005,"bonusPerRank":true,"bonusStat":"dmg_red","pct":0.025,"stat":"max_hp"},"luna_p4":{"flat":0.025,"stat":"broken_dmg"},"moyongseol_p1":{"pct":0.03,"stat":"max_hp"},"moyongseol_p2":{"flat":0.015,"stat":"crit_chance"},"moyongseol_p3":{"pct":0.04,"stat":"defense"},"moyongseol_p4":{"pct":0.04,"stat":"phys_atk"},"narang_p1":{"pct":0.03,"stat":"phys_atk"},"narang_p2":{"pct":0.03,"stat":"max_hp"},"narang_p3":{"flat":0.015,"stat":"cdr"},"narang_p4":{"flat":0.015,"stat":"crit_chance"},"noah_p1":{"pct":0.03,"stat":"phys_atk"},"noah_p2":{"flat":0.04,"stat":"crit_mult"},"noah_p3":{"flat":0.04,"stat":"leech_power"},"noah_p4":{"flat":0.01,"stat":"dmg_red"},"ophelia_p1":{"pct":0.03,"stat":"mag_atk"},"ophelia_p2":{"pct":0.03,"stat":"max_hp"},"ophelia_p3":{"flat":0.015,"stat":"cdr"},"ophelia_p4":{"pct":0.04,"stat":"defense"},"pina_p1":{"flat":0.025,"stat":"heal_power"},"pina_p2":{"pct":0.03,"stat":"mag_atk"},"pina_p3":{"bonusPct":0.01,"bonusPerRank":true,"bonusStat":"mres","pct":0.02,"stat":"max_hp"},"pina_p4":{"bonusFlat":0.004,"bonusPerRank":true,"bonusStat":"cdr","pct":0.04,"stat":"mp_regen"},"rozelin_p1":{"pct":0.03,"stat":"mag_atk"},"rozelin_p2":{"flat":0.04,"stat":"heal_power"},"rozelin_p3":{"flat":0.04,"stat":"dmg_amp"},"rozelin_p4":{"flat":0.015,"stat":"cdr"},"ruri_p1":{"pct":0.03,"stat":"mag_atk"},"ruri_p2":{"pct":0.1,"stat":"mp_regen"},"ruri_p3":{"flat":0.015,"stat":"cdr"},"ruri_p4":{"flat":0.015,"stat":"crit_chance"},"seodohee_p1":{"pct":0.03,"stat":"max_hp"},"seodohee_p2":{"pct":0.04,"stat":"defense"},"seodohee_p4":{"flat":0.1,"stat":"hp_dmg"},"seris_p1":{"pct":0.06,"stat":"mp_regen"},"seris_p2":{"flat":0.025,"stat":"mag_to_phys"},"seris_p3":{"bonusPct":0.015,"bonusPerRank":true,"bonusStat":"atk_speed","flat":0.01,"stat":"cdr"},"seris_p4":{"flat":0.147,"stat":"basic_mag_add"},"sia_p1":{"pct":0.03,"stat":"mag_atk"},"sia_p2":{"pct":0.04,"stat":"max_mp"},"sia_p3":{"pct":0.05,"stat":"mp_regen"},"sia_p4":{"flat":3.0,"stat":"skill_area_mag"},"stella_p1":{"bonusFlat":0.01,"bonusPerRank":true,"bonusStat":"dmg_red_shred","flat":0.015,"stat":"dmg_amp"},"stella_p2":{"flat":0.015,"stat":"cdr"},"stella_p3":{"flat":3.0,"stat":"skill_area_mag"},"suu_p1":{"pct":0.03,"stat":"mag_atk"},"suu_p2":{"flat":0.01,"stat":"dmg_red"},"suu_p3":{"flat":0.015,"stat":"cdr"},"suu_p4":{"flat":0.01,"stat":"crit_chance"},"via_p1":{"pct":0.015,"stat":"mag_atk"},"via_p2":{"flat":0.015,"stat":"cdr"},"via_p3":{"bonusFlat":0.025,"bonusPerRank":true,"bonusStat":"asp_dmg_element","flat":0.03,"stat":"mp_cost_mult"},"via_p4":{"flat":0.0025,"stat":"mp_leech_pct"},"yangmira_p1":{"flat":0.003,"stat":"low_hp_def"},"yangmira_p2":{"flat":0.008,"stat":"party_hp_start"},"yangmira_p3":{"pct":0.02,"stat":"max_hp"},"yangmira_p4":{"flat":0.01,"stat":"shield_guard"},"yuhaneul_p1":{"pct":0.03,"stat":"phys_atk"},"yuhaneul_p2":{"flat":0.025,"stat":"shocked_dmg"},"yuhaneul_p3":{"flat":0.04,"stat":"crit_mult"},"yuhaneul_p4":{"bonusFlat":0.004,"bonusPerRank":true,"bonusStat":"crit_chance","pct":0.015,"stat":"move_speed"},"yuri_p1":{"pct":0.03,"stat":"phys_atk"},"yuri_p2":{"flat":0.015,"stat":"crit_chance"},"yuri_p3":{"flat":0.04,"stat":"crit_mult"},"yuri_p4":{"flat":0.03,"stat":"exec_dmg"},"yuyerang_p1":{"flat":0.02,"stat":"def_to_phys"},"yuyerang_p3":{"flat":0.015,"stat":"armor_pen"}};

// scripts/gacha/album_defs.gdc에서 직접 추출한 120개 앨범 정의 (r108)
const ALBUM_DEFS = {"a5_estea":{"star":5,"aspect":"strife","name":"진룡 에스테아","opts":[["assault",4]]},"a5_yuri":{"star":5,"aspect":"strife","name":"밤의 그림자 유리","opts":[["edge",4]]},"a5_noah":{"star":5,"aspect":"strife","name":"검은 태양 노아","opts":[["dare",4]]},"a5_eliarnes":{"star":5,"aspect":"strife","name":"겁화 엘리아르네스","opts":[["haste",4]]},"a5_edes":{"star":5,"aspect":"strife","name":"궤도 포격 에데스","opts":[["extend",4]]},"a5_goeunha":{"star":5,"aspect":"strife","name":"살웅권 고은하","opts":[["harmony",4]]},"a5_moyongseol":{"star":5,"aspect":"element","name":"한설의 검 모용설","opts":[["wall",4]]},"a5_yuhaneul":{"star":5,"aspect":"element","name":"창궁의 뇌정 유하늘","opts":[["haste",2],["edge",2]]},"a5_seodohee":{"star":5,"aspect":"element","name":"태산 서도희","opts":[["keen",4]]},"a5_citrina":{"star":5,"aspect":"element","name":"꿈꾸는 연금술사 시트리나","opts":[["focus",4]]},"a5_suu":{"star":5,"aspect":"element","name":"잿비의 언령 스우","opts":[["harmony",4]]},"a5_alice":{"star":5,"aspect":"element","name":"별을 연기하는 앨리스","opts":[["calm",4]]},"a5_narang":{"star":5,"aspect":"nature","name":"숲의 대행진 나랑","opts":[["awaken",4]]},"a5_pina":{"star":5,"aspect":"nature","name":"꼬마 정령사 피나","opts":[["vigor",4]]},"a5_dangnarin":{"star":5,"aspect":"nature","name":"독화 당나린","opts":[["scorn",4]]},"a5_chloe":{"star":5,"aspect":"nature","name":"폭풍의 정령궁 클로에","opts":[["extend",2],["assault",2]]},"a5_baekriyeon":{"star":5,"aspect":"nature","name":"홍매 백리연","opts":[["focus",2],["keen",2]]},"a5_rozelin":{"star":5,"aspect":"holy","name":"신성한 성녀 로젤린","opts":[["calm",4]]},"a5_cecilia":{"star":5,"aspect":"holy","name":"서약의 방패 세실리아","opts":[["immune",4]]},"a5_luna":{"star":5,"aspect":"holy","name":"은혜의 잔 루나","opts":[["vigor",2],["wall",2]]},"a5_ophelia":{"star":5,"aspect":"holy","name":"제국의 황녀 오필리아","opts":[["fight",4]]},"a5_jupiter":{"star":5,"aspect":"holy","name":"정오의 성기사 쥬피터","opts":[["dare",4]]},"a5_hayeon":{"star":5,"aspect":"holy","name":"데몬 로드 하연","opts":[["assault",4]]},"a5_batty":{"star":5,"aspect":"psionic","name":"트러블 메이커 배티","opts":[["haste",4]]},"a5_ruri":{"star":5,"aspect":"psionic","name":"붉은 별 루리","opts":[["extend",4]]},"a5_historie":{"star":5,"aspect":"psionic","name":"기록의 관리자 히스토리에","opts":[["greed",4]]},"a5_elise":{"star":5,"aspect":"psionic","name":"붉은 달의 왈츠 엘리제","opts":[["calm",2],["harmony",2]]},"a5_lulu":{"star":5,"aspect":"psionic","name":"일식의 연성술사 루루","opts":[["dare",2],["scorn",2]]},"a5_ami":{"star":5,"aspect":"psionic","name":"검은 비늘의 광룡 아미","opts":[["assault",4]]},"a5_sia":{"star":5,"aspect":"psionic","name":"마총의 인형사 시아","opts":[["focus",4]]},"a4_estea":{"star":4,"aspect":"strife","name":"에스테아","opts":[["vigor",2]]},"a4_yuri":{"star":4,"aspect":"strife","name":"유리","opts":[["keen",2]]},"a4_noah":{"star":4,"aspect":"strife","name":"노아","opts":[["fight",2]]},"a4_eliarnes":{"star":4,"aspect":"strife","name":"엘리아르네스","opts":[["edge",1],["assault",1]]},"a4_edes":{"star":4,"aspect":"strife","name":"에데스","opts":[["calm",2]]},"a4_goeunha":{"star":4,"aspect":"strife","name":"고은하","opts":[["wall",2]]},"a4_moyongseol":{"star":4,"aspect":"element","name":"모용설","opts":[["immune",2]]},"a4_yuhaneul":{"star":4,"aspect":"element","name":"유하늘","opts":[["dare",2]]},"a4_seodohee":{"star":4,"aspect":"element","name":"서도희","opts":[["assault",2]]},"a4_citrina":{"star":4,"aspect":"element","name":"시트리나","opts":[["extend",2]]},"a4_suu":{"star":4,"aspect":"element","name":"스우","opts":[["calm",1],["focus",1]]},"a4_alice":{"star":4,"aspect":"element","name":"앨리스","opts":[["edge",2]]},"a4_narang":{"star":4,"aspect":"nature","name":"나랑","opts":[["greed",2]]},"a4_pina":{"star":4,"aspect":"nature","name":"피나","opts":[["calm",2]]},"a4_dangnarin":{"star":4,"aspect":"nature","name":"당나린","opts":[["harmony",2]]},"a4_chloe":{"star":4,"aspect":"nature","name":"클로에","opts":[["edge",2]]},"a4_baekriyeon":{"star":4,"aspect":"nature","name":"백리연","opts":[["scorn",2]]},"a4_rozelin":{"star":4,"aspect":"holy","name":"로젤린","opts":[["awaken",2]]},"a4_cecilia":{"star":4,"aspect":"holy","name":"세실리아","opts":[["wall",2]]},"a4_luna":{"star":4,"aspect":"holy","name":"루나","opts":[["haste",2]]},"a4_ophelia":{"star":4,"aspect":"holy","name":"오필리아","opts":[["focus",1],["harmony",1]]},"a4_jupiter":{"star":4,"aspect":"holy","name":"쥬피터","opts":[["vigor",2]]},"a4_hayeon":{"star":4,"aspect":"holy","name":"하연","opts":[["keen",2]]},"a4_batty":{"star":4,"aspect":"psionic","name":"배티","opts":[["fight",2]]},"a4_ruri":{"star":4,"aspect":"psionic","name":"루리","opts":[["focus",2]]},"a4_historie":{"star":4,"aspect":"psionic","name":"히스토리에","opts":[["vigor",2]]},"a4_elise":{"star":4,"aspect":"psionic","name":"엘리제","opts":[["keen",2]]},"a4_lulu":{"star":4,"aspect":"psionic","name":"루루","opts":[["wall",1],["immune",1]]},"a4_ami":{"star":4,"aspect":"psionic","name":"아미","opts":[["haste",2]]},"a4_sia":{"star":4,"aspect":"psionic","name":"시아","opts":[["calm",2]]},"a3_goblin_grunt":{"star":3,"aspect":"strife","name":"고블린 졸개","opts":[["fight",1]]},"a3_goblin_chief":{"star":3,"aspect":"strife","name":"고블린 족장","opts":[["assault",1]]},"a3_jackal_raider":{"star":3,"aspect":"strife","name":"자칼 도적","opts":[["greed",1]]},"a3_lizard_lancer":{"star":3,"aspect":"strife","name":"도마뱀 창병","opts":[["extend",1]]},"a3_bandage_mummy":{"star":3,"aspect":"strife","name":"붕대 미라","opts":[["vigor",1]]},"a3_yeti":{"star":3,"aspect":"strife","name":"설인","opts":[["dare",1]]},"a3_lava_giant":{"star":3,"aspect":"strife","name":"용암 거인","opts":[["wall",1]]},"a3_bone_guard":{"star":3,"aspect":"strife","name":"해골 근위병","opts":[["immune",1]]},"a3_stone_brute":{"star":3,"aspect":"element","name":"돌 브루트","opts":[["wall",1]]},"a3_goblin_shaman":{"star":3,"aspect":"element","name":"고블린 주술사","opts":[["harmony",1]]},"a3_yeti_cub":{"star":3,"aspect":"element","name":"눈뭉치 꼬마 설인","opts":[["vigor",1]]},"a3_frost_wisp":{"star":3,"aspect":"element","name":"서리 정령","opts":[["calm",1]]},"a3_boss_frost_witch":{"star":3,"aspect":"element","name":"서리 마녀","opts":[["focus",1]]},"a3_lava_blob":{"star":3,"aspect":"element","name":"용암 방울","opts":[["scorn",1]]},"a3_cinder_imp":{"star":3,"aspect":"element","name":"잔불 임프","opts":[["haste",1]]},"a3_boss_fire_drake":{"star":3,"aspect":"element","name":"분화구의 화룡","opts":[["assault",1]]},"a3_horn_boar":{"star":3,"aspect":"nature","name":"뿔멧돼지","opts":[["fight",1]]},"a3_quill_hog":{"star":3,"aspect":"nature","name":"가시고슴도치","opts":[["immune",1]]},"a3_lash_bloom":{"star":3,"aspect":"nature","name":"채찍꽃","opts":[["extend",1]]},"a3_sand_scorpion":{"star":3,"aspect":"nature","name":"모래전갈","opts":[["edge",1]]},"a3_needle_cactus":{"star":3,"aspect":"nature","name":"가시선인장","opts":[["wall",1]]},"a3_snow_wolf":{"star":3,"aspect":"nature","name":"눈늑대","opts":[["haste",1]]},"a3_slide_penguin":{"star":3,"aspect":"nature","name":"미끄럼 펭귄","opts":[["awaken",1]]},"a3_twin_hound":{"star":3,"aspect":"nature","name":"쌍두 사냥개","opts":[["keen",1]]},"a3_drum_toad":{"star":3,"aspect":"holy","name":"북두꺼비","opts":[["focus",1]]},"a3_elder_treant":{"star":3,"aspect":"holy","name":"고목 수호자","opts":[["vigor",1]]},"a3_scarab":{"star":3,"aspect":"holy","name":"스카라베","opts":[["greed",1]]},"a3_boss_sphinx":{"star":3,"aspect":"holy","name":"태양의 파수꾼 세크마르","opts":[["harmony",1]]},"a3_tusk_mammoth":{"star":3,"aspect":"holy","name":"흰 어금니 맘모스","opts":[["wall",1]]},"a3_bellows_smith":{"star":3,"aspect":"holy","name":"풀무 대장장이","opts":[["fight",1]]},"a3_brand_priest":{"star":3,"aspect":"holy","name":"낙인 사제","opts":[["calm",1]]},"a3_ruin_knight":{"star":3,"aspect":"holy","name":"부러진 깃대의 기사","opts":[["dare",1]]},"a3_spore_cap":{"star":3,"aspect":"psionic","name":"포자버섯","opts":[["scorn",1]]},"a3_web_spider":{"star":3,"aspect":"psionic","name":"거미줄거미","opts":[["haste",1]]},"a3_urn_cobra":{"star":3,"aspect":"psionic","name":"항아리 코브라","opts":[["edge",1]]},"a3_mirage_caster":{"star":3,"aspect":"psionic","name":"신기루 술사","opts":[["focus",1]]},"a3_urn_mimic":{"star":3,"aspect":"psionic","name":"보물 항아리","opts":[["greed",1]]},"a3_sly_snowman":{"star":3,"aspect":"psionic","name":"눈사람","opts":[["awaken",1]]},"a3_ember_dokkaebi":{"star":3,"aspect":"psionic","name":"불씨 도깨비","opts":[["keen",1]]},"a3_watcher_eye":{"star":3,"aspect":"psionic","name":"감시의 눈","opts":[["harmony",1]]},"a5_ariel":{"star":5,"aspect":"strife","name":"징계 시간 아리엘","opts":[["wall",4]]},"a5_via":{"star":5,"aspect":"element","name":"일곱 원소의 마녀","opts":[["scorn",4]]},"a5_stella":{"star":5,"aspect":"holy","name":"타락한 달의 성녀","opts":[["keen",4]]},"a4_ariel":{"star":4,"aspect":"strife","name":"아리엘","opts":[["immune",2]]},"a4_via":{"star":4,"aspect":"element","name":"비아","opts":[["awaken",2]]},"a4_stella":{"star":4,"aspect":"holy","name":"스텔라","opts":[["extend",2]]},"a5_seris":{"star":5,"aspect":"element","name":"황혼보다 어두운 손끝","opts":[["assault",4]]},"a4_seris":{"star":4,"aspect":"element","name":"폭포 아래의 쉼표","opts":[["vigor",2]]},"a5_rene":{"star":5,"aspect":"holy","name":"별이 쏟아지는 밤의 심문관","opts":[["awaken",4]]},"a4_rene":{"star":4,"aspect":"holy","name":"레네","opts":[["scorn",2]]},"a5_lily":{"star":5,"aspect":"nature","name":"홀로 선 해변","opts":[["edge",4]]},"a5_lucia":{"star":5,"aspect":"nature","name":"올인, 밤바다 위에서","opts":[["dare",4]]},"a5_yangmira":{"star":5,"aspect":"nature","name":"아무도 다치지 않게","opts":[["wall",4]]},"a5_baekjagyeong":{"star":5,"aspect":"element","name":"뇌제강림","opts":[["dare",4]]},"a5_yuyerang":{"star":5,"aspect":"psionic","name":"달을 그리는 검무 유예랑","opts":[["edge",4]]},"a4_lily":{"star":4,"aspect":"nature","name":"휴일의 모래성","opts":[["focus",2]]},"a4_lucia":{"star":4,"aspect":"nature","name":"총지배인의 한가한 밤","opts":[["keen",2]]},"a4_yangmira":{"star":4,"aspect":"nature","name":"도, 도시락 싸 왔어요","opts":[["vigor",2]]},"a4_baekjagyeong":{"star":4,"aspect":"element","name":"회로 점검","opts":[["harmony",2]]},"a4_yuyerang":{"star":4,"aspect":"psionic","name":"유예랑","opts":[["dare",2]]}};

// scripts/items/item_db.gdc에서 직접 추출한 47개 장비 기본 이름 테이블 (r108)
const ITEM_NAMES = {"helmet":{"1":"매듭 두건","10":"이끼 지붕 투구","20":"행상의 터번","30":"파수꾼 면갑","40":"쌍뿔 투구","50":"선라이즈 헬름","60":"효월 투구","70":"크리스탈 피크","80":"황혼의 왕관","90":"후광의 날개관","99":"샛별을 인 투구"},"armor":{"1":"누빔 조끼","10":"숲지기의 껍질갑","20":"오아시스 코트","30":"판금 흉갑","40":"붉은 황야의 갑주","50":"근위대 흉갑","60":"달무리 갑옷","70":"육각 결정 흉갑","80":"제비꽃 흉갑","90":"빛날개 갑주","99":"성야의 갑주"},"gloves":{"1":"벙어리장갑","10":"숲지기 장갑","20":"모래바람 장갑","30":"무쇠 주먹","40":"바위깨기 장갑","50":"해바라기 장갑","60":"은세공 장갑","70":"수정꽃 장갑","80":"마법사의 손끝","90":"축복을 내리는 손","99":"별 줍는 장갑"},"boots":{"1":"헝겊 덧신","10":"통나무 나막신","20":"길손의 장화","30":"순찰병 장화","40":"벼랑 걷는 장화","50":"궁정 무도화","60":"달마중 신","70":"유리 구두","80":"자정의 발걸음","90":"구름 위 걸음","99":"은하를 걷는 신"},"accessory":{"1":"나무 구슬 목걸이","10":"고목의 씨앗","20":"딸랑 방울","30":"수호 고리 부적","40":"송곳니 목걸이","50":"태양 원반","60":"달 조각 목걸이","70":"고드름 펜던트","80":"보랏빛 눈물방울","90":"날개 달린 메달","99":"밤의 나침반"},"common_phys":{"1":"수련용 목검","10":"옹이 박힌 목검","20":"대상 호위검","30":"투박한 장검","40":"사냥꾼의 상아검","50":"왕궁 의장검","60":"백은검","70":"청명검","80":"자운검","90":"천익검","99":"꼬리별 검"},"common_mag":{"1":"나뭇가지 지팡이","10":"이끼 모자 지팡이","20":"신기루 지팡이","30":"쇠테 지팡이","40":"뼈발톱 지팡이","50":"청금석 마도장","60":"밤이슬 지팡이","70":"프리즘 지팡이","80":"꿈결 지팡이","90":"햇무리 지팡이","99":"성운을 품은 지팡이"},"claw":{"1":"새끼용 발톱","2":"용린 발톱","3":"화룡 갈퀴","4":"역린","5":"별을 삼킨 용조"},"orb":{"1":"마력 구슬","2":"중력 구슬","3":"달빛 마도구","4":"유성 수정구","5":"별의 핵"},"bow":{"1":"사냥 활","2":"엘프 장궁","3":"바람결 활","4":"매의 날개","5":"천공의 활"},"tamer":{"1":"도토리 피리","2":"야수 방울","3":"꿀단지 방울","4":"부엉이 피리","5":"수호곰 방울"},"staff":{"1":"견습 사제의 지팡이","2":"순례자의 성장","3":"은빛 성장","4":"성녀의 지팡이","5":"천상의 홀"},"sword":{"1":"수련 쌍검","2":"청강 쌍검","3":"설화 쌍검","4":"빙백쌍인","5":"한설신검"},"terminal":{"1":"구형 단말기","2":"연산 패드","3":"홀로 콘솔","4":"수정 회로판","5":"특이점 코어"},"dagger":{"1":"무명 비수","2":"흑철 단검","3":"월영 비수","4":"자화 단검","5":"낙화"},"axe":{"1":"나무꾼 도끼","2":"반석 대부","3":"만근 대부","4":"옥룡부","5":"태산"},"needle":{"1":"풀독 침","2":"독아침","3":"금사침","4":"자혈침","5":"독룡침"},"sniper":{"1":"낡은 사냥총","2":"야간 조준경","3":"실 감긴 총신","4":"붉은 눈의 장총","5":"낫날 마총"},"knuckle":{"1":"골목 너클","2":"강철 주먹쇠","3":"비늘 장갑","4":"용린 건틀릿","5":"최강의 주먹"},"holysword":{"1":"견습 기사의 검","2":"서약의 장검","3":"네 갈래 별","4":"공대의 방패검","5":"정오의 검"},"moonstaff":{"1":"견습의 별 지팡이","2":"초승달 고리","3":"푸른 결정의 홀","4":"겹달의 궤도","5":"별을 꿰는 창날"},"demonblade":{"1":"봉인된 마검","2":"붉은 뿔 대검","3":"공대장의 검","4":"용암 결의 송곳니","5":"일식의 칼날"},"handwrap":{"1":"연습용 붕대","2":"시합용 랩","3":"챔피언의 손","4":"곰잡이 주먹","5":"무패의 주먹"},"railcannon":{"1":"시제 포신","2":"유리 포열","3":"전자기 레일","4":"궤도 포대","5":"종말의 포성"},"spraygun":{"1":"골목 낙서 캔","2":"한밤의 래커","3":"무지개 노즐","4":"벽화의 꿈","5":"밤의 여왕"},"spiritbell":{"1":"떡갈 딸랑이","2":"새벽이슬","3":"숲의 자장가","4":"달빛 열매","5":"세계수의 종"},"warhammer":{"1":"성당 수선 망치","2":"검은 십자","3":"안식일","4":"흰 새벽","5":"무거운 짐"},"greatsword":{"1":"사슬 묶인 대검","2":"붉은 녹의 대검","3":"단두대의 칼날","4":"일식의 대검","5":"해방자"},"grimoire":{"1":"낡은 투영서","2":"비늘 장정","3":"회로 경전","4":"용언 사본","5":"무한 서고"},"havar":{"1":"실팔찌","2":"쇠고리 한 쌍","3":"맥박 고리","4":"불씨 완륜","5":"연옥의 하바르"},"changcheon":{"1":"청강","2":"뇌문검","3":"창공","4":"운뢰","5":"창천"},"catalyst":{"1":"분홍 원석","2":"연성 촉매석","3":"불씨를 품은 결정","4":"용의 심장석","5":"현자의 촉매"},"whip":{"1":"붉은 가죽끈","2":"가시덩굴 채찍","3":"혈맥","4":"박쥐 뼈마디","5":"진홍 서약"},"softsword":{"1":"버들가지","2":"청사검","3":"요대검","4":"매골검","5":"백매"},"flask":{"1":"코르크 시약병","2":"구리 테 플라스크","3":"증류 구체병","4":"불씨 심장병","5":"현자의 결정병"},"mace":{"1":"종지기 망치","2":"순례자의 철퇴","3":"은빛 날개","4":"태양 문장","5":"천상의 판결"},"scepter":{"1":"의전 지휘봉","2":"서임의 홀","3":"사자 머리 왕홀","4":"일곱 별의 왕홀","5":"새벽 왕관"},"armillary":{"1":"수도원의 관측구","2":"오각의 궤도","3":"가시 고리 천구","4":"갇힌 정오","5":"다이슨 스피어"},"witchring":{"1":"첫 주문의 반지","2":"세 보석 고리","3":"가시나무 언약","4":"별 헤는 손가락","5":"붉은 오망의 인장"},"revolver":{"1":"지급품 리볼버","2":"걸리는 공이치기","3":"수도경찰청 제식 권총","4":"에버윈터 가문의 결투총","5":"불발되지 않는 한 발"},"runeblade":{"1":"견습 마검사의 검","2":"붉은 룬의 검","3":"불과 서리의 칼날","4":"외부 서클의 검","5":"황혼을 가른 검"},"maul":{"1":"돌아온 자의 망치","2":"톱니 이빨","3":"초승달 각인","4":"자백의 추","5":"여신이 맡긴 무게"},"knightblade":{"1":"견습 기사의 대검","2":"붉은 망토의 서약","3":"소드 마스터의 검","4":"심마를 누른 칼","5":"군단을 가른 칼"},"manarod":{"1":"빚쟁이의 지팡이","2":"크로이츠의 유품","3":"총지배인의 지휘봉","4":"마탑주의 홀","5":"황금 관문의 열쇠"},"roundshield":{"1":"D급 지급 방패","2":"세 줄 원판","3":"라임 돌기 방패","4":"녹갈 성벽","5":"불가침(不可侵)"},"longsword":{"1":"회복기의 장검","2":"초승의 칼","3":"반달 코등이","4":"달그림자 장검","5":"백야(白夜)"},"wand":{"1":"연습용 마법봉","2":"푸른 결정봉","3":"뇌문 지휘봉","4":"마탑 인장봉","5":"뇌제의 홀"}};

// r108 catalog-v5-r108.json 정본 40인 캐릭터 파티 역할(dps/healer)
const HERO_ROLES = {"estea":"dps","ruri":"dps","chloe":"dps","narang":"dps","rozelin":"healer","moyongseol":"dps","historie":"healer","yuri":"dps","seodohee":"dps","dangnarin":"dps","baekriyeon":"dps","ophelia":"dps","citrina":"dps","cecilia":"healer","elise":"dps","noah":"dps","suu":"dps","eliarnes":"dps","yuhaneul":"dps","lulu":"dps","pina":"healer","luna":"healer","batty":"healer","edes":"dps","ami":"dps","goeunha":"dps","sia":"dps","jupiter":"healer","alice":"dps","hayeon":"dps","stella":"dps","ariel":"dps","via":"dps","seris":"dps","rene":"dps","lily":"dps","lucia":"dps","yangmira":"healer","yuyerang":"dps","baekjagyeong":"dps"};

// PCK r106 원문(stat_block/skill_system/character/shot_behavior/ami_s2/chloe_s8/edes_s8/rene_s8/seris_p4) +
// 60Hz VoxelSim-Next(combat-kernel.mjs) 35명 전수 제어 탄력도(e20/e55) + 실게임 골든 평타 지분 기반 실전 공격속도 프로필
export const HERO_ATTACK_SPEED_PROFILES = Object.freeze({
  ami:        { e20: 0.224, e55: 0.078, uptimeMult: 0.90, theoreticalBase: 0.56, isMelee: true,  triggers: ['cd_by_aspd:ami_s2', 'ami_combo'], reason: '펀치!(ami_s2) 쿨타임이 공속에 반비례하나, r111 권성 500연타(ami_s5) 자가 공속 보너스로 공속 상한(3.0x)에 빠르게 도달해 추가 공속 탄력도가 감쇠합니다(60Hz 실측 e20=0.224, e55=0.078).' },
  alice:      { e20: 0.784, e55: 0.784, uptimeMult: 0.78, theoreticalBase: 0.65, isMelee: false, triggers: ['cdr_to_mag'], reason: '쿨감이 전부 마법 공격력으로 전환(cdr=0% 고정)되고 r111 평타 쿨감·세 갈래 고백 연계가 강화돼 전 캐릭터 최고 수준의 공속 핵심 딜러입니다(60Hz 실측 e20=0.784, e55=0.784).' },
  yuri:       { e20: 0.477, e55: 0.297, uptimeMult: 0.72, theoreticalBase: 0.52, isMelee: true,  triggers: ['basic_power:4.0', 'u_dagger_feast'], reason: '전 캐릭터 최고 기본 공격 배율(BASIC_POWER 4.0)을 보유해 평타 비중이 높으나, 근접 추격·회피 다운타임 및 고쿨감 시 스킬 시전 점유 감쇠가 적용됩니다.' },
  hayeon:     { e20: 0.463, e55: 0.173, uptimeMult: 0.68, theoreticalBase: 0.48, isMelee: true,  triggers: ['fury_gen'], reason: '저·중쿨감 구간에서는 평타가 분노 수급→s1 회전을 가속해 공속 효율이 높지만(실게임 평타 12~22%), 고쿨감일수록 스킬 자체 회전 비중이 커져 효율이 빠르게 감쇠합니다.' },
  yuhaneul:   { e20: 0.366, e55: 0.249, uptimeMult: 0.74, theoreticalBase: 0.44, isMelee: true,  triggers: ['yuhaneul_bolt_aspd', 'u_grip_left'], reason: '뇌정검 평타·번개 모션(yuhaneul_bolt)이 공속에 연동되고 실게임 평타 지분도 20.5%로 준수하지만, 근접 무빙·패턴 회피 다운타임만큼 감쇠됩니다.' },
  baekriyeon: { e20: 0.332, e55: 0.181, uptimeMult: 0.72, theoreticalBase: 0.40, isMelee: true,  triggers: ['sal_gauge'], reason: '평타 적중이 살기(sal_gauge) 스택 축적에 기여해 중상위 실전 공속 효율을 보이나, 근접 이동 및 쿨감 상승 시 스킬 모션 점유로 감쇠됩니다.' },
  edes:       { e20: 0.233, e55: 0.175, uptimeMult: 0.78, theoreticalBase: 0.36, isMelee: false, triggers: ['turret_cap:edes_s8', 'count_per_aspd:edes_s1x'], reason: '전탄난사(edes_s8, 상한 4.0x)·강화 개틀링(공속 0.6당 +2발) 채용 시 공속 핵심 캐릭으로 급상승하며, 일반 포격 세팅에서는 중위권 효율을 보입니다.' },
  chloe:      { e20: 0.182, e55: 0.096, uptimeMult: 0.78, theoreticalBase: 0.38, isMelee: false, triggers: ['basic_during_cast:chloe_s8', 'u_bow_oath', 'u_bow_trio'], reason: '정령궁 각성(chloe_s8) 채용 시 스킬 시전 중에도 평타가 동시 발사(overlay_basic)돼 공속 효율이 크게 오르지만, 화살비 등 순수 광역 스킬 빌드에서는 효율이 낮습니다.' },
  suu:        { e20: 0.348, e55: 0.232, uptimeMult: 0.64, theoreticalBase: 0.38, isMelee: false, triggers: [], reason: '원거리 평타 가동률은 안정적(실게임 15.5%)이나 주력 딜은 광역 언령·불사조 스킬에 집중돼 중간 수준의 실전 공속 효율을 보입니다.' },
  citrina:    { e20: 0.356, e55: 0.205, uptimeMult: 0.62, theoreticalBase: 0.38, isMelee: false, triggers: [], reason: '스킬 쿨타임 사이 원거리 평타 비중이 일정 수준 있으나, 대균열 다수전에서는 광역 연금 스킬 비중이 커져 실전 공속 효율이 중위권으로 감쇠됩니다.' },
  seodohee:   { e20: 0.331, e55: 0.212, uptimeMult: 0.58, theoreticalBase: 0.36, isMelee: true,  triggers: ['u_axe_taisan'], reason: '실게임 평타 지분은 11.8% 수준이며 핵심 딜은 HP 비례 광역 스킬에 집중됩니다. 근접 이동 다운타임이 커서 중하위권 공속 효율입니다(태산압정 시 소폭 상승).' },
  noah:       { e20: 0.331, e55: 0.132, uptimeMult: 0.58, theoreticalBase: 0.36, isMelee: true,  triggers: [], reason: '스킬 시전 모션 점유율(36~57%)이 높고 대균열 광역 스킬 비중이 압도적이어서(실게임 평타 4~12%), 쿨감이 오를수록 실전 공속 효율이 크게 줄어듭니다.' },
  elise:      { e20: 0.263, e55: 0.136, uptimeMult: 0.62, theoreticalBase: 0.34, isMelee: true,  triggers: ['u_whip_bat_basic'], reason: '단일전에서는 평타·박쥐 연계 비중이 있으나 대균열 광역전 및 고쿨감 구간에서는 흡혈 스킬 시전 비중이 커져 실전 공속 효율이 중하위권입니다.' },
  moyongseol: { e20: 0.258, e55: 0.154, uptimeMult: 0.56, theoreticalBase: 0.32, isMelee: true,  triggers: ['u_sword_crescent'], reason: '비검진·절대영도 등 스킬 시전 비중이 높고(실게임 평타 13.2%) 근접 무빙 다운타임이 겹쳐 실전 공속 효율은 중하위권입니다.' },
  rozelin:    { e20: 0.378, e55: 0.224, uptimeMult: 0.44, theoreticalBase: 0.40, isMelee: false, triggers: ['support_role', 'u_staff_wings'], reason: '보조 역할 특성상 치유·성역 시전 중 평타가 중단되며(실게임 균열 평타 6~14%), 파티 기여 핵심은 쿨감·공격력(치유/심판의 메아리)이라 공속 우선순위가 낮습니다.' },
  historie:   { e20: 0.485, e55: 0.365, uptimeMult: 0.38, theoreticalBase: 0.46, isMelee: false, triggers: ['support_role'], reason: '보조 스킬(복구 패치·오버클럭·취약점 스캔)이 딜이 없어 본체 딜 내 평타 비율은 높으나, 실제 파티 기여 핵심은 쿨감·드론·버프 가동률이라 공속 투자 효율이 낮습니다.' },
  pina:       { e20: 0.518, e55: 0.368, uptimeMult: 0.38, theoreticalBase: 0.48, isMelee: false, triggers: ['support_role'], reason: '치유·버프 슬롯 비중이 커 본체 딜 기준 평타 비율은 높지만, 파티 전체 기여 관점에서는 쿨감·치유량·생존 스탯이 공속보다 훨씬 중요합니다(60Hz 실측 e20=0.518, e55=0.368).' },
  cecilia:    { e20: 0.549, e55: 0.367, uptimeMult: 0.36, theoreticalBase: 0.50, isMelee: true,  triggers: ['support_role'], reason: '근접 보조 특성상 치유·보호막 시전 및 보스 회피 다운타임이 크며, 본체 평타보다 쿨감·체력·파티 딜증 유지가 핵심이라 실전 공속 효율이 낮습니다.' },
  luna:       { e20: 0.469, e55: 0.355, uptimeMult: 0.40, theoreticalBase: 0.46, isMelee: true,  triggers: ['support_role'], reason: '공격 스킬 슬롯이 적어 본체 딜에서는 평타 비중이 크지만, 근접 보조 운용 시 치유·회피 다운타임 감쇠로 실제 공속 투자 효율은 제한적입니다.' },
  batty:      { e20: 0.352, e55: 0.208, uptimeMult: 0.50, theoreticalBase: 0.38, isMelee: false, triggers: ['support_role', 'batty_gauge'], reason: '정수·물감 게이지(batty_gauge) 수급에 평타가 일부 기여(실게임 14~23%)하지만, 보조 딜증(+44~68%) 핵심은 스킬 쿨감·가동률이라 중간 이하 효율입니다.' },
  jupiter:    { e20: 0.469, e55: 0.333, uptimeMult: 0.38, theoreticalBase: 0.44, isMelee: true,  triggers: ['support_role'], reason: '근접 성기사 보조 특성상 방어·도발·치유 시전 및 이동 손실이 크며, 쿨감·생존 스탯 대비 실전 공속 우선순위가 낮습니다.' },
  dangnarin:  { e20: 0.217, e55: 0.116, uptimeMult: 0.54, theoreticalBase: 0.28, isMelee: false, triggers: [], reason: '독 DoT 중첩과 폭발 스킬이 딜의 대부분을 차지해 평타 기여가 미미하며, 무빙·시전 점유 감쇠 후 실전 공속 효율이 하위권입니다.' },
  narang:     { e20: 0.215, e55: 0.138, uptimeMult: 0.50, theoreticalBase: 0.26, isMelee: false, triggers: ['summoner'], reason: '곰·늑대·부엉이·수호신 소환수는 고유 공격 주기를 따르며 본체 공속의 영향을 받지 않아, 본체 공속 투자 효율이 매우 낮습니다(60Hz 실측 e20=0.215, e55=0.138).' },
  goeunha:    { e20: 0.244, e55: 0.097, uptimeMult: 0.44, theoreticalBase: 0.28, isMelee: true,  triggers: ['swap_cdr'], reason: '교대 쿨감(swap_cdr) 패시브로 스킬을 쉴 새 없이 연쇄 시전해(실게임 평타 4.9%) 평타를 칠 틈이 거의 없으며 실전 공속 효율이 매우 낮습니다.' },
  lulu:       { e20: 0.157, e55: 0.095, uptimeMult: 0.56, theoreticalBase: 0.24, isMelee: false, triggers: ['lulu_beam_aspd'], reason: '광선 모션 일부가 공속에 연동되지만 전체 딜의 90%+가 스킬·그림자 연계에서 나오므로(실게임 평타 8.9%) 실전 공속 효율이 매우 낮습니다.' },
  estea:      { e20: 0.346, e55: 0.199, uptimeMult: 0.34, theoreticalBase: 0.30, isMelee: true,  triggers: ['u_claw_heart_optional'], reason: '일반 세팅에서는 스킬·화상 비중이 93~99%(실게임 평타 1.3~7.2%)로 공속 효율이 극히 낮습니다. 단 전용 각인 [진룡의 심장] 장착 시에만 실전 효율이 급상승합니다.' },
  eliarnes:   { e20: 0.136, e55: 0.050, uptimeMult: 0.52, theoreticalBase: 0.20, isMelee: true,  triggers: [], reason: '낙인 부여·폭발 스킬 순환이 딜의 93%+를 차지하고(실게임 평타 5.7~6.8%) 스킬 시전 점유가 높아 실전 공속 효율이 최하위권입니다.' },
  ophelia:    { e20: 0.135, e55: 0.072, uptimeMult: 0.50, theoreticalBase: 0.20, isMelee: false, triggers: ['summoner'], reason: '장군·병사 소환수는 본체 공속과 무관하며 본체도 스킬 시전 비중이 92%+라(실게임 평타 7.2%) 공속 투자 효율이 거의 없습니다.' },
  ruri:       { e20: 0.141, e55: 0.095, uptimeMult: 0.34, theoreticalBase: 0.20, isMelee: false, triggers: [], reason: '스킬 시전 모션 점유율이 56~85%에 달해 실전 대균열 평타 지분이 0~4%에 불과합니다. 공속은 사실상 최하위 스탯입니다.' },
  sia:        { e20: 0.090, e55: 0.015, uptimeMult: 0.35, theoreticalBase: 0.18, isMelee: false, triggers: ['clone_caster'], reason: '분신 연계 스킬 연사가 딜의 99%+를 차지하며 실게임 균열 평타 지분이 0.8%로 전 캐릭터 최저 수준입니다. 공속 투자 효율이 거의 0%에 가깝습니다.' },
  ariel:      { e20: 0.340, e55: 0.210, uptimeMult: 0.72, theoreticalBase: 0.40, isMelee: false, triggers: ['hurt_speed_stack', 'u_revolver_chop'], reason: '권총·체술 연계 및 피격 시 공속 스택(ariel_p3), [당수](u_revolver_chop) 3타 발사 연계로 중상위권 실전 공속 효율을 보입니다.' },
  via:        { e20: 0.175, e55: 0.095, uptimeMult: 0.52, theoreticalBase: 0.25, isMelee: false, triggers: [], reason: '광역 원소 스킬 연쇄와 MP 순환(마녀의 고통·우울)이 딜의 대부분을 차지해 고쿨감 구간에서는 실전 공속 효율이 하위권입니다.' },
  stella:     { e20: 0.165, e55: 0.088, uptimeMult: 0.50, theoreticalBase: 0.24, isMelee: false, triggers: [], reason: '유성·성흔·천구 광역 스킬 시전 비중이 압도적으로 높아 실전 평타 지분 및 공속 투자 효율이 하위권입니다.' },
  seris:      { e20: 0.201, e55: 0.170, uptimeMult: 0.70, theoreticalBase: 0.29, isMelee: true,  triggers: ['basic_mag_add:seris_p4', 'seris_s6b'], reason: '룬검 베기(물리 420% + 문무겸비 마법 147% 혼합)와 대전사의 문장(+15%)·나이트메어(+15%)로 평타 기여가 있으나, 화룡쌍검·메테오·내면세계 등 스킬 비중이 높아 중위권 실전 공속 효율을 보입니다(60Hz 실측 e20=0.201, e55=0.170).' },
  rene:       { e20: 0.128, e55: 0.052, uptimeMult: 0.72, theoreticalBase: 0.32, isMelee: true,  triggers: ['basic_during_cast:rene_s8', 'atk_speed_cap:4.0', 'basic_single_amp:rene_s8', 'u_maul_trail', 'u_maul_expose'], reason: '기본 빌드(깡! 등)에서는 근접 회피·hold_attack 영향으로 공속 효율이 낮으나(e20=0.128, e55=0.052), 궁극기 가속(rene_s8: 시전 중 평타 오버레이 + 공속 상한 4.0x + 단일 평타 증폭) 장착 시 공속 핵심 딜러(e20=0.391~0.517, e55=0.340~0.431)로 급상승합니다.' },
  lily:       { e20: 0.145, e55: 0.025, uptimeMult: 0.62, theoreticalBase: 0.24, isMelee: true,  triggers: ['lily_s8_all_aoe'], reason: '기사 대검 스킬(단죄·돌격·군단) 순환 비중이 압도적이어서 고쿨감일수록 평타 기여가 빠르게 줄어듭니다(60Hz 실측 e20=0.145, e55=0.025). 마라 개방(lily_s8) 시 평타 범위화가 붙지만 스킬·쿨감 우선순위가 훨씬 높습니다.' },
  lucia:      { e20: 0.020, e55: 0.020, uptimeMult: 0.45, theoreticalBase: 0.15, isMelee: false, triggers: ['lucia_coin_basic'], reason: '평타는 코인(+4) 수급 보조 역할이며 전체 화력의 대부분이 사략 포격(s4)·역중력(s2)·잭팟 배율에 집중됩니다(60Hz 실측 e20=0.020, e55=0.020). 공속보다 마공·치피·쿨감이 핵심입니다.' },
  yangmira:   { e20: 0.527, e55: 0.309, uptimeMult: 0.42, theoreticalBase: 0.48, isMelee: true,  triggers: ['support_role'], reason: '방패 치기(s1)·보호막(s2)·절대 방벽(s8) 사이 평타 비중은 보조 중 높은 편이나(60Hz 실측 e20=0.527, e55=0.309), 파티 기여 핵심은 쿨감·체력·물공(보호막 계수)이므로 공속은 후순위입니다.' },
  yuyerang:   { e20: 0.106, e55: 0.020, uptimeMult: 0.60, theoreticalBase: 0.22, isMelee: true,  triggers: ['def_to_phys:yuyerang_p1', 'armor_pen:yuyerang_p3'], reason: '검무: 월하·만월·일섬 등 고계수 스킬 회전과 방어→물공 전환·방어 관통이 화력 핵심이며 고쿨감 구간 평타 비중이 매우 낮습니다(60Hz 실측 e20=0.106, e55=0.020).' },
  baekjagyeong: { e20: 0.097, e55: 0.035, uptimeMult: 0.52, theoreticalBase: 0.22, isMelee: false, triggers: ['u_wand_bare'], reason: '연쇄 번개·뇌전 폭풍·마탑 전개 등 광역 마법 스킬 연사가 딜의 90%+를 차지합니다(60Hz 실측 e20=0.097, e55=0.035). [뇌제의 맨손] 사용 시에만 평타 연쇄 기여가 소폭 생깁니다.' },
});

/**
 * 캐릭터별 실전 공격속도 계수(`realAttackSpeedWeight`) 및 다운타임 감쇠 분석 반환
 * - 실제 쿨감(cdr), 장착 스킬 프리셋(chloe_s8/edes_s8/ami_s2), 장착 고유효과(u_claw_heart 등) 반영
 */
export function getHeroAttackSpeedProfile(heroId, options = {}) {
  const base = HERO_ATTACK_SPEED_PROFILES[heroId] ?? {
    e20: 0.22, e55: 0.14, uptimeMult: 0.62, theoreticalBase: 0.30, isMelee: false, triggers: [],
    reason: '일반적인 스킬·평타 혼합 구조로 실전 무빙 및 시전 점유 감쇠가 적용됩니다.',
  };
  const cdr = clamp(Number(options.cdr ?? 0.25), 0, CDR_CAP);
  const loadout = Array.isArray(options.activeLoadout) ? options.activeLoadout : null;
  const uniques = options.uniques && typeof options.uniques === 'object' ? options.uniques : null;

  // CDR 보간: 20% -> 55% 구간 선형 보간, 55% 초과 시 완만 감쇠 (단 alice는 cdr=0 고정, ami는 cd_by_aspd로 유지)
  // 레네 가속(rene_s8) 장착 시 60Hz 실측 가속 커브(withS8 / withS8AndTrail) 직접 사용
  const isReneS8 = heroId === 'rene' && Boolean(loadout?.includes('rene_s8'));
  const isReneTrail = isReneS8 && Boolean(uniques?.u_maul_trail);
  const effE20 = isReneTrail ? 0.517 : (isReneS8 ? 0.391 : base.e20);
  const effE55 = isReneTrail ? 0.431 : (isReneS8 ? 0.340 : base.e55);

  let eCdr;
  if (heroId === 'alice') {
    eCdr = effE20;
  } else if (cdr <= 0.20) {
    eCdr = effE20 + (0.20 - cdr) * Math.max(0, (effE20 - effE55) * 0.4);
  } else if (cdr <= 0.55) {
    const t = (cdr - 0.20) / 0.35;
    eCdr = effE20 + (effE55 - effE20) * t;
  } else {
    const extraT = (cdr - 0.55) / 0.20;
    const floorVal = (heroId === 'ami' || isReneS8) ? effE55 * 0.96 : effE55 * 0.72;
    eCdr = effE55 + (floorVal - effE55) * extraT;
  }

  let specialBonus = 0;
  let theoreticalBonus = 0;
  const activeNotes = [];

  if (heroId === 'chloe' && loadout?.includes('chloe_s8')) {
    specialBonus += 0.13;
    theoreticalBonus += 0.12;
    activeNotes.push('정령궁 각성(chloe_s8) 장착: 시전 중 평타 오버레이 적용');
  }
  if (heroId === 'edes' && loadout?.includes('edes_s8')) {
    specialBonus += 0.10;
    theoreticalBonus += 0.10;
    activeNotes.push('전탄난사(edes_s8) 장착: 강화 개틀링 공속 탄수 증가 & 상한 4.0x');
  }
  if (heroId === 'ami' && loadout && loadout.filter(Boolean).length >= 3 && !loadout.includes('ami_s2')) {
    specialBonus -= 0.14;
    activeNotes.push('펀치!(ami_s2) 미장착 상태: 평타·콤보 스택 중심으로 공속 효율 감소');
  }
  if (heroId === 'estea' && uniques?.u_claw_heart) {
    specialBonus += 0.15;
    theoreticalBonus += 0.14;
    activeNotes.push('진룡의 심장 장착: 진룡화 중 시전과 무관하게 평타 지속 발사');
  }
  if (heroId === 'chloe' && (uniques?.u_bow_oath || uniques?.u_bow_trio)) {
    specialBonus += 0.04;
    activeNotes.push('평타 트리거 전용 고유효과 장착');
  }
  if (heroId === 'seodohee' && uniques?.u_axe_taisan) {
    specialBonus += 0.04;
    activeNotes.push('태산압정 장착: 거산 중 평타 충격파 연동');
  }
  if (isReneS8) {
    specialBonus += 0.02;
    theoreticalBonus += 0.16;
    activeNotes.push('가속(rene_s8) 장착: 시전 중 평타 오버레이 · 공속 상한 4.0x · 단일 평타 2.0x (60Hz 실측 e20=0.408, e55=0.367)');
  }
  if (heroId === 'rene' && uniques?.u_maul_trail) {
    if (!isReneS8) specialBonus += 0.03;
    theoreticalBonus += 0.04;
    activeNotes.push('질주하는 신앙 장착: 가속 단일 평타 2.5x 강화 (60Hz 실측 e20=0.431, e55=0.399)');
  }
  if (heroId === 'rene' && uniques?.u_maul_expose) {
    specialBonus += 0.03;
    activeNotes.push('약점 전파 장착: 약점 공략 중 평타 피해 증폭');
  }
  if (heroId === 'seris' && loadout?.includes('seris_s6')) {
    activeNotes.push('나이트메어!(seris_s6b) 생존 중 공속 +15% 연동');
  }
  // u_cw_flurry / u_glove_double의 평타 추가타·충격파는 evaluateExpectedDps의 basicExtra/nonWeaponBasic에서 직접 계산하므로
  // 여기서 realAttackSpeedWeight를 올려 스킬 비중(ws120)을 깎는 음수 DPS 왜곡을 방지한다.

  const realAttackSpeedWeight = clamp(eCdr * base.uptimeMult + specialBonus, 0.008, 0.58);
  const theoreticalWeight = clamp(Math.max(base.theoreticalBase + theoreticalBonus, realAttackSpeedWeight * 1.15), 0.12, 0.72);
  const downtimeAttenuation = realAttackSpeedWeight / theoreticalWeight;
  const downtimeAttenuationPct = Math.round((1 - downtimeAttenuation) * 1000) / 10;
  const tier = realAttackSpeedWeight >= 0.24 ? 'core' : (realAttackSpeedWeight >= 0.13 ? 'medium' : 'low');
  const tierLabel = tier === 'core' ? '공속 핵심' : (tier === 'medium' ? '공속 보통' : '공속 비추천');

  return {
    heroId,
    tier,
    tierLabel,
    isMelee: base.isMelee,
    e20: base.e20,
    e55: base.e55,
    uptimeMult: base.uptimeMult,
    realAttackSpeedWeight: Math.round(realAttackSpeedWeight * 10000) / 10000,
    theoreticalWeight: Math.round(theoreticalWeight * 10000) / 10000,
    downtimeAttenuation: Math.round(downtimeAttenuation * 1000) / 1000,
    downtimeAttenuationPct,
    specialTriggers: base.triggers,
    activeNotes,
    reason: activeNotes.length > 0 ? `${base.reason} (${activeNotes.join('; ')})` : base.reason,
  };
}

// 역매핑: 전용 무기 baseId -> heroId
const BASE_TO_HERO = Object.fromEntries(
  Object.entries(exclusiveWeapons).map(([heroId, baseId]) => [baseId, heroId]),
);

// 역매핑: 고유 효과 uniqueId -> heroId (전용 무기 고유 효과인 경우)
function charOfUnique(uid) {
  const d = uniqueEffects[uid];
  if (!d || !d.base) return null;
  return BASE_TO_HERO[d.base] ?? null;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function godotRound(v) {
  return Math.sign(v) * Math.round(Math.abs(v));
}

export function equipStep(lv) {
  const n = Math.max(1, Math.trunc(Number(lv) || 1));
  let out = levels[0];
  for (const s of levels) {
    if (s <= n) out = s;
  }
  return out;
}

export function tierOfItemLevel(ilvl) {
  const n = equipStep(ilvl);
  let t = 1;
  for (let i = 0; i < TIER_FIRST_STEP.length; i += 1) {
    if (n >= TIER_FIRST_STEP[i]) t = i + 1;
  }
  return t;
}

export function isExclusiveBase(baseId) {
  return Object.hasOwn(baseItems, baseId) && baseItems[baseId].slot === 'weapon' && !COMMON_WEAPONS.includes(baseId);
}

export function isBaseUsableByHero(baseId, heroId) {
  const def = baseItems[baseId];
  if (!def) return false;
  if (def.slot !== 'weapon' || COMMON_WEAPONS.includes(baseId)) return true;
  return exclusiveWeapons[heroId] === baseId;
}

/**
 * 캐릭터 공격 유형 분류 헬퍼 (순수 물리 / 순수 마법 / 물리·마법 하이브리드)
 */
export function getHeroAttackProfile(heroOrId) {
  const hero = typeof heroOrId === 'string' ? HERO_MAP.get(heroOrId) : heroOrId;
  const atkType = hero?.attackType ?? '';
  const hasPhys = atkType.includes('물리');
  const hasMag = atkType.includes('마법');
  const isHybrid = hasPhys && hasMag;
  return {
    isPhysical: hasPhys && !hasMag,
    isMagical: hasMag && !hasPhys,
    isHybrid,
  };
}

// 세리스 스킬별 물리/마법 계수 비중 (r106-mechanics-diff.md §3.4 원문 기준)
const SERIS_SKILL_HYBRID_MIX = Object.freeze({
  seris_s1: { phys: 1.0, mag: 0.0, w: 1.05 }, // 화룡쌍검 (물리)
  seris_s2: { phys: 0.0, mag: 1.0, w: 1.00 }, // 메테오 (마법)
  seris_s3: { phys: 1.0, mag: 0.0, w: 0.90 }, // 블리자드 (물리)
  seris_s4: { phys: 0.5, mag: 0.5, w: 1.35 }, // 극대소멸주문 (물50:마50)
  seris_s5: { phys: 0.5, mag: 0.5, w: 0.20 }, // 외부 서클 발현 (버프 + 공명 혼합)
  seris_s6: { phys: 1.0, mag: 0.0, w: 1.00 }, // 나이트메어! (물리)
  seris_s7: { phys: 0.45, mag: 0.55, w: 1.10 }, // 황혼보다 더 어두운자여 (물50:마50 + 마법 장판)
  seris_s8: { phys: 0.0, mag: 1.0, w: 1.25 }, // 내면세계 현현 (마법)
});

/**
 * 하이브리드(세리스) 물리·마법 실효 공격력 가중치 반환
 * - 주의: stats.phys_atk에는 이미 seris_p2(mag_to_phys) 전환분이 합산되어 있다.
 */
export function getHybridAttackWeights(heroId, activeLoadout = null) {
  const profile = getHeroAttackProfile(heroId);
  if (!profile.isHybrid) {
    return profile.isPhysical ? { wPhys: 1.0, wMag: 0.0 } : { wPhys: 0.0, wMag: 1.0 };
  }
  const lo = Array.isArray(activeLoadout) ? activeLoadout.filter(s => Object.hasOwn(SERIS_SKILL_HYBRID_MIX, s)) : [];
  if (lo.length === 0) {
    return { wPhys: 0.51, wMag: 0.49 };
  }
  // 평타(seris_basic: 물 4.2 + seris_p4 마 1.47 => 물 74% : 마 26%) 기본 기여 포함
  let physSum = 0.74 * 0.65;
  let magSum = 0.26 * 0.65;
  for (const sid of lo) {
    const m = SERIS_SKILL_HYBRID_MIX[sid];
    physSum += m.phys * m.w;
    magSum += m.mag * m.w;
  }
  const total = physSum + magSum;
  if (total <= 0) return { wPhys: 0.51, wMag: 0.49 };
  return {
    wPhys: Math.round((physSum / total) * 1000) / 1000,
    wMag: Math.round((magSum / total) * 1000) / 1000,
  };
}

/**
 * 추천·분배용 주공격력(물리/마법/하이브리드) 일치 무기 판별
 * - 인게임은 범용 검/지팡이 교차 장착을 허용하지만 주공격력이 0이 되므로 추천 후보에서 차단한다.
 * - 하이브리드(세리스)는 물리·마법 범용 무기 모두 허용(전용 무기 runeblade가 양쪽 atk 부여로 최우선).
 */
export function isWeaponMatchingHeroAttackType(baseId, heroId) {
  if (!isBaseUsableByHero(baseId, heroId)) return false;
  const def = baseItems[baseId];
  if (!def || def.slot !== 'weapon') return true;
  if (!COMMON_WEAPONS.includes(baseId)) return exclusiveWeapons[heroId] === baseId;
  const { isPhysical, isHybrid } = getHeroAttackProfile(heroId);
  if (isHybrid) return true;
  if (baseId === 'common_phys') return isPhysical;
  if (baseId === 'common_mag') return !isPhysical;
  return true;
}

export function getAffixRange(affixId, itemLevel) {
  const def = itemAffixes[affixId];
  if (!def) return null;
  const lv = equipStep(itemLevel);
  const raw = def.ranges?.[String(lv)];
  if (!raw) return null;
  // itemAffixes.ranges는 pct의 경우 15.0~25.0 (퍼센트 단위), 내부 Decimal은 0.15~0.25
  const scale = def.fmt === 'pct' ? 0.01 : 1.0;
  return [raw[0] * scale, raw[1] * scale];
}

function upgradeAffixId(id) {
  const s = String(id ?? '');
  return OLD_REACH.has(s) ? 'reach' : s;
}

function upgradeAffixValueV1(affixId, value, itemLevel) {
  if (!Object.hasOwn(AFFIX_V1, affixId) || !Object.hasOwn(itemAffixes, affixId)) return value;
  const tierIdx = tierOfItemLevel(itemLevel) - 1;
  const oldRange = AFFIX_V1[affixId][tierIdx];
  const nowRange = getAffixRange(affixId, itemLevel);
  if (!oldRange || !nowRange) return value;
  const span = oldRange[1] - oldRange[0];
  const pos = span > 0 ? clamp((value - oldRange[0]) / span, 0, 1) : 1;
  const out = nowRange[0] + (nowRange[1] - nowRange[0]) * pos;
  if (itemAffixes[affixId].fmt === 'flat') {
    return clamp(Math.ceil(out - 0.0001), nowRange[0], nowRange[1]);
  }
  return clamp(Math.round(out * 1000) / 1000, nowRange[0], nowRange[1]);
}

function snapAffixValue(affixId, value, itemLevel) {
  if (!Object.hasOwn(AFFIX_V1, affixId) || !Object.hasOwn(itemAffixes, affixId)) return value;
  if (itemAffixes[affixId].fmt === 'flat' || !Number.isFinite(value)) return value;
  const nowRange = getAffixRange(affixId, itemLevel);
  if (!nowRange) return value;
  if (value > nowRange[1] && value <= nowRange[1] + AFFIX_SNAP) return nowRange[1];
  if (value < nowRange[0] && value >= nowRange[0] - AFFIX_SNAP) return nowRange[0];
  return value;
}

function normalizeBossId(rid) {
  const s = String(rid ?? '');
  return WB_OLD_TO_NEW[s] ?? s;
}

export function getItemDisplayName(baseId, itemLevel, grade, enhancement = 0) {
  const lv = equipStep(itemLevel);
  const key = isExclusiveBase(baseId) ? String(tierOfItemLevel(lv)) : String(lv);
  const baseName = ITEM_NAMES[baseId]?.[key]
    ?? (baseItems[baseId]?.label ? `${baseItems[baseId].label} Lv.${lv}` : baseId);
  return enhancement > 0 ? `${baseName} +${enhancement}` : baseName;
}

export function computeFixedStats(baseId, grade, itemLevel, enhancement) {
  const def = baseItems[baseId];
  if (!def) return [];
  const step = levels.indexOf(equipStep(itemLevel));
  const gradeMult = grades[clamp(grade, 1, grades.length) - 1].mult;
  const enhFixedMult = 1 + ENH_FIXED_STEP * clamp(enhancement, 0, ENH_MAX);
  const mult = gradeMult * enhFixedMult;
  const isWeapon = def.slot === 'weapon';
  const isExcl = isExclusiveBase(baseId);
  const out = [];
  for (const [stat, budgetKey, share] of def.stats) {
    let value = share;
    if (budgetKey) {
      value = budgets[budgetKey] * (1.3 ** (step - 3)) * share * mult;
      if (isWeapon && budgetKey === 'atk') {
        value *= step === 0 ? 0.5 : 0.7;
        if (isExcl) value *= 1 + (exclusiveAttackBonus[grade] ?? 0);
      }
      value = Math.floor(value + 0.0001);
    }
    out.push({ stat, value });
  }
  return out;
}

/**
 * ItemDB.affix_pool(slot, used) 정확 구현 (items/item_db.gdc:278-298)
 * 반환: 슬롯에 붙을 수 있고, used에 없는(동일 group 포함 배제) 모든 합법 affixId 배열
 */
export function getLegalReforgeAffixes(slot, otherAffixIds = []) {
  const used = new Set(otherAffixIds);
  const takenGroups = new Set();
  for (const uid of used) {
    const g = itemAffixes[uid]?.group;
    if (g) takenGroups.add(g);
  }
  const result = [];
  for (const [id, def] of Object.entries(itemAffixes)) {
    if (slot && !def.slots.includes(slot)) continue;
    if (used.has(id)) continue;
    if (def.group && takenGroups.has(def.group)) continue;
    result.push(id);
  }
  return result;
}

function toDisplayAmount(affixId, rawDecimal) {
  const def = itemAffixes[affixId];
  if (!def) return rawDecimal;
  return def.fmt === 'pct' ? rawDecimal * 100 : rawDecimal;
}

function toNonNegInt(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
}

function normalizeGid(s) {
  if (typeof s !== 'string' || s.length !== 12) return '';
  const g = s.replace(/-/g, 'q').replace(/_/g, 'Z');
  return /^[A-Za-z0-9]{12}$/.test(g) ? g : '';
}

function normalizeSaveItem(raw, source, ownerHeroId = null, slotHint = null) {
  if (!raw || typeof raw !== 'object') return null;
  const baseId = String(raw.b ?? '');
  if (baseId === 'useal') {
    const grade = clamp(Math.trunc(Number(raw.t) || 5), 4, 7);
    const uid = String(raw.u ?? '');
    const awaken = clamp(Math.trunc(Number(raw.aw) || 0), 0, 5);
    let amp = null;
    if (Array.isArray(raw.amp) && raw.amp.length === 2 && itemAffixes[String(raw.amp[0])]) {
      const aid = String(raw.amp[0]);
      amp = { affixId: aid, rawValue: Number(raw.amp[1]) || 0, displayValue: toDisplayAmount(aid, Number(raw.amp[1]) || 0) };
    }
    return {
      isUseal: true,
      gid: String(raw.i ?? ''),
      source,
      uniqueId: uid,
      uniqueName: uniqueEffects[uid]?.name ?? uid,
      heroId: charOfUnique(uid),
      grade,
      gradeName: grades[grade - 1]?.name ?? String(grade),
      awaken,
      amplification: amp,
      locked: Boolean(raw.k),
    };
  }
  const def = baseItems[baseId];
  if (!def) return null;
  const slot = def.slot;
  const grade = clamp(Math.trunc(Number(raw.t) || 1), 1, grades.length);
  const itemLevel = equipStep(raw.l ?? 1);
  const tier = tierOfItemLevel(itemLevel);
  const enhancement = clamp(Math.trunc(Number(raw.e) || 0), 0, ENH_MAX);
  const enhFixedMult = 1 + ENH_FIXED_STEP * enhancement;
  const enhAffixMult = 1 + ENH_AFFIX_STEP * Math.floor(enhancement / 5);
  const av = Math.trunc(Number(raw.av ?? 1));

  // Affixes (Item.from_dict + _upgrade_ids + _upgrade_values + _snap_values)
  const rawAffixes = Array.isArray(raw.a) ? raw.a : [];
  const lines = [];
  const seenAffix = new Set();
  for (let i = 0; i < rawAffixes.length; i += 1) {
    const entry = rawAffixes[i];
    if (!Array.isArray(entry) || entry.length !== 2) continue;
    const aid = upgradeAffixId(entry[0]);
    const adef = itemAffixes[aid];
    if (!adef) continue;
    let v = Number(entry[1]);
    if (!Number.isFinite(v)) continue;
    if (adef.mode === 'pct' && v > 2.0) continue; // item.gd:571 guard
    if (av < AFFIX_VERSION) v = upgradeAffixValueV1(aid, v, itemLevel);
    v = snapAffixValue(aid, v, itemLevel);
    // Deduplicate legacy skill_reach + basic_reach keeping max
    if (seenAffix.has(aid)) {
      const existing = lines.find(l => l.affixId === aid);
      if (existing && v > existing.rawValue) existing.rawValue = v;
      continue;
    }
    seenAffix.add(aid);
    const range = getAffixRange(aid, itemLevel) ?? [0, v];
    const span = range[1] - range[0];
    const rollPct = span > 0 ? clamp(((v - range[0]) / span) * 100, 0, 100) : 100;
    lines.push({
      index: lines.length,
      affixId: aid,
      name: adef.name,
      stat: adef.stat,
      mode: adef.mode,
      fmt: adef.fmt,
      rawValue: v,
      effectiveValue: v * enhAffixMult,
      displayRaw: toDisplayAmount(aid, v),
      displayEffective: toDisplayAmount(aid, v * enhAffixMult),
      min: range[0],
      max: range[1],
      effectiveMin: range[0] * enhAffixMult,
      effectiveMax: range[1] * enhAffixMult,
      rollPct: Math.round(rollPct * 10) / 10,
      isReforgedLine: false,
    });
  }

  let rfLine = Number.isInteger(raw.r) ? raw.r : (typeof raw.r === 'number' ? Math.trunc(raw.r) : -1);
  if (rfLine < 0 || rfLine >= lines.length) rfLine = -1;
  if (rfLine >= 0 && lines[rfLine]) lines[rfLine].isReforgedLine = true;
  const rfCount = Math.max(0, Math.trunc(Number(raw.rc) || 0));

  const rawGidStr = String(raw.i ?? '');
  const validGid = normalizeGid(rawGidStr);
  const gidStr = validGid || rawGidStr;
  const isArmorSlot = SET_SLOTS.includes(slot);
  const setIdRaw = String(raw.s ?? '');
  const uniqueIdRaw = String(raw.u ?? '');
  let uniqueId = null;
  let armorFamily = null;
  let setId = null;
  let canReselect = false;
  let choiceFrom = null;
  let unresolved = null;

  if (isArmorSlot) {
    if (uniqueIdRaw) {
      const uDef = Object.hasOwn(uniqueEffects, uniqueIdRaw) ? uniqueEffects[uniqueIdRaw] : null;
      const validArmorUnique = Boolean(grade >= ARMOR_SET_MIN_GRADE && uDef && uDef.family && uDef.slot === slot);
      if (validArmorUnique) {
        uniqueId = uniqueIdRaw;
        armorFamily = getArmorFamilyForUnique(uniqueId);
        setId = armorFamily;
        if (Array.isArray(raw.ac) && raw.ac.length === 2 && validGid) {
          const acGid = normalizeGid(String(raw.ac[1] ?? ''));
          const oldLegacy = String(raw.ac[0] ?? '');
          if (acGid === validGid && getLegacyArmorUniqueId(oldLegacy, slot) === uniqueId) {
            canReselect = true;
            choiceFrom = oldLegacy;
          }
        }
      } else {
        // item.gd:438-442 — 부위 또는 등급이 맞지 않는 방어구 표식은 미해결로 보관하고 효과에서 제외
        unresolved = {};
        if (raw.u !== undefined) unresolved.u = raw.u;
        if (raw.s !== undefined) unresolved.s = raw.s;
        if (raw.ac !== undefined) unresolved.ac = raw.ac;
      }
    } else if (setIdRaw) {
      if (grade >= ARMOR_SET_MIN_GRADE && armorLegacyMap && Object.hasOwn(armorLegacyMap, setIdRaw)) {
        const mappedUid = getLegacyArmorUniqueId(setIdRaw, slot);
        if (mappedUid && Object.hasOwn(uniqueEffects, mappedUid)) {
          uniqueId = mappedUid;
          armorFamily = getArmorFamilyForUnique(mappedUid);
          setId = armorFamily;
          if (validGid) {
            canReselect = true;
            choiceFrom = setIdRaw;
          }
        }
      } else if (grade >= ARMOR_SET_MIN_GRADE && Object.hasOwn(sets, setIdRaw)) {
        setId = setIdRaw;
        armorFamily = setIdRaw;
        const derivedUid = getArmorUniqueForFamilySlot(setIdRaw, slot);
        if (derivedUid && Object.hasOwn(uniqueEffects, derivedUid)) {
          uniqueId = derivedUid;
        }
      } else {
        unresolved = {};
        if (raw.s !== undefined) unresolved.s = raw.s;
        if (raw.ac !== undefined) unresolved.ac = raw.ac;
      }
    }
  } else if (uniqueIdRaw && grade >= 4) {
    const uDef = Object.hasOwn(uniqueEffects, uniqueIdRaw) ? uniqueEffects[uniqueIdRaw] : null;
    if (uDef && !uDef.family) {
      uniqueId = uniqueIdRaw;
    }
  }

  const armorUniqueVals = (isArmorSlot && uniqueId && armorFamily) ? getArmorUniqueValues(uniqueId, grade) : null;
  const computedUniqueVal = armorUniqueVals
    ? armorUniqueVals.v1
    : (uniqueId && grade >= 4 ? (uniqueValue(uniqueId, grade, 0) ?? 0) : 0);
  // armor_enchant.gd:77-81 — 무료 재선택(canReselect)이 남아 있으면 스크롤 사용 불가 (상호 배타)
  const canUseScroll = Boolean(isArmorSlot && grade >= ARMOR_SCROLL_MIN_GRADE && armorFamily && !canReselect);

  // Seals (g/gt/ga, and grade 8: g2/gt2/ga2)
  const sealSlotCap = grade === 8 ? 2 : 1;
  const seals = [];
  if (SET_SLOTS.includes(slot)) {
    for (let si = 0; si < sealSlotCap; si += 1) {
      const sfx = si === 0 ? '' : '2';
      const bossRaw = raw['g' + sfx];
      if (!bossRaw) continue;
      const bossId = normalizeBossId(bossRaw);
      if (!Object.hasOwn(sealBonuses, bossId) && !Object.hasOwn(riftSeals, bossId)) continue;
      const sealTier = clamp(Math.trunc(Number(raw['gt' + sfx] ?? 0)), 0, 7);
      const ga = raw['ga' + sfx];
      let sealAffixId = null;
      let sealVal = 0;
      if (Array.isArray(ga) && ga.length === 2) {
        const aid = upgradeAffixId(ga[0]);
        if (Object.hasOwn(itemAffixes, aid)) {
          sealAffixId = aid;
          sealVal = Number(ga[1]) || 0;
          if (av < AFFIX_VERSION && sealTier < SEAL_ILVL.length) {
            sealVal = upgradeAffixValueV1(aid, sealVal, SEAL_ILVL[sealTier]);
          }
          if (sealTier < SEAL_ILVL.length) {
            sealVal = snapAffixValue(aid, sealVal, SEAL_ILVL[sealTier]);
          }
        }
      }
      seals.push({
        slotIndex: si,
        id: bossId,
        tier: sealTier,
        affixId: sealAffixId,
        rawValue: sealVal,
        displayValue: sealAffixId ? toDisplayAmount(sealAffixId, sealVal) : 0,
      });
    }
  }

  // Weapon engravings (`us`, Item.from_dict:612-624)
  const usealSlotCap = (slot === 'weapon' && grade >= 4) ? (grade === 8 ? 2 : 1) : 0;
  const engravings = [];
  if (usealSlotCap > 0 && Array.isArray(raw.us)) {
    for (let ui = 0; ui < Math.min(raw.us.length, usealSlotCap); ui += 1) {
      const x = raw.us[ui];
      if (!Array.isArray(x) || x.length < 2) continue;
      const uid = String(x[0] ?? '');
      const ug = clamp(Math.trunc(Number(x[1]) || 5), 5, 7);
      if (!Object.hasOwn(uniqueEffects, uid)) continue;
      const gid = typeof x[2] === 'string' ? x[2] : '';
      const growth = (x.length > 3 && x[3] && typeof x[3] === 'object') ? x[3] : {};
      const awaken = clamp(Math.trunc(Number(growth.aw ?? 0)), 0, 5);
      let amplification = null;
      if (Array.isArray(growth.amp) && growth.amp.length === 2) {
        const aid = upgradeAffixId(growth.amp[0]);
        if (Object.hasOwn(itemAffixes, aid)) {
          const v = Number(growth.amp[1]) || 0;
          amplification = {
            affixId: aid,
            rawValue: v,
            displayValue: toDisplayAmount(aid, v),
          };
        }
      }
      engravings.push({
        id: uid,
        name: uniqueEffects[uid]?.name ?? uid,
        heroId: charOfUnique(uid),
        grade: ug,
        awaken,
        gid,
        amplification,
      });
    }
  }

  const fixedStats = computeFixedStats(baseId, grade, itemLevel, enhancement);
  const name = getItemDisplayName(baseId, itemLevel, grade, 0);
  const displayName = getItemDisplayName(baseId, itemLevel, grade, enhancement);

  return {
    isUseal: false,
    gid: gidStr,
    gidValid: Boolean(validGid),
    source,
    ownerHeroId,
    slotHint: slotHint ?? slot,
    baseId,
    slot,
    slotName: SLOT_NAMES[slot] ?? slot,
    name,
    displayName,
    grade,
    gradeName: grades[grade - 1]?.name ?? String(grade),
    itemLevel,
    tier,
    enhancement,
    enhFixedMult,
    enhAffixMult,
    isExclusive: isExclusiveBase(baseId),
    exclusiveHeroId: BASE_TO_HERO[baseId] ?? null,
    fixedStats,
    lines,
    rfLine,
    rfCount,
    locked: Boolean(raw.k),
    setId,
    setName: setId ? sets[setId].name : null,
    armorFamily,
    canReselect,
    choiceFrom,
    canUseScroll,
    uniqueId,
    uniqueName: uniqueId ? uniqueEffects[uniqueId].name : null,
    uniqueShortName: uniqueId ? uniqueEffects[uniqueId].name : null,
    uniqueFullName: uniqueId ? (uniqueEffects[uniqueId].fullName ?? uniqueEffects[uniqueId].name) : null,
    uniqueValue: computedUniqueVal,
    uniqueDesc: armorUniqueVals ? armorUniqueVals.desc : null,
    unresolved,
    seals,
    engravings,
    conversionItem: toConversionItem({
      baseId, grade, itemLevel, enhancement, lines, setId, uniqueId, engravings, seals,
    }),
  };
}

/**
 * 공식 스펙 환산 모듈(equipment-swap.mjs / spec-conversion.mjs) 입력 규격으로 변환
 */
export function toConversionItem(item) {
  if (!item) return null;
  return {
    baseId: item.baseId,
    grade: item.grade,
    itemLevel: item.itemLevel,
    enhancement: item.enhancement,
    lines: item.lines.map(l => ({
      affixId: l.affixId,
      amount: toDisplayAmount(l.affixId, l.rawValue),
      amountKind: 'roll',
    })),
    setId: item.setId ?? null,
    uniqueId: item.uniqueId ?? null,
    engravings: (item.engravings ?? []).map(e => ({
      id: e.id,
      grade: e.grade,
      awaken: e.awaken ?? 0,
      amplification: e.amplification
        ? {
            affixId: e.amplification.affixId,
            amount: toDisplayAmount(e.amplification.affixId, e.amplification.rawValue),
            amountKind: 'effective',
          }
        : null,
    })),
    seals: (item.seals ?? []).map(s => ({
      id: s.id,
      step: s.tier,
      line: s.affixId
        ? {
            affixId: s.affixId,
            amount: toDisplayAmount(s.affixId, s.rawValue),
            amountKind: 'effective',
          }
        : null,
    })),
  };
}

/**
 * 1. 폴더/파일 목록에서 복셀피아 세이브 파일(`save.json` / `save_2.json` / `save_3.json` / `.bak`) 자동 탐색
 * - FileSystemDirectoryHandle (`showDirectoryPicker`), FileList (`webkitdirectory`), File[] 모두 지원
 * - 설치 폴더(`Voxelpia_OBT_*`) 오선택 감지 및 `%APPDATA%\Voxelpia` 경로 안내 반환
 * - `online_credential.dat` 등 민감 파일은 철저히 무시
 */
export async function findSaveFileInDirectory(dirHandleOrFiles, options = {}) {
  const maxDepth = Number.isInteger(options.maxDepth) ? options.maxDepth : 3;
  const SKIP_DIRS = new Set(['.git', 'node_modules', 'assets', 'shader_cache', 'logs', '__pycache__']);
  const SAVE_FILE_RE = /^save(?:_[23])?\.json(?:\.bak)?$/i;
  const INSTALL_SIGNATURES = new Set(['voxelpia.exe', 'voxelpia.pck', 'override.cfg', 'release.signed.json']);

  const discovered = [];
  let installHintHits = 0;
  let activeSlot = 1;

  function scoreCandidate(fileName, depth, slotPref) {
    const low = fileName.toLowerCase();
    const expectedMain = slotPref <= 1 ? 'save.json' : `save_${slotPref}.json`;
    let base = 0;
    if (low === expectedMain) base = 1000;
    else if (low === 'save.json') base = 900;
    else if (/^save_[23]\.json$/.test(low)) base = 800;
    else if (low === `${expectedMain}.bak`) base = 500;
    else if (low === 'save.json.bak') base = 400;
    else if (/^save_[23]\.json\.bak$/.test(low)) base = 300;
    return base - depth * 10;
  }

  function classifySource(fileName) {
    const low = fileName.toLowerCase();
    if (low.endsWith('.bak')) return 'bak';
    if (low === 'save.json') return 'main';
    return 'slot';
  }

  // Case A: FileSystemDirectoryHandle (Browser File System Access API)
  if (dirHandleOrFiles && typeof dirHandleOrFiles.entries === 'function' && dirHandleOrFiles.kind === 'directory') {
    async function walk(handle, prefix, depth) {
      if (depth > maxDepth) return;
      for await (const [name, entry] of handle.entries()) {
        const low = name.toLowerCase();
        if (low === 'online_credential.dat') continue;
        const rel = prefix ? `${prefix}/${name}` : name;
        if (entry.kind === 'file') {
          if (INSTALL_SIGNATURES.has(low)) installHintHits += 1;
          if (low === 'slot.txt' && depth <= 1) {
            try {
              const f = await entry.getFile();
              const parsed = parseInt((await f.text()).trim(), 10);
              if (parsed >= 1 && parsed <= 3) activeSlot = parsed;
            } catch { /* ignore */ }
          } else if (SAVE_FILE_RE.test(name)) {
            const file = await entry.getFile();
            discovered.push({
              fileName: name,
              relativePath: rel,
              depth,
              file,
              fileHandle: entry,
              sourceKind: classifySource(name),
              size: file.size,
              lastModified: file.lastModified ?? 0,
            });
          }
        } else if (entry.kind === 'directory') {
          if (low === 'releases' || low === 'patches') installHintHits += 1;
          if (!SKIP_DIRS.has(low) && depth < maxDepth) {
            await walk(entry, rel, depth + 1);
          }
        }
      }
    }
    await walk(dirHandleOrFiles, '', 0);
  } else {
    // Case B: FileList, Array<File>, single File, or { files }
    let fileList = [];
    if (dirHandleOrFiles && typeof dirHandleOrFiles.text === 'function' && typeof dirHandleOrFiles.name === 'string') {
      fileList = [dirHandleOrFiles];
    } else if (dirHandleOrFiles && Array.isArray(dirHandleOrFiles.files)) {
      fileList = dirHandleOrFiles.files;
    } else if (dirHandleOrFiles && typeof dirHandleOrFiles[Symbol.iterator] === 'function') {
      fileList = Array.from(dirHandleOrFiles);
    }

    for (const file of fileList) {
      if (!file || typeof file.name !== 'string') continue;
      const name = file.name;
      const low = name.toLowerCase();
      if (low === 'online_credential.dat') continue;
      const rel = (file.webkitRelativePath || name).replace(/\\/g, '/');
      const depth = Math.max(0, rel.split('/').length - 1);
      if (INSTALL_SIGNATURES.has(low) || rel.toLowerCase().includes('/releases/')) installHintHits += 1;
      if (low === 'slot.txt' && depth <= 2 && typeof file.text === 'function') {
        try {
          const parsed = parseInt((await file.text()).trim(), 10);
          if (parsed >= 1 && parsed <= 3) activeSlot = parsed;
        } catch { /* ignore */ }
      }
      if (depth <= maxDepth + 1 && SAVE_FILE_RE.test(name)) {
        discovered.push({
          fileName: name,
          relativePath: rel,
          depth,
          file,
          fileHandle: null,
          sourceKind: classifySource(name),
          size: file.size ?? 0,
          lastModified: file.lastModified ?? 0,
        });
      }
    }
  }

  if (discovered.length === 0) {
    const isInstallFolder = installHintHits > 0;
    return {
      found: false,
      reason: isInstallFolder ? 'installFolderDetected' : 'notFound',
      sourceKind: null,
      fileName: null,
      relativePath: null,
      file: null,
      fileHandle: null,
      candidates: [],
      recommendedPath: RECOMMENDED_SAVE_PATH,
      message: isInstallFolder
        ? `선택한 폴더는 복셀피아 설치 폴더입니다. 실제 세이브는 ${RECOMMENDED_SAVE_PATH} 폴더에 저장됩니다.`
        : `선택한 폴더에서 save.json을 찾지 못했습니다. Windows 기본 세이브 경로(${RECOMMENDED_SAVE_PATH})를 선택해 주세요.`,
    };
  }

  discovered.sort((a, b) => {
    const sa = scoreCandidate(a.fileName, a.depth, activeSlot);
    const sb = scoreCandidate(b.fileName, b.depth, activeSlot);
    if (sb !== sa) return sb - sa;
    return (b.lastModified ?? 0) - (a.lastModified ?? 0);
  });

  const best = discovered[0];
  return {
    found: true,
    reason: 'ok',
    activeSlot,
    sourceKind: best.sourceKind,
    fileName: best.fileName,
    relativePath: best.relativePath,
    file: best.file,
    fileHandle: best.fileHandle,
    candidates: discovered.map(c => ({
      fileName: c.fileName,
      relativePath: c.relativePath,
      sourceKind: c.sourceKind,
      size: c.size,
      lastModified: c.lastModified,
    })),
    recommendedPath: RECOMMENDED_SAVE_PATH,
    message: `${best.relativePath} 세이브 파일을 찾았습니다.`,
  };
}

/**
 * 2. save.json 검증 및 파싱 (sig 및 온라인 인증/감사 필드 철저 무시)
 */
export function parseSaveJson(rawTextOrObject) {
  let raw;
  if (typeof rawTextOrObject === 'string') {
    const cleaned = rawTextOrObject.replace(/^\uFEFF/, '').trim();
    if (!cleaned) throw new Error('빈 세이브 파일입니다.');
    try {
      raw = JSON.parse(cleaned);
    } catch (err) {
      throw new Error(`save.json JSON 파싱 실패: ${err.message}`);
    }
  } else if (rawTextOrObject && typeof rawTextOrObject === 'object' && !Array.isArray(rawTextOrObject)) {
    raw = rawTextOrObject;
  } else {
    throw new TypeError('parseSaveJson에는 JSON 문자열 또는 객체가 필요합니다.');
  }

  const warnings = [];
  const version = Math.trunc(Number(raw.version ?? 0));
  if (version < 4) {
    warnings.push(`세이브 버전이 최신(4)보다 낮습니다 (version=${version}). 일부 필드가 기본값으로 보정됩니다.`);
  }
  if (!raw.progress || typeof raw.progress !== 'object') {
    throw new Error('복셀피아 save.json 형식이 아닙니다 (progress 필드 누락).');
  }

  // Owned heroes
  const ownedSet = new Set();
  const owned = [];
  for (const h of Array.isArray(raw.owned) ? raw.owned : []) {
    const id = String(h);
    if (HERO_MAP.has(id) && !ownedSet.has(id)) {
      ownedSet.add(id);
      owned.push(id);
    }
  }

  // Party, party_sets, raid_party
  const filterHeroes = arr => (Array.isArray(arr) ? arr.map(String).filter(id => HERO_MAP.has(id)) : []);
  const party = filterHeroes(raw.party);
  const partySets = Array.isArray(raw.party_sets) ? raw.party_sets.map(filterHeroes) : [];
  const activePartySet = clamp(Math.trunc(Number(raw.party_set ?? 0)), 0, Math.max(0, partySets.length - 1));
  const raidParty = filterHeroes(raw.raid_party);
  const raidPlayer = HERO_MAP.has(String(raw.raid_player ?? '')) ? String(raw.raid_player) : (raidParty[0] ?? null);
  const raidStep = clamp(Math.trunc(Number(raw.raid_step ?? 0)), 0, 7);

  // Progress per hero (character_progress.gd:266-319)
  const progress = {};
  for (const hero of heroes) {
    const p = raw.progress?.[hero.id];
    const level = clamp(Math.trunc(Number(p?.level ?? 1)), 1, 99);
    const alloc = {};
    let allocSum = 0;
    for (const stat of PRIMARY_STATS) {
      const n = clamp(Math.trunc(Number(p?.alloc?.[stat] ?? 0)), 0, 200);
      alloc[stat] = n;
      allocSum += n;
    }
    const totalStatPoints = (level - 1) * 5;
    if (allocSum > totalStatPoints && p) {
      warnings.push(`${hero.name} 스탯 투자 합(${allocSum})이 레벨 한도(${totalStatPoints})를 초과했습니다.`);
    }

    // Rift transcendence (tr) — only active at level 99 (rift_growth.gdc:124-145)
    const trRaw = p?.tr && typeof p.tr === 'object' ? p.tr : {};
    let trLevel = 0;
    let trXp = 0;
    let trAlloc = {};
    if (level === 99) {
      const trVer = Math.trunc(Number(trRaw.v ?? 1));
      if (trVer < TR_CONSTANTS.SAVE_VERSION && (trRaw.level != null || trRaw.xp != null)) {
        const [movedLv, movedXp] = convertOldTrLevel(trRaw.level ?? 0, trRaw.xp ?? 0);
        trLevel = movedLv;
        trXp = movedXp;
      } else {
        trLevel = clamp(Math.trunc(Number(trRaw.level ?? 0)), 0, TR_CONSTANTS.MAX_LEVEL);
        const needNext = trLevel >= TR_CONSTANTS.MAX_LEVEL ? 0 : trXpNeedFor(trLevel + 1);
        trXp = needNext > 0 ? clamp(Math.trunc(Number(trRaw.xp ?? 0)), 0, Math.max(0, needNext - 1)) : 0;
        if (trRaw.alloc && typeof trRaw.alloc === 'object') {
          for (const statKey of Object.keys(TR_STATS)) {
            const n = clamp(Math.trunc(Number(trRaw.alloc[statKey] ?? 0)), 0, TR_CONSTANTS.STAT_CAP);
            if (n > 0) trAlloc[statKey] = n;
          }
          const check = evaluateTrTiers(trAlloc);
          let valid = check.spent <= trLevel;
          for (let t = 0; t < TR_TIERS.length; t += 1) {
            if (check.tierSums[t] > 0 && !check.tiersOpen[t]) valid = false;
          }
          if (!valid) {
            warnings.push(`${hero.name} 초월 투자(${check.spent}pt)가 초월 레벨(${trLevel}) 또는 단계 해금 조건을 벗어나 초기화되었습니다.`);
            trAlloc = {};
          }
        }
      }
    }
    const trTierInfo = evaluateTrTiers(trAlloc);
    const trNextLevelXp = trLevel >= TR_CONSTANTS.MAX_LEVEL ? 0 : trXpNeedFor(trLevel + 1);
    const trProgressPct = trLevel >= TR_CONSTANTS.MAX_LEVEL
      ? 100
      : (trNextLevelXp > 0 ? Math.round((trXp / trNextLevelXp) * 1000) / 10 : 0);

    const passives = {};
    if (p?.passives && typeof p.passives === 'object') {
      for (const [pid, rk] of Object.entries(p.passives)) {
        const rank = Math.max(0, Math.trunc(Number(rk) || 0));
        if (rank > 0) passives[pid] = rank;
      }
    }
    const ranks = {};
    if (p?.ranks && typeof p.ranks === 'object') {
      for (const [sid, rk] of Object.entries(p.ranks)) {
        ranks[sid] = Math.max(1, Math.trunc(Number(rk) || 1));
      }
    }
    const variants = {};
    if (p?.variants && typeof p.variants === 'object') {
      for (const [sid, arr] of Object.entries(p.variants)) {
        if (Array.isArray(arr)) variants[sid] = arr.map(x => Math.trunc(Number(x) || 0));
      }
    }
    const presets = Array.isArray(p?.presets)
      ? p.presets.slice(0, 2).map(lo => (Array.isArray(lo) ? lo.slice(0, 4).map(String) : ['', '', '', '']))
      : [['', '', '', ''], ['', '', '', '']];
    const preset = clamp(Math.trunc(Number(p?.preset ?? 0)), 0, Math.max(0, presets.length - 1));
    const builds = Array.isArray(p?.builds) ? p.builds.slice(0, 2) : [{}, {}];

    progress[hero.id] = {
      heroId: hero.id,
      owned: ownedSet.has(hero.id),
      level,
      xp: Math.max(0, Math.trunc(Number(p?.xp ?? 0))),
      statPoints: Math.max(0, totalStatPoints - allocSum),
      skillPoints: Math.max(0, Math.trunc(Number(p?.skill_points ?? 0))),
      alloc,
      autoDistribute: Boolean(p?.auto_distribute ?? true),
      tr: {
        level: trLevel,
        xp: trXp,
        alloc: trAlloc,
        spent: trTierInfo.spent,
        available: Math.max(0, trLevel - trTierInfo.spent),
        nextLevelXp: trNextLevelXp,
        progressPct: trProgressPct,
        tierSums: trTierInfo.tierSums,
        tiersOpen: trTierInfo.tiersOpen,
      },
      presets,
      preset,
      activeLoadout: presets[preset] ?? ['', '', '', ''],
      ranks,
      variants,
      passives,
      builds,
    };
  }

  // Equipment (6 slots per hero)
  const equipment = {};
  let equippedItemCount = 0;
  for (const hero of heroes) {
    const eqRaw = raw.equipment?.[hero.id] ?? {};
    const heroEq = {};
    for (const slot of slots) {
      const it = eqRaw[slot] ? normalizeSaveItem(eqRaw[slot], 'equipped', hero.id, slot) : null;
      if (it && !it.isUseal && it.slot === slot) {
        heroEq[slot] = it;
        equippedItemCount += 1;
      } else {
        heroEq[slot] = null;
      }
    }
    equipment[hero.id] = heroEq;
  }

  // Inventory & Stash
  const inventory = [];
  const stash = [];
  const useals = [];
  for (const rawIt of Array.isArray(raw.inventory) ? raw.inventory : []) {
    const it = normalizeSaveItem(rawIt, 'inventory', null, null);
    if (!it) continue;
    if (it.isUseal) useals.push(it);
    else inventory.push(it);
  }
  for (const rawIt of Array.isArray(raw.stash) ? raw.stash : []) {
    const it = normalizeSaveItem(rawIt, 'stash', null, null);
    if (!it) continue;
    if (it.isUseal) useals.push(it);
    else stash.push(it);
  }

  // Meta
  const metaRaw = raw.meta && typeof raw.meta === 'object' ? raw.meta : {};
  for (const rawU of Array.isArray(metaRaw.useals) ? metaRaw.useals : []) {
    const u = normalizeSaveItem(rawU, 'useals', null, null);
    if (u) useals.push(u);
  }
  for (const rawU of Array.isArray(metaRaw.useals_stash) ? metaRaw.useals_stash : []) {
    const u = normalizeSaveItem(rawU, 'useals_stash', null, null);
    if (u) useals.push(u);
  }

  // Statue nodes (meta.nodes)
  const nodes = {};
  const nodeEffects = {};
  let totalStarsSpent = 0;
  const rawNodes = metaRaw.nodes && typeof metaRaw.nodes === 'object' ? metaRaw.nodes : {};
  for (const [id, effect, step, maxRank, cost] of STATUE_NODES) {
    const rank = clamp(Math.trunc(Number(rawNodes[id] ?? 0)), 0, maxRank);
    if (rank > 0) {
      nodes[id] = rank;
      nodeEffects[effect] = (nodeEffects[effect] ?? 0) + rank * step;
      totalStarsSpent += rank * cost;
    }
  }

  // Loose seals (meta.seals / meta.seals_stash)
  function parseSealEntry(x) {
    if (!Array.isArray(x) || (x.length !== 4 && x.length !== 5)) return null;
    const bossId = normalizeBossId(x[0]);
    if (!Object.hasOwn(sealBonuses, bossId) && !Object.hasOwn(riftSeals, bossId)) return null;
    const tier = clamp(Math.trunc(Number(x[1]) || 0), 0, 7);
    const aid = upgradeAffixId(x[2]);
    if (!Object.hasOwn(itemAffixes, aid)) return null;
    let v = Number(x[3]) || 0;
    const sav = x.length === 5 ? Math.trunc(Number(x[4]) || 1) : 1;
    if (sav < AFFIX_VERSION && tier < SEAL_ILVL.length) {
      v = upgradeAffixValueV1(aid, v, SEAL_ILVL[tier]);
    }
    if (tier < SEAL_ILVL.length) v = snapAffixValue(aid, v, SEAL_ILVL[tier]);
    return { id: bossId, tier, affixId: aid, rawValue: v, displayValue: toDisplayAmount(aid, v) };
  }
  const looseSeals = (Array.isArray(metaRaw.seals) ? metaRaw.seals : []).map(parseSealEntry).filter(Boolean);
  const stashSeals = (Array.isArray(metaRaw.seals_stash) ? metaRaw.seals_stash : []).map(parseSealEntry).filter(Boolean);

  // Codex (meta.codex)
  const codexRaw = metaRaw.codex && typeof metaRaw.codex === 'object' ? metaRaw.codex : {};
  const kills = {};
  if (codexRaw.kills && typeof codexRaw.kills === 'object') {
    for (const [eid, cnt] of Object.entries(codexRaw.kills)) {
      const n = Math.max(0, Math.trunc(Number(cnt) || 0));
      if (n > 0) kills[eid] = n;
    }
  }
  const codexUniques = codexRaw.uniques && typeof codexRaw.uniques === 'object' ? Object.keys(codexRaw.uniques) : [];
  const codexSets = codexRaw.sets && typeof codexRaw.sets === 'object' ? Object.keys(codexRaw.sets) : [];

  // Gacha album deck & hero limit breaks (meta.gacha)
  const gachaRaw = metaRaw.gacha && typeof metaRaw.gacha === 'object' ? metaRaw.gacha : {};
  const albums = {};
  if (gachaRaw.albums && typeof gachaRaw.albums === 'object') {
    for (const [aid, cnt] of Object.entries(gachaRaw.albums)) {
      if (Object.hasOwn(ALBUM_DEFS, aid)) {
        const n = clamp(Math.trunc(Number(cnt) || 0), 0, 6);
        if (n > 0) albums[aid] = n;
      }
    }
  }
  const deck = [];
  const deckSeen = new Set();
  for (const aid of (Array.isArray(gachaRaw.deck) ? gachaRaw.deck : []).slice(0, 5)) {
    const s = String(aid ?? '');
    if (s && albums[s] > 0 && !deckSeen.has(s)) {
      deckSeen.add(s);
      deck.push(s);
    }
  }
  const limits = {};
  if (gachaRaw.limit && typeof gachaRaw.limit === 'object') {
    for (const [cid, lv] of Object.entries(gachaRaw.limit)) {
      if (HERO_MAP.has(cid)) {
        const n = clamp(Math.trunc(Number(lv) || 0), 0, 5);
        if (n > 0) limits[cid] = n;
      }
    }
  }
  const shards = {};
  if (gachaRaw.shards && typeof gachaRaw.shards === 'object') {
    for (const [cid, cnt] of Object.entries(gachaRaw.shards)) {
      if (HERO_MAP.has(cid)) {
        const n = Math.max(0, Math.trunc(Number(cnt) || 0));
        if (n > 0) shards[cid] = n;
      }
    }
  }

  // Materials, armor scrolls (v1.16.0), raid tokens, rift, tower, allout
  const matsRaw = metaRaw.mats && typeof metaRaw.mats === 'object' ? metaRaw.mats : {};
  const mats = {
    dust: toNonNegInt(matsRaw.dust),
    crystal: toNonNegInt(matsRaw.crystal),
    core: toNonNegInt(matsRaw.core),
    rift_shard: toNonNegInt(matsRaw.rift_shard),
  };

  // v1.16.0 방어구 마법부여 스크롤 (meta.armor_scrolls) & 토벌 증표 (meta.raid_tokens)
  const rawArmorScrolls = metaRaw.armor_scrolls && typeof metaRaw.armor_scrolls === 'object' ? metaRaw.armor_scrolls : {};
  const armorScrolls = {};
  let totalArmorScrolls = 0;
  for (const sid of ARMOR_SET_IDS) {
    const cnt = toNonNegInt(rawArmorScrolls[sid]);
    armorScrolls[sid] = cnt;
    totalArmorScrolls += cnt;
  }
  const raidTokens = toNonNegInt(metaRaw.raid_tokens ?? metaRaw.tokens);
  const rawScrollBuy = metaRaw.armor_scroll_buy && typeof metaRaw.armor_scroll_buy === 'object' ? metaRaw.armor_scroll_buy : {};
  const armorScrollBuy = {
    week: toNonNegInt(rawScrollBuy.week),
    n: toNonNegInt(rawScrollBuy.n),
  };
  const rawArmorKeep = metaRaw.armor_keep && typeof metaRaw.armor_keep === 'object' ? metaRaw.armor_keep : {};
  const armorKeep = {};
  for (const [uid, flag] of Object.entries(rawArmorKeep)) {
    if (flag && Object.hasOwn(uniqueEffects, uid)) armorKeep[uid] = true;
  }
  let freeReselectItemCount = 0;
  for (const heroEq of Object.values(equipment)) {
    for (const sl of ARMOR_SET_SLOTS) {
      if (heroEq?.[sl]?.canReselect) freeReselectItemCount += 1;
    }
  }
  for (const it of [...inventory, ...stash]) {
    if (it?.canReselect) freeReselectItemCount += 1;
  }

  // Harmless display nickname only (strip slot_uid / profile_id / audit_* / sig)
  const nickname = typeof raw.online?.nickname === 'string' && raw.online.nickname.trim()
    ? raw.online.nickname.trim()
    : null;

  return {
    engineVersion: ENGINE_VERSION,
    version,
    nickname,
    gold: Math.max(0, Math.trunc(Number(raw.gold ?? 0))),
    difficulty: clamp(Math.trunc(Number(raw.difficulty ?? 0)), 0, 2),
    selectedStage: Math.max(0, Math.trunc(Number(raw.selected_stage ?? 0))),
    owned,
    party,
    partySets,
    activePartySet,
    raidParty,
    raidPlayer,
    raidStep,
    progress,
    equipment,
    inventory,
    stash,
    useals,
    meta: {
      nodes,
      nodeEffects,
      seals: looseSeals,
      sealsStash: stashSeals,
      codex: {
        kills,
        killsEnemyTypes: Object.keys(kills).length,
        uniquesCount: codexUniques.length,
        setsCount: codexSets.length,
        gearCodexCount: codexUniques.length + codexSets.length,
        claimed: Math.max(0, Math.trunc(Number(metaRaw.codex_claimed ?? 0))),
      },
      gacha: {
        deck,
        albums,
        limits,
        shards,
        dust: Math.max(0, Math.trunc(Number(gachaRaw.dust ?? 0))),
        tickets: Math.max(0, Math.trunc(Number(gachaRaw.tickets ?? 0))),
        pulls: Math.max(0, Math.trunc(Number(gachaRaw.pulls ?? 0))),
      },
      mats,
      armorScrolls,
      totalArmorScrolls,
      raidTokens,
      armorScrollBuy,
      armorKeep,
      rift: {
        best: Math.max(0, Math.trunc(Number(metaRaw.rift?.best ?? 0))),
        bestMs: Math.max(0, Math.trunc(Number(metaRaw.rift?.best_ms ?? 0))),
        party: filterHeroes(metaRaw.rift?.party),
      },
      tower: {
        best: Math.max(0, Math.trunc(Number(metaRaw.tower?.best ?? 0))),
        clearedRec: metaRaw.tower?.cleared_rec ?? null,
      },
      allout: {
        stage: String(metaRaw.allout?.stage ?? 'a'),
        step: clamp(Math.trunc(Number(metaRaw.allout?.step ?? 0)), 0, 7),
        best: Math.trunc(Number(metaRaw.allout?.best ?? -1)),
        coins: Math.max(0, Math.trunc(Number(metaRaw.allout?.coins ?? 0))),
        clear: metaRaw.allout?.clear && typeof metaRaw.allout.clear === 'object' ? { ...metaRaw.allout.clear } : {},
        parties: Array.isArray(metaRaw.allout?.parties) ? metaRaw.allout.parties.map(filterHeroes) : [],
      },
    },
    summary: {
      ownedCount: owned.length,
      equippedItemCount,
      inventoryGearCount: inventory.length,
      stashGearCount: stash.length,
      usealCount: useals.length,
      looseSealCount: looseSeals.length + stashSeals.length,
      totalStarsSpent,
      activeDeckCount: deck.length,
      totalArmorScrolls,
      raidTokens,
      freeReselectItemCount,
      riftBest: Math.max(0, Math.trunc(Number(metaRaw.rift?.best ?? 0))),
      towerBest: Math.max(0, Math.trunc(Number(metaRaw.tower?.best ?? 0))),
      parseWarnings: warnings,
    },
  };
}

/**
 * 도감 처치 배율 계산 (core/meta.gdc:1252-1283)
 */
export function getCodexKillAmp(parsedSave, enemyId, enemyClass = 'boss') {
  const steps = CODEX_KILL_STEPS[enemyClass] ?? CODEX_KILL_STEPS.normal;
  const bonus = CODEX_KILL_BONUS[enemyClass] ?? CODEX_KILL_BONUS.normal;
  const kills = parsedSave?.meta?.codex?.kills?.[enemyId] ?? 0;
  let tier = 0;
  for (const s of steps) {
    if (kills >= s) tier += 1;
  }
  return { kills, tier, multiplier: 1 + bonus * tier, bonusPct: bonus * tier * 100 };
}

// ============================================================================
// 내부 스탯 합산 엔진 (GameState.build_stats + StatBlock.recalc 100% 일치)
// ============================================================================

function addMod(map, stat, flat = 0, pct = 0) {
  let row = map.get(stat);
  if (!row) {
    row = { flat: 0, pct: 0 };
    map.set(stat, row);
  }
  row.flat += flat;
  row.pct += pct;
}

function collectNonEquipmentModifiers(parsedSave, heroId, includeRift = true) {
  const hero = HERO_MAP.get(heroId);
  const prog = parsedSave.progress[heroId];
  const bySource = {
    passives: [],
    nodes: [],
    tr: [],
    albumDeck: [],
  };

  // 1) 상시 패시브 (game_state.gd:1018-1030)
  for (const [pid, rank] of Object.entries(prog.passives ?? {})) {
    const def = PASSIVE_DEFS[pid];
    if (!def || rank <= 0) continue;
    if (def.stat) {
      bySource.passives.push({
        source: `passive:${pid}`,
        stat: def.stat,
        flat: (def.flat ?? 0) * rank,
        pct: (def.pct ?? 0) * rank,
      });
    }
    if (def.hurtDef) {
      bySource.passives.push({
        source: `passive:${pid}:hurt`,
        stat: 'hurt_def_stack',
        flat: def.hurtDef * rank,
        pct: 0,
      });
    }
    if (def.bonusStat) {
      const mult = def.bonusPerRank ? rank : Math.min(rank, 1);
      bySource.passives.push({
        source: `passive:${pid}:bonus`,
        stat: def.bonusStat,
        flat: (def.bonusFlat ?? 0) * mult,
        pct: (def.bonusPct ?? 0) * mult,
      });
    }
  }

  // 2) 석상/성장 노드 (meta.gd:636-640)
  const nodeEffects = parsedSave.meta?.nodeEffects ?? {};
  for (const [effectKey, statList, isPct] of NODE_STATS) {
    const v = nodeEffects[effectKey] ?? 0;
    if (v <= 0) continue;
    for (const stat of statList) {
      bySource.nodes.push({
        source: `node:${effectKey}`,
        stat,
        flat: isPct ? 0 : v,
        pct: isPct ? v : 0,
      });
    }
  }

  // 3) 초월 스탯 (game_state.gd:1043-1044, rift_growth.gd:207-214)
  if (includeRift && prog.level === 99 && prog.tr?.alloc) {
    for (const [statKey, n] of Object.entries(prog.tr.alloc)) {
      const mods = TR_STATS[statKey];
      if (!mods || n <= 0) continue;
      for (const [stat, flat, pct] of mods) {
        bySource.tr.push({
          source: `tr:${statKey}`,
          stat,
          flat: flat * n,
          pct: pct * n,
        });
      }
    }
  }

  // 4) 가챠 앨범 덱 (gacha_state.gd:262-270, album_defs.gd:157-177)
  const gacha = parsedSave.meta?.gacha;
  if (gacha && Array.isArray(gacha.deck)) {
    for (const aid of gacha.deck) {
      const copies = gacha.albums?.[aid] ?? 0;
      const def = ALBUM_DEFS[aid];
      if (!def || copies <= 0) continue;
      const limit = clamp(copies - 1, 0, 5);
      const sameAspect = def.aspect === hero.aspect;
      const scale = (1 + (ALBUM_LIMIT_STEP[def.star] ?? 0) * limit) * (sameAspect ? 1.0 : ALBUM_OTHER_ASPECT);
      for (const [optKey, pts] of def.opts) {
        const mods = TR_STATS[optKey];
        if (!mods) continue;
        for (const [stat, flat, pct] of mods) {
          bySource.albumDeck.push({
            source: `album:${aid}`,
            stat,
            flat: flat * pts * scale,
            pct: pct * pts * scale,
          });
        }
      }
    }
  }

  return bySource;
}

function collectEquipmentModifiers(equippedMap, heroId) {
  const equipMods = [];
  const setCounts = {};
  const sealTiers = {};
  const uniques = {};
  let engravingFinalPct = 0;
  let lifestealLineCount = 0;
  const lifestealSlots = [];

  function takeUnique(uid, grade, awaken, source = 'intrinsic') {
    const prev = uniques[uid];
    if (!prev || grade > prev.grade || (grade === prev.grade && awaken > prev.awaken)) {
      const def = uniqueEffects[uid];
      const isArmorUnique = Boolean(def?.family && Object.hasOwn(sets, def.family));
      const av = isArmorUnique ? getArmorUniqueValues(uid, grade) : null;
      uniques[uid] = {
        grade,
        awaken,
        value: av ? av.v1 : uniqueValue(uid, grade, awaken),
        v2: av ? av.v2 : 0,
        v3: av ? av.v3 : 0,
        family: isArmorUnique ? def.family : null,
        slot: def?.slot ?? null,
        name: def?.name ?? uid,
        fullName: def?.fullName ?? def?.name ?? uid,
        source,
      };
    }
  }

  for (const slot of slots) {
    const it = equippedMap[slot];
    if (!it) continue;

    // 1) Fixed stats
    for (const fs of it.fixedStats) {
      if (fs.stat === 'max_hp_pct') equipMods.push({ stat: 'max_hp', flat: 0, pct: fs.value });
      else if (fs.stat === 'atk_speed_pct') equipMods.push({ stat: 'atk_speed', flat: 0, pct: fs.value });
      else if (fs.stat === 'defense_pct') equipMods.push({ stat: 'defense', flat: 0, pct: fs.value });
      else if (fs.stat === 'atk') {
        equipMods.push({ stat: 'phys_atk', flat: fs.value, pct: 0 });
        equipMods.push({ stat: 'mag_atk', flat: fs.value, pct: 0 });
      } else {
        equipMods.push({ stat: fs.stat, flat: fs.value, pct: 0 });
      }
    }

    // 2) Affix lines * enhAffixMult
    let slotLsCount = 0;
    for (const line of it.lines) {
      if (line.affixId === LIFESTEAL_AFFIX_ID) slotLsCount += 1;
      const v = line.rawValue * it.enhAffixMult;
      equipMods.push({
        stat: line.stat,
        flat: line.mode === 'flat' ? v : 0,
        pct: line.mode === 'pct' ? v : 0,
      });
    }
    if (slotLsCount > 0) {
      lifestealLineCount += slotLsCount;
      lifestealSlots.push(slot);
    }

    // 3) Seals' own affix lines (NOT multiplied by enhAffixMult)
    for (const seal of it.seals ?? []) {
      if (seal.affixId && itemAffixes[seal.affixId]) {
        const sd = itemAffixes[seal.affixId];
        equipMods.push({
          stat: sd.stat,
          flat: sd.mode === 'flat' ? seal.rawValue : 0,
          pct: sd.mode === 'pct' ? seal.rawValue : 0,
        });
      }
      if (seal.id && (sealBonuses[seal.id] || riftSeals[seal.id])) {
        (sealTiers[seal.id] ??= []).push(seal.tier);
      }
    }

    // 4) Weapon unique engravings (`us`)
    for (const eng of it.engravings ?? []) {
      if (charOfUnique(eng.id) === heroId) {
        takeUnique(eng.id, eng.grade, eng.awaken ?? 0, 'engraving');
        const tier = eng.grade - 5;
        engravingFinalPct += 5 * tier + (tier + 1) * (eng.awaken ?? 0);
        if (eng.amplification && itemAffixes[eng.amplification.affixId]) {
          const ad = itemAffixes[eng.amplification.affixId];
          equipMods.push({
            stat: ad.stat,
            flat: ad.mode === 'flat' ? eng.amplification.rawValue : 0,
            pct: ad.mode === 'pct' ? eng.amplification.rawValue : 0,
          });
        }
      }
    }

    // 5) Set counts & intrinsic unique (v1.16.0: 방어구 부위·등급·계열 정본 재검증)
    if (SET_SLOTS.includes(slot)) {
      if (it.grade >= ARMOR_SET_MIN_GRADE) {
        const uDef = it.uniqueId && Object.hasOwn(uniqueEffects, it.uniqueId) ? uniqueEffects[it.uniqueId] : null;
        const validArmorU = Boolean(uDef && uDef.family && uDef.slot === slot);
        const derivedSetId = validArmorU
          ? getArmorFamilyForUnique(it.uniqueId)
          : (!it.uniqueId && it.setId && Object.hasOwn(sets, it.setId) ? it.setId : null);
        if (derivedSetId && Object.hasOwn(sets, derivedSetId)) {
          setCounts[derivedSetId] = (setCounts[derivedSetId] ?? 0) + 1;
        }
        if (validArmorU) {
          takeUnique(it.uniqueId, it.grade, 0, 'intrinsic');
        }
      }
    } else if (it.uniqueId && it.grade >= 4) {
      const uDef = Object.hasOwn(uniqueEffects, it.uniqueId) ? uniqueEffects[it.uniqueId] : null;
      if (uDef && !uDef.family) {
        takeUnique(it.uniqueId, it.grade, 0, 'intrinsic');
      }
    }
  }

  // 6) v1.16.0 Set 2pc static stat bonuses (items/item_fx.gd:740-748) & Seal 2pc/4pc stat bonuses
  const setSealMods = [];
  if ((setCounts.set_elder ?? 0) >= 2) {
    setSealMods.push({ stat: 'heal_power', flat: 0.06, pct: 0 });
    setSealMods.push({ stat: 'shield_taken', flat: 0.06, pct: 0 });
  }
  if ((setCounts.set_dune ?? 0) >= 2) {
    setSealMods.push({ stat: 'move_speed', flat: 0, pct: 0.08 });
  }

  const sealSummary = {};
  const conditionalEffects = [];
  for (const [sid, cnt] of Object.entries(setCounts)) {
    const sdef = sets[sid];
    if (!sdef) continue;
    for (const step of ARMOR_SET_STEPS) {
      if (cnt >= step) {
        conditionalEffects.push({
          kind: `set${step}`,
          step,
          id: sid,
          name: sdef.name,
          description: sdef[`p${step}`] ?? '',
        });
      }
    }
  }
  for (const [rid, tiers] of Object.entries(sealTiers)) {
    const sorted = [...tiers].sort((a, b) => b - a);
    const t2 = sorted.length >= 2 ? sorted[1] : -1;
    const t4 = sorted.length >= 4 ? sorted[3] : -1;
    sealSummary[rid] = { count: sorted.length, t2, t4 };
    if (Object.hasOwn(riftSeals, rid)) {
      const rs = riftSeals[rid];
      if (t2 >= 0) {
        const val = (t4 >= 0 ? Math.max(rs.v2, rs.v4) : rs.v2) / 100;
        setSealMods.push({ stat: rs.stat, flat: val, pct: 0 });
      }
      continue;
    }
    const sdef = sealBonuses[rid];
    if (t2 >= 0 && sdef) {
      const baseV = sdef.v2[t2];
      const rawV = t4 >= 0 ? Math.max(baseV, sdef.v2[t4] * (seal4Mult ?? 1.5)) : baseV;
      const val = rawV * sdef.scale2;
      for (const [stat, mode] of sdef.stat2) {
        setSealMods.push({ stat, flat: mode === 'flat' ? val : 0, pct: mode === 'pct' ? val : 0 });
      }
    }
  }

  return { equipMods, setSealMods, setCounts, sealSummary, uniques, engravingFinalPct, conditionalEffects, lifestealLineCount, lifestealSlots };
}

function recalcStatBlock(heroId, prog, allModsMap, limitBreak, engravingFinalPct) {
  const hero = HERO_MAP.get(heroId);
  const native = heroBases[heroId];
  const base = { ...native, innate_agility: native.agility };
  for (const k of PRIMARY_STATS) {
    base[k] = native[k] + (prog.alloc?.[k] ?? 0);
  }
  const investedStr = prog.alloc?.strength ?? 0;
  const investedInt = prog.alloc?.intelligence ?? 0;
  const investedVit = prog.alloc?.vitality ?? 0;

  const mod = (stat, initial) => {
    const m = allModsMap.get(stat);
    return (initial + (m?.flat ?? 0)) * (1 + (m?.pct ?? 0));
  };
  const investBonus = n => Math.floor(Math.max(0, n) / 10) * 0.01;

  const primaryFactor = mod('all_primary', 1.0);
  const str = godotRound(mod('strength', base.strength) * primaryFactor);
  const intel = godotRound(mod('intelligence', base.intelligence) * primaryFactor);
  const agi = godotRound(mod('agility', base.agility) * primaryFactor);
  const vit = godotRound(mod('vitality', base.vitality) * primaryFactor);
  const luk = godotRound(mod('luck', base.luck) * primaryFactor);
  const itu = godotRound(mod('intuition', base.intuition) * primaryFactor);

  const speedAgi = godotRound(
    mod('agility', base.agility - base.innate_agility) * primaryFactor
    + base.innate_agility * (primaryFactor - 1.0),
  );
  const atkSpeedCap = base.base_atk_speed * Math.max(ATK_SPEED_CAP_MULT, mod('atk_speed_cap', ATK_SPEED_CAP_MULT));

  const physBaseWithFlat = base.base_phys_atk + str * 2.5 + agi + luk + itu + (allModsMap.get('phys_atk')?.flat ?? 0);
  const physPct = allModsMap.get('phys_atk')?.pct ?? 0;
  const magBaseWithFlat = base.base_mag_atk + intel * 2.5 + itu + luk + (allModsMap.get('mag_atk')?.flat ?? 0);
  const magPct = allModsMap.get('mag_atk')?.pct ?? 0;

  const rawCdr = clamp(mod('cdr', base.base_cdr + itu * 0.001), 0, CDR_CAP);
  const convertedCdr = base.cdr_to_mag ? rawCdr : 0;
  const cdr = base.cdr_to_mag ? 0 : rawCdr;

  const defense = mod('defense', base.base_defense + vit * 1.0);
  const mres = mod('mres', base.base_mres + vit * 0.5 + itu * 0.5);
  const physAtk = physBaseWithFlat * (1 + physPct) * (1 + investBonus(investedStr));
  const magAtk = magBaseWithFlat * (1 + magPct) * (1 + investBonus(investedInt)) * (base.cdr_to_mag ? (1 + rawCdr) : 1);
  // stat_block.gdc L354-365: cdr_to_mag 직후 마공→물공 전환(seris_p2), 방어→물공 전환(yuyerang_p1), 방관(yuyerang_p3) 반영
  const magToPhys = mod('mag_to_phys', base.base_mag_to_phys ?? 0);
  const defToPhys = mod('def_to_phys', base.base_def_to_phys ?? 0);
  const finalPhysAtk = physAtk + (magToPhys !== 0 ? magAtk * magToPhys : 0) + (defToPhys !== 0 ? defense * defToPhys : 0);
  const basicMagAdd = mod('basic_mag_add', 0);
  const armorPen = clamp(mod('armor_pen', base.base_armor_pen ?? 0), 0, 0.9);

  const rawCritChance = mod('crit_chance', base.base_crit_chance + luk * 0.0015);
  const critOverflowRate = mod('crit_overflow', 0);
  const critOverflowBonus = Math.max(0, rawCritChance - CRIT_CHANCE_CAP) * critOverflowRate;
  const critChance = Math.min(CRIT_CHANCE_CAP, rawCritChance);
  const critMult = mod('crit_mult', base.base_crit_mult + luk * 0.003) + critOverflowBonus;

  const rawAtkSpeed = mod('atk_speed', base.base_atk_speed * (1 + speedAgi * 0.005));
  const atkSpeed = Math.min(atkSpeedCap, rawAtkSpeed);

  const aspectOut = base.base_aspect_out
    + (allModsMap.get('asp_dmg_' + hero.aspect)?.flat ?? 0)
    + (allModsMap.get('asp_dmg_all')?.flat ?? 0);

  const rawMp = mod('max_mp', base.base_mp + intel * 2);
  const mp = base.fury ? 100 : (base.manaless ? 0 : rawMp);
  const maxHp = mod('max_hp', base.base_hp + str * 3 + vit * 10) + (base.blood_mage ? mp : 0);
  const maxMp = base.blood_mage ? 0 : mp;

  const dmgRed = clamp(mod('dmg_red', investBonus(investedVit)), 0, clamp(base.base_dmg_red_cap, 0, 0.9)) - mod('dmg_red_shred', 0);

  const limitOut = 1 + HERO_LIMIT_STEP * clamp(limitBreak, 0, 5);
  const limitIn = 1 - HERO_LIMIT_STEP * clamp(limitBreak, 0, 5);
  const finalOut = limitOut * (1 + engravingFinalPct / 100);

  const stats = {
    phys_atk: finalPhysAtk,
    mag_atk: magAtk,
    mag_to_phys: magToPhys,
    def_to_phys: defToPhys,
    armor_pen: armorPen,
    basic_mag_add: basicMagAdd,
    basic_dmg: mod('basic_dmg', 0),
    skill_dmg: mod('skill_dmg', 0),
    max_hp: maxHp,
    max_mp: maxMp,
    defense,
    mres,
    crit_chance: critChance,
    raw_crit_chance: rawCritChance,
    crit_mult: critMult,
    atk_speed: atkSpeed,
    raw_atk_speed: rawAtkSpeed,
    speed_cap: atkSpeedCap,
    cdr,
    converted_cdr: convertedCdr,
    aspect_out: aspectOut,
    boss_dmg: mod('boss_dmg', 0),
    elite_dmg: mod('elite_dmg', 0),
    normal_dmg: mod('normal_dmg', 0),
    dmg_amp: mod('dmg_amp', 0),
    dmg_red: dmgRed,
    lifesteal: mod('lifesteal', 0),
    evade: clamp(mod('evade', 0), 0, 0.9),
    heal_power: mod('heal_power', 0),
    shield_taken: mod('shield_taken', 0),
    hp_dmg: mod('hp_dmg', 0),
    poison_dmg: mod('poison_dmg', 0),
    gold_bonus: mod('gold_bonus', 0),
    drop_bonus: mod('drop_bonus', 0),
    final_out: finalOut,
    final_in: limitIn,
    skill_area_phys: mod('skill_area_phys', 0),
    skill_area_mag: mod('skill_area_mag', 0),
    move_speed: mod('move_speed', base.base_move_speed ?? 5.5),
    strength: str,
    intelligence: intel,
    agility: agi,
    vitality: vit,
    luck: luk,
    intuition: itu,
  };

  // projectOptionStat 호환 terms
  const terms = {
    phys_atk: { baseWithFlat: physBaseWithFlat, pct: physPct, investedPoints: investedStr, magToPhys },
    mag_atk: { baseWithFlat: magBaseWithFlat, pct: magPct, investedPoints: investedInt, convertedCdr },
    crit_chance: { baseWithFlat: base.base_crit_chance + luk * 0.0015 + (allModsMap.get('crit_chance')?.flat ?? 0), pct: allModsMap.get('crit_chance')?.pct ?? 0 },
    crit_mult: { baseWithFlat: base.base_crit_mult + luk * 0.003 + (allModsMap.get('crit_mult')?.flat ?? 0), pct: allModsMap.get('crit_mult')?.pct ?? 0, critOverflowBonus },
    boss_dmg: { baseWithFlat: allModsMap.get('boss_dmg')?.flat ?? 0, pct: allModsMap.get('boss_dmg')?.pct ?? 0 },
    atk_speed: { baseWithFlat: base.base_atk_speed * (1 + speedAgi * 0.005) + (allModsMap.get('atk_speed')?.flat ?? 0), pct: allModsMap.get('atk_speed')?.pct ?? 0, speedCap: atkSpeedCap },
    aspect_out: { aspectOut },
  };

  return { stats, terms, limitOut, limitIn };
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

function round4(v) {
  return Math.round(v * 10000) / 10000;
}

function buildUniqueImpactDiff(beforeImpact, afterImpact) {
  const b30 = beforeImpact?.mult30 ?? 1.0;
  const a30 = afterImpact?.mult30 ?? 1.0;
  const b120 = beforeImpact?.mult120 ?? 1.0;
  const a120 = afterImpact?.mult120 ?? 1.0;
  const d30 = b30 > 0 ? ((a30 / b30) - 1) * 100 : 0;
  const d120 = b120 > 0 ? ((a120 / b120) - 1) * 100 : 0;
  return {
    beforeMult30: round4(b30),
    afterMult30: round4(a30),
    beforeMult120: round4(b120),
    afterMult120: round4(a120),
    deltaUnique30Pct: round2(d30),
    deltaUnique120Pct: round2(d120),
    beforeDetails: beforeImpact?.details ?? [],
    afterDetails: afterImpact?.details ?? [],
  };
}

// r111 rank10-resources.json.gz + armor_runtime/cast/state.gd 정본 기반 40인 전투 특성 테이블
// - summonShare: 소환수 직접 피해 비중 (summonSkills 미장착 시 0으로 폴백)
// - dotShare / dotUptime: 자신 지속피해(출혈/독/화상) 비중 및 표적 가동률
// - allyHealFreq: 다른 동료 직접 치유 빈도 (set_elder 5셋 +6% · u_boot_root 가동 근거)
// - dodgeUltRate: 회피·궁극기 회전 계수 (set_dune · u_boot_gale · u_helm_insight 가동 근거)
const HERO_ARMOR_TRAITS = Object.freeze({
  ophelia:      { summonShare: 0.72, summonSkills: ['ophelia_s1', 'ophelia_s3', 'ophelia_s4', 'ophelia_s6', 'ophelia_s8'], dotShare: 0.0,  dotUptime: 0.0,  dotSkills: [], allyHealFreq: 0.0,  dodgeUltRate: 0.95 },
  narang:       { summonShare: 0.68, summonSkills: ['narang_s2', 'narang_s4', 'narang_s5', 'narang_s6', 'narang_s8'],     dotShare: 0.08, dotUptime: 0.40, dotSkills: ['narang_s2', 'narang_s6'], allyHealFreq: 0.0, dodgeUltRate: 0.95 },
  lulu:         { summonShare: 0.34, summonSkills: ['lulu_s1', 'lulu_s5'],                                                 dotShare: 0.36, dotUptime: 0.88, dotSkills: ['lulu_s1', 'lulu_s2', 'lulu_s3', 'lulu_s4', 'lulu_s5', 'lulu_s6', 'lulu_s8'], allyHealFreq: 0.0, dodgeUltRate: 1.00 },
  citrina:      { summonShare: 0.28, summonSkills: ['citrina_s2'],                                                         dotShare: 0.20, dotUptime: 0.65, dotSkills: ['citrina_s6', 'citrina_s8'], allyHealFreq: 0.0, dodgeUltRate: 1.00 },
  dangnarin:    { summonShare: 0.14, summonSkills: ['dangnarin_s6'],                                                       dotShare: 0.58, dotUptime: 0.96, dotSkills: ['dangnarin_s1', 'dangnarin_s2', 'dangnarin_s4', 'dangnarin_s6', 'dangnarin_s7', 'dangnarin_s8'], allyHealFreq: 0.0, dodgeUltRate: 1.00 },
  estea:        { summonShare: 0.0,  summonSkills: [],                                                                     dotShare: 0.24, dotUptime: 0.78, dotSkills: ['estea_s1', 'estea_s3', 'estea_s5', 'estea_s6'], allyHealFreq: 0.0, dodgeUltRate: 1.05 },
  suu:          { summonShare: 0.12, summonSkills: ['suu_s3'],                                                             dotShare: 0.22, dotUptime: 0.72, dotSkills: ['suu_s6', 'suu_s8'], allyHealFreq: 0.0, dodgeUltRate: 1.00 },
  via:          { summonShare: 0.0,  summonSkills: [],                                                                     dotShare: 0.16, dotUptime: 0.55, dotSkills: ['via_s3'], allyHealFreq: 0.0, dodgeUltRate: 1.00 },
  edes:         { summonShare: 0.22, summonSkills: ['edes_s7', 'edes_s8'],                                                 dotShare: 0.0,  dotUptime: 0.0,  dotSkills: [], allyHealFreq: 0.0, dodgeUltRate: 1.00 },
  sia:          { summonShare: 0.20, summonSkills: ['sia_s2'],                                                             dotShare: 0.0,  dotUptime: 0.0,  dotSkills: [], allyHealFreq: 0.0, dodgeUltRate: 1.05 },
  seris:        { summonShare: 0.16, summonSkills: ['seris_s1', 'seris_s6'],                                               dotShare: 0.10, dotUptime: 0.45, dotSkills: ['seris_s2'], allyHealFreq: 0.0, dodgeUltRate: 1.05 },
  yuri:         { summonShare: 0.10, summonSkills: ['yuri_s3', 'yuri_s7'],                                                 dotShare: 0.07, dotUptime: 0.35, dotSkills: ['yuri_s1'], allyHealFreq: 0.0, dodgeUltRate: 1.15 },
  chloe:        { summonShare: 0.0,  summonSkills: [],                                                                     dotShare: 0.08, dotUptime: 0.38, dotSkills: ['chloe_s2', 'chloe_s5'], allyHealFreq: 0.0, dodgeUltRate: 1.05 },
  elise:        { summonShare: 0.0,  summonSkills: [],                                                                     dotShare: 0.08, dotUptime: 0.40, dotSkills: ['elise_s1'], allyHealFreq: 0.0, dodgeUltRate: 1.05 },
  ariel:        { summonShare: 0.0,  summonSkills: [],                                                                     dotShare: 0.10, dotUptime: 0.45, dotSkills: ['ariel_s5'], allyHealFreq: 0.0, dodgeUltRate: 1.10 },
  stella:       { summonShare: 0.0,  summonSkills: [],                                                                     dotShare: 0.07, dotUptime: 0.32, dotSkills: ['stella_s7'], allyHealFreq: 0.0, dodgeUltRate: 1.00 },
  ruri:         { summonShare: 0.0,  summonSkills: [],                                                                     dotShare: 0.06, dotUptime: 0.28, dotSkills: ['ruri_s8'], allyHealFreq: 0.0, dodgeUltRate: 1.00 },
  alice:        { summonShare: 0.0,  summonSkills: [],                                                                     dotShare: 0.0,  dotUptime: 0.0,  dotSkills: [], allyHealFreq: 0.0, dodgeUltRate: 1.25 },
  hayeon:       { summonShare: 0.0,  summonSkills: [],                                                                     dotShare: 0.0,  dotUptime: 0.0,  dotSkills: [], allyHealFreq: 0.0, dodgeUltRate: 1.15 },
  baekriyeon:   { summonShare: 0.0,  summonSkills: [],                                                                     dotShare: 0.0,  dotUptime: 0.0,  dotSkills: [], allyHealFreq: 0.0, dodgeUltRate: 1.15 },
  yuhaneul:     { summonShare: 0.0,  summonSkills: [],                                                                     dotShare: 0.0,  dotUptime: 0.0,  dotSkills: [], allyHealFreq: 0.0, dodgeUltRate: 1.10 },
  rozelin:      { summonShare: 0.0,  summonSkills: [],                                                                     dotShare: 0.0,  dotUptime: 0.0,  dotSkills: [], allyHealFreq: 0.95, dodgeUltRate: 1.00 },
  historie:     { summonShare: 0.18, summonSkills: ['historie_s6'],                                                        dotShare: 0.06, dotUptime: 0.28, dotSkills: ['historie_s7'], allyHealFreq: 0.85, dodgeUltRate: 1.00 },
  pina:         { summonShare: 0.30, summonSkills: ['pina_s1', 'pina_s2', 'pina_s7'],                                      dotShare: 0.0,  dotUptime: 0.0,  dotSkills: [], allyHealFreq: 0.85, dodgeUltRate: 1.00 },
  luna:         { summonShare: 0.14, summonSkills: ['luna_s3'],                                                            dotShare: 0.0,  dotUptime: 0.0,  dotSkills: [], allyHealFreq: 0.80, dodgeUltRate: 1.00 },
  cecilia:      { summonShare: 0.0,  summonSkills: [],                                                                     dotShare: 0.0,  dotUptime: 0.0,  dotSkills: [], allyHealFreq: 0.75, dodgeUltRate: 1.00 },
  jupiter:      { summonShare: 0.0,  summonSkills: [],                                                                     dotShare: 0.0,  dotUptime: 0.0,  dotSkills: [], allyHealFreq: 0.65, dodgeUltRate: 1.00 },
  yangmira:     { summonShare: 0.0,  summonSkills: [],                                                                     dotShare: 0.0,  dotUptime: 0.0,  dotSkills: [], allyHealFreq: 0.60, dodgeUltRate: 1.00 },
  batty:        { summonShare: 0.12, summonSkills: ['batty_s5'],                                                           dotShare: 0.0,  dotUptime: 0.0,  dotSkills: [], allyHealFreq: 0.55, dodgeUltRate: 1.00 },
});

const LEGION_FALLBACK_UIDS = Object.freeze(['u_helm_horn', 'u_glove_baton', 'u_boot_rally', 'u_acc_knot']);

/**
 * 영웅별 방어구 전투 프로필 산출 (스킬/평타/소환수/지속피해 비중 · 근접 여부 · 보조/치유 · 자원 유형)
 */
export function getHeroArmorCombatProfile(heroId, options = {}) {
  const native = heroBases[heroId] || {};
  const role = HERO_ROLES[heroId] ?? 'dps';
  const isHealer = role === 'healer' || role === 'support';
  const traits = HERO_ARMOR_TRAITS[heroId] || {
    summonShare: 0, summonSkills: [], dotShare: 0, dotUptime: 0, dotSkills: [], allyHealFreq: isHealer ? 0.65 : 0, dodgeUltRate: 1.0,
  };
  const activeLoadout = Array.isArray(options.activeLoadout) ? options.activeLoadout.filter(Boolean) : null;
  const hasExplicitLoadout = Boolean(activeLoadout && activeLoadout.length >= 3);
  const cdr = clamp(Number(options.cdr ?? (native.cdr_to_mag ? 0 : 0.45)), 0, CDR_CAP);
  const aspdProfile = getHeroAttackSpeedProfile(heroId, { cdr, activeLoadout, uniques: options.uniques });
  const isMelee = Boolean(aspdProfile.isMelee);

  let summonShare = traits.summonShare ?? 0;
  if (summonShare > 0 && hasExplicitLoadout && traits.summonSkills?.length > 0) {
    const equippedSumCnt = traits.summonSkills.filter(sid => activeLoadout.includes(sid)).length;
    if (equippedSumCnt === 0) summonShare = 0;
    else if (traits.summonSkills.length > 1) {
      summonShare = summonShare * clamp(0.55 + 0.45 * (equippedSumCnt / Math.min(2, traits.summonSkills.length)), 0.55, 1.0);
    }
  }

  let dotShare = traits.dotShare ?? 0;
  let dotUptime = traits.dotUptime ?? 0;
  if (dotShare > 0 && hasExplicitLoadout && traits.dotSkills?.length > 0) {
    const equippedDotCnt = traits.dotSkills.filter(sid => activeLoadout.includes(sid)).length;
    if (equippedDotCnt === 0 && heroId !== 'dangnarin' && heroId !== 'lulu') {
      dotShare = 0;
      dotUptime = 0;
    }
  }
  // 범용 무기 출혈(u_cw_bleed) 보유 시 최소 DoT 가동 인정
  if (options.uniques?.u_cw_bleed) {
    dotShare = Math.max(dotShare, 0.08);
    dotUptime = Math.max(dotUptime, 0.55);
  }

  const rawBasicWeight = clamp(
    aspdProfile.realAttackSpeedWeight
    + (heroId === 'alice' ? 0.06 : 0)
    + (heroId === 'ami' ? 0.05 : 0)
    + (heroId === 'rene' && (!hasExplicitLoadout || activeLoadout.includes('rene_s8')) ? 0.06 : 0),
    0.04,
    0.66,
  );
  const directShare = Math.max(0.14, 1 - summonShare - dotShare);
  const normScale = directShare / Math.max(0.01, 1 - summonShare - dotShare);
  const finalSummon = summonShare / Math.max(1, summonShare + dotShare + directShare);
  const finalDot = dotShare / Math.max(1, summonShare + dotShare + directShare);
  const finalDirect = Math.max(0.14, 1 - finalSummon - finalDot);
  const basicShare = finalDirect * rawBasicWeight;
  const skillShare = finalDirect * (1 - rawBasicWeight);

  const resourceType = native.fury ? 'fury' : (native.blood_mage ? 'blood' : (native.manaless ? 'manaless' : 'mana'));
  const allyHealFreq = traits.allyHealFreq ?? (isHealer ? 0.65 : 0);
  const dodgeUltRate = traits.dodgeUltRate ?? 1.0;

  let primaryStyle = 'skill';
  if (isHealer) primaryStyle = 'support';
  else if (finalSummon >= 0.40) primaryStyle = 'summon';
  else if (finalDot >= 0.32) primaryStyle = 'dot';
  else if (basicShare >= 0.36) primaryStyle = 'basic';
  else if (basicShare >= 0.22 && skillShare >= 0.45) primaryStyle = 'hybrid';

  const tags = [];
  if (isHealer) tags.push('보조·치유');
  if (isMelee) tags.push('근접(≤4m)');
  else tags.push('원거리');
  if (finalSummon >= 0.22) tags.push(`소환수(${Math.round(finalSummon * 100)}%)`);
  if (finalDot >= 0.16) tags.push(`지속피해(${Math.round(finalDot * 100)}%)`);
  if (basicShare >= 0.32) tags.push(`평타 주력(${Math.round(basicShare * 100)}%)`);
  else if (basicShare >= 0.20 && !isHealer) tags.push('평타·스킬 교차');
  else if (!isHealer && finalSummon < 0.40 && finalDot < 0.32) tags.push(`스킬 주력(${Math.round(skillShare * 100)}%)`);
  if (resourceType === 'fury') tags.push('분노');
  else if (resourceType === 'manaless') tags.push('무마나');
  else if (resourceType === 'blood') tags.push('혈마');
  if (native.cdr_to_mag) tags.push('쿨감→마공');

  return {
    heroId,
    primaryStyle,
    basicShare: round4(basicShare),
    skillShare: round4(skillShare),
    directShare: round4(finalDirect),
    summonShare: round4(finalSummon),
    dotShare: round4(finalDot),
    dotUptime: round4(dotUptime),
    isMelee,
    isHealer,
    allyHealFreq: round4(allyHealFreq),
    dodgeUltRate: round4(dodgeUltRate),
    resourceType,
    cdrToMag: Boolean(native.cdr_to_mag),
    tags,
    _normScale: normScale,
  };
}

/**
 * 파티 전체 방어구 파티 직접 피해 증폭 합산기 (items/armor_state.gd:9, 158-171, 206-219)
 * - 동일 armor_group은 순서와 무관한 순수 max(중복 비누적), 타 그룹은 합산 후 1인당 상한 PARTY_LIMIT(8%) 적용.
 * - set_beacon_5 등 자신·보호 대상 차등 버프(selfValue / protectedExtra)를 수혜자별로 정확 분해.
 * - memberEntries: [{ heroId, isSupport, basicShare, skillShare, directShare, armorPartyGroups, supportReadiness }]
 */
export function computePartyArmorAmpCap(memberEntries = []) {
  const n = memberEntries.length;
  if (n === 0) {
    return {
      perMemberAmp: [],
      perMemberDirectBasic: [],
      perMemberDirectSkill: [],
      perTargetSourceShare: [],
      perSourceAvgProvidedPct: [],
      avgDealerAmp: 0,
      effectivePartyAmpPct: 0,
      capHit: false,
    };
  }

  const perMemberAmp = [];
  const perMemberDirectBasic = [];
  const perMemberDirectSkill = [];
  const perTargetSourceShare = [];
  const sourceContribToOthers = new Array(n).fill(0);
  const otherRecipientsCount = Math.max(1, n - 1);
  let dealerSum = 0;
  let dealerCnt = 0;
  let allSum = 0;
  let capHit = false;

  for (let targetIdx = 0; targetIdx < n; targetIdx += 1) {
    const tgt = memberEntries[targetIdx];
    const bestAll = {};
    const bestBasic = {};
    const bestSkill = {};

    for (let srcIdx = 0; srcIdx < n; srcIdx += 1) {
      const src = memberEntries[srcIdx];
      const groups = src?.armorPartyGroups;
      if (!groups || typeof groups !== 'object') continue;
      const readiness = Number.isFinite(src.supportReadiness) ? clamp(src.supportReadiness, 0.25, 1.05) : 1.0;
      for (const [gKey, entry] of Object.entries(groups)) {
        if (!entry || entry.value <= 0) continue;
        if (entry.othersOnly && srcIdx === targetIdx) continue;
        // 자신(src===tgt) vs 동료(보호대상 명시 시 8%/5% 정확 분리, 미지정 시 동료 기대가중, 파티 순서 불변)
        let baseVal;
        if (srcIdx === targetIdx) {
          baseVal = Number.isFinite(entry.selfValue) ? entry.selfValue : entry.value;
        } else if (Number.isFinite(entry.protectedExtra)) {
          const explicitProt = memberEntries.some((m, idx) => idx !== srcIdx && m?.isProtectedTarget === true);
          if (explicitProt) {
            baseVal = entry.value + (tgt?.isProtectedTarget === true ? entry.protectedExtra : 0);
          } else {
            baseVal = entry.value + entry.protectedExtra / otherRecipientsCount;
          }
        } else {
          baseVal = entry.value;
        }
        const val = baseVal * readiness;
        if (val <= 0) continue;
        const bucket = entry.mode === 'basic' ? bestBasic : (entry.mode === 'skill' ? bestSkill : bestAll);
        const cur = bucket[gKey];
        if (!cur || val > cur.val + 1e-12) {
          bucket[gKey] = { val, winners: [srcIdx] };
        } else if (Math.abs(val - cur.val) <= 1e-12) {
          cur.winners.push(srcIdx);
        }
      }
    }

    const sumBucket = b => Object.values(b).reduce((s, r) => s + r.val, 0);
    const sumAll = sumBucket(bestAll);
    const sumBasic = sumBucket(bestBasic);
    const sumSkill = sumBucket(bestSkill);

    const rawBasic = sumAll + sumBasic;
    const rawSkill = sumAll + sumSkill;
    const basicChannel = Math.min(ARMOR_PARTY_LIMIT, rawBasic);
    const skillChannel = Math.min(ARMOR_PARTY_LIMIT, rawSkill);
    if (rawBasic >= ARMOR_PARTY_LIMIT - 1e-6 || rawSkill >= ARMOR_PARTY_LIMIT - 1e-6) {
      capHit = true;
    }

    const bW = Number.isFinite(tgt.basicShare) ? tgt.basicShare : 0.2;
    const sW = Number.isFinite(tgt.skillShare) ? tgt.skillShare : 0.8;
    const dSum = Math.max(0.01, bW + sW);
    const wBasic = bW / dSum;
    const wSkill = sW / dSum;
    const directFrac = clamp(Number.isFinite(tgt.directShare) ? tgt.directShare : 0.9, 0.2, 1.0);
    // 방어구 파티피해는 본체 직접 피해에만 적용 (소환수·도트 제외: armor_runtime.gd:70-77)
    const effAmp = Math.min(ARMOR_PARTY_LIMIT, (wBasic * basicChannel + wSkill * skillChannel)) * directFrac;
    perMemberAmp.push(effAmp);
    perMemberDirectBasic.push(basicChannel);
    perMemberDirectSkill.push(skillChannel);

    // 제공자별 기여 지분 분해 (순서 독립 · 동률 균등 분배 · 8% 캡 비례 축소)
    const srcRaw = new Array(n).fill(0);
    const basicScale = rawBasic > 1e-12 ? (basicChannel / rawBasic) : 0;
    const skillScale = rawSkill > 1e-12 ? (skillChannel / rawSkill) : 0;
    for (const r of Object.values(bestAll)) {
      const credit = r.val * (wBasic * basicScale + wSkill * skillScale) * directFrac / r.winners.length;
      for (const sIdx of r.winners) srcRaw[sIdx] += credit;
    }
    for (const r of Object.values(bestBasic)) {
      const credit = r.val * wBasic * basicScale * directFrac / r.winners.length;
      for (const sIdx of r.winners) srcRaw[sIdx] += credit;
    }
    for (const r of Object.values(bestSkill)) {
      const credit = r.val * wSkill * skillScale * directFrac / r.winners.length;
      for (const sIdx of r.winners) srcRaw[sIdx] += credit;
    }
    const srcTotal = srcRaw.reduce((s, v) => s + v, 0);
    const shares = srcTotal > 1e-12 ? srcRaw.map(v => v / srcTotal) : new Array(n).fill(0);
    perTargetSourceShare.push(shares);
    for (let sIdx = 0; sIdx < n; sIdx += 1) {
      if (sIdx !== targetIdx && srcRaw[sIdx] > 0) {
        sourceContribToOthers[sIdx] += srcRaw[sIdx];
      }
    }

    allSum += effAmp;
    if (!tgt.isSupport) {
      dealerSum += effAmp;
      dealerCnt += 1;
    }
  }

  const avgDealerAmp = dealerCnt > 0 ? (dealerSum / dealerCnt) : (allSum / n);
  const perSourceAvgProvidedPct = sourceContribToOthers.map(v => round2((v / otherRecipientsCount) * 100));
  return {
    perMemberAmp,
    perMemberDirectBasic,
    perMemberDirectSkill,
    perTargetSourceShare,
    perSourceAvgProvidedPct,
    avgDealerAmp,
    effectivePartyAmpPct: round2(avgDealerAmp * 100),
    capHit,
  };
}

/**
 * v1.16.0 (r111) 방어구 10개 세트 계열(2/3/5세트) + 50종 방어구 고유 효과 통합 정량 모델
 * - items/armor_runtime.gd, armor_cast.gd, armor_state.gd 원문 로직 100% 근거
 * - evaluateExpectedDps(개인)와 party-conversion-engine computeHeroSpecRatio(파티)가 100% 동일한 배율을 공유한다.
 */
export function computeNonWeaponGearMultipliers(heroId, eqEffects, targetType = 'boss', context = {}) {
  const uniques = eqEffects?.uniques ?? {};
  const setCounts = eqEffects?.setCounts ?? {};
  const isBossLike = targetType === 'boss';
  const isRiftLike = targetType === 'rift' || targetType === 'normal';
  const stats = context?.stats ?? null;

  const profile = getHeroArmorCombatProfile(heroId, {
    cdr: stats?.cdr,
    activeLoadout: context?.activeLoadout ?? null,
    uniques,
  });

  const getU = uid => {
    const u = uniques[uid];
    if (!u) return null;
    const grade = Number(u.grade ?? 4);
    const av = getArmorUniqueValues(uid, grade);
    return { v1: av.v1 / 100, v2: av.v2 / 100, v3: av.v3 / 100, raw1: av.v1, raw2: av.v2, raw3: av.v3, grade };
  };

  // 기본 전투 가동 계수 (근접 vs 원거리, 대균열 vs 월드보스)
  const meleeUp = profile.isMelee ? 0.88 : (isBossLike ? 0.08 : 0.14);
  const noHurtUp = profile.isMelee ? 0.45 : (isBossLike ? 0.78 : 0.74);
  const hurtTriggerUp = profile.isMelee ? 0.62 : (isBossLike ? 0.30 : 0.34);
  const stationaryUp = profile.isMelee ? 0.30 : (isBossLike ? 0.78 : 0.62);
  const moveUp = profile.isMelee ? 0.68 : (isBossLike ? 0.32 : 0.52);
  const sameTargetUp = isBossLike ? 0.92 : 0.56;
  const dodgeRate = profile.dodgeUltRate;
  const hasSummon = profile.summonShare > 0.01;
  const hasDot = profile.dotShare > 0.01 && profile.dotUptime > 0.05;
  const highMpAccess = profile.resourceType === 'fury' || profile.resourceType === 'manaless' || profile.resourceType === 'blood';
  const mpHighUptime = highMpAccess ? 0.92 : 0.45;
  const rawCritNow = stats ? Number(stats.raw_crit_chance ?? stats.crit_chance ?? 0.65) : 0.70;
  const rawSpdNow = stats ? Number(stats.raw_atk_speed ?? stats.atk_speed ?? 1.5) : 1.5;
  const spdCapNow = stats ? Number(stats.speed_cap ?? 3.0) : 3.0;
  const isAtSpeedCap = rawSpdNow >= spdCapNow - 0.05;

  // 채널별 누적 배율 변수
  let skillBonus = 0.0;       // 본체 스킬 직접 피해 가산
  let basicBonus = 0.0;       // 본체 평타 직접 피해 가산
  let directAllBonus = 0.0;   // 본체 모든 직접 피해 가산
  let summonBonus = 0.0;      // 소환수 직접 피해 가산
  let dotBonus = 0.0;         // 자신 지속 피해 가산
  let procDpsPct = 0.0;       // 공격력 계수 폭발·추가 틱 기여
  let cdSkillMult = 1.0;      // 쿨다운 단축에 따른 스킬 회전 배율
  let basicCloneMult = 1.0;   // 평타 타격 복제 배율
  let galeCritAdd = 0.0;      // 바람 타기 치명타 확률 가산
  let visorCritMultAdd = 0.0; // 면갑 너머 근접 치명타 피해 가산
  let furyAspdAdd = 0.0;      // 광전사 공속 가산
  let ehpUniqueMult = 1.0;    // 생존/보호막/피감 배율
  let armorHealMult = 1.0;    // 치유량 배율
  let armorGoldBonusPct = 0.0;// 파티 골드 보너스 (%p)
  const armorPartyGroups = {}; // { [groupKey]: { value, peak, mode: 'all'|'basic'|'skill', othersOnly, selfValue?, protectedExtra? } }

  const registerPartyGroup = (groupKey, avgVal, peakVal, mode = 'all', othersOnly = false, extra = null) => {
    if (avgVal <= 0) return;
    const prev = armorPartyGroups[groupKey];
    if (!prev || avgVal > prev.value) {
      armorPartyGroups[groupKey] = {
        value: avgVal,
        peak: peakVal,
        mode,
        othersOnly,
        ...(extra || {}),
      };
    }
  };

  // =========================================================================
  // 1) 10개 방어구 세트 계열 (2 / 3 / 5부위)
  // =========================================================================

  // [set_dawn] 여명: 2셋 무피해3초 스킬+4%, 3셋 스킬3회→3초 스킬+10%(CD6), 5셋 +10% 추가 & 5% 보호막
  const cDawn = setCounts.set_dawn ?? 0;
  if (cDawn >= 2) skillBonus += 0.04 * noHurtUp;
  if (cDawn >= 3) {
    const dawn3Up = 0.46;
    skillBonus += (cDawn >= 5 ? 0.20 : 0.10) * dawn3Up;
    if (cDawn >= 5) ehpUniqueMult *= 1.045;
  }

  // [set_rapid] 속사: 2셋 평타+5%, 3셋 평타4회→2초 평타+10%(CD4), 5셋 +14% 추가 & 이속+15%
  const cRapid = setCounts.set_rapid ?? 0;
  if (cRapid >= 2) basicBonus += 0.05;
  if (cRapid >= 3) {
    const rapidUp = 0.46;
    basicBonus += (cRapid >= 5 ? 0.24 : 0.10) * rapidUp;
    if (cRapid >= 5) ehpUniqueMult *= 1.02;
  }

  // [set_legion] 군세: 2셋 소환수+5%, 3셋 스킬→4초 소환수&주인평타+7%(CD6), 5셋 첫2초 +14% 추가 & 소환수 보호막
  const cLegion = setCounts.set_legion ?? 0;
  if (cLegion >= 2 && hasSummon) summonBonus += 0.05;
  if (cLegion >= 3) {
    const leg3Up = 0.64;
    const legPeakUp = cLegion >= 5 ? 0.32 : 0.0;
    const legAvg = 0.07 * leg3Up + 0.14 * legPeakUp;
    if (hasSummon) summonBonus += legAvg;
    basicBonus += legAvg; // armor_runtime.gd:19 _legion()은 주인 평타에도 적용
    if (cLegion >= 5 && hasSummon) ehpUniqueMult *= 1.03;
  }

  // [set_dune] 모래바람: 2셋 이속+8%(stat)&회피→4초 본체+7%, 3셋 궁극기도 발동&1초 쿨감(CD6), 5셋 6초 연장&첫일반기 MP-50% 피해+24%(CD6)
  // 실전 회피 주기 ~14초 · 궁극기 주기 ~20~30초 기준 정량 가동률 적용
  const cDune = setCounts.set_dune ?? 0;
  if (cDune >= 2) {
    const duneUp = cDune >= 5
      ? clamp(0.54 * dodgeRate, 0.42, 0.68)
      : (cDune >= 3 ? clamp(0.36 * dodgeRate, 0.28, 0.48) : clamp(0.22 * dodgeRate, 0.16, 0.30));
    directAllBonus += 0.07 * duneUp;
  }
  if (cDune >= 3) {
    // 회피/궁극기 발동 시 가장 오래 남은 일반기 1초 단축 (평균 발동 간격 ~10초, 시전 잠금 1.8초 고려)
    const effCdrNow = profile.cdrToMag ? 0 : clamp(stats?.cdr ?? 0.40, 0, 0.75);
    cdSkillMult *= 1 + (0.026 * (1 - effCdrNow * 0.35) * dodgeRate);
  }
  if (cDune >= 5) {
    // 6초+ 주기당 첫 일반 스킬 1회 +24% 직접 피해 (일반기 시전 비중 ~16%)
    skillBonus += 0.24 * 0.16;
  }

  // [set_scale] 역린: 2셋 ≤4m 본체+4%, 3셋 근접적중 받피감-8%&피격시 3초 본체+8%(CD5), 5셋 근접5회 반격→피격없이 3셋발동&다음근접+18%(CD7)
  const cScale = setCounts.set_scale ?? 0;
  if (cScale >= 2) directAllBonus += 0.04 * meleeUp;
  if (cScale >= 3) {
    ehpUniqueMult *= 1 + 0.08 * meleeUp;
    const scale3AtkUp = cScale >= 5
      ? clamp(meleeUp * 0.88, 0.06, 0.88)
      : clamp(meleeUp * hurtTriggerUp * 0.82, 0.03, 0.52);
    directAllBonus += 0.08 * scale3AtkUp;
  }
  if (cScale >= 5) {
    // 근접 5회마다 다음 근접 시전 직접 피해 +18% (CD 7초, 반격 태세 보장)
    directAllBonus += 0.18 * 0.24 * meleeUp;
  }

  // [set_elder] 고목: 2셋 치유+6%·보호막+6%(stat_mods에 정적 반영 → 이중 반영 금지), 3셋 초과치유35%→보호막8%, 5셋 동료직접치유 시 대상 직접피해+6%(4s/8s)
  const cElder = setCounts.set_elder ?? 0;
  // stats.shield_taken(고목 2셋 +6% 등)을 EHP에 1회만 연결
  const shieldTakenStat = clamp(stats?.shield_taken ?? (cElder >= 2 ? 0.06 : 0), 0, 1.0);
  if (shieldTakenStat > 0) {
    ehpUniqueMult *= 1 + shieldTakenStat * 0.65;
  }
  if (cElder >= 3 && profile.allyHealFreq > 0) {
    ehpUniqueMult *= 1 + 0.08 * profile.allyHealFreq;
  }
  if (cElder >= 5 && profile.allyHealFreq > 0) {
    // 동료 직접 치유(풀피/보호막) 시 4초간 직접피해 +6% (대상별 재사용 8초 → 최대 가동률 50%)
    const elder5Up = 0.48 * profile.allyHealFreq;
    registerPartyGroup('set_elder_5', 0.06 * elder5Up, 0.06, 'all', true);
  }

  // [set_raider] 약탈자: 2셋 일반·정예 본체+4% & 파티골드+15%p, 3셋 6처치→5초 본체+7%·이속+12%(CD6), 5셋 240% 폭발 & 보스만 남으면 4회 적중 대체
  const cRaider = setCounts.set_raider ?? 0;
  if (cRaider >= 2) {
    const nonBossShare = isBossLike ? 0.0 : (isRiftLike ? 0.70 : 0.85);
    directAllBonus += 0.04 * nonBossShare;
    armorGoldBonusPct += 15.0;
  }
  if (cRaider >= 3) {
    if (!isBossLike) {
      directAllBonus += 0.07 * 0.70;
    } else if (cRaider >= 5) {
      // 5세트 보스 단독 대체 규칙: 보스 직접 적중 시전 4회 → 3부위 발동
      directAllBonus += 0.07 * 0.58;
    }
  }
  if (cRaider >= 5) {
    // 4m 폭발 공격력 240% (최대 6명, CD ~6~7초)
    procDpsPct += isBossLike ? 0.026 : 0.058;
  }

  // [set_ember] 잿불: 2셋 내 DoT +6%, 3셋 내 DoT 표적 스킬적중 시 4초 직접&DoT +6%(CD6), 5셋 서로 다른 일반기2종→추가 틱(최대 160%, CD4)
  const cEmber = setCounts.set_ember ?? 0;
  if (hasDot) {
    if (cEmber >= 2) dotBonus += 0.06;
    if (cEmber >= 3) {
      const emb3Up = 0.64 * profile.dotUptime;
      directAllBonus += 0.06 * emb3Up;
      dotBonus += 0.06 * emb3Up;
    }
    if (cEmber >= 5) {
      // 주인당 CD 4초 추가 틱 (공격력 160% 상한)
      procDpsPct += (0.045 + 0.055 * profile.dotShare) * profile.dotUptime;
    }
  }

  // [set_beacon] 봉화: 2셋 궁극기→6초 파티+3%(CD18), 3셋 스킬3종→5초 파티+4%(CD12), 5셋 보호막10% & 첫5초 종료 후 후속7초 파티+5%(보호대상·자신+8%)
  // items/armor_cast.gd:104-117 — part=2/3/5는 각각 별도 armor_group(set_beacon_2/3/5), 5셋은 자신·보호대상 +8% / 타 동료 +5%
  // items/armor_runtime.gd:77-87 — 파티 피해는 단일 경로(armorPartyGroups + PARTY_LIMIT=8%)로만 합산하여 이중 합산 완전 차단
  const cBeacon = setCounts.set_beacon ?? 0;
  if (cBeacon >= 2) {
    const b2Up = 0.30;
    registerPartyGroup('set_beacon_2', 0.03 * b2Up, 0.03, 'all', false);
  }
  if (cBeacon >= 3) {
    const b3Avg = (0.04 * 5 / 12) * 0.85;
    registerPartyGroup('set_beacon_3', b3Avg, 0.04, 'all', false);
  }
  if (cBeacon >= 5) {
    const b5OtherAvg = (0.05 * 7 / 12) * 0.85;
    const b5SelfAvg = (0.08 * 7 / 12) * 0.85;
    const b5ProtExtra = (0.03 * 7 / 12) * 0.85;
    registerPartyGroup('set_beacon_5', b5OtherAvg, 0.08, 'all', false, {
      selfValue: b5SelfAvg,
      protectedExtra: b5ProtExtra,
    });
    ehpUniqueMult *= 1.05;
  }

  // [set_weave] 교차: 2셋 평타→다음일반기+8%, 3셋 일반기→다음평타2회+14%, 5셋 양쪽소비→4초 본체+10% & MP5%(CD8)
  const cWeave = setCounts.set_weave ?? 0;
  const weaveRatio = clamp(Math.min(profile.basicShare, profile.skillShare) * 3.4, 0.15, 1.0);
  if (cWeave >= 2) skillBonus += 0.08 * clamp(profile.basicShare * 2.8, 0.20, 0.85);
  if (cWeave >= 3) basicBonus += 0.14 * clamp(profile.skillShare * 1.4, 0.35, 0.90);
  if (cWeave >= 5) {
    directAllBonus += 0.10 * 0.48 * weaveRatio;
  }

  // =========================================================================
  // 2) 50종 방어구 고유 효과 (전 10계열 × 5부위)
  // =========================================================================

  // --- 여명 (set_dawn) 5종 ---
  const uFocus = getU('u_helm_focus');       // 5초 무피해 뒤 스킬 시전 → 2.5초 비평타 피해 +20/30/40%
  if (uFocus) {
    const focusUp = (profile.isMelee ? 0.13 : (isBossLike ? 0.27 : 0.25));
    skillBonus += uFocus.v1 * focusUp;
  }
  const uLast = getU('u_armor_last');        // 치명상 HP 1 버팀 + 2/2.5/3초 무적 (CD 90초)
  if (uLast) ehpUniqueMult *= 1 + 0.05 * uLast.raw1;
  const uBell = getU('u_glove_bell');        // 일반 스킬 2종 4초 내 → 3초 스킬 +4/5/6% (CD 6초)
  if (uBell) skillBonus += uBell.v1 * 0.48;
  const uQuiet = getU('u_boot_quiet');       // 2초 이동 <1m → 스킬 +2.4/3/3.6%
  if (uQuiet) skillBonus += uQuiet.v1 * stationaryUp;
  const uDawnstar = getU('u_acc_dawnstar');  // 궁극기 → 6초 본체 +8/10/12% (CD 20초)
  if (uDawnstar) directAllBonus += uDawnstar.v1 * clamp(0.30 * dodgeRate, 0.22, 0.36);

  // --- 속사 (set_rapid) 5종 ---
  const uScope = getU('u_helm_scope');       // 같은 적 평타 2연속부터 평타 +5/6/7%
  if (uScope) basicBonus += uScope.v1 * sameTargetUp;
  const uFletch = getU('u_armor_fletching'); // 평타 5회마다 보호막 4/5/6% 4초 (CD 6초)
  if (uFletch) ehpUniqueMult *= 1 + uFletch.v1 * 0.9;
  const uDouble = getU('u_glove_double');    // 평타 적중 10/12.5/15% 복제
  if (uDouble) basicCloneMult *= 1 + uDouble.v1;
  const uStride = getU('u_boot_stride');     // 2m 이동 평타 +v1% / 평타 8회 +v2% (높은 값)
  if (uStride) basicBonus += Math.max(uStride.v1 * moveUp * 0.72, uStride.v2 * 0.65);
  const uThimble = getU('u_acc_thimble');    // 평타 4회마다 MP v1% 회복, MP>=80%(또는 분노)면 3초 평타 +v2% (CD 4초)
  if (uThimble) basicBonus += uThimble.v2 * 0.70 * mpHighUptime;

  // --- 군세 (set_legion) 5종 ---
  const uHorn = getU('u_helm_horn');         // 스킬 → 4초 소환수 +5.6/7/8.4% (CD 6초)
  if (uHorn && hasSummon) summonBonus += uHorn.v1 * 0.64;
  const uGuard = getU('u_armor_guard');      // 소환수 있으면 받피감 -4/5/6%, 없으면 전투시작 보호막
  if (uGuard) ehpUniqueMult *= 1 + (hasSummon ? uGuard.v1 * 1.15 : uGuard.v1 * 0.35);
  const uBaton = getU('u_glove_baton');      // 평타 적중 적에게 3초 소환수 +4/5/6% (단일 대상)
  if (uBaton && hasSummon) summonBonus += uBaton.v1 * (isBossLike ? 0.90 : 0.60);
  const uRally = getU('u_boot_rally');       // 소환수 소환 시 5초 이속 +v1%, 소환수 +v2% (CD 8초)
  if (uRally && hasSummon) summonBonus += uRally.v2 * 0.48;
  const uKnot = getU('u_acc_knot');          // 소환수 적중 → 4초 주인 스킬 +6.4/8/9.6% (CD 5초)
  if (uKnot && hasSummon) skillBonus += uKnot.v1 * 0.78;

  // --- 모래바람 (set_dune) 5종 ---
  const uInsight = getU('u_helm_insight');   // 궁극기(주기 ~22~30초) → 일반기 잔여쿨 -30/37.5/45%, ≤1초 칸 첫시전 +8/10/12%
  if (uInsight) {
    const effCdrNow = profile.cdrToMag ? 0 : clamp(stats?.cdr ?? 0.40, 0, 0.75);
    cdSkillMult *= 1 + uInsight.v1 * (0.085 * (1 - effCdrNow * 0.25));
    skillBonus += uInsight.v2 * 0.08;
  }
  const uWindguard = getU('u_armor_windguard'); // 회피/궁극기 → 보호막 6.4/8/9.6% 5초 (CD 8초)
  if (uWindguard) ehpUniqueMult *= 1 + uWindguard.v1 * 0.85;
  const uHourglass = getU('u_glove_hourglass'); // 일반기 3회마다 다음 일반기 +8/10/12%
  if (uHourglass) skillBonus += uHourglass.v1 * 0.22;
  const uGale = getU('u_boot_gale');         // 회피 후 3초 이속+30%, 치확 +15/22.5/30%p (상한 시 본체 +4/5/6%, 궁극기 폴백)
  if (uGale) {
    const galeUp = clamp(0.18 * dodgeRate, 0.14, 0.24);
    if (rawCritNow >= 0.995) {
      directAllBonus += uGale.v2 * galeUp;
    } else {
      galeCritAdd += uGale.v1 * galeUp;
    }
  }
  const uCompass = getU('u_acc_compass');    // 6m 이동마다 궁극기 잔여쿨 -0.4/0.5/0.6초 (CD 5초)
  if (uCompass) cdSkillMult *= 1 + uCompass.raw1 * 0.020 * moveUp;

  // --- 역린 (set_scale) 5종 ---
  const uVisor = getU('u_helm_visor');       // 4m 이내 치명타 피해 +8/10/12%p
  if (uVisor) visorCritMultAdd += uVisor.v1 * meleeUp;
  const uThorn = getU('u_armor_thorn');      // 4m 이내 피격 시 25/37.5/50% 반사
  if (uThorn) {
    procDpsPct += uThorn.v1 * 0.018 * meleeUp;
    ehpUniqueMult *= 1.02;
  }
  const uFury = getU('u_glove_fury');        // 공속 단계당 +v1%(기본1단계~최대6단계, 평균 ~1.9단계) + 3타 평타 +v2%(공속캡 시 +v3%)
  if (uFury) {
    const avgStage = profile.isMelee ? 2.0 : 1.3;
    furyAspdAdd += uFury.v1 * avgStage;
    const thirdBasicBonus = isAtSpeedCap ? uFury.v3 : uFury.v2;
    basicBonus += thirdBasicBonus / 3.0;
  }
  const uBrace = getU('u_boot_brace');       // 근접 적중 3초 이속 +v1%, 받피감 -v2% (CD 4초)
  if (uBrace) ehpUniqueMult *= 1 + uBrace.v2 * 0.85 * meleeUp;
  const uBlood = getU('u_acc_blood');        // 4m 이내 본체 +v1%, 피격 시 4초 대신 +v2% (CD 6초)
  if (uBlood) {
    const bloodAvg = uBlood.v1 * (1 - hurtTriggerUp * 0.65) + uBlood.v2 * (hurtTriggerUp * 0.65);
    directAllBonus += bloodAvg * meleeUp;
  }

  // --- 고목 (set_elder) 5종 ---
  const uSprout = getU('u_helm_sprout');     // 궁극기 → 6초 치유 +16/20/24% (CD 18초)
  if (uSprout) armorHealMult *= 1 + uSprout.v1 * 0.34;
  const uPulse = getU('u_armor_pulse');      // 피격 HP<60% → 16/20/24% 보호막 6초 (CD 24초)
  if (uPulse) ehpUniqueMult *= 1 + uPulse.v1 * 0.40;
  const uAid = getU('u_glove_aid');          // HP<60% 아군 치유 +v1%, 그 외 +v2%
  if (uAid) armorHealMult *= 1 + (uAid.v1 * 0.35 + uAid.v2 * 0.65);
  const uRoot = getU('u_boot_root');         // 동료 직접 치유 시 이속 +12/15/18% 4초
  if (uRoot && profile.allyHealFreq > 0) ehpUniqueMult *= 1 + 0.025 * profile.allyHealFreq;
  const uReap = getU('u_acc_reap');          // 처치 시 10%(천장 10회) 4m 폭발 공격력 100/150/200% (CD 0.5초)
  if (uReap && !isBossLike) {
    procDpsPct += uReap.v1 * (isRiftLike ? 0.022 : 0.012);
  }

  // --- 약탈자 (set_raider) 5종 ---
  const uGuide = getU('u_helm_guide');       // 처음 맞히는 적 첫 시전 +6.4/8/9.6%
  if (uGuide) directAllBonus += uGuide.v1 * (isBossLike ? 0.025 : 0.28);
  const uPocket = getU('u_armor_pocket');    // 파티 5처치 → 6.4/8/9.6% 보호막 6초 (CD 8초)
  if (uPocket && !isBossLike) ehpUniqueMult *= 1 + uPocket.v1 * 0.75;
  const uExecute = getU('u_glove_execute');  // HP 20% 미만 적 본체 타격 +20/30/40% (조화평균 정밀식 · 균열 오버킬 감쇠 반영)
  if (uExecute) {
    const harmonicGain = (1 / (0.80 + 0.20 / (1 + uExecute.v1))) - 1;
    directAllBonus += harmonicGain * (isBossLike ? 1.0 : 0.72);
  }
  const uAfter = getU('u_boot_after');       // 회피 쿨-1초 + 2.5m 폭발 공격력 80/120/160%
  if (uAfter) procDpsPct += uAfter.v1 * (isBossLike ? 0.005 : 0.011);
  const uGreed = getU('u_acc_greed');        // 엘리트 직접 처치 시 기본 처치 골드 2/2.75/3.5배 추가
  if (uGreed && !isBossLike) {
    // 대균열 1판 기준 엘리트 처치 골드 비중 및 4인 직접 처치 분담 반영 등가 파티 골드 보너스 (%p)
    armorGoldBonusPct += uGreed.raw1 * 4.0;
  }

  // --- 잿불 (set_ember) 5종 ---
  if (hasDot) {
    const uSoot = getU('u_helm_soot');       // 내 DoT 적에게 본체 +3.2/4/4.8%
    if (uSoot) directAllBonus += uSoot.v1 * profile.dotUptime;
    const uAsh = getU('u_armor_ashcoat');    // 내 DoT 적에게 받피감 -6.4/8/9.6%
    if (uAsh) ehpUniqueMult *= 1 + uAsh.v1 * profile.dotUptime;
    const uSpark = getU('u_glove_spark');    // 내 DoT +6.4/8/9.6%
    if (uSpark) dotBonus += uSpark.v1;
    const uCinder = getU('u_boot_cinder');   // 내 DoT 틱 → 5초 이속 +v1%, 내 DoT +v2% (CD 7초)
    if (uCinder) dotBonus += uCinder.v2 * 0.70 * profile.dotUptime;
    const uWick = getU('u_acc_wick');        // 내 DoT 적 평타 적중 → 4초 그 적 DoT +8/10/12% (CD 6초)
    if (uWick) dotBonus += uWick.v1 * 0.64 * profile.dotUptime;
  }

  // --- 봉화 (set_beacon) 5종 ---
  const uSignal = getU('u_helm_signal');     // 궁극기 → 5초 다른 동료 직접피해 +2.4/3/3.6% (CD 20초)
  if (uSignal) registerPartyGroup('u_helm_signal_0', uSignal.v1 * 0.25, uSignal.v1, 'all', true);
  const uSentry = getU('u_armor_sentry');    // 스킬 → 최저 HP 동료 보호막 6.4/8/9.6% 5초 (CD 10초)
  if (uSentry) ehpUniqueMult *= 1 + uSentry.v1 * 0.55;
  const uMarch = getU('u_glove_march');      // 서로 다른 일반기 2종 5초 내 → 4초 다른 동료 평타 +3.2/4/4.8% (CD 8초)
  if (uMarch) registerPartyGroup('u_glove_march_0', uMarch.v1 * 0.48, uMarch.v1, 'basic', true);
  const uTorch = getU('u_boot_torch');       // 회피/궁극기 → 5초 파티 이속 +12/15/18% (CD 10초)
  if (uTorch) ehpUniqueMult *= 1.02;
  const uChime = getU('u_acc_chime');        // 전투 시작·15초마다 4초 다른 동료 스킬 +4/5/6%
  if (uChime) registerPartyGroup('u_acc_chime_0', uChime.v1 * 0.27, uChime.v1, 'skill', true);

  // --- 교차 (set_weave) 5종 ---
  const uInhale = getU('u_helm_inhale');     // 평타→3초 첫 일반기 MP-v1% (무마나/MP>=80%면 대신 피해 +v2%)
  if (uInhale) skillBonus += uInhale.v2 * 0.65 * mpHighUptime;
  const uBreath = getU('u_armor_breath');    // 평타+일반기 4초 내 → 4초 받피감 -6.4/8/9.6% (CD 6초)
  if (uBreath) ehpUniqueMult *= 1 + uBreath.v1 * 0.65;
  const uOffbeat = getU('u_glove_offbeat');  // 일반기→4초 첫 평타 직접피해 +16/20/24%
  if (uOffbeat) basicBonus += uOffbeat.v1 * clamp(0.28 + profile.skillShare * 0.25, 0.25, 0.50);
  const uTurn = getU('u_boot_turn');         // 평타→3초 일반기 → 회피 쿨 -0.8/1/1.2초 (CD 5초)
  if (uTurn) ehpUniqueMult *= 1 + 0.02 * uTurn.raw1;
  const uRefrain = getU('u_acc_refrain');    // 평타→일반기→평타 5초 내 → 4초 본체 +4.8/6/7.2% (CD 6초)
  if (uRefrain) directAllBonus += uRefrain.v1 * 0.62 * weaveRatio;

  // =========================================================================
  // 3) 게임 원문 fallback() 보정 (items/armor_state.gd:268-278)
  //    - 전투 시작/마지막 소환·DoT 이후 8초 경과 시에만 발동 → 30초 평균 22/30, 120초 평균 112/120
  //    - LEGION_FALLBACK은 active(uid)인 고유 제외 (비소환수도 스킬 시전 시 u_helm_horn, 평타 시 u_glove_baton 활성)
  //    - set_ember는 active(u_boot_cinder) 시 -1 차감 (비DoT 영웅은 DoT 틱 없어 u_boot_cinder 미활성)
  // =========================================================================
  let fallbackPieces = 0;
  if (!hasSummon && cLegion > 0) {
    if (uniques.u_helm_horn) fallbackPieces += 0.36;    // 4s/6s 스킬 시전 활성 제외
    if (uniques.u_glove_baton) fallbackPieces += 0.15;  // 3s 평타 적중 활성 제외
    if (uniques.u_boot_rally) fallbackPieces += 1.0;    // 소환 시에만 활성 → 비소환수 상시 비활성
    if (uniques.u_acc_knot) fallbackPieces += 1.0;      // 소환수 적중 시에만 활성 → 비소환수 상시 비활성
  }
  if (!hasDot && cEmber > 0) {
    fallbackPieces += cEmber;
  } else if (hasDot && cEmber > 0 && profile.dotUptime < 0.85) {
    const noDotFrac = Math.max(0, 1 - profile.dotUptime) * 0.5;
    const cinderActivePenalty = uniques.u_boot_cinder ? 0.70 * profile.dotUptime : 0;
    fallbackPieces += Math.max(0, cEmber - cinderActivePenalty) * noDotFrac;
  }
  const fallbackCap = 0.01 * Math.min(fallbackPieces, 2);
  const fallback30 = fallbackCap * ((30 - 8) / 30);
  const fallback120 = fallbackCap * ((120 - 8) / 120);

  // =========================================================================
  // 4) 자신에게 적용되는 방어구 파티 피해 증폭 (items/armor_runtime.gd:77-87)
  //    - 단독 평가(includeSelfPartyAmp !== false)에서만 1회 반영 (파티 환산에서는 computePartyArmorAmpCap이 1회 일괄 적용)
  // =========================================================================
  const selfPartyCap = computePartyArmorAmpCap([{
    heroId,
    isSupport: profile.isHealer,
    basicShare: profile.basicShare,
    skillShare: profile.skillShare,
    directShare: profile.directShare,
    armorPartyGroups,
    supportReadiness: 1.0,
  }]);
  const selfDirectBasicAmp = context?.includeSelfPartyAmp === false ? 0 : (selfPartyCap.perMemberDirectBasic[0] ?? 0);
  const selfDirectSkillAmp = context?.includeSelfPartyAmp === false ? 0 : (selfPartyCap.perMemberDirectSkill[0] ?? 0);

  // =========================================================================
  // 5) 게임 원문(armor_runtime.gd:69-113) 동일 합연산 채널 분해 (교차 곱연산 오차 0%)
  //    - directAllBonus + fallback + selfDirectAmp는 skillBonus·basicBonus와 동일 plus 합연산 풀에 가산
  //    - 소환수(summonBonus)·지속피해(dotBonus)는 독립 채널 비중대로 합산
  // =========================================================================
  const nonBasicSum = Math.max(0.05, 1 - profile.basicShare);
  const skillInNonBasic = profile.skillShare / nonBasicSum;
  const summonInNonBasic = profile.summonShare / nonBasicSum;
  const dotInNonBasic = profile.dotShare / nonBasicSum;
  const nonWeaponSkill30 = Math.max(
    0.5,
    skillInNonBasic * (1 + directAllBonus + fallback30 + selfDirectSkillAmp + skillBonus) * cdSkillMult
      + summonInNonBasic * (1 + summonBonus)
      + dotInNonBasic * (1 + dotBonus),
  );
  const nonWeaponSkill120 = Math.max(
    0.5,
    skillInNonBasic * (1 + directAllBonus + fallback120 + selfDirectSkillAmp + skillBonus) * cdSkillMult
      + summonInNonBasic * (1 + summonBonus)
      + dotInNonBasic * (1 + dotBonus),
  );
  const nonWeaponBasic30 = Math.max(0.5, (1 + directAllBonus + fallback30 + selfDirectBasicAmp + basicBonus) * basicCloneMult);
  const nonWeaponBasic = Math.max(0.5, (1 + directAllBonus + fallback120 + selfDirectBasicAmp + basicBonus) * basicCloneMult);
  const nonWeaponShared120 = Math.max(0.5, 1 + procDpsPct);
  const nonWeaponShared30 = nonWeaponShared120;

  // 개인 기준 파티 증폭 기여 요약 (표준 동료 3인 기준 25% 평타 / 75% 스킬, 상한 8% 반영)
  let partyAllSum = 0;
  let partyBasicSum = 0;
  let partySkillSum = 0;
  for (const entry of Object.values(armorPartyGroups)) {
    const allyAvg = entry.value + (Number.isFinite(entry.protectedExtra) ? entry.protectedExtra / 3 : 0);
    if (entry.mode === 'basic') partyBasicSum += allyAvg;
    else if (entry.mode === 'skill') partySkillSum += allyAvg;
    else partyAllSum += allyAvg;
  }
  const effPartyBasic = Math.min(ARMOR_PARTY_LIMIT, partyAllSum + partyBasicSum);
  const effPartySkill = Math.min(ARMOR_PARTY_LIMIT, partyAllSum + partySkillSum);
  const armorPartyAmpPct = round2(Math.min(ARMOR_PARTY_LIMIT, 0.25 * effPartyBasic + 0.75 * effPartySkill) * 100);
  const armorDpsMult120 = round4(
    nonWeaponShared120 * (nonBasicSum * nonWeaponSkill120 + profile.basicShare * nonWeaponBasic),
  );

  return {
    galeCritAdd,
    visorCritMultAdd,
    nonWeaponShared30,
    nonWeaponShared120,
    nonWeaponSkill30,
    nonWeaponSkill120,
    nonWeaponBasic30,
    nonWeaponBasic,
    furyAspdAdd,
    ehpUniqueMult,
    armorHealMult,
    armorGoldBonusPct: round2(armorGoldBonusPct),
    armorPartyAmpPct,
    armorSelfPartyAmpPct: round2((selfPartyCap.perMemberAmp[0] ?? 0) * 100),
    armorPartyGroups,
    armorDpsMult120,
    profile,
  };
}

/**
 * 기대 DPS 산출 모델 (30초 단기 / 120초 지속)
 * - DamageCalc.compute + StatBlock + Aspect.mult_info + 장비 고유/세트/인장 효과 기반 결정적 해석 모형
 * - 범용 무기 고유 옵션 8/8종 + 전무 고유 옵션(본체/각인) 280/280종 60Hz 실측 정본 완전 통합
 * - 세리스 물리·마법 하이브리드 가중 공격력 + 레네 여신의 가호(20중첩)/이단 표식/가속(공속 상한 4.0x) 반영
 * - 이중 합산 원천 차단: 각인 기본 최종피해(5*tier+(tier+1)*awaken)는 stats.final_out에 1회만,
 *   무기 고유 옵션은 순수 메커니즘 증가율만 별도 적용한다.
 */
function evaluateExpectedDps(heroId, stats, eqEffects, options = {}) {
  const hero = HERO_MAP.get(heroId);
  const { isPhysical, isHybrid } = getHeroAttackProfile(hero);
  const rawTarget = String(options.target ?? 'boss');
  const targetType = ['boss', 'rift', 'elite', 'normal'].includes(rawTarget) ? rawTarget : 'boss';
  const activeLoadout = Array.isArray(options.activeLoadout) ? options.activeLoadout.filter(Boolean) : null;
  const hybridWeights = getHybridAttackWeights(heroId, activeLoadout);
  const mainAtkBase = isHybrid
    ? (stats.phys_atk * hybridWeights.wPhys + stats.mag_atk * hybridWeights.wMag)
    : (isPhysical ? stats.phys_atk : stats.mag_atk);
  // 서도희(hp_dmg 패시브·HP 비례 계수): 최대 HP의 일부가 실질 공격력에 기여
  const mainAtk = heroId === 'seodohee' ? mainAtkBase + (stats.max_hp ?? 0) * 0.12 : mainAtkBase;

  // 기본 대상 피해 (무기 고유옵션 u_cw_giant 미적용 순수 스탯)
  const baseTargetDmg = targetType === 'rift'
    ? (0.30 * (stats.boss_dmg ?? 0) + 0.35 * (stats.elite_dmg ?? 0) + 0.35 * (stats.normal_dmg ?? 0))
    : (stats[targetType + '_dmg'] ?? 0);

  // 방어구·장신구 10개 세트 계열(2/3/5) + 50종 고유 효과 통합 배율
  const nw = computeNonWeaponGearMultipliers(heroId, eqEffects, targetType, { stats, activeLoadout });
  const {
    galeCritAdd,
    visorCritMultAdd,
    nonWeaponShared30,
    nonWeaponShared120,
    nonWeaponSkill30,
    nonWeaponSkill120,
    nonWeaponBasic30,
    nonWeaponBasic,
    furyAspdAdd,
  } = nw;

  const effCrit = Math.min(1.0, (stats.raw_crit_chance ?? stats.crit_chance ?? 0) + galeCritAdd);
  const effCritMult = (stats.crit_mult ?? 1.5) + (visorCritMultAdd ?? 0);
  const critFactor = 1 + effCrit * Math.max(0, effCritMult - 1);

  const aspectFactor = 1 + stats.aspect_out;
  const ampFactor = 1 + stats.dmg_amp;
  const baseTargetFactor = 1 + baseTargetDmg;
  const finalOut = stats.final_out;

  // 대균열(rift) 다수전에서는 주속성 스킬 범위(skill_area)가 광역 타격 커버리지에 실질 기여 (단일 보스에서는 1.0)
  // skill_range.gdc L185-227: HYBRID(세리스)는 max(skill_area_phys, skill_area_mag) 적용
  const userArea = isHybrid
    ? Math.max(stats.skill_area_phys ?? 0, stats.skill_area_mag ?? 0)
    : (isPhysical ? (stats.skill_area_phys ?? 0) : (stats.skill_area_mag ?? 0));
  const riftAreaFactor = targetType === 'rift' ? Math.pow(1 + Math.max(0, userArea) / 100, 0.45) : 1.0;

  // P107/P108 방어 관통(armor_pen) 실질 통과율 배율 (Lv.99 기준 방어 1440 / 마저 1080, k=1090)
  const armorPen = clamp(stats.armor_pen ?? 0, 0, 0.9);
  const refArm = isHybrid ? 1260 : (isPhysical ? 1440 : 1080);
  const armorPenFactor = armorPen > 0 ? ((refArm + 1090) / (refArm * (1 - armorPen) + 1090)) : 1.0;

  // 무기 고유 옵션 미적용 기준 공통 직접 타격 배율 (각인 기본 최종피해 finalOut은 여기서 1회만 반영)
  const basePerHitCore = mainAtk * critFactor * baseTargetFactor * ampFactor * aspectFactor * finalOut * riftAreaFactor * armorPenFactor;

  // 스킬/기본공격 회전율 (PCK r106 + 60Hz 실전 공속 감쇠 계수 반영)
  const baseSpeed = heroBases[heroId]?.base_atk_speed || 1.0;
  const speedCap = stats.speed_cap ?? (baseSpeed * ATK_SPEED_CAP_MULT);
  const hasReneS8 = heroId === 'rene' && Boolean(activeLoadout?.includes('rene_s8'));
  const combatSpeedCap = hasReneS8 ? Math.max(speedCap, baseSpeed * 4.0) : speedCap;
  const rawAtkSpeed = stats.raw_atk_speed ?? stats.atk_speed;
  const baseSpdForCombat = combatSpeedCap > speedCap ? rawAtkSpeed : (stats.atk_speed ?? baseSpeed);
  const effAtkSpeed = Math.min(combatSpeedCap, baseSpdForCombat * (1 + furyAspdAdd));
  const rawBasicRate = effAtkSpeed / baseSpeed;
  const aspdProfile = getHeroAttackSpeedProfile(heroId, {
    cdr: stats.cdr,
    activeLoadout,
    uniques: eqEffects.uniques,
  });
  const useTheoretical = Boolean(options._useTheoreticalAspd);
  const satBasic = rate => (useTheoretical ? rate : rate / (1 + 0.18 * Math.max(0, rate - 1)));
  const effBasicRate = satBasic(rawBasicRate);
  const SKILL_CAST_LOCK_SEC = 1.8;
  const baseCycleSec = 12.0 + SKILL_CAST_LOCK_SEC;
  const effCd = 12.0 * (1 - stats.cdr) + SKILL_CAST_LOCK_SEC;
  const skillRate30 = (1 + 30 / effCd) / (1 + 30 / baseCycleSec);
  const skillRate120 = (1 + 120 / effCd) / (1 + 120 / baseCycleSec);

  const wb120 = useTheoretical ? aspdProfile.theoreticalWeight : aspdProfile.realAttackSpeedWeight;
  const wb30 = clamp(wb120 * 0.82, 0.005, 0.65);
  const ws30 = 1 - wb30;
  const ws120 = 1 - wb120;

  // 무기 고유 옵션 미적용 기준선 DPS (순수 무기 고유 옵션 배율 분해의 기준점; P107 skill_dmg / basic_dmg 반영)
  const skillDmgMult = 1 + (stats.skill_dmg ?? 0);
  const basicDmgMult = 1 + (stats.basic_dmg ?? 0);
  const baseSkillTerm30 = ws30 * skillRate30 * nonWeaponSkill30 * skillDmgMult;
  const baseBasicTerm30 = wb30 * effBasicRate * nonWeaponBasic30 * basicDmgMult;
  const baseCadence30 = baseSkillTerm30 + baseBasicTerm30;
  const baseSkillTerm120 = ws120 * skillRate120 * nonWeaponSkill120 * skillDmgMult;
  const baseBasicTerm120 = wb120 * effBasicRate * nonWeaponBasic * basicDmgMult;
  const baseCadence120 = baseSkillTerm120 + baseBasicTerm120;

  const skillShare30 = baseCadence30 > 0 ? baseSkillTerm30 / baseCadence30 : ws30;
  const basicShare30 = baseCadence30 > 0 ? baseBasicTerm30 / baseCadence30 : wb30;
  const skillShare120 = baseCadence120 > 0 ? baseSkillTerm120 / baseCadence120 : ws120;
  const basicShare120 = baseCadence120 > 0 ? baseBasicTerm120 / baseCadence120 : wb120;

  const baseDps30 = basePerHitCore * nonWeaponShared30 * baseCadence30;
  const baseDps120 = basePerHitCore * nonWeaponShared120 * baseCadence120;

  // --------------------------------------------------------------------------
  // 무기 고유 옵션 통합 계산 (범용 8/8종 + 전무 280/280종 본체 및 각인)
  // --------------------------------------------------------------------------
  let giantAdd = 0;
  let sharedGearMult30 = nonWeaponShared30;
  let sharedGearMult120 = nonWeaponShared120;
  let skillExtra30 = nonWeaponSkill30;
  let skillExtra120 = nonWeaponSkill120;
  let basicExtra30 = nonWeaponBasic30;
  let basicExtra120 = nonWeaponBasic;
  let exclMult30 = 1.0;
  let exclMult120 = 1.0;
  let commonNonGiantMult30 = 1.0;
  let commonNonGiantMult120 = 1.0;
  let partyAmp120Pct = 0;

  const hasLoadout = Boolean(activeLoadout && activeLoadout.length > 0);
  const assumedActive = !hasLoadout;
  const statContext = {
    rawCritChance: stats.raw_crit_chance ?? stats.crit_chance ?? 0.65,
    critChance: stats.crit_chance ?? 0.65,
    cdr: stats.cdr ?? 0.35,
    atkSpeed: effAtkSpeed,
    speedCap: combatSpeedCap,
  };

  const uniqueDetails = [];

  for (const [uid, u] of Object.entries(eqEffects.uniques ?? {})) {
    const val = Number(u?.value ?? 0);
    const grade = u?.grade ?? 4;
    const awaken = u?.awaken ?? 0;
    const source = u?.source ?? (awaken > 0 ? 'engraving' : 'intrinsic');
    const name = u?.name ?? uniqueEffects[uid]?.name ?? uid;

    // Case A: 범용 무기 고유 옵션 8종
    if (COMMON_WEAPON_UNIQUE_SET.has(uid)) {
      let active = true;
      let inactiveReason = null;
      let category = 'dps';
      let delta30Pct = 0;
      let delta120Pct = 0;
      let note = '';

      if (uid === 'u_cw_giant') {
        const w = targetType === 'normal' ? 0 : (targetType === 'rift' ? 0.65 : 1.0);
        if (w > 0) {
          const addVal = (val / 100) * w;
          giantAdd += addVal;
          const relPct = (((1 + baseTargetDmg + addVal) / (1 + baseTargetDmg)) - 1) * 100;
          delta30Pct = relPct;
          delta120Pct = relPct;
          note = targetType === 'rift'
            ? `대균열 보스·엘리트 비중(65%) 대상 피해 +${(addVal * 100).toFixed(1)}%p 가산`
            : `보스·엘리트 대상 피해 +${val.toFixed(1)}%p 가산`;
        } else {
          active = false;
          inactiveReason = '일반 몬스터 대상 미발동';
          note = '일반 몬스터 대상에는 거인 사냥이 적용되지 않음';
        }
      } else if (uid === 'u_cw_reson') {
        const skBoost = (val / 100) * 0.25;
        skillExtra30 *= 1 + skBoost;
        skillExtra120 *= 1 + skBoost;
        delta30Pct = skillShare30 * skBoost * 100;
        delta120Pct = skillShare120 * skBoost * 100;
        commonNonGiantMult30 *= 1 + delta30Pct / 100;
        commonNonGiantMult120 *= 1 + delta120Pct / 100;
        note = `3스킬마다 다음 스킬 +${val.toFixed(1)}% (평균 스킬 피해 +${(skBoost * 100).toFixed(2)}%)`;
      } else if (uid === 'u_cw_frost') {
        const uptime = targetType === 'boss' ? 0.70 : 0.78;
        const boost = (val / 100) * uptime;
        sharedGearMult30 *= 1 + boost;
        sharedGearMult120 *= 1 + boost;
        delta30Pct = boost * 100;
        delta120Pct = boost * 100;
        commonNonGiantMult30 *= 1 + boost;
        commonNonGiantMult120 *= 1 + boost;
        note = `스킬 적중 2초 둔화 대상 피해 +${val.toFixed(1)}% (가동률 ${Math.round(uptime * 100)}%)`;
      } else if (uid === 'u_cw_flurry') {
        const aoeMult = (targetType === 'rift' || targetType === 'normal') ? 1.35 : (targetType === 'elite' ? 1.15 : 1.0);
        const basicBoost = (val / 100) * 0.25 * aoeMult;
        basicExtra30 *= 1 + basicBoost;
        basicExtra120 *= 1 + basicBoost;
        delta30Pct = basicShare30 * basicBoost * 100;
        delta120Pct = basicShare120 * basicBoost * 100;
        commonNonGiantMult30 *= 1 + delta30Pct / 100;
        commonNonGiantMult120 *= 1 + delta120Pct / 100;
        note = `평타 4타마다 3m 충격파(${val.toFixed(0)}%, 평타 비중 ${Math.round(basicShare120 * 100)}% 반영)`;
      } else if (uid === 'u_cw_bleed') {
        if (effCrit <= 0) {
          active = false;
          inactiveReason = '치명타 확률 0% (출혈 미발동)';
          note = '치명타 적중 시 발동 — 현재 치명타 확률 0%';
        } else {
          const hitsPerSec = Math.max(1.5, effBasicRate * 1.1 + 4 / Math.max(1.5, effCd));
          const rawUptime = 1 - ((1 - effCrit) ** (4 * hitsPerSec));
          const up30 = rawUptime * 0.94;
          const up120 = rawUptime * 0.98;
          const targetMult = (targetType === 'rift' || targetType === 'normal') ? 1.45 : (targetType === 'elite' ? 1.20 : 1.0);
          const rel30 = ((val / 100) * up30 * 1.18 * targetMult) / (3.5 * Math.max(0.7, baseCadence30) * critFactor);
          const rel120 = ((val / 100) * up120 * 1.18 * targetMult) / (3.5 * Math.max(0.7, baseCadence120) * critFactor);
          sharedGearMult30 *= 1 + rel30;
          sharedGearMult120 *= 1 + rel120;
          delta30Pct = rel30 * 100;
          delta120Pct = rel120 * 100;
          commonNonGiantMult30 *= 1 + rel30;
          commonNonGiantMult120 *= 1 + rel120;
          note = `치명타 시 4초 출혈(초당 공 ${val.toFixed(1)}%, 치확 ${(effCrit * 100).toFixed(1)}% 기반 가동률 ${(up120 * 100).toFixed(0)}%)`;
        }
      } else if (uid === 'u_cw_momentum') {
        if (targetType === 'boss') {
          active = false;
          inactiveReason = '단일 보스전 미발동 (적 처치 트리거)';
          note = '적 처치 시 5초 공속 중첩 — 단일 보스전에서는 0% (대균열/잡몹전 전용)';
        } else {
          const stacks30 = targetType === 'elite' ? 2.0 : 3.5;
          const stacks120 = targetType === 'elite' ? 2.5 : 4.3;
          const addPct30 = (val / 100) * stacks30;
          const addPct120 = (val / 100) * stacks120;
          const agiBase = baseSpeed * (1 + Math.max(0, (stats.agility ?? 1) - 1) * 0.005);
          const newSpd30 = Math.min(combatSpeedCap, rawAtkSpeed + agiBase * addPct30);
          const newSpd120 = Math.min(combatSpeedCap, rawAtkSpeed + agiBase * addPct120);
          const ratio30 = effBasicRate > 0 ? satBasic(newSpd30 / baseSpeed) / effBasicRate : 1;
          const ratio120 = effBasicRate > 0 ? satBasic(newSpd120 / baseSpeed) / effBasicRate : 1;
          const extra30 = Math.max(0, ratio30 - 1);
          const extra120 = Math.max(0, ratio120 - 1);
          basicExtra30 *= 1 + extra30;
          basicExtra120 *= 1 + extra120;
          delta30Pct = basicShare30 * extra30 * 100;
          delta120Pct = basicShare120 * extra120 * 100;
          commonNonGiantMult30 *= 1 + delta30Pct / 100;
          commonNonGiantMult120 *= 1 + delta120Pct / 100;
          note = extra120 <= 1e-6
            ? `평균 ${stacks120.toFixed(1)}중첩 공속 +${(addPct120 * 100).toFixed(1)}% — 공속 상한(3.0x) 도달로 추가 효율 0%`
            : `적 처치 평균 ${stacks120.toFixed(1)}중첩 공속 +${(addPct120 * 100).toFixed(1)}% (실전 공속 가중치 ${Math.round(basicShare120 * 100)}% 적용)`;
        }
      } else if (uid === 'u_cw_reflux') {
        if (targetType === 'boss') {
          active = false;
          inactiveReason = '단일 보스전 미발동 (스킬 처치 트리거)';
          note = '스킬 처치 시 일반 스킬 쿨감 — 단일 보스전에서는 0% (대균열/잡몹전 전용)';
        } else {
          // 4인 파티 처치 분담 · 1초 ICD · 시전 잠금(1.8초) · 일반 스킬 한정(궁극기 제외) 반영
          const cdOnly = Math.max(0.5, 12.0 * (1 - (stats.cdr ?? 0)));
          const cdFrac = cdOnly / Math.max(cdOnly, effCd);
          const trig30 = targetType === 'elite' ? 0.08 : 0.21;
          const trig120 = targetType === 'elite' ? 0.10 : 0.25;
          const rv30 = trig30 * val;
          const rv120 = trig120 * val;
          const skBoost30 = 0.65 * ((cdFrac * rv30) / (1 + (1 - cdFrac) * rv30));
          const skBoost120 = 0.65 * ((cdFrac * rv120) / (1 + (1 - cdFrac) * rv120));
          skillExtra30 *= 1 + skBoost30;
          skillExtra120 *= 1 + skBoost120;
          delta30Pct = skillShare30 * skBoost30 * 100;
          delta120Pct = skillShare120 * skBoost120 * 100;
          commonNonGiantMult30 *= 1 + delta30Pct / 100;
          commonNonGiantMult120 *= 1 + delta120Pct / 100;
          note = `스킬 처치 일반 스킬 쿨 −${val.toFixed(2)}초(재사용 1초, 4인 분담·시전잠금 반영 대균열/잡몹전 회전 가속)`;
        }
      } else if (uid === 'u_cw_ward') {
        category = 'sustain';
        delta30Pct = 0;
        delta120Pct = 0;
        note = `스킬 시전 시 최저 HP 아군 보호막(최대 HP ${val.toFixed(1)}%, 재사용 8초) — 생존/유틸 전용 (개인 DPS +0%)`;
      }

      uniqueDetails.push({
        id: uid,
        name,
        source,
        kind: 'common',
        grade,
        awaken,
        value: round2(val),
        skillId: null,
        active,
        assumedActive: false,
        inactiveReason,
        category,
        delta30Pct: round2(delta30Pct),
        delta120Pct: round2(delta120Pct),
        partyAmp120Pct: 0,
        note,
      });
      continue;
    }

    // Case B: 전용 무기 고유 옵션 280/280종 (본체 및 각인)
    const exclRec = EXCLUSIVE_WEAPON_UNIQUE_IMPACTS[uid];
    if (exclRec && exclRec.heroId === heroId) {
      const skillId = exclRec.skillId;
      const skillEquipped = !hasLoadout || activeLoadout.includes(skillId);
      const calc = computeExclusiveUniqueImpact(uid, val, grade, awaken, targetType, statContext);
      const active = skillEquipped;
      const inactiveReason = active ? null : '연결 스킬 미장착';
      const delta30Pct = active ? calc.delta30Pct : 0;
      const delta120Pct = active ? calc.delta120Pct : 0;
      const pAmp = active ? calc.partyAmp120Pct : 0;

      if (active) {
        exclMult30 *= Math.max(0.5, 1 + delta30Pct / 100);
        exclMult120 *= Math.max(0.5, 1 + delta120Pct / 100);
        partyAmp120Pct += pAmp;
      }

      uniqueDetails.push({
        id: uid,
        name,
        source,
        kind: 'exclusive',
        grade,
        awaken,
        value: round2(val),
        skillId,
        active,
        assumedActive: active && assumedActive,
        inactiveReason,
        category: exclRec.category,
        delta30Pct: round2(delta30Pct),
        delta120Pct: round2(delta120Pct),
        partyAmp120Pct: round2(pAmp),
        note: active
          ? (assumedActive ? `${calc.note} (스킬 프리셋 미지정: 연결 스킬 장착 가정)` : calc.note)
          : `연결 스킬(${skillId}) 미장착으로 고유 효과 미발동 (기여 0%)`,
      });
    }
  }

  // 레네(rene) 전투 중 동적 패시브 기대 배율 (rene_combat.gdc):
  // - rene_p1 여신의 가호: 최대 20중첩, 중첩당 all_primary +(0.5%+0.1%*rank) -> R10 20중첩 +30% (전투 중 적립)
  // - rene_p2 이단 심문관: 이단 대상 독립 곱연산 heretic_amp = 0.012 * rank (R10 +12%, 보스 100% 적용)
  // - 순수 곱연산 배율로 적용해 장비 교체(A→B) 상대 비율과 100% 일관성을 유지한다.
  let reneDynamicMult30 = 1.0;
  let reneDynamicMult120 = 1.0;
  if (heroId === 'rene') {
    const p1Rank = clamp(Math.trunc(Number(options.passives?.rene_p1 ?? 10)), 0, 10);
    const p2Rank = clamp(Math.trunc(Number(options.passives?.rene_p2 ?? 10)), 0, 10);
    const perStack = p1Rank > 0 ? (0.005 + 0.001 * p1Rank) : 0;
    const avgStacks30 = hasReneS8 ? 4.2 : 3.2;
    const avgStacks120 = hasReneS8 ? 14.5 : 11.5;
    const blessing30 = 1 + avgStacks30 * perStack * 0.55;
    const blessing120 = 1 + avgStacks120 * perStack * 0.55;
    const hereticAmp = 1 + 0.012 * p2Rank * 0.96;
    reneDynamicMult30 = blessing30 * hereticAmp;
    reneDynamicMult120 = blessing120 * hereticAmp;
  }

  const targetDmg = baseTargetDmg + giantAdd;
  const targetFactor = 1 + targetDmg;
  const perHitCore = mainAtk * critFactor * targetFactor * ampFactor * aspectFactor * finalOut * riftAreaFactor;

  const cadence30 = ws30 * skillRate30 * skillExtra30 + wb30 * effBasicRate * basicExtra30;
  const cadence120 = ws120 * skillRate120 * skillExtra120 + wb120 * effBasicRate * basicExtra120;

  const dps30 = perHitCore * sharedGearMult30 * cadence30 * exclMult30 * reneDynamicMult30;
  const dps120 = perHitCore * sharedGearMult120 * cadence120 * exclMult120 * reneDynamicMult120;

  const uniqueMult30 = baseDps30 > 0 ? dps30 / (baseDps30 * reneDynamicMult30) : 1.0;
  const uniqueMult120 = baseDps120 > 0 ? dps120 / (baseDps120 * reneDynamicMult120) : 1.0;

  const uniqueImpact = {
    mult30: round4(uniqueMult30),
    mult120: round4(uniqueMult120),
    exclMult30: round4(exclMult30),
    exclMult120: round4(exclMult120),
    commonNonGiantMult30: round4(commonNonGiantMult30),
    commonNonGiantMult120: round4(commonNonGiantMult120),
    beforeMult30: 1.0,
    afterMult30: round4(uniqueMult30),
    beforeMult120: 1.0,
    afterMult120: round4(uniqueMult120),
    deltaUnique30Pct: round2((uniqueMult30 - 1) * 100),
    deltaUnique120Pct: round2((uniqueMult120 - 1) * 100),
    partyAmp120Pct: round2(partyAmp120Pct),
    assumedActive,
    beforeDetails: [],
    afterDetails: uniqueDetails,
    details: uniqueDetails,
  };

  return {
    dps30,
    dps120,
    perHitCore,
    isPhysical,
    isHybrid,
    hybridWeights,
    combatSpeedCap,
    targetType,
    aspdProfile,
    uniqueImpact,
    armorImpact: {
      armorDpsMult120: nw.armorDpsMult120,
      armorPartyAmpPct: nw.armorPartyAmpPct,
      armorPartyGroups: nw.armorPartyGroups,
      armorGoldBonusPct: nw.armorGoldBonusPct,
      ehpUniqueMult: nw.ehpUniqueMult,
      armorHealMult: nw.armorHealMult,
      visorCritMultAdd: nw.visorCritMultAdd,
      galeCritAdd: nw.galeCritAdd,
      furyAspdAdd: nw.furyAspdAdd,
      profile: nw.profile,
    },
    factors: {
      mainAtk,
      critFactor,
      targetFactor,
      ampFactor,
      aspectFactor,
      finalOut,
      cadence30,
      cadence120,
      sharedGearMult30,
      sharedGearMult120,
      exclMult30: round4(exclMult30),
      exclMult120: round4(exclMult120),
      uniqueMult30: round4(uniqueMult30),
      uniqueMult120: round4(uniqueMult120),
      realAttackSpeedWeight: aspdProfile.realAttackSpeedWeight,
    },
  };
}

function adaptSwapSideForDps(side, limitBreak = 0, heroId = null, engravingIdSet = null) {
  const uniques = {};
  const conditionalEffects = [];
  for (const ef of side?.effects ?? []) {
    if (ef.kind === 'unique') {
      const src = ef.source
        ?? (engravingIdSet?.has(ef.id) ? 'engraving' : ((ef.awaken ?? 0) > 0 ? 'engraving' : 'intrinsic'));
      uniques[ef.id] = { grade: ef.grade, awaken: ef.awaken ?? 0, value: ef.value, name: ef.name, source: src };
    } else if (ef.kind === 'seal4') {
      conditionalEffects.push({
        kind: 'seal4',
        id: ef.id,
        step: ef.step,
        v4: sealBonuses[ef.id]?.v4?.[ef.step] ?? null,
        description: ef.description,
      });
    } else if (ef.kind === 'set4' || ef.kind === 'set2' || ef.kind === 'set3' || ef.kind === 'set5') {
      conditionalEffects.push(ef);
    }
  }
  const limitOut = 1 + HERO_LIMIT_STEP * clamp(limitBreak, 0, 5);
  const finalOut = limitOut * (1 + (side?.engravingFinalPct ?? 0) / 100);
  const baseSpd = heroId ? (heroBases[heroId]?.base_atk_speed || 1.0) : 1.0;
  const stats = {
    ...side.stats,
    raw_crit_chance: side.stats.raw_crit_chance ?? side.stats.crit_chance,
    raw_atk_speed: side.stats.raw_atk_speed ?? side.stats.atk_speed,
    speed_cap: side.stats.speed_cap ?? (baseSpd * ATK_SPEED_CAP_MULT),
    final_out: side.stats.final_out ?? finalOut,
  };
  return {
    stats,
    eqEffects: {
      uniques,
      setCounts: side.setCounts ?? {},
      conditionalEffects,
    },
  };
}

/**
 * 공식 spec-conversion.mjs / equipment-swap.mjs 의 swap 결과({ status:'ready', heroId, before, after })에서
 * 30초 단기 / 120초 지속 기대 DPS 및 A→B 증감률(%) + 무기 고유 옵션 분해(`uniqueImpact`)를 산출한다.
 * - findBagStashUpgrades와 완전히 동일한 evaluateExpectedDps 모델을 사용하므로 일관성이 보장된다.
 */
export function compareEquipmentSwapDps(swapResult, options = {}) {
  if (!swapResult || swapResult.status !== 'ready' || !swapResult.before?.stats || !swapResult.after?.stats) {
    return { status: 'unavailable', dps30: null, dps120: null, uniqueImpact: null };
  }
  const heroId = swapResult.heroId;
  if (!HERO_MAP.has(heroId)) {
    return { status: 'unavailable', dps30: null, dps120: null, uniqueImpact: null };
  }
  const limitBreak = Math.max(0, Math.trunc(Number(options.limitBreak ?? 0)));
  const beforeEngSet = Array.isArray(options.beforeEngravingIds) ? new Set(options.beforeEngravingIds) : null;
  const afterEngSet = Array.isArray(options.afterEngravingIds) ? new Set(options.afterEngravingIds) : null;
  const aAdapted = adaptSwapSideForDps(swapResult.before, limitBreak, heroId, beforeEngSet);
  const bAdapted = adaptSwapSideForDps(swapResult.after, limitBreak, heroId, afterEngSet);
  const before = evaluateExpectedDps(heroId, aAdapted.stats, aAdapted.eqEffects, options);
  const after = evaluateExpectedDps(heroId, bAdapted.stats, bAdapted.eqEffects, options);
  const delta30Pct = before.dps30 > 0 ? ((after.dps30 - before.dps30) / before.dps30) * 100 : 0;
  const delta120Pct = before.dps120 > 0 ? ((after.dps120 - before.dps120) / before.dps120) * 100 : 0;
  const uniqueImpact = buildUniqueImpactDiff(before.uniqueImpact, after.uniqueImpact);
  return {
    status: 'ready',
    heroId,
    targetType: before.targetType,
    dps30: {
      before: Math.round(before.dps30 * 10) / 10,
      after: Math.round(after.dps30 * 10) / 10,
      delta: Math.round((after.dps30 - before.dps30) * 10) / 10,
      deltaPct: Math.round(delta30Pct * 100) / 100,
    },
    dps120: {
      before: Math.round(before.dps120 * 10) / 10,
      after: Math.round(after.dps120 * 10) / 10,
      delta: Math.round((after.dps120 - before.dps120) * 10) / 10,
      deltaPct: Math.round(delta120Pct * 100) / 100,
    },
    uniqueImpact,
    factors: { before: before.factors, after: after.factors },
  };
}

/**
 * 3. 캐릭터 실제 스탯 합산 + 스펙 환산 엔진 입력 객체 생성
 */
export function computeHeroActualStats(parsedSave, heroId, options = {}) {
  const hero = HERO_MAP.get(heroId);
  if (!hero) throw new RangeError(`알 수 없는 캐릭터 ID: ${heroId}`);
  const prog = parsedSave?.progress?.[heroId];
  if (!prog) throw new RangeError(`세이브에 캐릭터 진행 데이터가 없습니다: ${heroId}`);

  const includeRift = options.includeRift ?? true;
  const equippedMap = options.equipmentOverride
    ? { ...parsedSave.equipment[heroId], ...options.equipmentOverride }
    : { ...parsedSave.equipment[heroId] };

  const nonEquip = collectNonEquipmentModifiers(parsedSave, heroId, includeRift);
  const eqResult = collectEquipmentModifiers(equippedMap, heroId);
  const extraModifiers = Array.isArray(options.extraModifiers) ? options.extraModifiers : [];

  const allModsMap = new Map();
  for (const list of [nonEquip.passives, nonEquip.nodes, nonEquip.tr, nonEquip.albumDeck, eqResult.equipMods, eqResult.setSealMods, extraModifiers]) {
    for (const m of list) addMod(allModsMap, m.stat, m.flat ?? 0, m.pct ?? 0);
  }

  const limitBreak = parsedSave.meta?.gacha?.limits?.[heroId] ?? 0;
  let effectiveProg = prog;
  if (options.extraAlloc && typeof options.extraAlloc === 'object') {
    const mergedAlloc = { ...(prog.alloc ?? {}) };
    for (const k of PRIMARY_STATS) {
      const delta = Number(options.extraAlloc[k] ?? 0);
      if (delta) mergedAlloc[k] = Math.max(0, (mergedAlloc[k] ?? 0) + delta);
    }
    effectiveProg = { ...prog, alloc: mergedAlloc };
  }
  const { stats, terms, limitOut, limitIn } = recalcStatBlock(
    heroId,
    effectiveProg,
    allModsMap,
    limitBreak,
    eqResult.engravingFinalPct,
  );
  const activeLoadoutNow = options.activeLoadout ?? prog.activeLoadout ?? null;
  const dpsModel = evaluateExpectedDps(heroId, stats, eqResult, {
    ...options,
    activeLoadout: activeLoadoutNow,
    passives: options.passives ?? prog.passives ?? null,
  });

  const rawCritPct = stats.raw_crit_chance * 100;
  const effectiveCritPct = stats.crit_chance * 100;
  const wastedCritPct = Math.max(0, rawCritPct - 100);
  const { isPhysical, isMagical, isHybrid } = getHeroAttackProfile(hero);

  // 공격 속도 상한 상태 (StatBlock.recalc: 정적 상한 base_atk_speed * 3.0, 레네 가속 rene_s8 시 전투 상한 4.0x)
  const baseAtkSpeed = heroBases[heroId]?.base_atk_speed || 1.0;
  const aspdBaseWithAgi = terms.atk_speed?.baseWithFlat ?? baseAtkSpeed;
  const aspdCurPct = terms.atk_speed?.pct ?? 0;
  const capAtkSpeed = stats.speed_cap;
  const hasReneS8 = heroId === 'rene' && Boolean(Array.isArray(activeLoadoutNow) && activeLoadoutNow.includes('rene_s8'));
  const combatCapAtkSpeed = hasReneS8 ? Math.max(capAtkSpeed, baseAtkSpeed * 4.0) : capAtkSpeed;
  const rawAtkSpeed = stats.raw_atk_speed;
  const effectiveAtkSpeed = stats.atk_speed;
  const effCombatCap = combatCapAtkSpeed;
  const aspdHeadroom = Math.max(0, effCombatCap - rawAtkSpeed);
  // 추가 공속 %p 여유분: baseWithAgi * (1 + curPct + addPct) = cap => addPct = cap/baseWithAgi - (1 + curPct)
  const aspdHeadroomPct = aspdBaseWithAgi > 0
    ? Math.max(0, (effCombatCap / aspdBaseWithAgi - (1 + aspdCurPct)) * 100)
    : 0;
  const aspdWasted = Math.max(0, rawAtkSpeed - effCombatCap);
  const aspdWastedPct = aspdBaseWithAgi > 0
    ? Math.max(0, ((1 + aspdCurPct) - effCombatCap / aspdBaseWithAgi) * 100)
    : 0;
  const atkSpeedStatus = {
    baseAtkSpeed: Math.round(baseAtkSpeed * 1000) / 1000,
    rawAtkSpeed: Math.round(rawAtkSpeed * 1000) / 1000,
    effectiveAtkSpeed: Math.round(effectiveAtkSpeed * 1000) / 1000,
    capAtkSpeed: Math.round(capAtkSpeed * 1000) / 1000,
    capMult: Math.round((capAtkSpeed / baseAtkSpeed) * 100) / 100,
    combatCapAtkSpeed: Math.round(combatCapAtkSpeed * 1000) / 1000,
    combatCapMult: Math.round((combatCapAtkSpeed / baseAtkSpeed) * 100) / 100,
    currentBonusPct: Math.round(aspdCurPct * 1000) / 10,
    headroom: Math.round(aspdHeadroom * 1000) / 1000,
    headroomPct: Math.round(aspdHeadroomPct * 100) / 100,
    capped: rawAtkSpeed >= effCombatCap - 1e-6,
    overcapped: aspdWasted > 1e-6,
    wastedAtkSpeed: Math.round(aspdWasted * 1000) / 1000,
    wastedPct: Math.round(aspdWastedPct * 100) / 100,
  };

  // 공식 spec-conversion.mjs / equipment-swap.mjs 호환 입력 객체
  const nonTrOtherModifiers = [
    ...nonEquip.passives,
    ...nonEquip.nodes,
    ...nonEquip.albumDeck,
    ...extraModifiers,
  ].map(m => ({ stat: m.stat, flat: m.flat ?? 0, pct: m.pct ?? 0 }));
  const otherModifiers = [
    ...nonEquip.passives,
    ...nonEquip.nodes,
    ...nonEquip.tr,
    ...nonEquip.albumDeck,
    ...extraModifiers,
  ].map(m => ({ stat: m.stat, flat: m.flat ?? 0, pct: m.pct ?? 0 }));

  const conversionEquipped = {};
  for (const slot of slots) {
    conversionEquipped[slot] = equippedMap[slot] ? toConversionItem(equippedMap[slot]) : null;
  }

  const conversionInput = {
    heroId,
    level: prog.level,
    trLevel: prog.tr?.level ?? 0,
    trAlloc: { ...(prog.tr?.alloc ?? {}) },
    allocated: { ...prog.alloc },
    otherModifiers,
    nonTrOtherModifiers,
    equipped: conversionEquipped,
    // 성장 메뉴 표시 단위 스탯 (spec-conversion.mjs statFields 호환)
    displayStats: {
      physicalAttack: Math.round(stats.phys_atk * 10) / 10,
      magicalAttack: Math.round(stats.mag_atk * 10) / 10,
      magToPhysPct: Math.round((stats.mag_to_phys ?? 0) * 1000) / 10,
      aspectDamagePct: Math.round(stats.aspect_out * 1000) / 10,
      attackSpeed: Math.round(stats.atk_speed * 1000) / 1000,
      attackSpeedCap: Math.round(stats.speed_cap * 1000) / 1000,
      critChancePct: Math.round(effectiveCritPct * 100) / 100,
      critDamagePct: Math.round(stats.crit_mult * 1000) / 10,
      bossDamagePct: Math.round(stats.boss_dmg * 1000) / 10,
      eliteDamagePct: Math.round(stats.elite_dmg * 1000) / 10,
      normalDamagePct: Math.round(stats.normal_dmg * 1000) / 10,
    },
  };

  return {
    hero: {
      id: hero.id,
      name: hero.name,
      aspect: hero.aspect,
      aspectName: ASPECT_NAMES[hero.aspect] ?? hero.aspect,
      attackType: hero.attackType,
      isPhysical,
      isMagical,
      isHybrid,
      mainAtkStat: isHybrid ? 'hybrid_atk' : (isPhysical ? 'phys_atk' : 'mag_atk'),
      partyRole: HERO_ROLES[hero.id] ?? 'dps',
      isSupport: (HERO_ROLES[hero.id] ?? 'dps') === 'healer' || (HERO_ROLES[hero.id] ?? 'dps') === 'support',
      owned: Boolean(prog.owned),
      level: prog.level,
      trLevel: prog.tr?.level ?? 0,
      trSpent: prog.tr?.spent ?? Object.values(prog.tr?.alloc ?? {}).reduce((s, n) => s + Number(n || 0), 0),
      trUnspent: prog.tr?.available ?? Math.max(0, (prog.tr?.level ?? 0) - Object.values(prog.tr?.alloc ?? {}).reduce((s, n) => s + Number(n || 0), 0)),
      trXp: prog.tr?.xp ?? 0,
      trNextNeedXp: prog.tr?.nextLevelXp ?? ((prog.tr?.level ?? 0) >= TR_CONSTANTS.MAX_LEVEL ? 0 : trXpNeedFor((prog.tr?.level ?? 0) + 1)),
      trProgressPct: prog.tr?.progressPct ?? 0,
      limitBreak,
    },
    stats,
    displayStats: conversionInput.displayStats,
    critStatus: {
      rawCritPct: Math.round(rawCritPct * 100) / 100,
      effectiveCritPct: Math.round(effectiveCritPct * 100) / 100,
      headroomPct: Math.round(Math.max(0, 100 - rawCritPct) * 100) / 100,
      capped: rawCritPct >= 100 - 1e-6,
      overcapped: wastedCritPct > 1e-6,
      wastedCritPct: Math.round(wastedCritPct * 100) / 100,
    },
    atkSpeedStatus,
    effects: {
      setCounts: eqResult.setCounts,
      sealSummary: eqResult.sealSummary,
      uniques: eqResult.uniques,
      conditionalEffects: eqResult.conditionalEffects,
      lifestealLineCount: eqResult.lifestealLineCount,
      lifestealSlots: eqResult.lifestealSlots,
      limitOut,
      limitIn,
      engravingFinalPct: eqResult.engravingFinalPct,
      finalOut: stats.final_out,
    },
    breakdown: {
      alloc: { ...prog.alloc },
      passiveCount: nonEquip.passives.length,
      nodeModCount: nonEquip.nodes.length,
      trModCount: nonEquip.tr.length,
      albumDeckModCount: nonEquip.albumDeck.length,
      terms,
    },
    equipped: equippedMap,
    conversionInput,
    dpsModel,
    uniqueImpact: dpsModel.uniqueImpact,
  };
}

/**
 * 4. 6대 핵심 스탯(공%, 고정공, 치확, 치뎀, 보뎀, 실전 공격속도) 상승 효율 계산
 * - 단위량(+1%p / +100) 및 99제 초월 1줄 최대치(+0강 및 +15강 ×1.15) 기준 30초/120초 기대 DPS 상승률 산출
 * - 치명타 확률 100% 상한 경고 + 공격속도 3.0x 상한 경고 + 캐릭터별 실전 공속 감쇠 근거(`reason`) 포함
 */
export function computeStatEfficiencies(parsedSave, heroId, options = {}) {
  const prog = parsedSave?.progress?.[heroId];
  const evalOpts = {
    ...options,
    activeLoadout: options.activeLoadout ?? prog?.activeLoadout ?? null,
  };
  const base = computeHeroActualStats(parsedSave, heroId, evalOpts);
  const baseTheoretical = computeHeroActualStats(parsedSave, heroId, { ...evalOpts, _useTheoreticalAspd: true });
  const isPhysical = base.hero.isPhysical;
  const isHybrid = Boolean(base.hero.isHybrid);
  const hybridWeights = base.dpsModel.hybridWeights ?? getHybridAttackWeights(heroId, evalOpts.activeLoadout);
  const mainStat = isPhysical ? 'phys_atk' : 'mag_atk';
  const mainPctAffix = isPhysical ? 'phys_pct' : 'mag_pct';
  const mainFlatAffix = isPhysical ? 'phys_flat' : 'mag_flat';
  const enh15Mult = 1 + ENH_AFFIX_STEP * 3; // 1.15

  function measureDelta(extraMod, useTheo = false) {
    const refBase = useTheo ? baseTheoretical : base;
    const after = computeHeroActualStats(parsedSave, heroId, {
      ...evalOpts,
      _useTheoreticalAspd: useTheo,
      extraModifiers: [...(evalOpts.extraModifiers ?? []), extraMod],
    });
    const d30 = refBase.dpsModel.dps30 > 0 ? ((after.dpsModel.dps30 - refBase.dpsModel.dps30) / refBase.dpsModel.dps30) * 100 : 0;
    const d120 = refBase.dpsModel.dps120 > 0 ? ((after.dpsModel.dps120 - refBase.dpsModel.dps120) / refBase.dpsModel.dps120) * 100 : 0;
    return {
      delta30Pct: Math.round(d30 * 10000) / 10000,
      delta120Pct: Math.round(d120 * 10000) / 10000,
      afterStats: after.stats,
    };
  }

  const maxAtkPctBase = getAffixRange(isHybrid ? 'phys_pct' : mainPctAffix, 99)[1];     // 0.25
  const maxAtkFlatBase = getAffixRange(isHybrid ? 'phys_flat' : mainFlatAffix, 99)[1];   // 545
  const maxMagPctBase = isHybrid ? getAffixRange('mag_pct', 99)[1] : maxAtkPctBase;
  const maxMagFlatBase = isHybrid ? getAffixRange('mag_flat', 99)[1] : maxAtkFlatBase;
  const maxCritChanceBase = getAffixRange('crit_chance', 99)[1]; // 0.12
  const maxCritDmgBase = getAffixRange('crit_dmg', 99)[1];      // 0.20
  const maxBossDmgBase = getAffixRange('boss_dmg', 99)[1];      // 0.20
  const maxAtkSpeedBase = getAffixRange('atk_speed', 99)[1];    // 0.25

  const critHeadroom = Math.max(0, 1.0 - base.stats.raw_crit_chance);
  const critMaxLine15 = maxCritChanceBase * enh15Mult; // 0.138
  const critWastedOnMaxBase = Math.max(0, maxCritChanceBase - critHeadroom) * 100;
  const critWastedOnMax15 = Math.max(0, critMaxLine15 - critHeadroom) * 100;

  let critWarning = null;
  if (base.critStatus.overcapped) {
    critWarning = `치명타 확률이 이미 100%를 초과했습니다 (합계 ${base.critStatus.rawCritPct.toFixed(1)}%, 초과 ${base.critStatus.wastedCritPct.toFixed(1)}%p 손실). 추가 치확 효율은 0%입니다.`;
  } else if (base.critStatus.capped) {
    critWarning = `치명타 확률이 100% 상한에 도달했습니다. 추가 치확 옵션은 효율이 0%입니다.`;
  } else if (critWastedOnMax15 > 0.05) {
    critWarning = `치확 여유분이 ${base.critStatus.headroomPct.toFixed(1)}%p뿐이라 99제 +15강 1줄(+13.8%p) 추가 시 ${critWastedOnMax15.toFixed(1)}%p가 상한 초과로 손실됩니다.`;
  }

  const aspdSt = base.atkSpeedStatus;
  const aspdProfile = base.dpsModel.aspdProfile;
  const aspdMaxLine15 = maxAtkSpeedBase * enh15Mult; // 0.2875
  const aspdWastedOnMaxBase = Math.max(0, maxAtkSpeedBase * 100 - aspdSt.headroomPct);
  const aspdWastedOnMax15 = Math.max(0, aspdMaxLine15 * 100 - aspdSt.headroomPct);

  const dispAspdCap = aspdSt.combatCapAtkSpeed ?? aspdSt.capAtkSpeed;
  const dispAspdCapMult = aspdSt.combatCapMult ?? aspdSt.capMult;
  let atkSpeedWarning = null;
  if (aspdSt.overcapped) {
    atkSpeedWarning = `공격 속도가 상한(${dispAspdCap.toFixed(2)}x, 기본의 ${dispAspdCapMult.toFixed(1)}배)을 초과했습니다 (원본 ${aspdSt.rawAtkSpeed.toFixed(2)}x, 초과 ${aspdSt.wastedPct.toFixed(1)}%p 손실). 추가 공속 효율은 0%입니다.`;
  } else if (aspdSt.capped) {
    atkSpeedWarning = `공격 속도가 상한(${dispAspdCap.toFixed(2)}x, 기본의 ${dispAspdCapMult.toFixed(1)}배)에 도달했습니다. 추가 공속 옵션은 효율이 0%입니다.`;
  } else if (aspdWastedOnMax15 > 0.05) {
    atkSpeedWarning = `공속 상한(${dispAspdCap.toFixed(2)}x)까지 여유분이 +${aspdSt.headroomPct.toFixed(1)}%p뿐이라 99제 +15강 1줄(+28.75%p) 추가 시 ${aspdWastedOnMax15.toFixed(1)}%p가 상한 초과로 손실됩니다.`;
  }

  const attackDefinitions = isHybrid
    ? [
        {
          key: 'attackPct',
          affixId: 'phys_pct',
          stat: 'phys_atk',
          label: '물리 공격력 %',
          shortLabel: '물공%',
          currentDisplay: `${((base.breakdown.terms.phys_atk?.pct ?? 0) * 100).toFixed(1)}%`,
          unitLabel: '+1%p',
          unitAmount: 1,
          unitMod: { stat: 'phys_atk', flat: 0, pct: 0.01 },
          maxLine99BaseLabel: `+${(maxAtkPctBase * 100).toFixed(1)}%`,
          maxLine99BaseMod: { stat: 'phys_atk', flat: 0, pct: maxAtkPctBase },
          maxLine99Enh15Label: `+${(maxAtkPctBase * enh15Mult * 100).toFixed(2)}%`,
          maxLine99Enh15Mod: { stat: 'phys_atk', flat: 0, pct: maxAtkPctBase * enh15Mult },
          warning: null,
        },
        {
          key: 'magAttackPct',
          affixId: 'mag_pct',
          stat: 'mag_atk',
          label: '마법 공격력 % (물공 전환 포함)',
          shortLabel: '마공%',
          currentDisplay: `${((base.breakdown.terms.mag_atk?.pct ?? 0) * 100).toFixed(1)}%`,
          unitLabel: '+1%p',
          unitAmount: 1,
          unitMod: { stat: 'mag_atk', flat: 0, pct: 0.01 },
          maxLine99BaseLabel: `+${(maxMagPctBase * 100).toFixed(1)}%`,
          maxLine99BaseMod: { stat: 'mag_atk', flat: 0, pct: maxMagPctBase },
          maxLine99Enh15Label: `+${(maxMagPctBase * enh15Mult * 100).toFixed(2)}%`,
          maxLine99Enh15Mod: { stat: 'mag_atk', flat: 0, pct: maxMagPctBase * enh15Mult },
          warning: null,
        },
        {
          key: 'attackFlat',
          affixId: 'phys_flat',
          stat: 'phys_atk',
          label: '고정 물리 공격력',
          shortLabel: '고정물공',
          currentDisplay: `${Math.round(base.breakdown.terms.phys_atk?.baseWithFlat ?? 0).toLocaleString('ko-KR')}`,
          unitLabel: '+100',
          unitAmount: 100,
          unitMod: { stat: 'phys_atk', flat: 100, pct: 0 },
          maxLine99BaseLabel: `+${Math.round(maxAtkFlatBase)}`,
          maxLine99BaseMod: { stat: 'phys_atk', flat: maxAtkFlatBase, pct: 0 },
          maxLine99Enh15Label: `+${(maxAtkFlatBase * enh15Mult).toFixed(2)}`,
          maxLine99Enh15Mod: { stat: 'phys_atk', flat: maxAtkFlatBase * enh15Mult, pct: 0 },
          warning: null,
        },
        {
          key: 'magAttackFlat',
          affixId: 'mag_flat',
          stat: 'mag_atk',
          label: '고정 마법 공격력 (물공 전환 포함)',
          shortLabel: '고정마공',
          currentDisplay: `${Math.round(base.breakdown.terms.mag_atk?.baseWithFlat ?? 0).toLocaleString('ko-KR')}`,
          unitLabel: '+100',
          unitAmount: 100,
          unitMod: { stat: 'mag_atk', flat: 100, pct: 0 },
          maxLine99BaseLabel: `+${Math.round(maxMagFlatBase)}`,
          maxLine99BaseMod: { stat: 'mag_atk', flat: maxMagFlatBase, pct: 0 },
          maxLine99Enh15Label: `+${(maxMagFlatBase * enh15Mult).toFixed(2)}`,
          maxLine99Enh15Mod: { stat: 'mag_atk', flat: maxMagFlatBase * enh15Mult, pct: 0 },
          warning: null,
        },
      ]
    : [
        {
          key: 'attackPct',
          affixId: mainPctAffix,
          stat: mainStat,
          label: isPhysical ? '물리 공격력 %' : '마법 공격력 %',
          shortLabel: '공%',
          currentDisplay: `${((base.breakdown.terms[mainStat]?.pct ?? 0) * 100).toFixed(1)}%`,
          unitLabel: '+1%p',
          unitAmount: 1,
          unitMod: { stat: mainStat, flat: 0, pct: 0.01 },
          maxLine99BaseLabel: `+${(maxAtkPctBase * 100).toFixed(1)}%`,
          maxLine99BaseMod: { stat: mainStat, flat: 0, pct: maxAtkPctBase },
          maxLine99Enh15Label: `+${(maxAtkPctBase * enh15Mult * 100).toFixed(2)}%`,
          maxLine99Enh15Mod: { stat: mainStat, flat: 0, pct: maxAtkPctBase * enh15Mult },
          warning: null,
        },
        {
          key: 'attackFlat',
          affixId: mainFlatAffix,
          stat: mainStat,
          label: isPhysical ? '고정 물리 공격력' : '고정 마법 공격력',
          shortLabel: '고정공',
          currentDisplay: `${Math.round(base.breakdown.terms[mainStat]?.baseWithFlat ?? 0).toLocaleString('ko-KR')}`,
          unitLabel: '+100',
          unitAmount: 100,
          unitMod: { stat: mainStat, flat: 100, pct: 0 },
          maxLine99BaseLabel: `+${Math.round(maxAtkFlatBase)}`,
          maxLine99BaseMod: { stat: mainStat, flat: maxAtkFlatBase, pct: 0 },
          maxLine99Enh15Label: `+${(maxAtkFlatBase * enh15Mult).toFixed(2)}`,
          maxLine99Enh15Mod: { stat: mainStat, flat: maxAtkFlatBase * enh15Mult, pct: 0 },
          warning: null,
        },
      ];

  const definitions = [
    ...attackDefinitions,
    {
      key: 'critChance',
      affixId: 'crit_chance',
      stat: 'crit_chance',
      label: '치명타 확률',
      shortLabel: '치확',
      currentDisplay: `${base.critStatus.effectiveCritPct.toFixed(1)}%` + (base.critStatus.overcapped ? ` (원본 ${base.critStatus.rawCritPct.toFixed(1)}%)` : ''),
      unitLabel: '+1%p',
      unitAmount: 1,
      unitMod: { stat: 'crit_chance', flat: 0.01, pct: 0 },
      maxLine99BaseLabel: `+${(maxCritChanceBase * 100).toFixed(1)}%`,
      maxLine99BaseMod: { stat: 'crit_chance', flat: maxCritChanceBase, pct: 0 },
      maxLine99Enh15Label: `+${(critMaxLine15 * 100).toFixed(2)}%`,
      maxLine99Enh15Mod: { stat: 'crit_chance', flat: critMaxLine15, pct: 0 },
      warning: critWarning,
      capMeta: {
        ...base.critStatus,
        wastedOnMaxBasePct: Math.round(critWastedOnMaxBase * 100) / 100,
        wastedOnMax15Pct: Math.round(critWastedOnMax15 * 100) / 100,
      },
    },
    {
      key: 'critDamage',
      affixId: 'crit_dmg',
      stat: 'crit_mult',
      label: '치명타 피해',
      shortLabel: '치뎀',
      currentDisplay: `${(base.stats.crit_mult * 100).toFixed(1)}%`,
      unitLabel: '+1%p',
      unitAmount: 1,
      unitMod: { stat: 'crit_mult', flat: 0.01, pct: 0 },
      maxLine99BaseLabel: `+${(maxCritDmgBase * 100).toFixed(1)}%`,
      maxLine99BaseMod: { stat: 'crit_mult', flat: maxCritDmgBase, pct: 0 },
      maxLine99Enh15Label: `+${(maxCritDmgBase * enh15Mult * 100).toFixed(2)}%`,
      maxLine99Enh15Mod: { stat: 'crit_mult', flat: maxCritDmgBase * enh15Mult, pct: 0 },
      warning: null,
    },
    {
      key: 'bossDamage',
      affixId: 'boss_dmg',
      stat: 'boss_dmg',
      label: '보스 대상 피해',
      shortLabel: '보뎀',
      currentDisplay: `+${(base.stats.boss_dmg * 100).toFixed(1)}%`,
      unitLabel: '+1%p',
      unitAmount: 1,
      unitMod: { stat: 'boss_dmg', flat: 0.01, pct: 0 },
      maxLine99BaseLabel: `+${(maxBossDmgBase * 100).toFixed(1)}%`,
      maxLine99BaseMod: { stat: 'boss_dmg', flat: maxBossDmgBase, pct: 0 },
      maxLine99Enh15Label: `+${(maxBossDmgBase * enh15Mult * 100).toFixed(2)}%`,
      maxLine99Enh15Mod: { stat: 'boss_dmg', flat: maxBossDmgBase * enh15Mult, pct: 0 },
      warning: null,
    },
    {
      key: 'attackSpeed',
      affixId: 'atk_speed',
      stat: 'atk_speed',
      label: '공격 속도 (실전)',
      shortLabel: '실전 공속',
      currentDisplay: `${aspdSt.effectiveAtkSpeed.toFixed(2)}x / ${dispAspdCap.toFixed(2)}x` + (aspdSt.overcapped ? ` (원본 ${aspdSt.rawAtkSpeed.toFixed(2)}x)` : ''),
      unitLabel: '+1%p',
      unitAmount: 1,
      unitMod: { stat: 'atk_speed', flat: 0, pct: 0.01 },
      maxLine99BaseLabel: `+${(maxAtkSpeedBase * 100).toFixed(1)}%`,
      maxLine99BaseMod: { stat: 'atk_speed', flat: 0, pct: maxAtkSpeedBase },
      maxLine99Enh15Label: `+${(aspdMaxLine15 * 100).toFixed(2)}%`,
      maxLine99Enh15Mod: { stat: 'atk_speed', flat: 0, pct: aspdMaxLine15 },
      warning: atkSpeedWarning,
      reason: aspdProfile.reason,
      realAttackSpeedWeight: aspdProfile.realAttackSpeedWeight,
      theoreticalAttackSpeedWeight: aspdProfile.theoreticalWeight,
      downtimeAttenuation: aspdProfile.downtimeAttenuation,
      downtimeAttenuationPct: aspdProfile.downtimeAttenuationPct,
      aspdTier: aspdProfile.tier,
      aspdTierLabel: aspdProfile.tierLabel,
      capMeta: {
        ...aspdSt,
        wastedOnMaxBasePct: Math.round(aspdWastedOnMaxBase * 100) / 100,
        wastedOnMax15Pct: Math.round(aspdWastedOnMax15 * 100) / 100,
      },
      includeTheoretical: true,
    },
  ];

  const rows = definitions.map(d => {
    const unit = measureDelta(d.unitMod, false);
    const max99Base = measureDelta(d.maxLine99BaseMod, false);
    const max99Enh15 = measureDelta(d.maxLine99Enh15Mod, false);
    const theoBase = d.includeTheoretical ? measureDelta(d.maxLine99BaseMod, true) : null;
    const theo15 = d.includeTheoretical ? measureDelta(d.maxLine99Enh15Mod, true) : null;
    return {
      key: d.key,
      affixId: d.affixId,
      stat: d.stat,
      label: d.label,
      shortLabel: d.shortLabel,
      currentDisplay: d.currentDisplay,
      unitLabel: d.unitLabel,
      unit: { delta30Pct: unit.delta30Pct, delta120Pct: unit.delta120Pct },
      maxLine99Base: {
        amountLabel: d.maxLine99BaseLabel,
        delta30Pct: max99Base.delta30Pct,
        delta120Pct: max99Base.delta120Pct,
        ...(theoBase ? { theoreticalDelta30Pct: theoBase.delta30Pct, theoreticalDelta120Pct: theoBase.delta120Pct } : {}),
      },
      maxLine99Enh15: {
        amountLabel: d.maxLine99Enh15Label,
        delta30Pct: max99Enh15.delta30Pct,
        delta120Pct: max99Enh15.delta120Pct,
        ...(theo15 ? { theoreticalDelta30Pct: theo15.delta30Pct, theoreticalDelta120Pct: theo15.delta120Pct } : {}),
      },
      warning: d.warning,
      reason: d.reason ?? null,
      realAttackSpeedWeight: d.realAttackSpeedWeight ?? null,
      theoreticalAttackSpeedWeight: d.theoreticalAttackSpeedWeight ?? null,
      downtimeAttenuation: d.downtimeAttenuation ?? null,
      downtimeAttenuationPct: d.downtimeAttenuationPct ?? null,
      aspdTier: d.aspdTier ?? null,
      aspdTierLabel: d.aspdTierLabel ?? null,
      capMeta: d.capMeta ?? null,
    };
  });

  // 랭킹 (99제 +15강 1줄 최대치 120초 DPS 상승률 기준)
  const ranked = [...rows].sort((a, b) => b.maxLine99Enh15.delta120Pct - a.maxLine99Enh15.delta120Pct);
  ranked.forEach((r, idx) => { r.rank = idx + 1; });

  // 공% +1%p 대비 등가 환산 비율
  const atkPctUnit = rows.find(r => r.key === 'attackPct').unit.delta120Pct;
  const equivalency = {};
  for (const r of rows) {
    if (r.key === 'attackPct') {
      equivalency[r.key] = { perAttackPct1: 1, text: '기준 (+1.00%p)' };
    } else if (r.unit.delta120Pct > 1e-9) {
      const isFlat100 = r.key === 'attackFlat' || r.key === 'magAttackFlat';
      const ratio = (atkPctUnit / r.unit.delta120Pct) * (isFlat100 ? 100 : 1);
      equivalency[r.key] = {
        perAttackPct1: Math.round(ratio * 100) / 100,
        text: isFlat100 ? `${r.shortLabel} +${Math.round(ratio)}` : `${r.shortLabel} +${ratio.toFixed(2)}%p`,
      };
    } else {
      equivalency[r.key] = { perAttackPct1: null, text: '상한 도달 (환산 불가)' };
    }
  }

  // ==========================================================================
  // 6대 기본 능력치(근력·지능·민첩·체력·행운·직관) 상승 효율
  // - 스탯 포인트 투자(+10pt, 근력/지능/체력 10pt당 별도 투자 보너스 포함)
  // - 장비 부옵 99제 +0강(+30) / +15강(+34.5) 1줄 (전 부위 출현)
  // ==========================================================================
  function measurePrimaryDelta({ extraMod = null, extraAlloc = null }) {
    const after = computeHeroActualStats(parsedSave, heroId, {
      ...evalOpts,
      extraModifiers: extraMod ? [...(evalOpts.extraModifiers ?? []), extraMod] : (evalOpts.extraModifiers ?? []),
      extraAlloc: extraAlloc ?? undefined,
    });
    const d30 = base.dpsModel.dps30 > 0 ? ((after.dpsModel.dps30 - base.dpsModel.dps30) / base.dpsModel.dps30) * 100 : 0;
    const d120 = base.dpsModel.dps120 > 0 ? ((after.dpsModel.dps120 - base.dpsModel.dps120) / base.dpsModel.dps120) * 100 : 0;
    return {
      delta30Pct: Math.round(d30 * 10000) / 10000,
      delta120Pct: Math.round(d120 * 10000) / 10000,
      statDiff: {
        mainAtk: Math.round(((
          isHybrid
            ? ((after.stats.phys_atk * hybridWeights.wPhys + after.stats.mag_atk * hybridWeights.wMag) - (base.stats.phys_atk * hybridWeights.wPhys + base.stats.mag_atk * hybridWeights.wMag))
            : ((isPhysical ? after.stats.phys_atk : after.stats.mag_atk) - (isPhysical ? base.stats.phys_atk : base.stats.mag_atk))
        )) * 10) / 10,
        ...(isHybrid ? {
          physAtk: Math.round((after.stats.phys_atk - base.stats.phys_atk) * 10) / 10,
          magAtk: Math.round((after.stats.mag_atk - base.stats.mag_atk) * 10) / 10,
        } : {}),
        maxHp: Math.round(after.stats.max_hp - base.stats.max_hp),
        maxMp: Math.round(after.stats.max_mp - base.stats.max_mp),
        defense: Math.round((after.stats.defense - base.stats.defense) * 10) / 10,
        mres: Math.round((after.stats.mres - base.stats.mres) * 10) / 10,
        dmgRedPct: Math.round((after.stats.dmg_red - base.stats.dmg_red) * 10000) / 100,
        critChancePct: Math.round((after.stats.crit_chance - base.stats.crit_chance) * 10000) / 100,
        critMultPct: Math.round((after.stats.crit_mult - base.stats.crit_mult) * 10000) / 100,
        atkSpeed: Math.round((after.stats.atk_speed - base.stats.atk_speed) * 1000) / 1000,
        cdrPct: Math.round((after.stats.cdr - base.stats.cdr) * 10000) / 100,
        convertedCdrPct: Math.round((after.stats.converted_cdr - base.stats.converted_cdr) * 10000) / 100,
      },
    };
  }

  const heroNative = heroBases[heroId] || {};
  const isCdrToMag = Boolean(heroNative.cdr_to_mag);
  const rawCdrNow = isCdrToMag ? (base.stats.converted_cdr ?? 0) : (base.stats.cdr ?? 0);
  const cdrCapped = rawCdrNow >= CDR_CAP - 1e-6;

  const primaryDefs = [
    {
      key: 'strength',
      affixId: 'str',
      label: '근력',
      shortLabel: '근력',
      hasInvestTierBonus: true,
      investBonusText: '투자 10pt당 최종 물리공 +1% (곱연산)',
      formulaText: isHybrid
        ? '물리공 +2.5 · HP +3 / pt (물리·마법 하이브리드)'
        : (isPhysical
          ? '물리공 +2.5 · HP +3 / pt'
          : 'HP +3 / pt (마법 캐릭터 · 공격력 미반영)'),
      warning: null,
    },
    {
      key: 'intelligence',
      affixId: 'int',
      label: '지능',
      shortLabel: '지능',
      hasInvestTierBonus: true,
      investBonusText: '투자 10pt당 최종 마법공 +1% (곱연산)',
      formulaText: isHybrid
        ? `마법공 +2.5${(base.stats.mag_to_phys ?? 0) > 0 ? ` (+물공 ${Math.round((base.stats.mag_to_phys ?? 0) * 100)}% 전환)` : ''} · MP +2 / pt (물리·마법 하이브리드)`
        : (!isPhysical
          ? '마법공 +2.5 · MP +2 / pt'
          : 'MP +2 / pt (물리 캐릭터 · 공격력 미반영)'),
      warning: null,
    },
    {
      key: 'agility',
      affixId: 'agi',
      label: '민첩',
      shortLabel: '민첩',
      hasInvestTierBonus: false,
      investBonusText: null,
      formulaText: (isPhysical || isHybrid)
        ? '물리공 +1 · 공속 +0.5% / pt (실전 공속 감쇠 반영)'
        : '공속 +0.5% / pt (실전 공속 감쇠 반영)',
      warning: aspdSt.capped || aspdSt.overcapped
        ? `공속 상한(${dispAspdCap.toFixed(2)}x) 도달 — 공속 상승분은 제외되고 ${(isPhysical || isHybrid) ? '물리공만' : 'DPS 0%로'} 반영됩니다.`
        : null,
    },
    {
      key: 'vitality',
      affixId: 'vit',
      label: '체력',
      shortLabel: '체력',
      hasInvestTierBonus: true,
      investBonusText: '투자 10pt당 받는 피해 감소 +1%p',
      formulaText: heroId === 'seodohee'
        ? 'HP +10(딜 계수 반영) · 방어 +1 · 마저 +0.5 / pt'
        : 'HP +10 · 방어 +1 · 마저 +0.5 / pt (생존 스탯)',
      warning: null,
    },
    {
      key: 'luck',
      affixId: 'luk',
      label: '행운',
      shortLabel: '행운',
      hasInvestTierBonus: false,
      investBonusText: null,
      formulaText: '주공 +1 · 치확 +0.15%p · 치뎀 +0.30%p / pt',
      warning: base.critStatus.capped || base.critStatus.overcapped
        ? '치확 100% 상한 도달 — 치확 상승분은 제외(초과 치확 전환 패시브 제외)되고 주공·치뎀만 반영됩니다.'
        : null,
    },
    {
      key: 'intuition',
      affixId: 'itu',
      label: '직관',
      shortLabel: '직관',
      hasInvestTierBonus: false,
      investBonusText: null,
      formulaText: isCdrToMag
        ? '주공 +1 · 쿨감→마공 +0.10%p · 마저 +0.5 / pt'
        : '주공 +1 · 쿨감 +0.10%p · 마저 +0.5 / pt',
      warning: cdrCapped
        ? `쿨감 75% 상한 도달 — ${isCdrToMag ? '마공 전환분' : '쿨감 상승분'}은 제외되고 주공·마저만 반영됩니다.`
        : null,
    },
  ];

  const MAX_ALLOC_PER_STAT = 200;
  const primaryStats = primaryDefs.map(d => {
    const maxBase = getAffixRange(d.affixId, 99)[1]; // 30
    const maxEnh15 = maxBase * enh15Mult;            // 34.5
    const allocatedPoints = prog?.alloc?.[d.key] ?? 0;
    const investablePoints = Math.max(0, MAX_ALLOC_PER_STAT - allocatedPoints);
    const investCapped = investablePoints === 0;
    const investStep = investCapped ? 10 : Math.min(10, investablePoints);
    const invest10 = measurePrimaryDelta({ extraAlloc: { [d.key]: investStep } });
    const equipBase = measurePrimaryDelta({ extraMod: { stat: d.key, flat: maxBase, pct: 0 } });
    const equipEnh15 = measurePrimaryDelta({ extraMod: { stat: d.key, flat: maxEnh15, pct: 0 } });
    const currentTotal = base.stats[d.key] ?? 0;
    const pointsToNextTier = (d.hasInvestTierBonus && !investCapped) ? (10 - (allocatedPoints % 10)) : null;

    return {
      key: d.key,
      affixId: d.affixId,
      label: d.label,
      shortLabel: d.shortLabel,
      currentTotal,
      allocatedPoints,
      maxAllocPoints: MAX_ALLOC_PER_STAT,
      investablePoints,
      investCapped,
      hasInvestTierBonus: d.hasInvestTierBonus,
      pointsToNextTier,
      investBonusText: d.investBonusText,
      formulaText: d.formulaText,
      warning: d.warning,
      invest10: {
        amount: investStep,
        amountLabel: investCapped ? '상한(200/200)' : `+${investStep}pt`,
        delta30Pct: investCapped ? 0 : invest10.delta30Pct,
        delta120Pct: investCapped ? 0 : invest10.delta120Pct,
        referenceDelta120Pct: invest10.delta120Pct,
        perPoint30Pct: investCapped ? 0 : Math.round((invest10.delta30Pct / investStep) * 10000) / 10000,
        perPoint120Pct: investCapped ? 0 : Math.round((invest10.delta120Pct / investStep) * 10000) / 10000,
        statDiff: invest10.statDiff,
      },
      equipLine99Base: {
        amount: maxBase,
        amountLabel: `+${Math.round(maxBase)}`,
        delta30Pct: equipBase.delta30Pct,
        delta120Pct: equipBase.delta120Pct,
        statDiff: equipBase.statDiff,
      },
      equipLine99Enh15: {
        amount: maxEnh15,
        amountLabel: `+${maxEnh15.toFixed(1)}`,
        delta30Pct: equipEnh15.delta30Pct,
        delta120Pct: equipEnh15.delta120Pct,
        statDiff: equipEnh15.statDiff,
      },
    };
  });

  // 추가 투자 가능한 능력치를 우선 정렬하고, 200pt 상한 도달 항목은 뒤에 배치
  const primaryRankedByInvest = [...primaryStats].sort((a, b) => {
    if (a.investCapped !== b.investCapped) return a.investCapped ? 1 : -1;
    return b.invest10.delta120Pct - a.invest10.delta120Pct;
  });
  primaryRankedByInvest.forEach((r, idx) => { r.investRank = idx + 1; });
  const primaryRankedByEquip = [...primaryStats].sort((a, b) => b.equipLine99Enh15.delta120Pct - a.equipLine99Enh15.delta120Pct);
  primaryRankedByEquip.forEach((r, idx) => { r.equipRank = idx + 1; });

  const spentStatPoints = PRIMARY_STATS.reduce((s, k) => s + (prog?.alloc?.[k] ?? 0), 0);
  const unspentStatPoints = prog?.statPoints ?? 0;
  const bestInvest = primaryRankedByInvest.find(p => !p.investCapped) ?? primaryRankedByInvest[0];
  const bestEquip = primaryRankedByEquip[0];

  const primarySummary = {
    spentStatPoints,
    unspentStatPoints,
    totalStatPoints: spentStatPoints + unspentStatPoints,
    bestInvestKey: bestInvest?.key ?? null,
    bestInvestLabel: bestInvest?.label ?? null,
    bestInvestDelta120Pct: bestInvest?.invest10.delta120Pct ?? 0,
    bestEquipKey: bestEquip?.key ?? null,
    bestEquipLabel: bestEquip?.label ?? null,
    bestEquipDelta120Pct: bestEquip?.equipLine99Enh15.delta120Pct ?? 0,
    recommendationText: bestInvest && bestEquip
      ? `추가 스탯 찍기 1순위: ${bestInvest.label} (${bestInvest.invest10.amountLabel}당 +${bestInvest.invest10.delta120Pct.toFixed(2)}%) · 장비 1줄 1순위: ${bestEquip.label} (99제+15 +${bestEquip.equipLine99Enh15.delta120Pct.toFixed(2)}%)`
      : '',
  };

  // ==========================================================================
  // 초월 4단계 · 16종 스탯 효율 및 추천 투자 (rift_growth.gdc:8-53)
  // ==========================================================================
  const trLevelNow = prog?.level === 99 ? (prog?.tr?.level ?? 0) : 0;
  const trAllocNow = prog?.level === 99 ? (prog?.tr?.alloc ?? {}) : {};
  const trTierEval = evaluateTrTiers(trAllocNow);
  const trSpent = trTierEval.spent;
  const trUnspent = Math.max(0, trLevelNow - trSpent);
  const trNextLevelXp = trLevelNow >= TR_CONSTANTS.MAX_LEVEL ? 0 : trXpNeedFor(trLevelNow + 1);
  const trXpNow = prog?.level === 99 ? (prog?.tr?.xp ?? 0) : 0;
  const trProgressPct = trLevelNow >= TR_CONSTANTS.MAX_LEVEL
    ? 100
    : (trNextLevelXp > 0 ? Math.round((trXpNow / trNextLevelXp) * 1000) / 10 : 0);

  function measureTrDelta(trKey, points) {
    const mods = TR_STATS[trKey] || [];
    const extra = mods.map(([stat, flat, pct]) => ({ stat, flat: flat * points, pct: pct * points }));
    const after = computeHeroActualStats(parsedSave, heroId, {
      ...evalOpts,
      extraModifiers: [...(evalOpts.extraModifiers ?? []), ...extra],
    });
    const d30 = base.dpsModel.dps30 > 0 ? ((after.dpsModel.dps30 - base.dpsModel.dps30) / base.dpsModel.dps30) * 100 : 0;
    const d120 = base.dpsModel.dps120 > 0 ? ((after.dpsModel.dps120 - base.dpsModel.dps120) / base.dpsModel.dps120) * 100 : 0;
    return {
      delta30Pct: Math.round(d30 * 10000) / 10000,
      delta120Pct: Math.round(d120 * 10000) / 10000,
      statDiff: {
        mainAtk: Math.round(((
          isHybrid
            ? ((after.stats.phys_atk * hybridWeights.wPhys + after.stats.mag_atk * hybridWeights.wMag) - (base.stats.phys_atk * hybridWeights.wPhys + base.stats.mag_atk * hybridWeights.wMag))
            : ((isPhysical ? after.stats.phys_atk : after.stats.mag_atk) - (isPhysical ? base.stats.phys_atk : base.stats.mag_atk))
        )) * 10) / 10,
        maxHp: Math.round(after.stats.max_hp - base.stats.max_hp),
        dmgRedPct: Math.round((after.stats.dmg_red - base.stats.dmg_red) * 10000) / 100,
        critChancePct: Math.round((after.stats.crit_chance - base.stats.crit_chance) * 10000) / 100,
        critMultPct: Math.round((after.stats.crit_mult - base.stats.crit_mult) * 10000) / 100,
        atkSpeed: Math.round((after.stats.atk_speed - base.stats.atk_speed) * 1000) / 1000,
        cdrPct: Math.round((after.stats.cdr - base.stats.cdr) * 10000) / 100,
        convertedCdrPct: Math.round((after.stats.converted_cdr - base.stats.converted_cdr) * 10000) / 100,
        bossDmgPct: Math.round((after.stats.boss_dmg - base.stats.boss_dmg) * 10000) / 100,
        aspectOutPct: Math.round((after.stats.aspect_out - base.stats.aspect_out) * 10000) / 100,
        goldBonusPct: Math.round((after.stats.gold_bonus - base.stats.gold_bonus) * 10000) / 100,
        dropBonusPct: Math.round((after.stats.drop_bonus - base.stats.drop_bonus) * 10000) / 100,
      },
    };
  }

  const transcendenceStats = [];
  for (let tierIdx = 0; tierIdx < TR_TIERS.length; tierIdx += 1) {
    const tierOpen = prog?.level === 99 && trTierEval.tiersOpen[tierIdx];
    const gateRemaining = tierIdx === 0 ? 0 : Math.max(0, TR_CONSTANTS.GATE - trTierEval.tierSums[tierIdx - 1]);
    for (const trKey of TR_TIERS[tierIdx]) {
      const meta = TR_META[trKey];
      const allocated = trAllocNow[trKey] ?? 0;
      const remaining = Math.max(0, TR_CONSTANTS.STAT_CAP - allocated);
      const isMaxed = remaining === 0;
      const stepPts = isMaxed ? 5 : Math.min(5, remaining);
      const pt1 = measureTrDelta(trKey, 1);
      const pt5 = measureTrDelta(trKey, stepPts);

      let trWarn = null;
      if (trKey === 'edge' && (base.critStatus.capped || base.critStatus.overcapped)) {
        trWarn = '치확 100% 상한 도달 — 추가 투자 효율 0%';
      } else if (trKey === 'haste' && (aspdSt.capped || aspdSt.overcapped)) {
        trWarn = `공속 상한(${aspdSt.capAtkSpeed.toFixed(2)}x) 도달 — 이속만 증가`;
      } else if (trKey === 'calm' && cdrCapped) {
        trWarn = isCdrToMag ? '쿨감 75% 상한 도달 — 마공 전환 효율 0%' : '쿨감 75% 상한 도달 — 추가 투자 효율 0%';
      }

      transcendenceStats.push({
        key: trKey,
        name: meta.name,
        effect: meta.effect,
        perPtText: meta.perPtText,
        tier: tierIdx,
        tierLabel: `${tierIdx + 1}단계`,
        category: meta.category,
        allocated,
        cap: TR_CONSTANTS.STAT_CAP,
        remaining,
        isMaxed,
        tierOpen,
        gateRemaining,
        warning: trWarn,
        perPoint: {
          delta30Pct: pt1.delta30Pct,
          delta120Pct: pt1.delta120Pct,
          statDiff: pt1.statDiff,
        },
        step5: {
          amount: stepPts,
          amountLabel: isMaxed ? '상한(20/20)' : `+${stepPts}pt`,
          delta30Pct: isMaxed ? 0 : pt5.delta30Pct,
          delta120Pct: isMaxed ? 0 : pt5.delta120Pct,
          referenceDelta120Pct: pt5.delta120Pct,
        },
      });
    }
  }

  const trAvailableDps = transcendenceStats
    .filter(t => t.tierOpen && !t.isMaxed)
    .sort((a, b) => b.perPoint.delta120Pct - a.perPoint.delta120Pct);
  const trAllRanked = [...transcendenceStats]
    .sort((a, b) => b.perPoint.delta120Pct - a.perPoint.delta120Pct);
  trAllRanked.forEach((t, idx) => { t.overallDpsRank = idx + 1; });
  trAvailableDps.forEach((t, idx) => { t.openRank = idx + 1; });

  const bestOpenTr = trAvailableDps[0] ?? null;
  const bestOverallTr = trAllRanked[0] ?? null;
  const nextLockedTierIdx = trTierEval.tiersOpen.findIndex(o => !o);
  const pointsToNextTier = nextLockedTierIdx > 0
    ? Math.max(0, TR_CONSTANTS.GATE - trTierEval.tierSums[nextLockedTierIdx - 1])
    : 0;

  let trRecommendationText = '';
  if ((prog?.level ?? 1) < 99) {
    trRecommendationText = `Lv.99 달성 시 초월 성장(최대 Lv.300 · 4단계 16종)이 개방됩니다.`;
  } else {
    const parts = [];
    if (trUnspent > 0) parts.push(`미투자 ${trUnspent}pt 보유`);
    if (bestOpenTr && bestOpenTr.perPoint.delta120Pct > 0.0001) {
      parts.push(`현재 해금 1순위: ${bestOpenTr.name}(${bestOpenTr.tierLabel}, 1pt당 +${bestOpenTr.perPoint.delta120Pct.toFixed(2)}%)`);
    }
    if (nextLockedTierIdx > 0 && pointsToNextTier > 0) {
      parts.push(`${nextLockedTierIdx + 1}단계 해금까지 ${nextLockedTierIdx}단계 ${pointsToNextTier}pt 필요`);
    }
    if (bestOverallTr && bestOpenTr && bestOverallTr.key !== bestOpenTr.key && !bestOverallTr.tierOpen) {
      parts.push(`잠금 포함 최고 효율: ${bestOverallTr.name}(${bestOverallTr.tierLabel}, +${bestOverallTr.perPoint.delta120Pct.toFixed(2)}%/pt)`);
    }
    trRecommendationText = parts.join(' · ');
  }

  const transcendenceSummary = {
    unlocked: (prog?.level ?? 1) === 99,
    trLevel: trLevelNow,
    maxLevel: TR_CONSTANTS.MAX_LEVEL,
    spent: trSpent,
    unspent: trUnspent,
    xp: trXpNow,
    nextLevelXp: trNextLevelXp,
    progressPct: trProgressPct,
    tierSums: trTierEval.tierSums,
    tiersOpen: trTierEval.tiersOpen,
    gatePerTier: TR_CONSTANTS.GATE,
    nextLockedTier: nextLockedTierIdx > 0 ? nextLockedTierIdx + 1 : null,
    pointsToNextTier,
    bestOpenKey: bestOpenTr?.key ?? null,
    bestOpenName: bestOpenTr?.name ?? null,
    bestOpenPerPtPct: bestOpenTr?.perPoint.delta120Pct ?? 0,
    bestOverallKey: bestOverallTr?.key ?? null,
    bestOverallName: bestOverallTr?.name ?? null,
    recommendationText: trRecommendationText,
  };

  return {
    hero: base.hero,
    baseline: {
      dps30: Math.round(base.dpsModel.dps30 * 10) / 10,
      dps120: Math.round(base.dpsModel.dps120 * 10) / 10,
      displayStats: base.displayStats,
    },
    critStatus: base.critStatus,
    critWarning,
    atkSpeedStatus: aspdSt,
    atkSpeedWarning,
    atkSpeedProfile: aspdProfile,
    stats: rows,
    ranking: ranked.map(r => r.key),
    equivalency,
    primaryStats,
    primaryRankingByInvest: primaryRankedByInvest.map(r => r.key),
    primaryRankingByEquip: primaryRankedByEquip.map(r => r.key),
    primarySummary,
    transcendenceStats,
    transcendenceSummary,
  };
}

// ============================================================================
// 5. 가방·창고 업그레이드 추천 엔진 (게임 내 강화·재련·재설정 규칙 100% 준수)
// ============================================================================

function computeEnhanceCost(item, targetEnh, forgeGoldDiscount = 0) {
  const from = item.enhancement;
  const to = clamp(targetEnh, from, ENH_MAX);
  const tierIdx = clamp(item.tier - 1, 0, FORGE_COSTS.ENH_UNIT.length - 1);
  const gradeMult = FORGE_COSTS.ENH_GRADE[clamp(item.grade - 1, 0, FORGE_COSTS.ENH_GRADE.length - 1)];
  const goldMult = Math.max(0.1, 1.0 - forgeGoldDiscount);
  let gold = 0;
  const mats = { dust: 0, crystal: 0, core: 0 };
  for (let lv = from; lv < to; lv += 1) {
    const [matKey, matCount] = FORGE_COSTS.ENH_MAT[lv];
    const stepGold = Math.round(FORGE_COSTS.ENH_UNIT[tierIdx] * FORGE_COSTS.ENH_W[lv] * gradeMult * goldMult);
    gold += stepGold;
    mats[matKey] = (mats[matKey] ?? 0) + matCount;
  }
  const reforgeGoldPerTry = Math.round(
    FORGE_COSTS.REFORGE_GOLD[tierIdx] * (1 + item.rfCount * 0.5) * goldMult,
  );
  const resetRow = FORGE_COSTS.RESET_COST[tierIdx];
  const resetGoldPerTry = Math.round(resetRow[0] * goldMult);
  return {
    fromEnh: from,
    toEnh: to,
    enhanceSteps: to - from,
    enhanceGold: gold,
    enhanceMats: mats,
    reforgeGoldPerTry,
    reforgeCrystalPerTry: FORGE_COSTS.REFORGE_CRYSTAL,
    resetGoldPerTry,
    resetDustPerTry: resetRow[1],
  };
}

export function getLegalWeaponUniquePool(item) {
  if (!item || item.slot !== 'weapon' || Number(item.grade ?? 0) < 4) return [];
  const engravedIds = new Set((item.engravings ?? []).map(e => e.id).filter(Boolean));
  if (item.isExclusive) {
    const out = [];
    for (const [uid, u] of Object.entries(uniqueEffects)) {
      if (u?.base === item.baseId && !engravedIds.has(uid)) out.push(uid);
    }
    return out;
  }
  if (COMMON_WEAPONS.includes(item.baseId)) {
    return COMMON_WEAPON_UNIQUE_IDS.filter(uid => !engravedIds.has(uid));
  }
  return [];
}

export function buildSimulatedItem(baseItem, { enhancement, lines, seals, rfLine, rfCount, uniqueId, engravings, canReselect }) {
  const enh = clamp(enhancement !== undefined ? enhancement : baseItem.enhancement, 0, ENH_MAX);
  const enhFixedMult = 1 + ENH_FIXED_STEP * enh;
  const enhAffixMult = 1 + ENH_AFFIX_STEP * Math.floor(enh / 5);
  const srcLines = lines ?? baseItem.lines ?? [];
  const nextLines = srcLines.map((l, idx) => ({
    ...l,
    index: idx,
    effectiveValue: l.rawValue * enhAffixMult,
    displayRaw: toDisplayAmount(l.affixId, l.rawValue),
    displayEffective: toDisplayAmount(l.affixId, l.rawValue * enhAffixMult),
    effectiveMin: l.min * enhAffixMult,
    effectiveMax: l.max * enhAffixMult,
  }));
  const fixedStats = computeFixedStats(baseItem.baseId, baseItem.grade, baseItem.itemLevel, enh);
  const hasExplicitUnique = uniqueId !== undefined;
  const nextUniqueId = hasExplicitUnique ? (uniqueId || null) : baseItem.uniqueId;
  const nextUniqueDef = nextUniqueId && Object.hasOwn(uniqueEffects, nextUniqueId) ? uniqueEffects[nextUniqueId] : null;
  const nextUniqueName = nextUniqueId ? (nextUniqueDef?.name ?? nextUniqueId) : null;
  const nextUniqueFullName = nextUniqueId ? (nextUniqueDef?.fullName ?? nextUniqueName) : null;
  const isArmorSlot = SET_SLOTS.includes(baseItem.slot);
  let nextArmorFamily = null;
  let nextSetId = null;
  if (isArmorSlot && baseItem.grade >= ARMOR_SET_MIN_GRADE) {
    if (hasExplicitUnique) {
      if (nextUniqueId && nextUniqueDef?.family && nextUniqueDef.slot === baseItem.slot) {
        nextArmorFamily = getArmorFamilyForUnique(nextUniqueId);
        nextSetId = nextArmorFamily;
      }
    } else {
      nextArmorFamily = getArmorFamilyForUnique(nextUniqueId) ?? baseItem.armorFamily ?? null;
      nextSetId = nextArmorFamily ?? baseItem.setId ?? null;
    }
  } else if (!hasExplicitUnique) {
    nextArmorFamily = baseItem.armorFamily ?? null;
    nextSetId = baseItem.setId ?? null;
  }
  const nextArmorVals = (isArmorSlot && nextUniqueId && nextArmorFamily)
    ? getArmorUniqueValues(nextUniqueId, baseItem.grade)
    : null;
  const nextUniqueValue = nextArmorVals
    ? nextArmorVals.v1
    : (hasExplicitUnique
      ? (nextUniqueId && baseItem.grade >= 4 ? (uniqueValue(nextUniqueId, baseItem.grade, 0) ?? 0) : 0)
      : (baseItem.uniqueValue ?? 0));
  const nextCanReselect = canReselect !== undefined
    ? Boolean(canReselect && nextArmorFamily)
    : (hasExplicitUnique && nextUniqueId !== baseItem.uniqueId ? false : Boolean(baseItem.canReselect && nextArmorFamily));
  const nextChoiceFrom = nextCanReselect ? (baseItem.choiceFrom ?? null) : null;
  const nextUniqueDesc = nextArmorVals
    ? nextArmorVals.desc
    : (hasExplicitUnique ? null : (baseItem.uniqueDesc ?? null));
  const nextEngravings = engravings !== undefined ? engravings : baseItem.engravings;
  const next = {
    ...baseItem,
    enhancement: enh,
    enhFixedMult,
    enhAffixMult,
    fixedStats,
    lines: nextLines,
    seals: seals ?? baseItem.seals,
    setId: nextSetId,
    setName: nextSetId && sets[nextSetId] ? sets[nextSetId].name : null,
    armorFamily: nextArmorFamily,
    canReselect: nextCanReselect,
    choiceFrom: nextChoiceFrom,
    canUseScroll: Boolean(isArmorSlot && baseItem.grade >= ARMOR_SCROLL_MIN_GRADE && nextArmorFamily && !nextCanReselect),
    uniqueId: nextUniqueId,
    uniqueName: nextUniqueName,
    uniqueShortName: nextUniqueName,
    uniqueFullName: nextUniqueFullName,
    uniqueValue: nextUniqueValue,
    uniqueDesc: nextUniqueDesc,
    engravings: nextEngravings,
    rfLine: rfLine !== undefined ? rfLine : baseItem.rfLine,
    rfCount: rfCount !== undefined ? rfCount : baseItem.rfCount,
    displayName: getItemDisplayName(baseItem.baseId, baseItem.itemLevel, baseItem.grade, enh),
  };
  next.conversionItem = toConversionItem(next);
  return next;
}

function makeLineFromAffix(affixId, itemLevel, rollFactor = 1.0, isReforgedLine = false) {
  const def = itemAffixes[affixId];
  const range = getAffixRange(affixId, itemLevel);
  const raw = range[0] + (range[1] - range[0]) * clamp(rollFactor, 0, 1);
  const snapped = def.fmt === 'flat' ? Math.round(raw) : raw;
  return {
    index: 0,
    affixId,
    name: def.name,
    stat: def.stat,
    mode: def.mode,
    fmt: def.fmt,
    rawValue: snapped,
    effectiveValue: snapped,
    displayRaw: toDisplayAmount(affixId, snapped),
    displayEffective: toDisplayAmount(affixId, snapped),
    min: range[0],
    max: range[1],
    effectiveMin: range[0],
    effectiveMax: range[1],
    rollPct: Math.round(clamp(rollFactor, 0, 1) * 1000) / 10,
    isReforgedLine,
  };
}

function formatLineBrief(affixId, rawDecimal, enhAffixMult = 1) {
  const def = itemAffixes[affixId];
  if (!def) return affixId;
  const eff = rawDecimal * enhAffixMult;
  if (def.fmt === 'pct') return `${def.name} +${(eff * 100).toFixed(1)}%`;
  if (def.fmt === 'dec') return `${def.name} +${eff.toFixed(1)}`;
  return `${def.name} +${Math.round(eff)}`;
}

// DPS에 실제로 기여할 수 있는 옵션 후보군 (탐색 고속화 + 100% 정확성)
function getRelevantDpsAffixSet(hero, target = 'boss') {
  const { isPhysical, isHybrid } = getHeroAttackProfile(hero);
  const set = new Set([
    ...(isHybrid ? ['phys_pct', 'mag_pct', 'phys_flat', 'mag_flat', 'str', 'int', 'agi'] : [
      isPhysical ? 'phys_pct' : 'mag_pct',
      isPhysical ? 'phys_flat' : 'mag_flat',
      isPhysical ? 'str' : 'int',
      ...(isPhysical ? ['agi'] : []),
    ]),
    'crit_chance',
    'crit_dmg',
    'boss_dmg',
    'atk_speed',
    'cdr',
    `asp_dmg_${hero.aspect}`,
    'asp_dmg_all',
    'luk',
    'itu',
    ...(hero.id === 'seodohee' ? ['hp_pct', 'hp_flat'] : []),
  ]);
  if (target === 'rift') {
    set.add('elite_dmg');
    set.add('normal_dmg');
    if (isHybrid) {
      set.add('skill_area_phys');
      set.add('skill_area_mag');
    } else {
      set.add(isPhysical ? 'skill_area_phys' : 'skill_area_mag');
    }
  } else if (target === 'elite') {
    set.add('elite_dmg');
  } else if (target === 'normal') {
    set.add('normal_dmg');
  }
  return set;
}

/**
 * inventory + stash 전수 스캔하여 해당 캐릭터의 업그레이드 후보 도출
 */
export function findBagStashUpgrades(parsedSave, heroId, options = {}) {
  const hero = HERO_MAP.get(heroId);
  if (!hero) throw new RangeError(`알 수 없는 캐릭터 ID: ${heroId}`);
  const prog = parsedSave?.progress?.[heroId];
  if (!prog) throw new RangeError(`세이브에 캐릭터 진행 데이터가 없습니다: ${heroId}`);

  const targetEnh = clamp(Math.trunc(Number(options.targetEnhancement ?? ENH_MAX)), 0, ENH_MAX);
  const rollFactor = clamp(Number(options.rollFactor ?? 1.0), 0.5, 1.0);
  const transferSeals = options.transferSeals ?? true;
  const includeReset = options.includeReset ?? true;
  const ignoreLevelCap = options.ignoreLevelCap ?? false;
  const limit = Math.max(1, Math.trunc(Number(options.limit ?? 30)));
  const sortBy = options.sortBy === '30s' ? 'delta30Pct' : 'delta120Pct';

  const evalTarget = ['boss', 'rift', 'elite', 'normal'].includes(String(options.target ?? 'boss'))
    ? String(options.target ?? 'boss')
    : 'boss';
  const evalOpts = {
    ...options,
    target: evalTarget,
    activeLoadout: options.activeLoadout ?? prog.activeLoadout ?? null,
    passives: options.passives ?? prog.passives ?? null,
  };
  const baseline = computeHeroActualStats(parsedSave, heroId, evalOpts);
  const baseDps30 = baseline.dpsModel.dps30;
  const baseDps120 = baseline.dpsModel.dps120;
  const isSupportHero = (HERO_ROLES[heroId] ?? 'dps') === 'healer' || (HERO_ROLES[heroId] ?? 'dps') === 'support';
  const supportAmpWeight = isSupportHero ? 2.5 : 0.6;
  const baseAmpMult = 1 + ((baseline.dpsModel.uniqueImpact?.partyAmp120Pct ?? 0) / 100) * supportAmpWeight;
  const baseEffScore30 = baseDps30 * baseAmpMult;
  const baseEffScore120 = baseDps120 * baseAmpMult;
  const forgeDiscount = parsedSave.meta?.nodeEffects?.forge_gold ?? 0;
  const dpsAffixSet = getRelevantDpsAffixSet(hero, evalTarget);

  // 반복 계산 고속화: 장비 외 고정 modifier 맵을 1회만 수집
  const nonEquip = collectNonEquipmentModifiers(parsedSave, heroId, options.includeRift ?? true);
  const extraModifiers = Array.isArray(options.extraModifiers) ? options.extraModifiers : [];
  const fixedNonEqMods = [
    ...nonEquip.passives,
    ...nonEquip.nodes,
    ...nonEquip.tr,
    ...nonEquip.albumDeck,
    ...extraModifiers,
  ];
  const limitBreak = parsedSave.meta?.gacha?.limits?.[heroId] ?? 0;

  function evalWithCandidate(slot, candidateItem) {
    const eqMap = { ...baseline.equipped, [slot]: candidateItem };
    const eqResult = collectEquipmentModifiers(eqMap, heroId);
    const modMap = new Map();
    for (const m of fixedNonEqMods) addMod(modMap, m.stat, m.flat ?? 0, m.pct ?? 0);
    for (const m of eqResult.equipMods) addMod(modMap, m.stat, m.flat ?? 0, m.pct ?? 0);
    for (const m of eqResult.setSealMods) addMod(modMap, m.stat, m.flat ?? 0, m.pct ?? 0);
    const { stats } = recalcStatBlock(heroId, prog, modMap, limitBreak, eqResult.engravingFinalPct);
    const dps = evaluateExpectedDps(heroId, stats, eqResult, evalOpts);
    const ampMult = 1 + ((dps.uniqueImpact?.partyAmp120Pct ?? 0) / 100) * supportAmpWeight;
    const effScore30 = dps.dps30 * ampMult;
    const effScore120 = dps.dps120 * ampMult;
    const delta30Pct = baseDps30 > 0 ? ((dps.dps30 - baseDps30) / baseDps30) * 100 : 0;
    const delta120Pct = baseDps120 > 0 ? ((dps.dps120 - baseDps120) / baseDps120) * 100 : 0;
    const effDelta30Pct = baseEffScore30 > 0 ? ((effScore30 - baseEffScore30) / baseEffScore30) * 100 : 0;
    const effDelta120Pct = baseEffScore120 > 0 ? ((effScore120 - baseEffScore120) / baseEffScore120) * 100 : 0;
    return {
      dps30: dps.dps30,
      dps120: dps.dps120,
      effScore30,
      effScore120,
      delta30Pct: Math.round(delta30Pct * 100) / 100,
      delta120Pct: Math.round(delta120Pct * 100) / 100,
      effDelta30Pct: Math.round(effDelta30Pct * 100) / 100,
      effDelta120Pct: Math.round(effDelta120Pct * 100) / 100,
      stats,
      uniqueImpact: dps.uniqueImpact,
    };
  }

  // 2026-12-13 정책: 캐릭터별 전체 6부위 중 생명력 흡수 최소 1줄 필수 확보 (타 부위에 이미 1줄 이상 있으면 강제 없음)
  const enforceLifestealOneLine = options.enforceLifestealOneLine !== false;
  const totalBaselineLifesteal = countLoadoutLifestealLines(baseline.equipped);
  const otherSlotsLifestealBySlot = Object.fromEntries(
    slots.map(s => [s, countLoadoutLifestealLines({ ...baseline.equipped, [s]: null })]),
  );

  // 동일 조건(+targetEnh강 + 합법 1줄 최적 재련) 시뮬레이션 공용 헬퍼
  // 현재 장착 장비와 가방·창고 후보에 100% 동일한 규칙을 적용하여 공정한 천장 비교 보장
  function simulateEnhanceAndReforge(slot, item, simSeals, requireLifesteal = false) {
    const mustKeepLs = Boolean(requireLifesteal && LIFESTEAL_ELIGIBLE_SLOTS.includes(slot));
    const enhOnlyItem = buildSimulatedItem(item, {
      enhancement: Math.max(item.enhancement, targetEnh),
      lines: item.lines,
      seals: simSeals,
    });
    const enhOnlyEval = evalWithCandidate(slot, enhOnlyItem);
    const scoreKey = sortBy === 'delta30Pct' ? 'dps30' : 'dps120';
    const baseEnhScore = enhOnlyEval[scoreKey];
    let bestEval = enhOnlyEval;
    let bestItem = enhOnlyItem;
    let bestPlan = null;
    let bestHasLs = countItemLifestealLines(enhOnlyItem) >= 1;

    if (item.lines.length > 0) {
      // rfLine >= 0이면 오직 그 줄만 재련 가능! (forge.gd:272)
      const allowedLineIndices = item.rfLine >= 0
        ? [item.rfLine]
        : item.lines.map((_, idx) => idx);

      for (const lineIdx of allowedLineIndices) {
        const origLine = item.lines[lineIdx];
        const origRollPct = Number.isFinite(origLine.rollPct)
          ? origLine.rollPct
          : (origLine.max > origLine.min ? ((origLine.rawValue - origLine.min) / (origLine.max - origLine.min)) * 100 : 100);
        const otherIds = item.lines.filter((_, i) => i !== lineIdx).map(l => l.affixId);
        const legalPool = getLegalReforgeAffixes(slot, otherIds);
        const candidates = legalPool.filter(aid => dpsAffixSet.has(aid) || (mustKeepLs && aid === LIFESTEAL_AFFIX_ID));
        if (dpsAffixSet.has(origLine.affixId) && !candidates.includes(origLine.affixId)) {
          candidates.push(origLine.affixId);
        }
        if (mustKeepLs && legalPool.includes(LIFESTEAL_AFFIX_ID) && !candidates.includes(LIFESTEAL_AFFIX_ID)) {
          candidates.push(LIFESTEAL_AFFIX_ID);
        }

        for (const targetAffixId of candidates) {
          const isSameAffix = targetAffixId === origLine.affixId;
          const newLine = makeLineFromAffix(targetAffixId, item.itemLevel, rollFactor, true);
          const nextLines = item.lines.map((l, i) => (i === lineIdx ? newLine : l));
          const simHasLs = nextLines.some(l => l.affixId === LIFESTEAL_AFFIX_ID);
          // 필수 생흡 보호: 타 부위에 생흡이 없을 때 유일한 생흡 줄을 지우는 재련 차단
          if (mustKeepLs && !simHasLs && bestHasLs) continue;
          const simItem = buildSimulatedItem(item, {
            enhancement: Math.max(item.enhancement, targetEnh),
            lines: nextLines,
            seals: simSeals,
            rfLine: lineIdx,
            rfCount: item.rfCount + 1,
          });
          const ev = evalWithCandidate(slot, simItem);
          const gainOverEnhPct = baseEnhScore > 0 ? ((ev[scoreKey] - baseEnhScore) / baseEnhScore) * 100 : 0;
          const securesMandatoryLs = mustKeepLs && !bestHasLs && simHasLs;
          const keepingMandatoryLsOverNone = mustKeepLs && countItemLifestealLines(enhOnlyItem) === 0 && simHasLs;
          // 무의미한 미세 재련 차단: 동일 옵션은 rollPct < 92% && +1.0% 이상(표기 변화 필수), 타 옵션은 +0.15% 이상 (단 필수 생흡 확보 재련은 예외 허용)
          if (isSameAffix) {
            const fromAtEnh = formatLineBrief(origLine.affixId, origLine.rawValue, simItem.enhAffixMult);
            const toAtEnh = formatLineBrief(targetAffixId, newLine.rawValue, simItem.enhAffixMult);
            if (fromAtEnh === toAtEnh || origRollPct >= 92 || gainOverEnhPct < 1.0) continue;
          } else if (!securesMandatoryLs && !keepingMandatoryLsOverNone && gainOverEnhPct < 0.15) {
            continue;
          }
          const better = securesMandatoryLs
            || (simHasLs === bestHasLs && (
              ev[sortBy] > bestEval[sortBy] + 1e-6
              || (Math.abs(ev[sortBy] - bestEval[sortBy]) <= 1e-6 && ev.delta30Pct > bestEval.delta30Pct)
            ));
          if (better) {
            bestEval = ev;
            bestItem = simItem;
            bestHasLs = simHasLs;
            bestPlan = {
              lineIndex: lineIdx,
              lockedExistingReforgeLine: item.rfLine >= 0,
              fromAffixId: origLine.affixId,
              fromText: formatLineBrief(origLine.affixId, origLine.rawValue, item.enhAffixMult),
              toAffixId: targetAffixId,
              toName: itemAffixes[targetAffixId].name,
              toRawValue: newLine.rawValue,
              toEffectiveValue: newLine.rawValue * simItem.enhAffixMult,
              toText: formatLineBrief(targetAffixId, newLine.rawValue, simItem.enhAffixMult),
              forMandatoryLifesteal: Boolean(mustKeepLs && targetAffixId === LIFESTEAL_AFFIX_ID),
            };
          }
        }
      }
    }

    return { bestEval, bestItem, bestPlan, hasLifesteal: bestHasLs };
  }

  // 부위별 현재 장착 장비 자체의 동조건(+targetEnh·1줄 재련) 천장 사전 계산
  const equippedCeilingBySlot = {};
  const equippedSelfUpgrades = [];
  for (const slot of slots) {
    const eq = baseline.equipped[slot];
    if (!eq) {
      equippedCeilingBySlot[slot] = null;
      continue;
    }
    const protectSoleLs = Boolean(
      enforceLifestealOneLine
      && LIFESTEAL_ELIGIBLE_SLOTS.includes(slot)
      && otherSlotsLifestealBySlot[slot] === 0
      && countItemLifestealLines(eq) >= 1,
    );
    const { bestEval: eqEval, bestItem: eqSimItem, bestPlan: eqPlan } = simulateEnhanceAndReforge(slot, eq, eq.seals, protectSoleLs);
    const eqCosts = computeEnhanceCost(eq, Math.max(eq.enhancement, targetEnh), forgeDiscount);
    const eqWorkSteps = [];
    if (eqCosts.enhanceSteps > 0) eqWorkSteps.push(`강화 +${eqCosts.fromEnh} → +${eqCosts.toEnh}`);
    if (eqPlan) {
      const lineTag = eqPlan.lockedExistingReforgeLine
        ? `기존 재련줄(${eqPlan.lineIndex + 1}번)`
        : `${eqPlan.lineIndex + 1}번 줄`;
      eqWorkSteps.push(`${lineTag} [${eqPlan.fromText}] → [${eqPlan.toText}] 재련`);
    }
    if (eqWorkSteps.length === 0) eqWorkSteps.push('추가 강화·재련 여지 없음');
    const rec = {
      slot,
      slotName: SLOT_NAMES[slot] || slot,
      item: eq,
      targetEnhancement: eqSimItem.enhancement,
      dps30: Math.round(eqEval.dps30 * 10) / 10,
      dps120: Math.round(eqEval.dps120 * 10) / 10,
      effScore30: eqEval.effScore30,
      effScore120: eqEval.effScore120,
      delta30Pct: eqEval.delta30Pct,
      delta120Pct: eqEval.delta120Pct,
      recommendedReforge: eqPlan,
      costs: eqCosts,
      workSteps: eqWorkSteps,
      workSummary: eqWorkSteps.join(' · '),
      simulatedItem: eqSimItem,
      conversionItem: eqSimItem.conversionItem,
    };
    equippedCeilingBySlot[slot] = rec;
    if (eqEval.delta120Pct > 0.05) equippedSelfUpgrades.push(rec);
  }
  equippedSelfUpgrades.sort((a, b) => b[sortBy] - a[sortBy]);

  const poolItems = [...(parsedSave.inventory ?? []), ...(parsedSave.stash ?? [])];
  let scannedCount = 0;
  let eligibleCount = 0;
  let blockedByLevelCount = 0;

  const bySlot = Object.fromEntries(slots.map(s => [s, []]));

  for (const item of poolItems) {
    if (!item || item.isUseal) continue;
    scannedCount += 1;
    if (!isWeaponMatchingHeroAttackType(item.baseId, heroId)) continue;
    if (!ignoreLevelCap && prog.level < item.itemLevel) {
      blockedByLevelCount += 1;
      continue;
    }
    eligibleCount += 1;

    const slot = item.slot;
    const currentEquipped = baseline.equipped[slot];
    if (prog.level >= 90 && currentEquipped && currentEquipped.itemLevel >= 90 && item.itemLevel < 90) continue;
    const eqCeil = equippedCeilingBySlot[slot];

    // 1) 현재 상태 그대로 교체 (asIs)
    const asIsEval = evalWithCandidate(slot, item);

    // 인장 이전 여부 (방어구/장신구이고 후보에 인장이 없으며 현재 장착 장비에 인장이 있을 때)
    let simSeals = item.seals;
    let transferredSeals = false;
    if (transferSeals && slot !== 'weapon' && item.seals.length === 0 && currentEquipped?.seals?.length > 0) {
      const cap = item.grade === 8 ? 2 : 1;
      simSeals = currentEquipped.seals.slice(0, cap);
      transferredSeals = true;
    }

    // 2) 강화(+targetEnh) + 합법 1줄 최적 재련 탐색 (forge.gd:269-318)
    const slotProtectsSoleLs = Boolean(
      enforceLifestealOneLine
      && LIFESTEAL_ELIGIBLE_SLOTS.includes(slot)
      && otherSlotsLifestealBySlot[slot] === 0
      && countItemLifestealLines(currentEquipped) >= 1,
    );
    const {
      bestEval: bestReforgeEval,
      bestItem: bestReforgeItem,
      bestPlan: bestReforgePlan,
      hasLifesteal: candReforgedHasLs,
    } = simulateEnhanceAndReforge(slot, item, simSeals, slotProtectsSoleLs);

    // 2b) 동조건 공정 천장 비교: 후보(+15·재련) vs 현재 장착 장비(+15·재련)
    // 보조/파티딜증 전무는 partyAmp120Pct 파티 기여 가중치를 포함해 천장 우위를 판정한다.
    const eqCeilDps30 = eqCeil ? eqCeil.dps30 : baseDps30;
    const eqCeilDps120 = eqCeil ? eqCeil.dps120 : baseDps120;
    const eqCeilEff120 = eqCeil ? (eqCeil.effScore120 ?? eqCeil.dps120) : baseEffScore120;
    const fairDelta30Pct = eqCeilDps30 > 0
      ? Math.round(((bestReforgeEval.dps30 - eqCeilDps30) / eqCeilDps30) * 10000) / 100
      : 0;
    const fairDelta120Pct = eqCeilDps120 > 0
      ? Math.round(((bestReforgeEval.dps120 - eqCeilDps120) / eqCeilDps120) * 10000) / 100
      : 0;
    const fairEffDelta120Pct = eqCeilEff120 > 0
      ? Math.round(((bestReforgeEval.effScore120 - eqCeilEff120) / eqCeilEff120) * 10000) / 100
      : 0;
    // 전설+(grade>=4, Lv.90+) 착용 중일 때 영웅 이하(grade<4) 저등급 장비에 +15강·재련 투자를 천장 업그레이드로 추천하지 않는다.
    const isLowGradeInvestBlocked = Boolean(
      currentEquipped && currentEquipped.grade >= 4 && currentEquipped.itemLevel >= 90 && item.grade < 4,
    );
    const basePartyAmp = baseline.dpsModel.uniqueImpact?.partyAmp120Pct ?? 0;
    const candCeilPartyAmp = bestReforgeEval.uniqueImpact?.partyAmp120Pct ?? 0;
    const candAsIsPartyAmp = asIsEval.uniqueImpact?.partyAmp120Pct ?? 0;
    const lifestealBlockedAsIs = Boolean(slotProtectsSoleLs && countItemLifestealLines(item) < 1);
    const lifestealBlockedCeiling = Boolean(slotProtectsSoleLs && !candReforgedHasLs);
    const isCeilingUpgrade = !isLowGradeInvestBlocked && !lifestealBlockedCeiling && fairEffDelta120Pct > 0.05 && (
      fairDelta120Pct > 0.05 || (isSupportHero && candCeilPartyAmp > basePartyAmp + 1.0)
    );
    const isImmediateUpgrade = !lifestealBlockedAsIs && asIsEval.effDelta120Pct > 0.05 && (
      asIsEval.delta120Pct > 0.05 || (isSupportHero && candAsIsPartyAmp > basePartyAmp + 1.0)
    );
    const isImmediateOnly = !isCeilingUpgrade && isImmediateUpgrade;

    // 3) 수치 재설정(Forge.reset)까지 모두 최대치로 맞춘 최종 잠재력
    let maxPotentialEval = bestReforgeEval;
    let maxPotentialItem = bestReforgeItem;
    let resetLineCount = 0;
    if (includeReset && bestReforgeItem.lines.length > 0) {
      const resetLines = bestReforgeItem.lines.map((l, idx) => {
        if (bestReforgePlan && idx === bestReforgePlan.lineIndex) return l;
        if (!dpsAffixSet.has(l.affixId)) return l;
        const targetRaw = l.min + (l.max - l.min) * rollFactor;
        const snapped = l.fmt === 'flat' ? Math.round(targetRaw) : targetRaw;
        if (snapped > l.rawValue + 1e-6) {
          resetLineCount += 1;
          return { ...l, rawValue: snapped, rollPct: Math.round(rollFactor * 1000) / 10 };
        }
        return l;
      });
      if (resetLineCount > 0) {
        const candidateResetItem = buildSimulatedItem(bestReforgeItem, {
          enhancement: bestReforgeItem.enhancement,
          lines: resetLines,
          seals: simSeals,
        });
        const ev = evalWithCandidate(slot, candidateResetItem);
        if (ev[sortBy] >= bestReforgeEval[sortBy]) {
          maxPotentialEval = ev;
          maxPotentialItem = candidateResetItem;
        }
      }
    }

    const costs = computeEnhanceCost(item, Math.max(item.enhancement, targetEnh), forgeDiscount);
    const workSteps = [];
    if (costs.enhanceSteps > 0) workSteps.push(`강화 +${costs.fromEnh} → +${costs.toEnh}`);
    if (bestReforgePlan) {
      const lineTag = bestReforgePlan.lockedExistingReforgeLine
        ? `기존 재련줄(${bestReforgePlan.lineIndex + 1}번)`
        : `${bestReforgePlan.lineIndex + 1}번 줄`;
      workSteps.push(`${lineTag} [${bestReforgePlan.fromText}] → [${bestReforgePlan.toText}] 재련`);
    }
    if (transferredSeals) workSteps.push('장착 중인 인장 이전');
    if (resetLineCount > 0) workSteps.push(`유효 부옵 ${resetLineCount}줄 수치 재설정 시 추가 상승`);
    if (workSteps.length === 0) workSteps.push('추가 작업 없이 즉시 교체 가능');

    const uniqueImpact = buildUniqueImpactDiff(baseline.dpsModel.uniqueImpact, bestReforgeEval.uniqueImpact);
    const asIsUniqueImpact = buildUniqueImpactDiff(baseline.dpsModel.uniqueImpact, asIsEval.uniqueImpact);

    const record = {
      gid: item.gid,
      source: item.source,
      slot,
      slotName: item.slotName,
      item,
      equippedItem: currentEquipped,
      equippedCeiling: eqCeil ? {
        delta30Pct: eqCeil.delta30Pct,
        delta120Pct: eqCeil.delta120Pct,
        dps30: eqCeil.dps30,
        dps120: eqCeil.dps120,
        workSummary: eqCeil.workSummary,
      } : null,
      fairCeiling: {
        delta30Pct: fairDelta30Pct,
        delta120Pct: fairDelta120Pct,
        isCeilingUpgrade,
        isImmediateUpgrade,
        isImmediateOnly,
      },
      uniqueImpact,
      asIs: {
        delta30Pct: asIsEval.delta30Pct,
        delta120Pct: asIsEval.delta120Pct,
        dps30: Math.round(asIsEval.dps30 * 10) / 10,
        dps120: Math.round(asIsEval.dps120 * 10) / 10,
        isUpgrade: isImmediateUpgrade,
        uniqueImpact: asIsUniqueImpact,
      },
      enhancedAndReforged: {
        targetEnhancement: bestReforgeItem.enhancement,
        delta30Pct: bestReforgeEval.delta30Pct,
        delta120Pct: bestReforgeEval.delta120Pct,
        dps30: Math.round(bestReforgeEval.dps30 * 10) / 10,
        dps120: Math.round(bestReforgeEval.dps120 * 10) / 10,
        isUpgrade: isCeilingUpgrade,
        recommendedReforge: bestReforgePlan,
        transferredSeals,
        simulatedItem: bestReforgeItem,
        uniqueImpact,
      },
      maxPotential: {
        delta30Pct: maxPotentialEval.delta30Pct,
        delta120Pct: maxPotentialEval.delta120Pct,
        resetLineCount,
        isUpgrade: maxPotentialEval.delta120Pct > (eqCeil ? eqCeil.delta120Pct + 0.05 : 0.05),
        simulatedItem: maxPotentialItem,
      },
      costs,
      workSteps,
      workSummary: workSteps.join(' · '),
      // 원클릭 A→B 스펙 환산 주입용 페이로드
      conversionSwapPayload: {
        heroId,
        level: prog.level,
        slot,
        activeLoadout: prog.activeLoadout ?? null,
        asIsCandidate: item.conversionItem,
        reforgedCandidate: bestReforgeItem.conversionItem,
        equippedReforged: eqCeil?.conversionItem ?? currentEquipped?.conversionItem ?? null,
        maxPotentialCandidate: maxPotentialItem.conversionItem,
      },
    };

    bySlot[slot].push(record);
  }

  function compareFairUpgrade(a, b) {
    // 1) 동조건 천장 우위(진짜 업그레이드)를 임시 교체 전용보다 항상 우선
    const aCeil = a.fairCeiling.isCeilingUpgrade ? 1 : 0;
    const bCeil = b.fairCeiling.isCeilingUpgrade ? 1 : 0;
    if (aCeil !== bCeil) return bCeil - aCeil;
    // 2) 둘 다 천장 우위면 동조건 천장 Δ 내림차순, 둘 다 임시 교체면 그대로 교체 Δ 내림차순
    if (aCeil) {
      const diff = b.fairCeiling[sortBy] - a.fairCeiling[sortBy];
      if (Math.abs(diff) > 1e-6) return diff;
      return b.asIs[sortBy] - a.asIs[sortBy];
    }
    const asDiff = b.asIs[sortBy] - a.asIs[sortBy];
    if (Math.abs(asDiff) > 1e-6) return asDiff;
    return b.fairCeiling[sortBy] - a.fairCeiling[sortBy];
  }

  for (const slot of slots) {
    bySlot[slot].sort(compareFairUpgrade);
  }

  const allUpgrades = slots
    .flatMap(slot => bySlot[slot])
    .filter(r => r.fairCeiling.isCeilingUpgrade || r.fairCeiling.isImmediateUpgrade)
    .sort(compareFairUpgrade);

  // 전체 6부위에 생명력 흡수가 0줄이면 최소 DPS 손실 부위·줄 재련 플랜 자동 산출
  let lifestealStatus;
  if (totalBaselineLifesteal >= 1) {
    lifestealStatus = {
      lines: totalBaselineLifesteal,
      required: 1,
      met: true,
      slots: baseline.effects.lifestealSlots ?? [],
      recommendedSlot: null,
      recommendedSlotName: null,
      recommendedReforge: null,
      dpsCostPct: 0,
      note: '전체 장비에서 생명력 흡수 1줄 이상 보유 중 (추가 확보 불필요)',
    };
  } else {
    let bestLsPlan = null;
    for (const lsSlot of LIFESTEAL_ELIGIBLE_SLOTS) {
      const eq = baseline.equipped[lsSlot];
      if (!eq || !eq.lines?.length) continue;
      const res = simulateEnhanceAndReforge(lsSlot, eq, eq.seals, true);
      if (res.hasLifesteal && res.bestPlan) {
        const baseCeilDps = equippedCeilingBySlot[lsSlot]?.dps120 ?? baseDps120;
        const costPct = baseCeilDps > 0 ? Math.round(((res.bestEval.dps120 - baseCeilDps) / baseCeilDps) * 10000) / 100 : 0;
        if (!bestLsPlan || costPct > bestLsPlan.dpsCostPct) {
          bestLsPlan = {
            recommendedSlot: lsSlot,
            recommendedSlotName: SLOT_NAMES[lsSlot] || lsSlot,
            recommendedReforge: res.bestPlan,
            dpsCostPct: costPct,
          };
        }
      }
    }
    lifestealStatus = {
      lines: 0,
      required: 1,
      met: false,
      slots: [],
      recommendedSlot: bestLsPlan?.recommendedSlot ?? null,
      recommendedSlotName: bestLsPlan?.recommendedSlotName ?? null,
      recommendedReforge: bestLsPlan?.recommendedReforge ?? null,
      dpsCostPct: bestLsPlan?.dpsCostPct ?? null,
      note: bestLsPlan
        ? `전체 장비에 생명력 흡수 0줄 — ${bestLsPlan.recommendedSlotName} ${bestLsPlan.recommendedReforge.lineIndex + 1}번 줄 [${bestLsPlan.recommendedReforge.fromText}] → [${bestLsPlan.recommendedReforge.toText}] 재련 권장`
        : '전체 장비에 생명력 흡수 0줄 — 무기·갑옷·장갑·장신구 중 1줄 확보 권장',
    };
  }

  return {
    hero: baseline.hero,
    baseline: {
      dps30: Math.round(baseDps30 * 10) / 10,
      dps120: Math.round(baseDps120 * 10) / 10,
      equipped: baseline.equipped,
    },
    lifestealStatus,
    equippedCeilingBySlot,
    equippedSelfUpgrades,
    rules: {
      target: evalTarget,
      targetEnhancement: targetEnh,
      rollFactor,
      transferSeals,
      includeReset,
      ignoreLevelCap,
      fairCeilingComparison: true,
    },
    scannedCount,
    eligibleCount,
    blockedByLevelCount,
    upgradeCount: allUpgrades.length,
    ceilingUpgradeCount: allUpgrades.filter(r => r.fairCeiling.isCeilingUpgrade).length,
    topUpgrades: allUpgrades.slice(0, limit),
    bySlot: Object.fromEntries(slots.map(s => [s, bySlot[s].slice(0, 10)])),
  };
}

/**
 * 5-B. 파티 장비 최적 분배용 초고속 캐릭터 평가기 & 단일 아이템 강화·재련 최적화기
 * - `collectNonEquipmentModifiers`를 1회만 수집하여 다수 장비 조합을 밀리초 단위로 평가
 * - `forge.gd:269-318` 합법 1줄 재련, +15 강화, 인장 이전 규칙을 `findBagStashUpgrades`와 100% 동일하게 적용
 */
export function createHeroFastEvaluator(parsedSave, heroId, options = {}) {
  const hero = HERO_MAP.get(heroId);
  if (!hero) throw new RangeError(`알 수 없는 캐릭터 ID: ${heroId}`);
  const prog = parsedSave?.progress?.[heroId];
  if (!prog) throw new RangeError(`세이브에 캐릭터 진행 데이터가 없습니다: ${heroId}`);

  const includeRift = options.includeRift ?? true;
  const nonEquip = collectNonEquipmentModifiers(parsedSave, heroId, includeRift);
  const extraModifiers = Array.isArray(options.extraModifiers) ? options.extraModifiers : [];
  const fixedNonEqMods = [
    ...nonEquip.passives,
    ...nonEquip.nodes,
    ...nonEquip.tr,
    ...nonEquip.albumDeck,
    ...extraModifiers,
  ];
  const limitBreak = parsedSave.meta?.gacha?.limits?.[heroId] ?? 0;
  const forgeDiscount = parsedSave.meta?.nodeEffects?.forge_gold ?? 0;
  const evalTarget = ['boss', 'rift', 'elite', 'normal'].includes(String(options.target ?? 'boss'))
    ? String(options.target ?? 'boss')
    : 'boss';
  const dpsAffixSet = getRelevantDpsAffixSet(hero, evalTarget);
  const isSupport = (HERO_ROLES[hero.id] ?? 'dps') === 'healer' || (HERO_ROLES[hero.id] ?? 'dps') === 'support';
  // 보조 캐릭터는 쿨감·생존 관련 옵션도 파티 기여에 영향 (heal_power는 itemAffixes에 미존재하므로 제외)
  const candidateAffixSet = new Set(dpsAffixSet);
  if (isSupport) {
    candidateAffixSet.add('cdr');
    candidateAffixSet.add('hp_pct');
  }
  const evalOpts = {
    ...options,
    target: evalTarget,
    activeLoadout: options.activeLoadout ?? prog.activeLoadout ?? null,
    passives: options.passives ?? prog.passives ?? null,
  };

  function evalLoadout(equippedMap) {
    const eqResult = collectEquipmentModifiers(equippedMap, heroId);
    const modMap = new Map();
    for (const m of fixedNonEqMods) addMod(modMap, m.stat, m.flat ?? 0, m.pct ?? 0);
    for (const m of eqResult.equipMods) addMod(modMap, m.stat, m.flat ?? 0, m.pct ?? 0);
    for (const m of eqResult.setSealMods) addMod(modMap, m.stat, m.flat ?? 0, m.pct ?? 0);
    const { stats, terms, limitOut, limitIn } = recalcStatBlock(
      heroId,
      prog,
      modMap,
      limitBreak,
      eqResult.engravingFinalPct,
    );
    const dpsModel = evaluateExpectedDps(heroId, stats, eqResult, evalOpts);
    return {
      heroId,
      level: prog.level,
      stats,
      terms,
      effects: {
        setCounts: eqResult.setCounts,
        sealSummary: eqResult.sealSummary,
        uniques: eqResult.uniques,
        conditionalEffects: eqResult.conditionalEffects,
        lifestealLineCount: eqResult.lifestealLineCount,
        lifestealSlots: eqResult.lifestealSlots,
        limitOut,
        limitIn,
        engravingFinalPct: eqResult.engravingFinalPct,
        finalOut: stats.final_out,
      },
      dpsModel,
      uniqueImpact: dpsModel.uniqueImpact,
      equipped: equippedMap,
      activeLoadout: evalOpts.activeLoadout,
    };
  }

  function optimizeSingleItem(slot, rawItem, baseEquippedMap, opt = {}) {
    const targetEnh = clamp(Math.trunc(Number(opt.targetEnhancement ?? ENH_MAX)), 0, ENH_MAX);
    const rollFactor = clamp(Number(opt.rollFactor ?? 1.0), 0.5, 1.0);
    const transferSeals = opt.transferSeals ?? true;
    const baselineSlotItem = opt.baselineSlotItem ?? null;
    const scoreFn = typeof opt.scoreFn === 'function' ? opt.scoreFn : (res => res.dpsModel.dps120);
    const requireLifesteal = Boolean(opt.requireLifesteal && LIFESTEAL_ELIGIBLE_SLOTS.includes(slot));
    const extraAffixIds = Array.isArray(opt.extraAffixIds) ? [...opt.extraAffixIds] : [];
    if (requireLifesteal && !extraAffixIds.includes(LIFESTEAL_AFFIX_ID)) extraAffixIds.push(LIFESTEAL_AFFIX_ID);
    const activeAffixSet = extraAffixIds.length
      ? new Set([...candidateAffixSet, ...extraAffixIds])
      : candidateAffixSet;

    // 인장 이전 여부: 방어구/장신구이고 후보에 인장이 없으며 자기 기존 장착 장비에 인장이 있을 때
    let simSeals = rawItem.seals;
    let transferredSeals = false;
    if (
      transferSeals
      && slot !== 'weapon'
      && (!rawItem.seals || rawItem.seals.length === 0)
      && baselineSlotItem?.seals?.length > 0
      && baselineSlotItem.gid !== rawItem.gid
    ) {
      const cap = rawItem.grade === 8 ? 2 : 1;
      simSeals = baselineSlotItem.seals.slice(0, cap);
      transferredSeals = true;
    }

    const enhTarget = Math.max(rawItem.enhancement, targetEnh);
    const enhOnlyItem = buildSimulatedItem(rawItem, {
      enhancement: enhTarget,
      lines: rawItem.lines,
      seals: simSeals,
    });
    const baseEnhEval = evalLoadout({ ...baseEquippedMap, [slot]: enhOnlyItem });
    const baseEnhScore = scoreFn(baseEnhEval);
    let bestItem = enhOnlyItem;
    let bestEval = baseEnhEval;
    let bestScore = baseEnhScore;
    let bestReforgePlan = null;
    let bestHasLs = countItemLifestealLines(enhOnlyItem) >= 1;
    const origHasLs = bestHasLs;

    if (rawItem.lines.length > 0) {
      const allowedLineIndices = rawItem.rfLine >= 0
        ? [rawItem.rfLine]
        : rawItem.lines.map((_, idx) => idx);

      for (const lineIdx of allowedLineIndices) {
        const origLine = rawItem.lines[lineIdx];
        const origRollPct = Number.isFinite(origLine.rollPct)
          ? origLine.rollPct
          : (origLine.max > origLine.min ? ((origLine.rawValue - origLine.min) / (origLine.max - origLine.min)) * 100 : 100);
        const otherIds = rawItem.lines.filter((_, i) => i !== lineIdx).map(l => l.affixId);
        const legalPool = getLegalReforgeAffixes(slot, otherIds);
        const candidates = legalPool.filter(aid => activeAffixSet.has(aid));
        if (activeAffixSet.has(origLine.affixId) && !candidates.includes(origLine.affixId)) {
          candidates.push(origLine.affixId);
        }

        for (const targetAffixId of candidates) {
          const isSameAffix = targetAffixId === origLine.affixId;
          const newLine = makeLineFromAffix(targetAffixId, rawItem.itemLevel, rollFactor, true);
          const nextLines = rawItem.lines.map((l, i) => (i === lineIdx ? newLine : l));
          const simHasLs = nextLines.some(l => l.affixId === LIFESTEAL_AFFIX_ID);
          if (requireLifesteal && bestHasLs && !simHasLs) continue;
          const simItem = buildSimulatedItem(rawItem, {
            enhancement: enhTarget,
            lines: nextLines,
            seals: simSeals,
            rfLine: lineIdx,
            rfCount: rawItem.rfCount + 1,
          });
          const ev = evalLoadout({ ...baseEquippedMap, [slot]: simItem });
          const sc = scoreFn(ev);
          const gainOverEnhPct = baseEnhScore > 0 ? ((sc - baseEnhScore) / baseEnhScore) * 100 : 0;
          const baseEnhDps = baseEnhEval?.dpsModel?.dps120 ?? 0;
          const evDps = ev?.dpsModel?.dps120 ?? 0;
          const personalGainPct = baseEnhDps > 0 ? ((evDps - baseEnhDps) / baseEnhDps) * 100 : 0;
          // 4~6인 파티 scoreFn에서는 개인 +1~2% 상승이 파티 총점 기준 0.1% 미만으로 희석될 수 있으므로 sc 상승 전제하에 개인 상승률도 병행 판정
          const effectiveGainPct = sc > baseEnhScore + 1e-6 ? Math.max(gainOverEnhPct, personalGainPct) : gainOverEnhPct;
          const securesMandatoryLs = requireLifesteal && !bestHasLs && simHasLs;
          const isMandatoryLsOption = requireLifesteal && !origHasLs && simHasLs;
          // 무의미한 미세 재련 차단: 동일 옵션은 rollPct < 92% && +1.0% 이상(표기 변화 필수), 타 옵션은 +0.15% 이상 (필수 생흡 1줄 확보는 예외)
          if (isSameAffix) {
            const fromAtEnh = formatLineBrief(origLine.affixId, origLine.rawValue, simItem.enhAffixMult);
            const toAtEnh = formatLineBrief(targetAffixId, newLine.rawValue, simItem.enhAffixMult);
            if (fromAtEnh === toAtEnh || origRollPct >= 92 || effectiveGainPct < 1.0) continue;
          } else if (!securesMandatoryLs && !isMandatoryLsOption && effectiveGainPct < 0.15) {
            continue;
          }
          if (securesMandatoryLs || (simHasLs === bestHasLs && sc > bestScore + 1e-6)) {
            bestScore = sc;
            bestEval = ev;
            bestItem = simItem;
            bestHasLs = simHasLs;
            bestReforgePlan = {
              lineIndex: lineIdx,
              lockedExistingReforgeLine: rawItem.rfLine >= 0,
              fromAffixId: origLine.affixId,
              fromText: formatLineBrief(origLine.affixId, origLine.rawValue, rawItem.enhAffixMult),
              toAffixId: targetAffixId,
              toName: itemAffixes[targetAffixId].name,
              toRawValue: newLine.rawValue,
              toEffectiveValue: newLine.rawValue * simItem.enhAffixMult,
              toText: formatLineBrief(targetAffixId, newLine.rawValue, simItem.enhAffixMult),
              forMandatoryLifesteal: Boolean(requireLifesteal && targetAffixId === LIFESTEAL_AFFIX_ID),
            };
          }
        }
      }
    }

    // 무기 고유 효과 변경 최적화 (전설 이상 무기: 합법 전용/공용 무기 고유 옵션 중 환산 상승이 확실한 경우 추천)
    let bestUniqueChangePlan = null;
    const optWeaponUnique = Boolean(opt.optimizeWeaponUnique) && slot === 'weapon' && Number(bestItem.grade ?? 0) >= 4;
    if (optWeaponUnique) {
      const uniquePool = getLegalWeaponUniquePool(bestItem);
      const baseUid = bestItem.uniqueId ?? null;
      const beforeUniqueScore = bestScore;
      let bestUid = baseUid;
      let bestUidItem = bestItem;
      let bestUidEval = bestEval;
      let bestUidScore = bestScore;
      for (const candUid of uniquePool) {
        if (candUid === baseUid) continue;
        const simU = buildSimulatedItem(bestItem, { uniqueId: candUid });
        const evU = evalLoadout({ ...baseEquippedMap, [slot]: simU });
        const scU = scoreFn(evU);
        if (scU > bestUidScore + 1e-6) {
          bestUidScore = scU;
          bestUidEval = evU;
          bestUidItem = simU;
          bestUid = candUid;
        }
      }
      const beforePers = bestEval?.dpsModel?.dps120 ?? 0;
      const afterPers = bestUidEval?.dpsModel?.dps120 ?? 0;
      const personalDeltaRatio = beforePers > 0 ? (afterPers - beforePers) / beforePers : 0;
      const scoreDeltaRatio = beforeUniqueScore > 0 ? (bestUidScore - beforeUniqueScore) / beforeUniqueScore : 0;
      // 최소 +0.5% 이상 유의미한 환산 상승일 때만 고유 효과 변경 권장 (다인 파티에서는 sc 상승 전제하에 개인 +0.5% 이상도 인정)
      if (bestUid && bestUid !== baseUid && beforeUniqueScore > 0 && bestUidScore > beforeUniqueScore + 1e-6 && Math.max(scoreDeltaRatio, personalDeltaRatio) > 0.005) {
        const deltaPct = Math.round(((bestUidScore - beforeUniqueScore) / beforeUniqueScore) * 1000) / 10;
        const personalDeltaPct = beforePers > 0 ? Math.round(((afterPers - beforePers) / beforePers) * 1000) / 10 : deltaPct;
        const exclInfo = EXCLUSIVE_WEAPON_UNIQUE_IMPACTS[bestUid] || null;
        bestItem = bestUidItem;
        bestEval = bestUidEval;
        bestScore = bestUidScore;
        bestUniqueChangePlan = {
          fromUniqueId: baseUid,
          fromUniqueName: baseUid ? (uniqueEffects[baseUid]?.name ?? baseUid) : '없음',
          toUniqueId: bestUid,
          toUniqueName: uniqueEffects[bestUid]?.name ?? bestUid,
          deltaScorePct: deltaPct,
          deltaPct,
          personalDeltaPct,
          isExclusive: Boolean(bestItem.isExclusive),
          skillId: exclInfo?.skillId ?? null,
        };
      }
    }

    const costs = computeEnhanceCost(rawItem, enhTarget, forgeDiscount);
    const workSteps = [];
    if (costs.enhanceSteps > 0) workSteps.push(`강화 +${costs.fromEnh} → +${costs.toEnh}`);
    if (bestReforgePlan) {
      const lineTag = bestReforgePlan.lockedExistingReforgeLine
        ? `기존 재련줄(${bestReforgePlan.lineIndex + 1}번)`
        : `${bestReforgePlan.lineIndex + 1}번 줄`;
      workSteps.push(`${lineTag} [${bestReforgePlan.fromText}] → [${bestReforgePlan.toText}] 재련`);
    }
    if (bestUniqueChangePlan) {
      workSteps.push(`고유 효과 [${bestUniqueChangePlan.fromUniqueName}] → [${bestUniqueChangePlan.toUniqueName}] 변경 (+${bestUniqueChangePlan.deltaScorePct.toFixed(1)}%)`);
    }
    if (transferredSeals) workSteps.push('장착 중인 인장 이전');

    return {
      simulatedItem: bestItem,
      evalResult: bestEval,
      score: bestScore,
      recommendedReforge: bestReforgePlan,
      recommendedUniqueChange: bestUniqueChangePlan,
      transferredSeals,
      costs,
      workSteps,
      workSummary: workSteps.length ? workSteps.join(' · ') : '강화·재련 완료 상태',
    };
  }

  return {
    hero,
    prog,
    isSupport,
    evalLoadout,
    optimizeSingleItem,
  };
}

// ============================================================================
// 6. 보유 캐릭터 기준 총력전 5속성(a~e) 1파티·2파티 비중복 8인 최적 추천
// ============================================================================

function extractStageParties(alloutStageData, stageId) {
  if (!alloutStageData || typeof alloutStageData !== 'object') return null;
  let stageObj = null;
  if (alloutStageData.stages && !Array.isArray(alloutStageData.stages)) {
    stageObj = alloutStageData.stages[stageId] ?? null;
  } else if (Array.isArray(alloutStageData.stages)) {
    stageObj = alloutStageData.stages.find(s => s.id === stageId || s.stageId === stageId) ?? null;
  } else if (alloutStageData[stageId]) {
    stageObj = alloutStageData[stageId];
  }
  if (!stageObj) return null;

  const normalizeList = raw => (Array.isArray(raw) ? raw : [])
    .map(p => {
      const members = Array.isArray(p.members) ? p.members
        : Array.isArray(p.party) ? p.party
        : Array.isArray(p.heroes) ? p.heroes : null;
      if (!members || members.length !== 4) return null;
      const clearTimeSec = Number(p.clearTimeSec ?? p.clearSeconds ?? p.clearTime ?? p.timeSec ?? NaN);
      const dps = Number(p.dps ?? p.partyDps ?? p.totalDps ?? NaN);
      const rawScore = Number(p.score ?? p.voxelScore ?? p.rankScore ?? NaN);
      const score = Number.isFinite(rawScore)
        ? rawScore
        : Number.isFinite(clearTimeSec) && clearTimeSec > 0
          ? 10000 / clearTimeSec
          : (Number.isFinite(dps) ? dps : 0);
      return {
        id: p.id ?? null,
        members: members.map(String),
        clearTimeSec: Number.isFinite(clearTimeSec) ? clearTimeSec : null,
        clear: p.clear ?? (Number.isFinite(clearTimeSec) ? clearTimeSec > 0 : null),
        dps: Number.isFinite(dps) ? dps : null,
        score,
        stability: p.stability ?? p.simplicityScore ?? p.survivalRate ?? p.sustainPct ?? p.autoRate ?? null,
        simplicityScore: p.simplicityScore ?? null,
        noDeath: p.noDeath ?? null,
        deaths: p.deaths ?? null,
        revives: p.revives ?? null,
        builds: p.builds ?? p.memberBuilds ?? p.bestBuildSummary ?? p.skills ?? null,
        raw: p,
      };
    })
    .filter(Boolean);

  const p1 = normalizeList(
    stageObj.party1 ?? stageObj.party1Top ?? stageObj.slot1
    ?? stageObj.slots?.[0]?.parties ?? stageObj.slots?.[0]?.topParties
    ?? stageObj.round1 ?? stageObj.rounds?.[0]?.parties,
  );
  const p2 = normalizeList(
    stageObj.party2 ?? stageObj.party2Top ?? stageObj.slot2
    ?? stageObj.slots?.[1]?.parties ?? stageObj.slots?.[1]?.topParties
    ?? stageObj.round2 ?? stageObj.rounds?.[1]?.parties,
  );
  const heroScores1 = stageObj.heroScores?.party1 ?? stageObj.slots?.[0]?.heroScores ?? stageObj.rounds?.[0]?.heroScores ?? null;
  const heroScores2 = stageObj.heroScores?.party2 ?? stageObj.slots?.[1]?.heroScores ?? stageObj.rounds?.[1]?.heroScores ?? null;
  return { p1, p2, heroScores1, heroScores2 };
}

function getAlloutAspectMult(heroAspect, pair) {
  if (!pair || pair.length < 2) return 1.0;
  if (heroAspect === pair[1]) return ALLOUT_WEAK_MULT;   // 약점 공략 1.5x
  if (heroAspect === pair[0]) return ALLOUT_STRONG_MULT; // 강점 반감 0.5x
  return 1.0;
}

/**
 * 보유 캐릭터 기준 총력전 5속성(a~e) 1파티+2파티(비중복 8명) 추천
 * - 브라우저에서 밀리초 단위 수행
 * - alloutStageData(allout-stages.json)가 주어지면 실 시뮬레이션 상위 조합에서 보유 캐릭터 비중복 최적 쌍 탐색
 * - 보유 풀이 상위권 목록에 없거나 데이터가 아직 없을 경우, PCK 상성(1.5x/0.5x)·역할(보조 1+)·실제 육성도로 정밀 휴리스틱 보완
 */
export function recommendAlloutPartiesForOwned(parsedSave, alloutStageData = null, options = {}) {
  const owned = parsedSave?.owned ?? [];
  const ownedSet = new Set(owned);
  const minSupport = Math.max(0, Math.trunc(Number(options.minSupport ?? 1)));
  const topN = clamp(Math.trunc(Number(options.topN ?? 3)), 1, 10);
  const useAccountPower = options.useAccountPower ?? true;
  const accountWeight = useAccountPower ? clamp(Number(options.accountPowerWeight ?? 0.35), 0, 1) : 0;

  // 보유 캐릭터별 실제 육성도 / 전력 스냅샷 1회 계산 (O(owned.length), < 1ms)
  const heroReadiness = {};
  let maxDps120 = 1;
  for (const hid of owned) {
    const actual = computeHeroActualStats(parsedSave, hid);
    const dps120 = actual.dpsModel.dps120;
    if (dps120 > maxDps120) maxDps120 = dps120;
    heroReadiness[hid] = {
      heroId: hid,
      name: actual.hero.name,
      aspect: actual.hero.aspect,
      aspectName: actual.hero.aspectName,
      partyRole: actual.hero.partyRole,
      level: actual.hero.level,
      limitBreak: actual.hero.limitBreak,
      dps120: Math.round(dps120 * 10) / 10,
      dps30: Math.round(actual.dpsModel.dps30 * 10) / 10,
      isSupport: actual.hero.isSupport,
    };
  }
  for (const h of Object.values(heroReadiness)) {
    // 0.25 ~ 1.0 정규화 (레벨 + 실제 DPS 반영)
    const lvFactor = h.level / 99;
    const dpsFactor = Math.sqrt(Math.max(0, h.dps120) / maxDps120);
    h.readinessFactor = 0.25 + 0.75 * (0.45 * lvFactor + 0.55 * dpsFactor);
  }

  const ownedSupports = owned.filter(id => heroReadiness[id]?.isSupport);

  function scoreHeroForRound(hid, pair, simHeroScores) {
    const info = heroReadiness[hid];
    const mult = getAlloutAspectMult(info.aspect, pair);
    // 보조 캐릭터는 상성 딜 배율의 영향을 적게 받고 생존·버프 기여가 핵심
    const roleAspectScore = info.isSupport
      ? (mult >= 1.5 ? 1.18 : mult <= 0.5 ? 0.88 : 1.05)
      : (mult >= 1.5 ? 1.50 : mult <= 0.5 ? 0.45 : 1.00);
    const simBase = simHeroScores?.[hid] ? Number(simHeroScores[hid]) : 100;
    const acctMult = useAccountPower ? (1 - accountWeight + accountWeight * info.readinessFactor) : 1.0;
    return simBase * roleAspectScore * acctMult;
  }

  function partyAccountFactor(members) {
    if (!useAccountPower || members.length === 0) return 1.0;
    const avg = members.reduce((s, id) => s + (heroReadiness[id]?.readinessFactor ?? 0.5), 0) / members.length;
    return 1 - accountWeight + accountWeight * avg;
  }

  function enrichMembers(members, pair) {
    return members.map(hid => {
      const info = heroReadiness[hid];
      const mult = getAlloutAspectMult(info.aspect, pair);
      return {
        heroId: hid,
        name: info.name,
        aspect: info.aspect,
        aspectName: info.aspectName,
        partyRole: info.partyRole,
        level: info.level,
        dps120: info.dps120,
        aspectMult: mult,
        matchupTag: mult > 1 ? 'weakAdvantage' : mult < 1 ? 'strongPenalty' : 'neutral',
      };
    });
  }

  // 보유 풀에서 최적 비중복 2파티 생성 (휴리스틱/하이브리드)
  function buildHeuristicDisjointPairs(stageDef, simHeroScores1, simHeroScores2) {
    const [pair1, pair2] = stageDef.pairs;
    const s1 = Object.fromEntries(owned.map(id => [id, scoreHeroForRound(id, pair1, simHeroScores1)]));
    const s2 = Object.fromEntries(owned.map(id => [id, scoreHeroForRound(id, pair2, simHeroScores2)]));

    if (owned.length < 8) {
      const sorted1 = [...owned].sort((a, b) => s1[b] - s1[a]);
      const p1 = sorted1.slice(0, Math.min(4, owned.length));
      const rest = owned.filter(id => !p1.includes(id)).sort((a, b) => s2[b] - s2[a]);
      const p2 = rest.slice(0, Math.min(4, rest.length));
      return [{
        party1: {
          members: p1,
          memberDetails: enrichMembers(p1, pair1),
          clearTimeSec: null,
          dps: null,
          score: Math.round(p1.reduce((acc, id) => acc + s1[id], 0) * 10) / 10,
          supportCount: p1.filter(id => heroReadiness[id].isSupport).length,
          builds: null,
        },
        party2: {
          members: p2,
          memberDetails: enrichMembers(p2, pair2),
          clearTimeSec: null,
          dps: null,
          score: Math.round(p2.reduce((acc, id) => acc + s2[id], 0) * 10) / 10,
          supportCount: p2.filter(id => heroReadiness[id].isSupport).length,
          builds: null,
        },
        combinedScore: Math.round((p1.reduce((acc, id) => acc + s1[id], 0) + p2.reduce((acc, id) => acc + s2[id], 0)) * 10) / 10,
        totalClearTimeSec: null,
      }];
    }

    // 8명 이상: 상위 후보 12명(또는 전체 ≤14명) 내에서 4+4 최적 배정 탐색 (보조 1+ 우선)
    const rankedUnion = [...owned].sort((a, b) => Math.max(s1[b], s2[b]) - Math.max(s1[a], s2[a]));
    // 보조 캐릭터는 반드시 탐색 풀에 포함
    const candidatePool = [];
    for (const sup of ownedSupports) {
      if (!candidatePool.includes(sup)) candidatePool.push(sup);
    }
    for (const id of rankedUnion) {
      if (candidatePool.length >= 12) break;
      if (!candidatePool.includes(id)) candidatePool.push(id);
    }

    // 각 파티에 대해 (s1 또는 s2 기준) 상위 4인 조합 생성
    function top4Combos(pool, scoreMap, needSup) {
      const combos = [];
      const n = pool.length;
      for (let a = 0; a < n - 3; a += 1) {
        for (let b = a + 1; b < n - 2; b += 1) {
          for (let c = b + 1; c < n - 1; c += 1) {
            for (let d = c + 1; d < n; d += 1) {
              const mem = [pool[a], pool[b], pool[c], pool[d]];
              const supCnt = (heroReadiness[mem[0]].isSupport ? 1 : 0)
                + (heroReadiness[mem[1]].isSupport ? 1 : 0)
                + (heroReadiness[mem[2]].isSupport ? 1 : 0)
                + (heroReadiness[mem[3]].isSupport ? 1 : 0);
              if (needSup && supCnt < minSupport) continue;
              // 지나치게 보조만 많은 조합(3보조 이상)은 딜 부족 감점
              const balancePenalty = supCnt >= 3 ? 0.72 : (supCnt === 0 ? 0.85 : 1.0);
              const total = (scoreMap[mem[0]] + scoreMap[mem[1]] + scoreMap[mem[2]] + scoreMap[mem[3]]) * balancePenalty;
              combos.push({ members: mem, score: total, supCnt, mask: (1 << a) | (1 << b) | (1 << c) | (1 << d) });
            }
          }
        }
      }
      combos.sort((x, y) => y.score - x.score);
      return combos.slice(0, 60);
    }

    const canSatisfySupport = ownedSupports.length >= minSupport * 2;
    const c1 = top4Combos(candidatePool, s1, canSatisfySupport);
    const c2 = top4Combos(candidatePool, s2, canSatisfySupport);

    const bestPairs = [];
    const seenKey = new Set();
    for (const x of c1) {
      for (const y of c2) {
        if ((x.mask & y.mask) !== 0) continue;
        const key = `${[...x.members].sort().join(',')}|${[...y.members].sort().join(',')}`;
        if (seenKey.has(key)) continue;
        seenKey.add(key);
        bestPairs.push({
          party1: {
            members: x.members,
            memberDetails: enrichMembers(x.members, pair1),
            clearTimeSec: null,
            dps: null,
            score: Math.round(x.score * 10) / 10,
            supportCount: x.supCnt,
            builds: null,
          },
          party2: {
            members: y.members,
            memberDetails: enrichMembers(y.members, pair2),
            clearTimeSec: null,
            dps: null,
            score: Math.round(y.score * 10) / 10,
            supportCount: y.supCnt,
            builds: null,
          },
          combinedScore: Math.round((x.score + y.score) * 10) / 10,
          totalClearTimeSec: null,
        });
      }
    }
    bestPairs.sort((a, b) => b.combinedScore - a.combinedScore);
    return bestPairs.slice(0, topN);
  }

  const stagesOut = {};
  for (const stageId of ['a', 'b', 'c', 'd', 'e']) {
    const stageDef = ALLOUT_STAGES[stageId];
    const [pair1, pair2] = stageDef.pairs;
    const simData = extractStageParties(alloutStageData, stageId);

    const warnings = [];
    let status = 'ready';
    if (owned.length < 8) {
      status = 'insufficientHeroes';
      warnings.push(`총력전 1·2파티 완편에는 보유 캐릭터 8명이 필요합니다 (현재 ${owned.length}명 보유).`);
    } else if (ownedSupports.length < minSupport * 2) {
      status = 'lowSupport';
      warnings.push(`보유 보조 캐릭터가 ${ownedSupports.length}명이라 두 파티 모두 보조 ${minSupport}명 이상 배치가 불가합니다.`);
    }

    let matchMode = 'aspectHeuristic';
    let recommendations = [];

    // 1) 시뮬레이션 실데이터 기반 보유 캐릭터 비중복 8인 매칭 시도
    if (owned.length >= 8 && simData && simData.p1.length > 0 && simData.p2.length > 0) {
      const ownedIdxMap = new Map(owned.map((id, i) => [id, i]));
      const toMask = members => {
        let mask = 0;
        for (const id of members) {
          const idx = ownedIdxMap.get(id);
          if (idx === undefined) return -1;
          mask |= (1 << idx);
        }
        return mask;
      };
      const ownP1 = simData.p1
        .map(p => ({ ...p, mask: toMask(p.members) }))
        .filter(p => p.mask >= 0)
        .map(p => ({ ...p, adjScore: p.score * partyAccountFactor(p.members) }))
        .sort((a, b) => b.adjScore - a.adjScore)
        .slice(0, 600);
      const ownP2 = simData.p2
        .map(p => ({ ...p, mask: toMask(p.members) }))
        .filter(p => p.mask >= 0)
        .map(p => ({ ...p, adjScore: p.score * partyAccountFactor(p.members) }))
        .sort((a, b) => b.adjScore - a.adjScore)
        .slice(0, 600);

      const exactPairs = [];
      const seen = new Set();
      for (const a of ownP1) {
        for (const b of ownP2) {
          if ((a.mask & b.mask) !== 0) continue;
          const key = `${[...a.members].sort().join(',')}|${[...b.members].sort().join(',')}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const totalTime = (a.clearTimeSec != null && b.clearTimeSec != null)
            ? Math.round((a.clearTimeSec + b.clearTimeSec) * 100) / 100
            : null;
          exactPairs.push({
            party1: {
              id: a.id,
              members: a.members,
              memberDetails: enrichMembers(a.members, pair1),
              clearTimeSec: a.clearTimeSec,
              clear: a.clear,
              dps: a.dps,
              score: Math.round(a.adjScore * 10) / 10,
              simScore: Math.round(a.score * 10) / 10,
              supportCount: a.members.filter(id => heroReadiness[id]?.isSupport).length,
              stability: a.stability,
              simplicityScore: a.simplicityScore,
              noDeath: a.noDeath,
              deaths: a.deaths,
              revives: a.revives,
              builds: a.builds,
            },
            party2: {
              id: b.id,
              members: b.members,
              memberDetails: enrichMembers(b.members, pair2),
              clearTimeSec: b.clearTimeSec,
              clear: b.clear,
              dps: b.dps,
              score: Math.round(b.adjScore * 10) / 10,
              simScore: Math.round(b.score * 10) / 10,
              supportCount: b.members.filter(id => heroReadiness[id]?.isSupport).length,
              stability: b.stability,
              simplicityScore: b.simplicityScore,
              noDeath: b.noDeath,
              deaths: b.deaths,
              revives: b.revives,
              builds: b.builds,
            },
            combinedScore: Math.round((a.adjScore + b.adjScore) * 10) / 10,
            totalClearTimeSec: totalTime,
          });
        }
      }
      if (exactPairs.length > 0) {
        exactPairs.sort((a, b) => b.combinedScore - a.combinedScore);
        recommendations = exactPairs.slice(0, topN);
        matchMode = 'exactSim';
      } else {
        recommendations = buildHeuristicDisjointPairs(stageDef, simData.heroScores1, simData.heroScores2);
        matchMode = 'hybridFallback';
        warnings.push('보유 캐릭터만으로 구성된 조합이 시뮬레이션 상위 목록에 없어, 상성·역할·실제 육성도 기반 비중복 최적 조합으로 보완했습니다.');
      }
    } else {
      recommendations = buildHeuristicDisjointPairs(stageDef, simData?.heroScores1, simData?.heroScores2);
      matchMode = simData ? 'hybridFallback' : 'aspectHeuristic';
    }

    recommendations.forEach((rec, idx) => { rec.rank = idx + 1; });

    stagesOut[stageId] = {
      stageId,
      stageName: stageDef.name,
      party1Matchup: {
        strong: pair1[0],
        strongName: ASPECT_NAMES[pair1[0]],
        weak: pair1[1],
        weakName: ASPECT_NAMES[pair1[1]],
      },
      party2Matchup: {
        strong: pair2[0],
        strongName: ASPECT_NAMES[pair2[0]],
        weak: pair2[1],
        weakName: ASPECT_NAMES[pair2[1]],
      },
      status,
      matchMode,
      warnings,
      recommendations,
    };
  }

  return {
    ownedCount: owned.length,
    ownedSupportCount: ownedSupports.length,
    useAccountPower,
    accountPowerWeight: accountWeight,
    stages: stagesOut,
    stageList: ['a', 'b', 'c', 'd', 'e'].map(id => stagesOut[id]),
  };
}

// ============================================================================
// 8. 현재 장비 기반 99렙 기준 최적 스탯 포인트 배치 엔진 (490pt · 상한 200pt/스탯)
// ============================================================================

const STAT_ALLOC_PER_CAP = 200;
const round1 = v => Math.round(v * 10) / 10;
const STAT_ALLOC_LABELS = Object.freeze({
  strength: '근력',
  intelligence: '지능',
  agility: '민첩',
  vitality: '체력',
  luck: '행운',
  intuition: '직관',
});

function runOptimalStatAllocationCore({
  heroId,
  targetLevel = 99,
  target = 'boss',
  modMap,
  eqResult,
  limitBreak = 0,
  activeLoadout = null,
  currentAlloc = null,
  currentLevel = 99,
}) {
  const hero = HERO_MAP.get(heroId);
  if (!hero) throw new RangeError(`알 수 없는 캐릭터 ID: ${heroId}`);
  const native = heroBases[heroId];
  const { isPhysical, isHybrid } = getHeroAttackProfile(hero);
  const hybridWeights = getHybridAttackWeights(heroId, activeLoadout);
  const isSupport = (HERO_ROLES[heroId] ?? 'dps') === 'healer' || (HERO_ROLES[heroId] ?? 'dps') === 'support';
  const evalTarget = ['boss', 'rift', 'elite', 'normal'].includes(String(target ?? 'boss'))
    ? String(target ?? 'boss')
    : 'boss';

  const lv = clamp(Math.trunc(Number(targetLevel) || 99), 1, 99);
  const budget = Math.max(0, (lv - 1) * 5);
  const evalOpts = { target: evalTarget, activeLoadout };

  const curAlloc = {};
  let curSpent = 0;
  for (const k of PRIMARY_STATS) {
    const v = clamp(Math.trunc(Number(currentAlloc?.[k] ?? 0)), 0, STAT_ALLOC_PER_CAP);
    curAlloc[k] = v;
    curSpent += v;
  }

  const evalAlloc = allocObj => {
    const { stats } = recalcStatBlock(heroId, { alloc: allocObj }, modMap, limitBreak, eqResult?.engravingFinalPct ?? 0);
    const dps = evaluateExpectedDps(heroId, stats, eqResult ?? { uniques: {}, setCounts: {}, conditionalEffects: [] }, evalOpts);
    // 보조 캐릭터는 파티 버프·힐 가동률에 직결되는 쿨감(상한 75%) 확보를 우선 반영
    const supCdrWeight = isSupport && !native?.cdr_to_mag ? (1 + 0.55 * (stats.cdr / CDR_CAP)) : 1.0;
    return {
      stats,
      dps,
      score: dps.dps120 * supCdrWeight,
    };
  };

  // 탐색 대상 스탯 (불필요한 무효 스탯 제외해 속도·안정성 확보, 단 체력은 서도희만, 하이브리드는 근력·지능 모두 포함)
  const activeStats = isHybrid
    ? ['strength', 'intelligence', 'luck', 'intuition', 'agility']
    : (isPhysical
      ? ['strength', 'luck', 'intuition', 'agility', ...(heroId === 'seodohee' ? ['vitality'] : [])]
      : ['intelligence', 'luck', 'intuition', 'agility']);
  const tieOrder = isHybrid
    ? ['intelligence', 'strength', 'luck', 'intuition', 'agility', 'vitality']
    : (isPhysical
      ? ['strength', 'luck', 'intuition', 'agility', 'vitality', 'intelligence']
      : ['intelligence', 'luck', 'intuition', 'agility', 'vitality', 'strength']);

  // Stage 1~3 멀티스타트 최적화:
  // 직관(CDR)은 1/(1-cdr) 볼록 함수라 0-스타트 그리디가 저직관 국소 최적에 갇힐 수 있으므로
  // (1) 0-스타트 그리디, (2) 직관 우선 그리디, (3) 현재 배치(예산 일치 시) 3개 시드를 모두 국소 탐색 후 최고점 채택
  function runGreedyAndClimb(seedInit) {
    const cand = { ...seedInit };
    let rem = budget - Object.values(cand).reduce((s, v) => s + v, 0);
    while (rem > 0) {
      const step = Math.min(10, rem);
      let pick = null;
      let pickScore = -1;
      for (const k of activeStats) {
        if (cand[k] + step > STAT_ALLOC_PER_CAP) continue;
        cand[k] += step;
        const ev = evalAlloc(cand);
        cand[k] -= step;
        if (ev.score > pickScore + 1e-9) {
          pickScore = ev.score;
          pick = k;
        }
      }
      if (!pick) {
        for (const k of tieOrder) {
          if (cand[k] + step <= STAT_ALLOC_PER_CAP) {
            pick = k;
            break;
          }
        }
      }
      if (!pick) break;
      cand[pick] += step;
      rem -= step;
    }
    let candEval = evalAlloc(cand);
    for (const delta of [20, 10, 5, 2, 1]) {
      let improved = true;
      let guard = 0;
      const maxGuard = delta >= 10 ? 40 : 60;
      const eps = delta >= 10 ? 1e-7 : 1e-8;
      while (improved && guard < maxGuard) {
        improved = false;
        guard += 1;
        for (const fromK of activeStats) {
          if (cand[fromK] < delta) continue;
          for (const toK of activeStats) {
            if (fromK === toK || cand[toK] + delta > STAT_ALLOC_PER_CAP) continue;
            cand[fromK] -= delta;
            cand[toK] += delta;
            const ev = evalAlloc(cand);
            if (ev.score > candEval.score * (1 + eps)) {
              candEval = ev;
              improved = true;
            } else {
              cand[fromK] += delta;
              cand[toK] -= delta;
            }
          }
        }
      }
    }
    return { alloc: cand, ev: candEval };
  }

  const zeroSeed = { strength: 0, intelligence: 0, agility: 0, vitality: 0, luck: 0, intuition: 0 };
  const seeds = [zeroSeed];
  if (activeStats.includes('intuition') && !native?.cdr_to_mag) {
    seeds.push({ ...zeroSeed, intuition: Math.min(budget, STAT_ALLOC_PER_CAP) });
  }
  if (curSpent === budget && PRIMARY_STATS.every(k => curAlloc[k] >= 0 && curAlloc[k] <= STAT_ALLOC_PER_CAP)) {
    seeds.push({ ...curAlloc });
  }
  let bestRes = runGreedyAndClimb(seeds[0]);
  for (let si = 1; si < seeds.length; si += 1) {
    const r = runGreedyAndClimb(seeds[si]);
    if (r.ev.score > bestRes.ev.score * (1 + 1e-8)) {
      bestRes = r;
    }
  }
  const best = bestRes.alloc;
  let bestEval = bestRes.ev;

  // 상한 초과 낭비 미세 정리: 직관(쿨감 75% 도달 후 1pt당 고정공 +1)이 1pt라도 초과돼 있으면
  // 10pt 단위 계단 또는 행운(치뎀+고정공)으로 미세 이전해 깔끔한 배치 완성
  if (best.intuition > 0) {
    const targetCdrVal = native?.cdr_to_mag ? bestEval.stats.converted_cdr : bestEval.stats.cdr;
    if (targetCdrVal >= CDR_CAP - 1e-6) {
      // 쿨감 75%를 유지하는 최소 직관 포인트 탐색
      let lo = 0;
      let hi = best.intuition;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        const probe = { ...best, intuition: mid };
        const pSt = recalcStatBlock(heroId, { alloc: probe }, modMap, limitBreak, eqResult?.engravingFinalPct ?? 0).stats;
        const pCdr = native?.cdr_to_mag ? pSt.converted_cdr : pSt.cdr;
        if (pCdr >= CDR_CAP - 1e-6) hi = mid;
        else lo = mid + 1;
      }
      const excess = best.intuition - lo;
      if (excess > 0) {
        const candidates = isHybrid
          ? ['intelligence', 'strength', 'luck', 'agility']
          : [isPhysical ? 'strength' : 'intelligence', 'luck', 'agility'];
        for (const toK of candidates) {
          if (best[toK] + excess > STAT_ALLOC_PER_CAP) continue;
          const probe = { ...best, intuition: lo, [toK]: best[toK] + excess };
          const ev = evalAlloc(probe);
          if (ev.score >= bestEval.score * (1 - 1e-7)) {
            best.intuition = lo;
            best[toK] += excess;
            bestEval = ev;
            break;
          }
        }
      }
    }
  }

  // 현재 배치 평가 (실제 현재 투자 포인트 기준)
  const curEval = evalAlloc(curAlloc);
  // 동일 예산(예: 이미 99렙 490pt 투자 완료)에서 현재 배치가 최적과 0.15% 미만 차이면 이미 최적 판정
  const dpsGainPct = curEval.dps.dps120 > 0
    ? round2(((bestEval.dps.dps120 - curEval.dps.dps120) / curEval.dps.dps120) * 100)
    : 0;
  const dpsGain30Pct = curEval.dps.dps30 > 0
    ? round2(((bestEval.dps.dps30 - curEval.dps.dps30) / curEval.dps.dps30) * 100)
    : 0;
  const scoreGainPct = curEval.score > 0
    ? round2(((bestEval.score - curEval.score) / curEval.score) * 100)
    : 0;

  const diffAlloc = {};
  let totalMoved = 0;
  for (const k of PRIMARY_STATS) {
    diffAlloc[k] = best[k] - curAlloc[k];
    if (diffAlloc[k] > 0) totalMoved += diffAlloc[k];
  }

  const isAlreadyOptimal = Boolean(
    currentLevel >= lv
    && curSpent >= budget
    && Math.abs(scoreGainPct) < 0.15
    && Math.abs(dpsGainPct) < 0.15,
  );

  // 핵심 상한·최적화 근거 코멘트 생성
  const capNotes = [];
  if (isHybrid) {
    if (best.strength > 0) {
      capNotes.push(`근력 ${best.strength}pt (투자 보너스 +${Math.floor(best.strength / 10)}%)`);
    }
    if (best.intelligence > 0) {
      capNotes.push(`지능 ${best.intelligence}pt (투자 보너스 +${Math.floor(best.intelligence / 10)}% · 마공→물공 전환 포함)`);
    }
  } else {
    const mainStatKey = isPhysical ? 'strength' : 'intelligence';
    const mainStatName = STAT_ALLOC_LABELS[mainStatKey];
    if (best[mainStatKey] > 0) {
      const stepPct = Math.floor(best[mainStatKey] / 10);
      capNotes.push(`${mainStatName} ${best[mainStatKey]}pt (투자 보너스 +${stepPct}%)`);
    }
  }
  const optCdrVal = native?.cdr_to_mag ? bestEval.stats.converted_cdr : bestEval.stats.cdr;
  const zeroItuStats = recalcStatBlock(heroId, { alloc: { ...best, intuition: 0 } }, modMap, limitBreak, eqResult?.engravingFinalPct ?? 0).stats;
  const gearCdrPct = round1((native?.cdr_to_mag ? zeroItuStats.converted_cdr : zeroItuStats.cdr) * 100);
  if (native?.cdr_to_mag) {
    capNotes.push(`앨리스 쿨감→마공 전환: 장비 ${gearCdrPct}% + 직관 ${best.intuition}pt → ${round1(optCdrVal * 100)}%`);
  } else if (gearCdrPct >= 75.0) {
    capNotes.push(`장비·초월 쿨감 이미 ${gearCdrPct}% (75% 상한 도달) → 직관 0pt 절약`);
  } else if (optCdrVal >= CDR_CAP - 0.0005) {
    capNotes.push(`장비·초월 쿨감 ${gearCdrPct}% → 직관 ${best.intuition}pt로 75.0% 상한 맞춤`);
  } else if (best.intuition > 0) {
    capNotes.push(`직관 ${best.intuition}pt 투자 → 최종 쿨감 ${round1(optCdrVal * 100)}%`);
  }
  if (best.luck > 0) {
    const rawCritPct = round1((bestEval.stats.raw_crit_chance ?? bestEval.stats.crit_chance) * 100);
    const critMultPct = round1(bestEval.stats.crit_mult * 100);
    capNotes.push(`행운 ${best.luck}pt (치확 ${Math.min(100, rawCritPct).toFixed(1)}%${rawCritPct > 100.5 ? `·원본 ${rawCritPct}%` : ''} · 치뎀 ${critMultPct}%)`);
  }
  if (best.agility > 0) {
    capNotes.push(`민첩 ${best.agility}pt (공속 ${bestEval.stats.atk_speed.toFixed(2)}회/초)`);
  }

  const fmtStatSnap = st => ({
    mainAtk: Math.round(isHybrid
      ? (st.phys_atk * hybridWeights.wPhys + st.mag_atk * hybridWeights.wMag)
      : (isPhysical ? st.phys_atk : st.mag_atk)),
    physAtk: Math.round(st.phys_atk),
    magAtk: Math.round(st.mag_atk),
    critChancePct: round1(st.crit_chance * 100),
    rawCritChancePct: round1((st.raw_crit_chance ?? st.crit_chance) * 100),
    critDamagePct: round1(st.crit_mult * 100),
    cdrPct: round1((native?.cdr_to_mag ? st.converted_cdr : st.cdr) * 100),
    atkSpeed: round2(st.atk_speed),
    maxHp: Math.round(st.max_hp),
  });

  return {
    heroId,
    heroName: hero.name,
    isPhysical,
    isHybrid,
    isSupport,
    target: evalTarget,
    currentLevel,
    targetLevel: lv,
    budget,
    perStatCap: STAT_ALLOC_PER_CAP,
    currentSpent: curSpent,
    currentAlloc: curAlloc,
    optimalAlloc: best,
    diffAlloc,
    totalMoved,
    currentDps120: Math.round(curEval.dps.dps120),
    optimalDps120: Math.round(bestEval.dps.dps120),
    dpsGainPct,
    dpsGain30Pct,
    scoreGainPct,
    isAlreadyOptimal,
    currentStats: fmtStatSnap(curEval.stats),
    optimalStats: fmtStatSnap(bestEval.stats),
    capNotes,
    orderedStats: PRIMARY_STATS.map(k => ({
      key: k,
      label: STAT_ALLOC_LABELS[k],
      current: curAlloc[k],
      optimal: best[k],
      diff: diffAlloc[k],
    })),
  };
}

/**
 * 세이브 연동 캐릭터의 현재 장착 장비(또는 equippedOverride) 기준 Lv.99(490pt) 최적 스탯 포인트 배치 계산
 */
export function optimizeHeroStatAllocation(parsedSave, heroId, options = {}) {
  const hero = HERO_MAP.get(heroId);
  if (!hero) throw new RangeError(`알 수 없는 캐릭터 ID: ${heroId}`);
  const prog = parsedSave?.progress?.[heroId];
  if (!prog) throw new RangeError(`세이브에 캐릭터 진행 데이터가 없습니다: ${heroId}`);

  const eqMap = options.equippedOverride ?? (parsedSave.equipment?.[heroId] ?? {});
  const nonEquip = collectNonEquipmentModifiers(parsedSave, heroId, options.includeRift ?? true);
  const extraModifiers = Array.isArray(options.extraModifiers) ? options.extraModifiers : [];
  const eqResult = collectEquipmentModifiers(eqMap, heroId);
  const modMap = new Map();
  for (const m of [...nonEquip.passives, ...nonEquip.nodes, ...nonEquip.tr, ...nonEquip.albumDeck, ...extraModifiers, ...eqResult.equipMods, ...eqResult.setSealMods]) {
    addMod(modMap, m.stat, m.flat ?? 0, m.pct ?? 0);
  }
  const limitBreak = parsedSave.meta?.gacha?.limits?.[heroId] ?? 0;

  return runOptimalStatAllocationCore({
    heroId,
    targetLevel: options.targetLevel ?? 99,
    target: options.target ?? 'rift',
    modMap,
    eqResult,
    limitBreak,
    activeLoadout: options.activeLoadout ?? prog.activeLoadout ?? null,
    currentAlloc: prog.alloc ?? {},
    currentLevel: prog.level ?? 1,
  });
}

/**
 * 스펙 환산 워크벤치(`#character` A↔B) 직접 입력용 Lv.99(490pt) 최적 스탯 포인트 배치 계산
 * - `conversionItem` 형식의 6부위 장비와 `otherModifiers`를 그대로 받아 즉시 최적 배치를 계산한다.
 */
export function optimizeStatAllocationDirect({
  heroId,
  targetLevel = 99,
  currentLevel = 99,
  target = 'boss',
  equipped = {},
  otherModifiers = [],
  limitBreak = 0,
  activeLoadout = null,
  currentAlloc = null,
} = {}) {
  const hero = HERO_MAP.get(heroId);
  if (!hero) throw new RangeError(`알 수 없는 캐릭터 ID: ${heroId}`);

  // conversionItem → parseItem 호환 정규화
  const normEq = {};
  for (const slot of slots) {
    const it = equipped?.[slot];
    if (!it || !it.baseId || !baseItems[it.baseId]) continue;
    const enh = clamp(Math.trunc(Number(it.enhancement ?? 0)), 0, ENH_MAX);
    const enhAffixMult = 1 + 0.05 * Math.floor(enh / 5);
    const rawLines = Array.isArray(it.lines) ? it.lines : [];
    const lines = rawLines
      .filter(l => l && itemAffixes[l.affixId])
      .map(l => {
        const def = itemAffixes[l.affixId];
        const amt = Number(l.amount ?? 0);
        const dec = def.fmt === 'pct' ? amt / 100 : amt;
        const rawVal = l.amountKind === 'effective' ? (dec / enhAffixMult) : dec;
        return { affixId: l.affixId, stat: def.stat, mode: def.mode, rawValue: rawVal };
      });
    const seals = (Array.isArray(it.seals) ? it.seals : []).map(s => {
      const sd = s?.affixId ? itemAffixes[s.affixId] : null;
      const amt = Number(s?.amount ?? 0);
      return {
        id: s.id,
        tier: s.tier ?? 0,
        affixId: s.affixId || null,
        rawValue: sd ? (sd.fmt === 'pct' ? amt / 100 : amt) : 0,
      };
    });
    const engravings = (Array.isArray(it.engravings) ? it.engravings : []).map(e => {
      const ad = e?.amplification?.affixId ? itemAffixes[e.amplification.affixId] : null;
      const amt = Number(e?.amplification?.amount ?? 0);
      return {
        id: e.id,
        grade: e.grade ?? 5,
        awaken: e.awaken ?? 0,
        amplification: ad ? { affixId: e.amplification.affixId, rawValue: ad.fmt === 'pct' ? amt / 100 : amt } : null,
      };
    });
    // fixedStats 계산 (equipment-swap.mjs:59-70 동일)
    const def = baseItems[it.baseId];
    const step = levels.indexOf(equipStep(it.itemLevel ?? 99));
    const grade = clamp(Math.trunc(Number(it.grade ?? 4)), 1, 8);
    const factor = grades[grade - 1].mult * (1 + enh * 0.02);
    const isExcl = slot === 'weapon' && !COMMON_WEAPONS.includes(it.baseId);
    const fixedStats = (def.stats || []).map(([stat, budgetKey, share]) => {
      let value = share;
      if (budgetKey) {
        value = budgets[budgetKey] * (1.3 ** (step - 3)) * share * factor;
        if (slot === 'weapon' && budgetKey === 'atk') {
          value *= step === 0 ? 0.5 : 0.7;
          if (isExcl) value *= 1 + (exclusiveAttackBonus[grade] ?? 0);
        }
        value = Math.floor(value + 0.0001);
      }
      return { stat, value };
    });
    normEq[slot] = {
      slot,
      baseId: it.baseId,
      grade,
      itemLevel: equipStep(it.itemLevel ?? 99),
      enhancement: enh,
      enhAffixMult,
      fixedStats,
      lines,
      seals,
      engravings,
      setId: it.setId || null,
      uniqueId: it.uniqueId || null,
    };
  }

  const eqResult = collectEquipmentModifiers(normEq, heroId);
  const modMap = new Map();
  for (const m of [...(Array.isArray(otherModifiers) ? otherModifiers : []), ...eqResult.equipMods, ...eqResult.setSealMods]) {
    addMod(modMap, m.stat, m.flat ?? 0, m.pct ?? 0);
  }

  return runOptimalStatAllocationCore({
    heroId,
    targetLevel,
    target,
    modMap,
    eqResult,
    limitBreak,
    activeLoadout,
    currentAlloc: currentAlloc ?? {},
    currentLevel,
  });
}

// ============================================================================
// 9. v1.16.0 (r111) 방어구 10개 세트 계열 · 50종 고유 효과 · 마법부여 최적화 엔진
// ============================================================================

const SPLIT_3_2_MASKS = Object.freeze([
  [0, 1, 2], [0, 1, 3], [0, 1, 4], [0, 2, 3], [0, 2, 4],
  [0, 3, 4], [1, 2, 3], [1, 2, 4], [1, 3, 4], [2, 3, 4],
]);

function summarizeArmorSetCounts(setCounts) {
  const activeSets = [];
  for (const sid of ARMOR_SET_IDS) {
    const cnt = Math.max(0, Math.trunc(Number(setCounts?.[sid] ?? 0)));
    if (cnt < 2) continue;
    const steps = ARMOR_SET_STEPS.filter(s => cnt >= s);
    if (steps.length === 0) continue;
    const topStep = steps[steps.length - 1];
    activeSets.push({
      familyId: sid,
      familyName: sets[sid]?.name ?? sid,
      count: cnt,
      activeSteps: steps,
      label: `${sets[sid]?.name ?? sid} ${topStep}셋`,
    });
  }
  activeSets.sort((a, b) => (b.count - a.count) || a.familyName.localeCompare(b.familyName, 'ko'));
  const summaryLabel = activeSets.length > 0
    ? activeSets.map(s => `${s.familyName} ${s.count}`).join(' + ')
    : '세트 미완성';
  return { activeSets, summaryLabel };
}

function buildArmorFamilyReason(primaryId, secondaryId, profile, mode, objective, isSupport) {
  const pName = primaryId ? (sets[primaryId]?.name ?? primaryId) : null;
  const sName = secondaryId ? (sets[secondaryId]?.name ?? secondaryId) : null;
  const modeLabel = mode === 'wb' ? '월드 보스' : '대균열';
  if (!pName) return '현재 방어구 구성 유지';
  const familyReasons = {
    set_dawn: '스킬 주력 화력 극대화(2/3/5셋 스킬 증폭 + 집중·새벽 종)',
    set_rapid: '평타 주력 화력 극대화(2/3/5셋 평타 증폭 + 연쇄 타격·조준경)',
    set_legion: '소환수 직접 피해 집중 증폭(군세 2/3/5셋 + 호각·지휘봉·깃발 매듭)',
    set_scale: '4m 이내 근접 화력·치피·생존 동시 강화(면갑 너머·핏빛 유리·반격 태세)',
    set_dune: '회피·궁극기 연계 쿨감·일반기 폭딜 강화(통찰·모래시계·바람 타기)',
    set_ember: '지속 피해(출혈·독·화상) 증폭 및 5셋 추가 틱 극대화',
    set_weave: '평타↔일반 스킬 교차 순환 증폭(엇박자·돌림노래)',
    set_beacon: '파티 직접 피해 증폭 최상위(봉화 2/3/5셋 + 신호탄·진군·출정의 종, 상한 8%)',
    set_elder: '동료 직접 치유 시 +6% 증폭(고목 5셋) + 초과 치유 보호막·치유량 강화',
    set_raider: objective === 'deme'
      ? '파티 골드 +15%p(2셋) + 탐욕의 눈 + 처형자 파밍 효율 극대화'
      : '다수전 처치 가속·처형자·5셋 240% 폭발 시너지',
  };
  if (sName) {
    if (secondaryId === 'set_raider' && objective === 'deme') {
      return `${modeLabel} 드메 파밍 최적 3+2: ${pName} 3셋으로 화력을 유지하면서 약탈자 2셋(골드 +15%p·처형자/탐욕의 눈) 확보`;
    }
    if (isSupport && (primaryId === 'set_beacon' || secondaryId === 'set_beacon')) {
      return `${modeLabel} 보조 시너지: ${pName} 3셋 + ${sName} 2셋 조합으로 파티 증폭·생존 균형`;
    }
    return `${modeLabel} 3+2 조합: ${pName} 3셋(${familyReasons[primaryId] ?? pName}) + ${sName} 2셋 핵심 고유 시너지`;
  }
  return `${modeLabel} ${pName} 5세트: ${familyReasons[primaryId] ?? pName}`;
}

/**
 * 단일 영웅의 방어구 5부위 세트 · 마법부여 최적화 엔진 (v1.16.0 / r111)
 * - 현재 장착 5부위 상태(무료 재선택 `ac`, 전설+ 스크롤 가능 여부, 보유 스크롤/증표) 분석
 * - 합법 5세트(10종) + 3+2세트(90종 × C(5,3) 부위 최적 배치) + 현재 유지 전수 평가
 * - 1) 최종 목표 추천 Top 3 (`topPlans`) + 2) 0증표 즉시 달성 최적안 (`zeroCostPlan`) 반환
 */
export function optimizeHeroArmorEnchant(parsed, heroId, options = {}) {
  if (!parsed || !parsed.progress || !parsed.equipment) {
    return { status: 'noSave', heroId: heroId ?? null, message: '세이브본을 먼저 연동해 주세요.' };
  }
  const hero = HERO_MAP.get(heroId);
  const prog = parsed.progress[heroId];
  if (!hero || !prog) {
    return { status: 'invalidHero', heroId: heroId ?? null, message: `알 수 없는 캐릭터 ID: ${heroId}` };
  }
  const ownedSet = new Set(Array.isArray(parsed.owned) ? parsed.owned : []);
  if (!options.allowUnowned && Array.isArray(parsed.owned) && !ownedSet.has(heroId)) {
    return { status: 'unownedHero', heroId, heroName: hero.name, message: `미보유 캐릭터(${hero.name})는 방어구 마법부여 최적화를 수행할 수 없습니다.` };
  }

  const rawMode = String(options.mode ?? (options.target === 'boss' ? 'wb' : 'rift')).toLowerCase();
  const mode = (rawMode === 'wb' || rawMode === 'boss') ? 'wb' : 'rift';
  const rawObj = String(options.objective ?? 'dps').toLowerCase();
  const objective = (rawObj === 'deme' || rawObj === 'lootboth' || rawObj === 'goldmax') ? 'deme' : 'dps';
  const topN = clamp(Math.trunc(Number(options.topN ?? 3)), 1, 10);
  const evalTarget = mode === 'wb' ? 'boss' : 'rift';
  const partyBeaconAlready = Boolean(options.partyBeaconAlready);

  const equippedMap = options.equippedOverride
    ? { ...parsed.equipment[heroId], ...options.equippedOverride }
    : { ...parsed.equipment[heroId] };
  const activeLoadout = Array.isArray(options.activeLoadout)
    ? options.activeLoadout.filter(Boolean)
    : (prog.activeLoadout ?? null);

  const isSupport = (HERO_ROLES[heroId] ?? 'dps') === 'healer' || (HERO_ROLES[heroId] ?? 'dps') === 'support';
  const baseActual = computeHeroActualStats(parsed, heroId, {
    target: evalTarget,
    equipmentOverride: equippedMap,
    activeLoadout,
  });
  const fastEval = createHeroFastEvaluator(parsed, heroId, {
    target: evalTarget,
    activeLoadout,
  });

  // 보유 스크롤 · 토벌 증표 (NaN·음수·비유한값 엄격 차단)
  const ownedScrolls = {};
  let totalScrolls = 0;
  for (const sid of ARMOR_SET_IDS) {
    const cnt = toNonNegInt(parsed.meta?.armorScrolls?.[sid]);
    ownedScrolls[sid] = cnt;
    totalScrolls += cnt;
  }
  const raidTokens = toNonNegInt(parsed.meta?.raidTokens);
  const affordableScrolls = Math.floor(raidTokens / ARMOR_SCROLL_PRICE);

  // 현재 5부위 상태 스냅샷
  const currentSlots = ARMOR_SET_SLOTS.map(slot => {
    const it = equippedMap[slot] ?? null;
    if (!it) {
      return {
        slot,
        slotName: SLOT_NAMES[slot] ?? slot,
        equipped: false,
        itemGid: null,
        itemName: null,
        grade: 0,
        gradeName: null,
        itemLevel: 0,
        enhancement: 0,
        locked: false,
        uniqueId: null,
        uniqueName: null,
        uniqueShortName: null,
        uniqueDesc: null,
        familyId: null,
        familyName: null,
        canReselect: false,
        choiceFrom: null,
        canUseScroll: false,
        canEnchant: false,
        _item: null,
      };
    }
    const fam = it.grade >= ARMOR_SET_MIN_GRADE
      ? (getArmorFamilyForUnique(it.uniqueId) ?? (it.setId && Object.hasOwn(sets, it.setId) ? it.setId : null))
      : null;
    const uid = it.uniqueId && uniqueEffects[it.uniqueId]?.family ? it.uniqueId : (fam ? getArmorUniqueForFamilySlot(fam, slot) : null);
    const av = uid ? getArmorUniqueValues(uid, it.grade) : null;
    const canReselect = Boolean(it.canReselect && fam);
    const canUseScroll = Boolean(it.grade >= ARMOR_SCROLL_MIN_GRADE && fam && !canReselect);
    return {
      slot,
      slotName: SLOT_NAMES[slot] ?? slot,
      equipped: true,
      itemGid: it.gid || null,
      itemName: it.displayName || it.name,
      grade: it.grade,
      gradeName: it.gradeName ?? grades[it.grade - 1]?.name ?? String(it.grade),
      itemLevel: it.itemLevel,
      enhancement: it.enhancement,
      locked: Boolean(it.locked),
      uniqueId: uid,
      uniqueName: uid ? (uniqueEffects[uid]?.fullName ?? uniqueEffects[uid]?.name ?? uid) : null,
      uniqueShortName: uid ? (uniqueEffects[uid]?.name ?? uid) : null,
      uniqueDesc: av ? av.desc : null,
      familyId: fam,
      familyName: fam ? (sets[fam]?.name ?? fam) : null,
      canReselect,
      choiceFrom: it.choiceFrom ?? null,
      canUseScroll,
      canEnchant: canReselect || canUseScroll,
      _item: it,
    };
  });

  const currentFamilies = currentSlots.map(s => s.familyId);
  const currentSetCounts = {};
  for (const fam of currentFamilies) {
    if (fam && Object.hasOwn(sets, fam)) currentSetCounts[fam] = (currentSetCounts[fam] ?? 0) + 1;
  }
  const currentSetSummary = summarizeArmorSetCounts(currentSetCounts);
  const freeReselectCount = currentSlots.filter(s => s.canReselect).length;
  const enchantableCount = currentSlots.filter(s => s.canEnchant).length;

  // 무기/기타 비방어구 고유 목록 보존
  const nonArmorUniques = {};
  for (const [uid, u] of Object.entries(baseActual.effects?.uniques ?? {})) {
    if (!uniqueEffects[uid]?.family) nonArmorUniques[uid] = u;
  }

  const baseDps120 = Math.max(1, baseActual.dpsModel.dps120);
  const baseNw = computeNonWeaponGearMultipliers(heroId, baseActual.effects, evalTarget, {
    stats: baseActual.stats,
    activeLoadout,
  });
  const combatProfile = baseNw.profile;
  const baseCritRaw = baseActual.stats.raw_crit_chance ?? baseActual.stats.crit_chance ?? 0;
  const baseCritMult = baseActual.stats.crit_mult ?? 1.5;
  const baseCritFactor = 1 + Math.min(1, baseCritRaw + baseNw.galeCritAdd) * Math.max(0, baseCritMult + baseNw.visorCritMultAdd - 1);
  const baseSpd = heroBases[heroId]?.base_atk_speed || 1.0;
  const baseSpeedCap = baseActual.dpsModel.combatSpeedCap ?? (baseActual.stats.speed_cap ?? baseSpd * 3.0);
  const baseRawSpd = baseActual.stats.raw_atk_speed ?? baseActual.stats.atk_speed ?? baseSpd;
  const satBasic = r => r / (1 + 0.18 * Math.max(0, r - 1));
  const baseEffBasicRate = satBasic(Math.min(baseSpeedCap, baseRawSpd * (1 + baseNw.furyAspdAdd)) / baseSpd);
  const baseWb120 = baseActual.dpsModel.aspdProfile?.realAttackSpeedWeight ?? combatProfile.basicShare;
  const baseWs120 = 1 - baseWb120;
  const baseEffCd = 12.0 * (1 - (baseActual.stats.cdr ?? 0)) + 1.8;
  const baseSkillRate120 = (1 + 120 / baseEffCd) / (1 + 120 / 13.8);
  const skillDmgStatMult = 1 + (baseActual.stats.skill_dmg ?? 0);
  const basicDmgStatMult = 1 + (baseActual.stats.basic_dmg ?? 0);
  const baseCoreCadence = baseWs120 * baseSkillRate120 * baseNw.nonWeaponSkill120 * skillDmgStatMult
    + baseWb120 * baseEffBasicRate * baseNw.nonWeaponBasic * basicDmgStatMult;
  const baseArmorCore = Math.max(1e-6, baseCritFactor * baseNw.nonWeaponShared120 * baseCoreCadence);

  // 목적 함수 스코어러 (역할 × 모드 × DPS/드메 반영)
  function scoreMetrics(dpsRatio, nw) {
    const ehpRatio = nw.ehpUniqueMult / Math.max(0.5, baseNw.ehpUniqueMult);
    const healRatio = nw.armorHealMult / Math.max(0.5, baseNw.armorHealMult);
    const ampFrac = (nw.armorPartyAmpPct ?? 0) / 100;
    const baseAmpFrac = (baseNw.armorPartyAmpPct ?? 0) / 100;

    let partyValueMult;
    if (isSupport) {
      const beaconW = partyBeaconAlready ? 0.9 : (mode === 'wb' ? 4.8 : 4.2);
      const curPartyTerm = 0.28 + 0.72 * (1 + baseAmpFrac * beaconW);
      const nextPartyTerm = 0.28 * dpsRatio + 0.72 * (1 + ampFrac * beaconW);
      partyValueMult = (nextPartyTerm / Math.max(0.1, curPartyTerm))
        * Math.pow(ehpRatio, 0.16)
        * Math.pow(healRatio, 0.22);
    } else {
      const dpsAmpW = partyBeaconAlready ? 0.35 : 1.5;
      const curTerm = 1 + baseAmpFrac * dpsAmpW;
      const nextTerm = dpsRatio * (1 + ampFrac * dpsAmpW);
      // 딜러 DPS 모드에서는 생존 EHP 가중치를 동점 보조(0.003)로 제한해 실제 DPS 우위 단조 정렬 및 파티환산 1순위 일치 보장
      const dealerEhpExp = objective === 'dps' ? 0.003 : 0.02;
      partyValueMult = (nextTerm / Math.max(0.1, curTerm)) * Math.pow(ehpRatio, dealerEhpExp);
    }

    const goldWeight = (objective === 'deme' && mode === 'rift') ? 0.95 : 0.0;
    const baseGoldTerm = 1 + ((baseNw.armorGoldBonusPct ?? 0) / 100) * goldWeight;
    const nextGoldTerm = 1 + ((nw.armorGoldBonusPct ?? 0) / 100) * goldWeight;
    const compositeScore = partyValueMult * (nextGoldTerm / Math.max(0.1, baseGoldTerm));
    return { partyValueMult, compositeScore };
  }

  // 고목 2셋 정적 보너스(heal_power/shield_taken +0.06)를 후보 세트 변화에 맞춰 동적 반영
  const baseHadElder2 = (currentSetCounts.set_elder ?? 0) >= 2;
  const baseShieldTakenNoElder = Math.max(0, (baseActual.stats.shield_taken ?? 0) - (baseHadElder2 ? 0.06 : 0));
  const baseHealPowerNoElder = Math.max(0, (baseActual.stats.heal_power ?? 0) - (baseHadElder2 ? 0.06 : 0));

  // 고속 평가기 (Stage 1 전수 탐색용)
  function quickEvalFamilies(targetFamilies) {
    // 마법부여 불가 슬롯은 실제 현재 계열 유지 강제
    const effectiveFamilies = targetFamilies.map((f, idx) => {
      const cs = currentSlots[idx];
      if (!cs.equipped) return null;
      if (!cs.canEnchant) return cs.familyId;
      return f && Object.hasOwn(sets, f) ? f : cs.familyId;
    });
    const setCounts = {};
    const uniques = { ...nonArmorUniques };
    for (let i = 0; i < 5; i += 1) {
      const fam = effectiveFamilies[i];
      const cs = currentSlots[i];
      if (!fam || !cs.equipped || cs.grade < ARMOR_SET_MIN_GRADE) continue;
      setCounts[fam] = (setCounts[fam] ?? 0) + 1;
      const uid = getArmorUniqueForFamilySlot(fam, ARMOR_SET_SLOTS[i]);
      if (uid && Object.hasOwn(uniqueEffects, uid)) {
        const av = getArmorUniqueValues(uid, cs.grade);
        uniques[uid] = { grade: cs.grade, awaken: 0, value: av.v1, v2: av.v2, v3: av.v3, family: fam, slot: ARMOR_SET_SLOTS[i], name: uniqueEffects[uid].name, source: 'intrinsic' };
      }
    }
    const candHasElder2 = (setCounts.set_elder ?? 0) >= 2;
    const candStats = (candHasElder2 === baseHadElder2)
      ? baseActual.stats
      : {
          ...baseActual.stats,
          shield_taken: baseShieldTakenNoElder + (candHasElder2 ? 0.06 : 0),
          heal_power: baseHealPowerNoElder + (candHasElder2 ? 0.06 : 0),
        };
    const nw = computeNonWeaponGearMultipliers(heroId, { uniques, setCounts, conditionalEffects: [] }, evalTarget, {
      stats: candStats,
      activeLoadout,
    });
    const critF = 1 + Math.min(1, baseCritRaw + nw.galeCritAdd) * Math.max(0, baseCritMult + nw.visorCritMultAdd - 1);
    const basicRate = satBasic(Math.min(baseSpeedCap, baseRawSpd * (1 + nw.furyAspdAdd)) / baseSpd);
    const cad = baseWs120 * baseSkillRate120 * nw.nonWeaponSkill120 * skillDmgStatMult
      + baseWb120 * basicRate * nw.nonWeaponBasic * basicDmgStatMult;
    const armorCore = critF * nw.nonWeaponShared120 * cad;
    const dpsRatio = armorCore / baseArmorCore;
    const { partyValueMult, compositeScore } = scoreMetrics(dpsRatio, nw);

    // 비용 간이 계산 (동점 시 저비용 우선)
    const remOwned = { ...ownedScrolls };
    let changes = 0;
    let freeUsed = 0;
    let tokensNeeded = 0;
    for (let i = 0; i < 5; i += 1) {
      const cs = currentSlots[i];
      const toFam = effectiveFamilies[i];
      if (!cs.equipped || !cs.canEnchant || toFam === cs.familyId) continue;
      changes += 1;
      if (cs.canReselect) freeUsed += 1;
      else if ((remOwned[toFam] ?? 0) > 0) remOwned[toFam] -= 1;
      else tokensNeeded += ARMOR_SCROLL_PRICE;
    }
    return {
      effectiveFamilies,
      setCounts,
      nw,
      dpsRatio,
      partyValueMult,
      compositeScore,
      changes,
      freeUsed,
      tokensNeeded,
    };
  }

  // 정밀 Plan 객체 조립기 (Stage 2: full fastEval.evalLoadout 실행)
  function materializePlan(metaInfo, effectiveFamilies) {
    const simEq = { ...equippedMap };
    const remOwned = { ...ownedScrolls };
    const scrollsByFamily = {};
    let changesCount = 0;
    let freeReselectUsed = 0;
    let scrollsUsedFromOwned = 0;
    let scrollsToBuy = 0;

    const slotActions = ARMOR_SET_SLOTS.map((slot, idx) => {
      const cs = currentSlots[idx];
      const desiredFam = effectiveFamilies[idx];
      if (!cs.equipped) {
        return {
          slot,
          slotName: cs.slotName,
          equipped: false,
          itemGid: null,
          itemName: null,
          grade: 0,
          gradeName: null,
          locked: false,
          fromFamilyId: null,
          fromFamilyName: null,
          fromUniqueId: null,
          fromUniqueName: null,
          toFamilyId: null,
          toFamilyName: null,
          toUniqueId: null,
          toUniqueName: null,
          toUniqueDesc: null,
          action: 'cannot_enchant',
          actionLabel: '미장착',
          scrollNeeded: 0,
          tokensNeeded: 0,
          note: '장착된 방어구 없음',
        };
      }
      const canChange = cs.canEnchant && desiredFam && Object.hasOwn(sets, desiredFam);
      const toFam = canChange ? desiredFam : cs.familyId;
      const toUid = toFam ? getArmorUniqueForFamilySlot(toFam, slot) : cs.uniqueId;
      const toAv = toUid ? getArmorUniqueValues(toUid, cs.grade) : null;
      const toName = toUid ? (uniqueEffects[toUid]?.fullName ?? uniqueEffects[toUid]?.name ?? toUid) : null;

      let action = 'keep';
      let actionLabel = '유지';
      let scrollNeeded = 0;
      let tokensNeeded = 0;
      const notes = [];

      if (!cs.canEnchant) {
        if (desiredFam && desiredFam !== cs.familyId) {
          action = 'cannot_enchant';
          actionLabel = '마부 불가';
          notes.push(cs.grade < ARMOR_SCROLL_MIN_GRADE ? '전설(4등급) 미만 · 재선택 불가' : '고유 효과 없음');
        }
      } else if (toFam !== cs.familyId) {
        changesCount += 1;
        if (cs.canReselect) {
          action = 'free_reselect';
          actionLabel = '무료 재선택';
          freeReselectUsed += 1;
          notes.push(`구 ${sets[cs.choiceFrom]?.name ?? cs.choiceFrom ?? '세트'} 무료 1회 재선택`);
        } else {
          scrollNeeded = 1;
          if (!scrollsByFamily[toFam]) {
            scrollsByFamily[toFam] = {
              familyId: toFam,
              familyName: sets[toFam]?.name ?? toFam,
              needed: 0,
              owned: ownedScrolls[toFam] ?? 0,
              toBuy: 0,
              tokensNeeded: 0,
            };
          }
          scrollsByFamily[toFam].needed += 1;
          if ((remOwned[toFam] ?? 0) > 0) {
            remOwned[toFam] -= 1;
            action = 'use_scroll';
            actionLabel = '스크롤 보유';
            scrollsUsedFromOwned += 1;
          } else {
            action = 'buy_scroll';
            actionLabel = `증표 ${ARMOR_SCROLL_PRICE} 구매`;
            scrollsToBuy += 1;
            tokensNeeded = ARMOR_SCROLL_PRICE;
            scrollsByFamily[toFam].toBuy += 1;
            scrollsByFamily[toFam].tokensNeeded += ARMOR_SCROLL_PRICE;
          }
        }
        if (cs.locked) notes.push('잠금 해제 필요');
        if (toUid && toFam !== cs.familyId) {
          simEq[slot] = buildSimulatedItem(cs._item, { uniqueId: toUid, canReselect: false });
        }
      }

      if (toAv?.desc && notes.length === 0) notes.push(toAv.desc);

      return {
        slot,
        slotName: cs.slotName,
        equipped: true,
        itemGid: cs.itemGid,
        itemName: cs.itemName,
        grade: cs.grade,
        gradeName: cs.gradeName,
        locked: cs.locked,
        fromFamilyId: cs.familyId,
        fromFamilyName: cs.familyName,
        fromUniqueId: cs.uniqueId,
        fromUniqueName: cs.uniqueName,
        toFamilyId: toFam,
        toFamilyName: toFam ? (sets[toFam]?.name ?? toFam) : null,
        toUniqueId: toUid,
        toUniqueName: toName,
        toUniqueDesc: toAv?.desc ?? null,
        action,
        actionLabel,
        scrollNeeded,
        tokensNeeded,
        note: notes.join(' · '),
      };
    });

    const evalRes = fastEval.evalLoadout(simEq);
    const nw = computeNonWeaponGearMultipliers(heroId, evalRes.effects, evalTarget, {
      stats: evalRes.stats,
      activeLoadout,
    });
    const dps120 = evalRes.dpsModel.dps120;
    const dpsRatio = dps120 / baseDps120;
    const { partyValueMult, compositeScore } = scoreMetrics(dpsRatio, nw);
    const setCounts = {};
    for (const sa of slotActions) {
      if (sa.equipped && sa.grade >= ARMOR_SET_MIN_GRADE && sa.toFamilyId && Object.hasOwn(sets, sa.toFamilyId)) {
        setCounts[sa.toFamilyId] = (setCounts[sa.toFamilyId] ?? 0) + 1;
      }
    }
    const { activeSets, summaryLabel } = summarizeArmorSetCounts(setCounts);
    const tokensTotal = scrollsToBuy * ARMOR_SCROLL_PRICE;
    const isCurrent = changesCount === 0;

    return {
      rank: metaInfo.rank ?? 0,
      id: metaInfo.id,
      label: metaInfo.label || summaryLabel,
      pattern: isCurrent ? 'keep' : (metaInfo.pattern ?? 'custom'),
      primaryFamilyId: metaInfo.primaryFamilyId ?? activeSets[0]?.familyId ?? null,
      primaryFamilyName: metaInfo.primaryFamilyName ?? activeSets[0]?.familyName ?? null,
      secondaryFamilyId: metaInfo.secondaryFamilyId ?? activeSets[1]?.familyId ?? null,
      secondaryFamilyName: metaInfo.secondaryFamilyName ?? activeSets[1]?.familyName ?? null,
      setCounts,
      activeSets,
      isCurrent,
      dpsDeltaPct: round2((dpsRatio - 1) * 100),
      partyAmpDeltaPct: round2((nw.armorPartyAmpPct ?? 0) - (baseNw.armorPartyAmpPct ?? 0)),
      partyValueDeltaPct: round2((partyValueMult - 1) * 100),
      goldDeltaPct: round2((nw.armorGoldBonusPct ?? 0) - (baseNw.armorGoldBonusPct ?? 0)),
      ehpDeltaPct: round2(((nw.ehpUniqueMult / Math.max(0.5, baseNw.ehpUniqueMult)) - 1) * 100),
      objectiveScoreDeltaPct: round2((compositeScore - 1) * 100),
      metrics: {
        dps120: Math.round(dps120 * 10) / 10,
        armorDpsMult: nw.armorDpsMult120,
        partyAmpPct: nw.armorPartyAmpPct,
        goldBonusPct: nw.armorGoldBonusPct,
        ehpMult: round4(nw.ehpUniqueMult),
        compositeScore: round4(compositeScore),
      },
      slotActions,
      cost: {
        changesCount,
        freeReselectUsed,
        scrollsUsedFromOwned,
        scrollsToBuy,
        totalScrollsNeeded: scrollsUsedFromOwned + scrollsToBuy,
        tokensNeeded: tokensTotal,
        affordableNow: tokensTotal <= raidTokens,
        scrollsByFamily,
      },
      reason: metaInfo.reason ?? buildArmorFamilyReason(
        activeSets[0]?.familyId ?? null,
        activeSets[1]?.familyId ?? null,
        combatProfile,
        mode,
        objective,
        isSupport,
      ),
    };
  }

  // Stage 1: 모든 합법 5세트(10종) + 3+2세트(90종 × C(5,3)=10 최적 부위 배정) + 현재 유지 평가
  const candidateMap = new Map();
  const registerCandidate = (planMeta, evalObj) => {
    const sig = evalObj.effectiveFamilies.map(x => x || '_').join('|');
    const prev = candidateMap.get(sig);
    if (!prev || evalObj.compositeScore > prev.evalObj.compositeScore + 1e-6) {
      candidateMap.set(sig, { planMeta, evalObj });
    }
  };

  // (a) 현재 구성 유지
  const keepEval = quickEvalFamilies(currentFamilies);
  registerCandidate({
    id: 'current',
    label: `현재 유지 (${currentSetSummary.summaryLabel})`,
    pattern: 'keep',
    primaryFamilyId: currentSetSummary.activeSets[0]?.familyId ?? null,
    primaryFamilyName: currentSetSummary.activeSets[0]?.familyName ?? null,
    secondaryFamilyId: currentSetSummary.activeSets[1]?.familyId ?? null,
    secondaryFamilyName: currentSetSummary.activeSets[1]?.familyName ?? null,
    reason: '현재 장착 중인 방어구 세트를 그대로 유지합니다.',
  }, keepEval);

  // (b) 5세트 단일 10종
  const singleFamilyScores = [];
  for (const fam of ARMOR_SET_IDS) {
    const ev = quickEvalFamilies([fam, fam, fam, fam, fam]);
    singleFamilyScores.push({ fam, score: ev.compositeScore });
    const achievedCnt = ev.setCounts[fam] ?? 0;
    const label = achievedCnt >= 5
      ? `${sets[fam].name} 5세트`
      : summarizeArmorSetCounts(ev.setCounts).summaryLabel;
    registerCandidate({
      id: `5:${fam}`,
      label,
      pattern: achievedCnt >= 5 ? '5set' : 'custom',
      primaryFamilyId: fam,
      primaryFamilyName: sets[fam].name,
      secondaryFamilyId: null,
      secondaryFamilyName: null,
      reason: buildArmorFamilyReason(fam, null, combatProfile, mode, objective, isSupport),
    }, ev);
  }

  // (c) 3+2세트 조합 90종 (각 조합마다 C(5,3)=10 부위 배정 중 최고점 채택)
  for (const famA of ARMOR_SET_IDS) {
    for (const famB of ARMOR_SET_IDS) {
      if (famA === famB) continue;
      let bestSplit = null;
      for (const mask of SPLIT_3_2_MASKS) {
        const arr = [famB, famB, famB, famB, famB];
        arr[mask[0]] = famA;
        arr[mask[1]] = famA;
        arr[mask[2]] = famA;
        const ev = quickEvalFamilies(arr);
        if (
          !bestSplit
          || ev.compositeScore > bestSplit.compositeScore + 1e-6
          || (Math.abs(ev.compositeScore - bestSplit.compositeScore) <= 1e-6 && ev.tokensNeeded < bestSplit.tokensNeeded)
          || (Math.abs(ev.compositeScore - bestSplit.compositeScore) <= 1e-6 && ev.tokensNeeded === bestSplit.tokensNeeded && ev.changes < bestSplit.changes)
        ) {
          bestSplit = ev;
        }
      }
      if (!bestSplit) continue;
      const cntA = bestSplit.setCounts[famA] ?? 0;
      const cntB = bestSplit.setCounts[famB] ?? 0;
      const label = (cntA >= 3 && cntB >= 2)
        ? `${sets[famA].name} 3 + ${sets[famB].name} 2`
        : summarizeArmorSetCounts(bestSplit.setCounts).summaryLabel;
      registerCandidate({
        id: `3+2:${famA}+${famB}`,
        label,
        pattern: (cntA >= 3 && cntB >= 2) ? '3+2' : 'custom',
        primaryFamilyId: famA,
        primaryFamilyName: sets[famA].name,
        secondaryFamilyId: famB,
        secondaryFamilyName: sets[famB].name,
        reason: buildArmorFamilyReason(famA, famB, combatProfile, mode, objective, isSupport),
      }, bestSplit);
    }
  }

  // 상위 후보 정렬 후 Stage 2 정밀 검증
  const rankedCandidates = [...candidateMap.values()].sort((a, b) => {
    const diff = b.evalObj.compositeScore - a.evalObj.compositeScore;
    if (Math.abs(diff) > 1e-5) return diff;
    if (a.evalObj.tokensNeeded !== b.evalObj.tokensNeeded) return a.evalObj.tokensNeeded - b.evalObj.tokensNeeded;
    return a.evalObj.changes - b.evalObj.changes;
  });

  const shortlist = rankedCandidates.slice(0, Math.max(topN * 4, 12));
  const materialized = shortlist.map(c => materializePlan(c.planMeta, c.evalObj.effectiveFamilies));
  materialized.sort((a, b) => {
    const diff = b.metrics.compositeScore - a.metrics.compositeScore;
    if (Math.abs(diff) > 1e-5) return diff;
    if (a.cost.tokensNeeded !== b.cost.tokensNeeded) return a.cost.tokensNeeded - b.cost.tokensNeeded;
    return a.cost.changesCount - b.cost.changesCount;
  });

  // Top N 선택 (동일 세트 라벨 중복 제거)
  const topPlans = [];
  const seenLabels = new Set();
  for (const plan of materialized) {
    const key = `${plan.label}|${plan.pattern}`;
    if (seenLabels.has(key)) continue;
    seenLabels.add(key);
    topPlans.push({ ...plan, rank: topPlans.length + 1 });
    if (topPlans.length >= topN) break;
  }

  // =========================================================================
  // 0증표 즉시 달성 최적안 (`zeroCostPlan`) 정밀 탐색
  // - 무료 재선택(`canReselect`) + 보유 `armor_scrolls`만 사용 (`tokensNeeded === 0`)
  // =========================================================================
  singleFamilyScores.sort((a, b) => b.score - a.score);
  const topFamPool = new Set(singleFamilyScores.slice(0, 5).map(x => x.fam));
  for (const f of currentFamilies) {
    if (f) topFamPool.add(f);
  }
  for (const sid of ARMOR_SET_IDS) {
    if ((ownedScrolls[sid] ?? 0) > 0) topFamPool.add(sid);
  }
  if (objective === 'deme' && mode === 'rift') topFamPool.add('set_raider');
  if (isSupport) {
    topFamPool.add('set_beacon');
    topFamPool.add('set_elder');
  }
  const zeroFamCandidates = [...topFamPool];

  let bestZero = keepEval;
  // (1) 이미 평가한 100종 중 0증표 가능한 계획 우선 검사
  for (const c of rankedCandidates) {
    if (c.evalObj.tokensNeeded === 0 && c.evalObj.compositeScore > bestZero.compositeScore + 1e-6) {
      bestZero = c.evalObj;
    }
  }
  // (2) 무료 재선택·보유 스크롤만 쓰는 정밀 DFS (부분 2셋/3셋 완성까지 누락 없이 탐색)
  const workingFam = [...currentFamilies];
  const remZeroScrolls = { ...ownedScrolls };
  function dfsZeroCost(slotIdx) {
    if (slotIdx === 5) {
      const ev = quickEvalFamilies(workingFam);
      if (
        ev.tokensNeeded === 0
        && (
          ev.compositeScore > bestZero.compositeScore + 1e-6
          || (Math.abs(ev.compositeScore - bestZero.compositeScore) <= 1e-6 && ev.changes < bestZero.changes)
        )
      ) {
        bestZero = ev;
      }
      return;
    }
    const cs = currentSlots[slotIdx];
    // 유지 분기
    workingFam[slotIdx] = cs.familyId;
    dfsZeroCost(slotIdx + 1);
    if (!cs.equipped || !cs.canEnchant) return;

    if (cs.canReselect) {
      for (const fam of zeroFamCandidates) {
        if (fam === cs.familyId) continue;
        workingFam[slotIdx] = fam;
        dfsZeroCost(slotIdx + 1);
      }
    } else if (cs.canUseScroll) {
      for (const fam of ARMOR_SET_IDS) {
        if (fam === cs.familyId || (remZeroScrolls[fam] ?? 0) <= 0) continue;
        remZeroScrolls[fam] -= 1;
        workingFam[slotIdx] = fam;
        dfsZeroCost(slotIdx + 1);
        remZeroScrolls[fam] += 1;
      }
    }
    workingFam[slotIdx] = cs.familyId;
  }
  // 자유 슬롯(무료재선택 또는 보유스크롤 사용 가능)이 1개 이상일 때만 DFS 실행
  const hasAnyFreeOrOwnedOption = currentSlots.some(cs => cs.canReselect || (cs.canUseScroll && totalScrolls > 0));
  if (hasAnyFreeOrOwnedOption) {
    dfsZeroCost(0);
  }

  const curScore = scoreMetrics(1.0, baseNw);
  const zeroSetSummary = summarizeArmorSetCounts(bestZero.setCounts);
  let zeroCostPlan = materializePlan({
    rank: 0,
    id: 'zeroCost',
    label: bestZero.changes === 0 ? `현재 유지 (${currentSetSummary.summaryLabel})` : `즉시 0증표 (${zeroSetSummary.summaryLabel})`,
    pattern: bestZero.changes === 0 ? 'keep' : 'custom',
    reason: bestZero.changes === 0
      ? '현재 보유 스크롤·무료 재선택으로 즉시 개선 가능한 변경이 없습니다.'
      : `추가 증표 소모 없이 무료 재선택·보유 스크롤만으로 ${zeroSetSummary.summaryLabel} 즉시 달성`,
  }, bestZero.effectiveFamilies);
  // 0증표 불변식 + Stage 2 정밀 비감소 사후 검증 (토큰>0이거나 정밀 점수가 현재보다 낮으면 유지안으로 안전 폴백)
  const verifiedZeroTokens = zeroCostPlan.slotActions.reduce((s, sa) => s + (Number(sa.tokensNeeded) || 0), 0);
  if (
    !Number.isFinite(zeroCostPlan.cost.tokensNeeded)
    || zeroCostPlan.cost.tokensNeeded !== 0
    || zeroCostPlan.cost.scrollsToBuy !== 0
    || verifiedZeroTokens !== 0
    || (zeroCostPlan.cost.changesCount > 0 && zeroCostPlan.metrics.compositeScore <= curScore.compositeScore + 1e-6)
  ) {
    zeroCostPlan = materializePlan({
      rank: 0,
      id: 'zeroCost',
      label: `현재 유지 (${currentSetSummary.summaryLabel})`,
      pattern: 'keep',
      reason: '현재 보유 스크롤·무료 재선택으로 즉시 개선 가능한 변경이 없습니다.',
    }, currentFamilies);
  }
  return {
    status: 'ready',
    heroId,
    heroName: hero.name,
    isSupport,
    mode,
    objective,
    combatProfile: {
      primaryStyle: combatProfile.primaryStyle,
      basicShare: combatProfile.basicShare,
      skillShare: combatProfile.skillShare,
      summonShare: combatProfile.summonShare,
      dotShare: combatProfile.dotShare,
      isMelee: combatProfile.isMelee,
      isHealer: combatProfile.isHealer,
      tags: combatProfile.tags,
    },
    resources: {
      armorScrolls: ownedScrolls,
      totalScrolls,
      raidTokens,
      scrollPrice: ARMOR_SCROLL_PRICE,
      affordableScrolls,
    },
    current: {
      slots: currentSlots.map(({ _item, ...rest }) => rest),
      setCounts: currentSetCounts,
      activeSets: currentSetSummary.activeSets,
      summaryLabel: currentSetSummary.summaryLabel,
      freeReselectCount,
      enchantableCount,
      metrics: {
        dps120: Math.round(baseDps120 * 10) / 10,
        armorDpsMult: baseNw.armorDpsMult120,
        partyAmpPct: baseNw.armorPartyAmpPct,
        goldBonusPct: baseNw.armorGoldBonusPct,
        ehpMult: round4(baseNw.ehpUniqueMult),
        compositeScore: round4(curScore.compositeScore),
      },
    },
    zeroCostPlan,
    topPlans,
  };
}
