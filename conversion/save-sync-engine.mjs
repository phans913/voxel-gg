/**
 * 복셀피아(소숏농 RPG) OBT v1.11.1 (release 102 / P101·P102)
 * 브라우저 전용(무서버) save.json 파서 · 실제 스탯 합산 · 6대 스탯 효율(실전 공격속도 포함) · 가방/창고 강화·재련 업그레이드 추천 · 보유 캐릭터 총력전 5속성 추천 엔진
 *
 * 근거 원문 (Voxelpia_OBT_v1.11.1_r101/client/releases/102-340ecf2453934a2e935a659bf932fe68):
 * - scripts/items/item.gdc, item_db.gdc, forge.gdc, item_fx.gdc, useal_awaken.gdc
 * - scripts/combat/stat_block.gdc, damage_calc.gdc, aspect.gdc
 * - scripts/core/game_state.gdc (P101), meta.gdc
 * - scripts/progression/character_progress.gdc, rift_growth.gdc, passive_data.gdc
 * - scripts/gacha/gacha_state.gdc, album_defs.gdc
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
  sealBonuses,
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

export const ENGINE_VERSION = '1.2.0-r102';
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

// progression/rift_growth.gdc:35-53 (초월 스탯 & 앨범 공통 테이블)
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

// data/characters/*.tres에서 직접 추출한 114개 상시 패시브
const PASSIVE_DEFS = {"ami_p1":{"stat":"lifesteal","flat":0.006},"ami_p2":{"stat":"phys_atk","pct":0.03},"ami_p3":{"stat":"cdr","flat":0.015},"ami_p4":{"stat":"atk_speed","pct":0.02},"baekriyeon_p1":{"stat":"phys_atk","pct":0.03},"baekriyeon_p2":{"stat":"skill_area_phys","flat":3.0},"baekriyeon_p3":{"stat":"sal_power","flat":0.07,"bonusStat":"sal_crit","bonusFlat":0.01},"baekriyeon_p4":{"stat":"atk_speed","pct":0.015},"batty_p1":{"stat":"atk_speed","pct":0.02},"batty_p2":{"stat":"phys_atk","pct":0.03},"batty_p3":{"stat":"max_hp","pct":0.02,"bonusStat":"move_speed","bonusPct":0.005,"bonusPerRank":true},"batty_p4":{"stat":"crit_chance","flat":0.01,"bonusStat":"crit_mult","bonusFlat":0.02,"bonusPerRank":true},"cecilia_p1":{"stat":"phys_atk","pct":0.03},"cecilia_p2":{"stat":"heal_power","flat":0.03},"cecilia_p3":{"stat":"dmg_red","flat":0.01},"cecilia_p4":{"stat":"max_hp","pct":0.03},"chloe_p1":{"stat":"crit_chance","flat":0.015},"chloe_p2":{"stat":"atk_speed","pct":0.025},"chloe_p3":{"stat":"boss_dmg","flat":0.015},"chloe_p4":{"stat":"move_speed","pct":0.02},"citrina_p1":{"stat":"phys_atk","pct":0.03},"citrina_p2":{"stat":"skill_area_phys","flat":3.0},"citrina_p3":{"stat":"crit_chance","flat":0.015},"citrina_p4":{"stat":"cdr","flat":0.015},"dangnarin_p1":{"stat":"mag_atk","pct":0.03},"dangnarin_p2":{"stat":"poison_dmg","flat":0.04},"dangnarin_p3":{"stat":"poisoned_dmg","flat":0.02},"dangnarin_p4":{"stat":"mres","pct":0.04},"edes_p1":{"stat":"phys_atk","pct":0.03},"edes_p2":{"stat":"atk_speed","pct":0.02},"edes_p3":{"stat":"crit_chance","flat":0.01,"bonusStat":"crit_mult","bonusFlat":0.02,"bonusPerRank":true},"edes_p4":{"stat":"max_hp","pct":0.02,"bonusStat":"defense","bonusPct":0.015,"bonusPerRank":true},"eliarnes_p1":{"stat":"atk_speed","pct":0.015},"eliarnes_p2":{"stat":"dmg_red","flat":0.01},"eliarnes_p3":{"stat":"brand_power","flat":0.05},"eliarnes_p4":{"stat":"brand_spread","flat":0.05},"elise_p1":{"stat":"mag_atk","pct":0.03},"elise_p2":{"stat":"bloodlust","flat":0.0005},"elise_p3":{"stat":"leech_power","flat":0.05},"elise_p4":{"stat":"max_hp","pct":0.025},"estea_p2":{"stat":"max_hp","pct":0.03},"estea_p3":{"stat":"crit_chance","flat":0.025},"estea_p4":{"stat":"phys_atk","pct":0.045},"goeunha_p1":{"stat":"low_hp_def","flat":0.005},"goeunha_p2":{"stat":"swap_cdr","flat":0.05},"goeunha_p3":{"stat":"atk_speed","pct":0.015,"bonusStat":"dmg_red","bonusFlat":0.01,"bonusPerRank":true},"goeunha_p4":{"stat":"boss_dmg","flat":0.02,"bonusStat":"elite_dmg","bonusFlat":0.02,"bonusPerRank":true},"hayeon_p1":{"stat":"party_aura","flat":0.012},"hayeon_p2":{"stat":"lifesteal","flat":0.009},"hayeon_p3":{"stat":"fury_gain","flat":0.05,"bonusStat":"fury_start","bonusFlat":2.0,"bonusPerRank":true},"hayeon_p4":{"stat":"evade","flat":0.012,"bonusStat":"fury_on_evade","bonusFlat":5.0},"historie_p1":{"stat":"mag_atk","pct":0.03},"historie_p2":{"stat":"heal_power","flat":0.04},"historie_p3":{"stat":"cdr","flat":0.015},"historie_p4":{"stat":"mp_regen","pct":0.05},"jupiter_p1":{"stat":"max_hp","pct":0.012,"hurtDef":0.0015,"bonusStat":"defense","bonusPct":0.012,"bonusPerRank":true},"jupiter_p2":{"stat":"last_ward","flat":0.018},"jupiter_p3":{"stat":"evade","flat":0.011},"jupiter_p4":{"stat":"guard_chance","flat":0.018},"lulu_p1":{"stat":"mag_atk","pct":0.03},"lulu_p2":{"stat":"skill_area_mag","flat":3.0},"lulu_p3":{"stat":"crit_chance","flat":0.015},"lulu_p4":{"stat":"cdr","flat":0.015},"luna_p1":{"stat":"mag_atk","pct":0.03},"luna_p2":{"stat":"heal_power","flat":0.03},"luna_p3":{"stat":"max_hp","pct":0.025,"bonusStat":"dmg_red","bonusFlat":0.005,"bonusPerRank":true},"luna_p4":{"stat":"broken_dmg","flat":0.025},"moyongseol_p1":{"stat":"max_hp","pct":0.03},"moyongseol_p2":{"stat":"crit_chance","flat":0.015},"moyongseol_p3":{"stat":"defense","pct":0.04},"moyongseol_p4":{"stat":"phys_atk","pct":0.04},"narang_p1":{"stat":"phys_atk","pct":0.03},"narang_p2":{"stat":"max_hp","pct":0.03},"narang_p3":{"stat":"cdr","flat":0.015},"narang_p4":{"stat":"crit_chance","flat":0.015},"noah_p1":{"stat":"phys_atk","pct":0.03},"noah_p2":{"stat":"crit_mult","flat":0.04},"noah_p3":{"stat":"leech_power","flat":0.04},"noah_p4":{"stat":"dmg_red","flat":0.01},"ophelia_p1":{"stat":"mag_atk","pct":0.03},"ophelia_p2":{"stat":"max_hp","pct":0.03},"ophelia_p3":{"stat":"cdr","flat":0.015},"ophelia_p4":{"stat":"defense","pct":0.04},"pina_p1":{"stat":"heal_power","flat":0.025},"pina_p2":{"stat":"mag_atk","pct":0.03},"pina_p3":{"stat":"max_hp","pct":0.02,"bonusStat":"mres","bonusPct":0.01,"bonusPerRank":true},"pina_p4":{"stat":"mp_regen","pct":0.04,"bonusStat":"cdr","bonusFlat":0.004,"bonusPerRank":true},"rozelin_p1":{"stat":"mag_atk","pct":0.03},"rozelin_p2":{"stat":"heal_power","flat":0.04},"rozelin_p3":{"stat":"dmg_amp","flat":0.04},"rozelin_p4":{"stat":"cdr","flat":0.015},"ruri_p1":{"stat":"mag_atk","pct":0.03},"ruri_p2":{"stat":"mp_regen","pct":0.1},"ruri_p3":{"stat":"cdr","flat":0.015},"ruri_p4":{"stat":"crit_chance","flat":0.015},"seodohee_p1":{"stat":"max_hp","pct":0.03},"seodohee_p2":{"stat":"defense","pct":0.04},"seodohee_p4":{"stat":"hp_dmg","flat":0.1},"sia_p1":{"stat":"mag_atk","pct":0.03},"sia_p2":{"stat":"max_mp","pct":0.04},"sia_p3":{"stat":"mp_regen","pct":0.05},"sia_p4":{"stat":"skill_area_mag","flat":3.0},"suu_p1":{"stat":"mag_atk","pct":0.03},"suu_p2":{"stat":"dmg_red","flat":0.01},"suu_p3":{"stat":"cdr","flat":0.015},"suu_p4":{"stat":"crit_chance","flat":0.01},"yuhaneul_p1":{"stat":"phys_atk","pct":0.03},"yuhaneul_p2":{"stat":"shocked_dmg","flat":0.025},"yuhaneul_p3":{"stat":"crit_mult","flat":0.04},"yuhaneul_p4":{"stat":"move_speed","pct":0.015,"bonusStat":"crit_chance","bonusFlat":0.004,"bonusPerRank":true},"yuri_p1":{"stat":"phys_atk","pct":0.03},"yuri_p2":{"stat":"crit_chance","flat":0.015},"yuri_p3":{"stat":"crit_mult","flat":0.04},"yuri_p4":{"stat":"exec_dmg","flat":0.03}};

// scripts/gacha/album_defs.gdc에서 직접 추출한 100개 앨범 정의
const ALBUM_DEFS = {"a5_estea":{"star":5,"aspect":"strife","name":"진룡 에스테아","opts":[["assault",4]]},"a5_yuri":{"star":5,"aspect":"strife","name":"밤의 그림자 유리","opts":[["edge",4]]},"a5_noah":{"star":5,"aspect":"strife","name":"검은 태양 노아","opts":[["dare",4]]},"a5_eliarnes":{"star":5,"aspect":"strife","name":"겁화 엘리아르네스","opts":[["haste",4]]},"a5_edes":{"star":5,"aspect":"strife","name":"궤도 포격 에데스","opts":[["extend",4]]},"a5_goeunha":{"star":5,"aspect":"strife","name":"살웅권 고은하","opts":[["harmony",4]]},"a5_moyongseol":{"star":5,"aspect":"element","name":"한설의 검 모용설","opts":[["wall",4]]},"a5_yuhaneul":{"star":5,"aspect":"element","name":"창궁의 뇌정 유하늘","opts":[["haste",2],["edge",2]]},"a5_seodohee":{"star":5,"aspect":"element","name":"태산 서도희","opts":[["keen",4]]},"a5_citrina":{"star":5,"aspect":"element","name":"꿈꾸는 연금술사 시트리나","opts":[["focus",4]]},"a5_suu":{"star":5,"aspect":"element","name":"잿비의 언령 스우","opts":[["harmony",4]]},"a5_alice":{"star":5,"aspect":"element","name":"별을 연기하는 앨리스","opts":[["calm",4]]},"a5_narang":{"star":5,"aspect":"nature","name":"숲의 대행진 나랑","opts":[["awaken",4]]},"a5_pina":{"star":5,"aspect":"nature","name":"꼬마 정령사 피나","opts":[["vigor",4]]},"a5_dangnarin":{"star":5,"aspect":"nature","name":"독화 당나린","opts":[["scorn",4]]},"a5_chloe":{"star":5,"aspect":"nature","name":"폭풍의 정령궁 클로에","opts":[["extend",2],["assault",2]]},"a5_baekriyeon":{"star":5,"aspect":"nature","name":"홍매 백리연","opts":[["focus",2],["keen",2]]},"a5_rozelin":{"star":5,"aspect":"holy","name":"신성한 성녀 로젤린","opts":[["calm",4]]},"a5_cecilia":{"star":5,"aspect":"holy","name":"서약의 방패 세실리아","opts":[["immune",4]]},"a5_luna":{"star":5,"aspect":"holy","name":"은혜의 잔 루나","opts":[["vigor",2],["wall",2]]},"a5_ophelia":{"star":5,"aspect":"holy","name":"제국의 황녀 오필리아","opts":[["fight",4]]},"a5_jupiter":{"star":5,"aspect":"holy","name":"정오의 성기사 쥬피터","opts":[["dare",4]]},"a5_hayeon":{"star":5,"aspect":"holy","name":"데몬 로드 하연","opts":[["assault",4]]},"a5_batty":{"star":5,"aspect":"psionic","name":"트러블 메이커 배티","opts":[["haste",4]]},"a5_ruri":{"star":5,"aspect":"psionic","name":"붉은 별 루리","opts":[["extend",4]]},"a5_historie":{"star":5,"aspect":"psionic","name":"기록의 관리자 히스토리에","opts":[["greed",4]]},"a5_elise":{"star":5,"aspect":"psionic","name":"붉은 달의 왈츠 엘리제","opts":[["calm",2],["harmony",2]]},"a5_lulu":{"star":5,"aspect":"psionic","name":"일식의 연성술사 루루","opts":[["dare",2],["scorn",2]]},"a5_ami":{"star":5,"aspect":"psionic","name":"검은 비늘의 광룡 아미","opts":[["assault",4]]},"a5_sia":{"star":5,"aspect":"psionic","name":"마총의 인형사 시아","opts":[["focus",4]]},"a4_estea":{"star":4,"aspect":"strife","name":"에스테아","opts":[["vigor",2]]},"a4_yuri":{"star":4,"aspect":"strife","name":"유리","opts":[["keen",2]]},"a4_noah":{"star":4,"aspect":"strife","name":"노아","opts":[["fight",2]]},"a4_eliarnes":{"star":4,"aspect":"strife","name":"엘리아르네스","opts":[["edge",1],["assault",1]]},"a4_edes":{"star":4,"aspect":"strife","name":"에데스","opts":[["calm",2]]},"a4_goeunha":{"star":4,"aspect":"strife","name":"고은하","opts":[["wall",2]]},"a4_moyongseol":{"star":4,"aspect":"element","name":"모용설","opts":[["immune",2]]},"a4_yuhaneul":{"star":4,"aspect":"element","name":"유하늘","opts":[["dare",2]]},"a4_seodohee":{"star":4,"aspect":"element","name":"서도희","opts":[["assault",2]]},"a4_citrina":{"star":4,"aspect":"element","name":"시트리나","opts":[["extend",2]]},"a4_suu":{"star":4,"aspect":"element","name":"스우","opts":[["calm",1],["focus",1]]},"a4_alice":{"star":4,"aspect":"element","name":"앨리스","opts":[["edge",2]]},"a4_narang":{"star":4,"aspect":"nature","name":"나랑","opts":[["greed",2]]},"a4_pina":{"star":4,"aspect":"nature","name":"피나","opts":[["calm",2]]},"a4_dangnarin":{"star":4,"aspect":"nature","name":"당나린","opts":[["harmony",2]]},"a4_chloe":{"star":4,"aspect":"nature","name":"클로에","opts":[["edge",2]]},"a4_baekriyeon":{"star":4,"aspect":"nature","name":"백리연","opts":[["scorn",2]]},"a4_rozelin":{"star":4,"aspect":"holy","name":"로젤린","opts":[["awaken",2]]},"a4_cecilia":{"star":4,"aspect":"holy","name":"세실리아","opts":[["wall",2]]},"a4_luna":{"star":4,"aspect":"holy","name":"루나","opts":[["haste",2]]},"a4_ophelia":{"star":4,"aspect":"holy","name":"오필리아","opts":[["focus",1],["harmony",1]]},"a4_jupiter":{"star":4,"aspect":"holy","name":"쥬피터","opts":[["vigor",2]]},"a4_hayeon":{"star":4,"aspect":"holy","name":"하연","opts":[["keen",2]]},"a4_batty":{"star":4,"aspect":"psionic","name":"배티","opts":[["fight",2]]},"a4_ruri":{"star":4,"aspect":"psionic","name":"루리","opts":[["focus",2]]},"a4_historie":{"star":4,"aspect":"psionic","name":"히스토리에","opts":[["vigor",2]]},"a4_elise":{"star":4,"aspect":"psionic","name":"엘리제","opts":[["keen",2]]},"a4_lulu":{"star":4,"aspect":"psionic","name":"루루","opts":[["wall",1],["immune",1]]},"a4_ami":{"star":4,"aspect":"psionic","name":"아미","opts":[["haste",2]]},"a4_sia":{"star":4,"aspect":"psionic","name":"시아","opts":[["calm",2]]},"a3_goblin_grunt":{"star":3,"aspect":"strife","name":"고블린 졸개","opts":[["fight",1]]},"a3_goblin_chief":{"star":3,"aspect":"strife","name":"고블린 족장","opts":[["assault",1]]},"a3_jackal_raider":{"star":3,"aspect":"strife","name":"자칼 도적","opts":[["greed",1]]},"a3_lizard_lancer":{"star":3,"aspect":"strife","name":"도마뱀 창병","opts":[["extend",1]]},"a3_bandage_mummy":{"star":3,"aspect":"strife","name":"붕대 미라","opts":[["vigor",1]]},"a3_yeti":{"star":3,"aspect":"strife","name":"설인","opts":[["dare",1]]},"a3_lava_giant":{"star":3,"aspect":"strife","name":"용암 거인","opts":[["wall",1]]},"a3_bone_guard":{"star":3,"aspect":"strife","name":"해골 근위병","opts":[["immune",1]]},"a3_stone_brute":{"star":3,"aspect":"element","name":"돌 브루트","opts":[["wall",1]]},"a3_goblin_shaman":{"star":3,"aspect":"element","name":"고블린 주술사","opts":[["harmony",1]]},"a3_yeti_cub":{"star":3,"aspect":"element","name":"눈뭉치 꼬마 설인","opts":[["vigor",1]]},"a3_frost_wisp":{"star":3,"aspect":"element","name":"서리 정령","opts":[["calm",1]]},"a3_boss_frost_witch":{"star":3,"aspect":"element","name":"서리 마녀","opts":[["focus",1]]},"a3_lava_blob":{"star":3,"aspect":"element","name":"용암 방울","opts":[["scorn",1]]},"a3_cinder_imp":{"star":3,"aspect":"element","name":"잔불 임프","opts":[["haste",1]]},"a3_boss_fire_drake":{"star":3,"aspect":"element","name":"분화구의 화룡","opts":[["assault",1]]},"a3_horn_boar":{"star":3,"aspect":"nature","name":"뿔멧돼지","opts":[["fight",1]]},"a3_quill_hog":{"star":3,"aspect":"nature","name":"가시고슴도치","opts":[["immune",1]]},"a3_lash_bloom":{"star":3,"aspect":"nature","name":"채찍꽃","opts":[["extend",1]]},"a3_sand_scorpion":{"star":3,"aspect":"nature","name":"모래전갈","opts":[["edge",1]]},"a3_needle_cactus":{"star":3,"aspect":"nature","name":"가시선인장","opts":[["wall",1]]},"a3_snow_wolf":{"star":3,"aspect":"nature","name":"눈늑대","opts":[["haste",1]]},"a3_slide_penguin":{"star":3,"aspect":"nature","name":"미끄럼 펭귄","opts":[["awaken",1]]},"a3_twin_hound":{"star":3,"aspect":"nature","name":"쌍두 사냥개","opts":[["keen",1]]},"a3_drum_toad":{"star":3,"aspect":"holy","name":"북두꺼비","opts":[["focus",1]]},"a3_elder_treant":{"star":3,"aspect":"holy","name":"고목 수호자","opts":[["vigor",1]]},"a3_scarab":{"star":3,"aspect":"holy","name":"스카라베","opts":[["greed",1]]},"a3_boss_sphinx":{"star":3,"aspect":"holy","name":"태양의 파수꾼 세크마르","opts":[["harmony",1]]},"a3_tusk_mammoth":{"star":3,"aspect":"holy","name":"흰 어금니 맘모스","opts":[["wall",1]]},"a3_bellows_smith":{"star":3,"aspect":"holy","name":"풀무 대장장이","opts":[["fight",1]]},"a3_brand_priest":{"star":3,"aspect":"holy","name":"낙인 사제","opts":[["calm",1]]},"a3_ruin_knight":{"star":3,"aspect":"holy","name":"부러진 깃대의 기사","opts":[["dare",1]]},"a3_spore_cap":{"star":3,"aspect":"psionic","name":"포자버섯","opts":[["scorn",1]]},"a3_web_spider":{"star":3,"aspect":"psionic","name":"거미줄거미","opts":[["haste",1]]},"a3_urn_cobra":{"star":3,"aspect":"psionic","name":"항아리 코브라","opts":[["edge",1]]},"a3_mirage_caster":{"star":3,"aspect":"psionic","name":"신기루 술사","opts":[["focus",1]]},"a3_urn_mimic":{"star":3,"aspect":"psionic","name":"보물 항아리","opts":[["greed",1]]},"a3_sly_snowman":{"star":3,"aspect":"psionic","name":"눈사람","opts":[["awaken",1]]},"a3_ember_dokkaebi":{"star":3,"aspect":"psionic","name":"불씨 도깨비","opts":[["keen",1]]},"a3_watcher_eye":{"star":3,"aspect":"psionic","name":"감시의 눈","opts":[["harmony",1]]}};

// scripts/items/item_db.gdc에서 직접 추출한 37개 장비 기본 이름 테이블
const ITEM_NAMES = {"helmet":{"1":"매듭 두건","10":"이끼 지붕 투구","20":"행상의 터번","30":"파수꾼 면갑","40":"쌍뿔 투구","50":"선라이즈 헬름","60":"효월 투구","70":"크리스탈 피크","80":"황혼의 왕관","90":"후광의 날개관","99":"샛별을 인 투구"},"armor":{"1":"누빔 조끼","10":"숲지기의 껍질갑","20":"오아시스 코트","30":"판금 흉갑","40":"붉은 황야의 갑주","50":"근위대 흉갑","60":"달무리 갑옷","70":"육각 결정 흉갑","80":"제비꽃 흉갑","90":"빛날개 갑주","99":"성야의 갑주"},"gloves":{"1":"벙어리장갑","10":"숲지기 장갑","20":"모래바람 장갑","30":"무쇠 주먹","40":"바위깨기 장갑","50":"해바라기 장갑","60":"은세공 장갑","70":"수정꽃 장갑","80":"마법사의 손끝","90":"축복을 내리는 손","99":"별 줍는 장갑"},"boots":{"1":"헝겊 덧신","10":"통나무 나막신","20":"길손의 장화","30":"순찰병 장화","40":"벼랑 걷는 장화","50":"궁정 무도화","60":"달마중 신","70":"유리 구두","80":"자정의 발걸음","90":"구름 위 걸음","99":"은하를 걷는 신"},"accessory":{"1":"나무 구슬 목걸이","10":"고목의 씨앗","20":"딸랑 방울","30":"수호 고리 부적","40":"송곳니 목걸이","50":"태양 원반","60":"달 조각 목걸이","70":"고드름 펜던트","80":"보랏빛 눈물방울","90":"날개 달린 메달","99":"밤의 나침반"},"common_phys":{"1":"수련용 목검","10":"옹이 박힌 목검","20":"대상 호위검","30":"투박한 장검","40":"사냥꾼의 상아검","50":"왕궁 의장검","60":"백은검","70":"청명검","80":"자운검","90":"천익검","99":"꼬리별 검"},"common_mag":{"1":"나뭇가지 지팡이","10":"이끼 모자 지팡이","20":"신기루 지팡이","30":"쇠테 지팡이","40":"뼈발톱 지팡이","50":"청금석 마도장","60":"밤이슬 지팡이","70":"프리즘 지팡이","80":"꿈결 지팡이","90":"햇무리 지팡이","99":"성운을 품은 지팡이"},"claw":{"1":"새끼용 발톱","2":"용린 발톱","3":"화룡 갈퀴","4":"역린","5":"별을 삼킨 용조"},"orb":{"1":"마력 구슬","2":"중력 구슬","3":"달빛 마도구","4":"유성 수정구","5":"별의 핵"},"bow":{"1":"사냥 활","2":"엘프 장궁","3":"바람결 활","4":"매의 날개","5":"천공의 활"},"tamer":{"1":"도토리 피리","2":"야수 방울","3":"꿀단지 방울","4":"부엉이 피리","5":"수호곰 방울"},"staff":{"1":"견습 사제의 지팡이","2":"순례자의 성장","3":"은빛 성장","4":"성녀의 지팡이","5":"천상의 홀"},"sword":{"1":"수련 쌍검","2":"청강 쌍검","3":"설화 쌍검","4":"빙백쌍인","5":"한설신검"},"terminal":{"1":"구형 단말기","2":"연산 패드","3":"홀로 콘솔","4":"수정 회로판","5":"특이점 코어"},"dagger":{"1":"무명 비수","2":"흑철 단검","3":"월영 비수","4":"자화 단검","5":"낙화"},"axe":{"1":"나무꾼 도끼","2":"반석 대부","3":"만근 대부","4":"옥룡부","5":"태산"},"needle":{"1":"풀독 침","2":"독아침","3":"금사침","4":"자혈침","5":"독룡침"},"sniper":{"1":"낡은 사냥총","2":"야간 조준경","3":"실 감긴 총신","4":"붉은 눈의 장총","5":"낫날 마총"},"knuckle":{"1":"골목 너클","2":"강철 주먹쇠","3":"비늘 장갑","4":"용린 건틀릿","5":"최강의 주먹"},"holysword":{"1":"견습 기사의 검","2":"서약의 장검","3":"네 갈래 별","4":"공대의 방패검","5":"정오의 검"},"moonstaff":{"1":"견습의 별 지팡이","2":"초승달 고리","3":"푸른 결정의 홀","4":"겹달의 궤도","5":"별을 꿰는 창날"},"demonblade":{"1":"봉인된 마검","2":"붉은 뿔 대검","3":"공대장의 검","4":"용암 결의 송곳니","5":"일식의 칼날"},"handwrap":{"1":"연습용 붕대","2":"시합용 랩","3":"챔피언의 손","4":"곰잡이 주먹","5":"무패의 주먹"},"railcannon":{"1":"시제 포신","2":"유리 포열","3":"전자기 레일","4":"궤도 포대","5":"종말의 포성"},"spraygun":{"1":"골목 낙서 캔","2":"한밤의 래커","3":"무지개 노즐","4":"벽화의 꿈","5":"밤의 여왕"},"spiritbell":{"1":"떡갈 딸랑이","2":"새벽이슬","3":"숲의 자장가","4":"달빛 열매","5":"세계수의 종"},"warhammer":{"1":"성당 수선 망치","2":"검은 십자","3":"안식일","4":"흰 새벽","5":"무거운 짐"},"greatsword":{"1":"사슬 묶인 대검","2":"붉은 녹의 대검","3":"단두대의 칼날","4":"일식의 대검","5":"해방자"},"grimoire":{"1":"낡은 투영서","2":"비늘 장정","3":"회로 경전","4":"용언 사본","5":"무한 서고"},"havar":{"1":"실팔찌","2":"쇠고리 한 쌍","3":"맥박 고리","4":"불씨 완륜","5":"연옥의 하바르"},"changcheon":{"1":"청강","2":"뇌문검","3":"창공","4":"운뢰","5":"창천"},"catalyst":{"1":"분홍 원석","2":"연성 촉매석","3":"불씨를 품은 결정","4":"용의 심장석","5":"현자의 촉매"},"whip":{"1":"붉은 가죽끈","2":"가시덩굴 채찍","3":"혈맥","4":"박쥐 뼈마디","5":"진홍 서약"},"softsword":{"1":"버들가지","2":"청사검","3":"요대검","4":"매골검","5":"백매"},"flask":{"1":"코르크 시약병","2":"구리 테 플라스크","3":"증류 구체병","4":"불씨 심장병","5":"현자의 결정병"},"mace":{"1":"종지기 망치","2":"순례자의 철퇴","3":"은빛 날개","4":"태양 문장","5":"천상의 판결"},"scepter":{"1":"의전 지휘봉","2":"서임의 홀","3":"사자 머리 왕홀","4":"일곱 별의 왕홀","5":"새벽 왕관"}};

// 수정본_v3/catalog-v3.json 정본 캐릭터 파티 역할(dps/tank/support)
const HERO_ROLES = {"estea":"dps","ruri":"dps","chloe":"dps","narang":"dps","rozelin":"healer","moyongseol":"dps","historie":"healer","yuri":"dps","seodohee":"dps","dangnarin":"dps","baekriyeon":"dps","ophelia":"dps","citrina":"dps","cecilia":"healer","elise":"dps","noah":"dps","suu":"dps","eliarnes":"dps","yuhaneul":"dps","lulu":"dps","pina":"healer","luna":"healer","batty":"healer","edes":"dps","ami":"dps","goeunha":"dps","sia":"dps","jupiter":"healer","alice":"dps","hayeon":"dps"};

// PCK r102 원문(stat_block/skill_system/character/shot_behavior/ami_s2/chloe_s8/edes_s8) +
// 60Hz VoxelSim-Next(combat-kernel.mjs) 30명 전수 제어 탄력도(e20/e55) + 실게임 골든 평타 지분 기반 실전 공격속도 프로필
export const HERO_ATTACK_SPEED_PROFILES = Object.freeze({
  ami:        { e20: 0.437, e55: 0.426, uptimeMult: 0.94, theoreticalBase: 0.56, isMelee: true,  triggers: ['cd_by_aspd:ami_s2', 'ami_combo'], reason: '펀치!(ami_s2) 쿨타임이 공속에 직접 반비례(cd/atk_speed)하고 콤보 스택까지 연계돼 고쿨감에서도 실전 공속 효율이 전 캐릭터 최상위입니다.' },
  alice:      { e20: 0.536, e55: 0.536, uptimeMult: 0.78, theoreticalBase: 0.58, isMelee: false, triggers: ['cdr_to_mag'], reason: '쿨감이 전부 마법 공격력으로 전환(cdr=0% 고정)돼 스킬 공백기 전부 기본 공격으로 채워집니다(실게임 평타 지분 43.5%). 공속 핵심 딜러입니다.' },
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
  pina:       { e20: 0.520, e55: 0.384, uptimeMult: 0.38, theoreticalBase: 0.48, isMelee: false, triggers: ['support_role'], reason: '치유·버프 슬롯 비중이 커 본체 딜 기준 평타 비율은 높지만, 파티 전체 기여 관점에서는 쿨감·치유량·생존 스탯이 공속보다 훨씬 중요합니다.' },
  cecilia:    { e20: 0.549, e55: 0.367, uptimeMult: 0.36, theoreticalBase: 0.50, isMelee: true,  triggers: ['support_role'], reason: '근접 보조 특성상 치유·보호막 시전 및 보스 회피 다운타임이 크며, 본체 평타보다 쿨감·체력·파티 딜증 유지가 핵심이라 실전 공속 효율이 낮습니다.' },
  luna:       { e20: 0.469, e55: 0.355, uptimeMult: 0.40, theoreticalBase: 0.46, isMelee: true,  triggers: ['support_role'], reason: '공격 스킬 슬롯이 적어 본체 딜에서는 평타 비중이 크지만, 근접 보조 운용 시 치유·회피 다운타임 감쇠로 실제 공속 투자 효율은 제한적입니다.' },
  batty:      { e20: 0.352, e55: 0.208, uptimeMult: 0.50, theoreticalBase: 0.38, isMelee: false, triggers: ['support_role', 'batty_gauge'], reason: '정수·물감 게이지(batty_gauge) 수급에 평타가 일부 기여(실게임 14~23%)하지만, 보조 딜증(+44~68%) 핵심은 스킬 쿨감·가동률이라 중간 이하 효율입니다.' },
  jupiter:    { e20: 0.469, e55: 0.333, uptimeMult: 0.38, theoreticalBase: 0.44, isMelee: true,  triggers: ['support_role'], reason: '근접 성기사 보조 특성상 방어·도발·치유 시전 및 이동 손실이 크며, 쿨감·생존 스탯 대비 실전 공속 우선순위가 낮습니다.' },
  dangnarin:  { e20: 0.217, e55: 0.116, uptimeMult: 0.54, theoreticalBase: 0.28, isMelee: false, triggers: [], reason: '독 DoT 중첩과 폭발 스킬이 딜의 대부분을 차지해 평타 기여가 미미하며, 무빙·시전 점유 감쇠 후 실전 공속 효율이 하위권입니다.' },
  narang:     { e20: 0.199, e55: 0.133, uptimeMult: 0.50, theoreticalBase: 0.26, isMelee: false, triggers: ['summoner'], reason: '곰·늑대·부엉이·수호신 소환수는 고유 공격 주기를 따르며 본체 공속의 영향을 받지 않아, 본체 공속 투자 효율이 매우 낮습니다.' },
  goeunha:    { e20: 0.244, e55: 0.097, uptimeMult: 0.44, theoreticalBase: 0.28, isMelee: true,  triggers: ['swap_cdr'], reason: '교대 쿨감(swap_cdr) 패시브로 스킬을 쉴 새 없이 연쇄 시전해(실게임 평타 4.9%) 평타를 칠 틈이 거의 없으며 실전 공속 효율이 매우 낮습니다.' },
  lulu:       { e20: 0.157, e55: 0.095, uptimeMult: 0.56, theoreticalBase: 0.24, isMelee: false, triggers: ['lulu_beam_aspd'], reason: '광선 모션 일부가 공속에 연동되지만 전체 딜의 90%+가 스킬·그림자 연계에서 나오므로(실게임 평타 8.9%) 실전 공속 효율이 매우 낮습니다.' },
  estea:      { e20: 0.346, e55: 0.199, uptimeMult: 0.34, theoreticalBase: 0.30, isMelee: true,  triggers: ['u_claw_heart_optional'], reason: '일반 세팅에서는 스킬·화상 비중이 93~99%(실게임 평타 1.3~7.2%)로 공속 효율이 극히 낮습니다. 단 전용 각인 [진룡의 심장] 장착 시에만 실전 효율이 급상승합니다.' },
  eliarnes:   { e20: 0.136, e55: 0.050, uptimeMult: 0.52, theoreticalBase: 0.20, isMelee: true,  triggers: [], reason: '낙인 부여·폭발 스킬 순환이 딜의 93%+를 차지하고(실게임 평타 5.7~6.8%) 스킬 시전 점유가 높아 실전 공속 효율이 최하위권입니다.' },
  ophelia:    { e20: 0.135, e55: 0.072, uptimeMult: 0.50, theoreticalBase: 0.20, isMelee: false, triggers: ['summoner'], reason: '장군·병사 소환수는 본체 공속과 무관하며 본체도 스킬 시전 비중이 92%+라(실게임 평타 7.2%) 공속 투자 효율이 거의 없습니다.' },
  ruri:       { e20: 0.141, e55: 0.095, uptimeMult: 0.34, theoreticalBase: 0.20, isMelee: false, triggers: [], reason: '스킬 시전 모션 점유율이 56~85%에 달해 실전 대균열 평타 지분이 0~4%에 불과합니다. 공속은 사실상 최하위 스탯입니다.' },
  sia:        { e20: 0.090, e55: 0.015, uptimeMult: 0.35, theoreticalBase: 0.18, isMelee: false, triggers: ['clone_caster'], reason: '분신 연계 스킬 연사가 딜의 99%+를 차지하며 실게임 균열 평타 지분이 0.8%로 전 캐릭터 최저 수준입니다. 공속 투자 효율이 거의 0%에 가깝습니다.' },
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
  let eCdr;
  if (heroId === 'alice') {
    eCdr = base.e20;
  } else if (cdr <= 0.20) {
    eCdr = base.e20 + (0.20 - cdr) * Math.max(0, (base.e20 - base.e55) * 0.4);
  } else if (cdr <= 0.55) {
    const t = (cdr - 0.20) / 0.35;
    eCdr = base.e20 + (base.e55 - base.e20) * t;
  } else {
    const extraT = (cdr - 0.55) / 0.20;
    const floorVal = heroId === 'ami' ? base.e55 * 0.96 : base.e55 * 0.72;
    eCdr = base.e55 + (floorVal - base.e55) * extraT;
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
  if (uniques?.u_cw_flurry || uniques?.u_glove_double) {
    specialBonus += 0.025;
  }

  const realAttackSpeedWeight = clamp(eCdr * base.uptimeMult + specialBonus, 0.008, 0.52);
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

  const setIdRaw = String(raw.s ?? '');
  const setId = setIdRaw && Object.hasOwn(sets, setIdRaw) ? setIdRaw : null;
  const uniqueIdRaw = String(raw.u ?? '');
  const uniqueId = uniqueIdRaw && Object.hasOwn(uniqueEffects, uniqueIdRaw) ? uniqueIdRaw : null;

  // Seals (g/gt/ga, and grade 8: g2/gt2/ga2)
  const sealSlotCap = grade === 8 ? 2 : 1;
  const seals = [];
  if (SET_SLOTS.includes(slot)) {
    for (let si = 0; si < sealSlotCap; si += 1) {
      const sfx = si === 0 ? '' : '2';
      const bossRaw = raw['g' + sfx];
      if (!bossRaw) continue;
      const bossId = normalizeBossId(bossRaw);
      if (!Object.hasOwn(sealBonuses, bossId)) continue;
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
    gid: String(raw.i ?? ''),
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
    uniqueId,
    uniqueName: uniqueId ? uniqueEffects[uniqueId].name : null,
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

    // Rift transcendence (tr) — only active at level 99
    const trRaw = p?.tr && typeof p.tr === 'object' ? p.tr : {};
    const trLevel = level === 99 ? clamp(Math.trunc(Number(trRaw.level ?? 0)), 0, 300) : 0;
    const trAlloc = {};
    if (level === 99 && trRaw.alloc && typeof trRaw.alloc === 'object') {
      for (const statKey of Object.keys(TR_STATS)) {
        const n = clamp(Math.trunc(Number(trRaw.alloc[statKey] ?? 0)), 0, 20);
        if (n > 0) trAlloc[statKey] = n;
      }
    }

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
      tr: { level: trLevel, xp: Math.max(0, Math.trunc(Number(trRaw.xp ?? 0))), alloc: trAlloc },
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
    if (!Object.hasOwn(sealBonuses, bossId)) return null;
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

  // Materials, rift, tower, allout
  const matsRaw = metaRaw.mats && typeof metaRaw.mats === 'object' ? metaRaw.mats : {};
  const mats = {
    dust: Math.max(0, Math.trunc(Number(matsRaw.dust ?? 0))),
    crystal: Math.max(0, Math.trunc(Number(matsRaw.crystal ?? 0))),
    core: Math.max(0, Math.trunc(Number(matsRaw.core ?? 0))),
    rift_shard: Math.max(0, Math.trunc(Number(matsRaw.rift_shard ?? 0))),
  };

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

  function takeUnique(uid, grade, awaken, source = 'intrinsic') {
    const prev = uniques[uid];
    if (!prev || grade > prev.grade || (grade === prev.grade && awaken > prev.awaken)) {
      uniques[uid] = {
        grade,
        awaken,
        value: uniqueValue(uid, grade, awaken),
        name: uniqueEffects[uid]?.name ?? uid,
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
      else if (fs.stat === 'atk') {
        equipMods.push({ stat: 'phys_atk', flat: fs.value, pct: 0 });
        equipMods.push({ stat: 'mag_atk', flat: fs.value, pct: 0 });
      } else {
        equipMods.push({ stat: fs.stat, flat: fs.value, pct: 0 });
      }
    }

    // 2) Affix lines * enhAffixMult
    for (const line of it.lines) {
      const v = line.rawValue * it.enhAffixMult;
      equipMods.push({
        stat: line.stat,
        flat: line.mode === 'flat' ? v : 0,
        pct: line.mode === 'pct' ? v : 0,
      });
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
      if (seal.id && sealBonuses[seal.id]) {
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

    // 5) Set counts & intrinsic unique
    if (it.setId && sets[it.setId]) {
      setCounts[it.setId] = (setCounts[it.setId] ?? 0) + 1;
    }
    if (it.uniqueId && uniqueEffects[it.uniqueId]) {
      takeUnique(it.uniqueId, it.grade, 0, 'intrinsic');
    }
  }

  // 6) Set 2pc & Seal 2pc stat bonuses
  const setSealMods = [];
  if ((setCounts.set_dune ?? 0) >= 2) setSealMods.push({ stat: 'crit_chance', flat: 0.05, pct: 0 });
  if ((setCounts.set_elder ?? 0) >= 2) setSealMods.push({ stat: 'max_hp', flat: 0, pct: 0.08 });

  const sealSummary = {};
  const conditionalEffects = [];
  for (const [sid, cnt] of Object.entries(setCounts)) {
    if (cnt >= 4) conditionalEffects.push({ kind: 'set4', id: sid, name: sets[sid].name, description: sets[sid].p4 });
  }
  for (const [rid, tiers] of Object.entries(sealTiers)) {
    const sorted = [...tiers].sort((a, b) => b - a);
    const t2 = sorted.length >= 2 ? sorted[1] : -1;
    const t4 = sorted.length >= 4 ? sorted[3] : -1;
    sealSummary[rid] = { count: sorted.length, t2, t4 };
    const sdef = sealBonuses[rid];
    if (t2 >= 0 && sdef) {
      const val = sdef.v2[t2] * sdef.scale2;
      for (const [stat, mode] of sdef.stat2) {
        setSealMods.push({ stat, flat: mode === 'flat' ? val : 0, pct: mode === 'pct' ? val : 0 });
      }
    }
    if (t4 >= 0 && sdef) {
      conditionalEffects.push({ kind: 'seal4', id: rid, step: t4, v4: sdef.v4[t4], description: sdef.p4 });
    }
  }

  return { equipMods, setSealMods, setCounts, sealSummary, uniques, engravingFinalPct, conditionalEffects };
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

  const physAtk = physBaseWithFlat * (1 + physPct) * (1 + investBonus(investedStr));
  const magAtk = magBaseWithFlat * (1 + magPct) * (1 + investBonus(investedInt)) * (base.cdr_to_mag ? (1 + rawCdr) : 1);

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

  const defense = mod('defense', base.base_defense + vit * 1.0);
  const mres = mod('mres', base.base_mres + vit * 0.5 + itu * 0.5);
  const dmgRed = clamp(mod('dmg_red', investBonus(investedVit)), 0, clamp(base.base_dmg_red_cap, 0, 0.9)) - mod('dmg_red_shred', 0);

  const limitOut = 1 + HERO_LIMIT_STEP * clamp(limitBreak, 0, 5);
  const limitIn = 1 - HERO_LIMIT_STEP * clamp(limitBreak, 0, 5);
  const finalOut = limitOut * (1 + engravingFinalPct / 100);

  const stats = {
    phys_atk: physAtk,
    mag_atk: magAtk,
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
    hp_dmg: mod('hp_dmg', 0),
    poison_dmg: mod('poison_dmg', 0),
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
    phys_atk: { baseWithFlat: physBaseWithFlat, pct: physPct, investedPoints: investedStr },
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

/**
 * 기대 DPS 산출 모델 (30초 단기 / 120초 지속)
 * - DamageCalc.compute + StatBlock + Aspect.mult_info + 장비 고유/세트/인장 효과 기반 결정적 해석 모형
 * - 범용 무기 고유 옵션 8/8종 + 전무 고유 옵션(본체/각인) 240/240종 60Hz 실측 정본 완전 통합
 * - 이중 합산 원천 차단: 각인 기본 최종피해(5*tier+(tier+1)*awaken)는 stats.final_out에 1회만,
 *   무기 고유 옵션은 순수 메커니즘 증가율만 별도 적용한다.
 */
function evaluateExpectedDps(heroId, stats, eqEffects, options = {}) {
  const hero = HERO_MAP.get(heroId);
  const isPhysical = (hero?.attackType ?? '').includes('물리');
  const rawTarget = String(options.target ?? 'boss');
  const targetType = ['boss', 'rift', 'elite', 'normal'].includes(rawTarget) ? rawTarget : 'boss';
  const mainAtk = isPhysical ? stats.phys_atk : stats.mag_atk;

  // 기본 대상 피해 (무기 고유옵션 u_cw_giant 미적용 순수 스탯)
  const baseTargetDmg = targetType === 'rift'
    ? (0.30 * (stats.boss_dmg ?? 0) + 0.35 * (stats.elite_dmg ?? 0) + 0.35 * (stats.normal_dmg ?? 0))
    : (stats[targetType + '_dmg'] ?? 0);

  // u_boot_gale (바람 타기): 회피 후 3초 치확 +v% (평균 가동률 25%)
  const gale = eqEffects.uniques?.u_boot_gale;
  const galeCritAdd = gale ? (gale.value / 100) * 0.25 : 0;
  const effCrit = Math.min(1.0, (stats.raw_crit_chance ?? stats.crit_chance ?? 0) + galeCritAdd);
  const critFactor = 1 + effCrit * (stats.crit_mult - 1);

  const aspectFactor = 1 + stats.aspect_out;
  const ampFactor = 1 + stats.dmg_amp;
  const baseTargetFactor = 1 + baseTargetDmg;
  const finalOut = stats.final_out;

  // 무기 고유 옵션 미적용 기준 공통 직접 타격 배율 (각인 기본 최종피해 finalOut은 여기서 1회만 반영)
  const basePerHitCore = mainAtk * critFactor * baseTargetFactor * ampFactor * aspectFactor * finalOut;

  // 비무기 조건부 장비/세트/인장 배율 (방어구·장신구)
  let nonWeaponShared30 = 1.0;
  let nonWeaponShared120 = 1.0;
  let nonWeaponSkill30 = 1.0;
  let nonWeaponSkill120 = 1.0;
  let nonWeaponBasic = 1.0;

  if ((eqEffects.setCounts?.set_dune ?? 0) >= 4) {
    nonWeaponShared30 *= 1 + 0.12 * 0.35;
    nonWeaponShared120 *= 1 + 0.12 * 0.35;
  }
  const pyrion4 = eqEffects.conditionalEffects?.find(e => e.kind === 'seal4' && e.id === 'wb_pyrion');
  if (pyrion4 && pyrion4.v4?.v) {
    const pyrionUptime = targetType === 'boss' ? 0.85 : (targetType === 'elite' ? 0.60 : 0.45);
    const bonus = (pyrion4.v4.v / 100) * pyrionUptime;
    nonWeaponShared30 *= 1 + bonus;
    nonWeaponShared120 *= 1 + bonus;
  }
  if (eqEffects.uniques?.u_glove_execute) {
    const v = eqEffects.uniques.u_glove_execute.value / 100;
    nonWeaponShared30 *= 1 + v * 0.10;
    nonWeaponShared120 *= 1 + v * 0.20;
  }
  if (eqEffects.uniques?.u_helm_focus) {
    const v = eqEffects.uniques.u_helm_focus.value / 100;
    nonWeaponSkill30 *= 1 + v * 0.22;
    nonWeaponSkill120 *= 1 + v * 0.10;
  }
  if (eqEffects.uniques?.u_glove_double) {
    nonWeaponBasic *= 1 + eqEffects.uniques.u_glove_double.value / 100;
  }

  // 스킬/기본공격 회전율 (PCK r102 + 60Hz 실전 공속 감쇠 계수 반영)
  const baseSpeed = heroBases[heroId]?.base_atk_speed || 1.0;
  const speedCap = stats.speed_cap ?? (baseSpeed * ATK_SPEED_CAP_MULT);
  const rawAtkSpeed = stats.raw_atk_speed ?? stats.atk_speed;
  const rawBasicRate = stats.atk_speed / baseSpeed;
  const aspdProfile = getHeroAttackSpeedProfile(heroId, {
    cdr: stats.cdr,
    activeLoadout: options.activeLoadout ?? null,
    uniques: eqEffects.uniques,
  });
  const useTheoretical = Boolean(options._useTheoreticalAspd);
  const satBasic = rate => (useTheoretical ? rate : rate / (1 + 0.18 * Math.max(0, rate - 1)));
  const effBasicRate = satBasic(rawBasicRate);
  const effCd = 12.0 * (1 - stats.cdr);
  const skillRate30 = (1 + 30 / effCd) / (1 + 30 / 12.0);
  const skillRate120 = (1 + 120 / effCd) / (1 + 120 / 12.0);

  const wb120 = useTheoretical ? aspdProfile.theoreticalWeight : aspdProfile.realAttackSpeedWeight;
  const wb30 = clamp(wb120 * 0.82, 0.005, 0.65);
  const ws30 = 1 - wb30;
  const ws120 = 1 - wb120;

  // 무기 고유 옵션 미적용 기준선 DPS (순수 무기 고유 옵션 배율 분해의 기준점)
  const baseSkillTerm30 = ws30 * skillRate30 * nonWeaponSkill30;
  const baseBasicTerm30 = wb30 * effBasicRate * nonWeaponBasic;
  const baseCadence30 = baseSkillTerm30 + baseBasicTerm30;
  const baseSkillTerm120 = ws120 * skillRate120 * nonWeaponSkill120;
  const baseBasicTerm120 = wb120 * effBasicRate * nonWeaponBasic;
  const baseCadence120 = baseSkillTerm120 + baseBasicTerm120;

  const skillShare30 = baseCadence30 > 0 ? baseSkillTerm30 / baseCadence30 : ws30;
  const basicShare30 = baseCadence30 > 0 ? baseBasicTerm30 / baseCadence30 : wb30;
  const skillShare120 = baseCadence120 > 0 ? baseSkillTerm120 / baseCadence120 : ws120;
  const basicShare120 = baseCadence120 > 0 ? baseBasicTerm120 / baseCadence120 : wb120;

  const baseDps30 = basePerHitCore * nonWeaponShared30 * baseCadence30;
  const baseDps120 = basePerHitCore * nonWeaponShared120 * baseCadence120;

  // --------------------------------------------------------------------------
  // 무기 고유 옵션 통합 계산 (범용 8/8종 + 전무 240/240종 본체 및 각인)
  // --------------------------------------------------------------------------
  let giantAdd = 0;
  let sharedGearMult30 = nonWeaponShared30;
  let sharedGearMult120 = nonWeaponShared120;
  let skillExtra30 = nonWeaponSkill30;
  let skillExtra120 = nonWeaponSkill120;
  let basicExtra30 = nonWeaponBasic;
  let basicExtra120 = nonWeaponBasic;
  let exclMult30 = 1.0;
  let exclMult120 = 1.0;
  let commonNonGiantMult30 = 1.0;
  let commonNonGiantMult120 = 1.0;
  let partyAmp120Pct = 0;

  const activeLoadout = Array.isArray(options.activeLoadout) ? options.activeLoadout.filter(Boolean) : null;
  const hasLoadout = Boolean(activeLoadout && activeLoadout.length > 0);
  const assumedActive = !hasLoadout;
  const statContext = {
    rawCritChance: stats.raw_crit_chance ?? stats.crit_chance ?? 0.65,
    critChance: stats.crit_chance ?? 0.65,
    cdr: stats.cdr ?? 0.35,
    atkSpeed: stats.atk_speed ?? 1.5,
    speedCap,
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
          const newSpd30 = Math.min(speedCap, rawAtkSpeed + agiBase * addPct30);
          const newSpd120 = Math.min(speedCap, rawAtkSpeed + agiBase * addPct120);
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
          const trig30 = targetType === 'elite' ? 0.22 : 0.48;
          const trig120 = targetType === 'elite' ? 0.28 : 0.58;
          const skBoost30 = 0.75 * Math.min(1.0, trig30 * val);
          const skBoost120 = 0.75 * Math.min(1.0, trig120 * val);
          skillExtra30 *= 1 + skBoost30;
          skillExtra120 *= 1 + skBoost120;
          delta30Pct = skillShare30 * skBoost30 * 100;
          delta120Pct = skillShare120 * skBoost120 * 100;
          commonNonGiantMult30 *= 1 + delta30Pct / 100;
          commonNonGiantMult120 *= 1 + delta120Pct / 100;
          note = `스킬 처치 일반 스킬 쿨 −${val.toFixed(2)}초(재사용 1초, 대균열/잡몹전 유효 회전 가속)`;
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

    // Case B: 전용 무기 고유 옵션 240/240종 (본체 및 각인)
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

  const targetDmg = baseTargetDmg + giantAdd;
  const targetFactor = 1 + targetDmg;
  const perHitCore = mainAtk * critFactor * targetFactor * ampFactor * aspectFactor * finalOut;

  const cadence30 = ws30 * skillRate30 * skillExtra30 + wb30 * effBasicRate * basicExtra30;
  const cadence120 = ws120 * skillRate120 * skillExtra120 + wb120 * effBasicRate * basicExtra120;

  const dps30 = perHitCore * sharedGearMult30 * cadence30 * exclMult30;
  const dps120 = perHitCore * sharedGearMult120 * cadence120 * exclMult120;

  const uniqueMult30 = baseDps30 > 0 ? dps30 / baseDps30 : 1.0;
  const uniqueMult120 = baseDps120 > 0 ? dps120 / baseDps120 : 1.0;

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
    targetType,
    aspdProfile,
    uniqueImpact,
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
    } else if (ef.kind === 'set4') {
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
  const { stats, terms, limitOut, limitIn } = recalcStatBlock(
    heroId,
    prog,
    allModsMap,
    limitBreak,
    eqResult.engravingFinalPct,
  );
  const dpsModel = evaluateExpectedDps(heroId, stats, eqResult, {
    ...options,
    activeLoadout: options.activeLoadout ?? prog.activeLoadout ?? null,
  });

  const rawCritPct = stats.raw_crit_chance * 100;
  const effectiveCritPct = stats.crit_chance * 100;
  const wastedCritPct = Math.max(0, rawCritPct - 100);
  const isPhysical = (hero.attackType ?? '').includes('물리');

  // 공격 속도 상한 상태 (StatBlock.recalc: atk_speed = min(base_atk_speed * 3.0, baseWithAgi * (1 + pct)))
  const baseAtkSpeed = heroBases[heroId]?.base_atk_speed || 1.0;
  const aspdBaseWithAgi = terms.atk_speed?.baseWithFlat ?? baseAtkSpeed;
  const aspdCurPct = terms.atk_speed?.pct ?? 0;
  const capAtkSpeed = stats.speed_cap;
  const rawAtkSpeed = stats.raw_atk_speed;
  const effectiveAtkSpeed = stats.atk_speed;
  const aspdHeadroom = Math.max(0, capAtkSpeed - rawAtkSpeed);
  // 추가 공속 %p 여유분: baseWithAgi * (1 + curPct + addPct) = cap => addPct = cap/baseWithAgi - (1 + curPct)
  const aspdHeadroomPct = aspdBaseWithAgi > 0
    ? Math.max(0, (capAtkSpeed / aspdBaseWithAgi - (1 + aspdCurPct)) * 100)
    : 0;
  const aspdWasted = Math.max(0, rawAtkSpeed - capAtkSpeed);
  const aspdWastedPct = aspdBaseWithAgi > 0
    ? Math.max(0, ((1 + aspdCurPct) - capAtkSpeed / aspdBaseWithAgi) * 100)
    : 0;
  const atkSpeedStatus = {
    baseAtkSpeed: Math.round(baseAtkSpeed * 1000) / 1000,
    rawAtkSpeed: Math.round(rawAtkSpeed * 1000) / 1000,
    effectiveAtkSpeed: Math.round(effectiveAtkSpeed * 1000) / 1000,
    capAtkSpeed: Math.round(capAtkSpeed * 1000) / 1000,
    capMult: Math.round((capAtkSpeed / baseAtkSpeed) * 100) / 100,
    currentBonusPct: Math.round(aspdCurPct * 1000) / 10,
    headroom: Math.round(aspdHeadroom * 1000) / 1000,
    headroomPct: Math.round(aspdHeadroomPct * 100) / 100,
    capped: rawAtkSpeed >= capAtkSpeed - 1e-6,
    overcapped: aspdWasted > 1e-6,
    wastedAtkSpeed: Math.round(aspdWasted * 1000) / 1000,
    wastedPct: Math.round(aspdWastedPct * 100) / 100,
  };

  // 공식 spec-conversion.mjs / equipment-swap.mjs 호환 입력 객체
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
    allocated: { ...prog.alloc },
    otherModifiers,
    equipped: conversionEquipped,
    // 성장 메뉴 표시 단위 스탯 (spec-conversion.mjs statFields 호환)
    displayStats: {
      physicalAttack: Math.round(stats.phys_atk * 10) / 10,
      magicalAttack: Math.round(stats.mag_atk * 10) / 10,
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
      mainAtkStat: isPhysical ? 'phys_atk' : 'mag_atk',
      partyRole: HERO_ROLES[hero.id] ?? 'dps',
      isSupport: (HERO_ROLES[hero.id] ?? 'dps') === 'healer' || (HERO_ROLES[hero.id] ?? 'dps') === 'support',
      owned: Boolean(prog.owned),
      level: prog.level,
      trLevel: prog.tr?.level ?? 0,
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

  const maxAtkPctBase = getAffixRange(mainPctAffix, 99)[1];     // 0.25
  const maxAtkFlatBase = getAffixRange(mainFlatAffix, 99)[1];   // 545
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

  let atkSpeedWarning = null;
  if (aspdSt.overcapped) {
    atkSpeedWarning = `공격 속도가 상한(${aspdSt.capAtkSpeed.toFixed(2)}x, 기본의 ${aspdSt.capMult.toFixed(1)}배)을 초과했습니다 (원본 ${aspdSt.rawAtkSpeed.toFixed(2)}x, 초과 ${aspdSt.wastedPct.toFixed(1)}%p 손실). 추가 공속 효율은 0%입니다.`;
  } else if (aspdSt.capped) {
    atkSpeedWarning = `공격 속도가 상한(${aspdSt.capAtkSpeed.toFixed(2)}x, 기본의 ${aspdSt.capMult.toFixed(1)}배)에 도달했습니다. 추가 공속 옵션은 효율이 0%입니다.`;
  } else if (aspdWastedOnMax15 > 0.05) {
    atkSpeedWarning = `공속 상한(${aspdSt.capAtkSpeed.toFixed(2)}x)까지 여유분이 +${aspdSt.headroomPct.toFixed(1)}%p뿐이라 99제 +15강 1줄(+28.75%p) 추가 시 ${aspdWastedOnMax15.toFixed(1)}%p가 상한 초과로 손실됩니다.`;
  }

  const definitions = [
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
      currentDisplay: `${aspdSt.effectiveAtkSpeed.toFixed(2)}x / ${aspdSt.capAtkSpeed.toFixed(2)}x` + (aspdSt.overcapped ? ` (원본 ${aspdSt.rawAtkSpeed.toFixed(2)}x)` : ''),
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
      const ratio = (atkPctUnit / r.unit.delta120Pct) * (r.key === 'attackFlat' ? 100 : 1);
      equivalency[r.key] = {
        perAttackPct1: Math.round(ratio * 100) / 100,
        text: r.key === 'attackFlat' ? `고정공 +${Math.round(ratio)}` : `${r.shortLabel} +${ratio.toFixed(2)}%p`,
      };
    } else {
      equivalency[r.key] = { perAttackPct1: null, text: '상한 도달 (환산 불가)' };
    }
  }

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

function buildSimulatedItem(baseItem, { enhancement, lines, seals, rfLine, rfCount }) {
  const enh = clamp(enhancement, 0, ENH_MAX);
  const enhFixedMult = 1 + ENH_FIXED_STEP * enh;
  const enhAffixMult = 1 + ENH_AFFIX_STEP * Math.floor(enh / 5);
  const nextLines = lines.map((l, idx) => ({
    ...l,
    index: idx,
    effectiveValue: l.rawValue * enhAffixMult,
    displayRaw: toDisplayAmount(l.affixId, l.rawValue),
    displayEffective: toDisplayAmount(l.affixId, l.rawValue * enhAffixMult),
    effectiveMin: l.min * enhAffixMult,
    effectiveMax: l.max * enhAffixMult,
  }));
  const fixedStats = computeFixedStats(baseItem.baseId, baseItem.grade, baseItem.itemLevel, enh);
  const next = {
    ...baseItem,
    enhancement: enh,
    enhFixedMult,
    enhAffixMult,
    fixedStats,
    lines: nextLines,
    seals: seals ?? baseItem.seals,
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
function getRelevantDpsAffixSet(hero) {
  const isPhysical = (hero.attackType ?? '').includes('물리');
  const set = new Set([
    isPhysical ? 'phys_pct' : 'mag_pct',
    isPhysical ? 'phys_flat' : 'mag_flat',
    'crit_chance',
    'crit_dmg',
    'boss_dmg',
    'atk_speed',
    'cdr',
    `asp_dmg_${hero.aspect}`,
    'asp_dmg_all',
    isPhysical ? 'str' : 'int',
    'luk',
    'itu',
    ...(isPhysical ? ['agi'] : []),
  ]);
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

  const evalOpts = {
    ...options,
    activeLoadout: options.activeLoadout ?? prog.activeLoadout ?? null,
  };
  const baseline = computeHeroActualStats(parsedSave, heroId, evalOpts);
  const baseDps30 = baseline.dpsModel.dps30;
  const baseDps120 = baseline.dpsModel.dps120;
  const forgeDiscount = parsedSave.meta?.nodeEffects?.forge_gold ?? 0;
  const dpsAffixSet = getRelevantDpsAffixSet(hero);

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
    const delta30Pct = baseDps30 > 0 ? ((dps.dps30 - baseDps30) / baseDps30) * 100 : 0;
    const delta120Pct = baseDps120 > 0 ? ((dps.dps120 - baseDps120) / baseDps120) * 100 : 0;
    return {
      dps30: dps.dps30,
      dps120: dps.dps120,
      delta30Pct: Math.round(delta30Pct * 100) / 100,
      delta120Pct: Math.round(delta120Pct * 100) / 100,
      stats,
      uniqueImpact: dps.uniqueImpact,
    };
  }

  const poolItems = [...(parsedSave.inventory ?? []), ...(parsedSave.stash ?? [])];
  let scannedCount = 0;
  let eligibleCount = 0;
  let blockedByLevelCount = 0;

  const bySlot = Object.fromEntries(slots.map(s => [s, []]));

  for (const item of poolItems) {
    if (!item || item.isUseal) continue;
    scannedCount += 1;
    if (!isBaseUsableByHero(item.baseId, heroId)) continue;
    if (!ignoreLevelCap && prog.level < item.itemLevel) {
      blockedByLevelCount += 1;
      continue;
    }
    eligibleCount += 1;

    const slot = item.slot;
    const currentEquipped = baseline.equipped[slot];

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
    const enhOnlyItem = buildSimulatedItem(item, {
      enhancement: Math.max(item.enhancement, targetEnh),
      lines: item.lines,
      seals: simSeals,
    });
    let bestReforgeEval = evalWithCandidate(slot, enhOnlyItem);
    let bestReforgeItem = enhOnlyItem;
    let bestReforgePlan = null;

    if (item.lines.length > 0) {
      // rfLine >= 0이면 오직 그 줄만 재련 가능! (forge.gd:272)
      const allowedLineIndices = item.rfLine >= 0
        ? [item.rfLine]
        : item.lines.map((_, idx) => idx);

      for (const lineIdx of allowedLineIndices) {
        const otherIds = item.lines.filter((_, i) => i !== lineIdx).map(l => l.affixId);
        const legalPool = getLegalReforgeAffixes(slot, otherIds);
        // 기존 옵션 그대로 수치만 최고치로 뽑는 경우도 재련 후보에 포함
        const candidates = legalPool.filter(aid => dpsAffixSet.has(aid));
        if (dpsAffixSet.has(item.lines[lineIdx].affixId) && !candidates.includes(item.lines[lineIdx].affixId)) {
          candidates.push(item.lines[lineIdx].affixId);
        }

        for (const targetAffixId of candidates) {
          const newLine = makeLineFromAffix(targetAffixId, item.itemLevel, rollFactor, true);
          const nextLines = item.lines.map((l, i) => (i === lineIdx ? newLine : l));
          const simItem = buildSimulatedItem(item, {
            enhancement: Math.max(item.enhancement, targetEnh),
            lines: nextLines,
            seals: simSeals,
            rfLine: lineIdx,
            rfCount: item.rfCount + 1,
          });
          const ev = evalWithCandidate(slot, simItem);
          const better = ev[sortBy] > bestReforgeEval[sortBy] + 1e-6
            || (Math.abs(ev[sortBy] - bestReforgeEval[sortBy]) <= 1e-6 && ev.delta30Pct > bestReforgeEval.delta30Pct);
          if (better) {
            bestReforgeEval = ev;
            bestReforgeItem = simItem;
            bestReforgePlan = {
              lineIndex: lineIdx,
              lockedExistingReforgeLine: item.rfLine >= 0,
              fromAffixId: item.lines[lineIdx].affixId,
              fromText: formatLineBrief(item.lines[lineIdx].affixId, item.lines[lineIdx].rawValue, item.enhAffixMult),
              toAffixId: targetAffixId,
              toName: itemAffixes[targetAffixId].name,
              toRawValue: newLine.rawValue,
              toEffectiveValue: newLine.rawValue * simItem.enhAffixMult,
              toText: formatLineBrief(targetAffixId, newLine.rawValue, simItem.enhAffixMult),
            };
          }
        }
      }
    }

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
      uniqueImpact,
      asIs: {
        delta30Pct: asIsEval.delta30Pct,
        delta120Pct: asIsEval.delta120Pct,
        dps30: Math.round(asIsEval.dps30 * 10) / 10,
        dps120: Math.round(asIsEval.dps120 * 10) / 10,
        isUpgrade: asIsEval.delta120Pct > 0.01,
        uniqueImpact: asIsUniqueImpact,
      },
      enhancedAndReforged: {
        targetEnhancement: bestReforgeItem.enhancement,
        delta30Pct: bestReforgeEval.delta30Pct,
        delta120Pct: bestReforgeEval.delta120Pct,
        dps30: Math.round(bestReforgeEval.dps30 * 10) / 10,
        dps120: Math.round(bestReforgeEval.dps120 * 10) / 10,
        isUpgrade: bestReforgeEval.delta120Pct > 0.01,
        recommendedReforge: bestReforgePlan,
        transferredSeals,
        simulatedItem: bestReforgeItem,
        uniqueImpact,
      },
      maxPotential: {
        delta30Pct: maxPotentialEval.delta30Pct,
        delta120Pct: maxPotentialEval.delta120Pct,
        resetLineCount,
        isUpgrade: maxPotentialEval.delta120Pct > 0.01,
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
        maxPotentialCandidate: maxPotentialItem.conversionItem,
      },
    };

    bySlot[slot].push(record);
  }

  for (const slot of slots) {
    bySlot[slot].sort((a, b) => {
      const diff = b.enhancedAndReforged[sortBy] - a.enhancedAndReforged[sortBy];
      if (Math.abs(diff) > 1e-6) return diff;
      return b.asIs[sortBy] - a.asIs[sortBy];
    });
  }

  const allUpgrades = slots
    .flatMap(slot => bySlot[slot])
    .filter(r => r.enhancedAndReforged.isUpgrade || r.asIs.isUpgrade || r.maxPotential.isUpgrade)
    .sort((a, b) => {
      const diff = b.enhancedAndReforged[sortBy] - a.enhancedAndReforged[sortBy];
      if (Math.abs(diff) > 1e-6) return diff;
      return b.maxPotential[sortBy] - a.maxPotential[sortBy];
    });

  return {
    hero: baseline.hero,
    baseline: {
      dps30: Math.round(baseDps30 * 10) / 10,
      dps120: Math.round(baseDps120 * 10) / 10,
      equipped: baseline.equipped,
    },
    rules: {
      targetEnhancement: targetEnh,
      rollFactor,
      transferSeals,
      includeReset,
      ignoreLevelCap,
    },
    scannedCount,
    eligibleCount,
    blockedByLevelCount,
    upgradeCount: allUpgrades.length,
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
  const dpsAffixSet = getRelevantDpsAffixSet(hero);
  const isSupport = (HERO_ROLES[hero.id] ?? 'dps') === 'healer' || (HERO_ROLES[hero.id] ?? 'dps') === 'support';
  // 보조 캐릭터는 생존/치유/쿨감 관련 옵션도 파티 기여에 영향
  const candidateAffixSet = new Set(dpsAffixSet);
  if (isSupport) {
    candidateAffixSet.add('cdr');
    candidateAffixSet.add('heal_power');
    candidateAffixSet.add('hp_pct');
  }
  const evalOpts = {
    ...options,
    activeLoadout: options.activeLoadout ?? prog.activeLoadout ?? null,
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
    let bestItem = enhOnlyItem;
    let bestEval = evalLoadout({ ...baseEquippedMap, [slot]: enhOnlyItem });
    let bestScore = scoreFn(bestEval);
    let bestReforgePlan = null;

    if (rawItem.lines.length > 0) {
      const allowedLineIndices = rawItem.rfLine >= 0
        ? [rawItem.rfLine]
        : rawItem.lines.map((_, idx) => idx);

      for (const lineIdx of allowedLineIndices) {
        const otherIds = rawItem.lines.filter((_, i) => i !== lineIdx).map(l => l.affixId);
        const legalPool = getLegalReforgeAffixes(slot, otherIds);
        const candidates = legalPool.filter(aid => candidateAffixSet.has(aid));
        if (candidateAffixSet.has(rawItem.lines[lineIdx].affixId) && !candidates.includes(rawItem.lines[lineIdx].affixId)) {
          candidates.push(rawItem.lines[lineIdx].affixId);
        }

        for (const targetAffixId of candidates) {
          const newLine = makeLineFromAffix(targetAffixId, rawItem.itemLevel, rollFactor, true);
          const nextLines = rawItem.lines.map((l, i) => (i === lineIdx ? newLine : l));
          const simItem = buildSimulatedItem(rawItem, {
            enhancement: enhTarget,
            lines: nextLines,
            seals: simSeals,
            rfLine: lineIdx,
            rfCount: rawItem.rfCount + 1,
          });
          const ev = evalLoadout({ ...baseEquippedMap, [slot]: simItem });
          const sc = scoreFn(ev);
          if (sc > bestScore + 1e-6) {
            bestScore = sc;
            bestEval = ev;
            bestItem = simItem;
            bestReforgePlan = {
              lineIndex: lineIdx,
              lockedExistingReforgeLine: rawItem.rfLine >= 0,
              fromAffixId: rawItem.lines[lineIdx].affixId,
              fromText: formatLineBrief(rawItem.lines[lineIdx].affixId, rawItem.lines[lineIdx].rawValue, rawItem.enhAffixMult),
              toAffixId: targetAffixId,
              toName: itemAffixes[targetAffixId].name,
              toRawValue: newLine.rawValue,
              toEffectiveValue: newLine.rawValue * simItem.enhAffixMult,
              toText: formatLineBrief(targetAffixId, newLine.rawValue, simItem.enhAffixMult),
            };
          }
        }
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
    if (transferredSeals) workSteps.push('장착 중인 인장 이전');

    return {
      simulatedItem: bestItem,
      evalResult: bestEval,
      score: bestScore,
      recommendedReforge: bestReforgePlan,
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
