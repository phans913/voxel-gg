/**
 * 복셀피아(소숏농 RPG) OBT v1.14.0 (release 109 / P101~P109 · 전무 1옵션 단일 본체 기준)
 * 브라우저 전용(무서버) 파티 환산컷 엔진:
 *   1) 대균열 단수별 몹 HP·ATK 배수 & 전설/불멸/초월/신화/신화(改) 드랍 확률·보상 스케일링 (`getRiftFloorScaling`)
 *   2) 대균열 4인 조합 여유컷(2~3분 내, ≤180s) · 최소컷(4~5분 내, 240~300s) · 추천 사냥(파밍) 단수 엔진 (`evaluateRiftPartyCut`)
 *   3) 월드 보스 6인 조합 5대 보스 × Step 0~7 환산컷 엔진 (`evaluateWorldBoss6PartyCut`)
 *
 * 근거 원문 (Voxelpia_OBT_v1.11.1_r101/client/releases/106-ea9c877f5a3d42769346c8e18ca6eb99):
 * - scripts/run/rift_manager.gdc, scripts/run/rift_gen.gdc, scripts/run/tower_gen.gdc
 * - scripts/items/loot.gdc, scripts/items/item_db.gdc
 * - scripts/enemy/enemy.gdc, scripts/stage/stage_manager.gdc, scripts/core/game_state.gdc
 * - scripts/raid/wb_const.gdc, scripts/raid/wb_tier.gdc, scripts/raid/wb_boss.gdc, scripts/raid/raid_def.gdc
 * - scripts/combat/aspect.gdc, scripts/combat/damage_calc.gdc, scripts/progression/skill_tree_slot.gdc
 *
 * 교차 캘리브레이션 근거:
 * - 60Hz VoxelSim-Next (`07_고속시뮬_r101_v2`): 대균열 100단 35인(보조 1+ 31,885편성), 월드 보스 196개 딜러×보조 페어
 * - 실게임 `save.json` 라이브 클리어 기록 교차 검증 (대균열 24단, 월드 보스 아우렐/바르곤 Step 0~2)
 */

import { heroes } from './obt-catalog.mjs';
import { heroBases, itemAffixes, uniqueEffects, sets } from './obt-equipment.mjs';
import { EXCLUSIVE_WEAPON_UNIQUE_IMPACTS, computeExclusiveUniqueImpact } from './weapon-unique-impacts.mjs';
import {
  computeHeroActualStats,
  getHeroAttackSpeedProfile,
  getHybridAttackWeights,
  isBaseUsableByHero,
  isWeaponMatchingHeroAttackType,
  computeNonWeaponGearMultipliers,
  computePartyArmorAmpCap,
  getHeroArmorCombatProfile,
  getArmorFamilyForUnique,
  getArmorUniqueForFamilySlot,
  getArmorUniqueValues,
  optimizeHeroArmorEnchant,
  ARMOR_SET_SLOTS,
  ARMOR_SET_STEPS,
  ARMOR_SET_IDS,
  ARMOR_SCROLL_PRICE,
  ARMOR_PARTY_LIMIT,
  ARMOR_SET_MIN_GRADE,
  ARMOR_SCROLL_MIN_GRADE,
  createHeroFastEvaluator,
  buildSimulatedItem,
  getLegalWeaponUniquePool,
  optimizeHeroStatAllocation,
  trXpNeedFor,
  trLevelsGainedFromXp,
  TR_TIERS,
  TR_CONSTANTS,
  LIFESTEAL_AFFIX_ID,
  LIFESTEAL_ELIGIBLE_SLOTS,
  countItemLifestealLines,
  countLoadoutLifestealLines,
} from './save-sync-engine.mjs';

export { optimizeHeroStatAllocation, optimizeHeroArmorEnchant };

const EQUIP_SLOTS = Object.freeze(['weapon', 'helmet', 'armor', 'gloves', 'boots', 'accessory']);

export const PARTY_CONV_VERSION = '1.7.0-r111';

// ============================================================================
// 1. PCK r102 원문 상수 (대균열 · 드랍 · 적 곡선 · 월드 보스)
// ============================================================================

export const RIFT_CONSTANTS = Object.freeze({
  LIMIT_SEC: 300.0,               // rift_manager.gdc:9
  BOSS_AT_SEC: 180.0,             // rift_manager.gdc:8
  INTERVAL_SEC: 6.0,              // rift_manager.gdc:10
  PACK_BASE: 12.0,                // rift_manager.gdc:12
  REFILL_RATIO: 0.25,             // rift_manager.gdc:14
  TOTAL_PACKS: 30,                // rift_manager.gdc:16
  REVIVE_PENALTY_SEC: 10.0,       // rift_manager.gdc:17
  PACK_TELEGRAPH_SEC: 0.6,        // rift_manager.gdc:125
  PACK_SIZE_4P: 24,               // round(12 * TowerGen.party_mult(4)=2.0)
  TOTAL_MOBS_4P: 720,             // 30 * 24 (rift_gen.gdc:112 REF_MOBS)
  HP_GROWTH_OVER16: 1.07,         // rift_gen.gdc:35
  ATK_GROWTH_OVER16: 1.035,       // rift_gen.gdc:35
  GRADE_MULT_CAP_FLOOR: 100,      // loot.gdc:57
  GRADE_MULT_CAP: 3.0,            // loot.gdc:57 (1 + 2*sqrt(84/84))
  SHARD_START_FLOOR: 16,          // rift_gen.gdc:44
  SHARD_CAP_FLOOR: 40,            // rift_gen.gdc:15
  SHARD_START_CHANCE: 0.20,       // rift_gen.gdc:13
  SHARD_CAP_CHANCE: 0.35,         // rift_gen.gdc:14
  ELITE_HP_MULT: 2.4,             // game_state.gdc:781 ELITE_BASE.x
  ELITE_ATK_MULT: 1.4,            // game_state.gdc:781 ELITE_BASE.y
  GAP_FREE: 5,                    // game_state.gdc:731
  GAP_RED_PER_LV: 0.07,           // game_state.gdc:737
  GAP_RED_CAP: 0.90,              // game_state.gdc:738
  RUN_OVERHEAD_SEC: 15.0,         // 결과 정산·재입장·초반 진입 평균 오버헤드
  MIN_SPAWN_PACING_SEC: 30.0,     // 30팩 × 0.6s 텔레그래프(18s) + 팩 이동/탄속 + 보스 소환·처치 물리 최소 시간
  COMFORT_IDEAL_MIN_SEC: 120.0,   // 여유컷 권장 2~3분 하한
  COMFORT_MAX_SEC: 180.0,         // 여유컷 상한 (3분 이내)
  MIN_CUT_MIN_SEC: 240.0,         // 최소컷 구간 시작 (4분 초과)
  MIN_CUT_MAX_SEC: 300.0,         // 최소컷 한계 (5분 이내)
  RIFT100_ANCHOR_TOTAL_HP: 10.25e9, // 60Hz VoxelSim-Next 대균열 100단 실측 총 유효 피해량(9.936B + 보호막/분열체)
  RIFT100_BOSS_HP: 2974893842.47, // rift_boots(base 22,500) × curve_hp(99) × 1.07^84
});

// rift_gen.gdc:5
const RIFT_EARLY_LEVELS = [70, 72, 75, 77, 79, 80, 82, 85, 87, 89, 90, 92, 94, 96, 98];

// rift_gen.gdc:106-118
const RIFT_GOLD_REF = 47100.0;
const RIFT_GOLD_CURVE = [[10, 1.0], [15, 1.3], [30, 2.0], [50, 2.5], [70, 3.0], [80, 3.5], [90, 4.0], [100, 5.0]];
const RIFT_KIND_THREAT = { 3: 2.0163, 4: 2.0014, 5: 1.9828 };
const RIFT_OLD_CHEST_1 = 1875.0;
const RIFT_OLD_CHEST_STEP = 56.25;

// enemy.gdc:205-211
const ENEMY_CURVE_LV = [1, 10, 20, 30, 40, 50, 60, 70, 80, 90, 99];
const ENEMY_CURVE_HP = [665.0, 1160.0, 1800.0, 2730.0, 3820.0, 5430.0, 7320.0, 10630.0, 14210.0, 20460.0, 26990.0];
const ENEMY_CURVE_HIT = [36.0, 55.0, 78.0, 104.0, 133.0, 167.0, 207.0, 255.0, 314.0, 379.0, 450.0];
const ENEMY_CURVE_DEF = [19.0, 35.0, 53.0, 71.0, 88.0, 106.0, 124.0, 141.0, 159.0, 176.0, 192.0];
const ENEMY_REF_HP = 60.0;
const ENEMY_REF_ATK = 18.0;
const ENEMY_REF_DEF = 8.0;

// item_db.gdc:35-36 & loot.gdc:9-49
const DROP_TABLE_RIFT_BASE = [69.48, 20.0, 8.0, 2.0, 0.4, 0.1, 0.02, 0.005];
const DROP_KIND_MULT = [1.0, 1.2, 2.0, 4.0]; // NORMAL, ELITE, BOSS, RAID
const AVG_NORMAL_DROP_CHANCE = 0.008;        // Loot.DROP_CHANCE {1:0.005, 2:0.008, 3:0.014}, avg threat=2.0
const ELITE_DROP_CHANCE = 0.06;              // Loot.ELITE_CHANCE
const BOSS_KILL_EXPECTED_DROPS = 0.2 * 2;    // Loot.BOSS_CHANCE * 2
const RIFT_CLEAR_CHEST_DROPS = 2;            // RiftManager._chest_rewards()

// aspect.gdc:16-33 (월드 보스/대균열 상성 배율: 약점 1.3x / 강점 0.7x — 총력전 1.5x/0.5x와 다름!)
const ASPECT_NAMES = Object.freeze({
  strife: '투쟁',
  element: '원소',
  nature: '자연',
  holy: '신성',
  psionic: '이능',
});
export const WB_WEAK_MULT = 1.3;
export const WB_STRONG_MULT = 0.7;
export const WB_TIME_LIMIT_SEC = 600.0;      // wb_const.gdc:64
export const WB_COMFORT_TIME_SEC = 360.0;    // 여유컷: 6분 이내 안정 클리어 (시간 40% 여유)
export const WB_RAID_SIZE = 6;               // game_state.gdc:162
// wb_boss.gdc 실전 가동률: 60초당 광역 포효 3초 스턴(-5%) + 30마리 그림자 쫄 광역 정리(~4.2초, -7%) = 0.88 (실게임 라이브 클리어 2~5% 오차)
const WB_REAL_UPTIME_FACTOR = 0.88;
const WB_OPENING_OVERHEAD_SEC = 6.0;

// wb_const.gdc:9-31
export const WORLD_BOSS_DEFS = Object.freeze([
  { id: 'wb_vargon', name: '이능의 초월자 바르곤', shortName: '바르곤', ownAspect: 'psionic', strongAspects: ['nature', 'holy'], weakAspects: ['strife', 'element'] },
  { id: 'wb_zephyr', name: '자연의 초월자 제피르', shortName: '제피르', ownAspect: 'nature',  strongAspects: ['holy', 'strife'], weakAspects: ['element', 'psionic'] },
  { id: 'wb_aurel',  name: '신성의 초월자 아우렐', shortName: '아우렐', ownAspect: 'holy',    strongAspects: ['strife', 'element'], weakAspects: ['psionic', 'nature'] },
  { id: 'wb_valkar', name: '투쟁의 초월자 발카르', shortName: '발카르', ownAspect: 'strife',  strongAspects: ['element', 'psionic'], weakAspects: ['nature', 'holy'] },
  { id: 'wb_pyrion', name: '원소의 초월자 피리온', shortName: '피리온', ownAspect: 'element', strongAspects: ['psionic', 'nature'], weakAspects: ['holy', 'strife'] },
]);
const WORLD_BOSS_MAP = new Map(WORLD_BOSS_DEFS.map(b => [b.id, b]));

// raid_def.gdc:41-60 & wb_const.gdc:41-51 & wb_tier.gdc:19-66
const RAID_DPS_LV = [10, 20, 30, 40, 50, 60];
const RAID_DPS_TBL = [8385.0, 18600.0, 35500.0, 51700.0, 102100.0, 180400.0];
const WB_STEP_NAMES = ['일반', '어려움', '악몽', '일반', '어려움', '악몽', '지옥', '불가능'];
const WB_CALM_LEVELS = [30, 50, 70];
const WB_RIFT_STAGES = [0, 0, 0, 16, 40, 70, 90, 100];
const WB_SEAL_AFFIX_TIERS = [1, 2, 2, 3, 3, 4, 4, 5];
const WB_CALM_TUNE = [[1.0, 1.0], [1.05, 1.0], [1.1, 1.05]];
const WB_DISTORT_BOSS_HP = { 5: 10_000_000_000, 6: 25_000_000_000, 7: 55_000_000_000 };
const WB_DISTORT_ADD_HP = [500_000, 3_000_000, 7_000_000, 15_000_000, 30_000_000];
const WB_BOSS_BASE_HP = 850_000.0;
const WB_BOSS_BASE_DEF = 60.0;
const WB_BOSS_BASE_MRES = 45.0; // r104 wb_boss.rift_armor(lv): def=60*curve_def(lv), mres=45+0.75*(def-60)

function raidPartyDpsCurve(lv) {
  if (lv <= RAID_DPS_LV[0]) return RAID_DPS_TBL[0] * lv / RAID_DPS_LV[0];
  for (let i = 1; i < RAID_DPS_LV.length; i += 1) {
    if (lv <= RAID_DPS_LV[i]) {
      const t = (lv - RAID_DPS_LV[i - 1]) / (RAID_DPS_LV[i] - RAID_DPS_LV[i - 1]);
      return RAID_DPS_TBL[i - 1] + (RAID_DPS_TBL[i] - RAID_DPS_TBL[i - 1]) * t;
    }
  }
  const n = RAID_DPS_LV.length;
  return RAID_DPS_TBL[n - 1] * ((RAID_DPS_TBL[n - 1] / RAID_DPS_TBL[n - 2]) ** ((lv - RAID_DPS_LV[n - 1]) / (RAID_DPS_LV[n - 1] - RAID_DPS_LV[n - 2])));
}

export const WORLD_BOSS_STEPS = Object.freeze(
  Array.from({ length: 8 }, (_, step) => {
    const isDistorted = step >= 3;
    const tierName = isDistorted ? '왜곡' : '평온';
    const stepName = WB_STEP_NAMES[step];
    const level = isDistorted ? 99 : WB_CALM_LEVELS[step];
    const riftStage = WB_RIFT_STAGES[step];
    const lvFactor = 1.0 + 0.14 * Math.max(0, level - 1);
    const tunePair = isDistorted ? [1.1, 1.05] : WB_CALM_TUNE[step];
    const over16 = Math.max(0, riftStage - 16);
    const riftHpM = isDistorted ? (1.07 ** over16) : 1.0;
    const riftAtkM = isDistorted ? (1.035 ** over16) : 1.0;
    let maxHp;
    if (WB_DISTORT_BOSS_HP[step]) {
      maxHp = WB_DISTORT_BOSS_HP[step];
    } else {
      const lvHpRatio = lvFactor / (1.0 + 0.14 * 29);
      const dpsHp = (raidPartyDpsCurve(level) / raidPartyDpsCurve(30)) / lvHpRatio;
      const hpMult = dpsHp * 2.5 * tunePair[0] * riftHpM;
      maxHp = Math.round(WB_BOSS_BASE_HP * lvFactor * hpMult);
    }
    const addHp = isDistorted
      ? WB_DISTORT_ADD_HP[step - 3]
      : Math.round(1500.0 * lvFactor * tunePair[0]);
    const atkMult = Number((tunePair[1] * riftAtkM).toFixed(4));
    const defense = Number((WB_BOSS_BASE_DEF * enemyCurveDef(level)).toFixed(2));
    const mres = Number((WB_BOSS_BASE_MRES + 0.75 * (defense - WB_BOSS_BASE_DEF)).toFixed(2));
    return Object.freeze({
      step,
      tierName,
      stepName,
      label: `${tierName} / ${stepName}`,
      isDistorted,
      level,
      riftStage,
      sealAffixTier: WB_SEAL_AFFIX_TIERS[step],
      maxHp,
      addHp,
      atkMult,
      defense,
      mres,
      timeLimitSec: WB_TIME_LIMIT_SEC,
      requiredDps600s: Math.round(maxHp / (WB_TIME_LIMIT_SEC - WB_OPENING_OVERHEAD_SEC)),
      comfortRequiredDps360s: Math.round(maxHp / (WB_COMFORT_TIME_SEC - WB_OPENING_OVERHEAD_SEC)),
    });
  }),
);

// ============================================================================
// 2. 40명 정본 60Hz VoxelSim-Next 기준 벤치마크 테이블 (r111 · 전무 1옵션 단일 본체 기준)
//    - riftMargDps: 대균열 100단 54,560개 편성(r111 · 보조 1+ · 몹 몰이 1+ · 생흡 10% · 클리어 2,190편성) OLS 한계 기여 DPS (Top100 MAPE 14.77%)
//    - riftRawDps / riftAmpPct / riftSustain: 07_고속시뮬_r101_v2/export-1eng/heroes-summary.json
//    - wbDps / wbAmpPct: 07_고속시뮬_r101_v2/export-1eng/boss-rankings.json (180s 중립 바르곤 Step 7)
//    - zeroEngRatio: combat-kernel.mjs 0옵션 vs 1옵션(단일 본체) 실측 비율
// ============================================================================

const HERO_MAP = new Map(heroes.map(h => [h.id, h]));

const REF_BENCH_SPEC = Object.freeze({
  level: 99,
  physAtk: 22303,
  magAtk: 22303,
  aliceMagAtk: 39030, // cdr_to_mag (+75% 전환)
  serisPhysAtk: 19112, // runeblade + seris_p2(mag_to_phys +0.25) 60Hz 정본 실측 (13536 + 22303*0.25)
  serisMagAtk: 22303,  // runeblade 양쪽 atk 대칭 60Hz 정본 실측
  critChance: 1.0,
  critMult: 3.43,
  bossDmg: 0.703,
  eliteDmg: 0.40,
  normalDmg: 0.624,
  cdr: 0.75,
  atkSpeed: 2.99,
  lifesteal: 0.10,    // 2026-12-13 표준 스탯 생명력 흡수 10% (99제 +15강 생흡 1줄 기준)
  primaryArea: 51,    // r106-compiled.json.gz: 물리캐 physArea=51, 마법캐 magArea=51, 세리스 max(32,51)=51
  maxHp: 21204,
  defense: 2067,
  mres: 1228,
  ehp: 61414,         // 21204 / (1 - 2067/(2067+1090))
  riftBossDef: 1440,
  riftBossMres: 1080,
  wbDef: 1440,
  wbMres: 1080,
});

const HERO_BENCH_30 = Object.freeze({
  lucia:        { role: 'dps',   isSup: false,isMag: true, isHybrid: false,riftMargDps: 8978124, riftRawDps: 9283341, riftAmpPct: 3.2,  riftSustain: 99.7,wbDps: 5054788,wbAmpPct: 0.0, riftZeroEngRatio: 0.67, wbZeroEngRatio: 0.55, zeroEngRatio: 0.55 },
  alice:        { role: 'dps',   isSup: false,isMag: true, isHybrid: false,riftMargDps: 9047565, riftRawDps: 10438153,riftAmpPct: -3.9, riftSustain: 99.4,wbDps: 3969091,wbAmpPct: 0.0, riftZeroEngRatio: 0.95, wbZeroEngRatio: 0.61, zeroEngRatio: 0.61 },
  yuyerang:     { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 5210766, riftRawDps: 7840942, riftAmpPct: -5.7, riftSustain: 99.1,wbDps: 3657182,wbAmpPct: 0.0, riftZeroEngRatio: 0.88, wbZeroEngRatio: 0.62, zeroEngRatio: 0.62 },
  rene:         { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 10573895,riftRawDps: 15399574,riftAmpPct: -9.1, riftSustain: 99.6,wbDps: 3429545,wbAmpPct: 0.0, riftZeroEngRatio: 0.69, wbZeroEngRatio: 0.81, zeroEngRatio: 0.81 },
  ariel:        { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 7905738, riftRawDps: 12651594,riftAmpPct: -11.3,riftSustain: 99.5,wbDps: 3373882,wbAmpPct: 0.0, riftZeroEngRatio: 0.97, wbZeroEngRatio: 0.82, zeroEngRatio: 0.82 },
  via:          { role: 'dps',   isSup: false,isMag: true, isHybrid: false,riftMargDps: 8043848, riftRawDps: 12459556,riftAmpPct: -3.2, riftSustain: 99.5,wbDps: 3339215,wbAmpPct: 0.0, riftZeroEngRatio: 0.91, wbZeroEngRatio: 0.39, zeroEngRatio: 0.39 },
  ophelia:      { role: 'dps',   isSup: false,isMag: true, isHybrid: false,riftMargDps: 8509716, riftRawDps: 8895735, riftAmpPct: 2.7,  riftSustain: 99.4,wbDps: 3172436,wbAmpPct: 0.0, riftZeroEngRatio: 0.85, wbZeroEngRatio: 0.91, zeroEngRatio: 0.91 },
  seodohee:     { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 8657630, riftRawDps: 14984027,riftAmpPct: -8.8, riftSustain: 99.6,wbDps: 2917582,wbAmpPct: 0.0, riftZeroEngRatio: 0.95, wbZeroEngRatio: 0.92, zeroEngRatio: 0.92 },
  lily:         { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 7653697, riftRawDps: 10937673,riftAmpPct: -3.8, riftSustain: 99.6,wbDps: 2901009,wbAmpPct: 0.0, riftZeroEngRatio: 0.72, wbZeroEngRatio: 0.75, zeroEngRatio: 0.75 },
  hayeon:       { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 10210357,riftRawDps: 10800563,riftAmpPct: 1.1,  riftSustain: 99.5,wbDps: 2868778,wbAmpPct: 0.0, riftZeroEngRatio: 0.80, wbZeroEngRatio: 0.28, zeroEngRatio: 0.28 },
  seris:        { role: 'dps',   isSup: false,isMag: false,isHybrid: true, riftMargDps: 8332352, riftRawDps: 13275182,riftAmpPct: -11.4,riftSustain: 99.5,wbDps: 2822378,wbAmpPct: 0.0, riftZeroEngRatio: 0.90, wbZeroEngRatio: 0.62, zeroEngRatio: 0.62 },
  narang:       { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 10918090,riftRawDps: 7186574, riftAmpPct: 30.3, riftSustain: 96.4,wbDps: 2662697,wbAmpPct: 0.0, riftZeroEngRatio: 0.83, wbZeroEngRatio: 0.73, zeroEngRatio: 0.73 },
  baekjagyeong: { role: 'dps',   isSup: false,isMag: true, isHybrid: false,riftMargDps: 7014051, riftRawDps: 10016638,riftAmpPct: -7.1, riftSustain: 99.4,wbDps: 2659501,wbAmpPct: 0.0, riftZeroEngRatio: 1.00, wbZeroEngRatio: 0.86, zeroEngRatio: 0.86 },
  sia:          { role: 'dps',   isSup: false,isMag: true, isHybrid: false,riftMargDps: 5539057, riftRawDps: 6874210, riftAmpPct: 0.6,  riftSustain: 99.1,wbDps: 2466810,wbAmpPct: 0.0, riftZeroEngRatio: 0.98, wbZeroEngRatio: 0.77, zeroEngRatio: 0.77 },
  eliarnes:     { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 6641547, riftRawDps: 10499582,riftAmpPct: -6.1, riftSustain: 99.3,wbDps: 2447046,wbAmpPct: 0.0, riftZeroEngRatio: 1.00, wbZeroEngRatio: 0.86, zeroEngRatio: 0.86 },
  ami:          { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 6058796, riftRawDps: 8961185, riftAmpPct: -5.2, riftSustain: 99.2,wbDps: 2425804,wbAmpPct: 0.0, riftZeroEngRatio: 1.00, wbZeroEngRatio: 0.79, zeroEngRatio: 0.79 },
  baekriyeon:   { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 6118170, riftRawDps: 8969630, riftAmpPct: -4.0, riftSustain: 99.2,wbDps: 2410093,wbAmpPct: 0.0, riftZeroEngRatio: 1.00, wbZeroEngRatio: 0.97, zeroEngRatio: 0.97 },
  dangnarin:    { role: 'dps',   isSup: false,isMag: true, isHybrid: false,riftMargDps: 5813572, riftRawDps: 8386514, riftAmpPct: 1.6,  riftSustain: 99.2,wbDps: 2410061,wbAmpPct: 0.0, riftZeroEngRatio: 0.91, wbZeroEngRatio: 0.76, zeroEngRatio: 0.76 },
  estea:        { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 7001140, riftRawDps: 12187594,riftAmpPct: 0.0,  riftSustain: 99.7,wbDps: 2219937,wbAmpPct: 0.0, riftZeroEngRatio: 0.84, wbZeroEngRatio: 0.82, zeroEngRatio: 0.82 },
  moyongseol:   { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 7338643, riftRawDps: 11252064,riftAmpPct: -10.2,riftSustain: 99.4,wbDps: 2174008,wbAmpPct: 0.0, riftZeroEngRatio: 0.72, wbZeroEngRatio: 0.71, zeroEngRatio: 0.71 },
  goeunha:      { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 4786390, riftRawDps: 6155883, riftAmpPct: -3.9, riftSustain: 99.1,wbDps: 2052131,wbAmpPct: 0.0, riftZeroEngRatio: 0.98, wbZeroEngRatio: 0.83, zeroEngRatio: 0.83 },
  stella:       { role: 'dps',   isSup: false,isMag: true, isHybrid: false,riftMargDps: 7216657, riftRawDps: 9211801, riftAmpPct: 4.2,  riftSustain: 99.3,wbDps: 2045056,wbAmpPct: 0.0, riftZeroEngRatio: 0.96, wbZeroEngRatio: 0.90, zeroEngRatio: 0.90 },
  elise:        { role: 'dps',   isSup: false,isMag: true, isHybrid: false,riftMargDps: 6114717, riftRawDps: 10434241,riftAmpPct: -10.2,riftSustain: 99.2,wbDps: 1955786,wbAmpPct: 0.0, riftZeroEngRatio: 0.92, wbZeroEngRatio: 0.79, zeroEngRatio: 0.79 },
  suu:          { role: 'dps',   isSup: false,isMag: true, isHybrid: false,riftMargDps: 8221548, riftRawDps: 6308994, riftAmpPct: 38.0, riftSustain: 99.5,wbDps: 1856969,wbAmpPct: 0.0, riftZeroEngRatio: 0.86, wbZeroEngRatio: 0.66, zeroEngRatio: 0.66 },
  yuhaneul:     { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 6534690, riftRawDps: 10848019,riftAmpPct: -9.3, riftSustain: 99.5,wbDps: 1673754,wbAmpPct: 0.0, riftZeroEngRatio: 1.00, wbZeroEngRatio: 0.87, zeroEngRatio: 0.87 },
  noah:         { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 9812724, riftRawDps: 11447148,riftAmpPct: 13.0, riftSustain: 99.2,wbDps: 1646491,wbAmpPct: 0.0, riftZeroEngRatio: 0.67, wbZeroEngRatio: 1.00, zeroEngRatio: 1.00 },
  ruri:         { role: 'dps',   isSup: false,isMag: true, isHybrid: false,riftMargDps: 5216603, riftRawDps: 6507516, riftAmpPct: 0.4,  riftSustain: 99.2,wbDps: 1625372,wbAmpPct: 0.0, riftZeroEngRatio: 1.00, wbZeroEngRatio: 0.97, zeroEngRatio: 0.97 },
  lulu:         { role: 'dps',   isSup: false,isMag: true, isHybrid: false,riftMargDps: 5345655, riftRawDps: 6911670, riftAmpPct: 4.4,  riftSustain: 99.2,wbDps: 1524499,wbAmpPct: 0.0, riftZeroEngRatio: 1.00, wbZeroEngRatio: 0.92, zeroEngRatio: 0.92 },
  chloe:        { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 5414725, riftRawDps: 6834400, riftAmpPct: 2.3,  riftSustain: 99.5,wbDps: 1327669,wbAmpPct: 0.0, riftZeroEngRatio: 0.86, wbZeroEngRatio: 0.76, zeroEngRatio: 0.76 },
  yuri:         { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 5877652, riftRawDps: 7726952, riftAmpPct: -2.1, riftSustain: 99.1,wbDps: 1089713,wbAmpPct: 0.0, riftZeroEngRatio: 1.00, wbZeroEngRatio: 0.96, zeroEngRatio: 0.96 },
  citrina:      { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 6131567, riftRawDps: 10334709,riftAmpPct: -5.1, riftSustain: 99.3,wbDps: 1057177,wbAmpPct: 0.0, riftZeroEngRatio: 1.00, wbZeroEngRatio: 0.85, zeroEngRatio: 0.85 },
  edes:         { role: 'dps',   isSup: false,isMag: false,isHybrid: false,riftMargDps: 5787033, riftRawDps: 6873333, riftAmpPct: 2.8,  riftSustain: 99.2,wbDps: 1029232,wbAmpPct: 0.0, riftZeroEngRatio: 0.93, wbZeroEngRatio: 0.83, zeroEngRatio: 0.83 },
  yangmira:     { role: 'healer',isSup: true, isMag: false,isHybrid: false,riftMargDps: 8075310, riftRawDps: 6490435, riftAmpPct: 7.7,  riftSustain: 99.5,wbDps: 2320116,wbAmpPct: 23.7,riftZeroEngRatio: 0.61, wbZeroEngRatio: 0.70, zeroEngRatio: 0.70 },
  rozelin:      { role: 'healer',isSup: true, isMag: true, isHybrid: false,riftMargDps: 7855933, riftRawDps: 7711379, riftAmpPct: 11.8, riftSustain: 99.6,wbDps: 2110325,wbAmpPct: 45.3,riftZeroEngRatio: 0.93, wbZeroEngRatio: 1.00, zeroEngRatio: 1.00 },
  luna:         { role: 'healer',isSup: true, isMag: true, isHybrid: false,riftMargDps: 6815044, riftRawDps: 8336610, riftAmpPct: 1.5,  riftSustain: 99.0,wbDps: 1401405,wbAmpPct: 13.7,riftZeroEngRatio: 1.00, wbZeroEngRatio: 0.86, zeroEngRatio: 0.86 },
  pina:         { role: 'healer',isSup: true, isMag: true, isHybrid: false,riftMargDps: 6464812, riftRawDps: 5138883, riftAmpPct: 10.5, riftSustain: 99.6,wbDps: 1270975,wbAmpPct: 33.2,riftZeroEngRatio: 1.00, wbZeroEngRatio: 0.91, zeroEngRatio: 0.91 },
  cecilia:      { role: 'healer',isSup: true, isMag: false,isHybrid: false,riftMargDps: 6087870, riftRawDps: 6895672, riftAmpPct: -1.7, riftSustain: 99.5,wbDps: 989296, wbAmpPct: 32.1,riftZeroEngRatio: 1.00, wbZeroEngRatio: 0.91, zeroEngRatio: 0.91 },
  jupiter:      { role: 'healer',isSup: true, isMag: false,isHybrid: false,riftMargDps: 10413647,riftRawDps: 5868957, riftAmpPct: 5.3,  riftSustain: 99.5,wbDps: 974130, wbAmpPct: 33.3,riftZeroEngRatio: 0.91, wbZeroEngRatio: 0.89, zeroEngRatio: 0.89 },
  historie:     { role: 'healer',isSup: true, isMag: true, isHybrid: false,riftMargDps: 8690349, riftRawDps: 2825042, riftAmpPct: 16.6, riftSustain: 99.3,wbDps: 893703, wbAmpPct: 64.9,riftZeroEngRatio: 0.88, wbZeroEngRatio: 0.88, zeroEngRatio: 0.88 },
  batty:        { role: 'healer',isSup: true, isMag: false,isHybrid: false,riftMargDps: 6114218, riftRawDps: 2791591, riftAmpPct: 22.2, riftSustain: 99.1,wbDps: 539906, wbAmpPct: 20.3,riftZeroEngRatio: 1.00, wbZeroEngRatio: 0.97, zeroEngRatio: 0.97 },
});

// ============================================================================
// 3. 유틸리티 & PCK 원문 스케일링 함수
// ============================================================================

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round(v, digits = 2) {
  const m = 10 ** digits;
  return Math.round(v * m) / m;
}

function lerpCurve(tbl, lv) {
  const l = clamp(Math.trunc(lv), ENEMY_CURVE_LV[0], ENEMY_CURVE_LV[ENEMY_CURVE_LV.length - 1]);
  for (let i = 1; i < ENEMY_CURVE_LV.length; i += 1) {
    if (l <= ENEMY_CURVE_LV[i]) {
      const a = ENEMY_CURVE_LV[i - 1];
      const b = ENEMY_CURVE_LV[i];
      return tbl[i - 1] + (tbl[i] - tbl[i - 1]) * ((l - a) / (b - a));
    }
  }
  return tbl[tbl.length - 1];
}

function enemyCurveHp(lv) { return lerpCurve(ENEMY_CURVE_HP, lv) / ENEMY_REF_HP; }
function enemyCurveAtk(lv) { return lerpCurve(ENEMY_CURVE_HIT, lv) / ENEMY_REF_ATK; }
function enemyCurveDef(lv) { return lerpCurve(ENEMY_CURVE_DEF, lv) / ENEMY_REF_DEF; }

// DamageCalc.reduction(def, attacker_level) (damage_calc.gdc:12-14)
function damagePassThrough(def, attackerLevel) {
  const d = Math.max(0, def);
  return 1 - d / (d + 100.0 + attackerLevel * 10.0);
}

// SkillTreeSlot.rank_steps(rank) (skill_tree_slot.gdc:38-40)
function skillRankSteps(rank) {
  const r = Math.max(1, Math.trunc(Number(rank) || 1));
  return (Math.min(r, 6) - 1) + 2 * Math.max(0, r - 6);
}

// RiftGen.enemy_level / drop_level / shard_chance / rift_xp / chest_gold
function riftEnemyLevel(floor) {
  const f = Math.max(1, Math.trunc(floor));
  return f <= RIFT_EARLY_LEVELS.length ? RIFT_EARLY_LEVELS[f - 1] : 99;
}

function riftDropLevel(floor) {
  const f = Math.max(1, Math.trunc(floor));
  return Math.min(99, 70 + 10 * Math.floor((f - 1) / 5));
}

function riftGradeMult(floor) {
  const f = Math.max(1, Math.trunc(floor));
  if (f < 16) return 1.0 + 0.1 * ((f - 1) % 5);
  return 1.0 + 2.0 * Math.sqrt((Math.min(f, 100) - 16) / 84.0);
}

function riftShardChance(floor) {
  const f = Math.max(1, Math.trunc(floor));
  if (f < 16) return 0.0;
  return 0.20 + (0.35 - 0.20) * Math.min(1.0, (f - 16) / (40 - 16));
}

function riftKindsCount(floor) {
  if (floor >= 41) return 5;
  if (floor >= 11) return 4;
  return 3;
}

function riftGoldRatio(floor) {
  if (floor <= RIFT_GOLD_CURVE[0][0]) return RIFT_GOLD_CURVE[0][1];
  for (let i = 1; i < RIFT_GOLD_CURVE.length; i += 1) {
    const [aF, aR] = RIFT_GOLD_CURVE[i - 1];
    const [bF, bR] = RIFT_GOLD_CURVE[i];
    if (floor <= bF) return aR + (bR - aR) * ((floor - aF) / (bF - aF));
  }
  return RIFT_GOLD_CURVE[RIFT_GOLD_CURVE.length - 1][1];
}

function riftChestGold(floor) {
  const f = Math.max(1, Math.trunc(floor));
  const curveChest = n => {
    const threat = RIFT_KIND_THREAT[riftKindsCount(n)] ?? 2.0;
    const expectedKill = (720 * threat + 60.0) * 1.75 * (1.0 + 0.12 * (riftEnemyLevel(n) - 1));
    return Math.max(0, RIFT_GOLD_REF * riftGoldRatio(n) - expectedKill);
  };
  if (f < 10) return Math.round(RIFT_OLD_CHEST_1 + (curveChest(10) - RIFT_OLD_CHEST_1) * ((f - 1) / 9));
  if (f > 100) return Math.round(curveChest(100) + RIFT_OLD_CHEST_STEP * (f - 100));
  return Math.round(curveChest(f));
}

// Loot.grade_table(kind, min_grade=1, rift_stage=floor) (loot.gdc:25-49)
function computeRiftGradeRatesPct(floor, kindIdx) {
  const t = [...DROP_TABLE_RIFT_BASE];
  t[0] -= t[t.length - 1]; // 신화(改) 0.005%를 일반에서 차감
  const bonus = riftGradeMult(floor);
  for (let i = 3; i < t.length; i += 1) {
    const before = t[i];
    t[i] = before * bonus;
    t[0] -= t[i] - before;
  }
  const m = DROP_KIND_MULT[clamp(kindIdx, 0, DROP_KIND_MULT.length - 1)];
  if (kindIdx !== 0) {
    let rest = 100.0;
    for (let i = 2; i < t.length; i += 1) {
      t[i] *= m;
      rest -= t[i];
    }
    t[0] = 0.0;
    t[1] = Math.max(0, rest);
  }
  const legend = t[3];
  const immortal = t[4];
  const transcendent = t[5];
  const mythic = t[6];
  const mythicKai = t[7];
  return {
    legend: round(legend, 4),
    immortal: round(immortal, 4),
    transcendent: round(transcendent, 4),
    mythic: round(mythic, 4),
    mythicKai: round(mythicKai, 4),
    legendPlusTotal: round(legend + immortal + transcendent + mythic + mythicKai, 4),
    immortalPlusTotal: round(immortal + transcendent + mythic + mythicKai, 4),
    transcendentPlusTotal: round(transcendent + mythic + mythicKai, 4),
    mythicPlusTotal: round(mythic + mythicKai, 4),
  };
}

// 대균열 100단 총 유효 HP(10.25B)를 기준 앵커로 임의 단수 f의 4인 총 처치 HP 풀 계산
const CURVE_HP_99 = enemyCurveHp(99);
const CURVE_HP_70 = enemyCurveHp(70);
const CURVE_ATK_99 = enemyCurveAtk(99);
const CURVE_ATK_70 = enemyCurveAtk(70);
const RIFT100_OVER_MULT = 1.07 ** (100 - 16);
const RIFT100_ELITE_PACK_FACTOR = 1.0 + 0.40 * (RIFT_CONSTANTS.ELITE_HP_MULT - 1.0); // 1.56
const RIFT100_MOB_POOL_ANCHOR = RIFT_CONSTANTS.RIFT100_ANCHOR_TOTAL_HP - RIFT_CONSTANTS.RIFT100_BOSS_HP; // 7.275B

const RIFT_SCALING_CACHE = new Map();

/**
 * 1. 대균열 단수별 몹 HP·ATK 배수, 보스 스탯, 전설/고등급 드랍 확률 배수 및 판당 기대 보상 계산
 * - PCK r102 원문 100% 그대로 구현 (rift_gen.gdc, enemy.gdc, loot.gdc, item_db.gdc)
 */
export function getRiftFloorScaling(floor) {
  const f = Math.max(1, Math.trunc(Number(floor) || 1));
  const cached = RIFT_SCALING_CACHE.get(f);
  if (cached) return cached;
  const enemyLevel = riftEnemyLevel(f);
  const dropLevel = riftDropLevel(f);
  const over16 = Math.max(0, f - 16);
  const mobHpMult = 1.07 ** over16;
  const mobAtkMult = 1.035 ** over16;

  const cHp = enemyCurveHp(enemyLevel);
  const cAtk = enemyCurveAtk(enemyLevel);
  const cDef = enemyCurveDef(enemyLevel);

  const totalHpMultVsFloor1 = (cHp / CURVE_HP_70) * mobHpMult;
  const totalAtkMultVsFloor1 = (cAtk / CURVE_ATK_70) * mobAtkMult;
  const totalHpMultVsFloor16 = (cHp / CURVE_HP_99) * mobHpMult;
  const totalAtkMultVsFloor16 = (cAtk / CURVE_ATK_99) * mobAtkMult;

  const eliteRate = Math.min(0.40, 0.05 + f * 0.005);
  const bossMaxHp = Math.round(22500.0 * cHp * mobHpMult);
  const bossDefense = round(60.0 * cDef, 1);
  const bossMres = round(45.0 + 0.75 * 60.0 * (cDef - 1.0), 1);

  // 4인 기준(720마리 + 보스 1) 총 처치 HP 풀 (100단 = 10.25B 정확 일치)
  const elitePackFactor = 1.0 + eliteRate * (RIFT_CONSTANTS.ELITE_HP_MULT - 1.0);
  const hpScaleVs100 = (cHp / CURVE_HP_99) * (mobHpMult / RIFT100_OVER_MULT);
  const mobHpPool = RIFT100_MOB_POOL_ANCHOR * hpScaleVs100 * (elitePackFactor / RIFT100_ELITE_PACK_FACTOR);
  const estimatedTotalHpPool = Math.round(mobHpPool + bossMaxHp);

  const legendaryGradeMult = riftGradeMult(f);
  const shardChance = riftShardChance(f);
  const riftXp = Math.round(100.0 * (1.12 ** Math.max(0, f - 1)));
  const chestGold = riftChestGold(f);
  const threat = RIFT_KIND_THREAT[riftKindsCount(f)] ?? 2.0;
  const expectedKillGold = Math.round((720 * threat + 60.0) * 1.75 * (1.0 + 0.12 * (enemyLevel - 1)));
  const expectedTotalGoldPerRun = expectedKillGold + chestGold;

  const normalRates = computeRiftGradeRatesPct(f, 0);
  const eliteRates = computeRiftGradeRatesPct(f, 1);
  const bossRates = computeRiftGradeRatesPct(f, 2);

  // 4인 1판당 기대 드랍 개수 (720마리 중 일반/엘리트 + 보스 처치 0.4 + 클리어 상자 2개)
  // stage_manager.gdc:458,468,477: 처치 드랍(normal+elite+bossKill)에 (1 + party_drop_bonus) 배수 적용, 클리어 상자 2개는 고정
  const normalDrops = RIFT_CONSTANTS.TOTAL_MOBS_4P * (1 - eliteRate) * AVG_NORMAL_DROP_CHANCE;
  const eliteDrops = RIFT_CONSTANTS.TOTAL_MOBS_4P * eliteRate * ELITE_DROP_CHANCE;
  const bossKillDrops = BOSS_KILL_EXPECTED_DROPS;
  const chestDrops = RIFT_CLEAR_CHEST_DROPS;
  const bossDrops = bossKillDrops + chestDrops;
  const totalItems = normalDrops + eliteDrops + bossDrops;

  const calcKillTier = key =>
    (normalDrops * normalRates[key] + eliteDrops * eliteRates[key] + bossKillDrops * bossRates[key]) / 100.0;
  const calcChestTier = key =>
    (chestDrops * bossRates[key]) / 100.0;

  const killLegendPlus = calcKillTier('legendPlusTotal');
  const chestLegendPlus = calcChestTier('legendPlusTotal');
  const legendPlus = killLegendPlus + chestLegendPlus;
  const immortalPlus = calcKillTier('immortalPlusTotal') + calcChestTier('immortalPlusTotal');
  const killTranscendentPlus = calcKillTier('transcendentPlusTotal');
  const chestTranscendentPlus = calcChestTier('transcendentPlusTotal');
  const transcendentPlus = killTranscendentPlus + chestTranscendentPlus;
  const mythicPlus = calcKillTier('mythicPlusTotal') + calcChestTier('mythicPlusTotal');

  // 16단(99제 장비 개방 기준, transcendentPlus ≈ 0.0207개/판, mythicPlus ≈ 0.00414개/판) 대비 보상 배수
  // 초월·신화 파밍은 99제 최종 장비(16단+) 가치가 압도적이므로 하위 장비 레벨(70/80/90제)에 강한 품질 감쇄 적용
  const dropLevelQualityWeight = dropLevel >= 99 ? 1.0 : (dropLevel >= 90 ? 0.35 : (dropLevel >= 80 ? 0.20 : 0.10));
  const baseline16TranscendentPlus = 0.02071;
  const rewardMult = (transcendentPlus / baseline16TranscendentPlus) * dropLevelQualityWeight;

  const result = {
    floor: f,
    enemyLevel,
    dropLevel,
    dropLevelQualityWeight,
    over16,
    mobHpMult: round(mobHpMult, 4),
    mobAtkMult: round(mobAtkMult, 4),
    levelHpMult: round(cHp / CURVE_HP_70, 4),
    totalHpMultVsFloor1: round(totalHpMultVsFloor1, 3),
    totalAtkMultVsFloor1: round(totalAtkMultVsFloor1, 3),
    totalHpMultVsFloor16: round(totalHpMultVsFloor16, 4),
    totalAtkMultVsFloor16: round(totalAtkMultVsFloor16, 4),
    eliteRate: round(eliteRate, 4),
    eliteRatePct: round(eliteRate * 100, 1),
    bossMaxHp,
    bossDefense,
    bossMres,
    estimatedTotalHpPool,
    timeLimitSec: RIFT_CONSTANTS.LIMIT_SEC,
    bossSpawnAtSec: RIFT_CONSTANTS.BOSS_AT_SEC,
    legendaryGradeMult: round(legendaryGradeMult, 4),
    isGradeMultCapped: f >= RIFT_CONSTANTS.GRADE_MULT_CAP_FLOOR,
    shardChance: round(shardChance, 4),
    shardChancePct: round(shardChance * 100, 1),
    riftXp,
    chestGold,
    expectedKillGold,
    expectedTotalGoldPerRun,
    gradeRatesPct: {
      normal: normalRates,
      elite: eliteRates,
      boss: bossRates,
    },
    expectedDropsPerRun: {
      totalItems: round(totalItems, 2),
      legendPlus: round(legendPlus, 4),
      killLegendPlus: round(killLegendPlus, 4),
      chestLegendPlus: round(chestLegendPlus, 4),
      immortalPlus: round(immortalPlus, 4),
      transcendentPlus: round(transcendentPlus, 4),
      killTranscendentPlus: round(killTranscendentPlus, 5),
      chestTranscendentPlus: round(chestTranscendentPlus, 5),
      mythicPlus: round(mythicPlus, 5),
    },
    rewardMult: round(rewardMult, 3),
  };
  RIFT_SCALING_CACHE.set(f, result);
  return result;
}

/**
 * 월드 보스 Step 0~7 테이블 조회
 */
export function getWorldBossStepTable() {
  return WORLD_BOSS_STEPS;
}

/**
 * 미연동 표준 체험용 Lv.99 캐릭터 스냅샷 반환
 */
export function getStandardHeroSnapshot(heroId) {
  const hero = HERO_MAP.get(heroId);
  const bench = HERO_BENCH_30[heroId];
  if (!hero || !bench) return null;
  const isAlice = heroId === 'alice';
  const isHybrid = Boolean(bench.isHybrid);
  const mainAtk = isAlice ? REF_BENCH_SPEC.aliceMagAtk : REF_BENCH_SPEC.physAtk;
  return {
    heroId,
    name: hero.name,
    aspect: hero.aspect,
    aspectName: ASPECT_NAMES[hero.aspect] ?? hero.aspect,
    role: bench.role,
    isSupport: bench.isSup,
    isPhysical: !bench.isMag && !isHybrid,
    isHybrid,
    level: REF_BENCH_SPEC.level,
    specSource: 'standard',
    stats: {
      phys_atk: isHybrid ? REF_BENCH_SPEC.serisPhysAtk : (bench.isMag ? 2659 : mainAtk),
      mag_atk: isHybrid ? REF_BENCH_SPEC.serisMagAtk : (bench.isMag ? mainAtk : 2659),
      crit_chance: REF_BENCH_SPEC.critChance,
      crit_mult: REF_BENCH_SPEC.critMult,
      boss_dmg: REF_BENCH_SPEC.bossDmg,
      elite_dmg: REF_BENCH_SPEC.eliteDmg,
      normal_dmg: REF_BENCH_SPEC.normalDmg,
      dmg_amp: 0,
      aspect_out: 0,
      final_out: 1.0,
      cdr: isAlice ? 0 : REF_BENCH_SPEC.cdr,
      atk_speed: REF_BENCH_SPEC.atkSpeed,
      max_hp: REF_BENCH_SPEC.maxHp,
      defense: REF_BENCH_SPEC.defense,
      mres: REF_BENCH_SPEC.mres,
      dmg_red: 0.03,
      skill_area_phys: (isHybrid || !bench.isMag) ? REF_BENCH_SPEC.primaryArea : 32,
      skill_area_mag: (isHybrid || bench.isMag) ? REF_BENCH_SPEC.primaryArea : 32,
    },
    benchmark: { ...bench },
  };
}

// ============================================================================
// 4. 멤버 스펙 해석 & 기준 대비 배율(specRatio) 산출
// ============================================================================

function resolveMemberSpec(heroId, { parsedSave, heroStatsById, preferSave = true, target = 'boss' } = {}) {
  const hero = HERO_MAP.get(heroId);
  const bench = HERO_BENCH_30[heroId];
  if (!hero || !bench) return null;

  // 1) 직접 주입된 heroStatsById 우선
  const custom = heroStatsById?.[heroId];
  if (custom && custom.stats) {
    const lv = Math.max(1, Math.trunc(Number(custom.level ?? custom.hero?.level ?? 99)));
    return {
      heroId,
      name: hero.name,
      aspect: hero.aspect,
      aspectName: ASPECT_NAMES[hero.aspect] ?? hero.aspect,
      role: bench.role,
      isSupport: bench.isSup,
      isPhysical: !bench.isMag && !bench.isHybrid,
      isHybrid: Boolean(bench.isHybrid),
      level: lv,
      trLevel: Math.max(0, Math.trunc(Number(custom.trLevel ?? custom.hero?.trLevel ?? parsedSave?.progress?.[heroId]?.tr?.level ?? 0))),
      trSpent: Math.max(0, Math.trunc(Number(custom.trSpent ?? custom.hero?.trSpent ?? parsedSave?.progress?.[heroId]?.tr?.spent ?? 0))),
      trUnspent: Math.max(0, Math.trunc(Number(custom.trUnspent ?? custom.hero?.trUnspent ?? parsedSave?.progress?.[heroId]?.tr?.available ?? 0))),
      specSource: custom.specSource ?? 'custom',
      stats: custom.stats,
      effects: custom.effects ?? null,
      uniques: custom.effects?.uniques ?? {},
      uniqueImpact: (target === 'boss' && custom.bossUniqueImpact)
        ? custom.bossUniqueImpact
        : (custom.uniqueImpact ?? custom.dpsModel?.uniqueImpact ?? null),
      activeLoadout: custom.activeLoadout ?? null,
      skillRankMult: custom.skillRankMult ?? 1.0,
      exclEngCount: custom.exclEngCount ?? 1,
      bench,
    };
  }

  // 2) 세이브 연동 시: 보유 캐릭터는 실제 육성·장착 장비 스펙 자동 계산 (무기 고유 옵션 포함)
  if (preferSave && parsedSave?.progress?.[heroId] && parsedSave.owned?.includes(heroId)) {
    const actual = computeHeroActualStats(parsedSave, heroId, { target });
    const prog = parsedSave.progress[heroId];
    const lo = (prog.activeLoadout ?? []).filter(Boolean);
    const avgRankMult = lo.length > 0
      ? lo.reduce((s, sid) => s + (1 + 0.1 * skillRankSteps(prog.ranks?.[sid] ?? 1)), 0) / lo.length / 2.3
      : (prog.level >= 50 ? 1.0 : 0.65);
    // SkillTreeSlot.FULL_POWER_LEVEL = 50 (저레벨 캐릭터 추가 스킬 성장 계수)
    const lowLvScale = prog.level < 50 ? (0.65 + 0.35 * ((prog.level - 1) / 49)) : 1.0;

    const wep = actual.equipped?.weapon;
    const exclEngCount =
      (wep?.isExclusive && wep.uniqueId ? 1 : 0)
      + (wep?.engravings?.filter(e => e.heroId === heroId).length ?? 0);

    return {
      heroId,
      name: hero.name,
      aspect: hero.aspect,
      aspectName: ASPECT_NAMES[hero.aspect] ?? hero.aspect,
      role: bench.role,
      isSupport: bench.isSup,
      isPhysical: !bench.isMag && !bench.isHybrid,
      isHybrid: Boolean(bench.isHybrid),
      level: actual.hero.level,
      trLevel: actual.hero.trLevel ?? prog.tr?.level ?? 0,
      trSpent: actual.hero.trSpent ?? prog.tr?.spent ?? 0,
      trUnspent: actual.hero.trUnspent ?? prog.tr?.available ?? 0,
      specSource: 'save',
      stats: actual.stats,
      effects: actual.effects ?? null,
      uniques: actual.effects?.uniques ?? {},
      uniqueImpact: actual.dpsModel?.uniqueImpact ?? null,
      activeLoadout: prog.activeLoadout ?? null,
      skillRankMult: avgRankMult * lowLvScale,
      exclEngCount: clamp(exclEngCount, 0, 3),
      bench,
    };
  }

  // 3) 미연동 / 미보유 폴백: 표준 Lv.99 벤치마크 스펙
  const std = getStandardHeroSnapshot(heroId);
  return {
    ...std,
    trLevel: 0,
    trSpent: 0,
    trUnspent: 0,
    effects: null,
    uniques: {},
    uniqueImpact: null,
    activeLoadout: null,
    skillRankMult: 1.0,
    exclEngCount: 1,
    bench,
  };
}

/**
 * 기준 60Hz 벤치마크(`REF_BENCH_SPEC`) 대비 개별 캐릭터 화력 배율 계산
 */
function computeHeroSpecRatio(member, mode, enemyDef, enemyMres) {
  const isHybrid = Boolean(member.isHybrid ?? member.bench?.isHybrid);
  const hybridWeights = isHybrid ? getHybridAttackWeights(member.heroId, member.activeLoadout) : null;
  if (member.specSource === 'standard') {
    const refDef = mode === 'wb' ? REF_BENCH_SPEC.wbDef : REF_BENCH_SPEC.riftBossDef;
    const refMres = mode === 'wb' ? REF_BENCH_SPEC.wbMres : REF_BENCH_SPEC.riftBossMres;
    const curMit = isHybrid
      ? (hybridWeights.wPhys * damagePassThrough(enemyDef, 99) + hybridWeights.wMag * damagePassThrough(enemyMres, 99))
      : damagePassThrough(member.isPhysical ? enemyDef : enemyMres, 99);
    const refMit = isHybrid
      ? (hybridWeights.wPhys * damagePassThrough(refDef, 99) + hybridWeights.wMag * damagePassThrough(refMres, 99))
      : damagePassThrough(member.isPhysical ? refDef : refMres, 99);
    const aspdProfile = getHeroAttackSpeedProfile(member.heroId, { cdr: member.heroId === 'alice' ? 0 : REF_BENCH_SPEC.cdr });
    return {
      ratio: curMit / refMit,
      supportReadiness: 1.0,
      ehpRatio: 1.0,
      healPowerRatio: 1.0,
      realAttackSpeedWeight: aspdProfile.realAttackSpeedWeight,
      weaponUniqueMult: 1.0,
      weaponUniqueAmpPct: 0,
      armorPartyGroups: {},
      armorPartyAmpPct: 0,
      armorGoldBonusPct: 0,
      armorProfile: getHeroArmorCombatProfile(member.heroId, { cdr: member.heroId === 'alice' ? 0 : REF_BENCH_SPEC.cdr }),
      userArea: REF_BENCH_SPEC.primaryArea,
      userCdr: member.heroId === 'alice' ? 0 : REF_BENCH_SPEC.cdr,
    };
  }

  const st = member.stats;
  const isAlice = member.heroId === 'alice';
  const userAtkBase = isHybrid
    ? ((st.phys_atk ?? 100) * hybridWeights.wPhys + (st.mag_atk ?? 100) * hybridWeights.wMag)
    : (member.isPhysical ? (st.phys_atk ?? 100) : (st.mag_atk ?? 100));
  const userAtk = member.heroId === 'seodohee' ? userAtkBase + (st.max_hp ?? 0) * 0.12 : userAtkBase;
  const refAtk = isAlice
    ? REF_BENCH_SPEC.aliceMagAtk
    : (isHybrid
      ? (REF_BENCH_SPEC.serisPhysAtk * hybridWeights.wPhys + REF_BENCH_SPEC.serisMagAtk * hybridWeights.wMag)
      : (member.isPhysical ? REF_BENCH_SPEC.physAtk : REF_BENCH_SPEC.magAtk));

  // v1.16.0 방어구 10개 세트(2/3/5) + 50종 고유 효과 통합 배율 (파티 증폭은 computePartyArmorAmpCap에서 1회 일괄 적용 → 이중 합산 차단)
  const nw = computeNonWeaponGearMultipliers(
    member.heroId,
    member.effects || { uniques: member.uniques || {}, setCounts: {}, conditionalEffects: [] },
    mode === 'wb' ? 'boss' : 'rift',
    { stats: st, activeLoadout: member.activeLoadout, includeSelfPartyAmp: false },
  );

  const effCrit = clamp((st.raw_crit_chance ?? st.crit_chance ?? 0.05) + nw.galeCritAdd, 0, 1);
  const userCrit = 1 + effCrit * Math.max(0, (st.crit_mult ?? 1.5) + (nw.visorCritMultAdd ?? 0) - 1);
  const refCrit = 1 + REF_BENCH_SPEC.critChance * (REF_BENCH_SPEC.critMult - 1);

  const giantAdd = member.uniques?.u_cw_giant ? (member.uniques.u_cw_giant.value / 100) : 0;
  const userTarget = mode === 'wb'
    ? 1 + (st.boss_dmg ?? 0) + giantAdd
    : 1 + 0.30 * ((st.boss_dmg ?? 0) + giantAdd) + 0.35 * ((st.elite_dmg ?? 0) + giantAdd) + 0.35 * (st.normal_dmg ?? 0);
  const refTarget = mode === 'wb'
    ? 1 + REF_BENCH_SPEC.bossDmg
    : 1 + 0.30 * REF_BENCH_SPEC.bossDmg + 0.35 * REF_BENCH_SPEC.eliteDmg + 0.35 * REF_BENCH_SPEC.normalDmg;

  // r104-compiled.json.gz: 로젤린(p3 dmg_amp=0.40), 스텔라(p1 dmg_amp=0.15), 비아(p3 asp_dmg_element=0.25) 기본 포함 -> 이중 계산 방지
  const refDmgAmp = member.heroId === 'rozelin' ? 0.40 : (member.heroId === 'stella' ? 0.15 : 0.0);
  const refAspOut = member.heroId === 'via' ? 0.25 : 0.0;
  const userMult = ((1 + (st.dmg_amp ?? 0)) / (1 + refDmgAmp)) * ((1 + (st.aspect_out ?? 0)) / (1 + refAspOut)) * (st.final_out ?? 1.0);

  // 실전 공속 계수 + CDR 기반 회전율 비율 (SKILL_CAST_LOCK_SEC = 1.8 반영해 evaluateExpectedDps와 정합)
  const userCdr = clamp(st.cdr ?? 0, 0, 0.75);
  const refCdr = isAlice ? 0 : REF_BENCH_SPEC.cdr;
  const aspdProfile = getHeroAttackSpeedProfile(member.heroId, {
    cdr: userCdr,
    activeLoadout: member.activeLoadout,
    uniques: member.uniques,
  });
  const wAspd = aspdProfile.realAttackSpeedWeight;
  const cdrRatio = isAlice ? 1.0 : ((12.0 * (1 - refCdr) + 1.8) / (12.0 * (1 - userCdr) + 1.8));
  const baseSpd = heroBases[member.heroId]?.base_atk_speed || 1.0;
  const hasExplicitLoadout = Array.isArray(member.activeLoadout) && member.activeLoadout.filter(Boolean).length >= 3;
  const isRene = member.heroId === 'rene';
  const hasReneS8 = isRene && (!hasExplicitLoadout || member.activeLoadout.includes('rene_s8'));
  const maxCapMult = hasReneS8 ? 4.0 : 3.0;
  const combatCap = Math.max(st.speed_cap ?? (baseSpd * 3.0), baseSpd * maxCapMult);
  const baseCombatSpd = hasReneS8 ? (st.raw_atk_speed ?? st.atk_speed ?? baseSpd) : (st.atk_speed ?? baseSpd);
  let aspdRatio;
  let reneLoadoutMult = 1.0;
  if (hasReneS8) {
    // 60Hz 실측(16셀 CDR x ASPD 그리드) 보정:
    // - 가속(rene_s8, 지속 20s / 쿨 60*(1-cdr)) + 여신의 가호(rene_p1 평균 +25%) 전투 공속 합산 → 4.0x 캡 비교
    // - 시전 중 평타 오버레이는 시전 잠금 포화가 없어 선형 비율(userSpdNorm / 4.0) × s8 가동률 감쇠 적용
    const s8Uptime = clamp(20.0 / Math.max(1.0, 60.0 * (1 - userCdr)), 0.15, 1.0);
    const effSpd = Math.min(combatCap, baseCombatSpd * (1 + 0.60 * s8Uptime + 0.25 + nw.furyAspdAdd));
    const userSpdNorm = clamp(effSpd / baseSpd, 0.5, 4.0);
    const refSpdNorm = 4.0;
    aspdRatio = (userSpdNorm / refSpdNorm) * (0.25 + 0.75 * s8Uptime);
  } else {
    const effSpd = Math.min(combatCap, baseCombatSpd * (1 + nw.furyAspdAdd));
    const userSpdNorm = clamp(effSpd / baseSpd, 0.5, maxCapMult);
    const refSpdNorm = clamp(REF_BENCH_SPEC.atkSpeed / baseSpd, 0.5, 3.0);
    const sat = r => r / (1 + 0.18 * Math.max(0, r - 1));
    aspdRatio = sat(userSpdNorm) / sat(refSpdNorm);
    if (isRene && hasExplicitLoadout) {
      // 가속(rene_s8) 미장착 빌드(예: 깡! rene_s4) 60Hz 실측 비율 (WB 0.59x→0.62x, 균열 0.94x)
      reneLoadoutMult = mode === 'wb' ? 0.62 : 0.94;
    }
  }
  const cadenceRatio = ((1 - wAspd) * cdrRatio * nw.nonWeaponSkill120 * (1 + (st.skill_dmg ?? 0)) + wAspd * aspdRatio * nw.nonWeaponBasic * (1 + (st.basic_dmg ?? 0))) * reneLoadoutMult;

  // 무기 고유 옵션 반영 (r108 전무 1옵션 단일 본체 정본 기준; 이중 합산 차단)
  const z0 = mode === 'wb'
    ? (member.bench.wbZeroEngRatio ?? member.bench.zeroEngRatio)
    : (member.bench.riftZeroEngRatio ?? member.bench.zeroEngRatio);
  const ui = member.uniqueImpact;
  const hasExclDetails = Boolean(ui?.details?.some(d => d.kind === 'exclusive'));
  let engRatio;
  if (ui && hasExclDetails) {
    const exclMult = ui.exclMult120 ?? 1.0;
    engRatio = clamp(z0 * exclMult, z0 * 0.85, 1.85);
  } else if (ui && member.specSource === 'save' && member.exclEngCount === 0) {
    engRatio = z0;
  } else if (member.exclEngCount <= 0) {
    engRatio = z0;
  } else if (member.exclEngCount === 1) {
    engRatio = 1.0;
  } else {
    // 1-option single-body baseline 대비 추가 각인 소켓(2~3옵션) 보정
    engRatio = clamp(1.0 + (1.0 - z0) * 0.65 * (member.exclEngCount - 1), 1.0, 1.60);
  }
  const commonWeaponNonGiantMult = ui?.commonNonGiantMult120 ?? 1.0;
  const weaponUniqueMult = ui?.mult120 ?? 1.0;
  const weaponUniqueAmpPct = ui?.partyAmp120Pct ?? 0;

  // 대균열 광역 범위(skill_area) 보정 (compiled 기준 물리/마법 주속성 모두 primaryArea=51, 하이브리드는 max(phys,mag))
  const userArea = isHybrid
    ? Math.max(st.skill_area_phys ?? 0, st.skill_area_mag ?? 0)
    : (member.isPhysical ? (st.skill_area_phys ?? 0) : (st.skill_area_mag ?? 0));
  let areaRatio = 1.0;
  if (mode === 'rift') {
    areaRatio = clamp(((1 + userArea / 100) / (1 + REF_BENCH_SPEC.primaryArea / 100)) ** 0.75, 0.55, 1.12);
  }

  // 방어/마저 관통 비율 (DamageCalc.reduction + P107/P108 armor_pen 반영; 유예랑 기준 방관 18%)
  const refDef = mode === 'wb' ? REF_BENCH_SPEC.wbDef : REF_BENCH_SPEC.riftBossDef;
  const refMres = mode === 'wb' ? REF_BENCH_SPEC.wbMres : REF_BENCH_SPEC.riftBossMres;
  const userPen = clamp(st.armor_pen ?? 0, 0, 0.9);
  const refPen = member.heroId === 'yuyerang' ? 0.18 : 0.0;
  const userMit = isHybrid
    ? (hybridWeights.wPhys * damagePassThrough(enemyDef * (1 - userPen), member.level) + hybridWeights.wMag * damagePassThrough(enemyMres * (1 - userPen), member.level))
    : damagePassThrough((member.isPhysical ? enemyDef : enemyMres) * (1 - userPen), member.level);
  const refMit = isHybrid
    ? (hybridWeights.wPhys * damagePassThrough(refDef * (1 - refPen), 99) + hybridWeights.wMag * damagePassThrough(refMres * (1 - refPen), 99))
    : damagePassThrough((member.isPhysical ? refDef : refMres) * (1 - refPen), 99);
  const mitRatio = userMit / refMit;

  const ratio = (userAtk / refAtk)
    * (userCrit / refCrit)
    * (userTarget / refTarget)
    * userMult
    * cadenceRatio
    * nw.nonWeaponShared120
    * member.skillRankMult
    * engRatio
    * commonWeaponNonGiantMult
    * areaRatio
    * mitRatio;

  // 보조/디버퍼의 파티 딜증 가동률은 쿨감(0~75% 전 구간 단조 증가)·레벨에 비례 (표준 75% CDR에서 정확히 1.00)
  const lvReadiness = clamp(member.level / 90, 0.15, 1.0);
  const cdrReadiness = clamp(0.62 + 0.38 * (userCdr / 0.75), 0.62, 1.02);
  const supportReadiness = lvReadiness * cdrReadiness;

  // 실질 생존 EHP 비율 (대균열 고단 몹 ATK 전멸/부활 판정용, 방어구 생존 고유옵 포함)
  const defPass = damagePassThrough(st.defense ?? 100, 99);
  const mresPass = damagePassThrough(st.mres ?? 100, 99);
  const dmgRed = clamp(st.dmg_red ?? 0, 0, 0.9);
  const ehp = ((st.max_hp ?? 1500) * nw.ehpUniqueMult) / Math.max(0.08, ((defPass + mresPass) * 0.5) * (1 - dmgRed));
  const ehpRatio = clamp(ehp / REF_BENCH_SPEC.ehp, 0.03, 2.5);
  const healPowerRatio = clamp((userAtk / refAtk) * (1 + (st.heal_power ?? 0)) * (nw.armorHealMult ?? 1) * cdrReadiness, 0.05, 1.8);

  return {
    ratio: Math.max(0.0001, ratio),
    supportReadiness,
    ehpRatio,
    healPowerRatio,
    realAttackSpeedWeight: wAspd,
    weaponUniqueMult,
    weaponUniqueAmpPct,
    armorPartyGroups: nw.armorPartyGroups ?? {},
    armorPartyAmpPct: nw.armorPartyAmpPct ?? 0,
    armorGoldBonusPct: nw.armorGoldBonusPct ?? 0,
    armorProfile: nw.profile ?? null,
    userArea,
    userCdr,
  };
}

// ============================================================================
// 5. 대균열 4인 조합 여유컷(2~3분) · 최소컷(4~5분) · 추천 사냥 단수 엔진
// ============================================================================

function findExactRiftSimParty(simContext, memberIds) {
  if (!simContext || memberIds.length !== 4) return null;
  const rows = Array.isArray(simContext.riftParties)
    ? simContext.riftParties
    : Array.isArray(simContext.rows)
      ? simContext.rows
      : Array.isArray(simContext.parties)
        ? simContext.parties
        : null;
  if (!rows) return null;
  const key = [...memberIds].sort().join('|');
  for (const r of rows) {
    if (Array.isArray(r.members) && r.members.length === 4 && [...r.members].sort().join('|') === key) {
      return r;
    }
  }
  return null;
}

function computeWeightedArenaEndgameProg(memberSpecs, ratios, isAllStandard = false) {
  if (isAllStandard || !memberSpecs.length) return 1.0;
  // 보조의 스킬 범위/쿨감이 딜러 화력을 뻥튀기하는 교차 오염을 차단하기 위해 딜러(없으면 전원)의 화력 비중으로 가중평균
  const hasDealer = memberSpecs.some(m => !m.isSupport);
  let wSum = 0;
  let areaSum = 0;
  let cdrSum = 0;
  for (let i = 0; i < memberSpecs.length; i += 1) {
    const m = memberSpecs[i];
    if (hasDealer && m.isSupport) continue;
    const ownBase = Math.min(m.bench.riftMargDps, m.bench.riftRawDps * 0.48);
    const w = Math.max(1, ownBase * ratios[i].ratio);
    wSum += w;
    areaSum += (ratios[i].userArea ?? 0) * w;
    cdrSum += (ratios[i].userCdr ?? 0) * w;
  }
  const weightedArea = wSum > 0 ? (areaSum / wSum) : 0;
  const weightedCdr = wSum > 0 ? (cdrSum / wSum) : 0;
  const avgWaveRatio = ratios.reduce((s, r) => s + r.ratio, 0) / ratios.length;
  return clamp((weightedArea / 51) * 0.25 + (weightedCdr / 0.75) * 0.25 + clamp(avgWaveRatio / 0.35, 0, 1) * 0.50, 0, 1);
}

/**
 * 2. 대균열 4인 조합 여유컷(2~3분 내)·최소컷(4~5분 내)·추천 사냥 단수 평가
 */
export function evaluateRiftPartyCut({
  members = [],
  parsedSave = null,
  heroStatsById = null,
  simContext = null,
  targetFloor = null,
  runOverheadSec = RIFT_CONSTANTS.RUN_OVERHEAD_SEC,
  maxSearchFloor = 150,
} = {}) {
  const uniqueMembers = [];
  for (const rawId of Array.isArray(members) ? members : []) {
    const id = String(rawId ?? '');
    if (HERO_BENCH_30[id] && !uniqueMembers.includes(id)) uniqueMembers.push(id);
    if (uniqueMembers.length >= 4) break;
  }

  if (uniqueMembers.length === 0) {
    return {
      status: 'empty',
      message: '대균열 환산컷을 계산하려면 최소 1명(권장 4명)의 캐릭터를 선택해 주세요.',
      partySummary: null,
      comfortCut: null,
      minCut: null,
      recommendedFarming: null,
      targetEvaluation: null,
      floorTable: [],
    };
  }

  const resolved = uniqueMembers.map(id => resolveMemberSpec(id, { parsedSave, heroStatsById, target: 'rift' }));
  const resolvedBoss = uniqueMembers.map(id => resolveMemberSpec(id, { parsedSave, heroStatsById, target: 'boss' }));
  const supportCount = resolved.filter(m => m.isSupport).length;
  const avgLevel = Math.round(resolved.reduce((s, m) => s + m.level, 0) / resolved.length);
  const trLevels = resolved.map(m => Number(m.trLevel ?? 0));
  const avgTrLevel = Math.round(trLevels.reduce((s, v) => s + v, 0) / trLevels.length);
  const minTrLevel = Math.min(...trLevels);
  const maxTrLevel = Math.max(...trLevels);
  const allTrMaxed = resolved.every(m => m.level >= 99 && Number(m.trLevel ?? 0) >= TR_CONSTANTS.MAX_LEVEL);
  const trEligibleCount = resolved.filter(m => m.level >= 99 && Number(m.trLevel ?? 0) < TR_CONSTANTS.MAX_LEVEL).length;
  const trEligibleRatio = resolved.length > 0 ? (trEligibleCount / resolved.length) : 0;
  const hasTrEligible = trEligibleCount > 0;
  const trNextNeedXp = (!hasTrEligible || allTrMaxed) ? 0 : trXpNeedFor(Math.min(TR_CONSTANTS.MAX_LEVEL, Math.max(1, avgTrLevel + 1)));
  const saveCount = resolved.filter(m => m.specSource === 'save').length;
  const specMode = saveCount === resolved.length ? 'save' : (saveCount > 0 ? 'mixed' : 'standard');

  const warnings = [];
  if (resolved.length < 4) {
    warnings.push(`현재 ${resolved.length}인 편성입니다. 대균열 정원 4인을 채워야 정확한 파티 환산컷이 계산됩니다.`);
  }
  if (supportCount === 0) {
    warnings.push('보조(힐러) 캐릭터가 0명입니다. 고단 대균열에서는 회복·보호막 부재로 사망 및 부활 패널티(-10초/회)가 크게 증가합니다.');
  } else if (supportCount >= 3) {
    warnings.push(`보조 캐릭터가 ${supportCount}명으로 많아 파티 화력(DPS)이 부족할 수 있습니다.`);
  }

  // 표준 4인 파티가 simContext(parties-s1plus-index.json)에 정확히 존재하면 60Hz 정본 DPS로 캘리브레이션 앵커 보정
  const exactSim = specMode === 'standard' ? findExactRiftSimParty(simContext, uniqueMembers) : null;
  // simContext에 표준 4인 파티의 60Hz 실측 DPS가 있으면 100단 기준 앵커 보정 계수를 1회 산출 (저단 방어력 차이는 보존)
  let exactSimScale = 1.0;
  if (exactSim && exactSim.dps > 0) {
    const modelAt100 = resolved.reduce((s, m) => s + m.bench.riftMargDps, 0);
    if (modelAt100 > 0) {
      const ratio = exactSim.dps / modelAt100;
      if (Number.isFinite(ratio) && ratio > 0.5 && ratio < 1.6) exactSimScale = ratio;
    }
  }

  // 유지력 점수 & 부활 패널티 추정
  const rawSustain = resolved.reduce((s, m) => s + m.bench.riftSustain, 0) / resolved.length;
  const supportSustainBonus = supportCount === 0 ? -24 : (supportCount === 1 ? 8 : 16);
  const sustainScore = round(clamp(rawSustain + supportSustainBonus, 15, 99.9), 1);
  const sustainGrade = sustainScore >= 85 ? 'S' : (sustainScore >= 75 ? 'A' : (sustainScore >= 62 ? 'B' : (sustainScore >= 48 ? 'C' : 'D')));

  // 파티 실제 드랍 확률 · 골드 획득 보너스 (세이브 연동 시 자동 반영, 표준 체험은 0%)
  const partyLootTotals = (parsedSave && specMode !== 'standard')
    ? computePartyLootStats(resolved, parsedSave)
    : { totalDropPct: 0, totalGoldPct: 0, raider2HeroCount: 0, nodeDropPct: 0, nodeGoldPct: 0 };
  const partyDropMult = 1 + (partyLootTotals.totalDropPct / 100);
  const partyGoldMult = 1 + (partyLootTotals.totalGoldPct / 100);

  // 특정 단수 f에서의 파티 DPS & 클리어 시간 평가 함수
  function evalFloor(floor) {
    const sc = getRiftFloorScaling(floor);
    // GameState.level_gap_over(enemyLv) (game_state.gdc:731-768)
    const rawLvDiff = sc.enemyLevel - avgLevel;
    const levelGap = rawLvDiff > RIFT_CONSTANTS.GAP_FREE ? rawLvDiff - RIFT_CONSTANTS.GAP_FREE : 0;
    const levelGapDmgRed = Math.min(RIFT_CONSTANTS.GAP_RED_CAP, levelGap * RIFT_CONSTANTS.GAP_RED_PER_LV);
    const levelGapPass = 1 - levelGapDmgRed;

    // 4인 광역 웨이브 화력 + 단일 보스 화력 2-Phase 물리 모델 (13,968개 60Hz 파티 + 실게임 20~26단 동시 교차 캘리브레이션)
    // - 2보조 편성에서 synergyPart가 딜러 화력을 초월해 이중 뻥튀기되는 문제를 차단하기 위해,
    //   파티 전체 시너지 배율(stdSynergyMult)은 실제 본체 화력 합(ownWaveSum)에 곱연산으로 결합한다.
    // - Lv.99 표준(ratio=1, readiness=1, endgameProg=1)에서는 sum(riftMargDps) 및 60Hz Top 100과 수학적 항등 (MAPE 5.7%).
    const ratios = resolved.map(m => computeHeroSpecRatio(m, 'rift', sc.bossDefense, sc.bossMres));
    const bossRatios = resolvedBoss.map(m => computeHeroSpecRatio(m, 'wb', sc.bossDefense, sc.bossMres));
    const ampTerms = resolved.map((m, i) => Math.max(0, m.bench.riftAmpPct / 100 + (ratios[i].weaponUniqueAmpPct || 0) / 100) * ratios[i].supportReadiness);

    // v1.16.0 방어구 파티 직접 피해 증폭 (봉화·고목 5셋 등, 게임 규칙 PARTY_LIMIT = 8% 상한 · 수혜자별 정확 적용)
    const armorPartyCap = computePartyArmorAmpCap(resolved.map((m, i) => ({
      heroId: m.heroId,
      isSupport: m.isSupport,
      basicShare: ratios[i].armorProfile?.basicShare ?? 0.2,
      skillShare: ratios[i].armorProfile?.skillShare ?? 0.8,
      directShare: ratios[i].armorProfile?.directShare ?? 0.9,
      armorPartyGroups: ratios[i].armorPartyGroups,
      supportReadiness: m.isSupport ? ratios[i].supportReadiness : 1.0,
    })));

    let ownWaveNoArmorSum = 0;
    let ownWaveSum = 0;
    let stdOwnWaveSum = 0;
    let stdTotalMarg = 0;
    let synWeightSum = 0;
    let synWeightedReady = 0;
    let weaponAmpAdd = 0;
    const memberWeaponAmpTerm = [];
    const memberOwnWaveNoArmor = [];
    const memberArmorAmpAdded = [];
    for (let i = 0; i < resolved.length; i += 1) {
      const m = resolved[i];
      const ownBase = Math.min(m.bench.riftMargDps, m.bench.riftRawDps * 0.48);
      const synBase = Math.max(0, m.bench.riftMargDps - ownBase);
      const ownNoArmor = ownBase * ratios[i].ratio;
      const mArmorAmp = armorPartyCap.perMemberAmp[i] ?? 0;
      const armorAdded = ownNoArmor * mArmorAmp;
      memberOwnWaveNoArmor.push(ownNoArmor);
      memberArmorAmpAdded.push(armorAdded);
      ownWaveNoArmorSum += ownNoArmor;
      ownWaveSum += ownNoArmor + armorAdded;
      stdOwnWaveSum += ownBase;
      stdTotalMarg += m.bench.riftMargDps;
      synWeightSum += synBase;
      synWeightedReady += synBase * ratios[i].supportReadiness;
      const wAmp = ((ratios[i].weaponUniqueAmpPct || 0) / 100) * (m.isSupport ? ratios[i].supportReadiness : 1.0);
      weaponAmpAdd += wAmp;
      memberWeaponAmpTerm.push(wAmp);
    }
    const stdSynergyMult = stdOwnWaveSum > 0 ? (stdTotalMarg / stdOwnWaveSum) : 1.0;
    const avgSynReady = synWeightSum > 0 ? (synWeightedReady / synWeightSum) : 1.0;
    const baseSynMult = 1 + (stdSynergyMult - 1) * avgSynReady;
    const effSynergyMult = baseSynMult * (1 + weaponAmpAdd);

    // 3D 아레나 몹 분산·이동 가동률 (딜러 화력 가중평균 기반 — 보조 범위로 딜러 화력 뻥튀기 방지)
    const isAllStandard = specMode === 'standard';
    const endgameProg = computeWeightedArenaEndgameProg(resolved, ratios, isAllStandard);
    const arenaUptime = 0.56 + 0.44 * endgameProg;

    let partyDpsBase = Math.max(1, ownWaveSum * effSynergyMult * arenaUptime);
    const baseSynergyTotal = Math.max(0, ownWaveNoArmorSum * (baseSynMult - 1) * arenaUptime);
    const weaponAmpSynergyTotal = Math.max(0, ownWaveNoArmorSum * baseSynMult * weaponAmpAdd * arenaUptime);
    // 방어구 파티 증폭 기여를 제공자별(perTargetSourceShare)로 정확 귀속 (자기 자신 몫은 ownDps, 타 동료 몫은 synergyDps)
    const armorSelfCredit = new Array(resolved.length).fill(0);
    const armorAllyCredit = new Array(resolved.length).fill(0);
    for (let t = 0; t < resolved.length; t += 1) {
      const addedTotal = memberArmorAmpAdded[t] * effSynergyMult * arenaUptime;
      if (addedTotal <= 0) continue;
      const shares = armorPartyCap.perTargetSourceShare[t] || [];
      for (let s = 0; s < resolved.length; s += 1) {
        const sh = shares[s] ?? 0;
        if (sh <= 0) continue;
        if (s === t) armorSelfCredit[s] += addedTotal * sh;
        else armorAllyCredit[s] += addedTotal * sh;
      }
    }
    const memberContribs = [];
    for (let i = 0; i < resolved.length; i += 1) {
      const m = resolved[i];
      const ownBase = Math.min(m.bench.riftMargDps, m.bench.riftRawDps * 0.48);
      const synBase = Math.max(0, m.bench.riftMargDps - ownBase);
      const ownDps = memberOwnWaveNoArmor[i] * arenaUptime + armorSelfCredit[i];
      const synShare = synWeightSum > 0 ? (synBase * ratios[i].supportReadiness) / Math.max(1e-6, synWeightedReady) : 0;
      const wAmpShare = weaponAmpAdd > 0 ? (memberWeaponAmpTerm[i] / weaponAmpAdd) : 0;
      const synergyDps = baseSynergyTotal * synShare + weaponAmpSynergyTotal * wAmpShare + armorAllyCredit[i];
      const effDps = ownDps + synergyDps;
      const armorAmpProvidedPct = armorPartyCap.perSourceAvgProvidedPct[i] ?? 0;
      memberContribs.push({
        member: m,
        ratioObj: ratios[i],
        ownDps,
        synergyDps,
        ampProvidedPct: round(ampTerms[i] * 100 + armorAmpProvidedPct, 1),
        armorAmpProvidedPct,
        effDps,
      });
    }

    // simContext 60Hz 정본 100단 앵커 보정 적용 (단수별 방어/레벨 변화 보존)
    if (exactSimScale !== 1.0) {
      partyDpsBase *= exactSimScale;
      for (const mc of memberContribs) mc.effDps *= exactSimScale;
    }

    // 실질 생존력(EHP + 보조 치유력) vs 단수별 적 ATK 위협도 (Rift 100 기준 17.99x)
    // 1명 방어구 미장착에 의한 과도한 절벽 완화를 위해 평균 EHP 비중을 0.82로 상향
    const ehpList = ratios.map(r => r.ehpRatio);
    const avgEhpRatio = ehpList.reduce((s, v) => s + v, 0) / ehpList.length;
    const minEhpRatio = Math.min(...ehpList);
    const partyEhpTerm = 0.82 * avgEhpRatio + 0.18 * minEhpRatio;
    const supHealRatios = resolved
      .map((m, i) => (m.isSupport ? ratios[i].healPowerRatio : null))
      .filter(v => v != null);
    const avgSupHeal = supHealRatios.length > 0
      ? supHealRatios.reduce((s, v) => s + v, 0) / supHealRatios.length
      : 0;
    const healTerm = supportCount > 0 ? (0.45 + 0.55 * Math.sqrt(avgSupHeal)) : 0.45;
    const supSurvFactor = supportCount === 0 ? 0.50 : (supportCount === 1 ? 1.14 : 1.22);
    const survivalCap = 17.99 * partyEhpTerm * healTerm * supSurvFactor;
    const atkScaleVs99 = enemyCurveAtk(sc.enemyLevel) / CURVE_ATK_99;
    const enemyThreat = atkScaleVs99 * sc.mobAtkMult * (1 + 0.05 * levelGap) * (1 + 0.04 * levelGap);
    const lethalityIndex = survivalCap > 0 ? (enemyThreat / survivalCap) : 9.9;

    // 1~2보조 치유력이 확보된 경우 점진적 부활 페널티 + 완화된 전멸 임계치(1.38/1.42) 적용,
    // 0-보조는 기존 엄격 임계치(0.88/1.15) 및 경고·페널티 그대로 유지
    const hasSolidHeal = supportCount >= 1 && avgSupHeal >= 0.35;
    const lethStart = hasSolidHeal ? 0.96 : 0.88;
    const wipeThreshold = hasSolidHeal ? (supportCount >= 2 ? 1.42 : 1.38) : 1.15;
    const excessLeth = Math.max(0, lethalityIndex - lethStart);
    const wipeRisk = lethalityIndex > wipeThreshold;
    const deadTimeMult = clamp(1 - excessLeth * (hasSolidHeal ? 0.45 : 0.65), 0.55, 1.0);
    const noSupDpsPenalty = supportCount === 0 ? (floor >= 40 ? 0.84 : 0.92) : 1.0;
    const combatPenalty = levelGapPass * deadTimeMult * noSupDpsPenalty;
    const wavePartyDps = Math.max(1, partyDpsBase * combatPenalty);

    // Phase 2: 보스 단일 표적 DPS (대균열 보스 def/mres 관통 · 수혜자별 방어구 파티 증폭 반영)
    let bossOwnSum = 0;
    let bossAmpSum = 0;
    for (let i = 0; i < resolvedBoss.length; i += 1) {
      const mb = resolvedBoss[i];
      bossOwnSum += mb.bench.wbDps * bossRatios[i].ratio * (1 + (armorPartyCap.perMemberAmp[i] ?? 0));
      const ampBase = mb.bench.wbAmpPct > 0 ? mb.bench.wbAmpPct : Math.max(0, mb.bench.riftAmpPct) * 0.35;
      bossAmpSum += ((ampBase + (bossRatios[i].weaponUniqueAmpPct || 0)) / 100) * bossRatios[i].supportReadiness;
    }
    const rawSingleBossDps = Math.max(1, bossOwnSum * (1 + bossAmpSum) * 0.75 * combatPenalty);
    const effBossDps = Math.max(1, rawSingleBossDps * (1 - endgameProg) + wavePartyDps * endgameProg);

    // 4인 미만 편성 시 TowerGen.party_mult()에 따라 스폰되는 몹 수도 비례 감소 (2~4인)
    const partySpawnMult = clamp(resolved.length, 2, 4) / 4.0;
    const scaledMobHp = (sc.estimatedTotalHpPool - sc.bossMaxHp) * partySpawnMult;
    const effectiveTotalHp = scaledMobHp + sc.bossMaxHp;

    // 예상 부활 시간 패널티 (RiftManager.REVIVE_COST = 10s/회)
    const lethRevives = excessLeth > 0 ? Math.min(8, Math.round(excessLeth * (hasSolidHeal ? 14 : 22))) : 0;
    const noSupRevives = (supportCount === 0 && floor >= 25) ? Math.min(3, Math.floor((floor - 15) / 25)) : 0;
    const expectedRevives = Math.max(lethRevives, noSupRevives);
    const revivePenaltySec = expectedRevives * RIFT_CONSTANTS.REVIVE_PENALTY_SEC;

    // 2-Phase 대균열 클리어 시간 (rift_manager.gdc: 30팩 × 0.6s 텔레그래프 + 몹 분산 추격 + 180s 보스 출현 + 보스 단일 처치)
    const packMinSec = RIFT_CONSTANTS.TOTAL_PACKS * (RIFT_CONSTANTS.PACK_TELEGRAPH_SEC + 2.6 * (1 - endgameProg));
    const telegraphExtra = RIFT_CONSTANTS.TOTAL_PACKS * RIFT_CONSTANTS.PACK_TELEGRAPH_SEC * (1 - endgameProg);
    const waveRawSec = scaledMobHp / wavePartyDps + telegraphExtra;
    const bossSpawnAtSec = Math.min(RIFT_CONSTANTS.BOSS_AT_SEC, Math.max(packMinSec, waveRawSec));
    const overflowMobHp = Math.max(0, scaledMobHp - wavePartyDps * Math.max(1, RIFT_CONSTANTS.BOSS_AT_SEC - telegraphExtra));
    const bossKillSec = sc.bossMaxHp / effBossDps;
    const rawKillSec = bossSpawnAtSec + bossKillSec + (overflowMobHp / wavePartyDps);
    const pacingAdd = isAllStandard ? 10.0 * Math.exp(-rawKillSec / 120.0) : 0;
    const clearTimeSec = Math.max(RIFT_CONSTANTS.MIN_SPAWN_PACING_SEC, rawKillSec + pacingAdd) + revivePenaltySec;
    const effectivePartyDps = Math.max(1, isAllStandard ? wavePartyDps : (effectiveTotalHp / Math.max(1, rawKillSec)));
    const clearable = !wipeRisk && clearTimeSec <= RIFT_CONSTANTS.LIMIT_SEC;

    let cutType = 'fail';
    let cutLabel = wipeRisk ? '불가(생존)' : '불가';
    if (clearable) {
      if (clearTimeSec <= RIFT_CONSTANTS.COMFORT_MAX_SEC) {
        cutType = 'comfort';
        cutLabel = '여유';
      } else if (clearTimeSec <= RIFT_CONSTANTS.MIN_CUT_MIN_SEC) {
        cutType = 'moderate';
        cutLabel = '적정';
      } else {
        cutType = 'min';
        cutLabel = '최소';
      }
    }

    // 시간당 초월+ / 신화+ / 골드 파밍 지수 (파티 드랍 확률·골드 획득 배수 반영)
    // (처치 드랍에 1+partyDropBonus 적용, 클리어 상자 2개 고정 · 초월+ : 신화+ = 5:1 고정 비율)
    const cycleSec = clearTimeSec + runOverheadSec;
    const effLegendPerRun = sc.expectedDropsPerRun.killLegendPlus * partyDropMult + sc.expectedDropsPerRun.chestLegendPlus;
    const effTransPerRun = sc.expectedDropsPerRun.killTranscendentPlus * partyDropMult + sc.expectedDropsPerRun.chestTranscendentPlus;
    const effMythicPerRun = effTransPerRun * 0.2;
    const effGoldPerRun = sc.expectedTotalGoldPerRun * partyGoldMult;
    const legendPlusPerHour = clearable
      ? (effLegendPerRun / cycleSec) * 3600
      : 0;
    const transcendentPlusPerHour = clearable
      ? (effTransPerRun / cycleSec) * 3600
      : 0;
    const mythicPlusPerHour = clearable
      ? (effMythicPerRun / cycleSec) * 3600
      : 0;
    const goldPerHour = clearable
      ? Math.round((effGoldPerRun / cycleSec) * 3600)
      : 0;
    const trXpPerHour = clearable
      ? Math.round((sc.riftXp / cycleSec) * 3600)
      : 0;
    const trLevelsPerHour = (clearable && hasTrEligible && trXpPerHour > 0)
      ? round(trLevelsGainedFromXp(avgTrLevel, trXpPerHour), 2)
      : 0;
    const farmingIndexPerHour = clearable
      ? (effTransPerRun * sc.dropLevelQualityWeight / cycleSec) * 3600
      : 0;

    return {
      floor,
      scaling: sc,
      effectivePartyDps: Math.round(effectivePartyDps),
      rawPartyDpsBeforeGap: Math.round(partyDpsBase),
      levelGap,
      levelGapDmgRedPct: round(levelGapDmgRed * 100, 1),
      lethalityIndex: round(lethalityIndex, 2),
      wipeRisk,
      expectedRevives,
      revivePenaltySec,
      clearTimeSec: round(clearTimeSec, 1),
      clearable,
      cutType,
      cutLabel,
      legendPlusPerHour: round(legendPlusPerHour, 2),
      transcendentPlusPerHour: round(transcendentPlusPerHour, 3),
      mythicPlusPerHour: round(mythicPlusPerHour, 3),
      goldPerHour,
      riftXpPerRun: sc.riftXp,
      trXpPerHour,
      trLevelsPerHour,
      farmingIndexPerHour: round(farmingIndexPerHour, 4),
      memberContribs,
    };
  }

  // 1단 ~ maxSearchFloor 전수 스캔 (초고스펙 파티가 150단도 여유 클리어하면 최대 220단까지 자동 확장)
  const evals = [];
  let searchLimit = Math.max(60, Math.trunc(Number(maxSearchFloor) || 150));
  for (let f = 1; f <= searchLimit; f += 1) {
    const ev = evalFloor(f);
    evals.push(ev);
    if (f === searchLimit && ev.clearable && searchLimit < 220) {
      searchLimit = Math.min(220, searchLimit + 30);
    }
    if (!ev.clearable && f >= 30 && ev.clearTimeSec > 480) break;
  }

  // 여유컷 (<= 180s 최대 단수)
  const comfortCandidates = evals.filter(e => e.clearable && e.clearTimeSec <= RIFT_CONSTANTS.COMFORT_MAX_SEC);
  const comfortEv = comfortCandidates.length > 0 ? comfortCandidates[comfortCandidates.length - 1] : null;

  // 최소컷 (240s < t <= 300s 등반 한계; 해당 밴드에 정확히 걸치는 단수가 없으면 <= 300s 최대 단수)
  const clearableAll = evals.filter(e => e.clearable);
  const minBandCandidates = clearableAll.filter(e => e.clearTimeSec > RIFT_CONSTANTS.MIN_CUT_MIN_SEC && e.clearTimeSec <= RIFT_CONSTANTS.MIN_CUT_MAX_SEC);
  const minEv = minBandCandidates.length > 0
    ? minBandCandidates[minBandCandidates.length - 1]
    : (clearableAll.length > 0 ? clearableAll[clearableAll.length - 1] : null);

  // 추천 사냥(파밍) 단수:
  // - 초월 성장 가능 파티(hasTrEligible): 정규화 가중 조화평균(장비 55 : 초월XP 45 × trEligibleRatio) + 생존 안전 가드로
  //   초월 경험치와 초월·신화 아이템을 골고루 확보하는 균형 단수 자동 산출
  // - 초월 만렙(Lv.300) 또는 Lv.99 미만 미개방 파티: trEligibleRatio=0 → 순수 아이템(초월·신화/시간) 최대 단수로 자동 전환
  const farmPool = clearableAll.filter(e => e.clearTimeSec <= RIFT_CONSTANTS.MIN_CUT_MIN_SEC);
  const effectiveFarmPool = farmPool.length > 0 ? farmPool : clearableAll;
  let recItemEv = null;
  let recTrXpEv = null;
  for (const e of effectiveFarmPool) {
    if (!recItemEv || e.farmingIndexPerHour > recItemEv.farmingIndexPerHour + 1e-6) {
      recItemEv = e;
    }
    if (!recTrXpEv || e.trXpPerHour > recTrXpEv.trXpPerHour) {
      recTrXpEv = e;
    }
  }

  const peakItemIdx = Math.max(1e-9, recItemEv?.farmingIndexPerHour || 1);
  const peakTrXpIdx = Math.max(1e-9, recTrXpEv?.trXpPerHour || 1);
  const BASE_TR_XP_WEIGHT = 0.45;
  const wTrXp = BASE_TR_XP_WEIGHT * trEligibleRatio;
  const wItem = 1 - wTrXp;

  for (const e of evals) {
    const iNorm = e.clearable ? (e.farmingIndexPerHour / peakItemIdx) : 0;
    const xNorm = e.clearable ? (e.trXpPerHour / peakTrXpIdx) : 0;
    const lethGuard = e.lethalityIndex > 0.88 ? clamp(1 - (e.lethalityIndex - 0.88) * 1.5, 0.55, 1.0) : 1.0;
    e.itemEfficiencyPct = round(iNorm * 100, 1);
    e.trXpEfficiencyPct = round(xNorm * 100, 1);
    e.balancedScore = !e.clearable
      ? 0
      : (wTrXp <= 0
          ? iNorm
          : (1 / (wItem / Math.max(1e-9, iNorm) + wTrXp / Math.max(1e-9, xNorm))) * lethGuard);
  }

  let recEv = null;
  for (const e of effectiveFarmPool) {
    if (!recEv || e.balancedScore > recEv.balancedScore + 1e-6) {
      recEv = e;
    }
  }
  const peakBalancedScore = Math.max(1e-9, recEv?.balancedScore || 1);

  // 목표 단수 평가 (지정 없으면 추천 단수 또는 1단)
  const desiredFloor = targetFloor != null && Number.isFinite(Number(targetFloor))
    ? Math.max(1, Math.trunc(Number(targetFloor)))
    : (recEv?.floor ?? 1);
  const targetEv = evals.find(e => e.floor === desiredFloor) ?? (() => {
    const ev = evalFloor(desiredFloor);
    const iNorm = ev.clearable ? (ev.farmingIndexPerHour / peakItemIdx) : 0;
    const xNorm = ev.clearable ? (ev.trXpPerHour / peakTrXpIdx) : 0;
    const lethGuard = ev.lethalityIndex > 0.88 ? clamp(1 - (ev.lethalityIndex - 0.88) * 1.5, 0.55, 1.0) : 1.0;
    ev.itemEfficiencyPct = round(iNorm * 100, 1);
    ev.trXpEfficiencyPct = round(xNorm * 100, 1);
    ev.balancedScore = !ev.clearable
      ? 0
      : (wTrXp <= 0
          ? iNorm
          : (1 / (wItem / Math.max(1e-9, iNorm) + wTrXp / Math.max(1e-9, xNorm))) * lethGuard);
    return ev;
  })();

  // 단수별 비교표 행 포맷터
  const formatRow = ev => ({
    floor: ev.floor,
    cutType: ev.floor === recEv?.floor ? 'recommended' : ev.cutType,
    cutLabel: ev.floor === recEv?.floor ? '추천' : ev.cutLabel,
    baseCutLabel: ev.cutLabel,
    isComfortCut: ev.floor === comfortEv?.floor,
    isRecommended: ev.floor === recEv?.floor,
    isRecommendedItem: ev.floor === recItemEv?.floor,
    isMinCut: ev.floor === minEv?.floor,
    enemyLevel: ev.scaling.enemyLevel,
    dropLevel: ev.scaling.dropLevel,
    mobHpMult: ev.scaling.mobHpMult,
    mobAtkMult: ev.scaling.mobAtkMult,
    totalHpMultVsFloor1: ev.scaling.totalHpMultVsFloor1,
    totalHpMultVsFloor16: ev.scaling.totalHpMultVsFloor16,
    eliteRatePct: ev.scaling.eliteRatePct,
    bossMaxHp: ev.scaling.bossMaxHp,
    legendaryGradeMult: ev.scaling.legendaryGradeMult,
    isGradeMultCapped: ev.scaling.isGradeMultCapped,
    shardChancePct: ev.scaling.shardChancePct,
    expectedLegendPlusPerRun: ev.scaling.expectedDropsPerRun.legendPlus,
    expectedTranscendentPlusPerRun: ev.scaling.expectedDropsPerRun.transcendentPlus,
    expectedMythicPlusPerRun: ev.scaling.expectedDropsPerRun.mythicPlus,
    rewardMult: ev.scaling.rewardMult,
    effectivePartyDps: ev.effectivePartyDps,
    levelGap: ev.levelGap,
    levelGapDmgRedPct: ev.levelGapDmgRedPct,
    lethalityIndex: ev.lethalityIndex,
    wipeRisk: ev.wipeRisk,
    expectedRevives: ev.expectedRevives,
    clearTimeSec: ev.clearTimeSec,
    clearable: ev.clearable,
    legendPlusPerHour: ev.legendPlusPerHour,
    transcendentPlusPerHour: ev.transcendentPlusPerHour,
    mythicPlusPerHour: ev.mythicPlusPerHour,
    goldPerHour: ev.goldPerHour,
    riftXpPerRun: ev.riftXpPerRun,
    trXpPerHour: ev.trXpPerHour,
    trLevelsPerHour: ev.trLevelsPerHour,
    isRecommendedTrXp: ev.floor === recTrXpEv?.floor,
    itemEfficiencyPct: ev.itemEfficiencyPct ?? 0,
    trXpEfficiencyPct: ev.trXpEfficiencyPct ?? 0,
    balancedScore: round(ev.balancedScore ?? 0, 4),
    farmingIndexPerHour: ev.farmingIndexPerHour,
    farmingIndexScore: ev.clearable ? round(Math.min(100, ((ev.balancedScore ?? 0) / peakBalancedScore) * 100), 1) : 0,
  });

  // 비교표 구간 생성: 핵심 단수(추천/장비최적/초월최적/여유/최소/목표 + 주변 단수) 정렬·중복 제거
  const tableFloors = new Set();
  const pivotLo = Math.max(1, Math.min(recEv?.floor ?? 1, recItemEv?.floor ?? 1, comfortEv?.floor ?? 1) - 10);
  const pivotHi = Math.min(evals[evals.length - 1]?.floor ?? 30, (minEv?.floor ?? 15) + 5);
  const span = pivotHi - pivotLo;
  const step = span > 28 ? 3 : (span > 16 ? 2 : 1);
  for (let f = pivotLo; f <= pivotHi; f += step) tableFloors.add(f);
  for (const keyF of [comfortEv?.floor, recEv?.floor, recItemEv?.floor, recTrXpEv?.floor, minEv?.floor, desiredFloor, 16, 40, 70, 100]) {
    if (keyF && keyF >= 1 && keyF <= Math.max(pivotHi + 4, desiredFloor)) {
      if (keyF <= pivotHi + 4 || keyF === desiredFloor) tableFloors.add(keyF);
    }
  }
  const floorTable = [...tableFloors]
    .sort((a, b) => a - b)
    .map(f => evals.find(e => e.floor === f) ?? evalFloor(f))
    .map(formatRow);

  // 추천 단수 해설 문구 생성 (초월 경험치 + 초월·신화 아이템 균형 파밍 기준)
  let recReason = '현재 스펙으로는 대균열 1단 클리어가 어렵습니다. 캐릭터 레벨·무기 강화 후 재도전해 주세요.';
  if (recEv) {
    const parts = [];
    if (wTrXp > 0) {
      parts.push(`장비·초월XP 균형 추천 (장비 ${recEv.itemEfficiencyPct}% · 초월XP ${recEv.trXpEfficiencyPct}%)`);
    } else if (allTrMaxed) {
      parts.push('초월 만렙(Lv.300) · 순수 초월·신화 아이템 효율 최대');
    } else if (recEv.scaling.dropLevel === 99) {
      parts.push('99제 초월·신화 파밍 구간');
    } else {
      parts.push(`${recEv.scaling.dropLevel}제 장비 구간(16단부터 99제 초월·신화 개방)`);
    }
    parts.push(`예상 ${recEv.clearTimeSec}초 (초월+ ${recEv.transcendentPlusPerHour.toFixed(2)}/시 · 신화+ ${recEv.mythicPlusPerHour.toFixed(2)}/시${wTrXp > 0 && recEv.trLevelsPerHour > 0 ? ` · 초월 +${recEv.trLevelsPerHour.toFixed(2)}렙/시` : ''})`);
    if (recEv.floor >= 100) {
      parts.push(wTrXp > 0
        ? '100단 이후 초월·신화 3.00× 상한 · 초월 XP 균형 반영'
        : '100단에서 초월·신화 확률 배수 3.00× 상한 도달 — 초과 등반은 파밍 비효율');
    } else if (wTrXp > 0 && recItemEv && recTrXpEv) {
      parts.push(`장비 특화 ${recItemEv.floor}단 ↔ 초월 특화 ${recTrXpEv.floor}단 사이 최적 균형`);
    } else if (minEv && minEv.floor > recEv.floor) {
      const minLossPct = minEv.farmingIndexPerHour > 0
        ? round(((recEv.farmingIndexPerHour - minEv.farmingIndexPerHour) / minEv.farmingIndexPerHour) * 100, 1)
        : 0;
      if (minLossPct > 1) {
        parts.push(`최소컷(${minEv.floor}단) 대비 시간당 초월·신화 효율 +${minLossPct}%`);
      }
    }
    recReason = parts.join(' · ');
  }

  const refForSummary = targetEv ?? recEv ?? evals[0];
  const totalEffDps = refForSummary.memberContribs.reduce((s, c) => s + c.effDps, 0) || 1;
  const memberContributions = refForSummary.memberContribs.map(mc => ({
    heroId: mc.member.heroId,
    name: mc.member.name,
    aspect: mc.member.aspect,
    aspectName: mc.member.aspectName,
    role: mc.member.role,
    isSupport: mc.member.isSupport,
    level: mc.member.level,
    trLevel: mc.member.trLevel ?? 0,
    trUnspent: mc.member.trUnspent ?? 0,
    specSource: mc.member.specSource,
    specRatioPct: round(mc.ratioObj.ratio * 100, 2),
    ownDps: Math.round(mc.ownDps),
    synergyDps: Math.round(mc.synergyDps ?? 0),
    ampProvidedPct: mc.ampProvidedPct,
    effectiveContribDps: Math.round(mc.effDps),
    dpsSharePct: round((mc.effDps / totalEffDps) * 100, 1),
    realAttackSpeedWeight: mc.ratioObj.realAttackSpeedWeight,
    weaponUniqueMultPct: round(((mc.ratioObj.weaponUniqueMult ?? 1) - 1) * 100, 2),
    weaponUniqueAmpPct: round(mc.ratioObj.weaponUniqueAmpPct ?? 0, 2),
    weaponUniques: mc.member.uniqueImpact?.details ?? [],
  }));

  const supportAmpPct = round(
    memberContributions.reduce((s, c) => s + c.ampProvidedPct, 0),
    1,
  );

  return {
    status: 'ready',
    engineVersion: PARTY_CONV_VERSION,
    runOverheadSec,
    partySummary: {
      members: uniqueMembers,
      memberCount: uniqueMembers.length,
      supportCount,
      avgLevel,
      avgTrLevel,
      minTrLevel,
      maxTrLevel,
      allTrMaxed,
      trEligibleCount,
      trEligibleRatio: round(trEligibleRatio, 2),
      hasTrEligible,
      trNextNeedXp,
      specMode,
      partyDpsAtRefFloor: refForSummary.effectivePartyDps,
      refFloor: refForSummary.floor,
      supportAmpPct,
      sustainScore,
      sustainGrade,
      warnings,
      memberContributions,
    },
    comfortCut: comfortEv ? {
      floor: comfortEv.floor,
      clearTimeSec: comfortEv.clearTimeSec,
      cutLabel: '여유',
      inIdealBand120To180: comfortEv.clearTimeSec >= RIFT_CONSTANTS.COMFORT_IDEAL_MIN_SEC && comfortEv.clearTimeSec <= RIFT_CONSTANTS.COMFORT_MAX_SEC,
      dropLevel: comfortEv.scaling.dropLevel,
      mobHpMult: comfortEv.scaling.mobHpMult,
      mobAtkMult: comfortEv.scaling.mobAtkMult,
      legendaryGradeMult: comfortEv.scaling.legendaryGradeMult,
      expectedLegendPlusPerRun: comfortEv.scaling.expectedDropsPerRun.legendPlus,
      expectedTranscendentPlusPerRun: comfortEv.scaling.expectedDropsPerRun.transcendentPlus,
      expectedMythicPlusPerRun: comfortEv.scaling.expectedDropsPerRun.mythicPlus,
      legendPlusPerHour: comfortEv.legendPlusPerHour,
      transcendentPlusPerHour: comfortEv.transcendentPlusPerHour,
      mythicPlusPerHour: comfortEv.mythicPlusPerHour,
      goldPerHour: comfortEv.goldPerHour,
      riftXpPerRun: comfortEv.riftXpPerRun,
      trXpPerHour: comfortEv.trXpPerHour,
      trLevelsPerHour: comfortEv.trLevelsPerHour,
      farmingIndexPerHour: comfortEv.farmingIndexPerHour,
      note: comfortEv.clearTimeSec < 120
        ? `2분 미만 초고속 주회 (${comfortEv.clearTimeSec}초)`
        : `2~3분 안정 파밍 구간 (${comfortEv.clearTimeSec}초)`,
    } : null,
    minCut: minEv ? {
      floor: minEv.floor,
      clearTimeSec: minEv.clearTimeSec,
      cutLabel: '최소',
      inBand240To300: minEv.clearTimeSec > RIFT_CONSTANTS.MIN_CUT_MIN_SEC && minEv.clearTimeSec <= RIFT_CONSTANTS.MIN_CUT_MAX_SEC,
      dropLevel: minEv.scaling.dropLevel,
      mobHpMult: minEv.scaling.mobHpMult,
      mobAtkMult: minEv.scaling.mobAtkMult,
      legendaryGradeMult: minEv.scaling.legendaryGradeMult,
      expectedLegendPlusPerRun: minEv.scaling.expectedDropsPerRun.legendPlus,
      expectedTranscendentPlusPerRun: minEv.scaling.expectedDropsPerRun.transcendentPlus,
      expectedMythicPlusPerRun: minEv.scaling.expectedDropsPerRun.mythicPlus,
      legendPlusPerHour: minEv.legendPlusPerHour,
      transcendentPlusPerHour: minEv.transcendentPlusPerHour,
      mythicPlusPerHour: minEv.mythicPlusPerHour,
      goldPerHour: minEv.goldPerHour,
      riftXpPerRun: minEv.riftXpPerRun,
      trXpPerHour: minEv.trXpPerHour,
      trLevelsPerHour: minEv.trLevelsPerHour,
      farmingIndexPerHour: minEv.farmingIndexPerHour,
      note: `제한시간 300초 내 등반 한계 (${minEv.clearTimeSec}초)`,
    } : null,
    recommendedFarming: recEv ? {
      floor: recEv.floor,
      mode: wTrXp > 0 ? 'balanced' : 'itemOnly',
      itemWeight: round(wItem, 3),
      trXpWeight: round(wTrXp, 3),
      itemEfficiencyPct: recEv.itemEfficiencyPct ?? 100,
      trXpEfficiencyPct: recEv.trXpEfficiencyPct ?? 0,
      balancedScore: round(recEv.balancedScore ?? 0, 4),
      clearTimeSec: recEv.clearTimeSec,
      cutLabel: recEv.cutLabel,
      dropLevel: recEv.scaling.dropLevel,
      mobHpMult: recEv.scaling.mobHpMult,
      mobAtkMult: recEv.scaling.mobAtkMult,
      legendaryGradeMult: recEv.scaling.legendaryGradeMult,
      expectedLegendPlusPerRun: recEv.scaling.expectedDropsPerRun.legendPlus,
      expectedTranscendentPlusPerRun: recEv.scaling.expectedDropsPerRun.transcendentPlus,
      expectedMythicPlusPerRun: recEv.scaling.expectedDropsPerRun.mythicPlus,
      legendPlusPerHour: recEv.legendPlusPerHour,
      transcendentPlusPerHour: recEv.transcendentPlusPerHour,
      mythicPlusPerHour: recEv.mythicPlusPerHour,
      goldPerHour: recEv.goldPerHour,
      riftXpPerRun: recEv.riftXpPerRun,
      trXpPerHour: recEv.trXpPerHour,
      trLevelsPerHour: recEv.trLevelsPerHour,
      farmingIndexPerHour: recEv.farmingIndexPerHour,
      gainVsComfortPct: (comfortEv && comfortEv.balancedScore > 0)
        ? round(((recEv.balancedScore - comfortEv.balancedScore) / comfortEv.balancedScore) * 100, 1)
        : 0,
      reason: recReason,
    } : null,
    recommendedItem: recItemEv ? {
      floor: recItemEv.floor,
      clearTimeSec: recItemEv.clearTimeSec,
      cutLabel: recItemEv.cutLabel,
      transcendentPlusPerHour: recItemEv.transcendentPlusPerHour,
      mythicPlusPerHour: recItemEv.mythicPlusPerHour,
      goldPerHour: recItemEv.goldPerHour,
      trXpPerHour: recItemEv.trXpPerHour,
      trLevelsPerHour: recItemEv.trLevelsPerHour,
      farmingIndexPerHour: recItemEv.farmingIndexPerHour,
    } : null,
    recommendedTrXp: recTrXpEv ? {
      floor: recTrXpEv.floor,
      clearTimeSec: recTrXpEv.clearTimeSec,
      cutLabel: recTrXpEv.cutLabel,
      riftXpPerRun: recTrXpEv.riftXpPerRun,
      trXpPerHour: recTrXpEv.trXpPerHour,
      trLevelsPerHour: recTrXpEv.trLevelsPerHour,
      transcendentPlusPerHour: recTrXpEv.transcendentPlusPerHour,
      mythicPlusPerHour: recTrXpEv.mythicPlusPerHour,
      goldPerHour: recTrXpEv.goldPerHour,
      vsRecPct: (recEv && recEv.trXpPerHour > 0)
        ? round(((recTrXpEv.trXpPerHour - recEv.trXpPerHour) / recEv.trXpPerHour) * 100, 1)
        : 0,
      reason: `안정 주회(≤240초) 중 시간당 초월 경험치 최대 · 판당 ${recTrXpEv.riftXpPerRun.toLocaleString('ko-KR')} XP (단수당 ×1.12)${hasTrEligible && recTrXpEv.trLevelsPerHour > 0 ? ` · 초월 Lv.${avgTrLevel} 기준 시간당 +${recTrXpEv.trLevelsPerHour.toFixed(2)}레벨` : ''}`,
    } : null,
    targetEvaluation: formatRow(targetEv),
    floorTable,
    calibration: {
      modelVersion: PARTY_CONV_VERSION,
      rift100AnchorHp: RIFT_CONSTANTS.RIFT100_ANCHOR_TOTAL_HP,
      exactSimMatch: exactSim
        ? { matched: true, simClearTimeSec: exactSim.clearTimeSec ?? null, simDps: exactSim.dps ?? null, simRank: exactSim.rank ?? null }
        : null,
    },
  };
}

// ============================================================================
// 6. 월드 보스 6인 조합 환산컷 엔진 (5대 보스 × Step 0~7)
// ============================================================================

/**
 * 3. 월드 보스 6인 조합 환산컷 평가 (5대 월드 보스 × Step 0~7)
 * - PCK r102 원문 규칙 100% 반영:
 *   * 정원 6인(`RAID_SIZE = 6`), 제한시간 600초(`WbConst.TIME_LIMIT = 600.0`)
 *   * 보스 상성 배율: 약점2 `1.3x` / 중립 `1.0x` / 강점2 `0.7x` (`Aspect.WEAK_MULT/STRONG_MULT`)
 *   * Step 0~7 정확한 HP(10.75M ~ 55.0B), 방어(532.5~1,440), 마저(399.38~1,080), 레벨(30/50/70/99)
 *   * 광역 포효 3초 스턴 + 30마리 쫄 웨이브 처리 가동률(`0.825`) 반영
 */
export function evaluateWorldBoss6PartyCut({
  members = [],
  parsedSave = null,
  heroStatsById = null,
  simContext = null,
  bossId = null,
} = {}) {
  const uniqueMembers = [];
  for (const rawId of Array.isArray(members) ? members : []) {
    const id = String(rawId ?? '');
    if (HERO_BENCH_30[id] && !uniqueMembers.includes(id)) uniqueMembers.push(id);
    if (uniqueMembers.length >= WB_RAID_SIZE) break;
  }

  if (uniqueMembers.length === 0) {
    return {
      status: 'empty',
      message: '월드 보스 6인 환산컷을 계산하려면 캐릭터를 선택해 주세요.',
      partySummary: null,
      bosses: [],
      bossMap: {},
      selectedBoss: null,
    };
  }

  const resolved = uniqueMembers.map(id => resolveMemberSpec(id, { parsedSave, heroStatsById, target: 'boss' }));
  const supportCount = resolved.filter(m => m.isSupport).length;
  const avgLevel = Math.round(resolved.reduce((s, m) => s + m.level, 0) / resolved.length);
  const avgTrLevel = Math.round(resolved.reduce((s, m) => s + Number(m.trLevel ?? 0), 0) / resolved.length);
  const saveCount = resolved.filter(m => m.specSource === 'save').length;
  const specMode = saveCount === resolved.length ? 'save' : (saveCount > 0 ? 'mixed' : 'standard');

  const warnings = [];
  if (resolved.length < WB_RAID_SIZE) {
    warnings.push(`월드 보스 정원은 6명입니다 (현재 ${resolved.length}명 편성). 남은 ${WB_RAID_SIZE - resolved.length}자리를 채우면 파티 화력이 크게 상승합니다.`);
  }
  if (supportCount === 0) {
    warnings.push('보조(힐러)가 0명입니다. 60초 주기 대붕괴(storm) + 잔류 화상(linger) 전체 피해 때문에 왜곡(Step 3+) 단계 생존이 매우 어렵습니다.');
  } else if (supportCount >= 4) {
    warnings.push(`보조 캐릭터가 ${supportCount}명으로 많아 딜러 비중이 부족합니다 (일반적으로 1~2보조 + 4~5딜러 권장).`);
  }

  // 다중 보조 시너지 체감 공식 (1보조 95%, 2보조 85%, 3보조 62%, 4+보조 45% — 버프/취약 중첩 한계 반영)
  const multiSupEfficiency = supportCount <= 1
    ? 0.95
    : (supportCount === 2 ? 0.85 : (supportCount === 3 ? 0.62 : 0.45));

  // 주어진 보스(또는 중립)와 특정 Step에서의 6인 파티 DPS 계산
  function evalBossAtStep(bossDef, stepObj) {
    const ratios = resolved.map(m => computeHeroSpecRatio(m, 'wb', stepObj.defense, stepObj.mres));

    const armorPartyCap = computePartyArmorAmpCap(resolved.map((m, i) => ({
      heroId: m.heroId,
      isSupport: m.isSupport,
      basicShare: ratios[i].armorProfile?.basicShare ?? 0.2,
      skillShare: ratios[i].armorProfile?.skillShare ?? 0.8,
      directShare: ratios[i].armorProfile?.directShare ?? 0.9,
      armorPartyGroups: ratios[i].armorPartyGroups,
      supportReadiness: m.isSupport ? ratios[i].supportReadiness : 1.0,
    })));

    let supAmpSum = 0;
    const rawMembers = resolved.map((m, i) => {
      const aMult = bossDef
        ? (bossDef.weakAspects.includes(m.aspect) ? WB_WEAK_MULT : (bossDef.strongAspects.includes(m.aspect) ? WB_STRONG_MULT : 1.0))
        : 1.0;
      const matchupTag = aMult > 1 ? 'weakAdvantage' : (aMult < 1 ? 'strongPenalty' : 'neutral');
      const ownBaseNoArmor = m.bench.wbDps * ratios[i].ratio * aMult;
      const armorMemberAmp = armorPartyCap.perMemberAmp[i] ?? 0;
      const ownBaseDps = ownBaseNoArmor * (1 + armorMemberAmp);
      const baseAmp = m.isSupport ? (m.bench.wbAmpPct / 100) * ratios[i].supportReadiness : 0;
      const wepAmp = ((ratios[i].weaponUniqueAmpPct || 0) / 100) * (m.isSupport ? ratios[i].supportReadiness : 1.0);
      const amp = baseAmp + wepAmp;
      supAmpSum += amp;
      return {
        member: m,
        ratioObj: ratios[i],
        aMult,
        matchupTag,
        ownBaseNoArmor,
        armorMemberAmp,
        ownBaseDps,
        amp,
      };
    });

    const dealerAmpMult = 1 + supAmpSum * multiSupEfficiency;
    const supportSelfAmpMult = 1 + Math.min(0.45, supAmpSum * multiSupEfficiency * 0.20);

    // 0-보조 파티는 왜곡(Step 3+)에서 대붕괴 생존 패널티 적용
    const noSupportPenalty = (supportCount === 0 && stepObj.isDistorted) ? 0.72 : 1.0;

    let totalBossDps = 0;
    const armorAllyCredit = new Array(rawMembers.length).fill(0);
    const memberContribs = rawMembers.map((rm, idx) => {
      const roleMult = rm.member.isSupport ? supportSelfAmpMult : dealerAmpMult;
      const boostedOwn = rm.ownBaseDps * roleMult;
      const liveOwn = boostedOwn * WB_REAL_UPTIME_FACTOR * noSupportPenalty;
      totalBossDps += liveOwn;
      const armorAddedLive = (rm.ownBaseNoArmor * rm.armorMemberAmp) * roleMult * WB_REAL_UPTIME_FACTOR * noSupportPenalty;
      const shares = armorPartyCap.perTargetSourceShare[idx] || [];
      let selfArmorLive = 0;
      for (let s = 0; s < rawMembers.length; s += 1) {
        const sh = shares[s] ?? 0;
        if (sh <= 0) continue;
        if (s === idx) selfArmorLive += armorAddedLive * sh;
        else armorAllyCredit[s] += armorAddedLive * sh;
      }
      return { ...rm, liveOwn, selfArmorLive };
    });

    // 보조가 딜러들에게 더해 준 간접 증폭 DPS를 기여도 분해에 병기
    const totalDealerRawLive = rawMembers
      .filter(rm => !rm.member.isSupport)
      .reduce((s, rm) => s + rm.ownBaseNoArmor * WB_REAL_UPTIME_FACTOR * noSupportPenalty, 0);
    const totalAddedAmpDps = totalDealerRawLive * (dealerAmpMult - 1);

    const contributions = memberContribs.map((mc, idx) => {
      const ampShareDps = (supAmpSum > 0 && mc.amp > 0) ? totalAddedAmpDps * (mc.amp / supAmpSum) : 0;
      const armorShareDps = armorAllyCredit[idx] ?? 0;
      // 효과 기여 DPS (보존 법칙: sum(effectiveContribDps) === totalBossDps):
      // - 딜러: 본인 순수(증폭 전) + 자기방어구 + 타인제공 방어구증폭
      // - 보조: 본인 순수(자기역할배율, 타인방어구 제외) + 자기방어구 + 부여 증폭량(스킬/무기 + 방어구)
      const baseOwnForContrib = mc.member.isSupport
        ? mc.ownBaseNoArmor * supportSelfAmpMult * WB_REAL_UPTIME_FACTOR * noSupportPenalty
        : mc.ownBaseNoArmor * WB_REAL_UPTIME_FACTOR * noSupportPenalty;
      const effectiveContribDps = baseOwnForContrib + mc.selfArmorLive + ampShareDps + armorShareDps;
      return {
        heroId: mc.member.heroId,
        name: mc.member.name,
        aspect: mc.member.aspect,
        aspectName: mc.member.aspectName,
        role: mc.member.role,
        isSupport: mc.member.isSupport,
        level: mc.member.level,
        trLevel: mc.member.trLevel ?? 0,
        trUnspent: mc.member.trUnspent ?? 0,
        specSource: mc.member.specSource,
        specRatioPct: round(mc.ratioObj.ratio * 100, 2),
        aspectMult: mc.aMult,
        matchupTag: mc.matchupTag,
        ownDps: Math.round(mc.liveOwn),
        ampProvidedPct: round(mc.amp * 100, 1),
        ampContribDps: Math.round(ampShareDps),
        effectiveContribDps: Math.round(effectiveContribDps),
        dpsSharePct: 0,
        weaponUniqueMultPct: round(((mc.ratioObj.weaponUniqueMult ?? 1) - 1) * 100, 2),
        weaponUniqueAmpPct: round(mc.ratioObj.weaponUniqueAmpPct ?? 0, 2),
        weaponUniques: mc.member.uniqueImpact?.details ?? [],
      };
    });
    const contribSum = contributions.reduce((s, c) => s + c.effectiveContribDps, 0) || 1;
    for (const c of contributions) {
      c.dpsSharePct = round((c.effectiveContribDps / contribSum) * 100, 1);
    }

    const partyDps = Math.max(1, totalBossDps);
    const clearTimeSec = stepObj.maxHp / partyDps + WB_OPENING_OVERHEAD_SEC;
    const clearable = clearTimeSec <= WB_TIME_LIMIT_SEC;
    const isComfort = clearTimeSec <= WB_COMFORT_TIME_SEC;
    const dpsRatioPct = round((partyDps / stepObj.requiredDps600s) * 100, 1);

    return {
      partyDps: Math.round(partyDps),
      supportAmpPct: round((dealerAmpMult - 1) * 100, 1),
      clearTimeSec: round(clearTimeSec, 1),
      clearable,
      isComfort,
      cutType: isComfort ? 'comfort' : (clearable ? 'min' : 'fail'),
      cutLabel: isComfort ? '여유' : (clearable ? '최소' : '불가'),
      dpsRatioPct,
      contributions,
    };
  }

  // 중립 Step 7 기준 파티 요약
  const neutralEval = evalBossAtStep(null, WORLD_BOSS_STEPS[7]);
  const sustainRaw = resolved.reduce((s, m) => s + m.bench.riftSustain, 0) / resolved.length;
  const wbSustainScore = clamp(sustainRaw + (supportCount === 0 ? -30 : supportCount === 1 ? 8 : 16), 15, 99.9);
  const sustainGrade = wbSustainScore >= 85 ? 'S' : (wbSustainScore >= 75 ? 'A' : (wbSustainScore >= 62 ? 'B' : (wbSustainScore >= 48 ? 'C' : 'D')));

  const bosses = WORLD_BOSS_DEFS.map(bDef => {
    const stepRows = WORLD_BOSS_STEPS.map(st => {
      const ev = evalBossAtStep(bDef, st);
      return {
        step: st.step,
        tierName: st.tierName,
        stepName: st.stepName,
        label: st.label,
        isDistorted: st.isDistorted,
        level: st.level,
        riftStage: st.riftStage,
        bossHp: st.maxHp,
        addHp: st.addHp,
        defense: st.defense,
        mres: st.mres,
        requiredDps600s: st.requiredDps600s,
        comfortRequiredDps360s: st.comfortRequiredDps360s,
        partyDps: ev.partyDps,
        dpsRatioPct: ev.dpsRatioPct,
        clearTimeSec: ev.clearTimeSec,
        clearable: ev.clearable,
        cutType: ev.cutType,
        cutLabel: ev.cutLabel,
        _contribs: ev.contributions,
      };
    });

    const comfortSteps = stepRows.filter(s => s.cutType === 'comfort');
    const clearSteps = stepRows.filter(s => s.clearable);
    const comfortBest = comfortSteps.length > 0 ? comfortSteps[comfortSteps.length - 1] : null;
    const minBest = clearSteps.length > 0 ? clearSteps[clearSteps.length - 1] : null;
    const focusStep = minBest ?? stepRows[0];
    const nextStep = minBest
      ? (minBest.step < stepRows.length - 1 ? stepRows[minBest.step + 1] : null)
      : stepRows[0];

    const weakCount = focusStep._contribs.filter(c => c.matchupTag === 'weakAdvantage').length;
    const strongCount = focusStep._contribs.filter(c => c.matchupTag === 'strongPenalty').length;
    const neutralCount = focusStep._contribs.length - weakCount - strongCount;
    const weightedAspectMult = neutralEval.partyDps > 0
      ? round(stepRows[7].partyDps / neutralEval.partyDps, 3)
      : 1.0;

    return {
      bossId: bDef.id,
      name: bDef.name,
      shortName: bDef.shortName,
      ownAspect: bDef.ownAspect,
      ownAspectName: ASPECT_NAMES[bDef.ownAspect],
      weakAspects: bDef.weakAspects,
      weakAspectNames: bDef.weakAspects.map(a => ASPECT_NAMES[a]),
      strongAspects: bDef.strongAspects,
      strongAspectNames: bDef.strongAspects.map(a => ASPECT_NAMES[a]),
      weakMult: WB_WEAK_MULT,
      strongMult: WB_STRONG_MULT,
      timeLimitSec: WB_TIME_LIMIT_SEC,
      comfortTimeLimitSec: WB_COMFORT_TIME_SEC,
      effectivePartyDps: focusStep.partyDps,
      matchupSummary: {
        weakCount,
        neutralCount,
        strongCount,
        weightedAspectMult,
      },
      comfortCutStep: comfortBest ? comfortBest.step : -1,
      comfortCutLabel: comfortBest ? comfortBest.label : '도달 불가',
      comfortClearTimeSec: comfortBest ? comfortBest.clearTimeSec : null,
      minCutStep: minBest ? minBest.step : -1,
      minCutLabel: minBest ? minBest.label : '도달 불가',
      minClearTimeSec: minBest ? minBest.clearTimeSec : null,
      focusStepDpsRatioPct: focusStep.dpsRatioPct,
      nextStepNum: nextStep ? nextStep.step : null,
      nextStepLabel: nextStep ? nextStep.label : '최종 단계 완주',
      nextStepDpsRatioPct: nextStep ? nextStep.dpsRatioPct : 100,
      nextStepRequiredDps: nextStep ? nextStep.requiredDps600s : null,
      nextStepClearTimeSec: nextStep ? nextStep.clearTimeSec : null,
      steps: stepRows.map(({ _contribs, ...rest }) => rest),
      memberContributions: focusStep._contribs,
    };
  });

  const bossMap = Object.fromEntries(bosses.map(b => [b.bossId, b]));
  const selectedBoss = (bossId && bossMap[bossId]) ? bossMap[bossId] : bosses[0];

  return {
    status: 'ready',
    engineVersion: PARTY_CONV_VERSION,
    partySummary: {
      members: uniqueMembers,
      memberCount: uniqueMembers.length,
      isFull6: uniqueMembers.length === WB_RAID_SIZE,
      supportCount,
      avgLevel,
      avgTrLevel,
      specMode,
      neutralPartyDps: neutralEval.partyDps,
      supportAmpPct: neutralEval.supportAmpPct,
      sustainGrade,
      warnings,
    },
    bosses,
    bossMap,
    selectedBoss,
    calibration: {
      modelVersion: PARTY_CONV_VERSION,
      realUptimeFactor: WB_REAL_UPTIME_FACTOR,
      weakMult: WB_WEAK_MULT,
      strongMult: WB_STRONG_MULT,
      timeLimitSec: WB_TIME_LIMIT_SEC,
      hasSimContext: Boolean(simContext),
    },
  };
}

// ============================================================================
// 7. 보유/표준 풀 기반 최적 파티 추천기 (월드 보스 6인 · 대균열 4인 · 동급 육성 프로젝션)
// ============================================================================

// ============================================================================
// 7-A. 보유 전용 신화 무기(grade >= 7) 기반 동급 육성 프로젝션 헬퍼
// ============================================================================

const SYM_AFFIX_MIRROR = Object.freeze({
  phys_pct: 'mag_pct',
  mag_pct: 'phys_pct',
  phys_flat: 'mag_flat',
  mag_flat: 'phys_flat',
  str: 'int',
  int: 'str',
  skill_area_phys: 'skill_area_mag',
  skill_area_mag: 'skill_area_phys',
});

function buildOptimalProjectedTrAlloc(totalPts, isPhysical) {
  const alloc = {};
  let rem = Math.max(0, Math.min(TR_CONSTANTS.MAX_LEVEL, Math.trunc(Number(totalPts) || 0)));
  const tierPriorities = [
    [isPhysical ? 'phys_pct' : 'mag_pct', 'crit_chance'],
    ['crit_dmg', isPhysical ? 'phys_flat' : 'mag_flat'],
    ['boss_dmg', 'cdr', 'elite_dmg'],
    ['dmg_amp', 'final_out', 'asp_dmg_all'],
  ];
  for (let ti = 0; ti < TR_TIERS.length && rem > 0; ti += 1) {
    const tierIds = TR_TIERS[ti];
    const pref = tierPriorities[ti].filter(id => tierIds.includes(id));
    const rest = tierIds.filter(id => !pref.includes(id));
    const order = [...pref, ...rest];
    const needNext = ti < TR_TIERS.length - 1 ? Math.min(rem, TR_CONSTANTS.GATE_PER_TIER) : rem;
    let spentInTier = 0;
    for (const sid of order) {
      if (rem <= 0) break;
      const cur = alloc[sid] || 0;
      const add = ti < TR_TIERS.length - 1
        ? Math.min(TR_CONSTANTS.CAP_PER_STAT - cur, Math.max(0, needNext - spentInTier), rem)
        : Math.min(TR_CONSTANTS.CAP_PER_STAT - cur, rem);
      if (add > 0) {
        alloc[sid] = cur + add;
        rem -= add;
        spentInTier += add;
      }
      if (ti < TR_TIERS.length - 1 && spentInTier >= needNext) break;
    }
  }
  for (let ti = TR_TIERS.length - 1; ti >= 0 && rem > 0; ti -= 1) {
    const tierIds = TR_TIERS[ti];
    const pref = tierPriorities[ti].filter(id => tierIds.includes(id));
    for (const sid of pref) {
      if (rem <= 0) break;
      const cur = alloc[sid] || 0;
      const add = Math.min(TR_CONSTANTS.CAP_PER_STAT - cur, rem);
      if (add > 0) {
        alloc[sid] = cur + add;
        rem -= add;
      }
    }
  }
  return alloc;
}

function mirrorParsedEquipmentItem(item, donorIsPhys, targetIsPhys, donorAspect, targetAspect) {
  if (!item) return null;
  if (donorIsPhys === targetIsPhys && donorAspect === targetAspect) return item;
  const lines = (item.lines || []).map(l => {
    let nextId = l.affixId;
    if (donorIsPhys !== targetIsPhys && SYM_AFFIX_MIRROR[nextId]) nextId = SYM_AFFIX_MIRROR[nextId];
    if (donorAspect !== targetAspect && nextId === `asp_dmg_${donorAspect}`) nextId = `asp_dmg_${targetAspect}`;
    if (nextId === l.affixId) return l;
    const def = itemAffixes[nextId];
    return def ? { ...l, affixId: nextId, stat: def.stat, name: def.name, fmt: def.fmt } : l;
  });
  return { ...item, lines };
}

function collectOwnedExclusiveWeapons(parsedSave, minGrade = 7) {
  if (!parsedSave) return new Map();
  const byHero = new Map();
  const seenKey = new Set();
  const push = (it, location, ownerHeroId = null) => {
    if (!it || it.slot !== 'weapon' || !it.isExclusive || !it.exclusiveHeroId) return;
    if (Number(it.grade ?? 0) < minGrade) return;
    if (!HERO_BENCH_30[it.exclusiveHeroId]) return;
    const key = it.gid ? `gid:${it.gid}` : `${location}:${it.baseId}:${it.grade}:${it.itemLevel}:${it.enhancement}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    const list = byHero.get(it.exclusiveHeroId) || [];
    list.push({ item: it, location, ownerHeroId });
    byHero.set(it.exclusiveHeroId, list);
  };

  for (const [hid, eq] of Object.entries(parsedSave.equipment || {})) {
    const hName = HERO_MAP.get(hid)?.name ?? hid;
    push(eq?.weapon, `장착(${hName})`, hid);
  }
  for (const it of parsedSave.inventory || []) push(it, '가방', null);
  for (const it of parsedSave.stash || []) push(it, '창고', null);

  for (const list of byHero.values()) {
    list.sort((a, b) => (
      (b.item.grade - a.item.grade)
      || (b.item.itemLevel - a.item.itemLevel)
      || ((b.item.engravings?.length ?? 0) - (a.item.engravings?.length ?? 0))
      || ((b.item.lines?.length ?? 0) - (a.item.lines?.length ?? 0))
      || (b.item.enhancement - a.item.enhancement)
    ));
  }
  return byHero;
}

function simulateRaisedExclusiveHero(parsedSave, heroId, weaponItem, {
  coreHeroIds = [],
  coreLevel = 99,
  coreTrLevel = 0,
  target = 'rift',
} = {}) {
  const hero = HERO_MAP.get(heroId);
  const bench = HERO_BENCH_30[heroId];
  if (!hero || !bench || !weaponItem) return null;

  const isHybrid = Boolean(bench.isHybrid);
  const isPhys = !bench.isMag && !isHybrid;
  const validCores = coreHeroIds.filter(id => parsedSave?.progress?.[id] && HERO_BENCH_30[id]);
  const donorId = validCores.find(id => (!HERO_BENCH_30[id].isMag) === (isPhys || isHybrid)) || validCores[0] || heroId;
  const donorHero = HERO_MAP.get(donorId) || hero;
  const donorIsPhys = !(HERO_BENCH_30[donorId]?.isMag ?? !isPhys);
  const donorProg = parsedSave?.progress?.[donorId] || {};
  const prevProg = parsedSave?.progress?.[heroId] || {
    level: 1,
    alloc: {},
    passives: {},
    ranks: {},
    activeLoadout: [],
    tr: { level: 0, alloc: {}, spent: 0, available: 0 },
  };

  const targetLv = Math.max(Number(prevProg.level || 1), coreLevel, Number(weaponItem.itemLevel || 1));
  const donorAllocSum = Object.values(donorProg?.alloc || {}).reduce((s, v) => s + Number(v || 0), 0);
  const prevAllocSum = Object.values(prevProg?.alloc || {}).reduce((s, v) => s + Number(v || 0), 0);
  const totalAllocPts = Math.max(prevAllocSum, donorAllocSum, Math.min(490, targetLv * 5));
  const alloc = { strength: 0, intelligence: 0, agility: 0, vitality: 0, luck: 0, intuition: 0 };
  const prioKeys = isHybrid
    ? ['luck', 'intelligence', 'strength', 'intuition']
    : (isPhys ? ['luck', 'strength', 'intuition', 'agility'] : ['luck', 'intelligence', 'intuition', 'agility']);
  let remAlloc = totalAllocPts;
  for (const k of prioKeys) {
    if (remAlloc <= 0) break;
    const give = Math.min(200, remAlloc);
    alloc[k] = give;
    remAlloc -= give;
  }

  const passives = { ...(prevProg.passives || {}) };
  const passiveLv = targetLv >= 50 ? 10 : Math.max(1, Math.floor(targetLv / 5));
  for (let pi = 1; pi <= 4; pi += 1) {
    const pid = `${heroId}_p${pi}`;
    passives[pid] = Math.max(Number(passives[pid] || 0), passiveLv);
  }

  const exclRec = weaponItem.uniqueId ? EXCLUSIVE_WEAPON_UNIQUE_IMPACTS[weaponItem.uniqueId] : null;
  const prevLoadout = Array.isArray(prevProg.activeLoadout) ? prevProg.activeLoadout.filter(Boolean) : [];
  const linkedSkillMissing = Boolean(exclRec?.skillId && (!prevLoadout.length || !prevLoadout.includes(exclRec.skillId)));
  const baseLoadout = prevLoadout.length >= 3
    ? [...prevLoadout]
    : (hero.skills || []).slice(0, 4).map(s => s.id);
  if (exclRec?.skillId && !baseLoadout.includes(exclRec.skillId)) {
    if (baseLoadout.length >= 4) baseLoadout[baseLoadout.length - 1] = exclRec.skillId;
    else baseLoadout.push(exclRec.skillId);
  }
  const ranks = { ...(prevProg.ranks || {}) };
  const targetRank = targetLv >= 90 ? 14 : Math.max(1, Math.floor(targetLv / 7));
  for (const sid of baseLoadout) {
    ranks[sid] = Math.max(Number(ranks[sid] || 1), targetRank);
  }

  const trLv = Math.max(Number(prevProg.tr?.level || 0), targetLv >= 99 ? coreTrLevel : 0);
  const trAlloc = buildOptimalProjectedTrAlloc(trLv, isPhys);
  const trSpent = Object.values(trAlloc).reduce((s, v) => s + v, 0);

  const donorEq = parsedSave?.equipment?.[donorId] || {};
  const raisedEq = {
    weapon: weaponItem,
    helmet: mirrorParsedEquipmentItem(donorEq.helmet, donorIsPhys, isPhys, donorHero.aspect, hero.aspect),
    armor: mirrorParsedEquipmentItem(donorEq.armor, donorIsPhys, isPhys, donorHero.aspect, hero.aspect),
    gloves: mirrorParsedEquipmentItem(donorEq.gloves, donorIsPhys, isPhys, donorHero.aspect, hero.aspect),
    boots: mirrorParsedEquipmentItem(donorEq.boots, donorIsPhys, isPhys, donorHero.aspect, hero.aspect),
    accessory: mirrorParsedEquipmentItem(donorEq.accessory, donorIsPhys, isPhys, donorHero.aspect, hero.aspect),
  };

  const simParsed = {
    ...parsedSave,
    owned: parsedSave.owned?.includes(heroId) ? parsedSave.owned : [...(parsedSave.owned || []), heroId],
    progress: {
      ...(parsedSave.progress || {}),
      [heroId]: {
        ...prevProg,
        level: targetLv,
        alloc,
        passives,
        ranks,
        activeLoadout: baseLoadout,
        tr: {
          ...(prevProg.tr || {}),
          level: trLv,
          alloc: trAlloc,
          spent: trSpent,
          available: Math.max(0, trLv - trSpent),
        },
      },
    },
    equipment: {
      ...(parsedSave.equipment || {}),
      [heroId]: raisedEq,
    },
  };

  const evalTarget = target === 'boss' ? 'boss' : 'rift';
  const fe = createHeroFastEvaluator(simParsed, heroId, { target: evalTarget });
  const asIsEval = fe.evalLoadout(raisedEq);
  const optWep = fe.optimizeSingleItem('weapon', weaponItem, raisedEq, {
    targetEnhancement: 15,
    rollFactor: 1.0,
    transferSeals: false,
  });
  const feBoss = evalTarget === 'boss'
    ? fe
    : createHeroFastEvaluator(simParsed, heroId, { target: 'boss' });
  const bossEval = feBoss.evalLoadout({ ...raisedEq, weapon: optWep.simulatedItem });

  const avgRankMult = baseLoadout.length > 0
    ? baseLoadout.reduce((s, sid) => s + (1 + 0.1 * skillRankSteps(ranks[sid] ?? 1)), 0) / baseLoadout.length / 2.3
    : 1.0;
  const lowLvScale = targetLv < 50 ? (0.65 + 0.35 * ((targetLv - 1) / 49)) : 1.0;
  const exclEngCount = clamp(
    (optWep.simulatedItem.isExclusive && optWep.simulatedItem.uniqueId ? 1 : 0)
    + (optWep.simulatedItem.engravings?.filter(e => e.heroId === heroId).length ?? 0),
    0,
    3,
  );

  const override = {
    level: targetLv,
    trLevel: trLv,
    trSpent,
    trUnspent: Math.max(0, trLv - trSpent),
    specSource: 'projected',
    hasOwnedMythicExclusive: true,
    projectedWeaponName: weaponItem.displayName || weaponItem.name,
    stats: optWep.evalResult.stats,
    effects: optWep.evalResult.effects,
    uniqueImpact: optWep.evalResult.dpsModel.uniqueImpact,
    bossUniqueImpact: bossEval.dpsModel.uniqueImpact,
    dpsModel: optWep.evalResult.dpsModel,
    activeLoadout: baseLoadout,
    skillRankMult: avgRankMult * lowLvScale,
    exclEngCount,
  };

  return {
    heroId,
    donorId,
    donorName: donorHero.name,
    targetLv,
    trLv,
    linkedSkillId: exclRec?.skillId ?? null,
    linkedSkillMissing,
    asIsDps120: Math.round(asIsEval.dpsModel.dps120),
    upgradedDps120: Math.round(optWep.evalResult.dpsModel.dps120),
    uniqueDelta120Pct: round(optWep.evalResult.dpsModel.uniqueImpact?.deltaUnique120Pct ?? 0, 2),
    uniquePartyAmpPct: round(optWep.evalResult.dpsModel.uniqueImpact?.partyAmp120Pct ?? 0, 2),
    recommendedReforge: optWep.recommendedReforge ?? null,
    simulatedWeapon: optWep.simulatedItem,
    override,
  };
}

/**
 * 보유 캐릭터 중 미육성(저레벨·미착용) 캐릭터를 현재 계정의 주력 상위 캐릭터 평균 스펙으로
 * 동급 육성 가정한 `heroStatsById` 맵을 생성한다. (이미 육성된 주력 캐릭터는 실제 세이브 스펙 유지)
 * - 해당 캐릭터의 전용 신화(grade >= 7) 무기를 보유(장착/가방/창고) 중이라면 실제 무기 스펙(+15·재련·고유옵)을 정밀 반영한다.
 */
export function buildProjectedSaveStatsForOwned(parsedSave, { target = 'boss' } = {}) {
  const owned = Array.isArray(parsedSave?.owned)
    ? parsedSave.owned.filter(id => HERO_BENCH_30[id])
    : [];
  if (!owned.length) return { heroStatsById: {}, coreLevel: 99, coreTrLevel: 0, coreHeroIds: [], projectedHeroIds: [], mythicWeaponHeroIds: [] };

  const actuals = owned.map(id => {
    const actual = computeHeroActualStats(parsedSave, id, { target });
    const prog = parsedSave?.progress?.[id] || {};
    const lv = Number(actual?.hero?.level ?? prog.level ?? 1);
    const trLv = Number(actual?.hero?.trLevel ?? prog.tr?.level ?? 0);
    const bench = HERO_BENCH_30[id];
    const mainAtk = bench.isHybrid
      ? (Number(actual?.stats?.phys_atk ?? 100) * 0.55 + Number(actual?.stats?.mag_atk ?? 100) * 0.45)
      : (bench.isMag ? Number(actual?.stats?.mag_atk ?? 100) : Number(actual?.stats?.phys_atk ?? 100));
    const lo = (prog.activeLoadout ?? []).filter(Boolean);
    const avgRankMult = lo.length > 0
      ? lo.reduce((s, sid) => s + (1 + 0.1 * skillRankSteps(prog.ranks?.[sid] ?? 1)), 0) / lo.length / 2.3
      : (lv >= 50 ? 1.0 : 0.65);
    const wep = actual?.equipped?.weapon;
    const equippedCount = Object.values(actual?.equipped || {}).filter(Boolean).length;
    const exclEngCount =
      (wep?.isExclusive && wep.uniqueId ? 1 : 0)
      + (wep?.engravings?.filter(e => e.heroId === id).length ?? 0);
    return { id, lv, trLv, mainAtk, equippedCount, stats: actual.stats, effects: actual.effects, avgRankMult, exclEngCount };
  });

  // 실제 장비가 갖춰진 주력(최상위 주공 45% 이상 · 4부위 이상 장착)을 우선 선별해 장비 해제 캐릭터(스텔라 등)의 평균 왜곡 차단
  const topMainAtk = Math.max(100, ...actuals.map(x => x.mainAtk));
  const gearedHighCores = actuals
    .filter(x => x.lv >= 50 && x.mainAtk >= topMainAtk * 0.45 && x.equippedCount >= 4)
    .sort((a, b) => (b.mainAtk - a.mainAtk) || (b.equippedCount - a.equippedCount) || (b.trLv - a.trLv))
    .slice(0, 4);
  const atkHighCores = actuals
    .filter(x => x.lv >= 50 && x.mainAtk >= topMainAtk * 0.45)
    .sort((a, b) => (b.mainAtk - a.mainAtk) || (b.trLv - a.trLv))
    .slice(0, 4);
  actuals.sort((a, b) => (b.lv - a.lv) || (b.mainAtk - a.mainAtk) || (b.trLv - a.trLv));
  const cores = gearedHighCores.length > 0
    ? gearedHighCores
    : (atkHighCores.length > 0 ? atkHighCores : actuals.slice(0, Math.min(4, actuals.length)));
  const coreHeroIds = cores.map(x => x.id);
  const avg = fn => cores.reduce((s, x) => s + fn(x), 0) / cores.length;

  const coreLevel = Math.max(1, Math.round(avg(x => x.lv)));
  const coreTrLevel = Math.max(0, Math.round(avg(x => x.trLv)));
  const coreMainAtk = Math.max(100, avg(x => x.mainAtk));
  const coreAvgRank = clamp(avg(x => x.avgRankMult), 0.65, 1.0);
  const coreExclEng = Math.round(clamp(avg(x => x.exclEngCount), 0, 3));
  const coreAspectOut = Math.max(
    0,
    avg(x => Math.max(0, Number(x.stats.aspect_out ?? 0) - (x.id === 'via' ? 0.25 : 0))),
  );
  const coreDmgAmp = Math.max(
    0,
    avg(x => Math.max(0, Number(x.stats.dmg_amp ?? 0) - (x.id === 'rozelin' ? 0.40 : (x.id === 'stella' ? 0.15 : 0)))),
  );

  // 주력 영웅들의 방어구·장신구 비무기 고유옵션/세트 평균 배율에 가장 가까운 대표 비무기 effects 추출
  const NON_WEP_UNIQUE_RE = /^u_(helm|armor|glove|boot|acc)_/;
  const coreNonWeaponEntries = cores.map(c => {
    const rawU = c.effects?.uniques || {};
    const nwUniques = {};
    for (const [uid, uObj] of Object.entries(rawU)) {
      if (NON_WEP_UNIQUE_RE.test(uid)) nwUniques[uid] = uObj;
    }
    const nwEff = {
      uniques: nwUniques,
      setCounts: { ...(c.effects?.setCounts || {}) },
      conditionalEffects: [],
    };
    const nwMult = computeNonWeaponGearMultipliers(c.id, nwEff, target === 'boss' ? 'boss' : 'rift').nonWeaponSkill120;
    return { nwEff, nwMult };
  });
  const avgCoreNwMult = coreNonWeaponEntries.length > 0
    ? coreNonWeaponEntries.reduce((s, e) => s + e.nwMult, 0) / coreNonWeaponEntries.length
    : 1.0;
  const templateEffects = coreNonWeaponEntries.length > 0
    ? coreNonWeaponEntries.reduce((best, cur) => (
      Math.abs(cur.nwMult - avgCoreNwMult) < Math.abs(best.nwMult - avgCoreNwMult) ? cur : best
    )).nwEff
    : { uniques: {}, setCounts: {}, conditionalEffects: [] };

  const mythicExclMap = collectOwnedExclusiveWeapons(parsedSave, 7);

  const templateStats = {
    phys_atk: coreMainAtk,
    mag_atk: coreMainAtk,
    crit_chance: clamp(avg(x => Number(x.stats.crit_chance ?? 0.05)), 0.05, 1.0),
    crit_mult: Math.max(1.5, avg(x => Number(x.stats.crit_mult ?? 1.5))),
    boss_dmg: Math.max(0, avg(x => Number(x.stats.boss_dmg ?? 0))),
    elite_dmg: Math.max(0, avg(x => Number(x.stats.elite_dmg ?? 0))),
    normal_dmg: Math.max(0, avg(x => Number(x.stats.normal_dmg ?? 0))),
    dmg_amp: coreDmgAmp,
    aspect_out: coreAspectOut,
    final_out: Math.max(1.0, avg(x => Number(x.stats.final_out ?? 1.0))),
    cdr: clamp(avg(x => Number(x.stats.cdr ?? 0)), 0, 0.75),
    atk_speed: Math.max(1.0, avg(x => Number(x.stats.atk_speed ?? 1.0))),
    max_hp: Math.max(1500, avg(x => Number(x.stats.max_hp ?? 1500))),
    defense: Math.max(80, avg(x => Number(x.stats.defense ?? 100))),
    mres: Math.max(80, avg(x => Number(x.stats.mres ?? 100))),
    dmg_red: clamp(avg(x => Number(x.stats.dmg_red ?? 0.03)), 0, 0.85),
    heal_power: Math.max(0, avg(x => Number(x.stats.heal_power ?? 0))),
    skill_area_phys: Math.max(0, avg(x => Number(x.stats.skill_area_phys ?? 0))),
    skill_area_mag: Math.max(0, avg(x => Number(x.stats.skill_area_mag ?? 0))),
  };

  const heroStatsById = {};
  const projectedHeroIds = [];
  const mythicWeaponHeroIds = [];
  for (const item of actuals) {
    const ownedMythic = mythicExclMap.get(item.id)?.[0] || null;
    const isTrUnderbuilt = coreTrLevel >= 20 && item.trLv <= Math.max(0, coreTrLevel - 20) && item.mainAtk < coreMainAtk * 0.80;
    const isUnderbuilt = item.lv < Math.max(15, coreLevel - 15) || item.mainAtk < coreMainAtk * 0.45 || isTrUnderbuilt;
    if (!isUnderbuilt) continue;

    if (ownedMythic) {
      const raised = simulateRaisedExclusiveHero(parsedSave, item.id, ownedMythic.item, {
        coreHeroIds,
        coreLevel,
        coreTrLevel,
        target,
      });
      if (raised?.override) {
        heroStatsById[item.id] = raised.override;
        projectedHeroIds.push(item.id);
        mythicWeaponHeroIds.push(item.id);
        continue;
      }
    }

    const bench = HERO_BENCH_30[item.id];
    const isAlice = item.id === 'alice';
    const innateDmgAmp = item.id === 'rozelin' ? 0.40 : (item.id === 'stella' ? 0.15 : 0);
    const innateAspOut = item.id === 'via' ? 0.25 : 0;
    const projMagAtk = isAlice
      ? Math.round(coreMainAtk * (1 + templateStats.cdr))
      : (bench.isHybrid ? coreMainAtk : (bench.isMag ? coreMainAtk : Math.round(coreMainAtk * 0.25)));
    heroStatsById[item.id] = {
      level: coreLevel,
      trLevel: coreTrLevel,
      specSource: 'projected',
      stats: {
        ...templateStats,
        phys_atk: bench.isHybrid ? coreMainAtk : (bench.isMag ? Math.round(coreMainAtk * 0.25) : coreMainAtk),
        mag_atk: projMagAtk,
        cdr: isAlice ? 0 : templateStats.cdr,
        dmg_amp: templateStats.dmg_amp + innateDmgAmp,
        aspect_out: templateStats.aspect_out + innateAspOut,
      },
      effects: templateEffects,
      uniques: templateEffects.uniques,
      skillRankMult: coreAvgRank,
      exclEngCount: coreExclEng,
    };
    projectedHeroIds.push(item.id);
  }

  return {
    heroStatsById,
    coreLevel,
    coreTrLevel,
    coreHeroIds,
    projectedHeroIds,
    mythicWeaponHeroIds,
  };
}

/**
 * 보유 전용 신화/신화(改) 무기(`grade >= minGrade`, 기본 7) 캐릭터 육성 잠재력 진단기
 * - 장착/가방/창고 전체에서 전용 신화 무기를 자동 탐지
 * - 해당 캐릭터를 현재 주력 동급(레벨·스탯 490pt·패시브·초월 레벨·동일 공격타입 주력 5부위 방어구 + 보유 전용 신화 무기 +15강·1줄 재련)으로 육성했을 때
 *   대균열 4인 및 월드 보스 6인(5대 보스) 실전 화력·단수 상승폭과 최적 교체 자리를 정밀 계산한다.
 */
export function evaluateMythicExclusiveGrowthPotential({
  parsedSave = null,
  riftMembers = null,
  raidMembers = null,
  bossId = 'wb_aurel',
  minGrade = 7,
  simContext = null,
} = {}) {
  if (!parsedSave || !parsedSave.progress) {
    return { status: 'noSave', coreSpec: null, candidates: [] };
  }

  const mythicMap = collectOwnedExclusiveWeapons(parsedSave, minGrade);
  if (mythicMap.size === 0) {
    return { status: 'none', coreSpec: null, candidates: [] };
  }

  const activeRift = (Array.isArray(riftMembers) && riftMembers.length > 0 ? riftMembers : (parsedSave.party || []))
    .filter(id => HERO_BENCH_30[id])
    .slice(0, 4);
  const activeRaid = (Array.isArray(raidMembers) && raidMembers.length > 0 ? raidMembers : (parsedSave.raidParty || []))
    .filter(id => HERO_BENCH_30[id])
    .slice(0, WB_RAID_SIZE);

  const owned = Array.isArray(parsedSave.owned) ? parsedSave.owned.filter(id => HERO_BENCH_30[id]) : [];
  const corePool = activeRift.filter(id => parsedSave.progress[id]);
  const fallbackCores = owned
    .map(id => ({ id, lv: Number(parsedSave.progress[id]?.level || 1), tr: Number(parsedSave.progress[id]?.tr?.level || 0) }))
    .sort((a, b) => (b.lv - a.lv) || (b.tr - a.tr))
    .slice(0, 4)
    .map(x => x.id);
  const coreHeroIds = corePool.length >= 2 ? corePool : fallbackCores;
  const coreLevel = coreHeroIds.length > 0
    ? Math.max(1, Math.round(coreHeroIds.reduce((s, id) => s + Number(parsedSave.progress[id]?.level || 1), 0) / coreHeroIds.length))
    : 99;
  const coreTrLevel = coreHeroIds.length > 0
    ? Math.max(0, Math.round(coreHeroIds.reduce((s, id) => s + Number(parsedSave.progress[id]?.tr?.level || 0), 0) / coreHeroIds.length))
    : 0;

  const baseRiftEval = activeRift.length > 0
    ? evaluateRiftPartyCut({ members: activeRift, parsedSave, simContext })
    : null;
  const riftRefFloor = baseRiftEval?.partySummary?.refFloor ?? baseRiftEval?.recommendedFarming?.floor ?? 30;
  const baseRiftDps = Number(baseRiftEval?.partySummary?.partyDpsAtRefFloor ?? 0);

  const baseBossEval = activeRaid.length > 0
    ? evaluateWorldBoss6PartyCut({ members: activeRaid, parsedSave, simContext, bossId })
    : null;
  const baseNeutralBossDps = Number(baseBossEval?.partySummary?.neutralPartyDps ?? 0);
  const targetBossId = WORLD_BOSS_MAP.has(bossId) ? bossId : WORLD_BOSS_DEFS[0].id;
  const baseSelBoss = baseBossEval?.bossMap?.[targetBossId] ?? baseBossEval?.bosses?.[0] ?? null;

  const candidates = [];

  for (const [hid, wepEntries] of mythicMap.entries()) {
    const primary = wepEntries[0];
    const hero = HERO_MAP.get(hid);
    const bench = HERO_BENCH_30[hid];
    if (!hero || !bench) continue;

    const isOwned = owned.includes(hid);
    const prog = parsedSave.progress?.[hid] || null;
    const currentLevel = isOwned ? Number(prog?.level ?? 1) : 0;
    const currentTrLevel = isOwned ? Number(prog?.tr?.level ?? 0) : 0;
    const isAlreadyBuilt = Boolean(
      isOwned
      && currentLevel >= Math.max(1, coreLevel - 5)
      && (coreTrLevel < 15 || currentTrLevel >= coreTrLevel - 15)
      && (primary.item.enhancement >= 12),
    );

    const riftSim = simulateRaisedExclusiveHero(parsedSave, hid, primary.item, {
      coreHeroIds,
      coreLevel,
      coreTrLevel,
      target: 'rift',
    });
    const bossSim = simulateRaisedExclusiveHero(parsedSave, hid, primary.item, {
      coreHeroIds,
      coreLevel,
      coreTrLevel,
      target: 'boss',
    });
    if (!riftSim || !bossSim) continue;

    // 1) 대균열 4인 시뮬레이션 (현재 파티에 포함 시 제자리 육성, 미포함 시 보조 1명 유지 우선 교체 탐색)
    let riftSummary = null;
    if (baseRiftEval?.status === 'ready' && baseRiftDps > 0) {
      const inRift = activeRift.includes(hid);
      const riftTrials = [];
      if (inRift) {
        riftTrials.push({ replacedId: null, members: [...activeRift], sameRole: true });
      } else {
        for (let i = 0; i < activeRift.length; i += 1) {
          const outId = activeRift[i];
          const nextMembers = [...activeRift];
          nextMembers[i] = hid;
          const supAfter = nextMembers.filter(id => HERO_BENCH_30[id]?.isSup).length;
          if (supAfter === 0 && activeRift.some(id => HERO_BENCH_30[id]?.isSup)) continue;
          riftTrials.push({
            replacedId: outId,
            members: nextMembers,
            sameRole: Boolean(HERO_BENCH_30[outId]?.isSup) === bench.isSup,
          });
        }
      }

      const evalRiftTrial = t => {
        const ev = evaluateRiftPartyCut({
          members: t.members,
          parsedSave,
          heroStatsById: { [hid]: riftSim.override },
          simContext,
          targetFloor: riftRefFloor,
        });
        const nextDps = Number(ev?.targetEvaluation?.effectivePartyDps ?? ev?.partySummary?.partyDpsAtRefFloor ?? 0);
        const dpsDeltaPct = baseRiftDps > 0 ? round(((nextDps - baseRiftDps) / baseRiftDps) * 100, 1) : 0;
        const comfortBefore = baseRiftEval.comfortCut?.floor ?? 0;
        const comfortAfter = ev.comfortCut?.floor ?? 0;
        const recBefore = baseRiftEval.recommendedFarming?.floor ?? 0;
        const recAfter = ev.recommendedFarming?.floor ?? 0;
        const minBefore = baseRiftEval.minCut?.floor ?? 0;
        const minAfter = ev.minCut?.floor ?? 0;
        return {
          replacedId: t.replacedId,
          replacedName: t.replacedId ? (HERO_MAP.get(t.replacedId)?.name ?? t.replacedId) : null,
          sameRole: t.sameRole,
          members: t.members,
          dpsDeltaPct,
          comfortBefore,
          comfortAfter,
          comfortDelta: comfortAfter - comfortBefore,
          recBefore,
          recAfter,
          recDelta: recAfter - recBefore,
          minBefore,
          minAfter,
          minDelta: minAfter - minBefore,
        };
      };

      const evaluated = riftTrials.map(evalRiftTrial).sort((a, b) => (b.dpsDeltaPct - a.dpsDeltaPct) || (b.comfortDelta - a.comfortDelta));
      const bestSwap = evaluated[0] || null;
      const bestSameRoleSwap = evaluated.find(x => x.sameRole) || bestSwap;

      riftSummary = {
        inCurrentParty: inRift,
        donorName: riftSim.donorName,
        asIsDps120: riftSim.asIsDps120,
        upgradedDps120: riftSim.upgradedDps120,
        uniqueDelta120Pct: riftSim.uniqueDelta120Pct,
        uniquePartyAmpPct: riftSim.uniquePartyAmpPct,
        recommendedReforge: riftSim.recommendedReforge,
        bestSwap,
        bestSameRoleSwap,
        projectedOverride: riftSim.override,
        previewMembers: bestSwap?.members || activeRift,
      };
    }

    // 2) 월드 보스 6인 시뮬레이션 (5대 보스 상성·단계 돌파 동시 평가)
    let bossSummary = null;
    if (baseBossEval?.status === 'ready' && baseNeutralBossDps > 0) {
      const inRaid = activeRaid.includes(hid);
      const bossTrials = [];
      if (inRaid) {
        bossTrials.push({ replacedId: null, members: [...activeRaid], sameRole: true });
      } else {
        for (let i = 0; i < activeRaid.length; i += 1) {
          const outId = activeRaid[i];
          const nextMembers = [...activeRaid];
          nextMembers[i] = hid;
          const supAfter = nextMembers.filter(id => HERO_BENCH_30[id]?.isSup).length;
          if (supAfter === 0 && activeRaid.some(id => HERO_BENCH_30[id]?.isSup)) continue;
          bossTrials.push({
            replacedId: outId,
            members: nextMembers,
            sameRole: Boolean(HERO_BENCH_30[outId]?.isSup) === bench.isSup,
          });
        }
      }

      const evalBossTrial = t => {
        const ev = evaluateWorldBoss6PartyCut({
          members: t.members,
          parsedSave,
          heroStatsById: { [hid]: bossSim.override },
          simContext,
          bossId: targetBossId,
        });
        const nextNeutral = Number(ev?.partySummary?.neutralPartyDps ?? 0);
        const neutralDeltaPct = baseNeutralBossDps > 0 ? round(((nextNeutral - baseNeutralBossDps) / baseNeutralBossDps) * 100, 1) : 0;
        const selBoss = ev?.bossMap?.[targetBossId] ?? ev?.bosses?.[0] ?? null;
        const selectedBossDeltaPct = (baseSelBoss?.effectivePartyDps > 0 && selBoss)
          ? round(((selBoss.effectivePartyDps - baseSelBoss.effectivePartyDps) / baseSelBoss.effectivePartyDps) * 100, 1)
          : neutralDeltaPct;
        const fiveBossDeltas = (ev?.bosses || []).map(ba => {
          const bb = baseBossEval.bossMap?.[ba.bossId];
          const dPct = (bb?.effectivePartyDps > 0)
            ? round(((ba.effectivePartyDps - bb.effectivePartyDps) / bb.effectivePartyDps) * 100, 1)
            : 0;
          return {
            bossId: ba.bossId,
            shortName: ba.shortName,
            dpsDeltaPct: dPct,
            minBefore: bb?.minCutStep ?? -1,
            minAfter: ba.minCutStep ?? -1,
            stepDelta: (ba.minCutStep ?? -1) - (bb?.minCutStep ?? -1),
          };
        });
        const totalStepUp = fiveBossDeltas.reduce((s, x) => s + Math.max(0, x.stepDelta), 0);
        const bestBossHighlight = [...fiveBossDeltas].sort((a, b) => (b.stepDelta - a.stepDelta) || (b.dpsDeltaPct - a.dpsDeltaPct))[0] || null;
        return {
          replacedId: t.replacedId,
          replacedName: t.replacedId ? (HERO_MAP.get(t.replacedId)?.name ?? t.replacedId) : null,
          sameRole: t.sameRole,
          members: t.members,
          neutralDeltaPct,
          selectedBossDeltaPct,
          totalStepUp,
          bestBossHighlight,
          fiveBossDeltas,
        };
      };

      const evaluated = bossTrials.map(evalBossTrial).sort((a, b) => (b.neutralDeltaPct - a.neutralDeltaPct) || (b.totalStepUp - a.totalStepUp));
      const bestSwap = evaluated[0] || null;
      const bestSameRoleSwap = evaluated.find(x => x.sameRole) || bestSwap;

      bossSummary = {
        inCurrentParty: inRaid,
        donorName: bossSim.donorName,
        asIsDps120: bossSim.asIsDps120,
        upgradedDps120: bossSim.upgradedDps120,
        uniqueDelta120Pct: bossSim.uniqueDelta120Pct,
        uniquePartyAmpPct: bossSim.uniquePartyAmpPct,
        recommendedReforge: bossSim.recommendedReforge,
        bestSwap,
        bestSameRoleSwap,
        projectedOverride: bossSim.override,
        previewMembers: bestSwap?.members || activeRaid,
      };
    }

    // 3) 종합 육성 판정
    const riftGain = riftSummary?.bestSwap?.dpsDeltaPct ?? -999;
    const bossGain = bossSummary?.bestSwap?.neutralDeltaPct ?? -999;
    const bossPeak = bossSummary?.bestSwap?.bestBossHighlight?.dpsDeltaPct ?? -999;
    const bossSteps = bossSummary?.bestSwap?.totalStepUp ?? 0;
    const riftFloorUp = Math.max(0, riftSummary?.bestSwap?.comfortDelta ?? 0);
    const maxGain = Math.max(riftGain, bossGain);

    let verdict = 'keep_current';
    let verdictLabel = '현재 주력 유지 권장';
    if (maxGain >= 15 || bossSteps >= 1 || riftFloorUp >= 2) {
      verdict = 'must_raise';
      verdictLabel = isOwned ? '강력 육성 추천' : '영입·육성 강력 추천';
    } else if (maxGain >= 5 || riftFloorUp >= 1) {
      verdict = 'recommended';
      verdictLabel = isOwned ? '육성 추천' : '영입 시 육성 추천';
    } else if (bossPeak >= 15) {
      verdict = 'situational';
      verdictLabel = '약점 보스 특화 육성';
    }

    const reasonParts = [];
    if (riftSummary?.bestSwap && riftSummary.bestSwap.dpsDeltaPct > 1) {
      const s = riftSummary.bestSwap;
      const swapTxt = s.replacedName ? `${s.replacedName} 교체 시` : '현재 편성 육성 시';
      reasonParts.push(`대균열(${swapTxt}) DPS +${s.dpsDeltaPct.toFixed(1)}%${s.comfortDelta > 0 ? `(여유 +${s.comfortDelta}단)` : ''}`);
    }
    if (bossSummary?.bestSwap && bossSummary.bestSwap.neutralDeltaPct > 1) {
      const b = bossSummary.bestSwap;
      const swapTxt = b.replacedName ? `${b.replacedName} 교체 시` : '현재 편성 육성 시';
      const stepBosses = b.fiveBossDeltas.filter(x => x.stepDelta > 0).map(x => `${x.shortName} ${x.minAfter}단`);
      reasonParts.push(`월드보스(${swapTxt}) 중립 +${b.neutralDeltaPct.toFixed(1)}%${stepBosses.length ? ` · ${stepBosses.join('/')} 돌파` : ''}`);
    }
    const summaryReason = reasonParts.length > 0
      ? reasonParts.join(' · ')
      : '동급 육성 및 전무 +15·재련을 반영해도 현재 주력 파티 대비 화력 상승폭이 미미합니다.';

    candidates.push({
      heroId: hid,
      heroName: hero.name,
      role: bench.role,
      isSupport: bench.isSup,
      attackType: hero.attackType,
      aspect: hero.aspect,
      aspectName: ASPECT_NAMES[hero.aspect] ?? hero.aspect,
      isOwned,
      currentLevel,
      currentTrLevel,
      targetLevel: riftSim.targetLv,
      targetTrLevel: riftSim.trLv,
      isAlreadyBuilt,
      weapon: primary.item,
      weaponLocation: primary.location,
      weaponCount: wepEntries.length,
      linkedSkillId: riftSim.linkedSkillId,
      linkedSkillMissing: riftSim.linkedSkillMissing,
      verdict,
      verdictLabel,
      summaryReason,
      impactScore: Math.max(riftGain, 0) * 1.1 + Math.max(bossGain, 0) + bossSteps * 25 + riftFloorUp * 12,
      rift: riftSummary,
      boss: bossSummary,
    });
  }

  candidates.sort((a, b) => (Number(b.isOwned) - Number(a.isOwned)) || (b.impactScore - a.impactScore));

  return {
    status: 'ready',
    minGrade,
    coreSpec: {
      coreLevel,
      coreTrLevel,
      coreHeroIds,
    },
    candidates,
  };
}

/**
 * 활성 풀에서 선택된 월드 보스(또는 5보스 평균) 기준 최고 화력·도달 단수 6인 조합 탐색
 * - 보스 약점(1.3x) · 강점(0.7x) · 보조 증폭 시너지 · 실제 장비/고유옵션 전부 반영
 */
export function recommendBestWorldBoss6Party({
  poolHeroIds = null,
  bossId = 'wb_vargon',
  parsedSave = null,
  heroStatsById = null,
  simContext = null,
  preferAllBossAvg = false,
} = {}) {
  const allIds = Object.keys(HERO_BENCH_30);
  const ownedFallback = Array.isArray(parsedSave?.owned) && parsedSave.owned.length > 0 ? parsedSave.owned : null;
  const rawPool = Array.isArray(poolHeroIds) && poolHeroIds.length > 0 ? poolHeroIds : (ownedFallback || allIds);
  const pool = [...new Set(rawPool.filter(id => HERO_BENCH_30[id]))];
  const targetSize = Math.min(WB_RAID_SIZE, pool.length);
  if (targetSize === 0) {
    return { members: [], bossId, dps: 0, evaluation: null, bossEval: null };
  }
  if (pool.length <= targetSize) {
    const ev = evaluateWorldBoss6PartyCut({ members: pool, parsedSave, heroStatsById, simContext, bossId });
    const b = ev.bossMap?.[bossId] || ev.bosses?.[0] || null;
    return {
      members: pool,
      bossId: b?.bossId || bossId,
      dps: b?.effectivePartyDps ?? 0,
      comfortCutStep: b?.comfortCutStep ?? -1,
      minCutStep: b?.minCutStep ?? -1,
      evaluation: ev,
      bossEval: b,
    };
  }

  const scoreEval = ev => {
    if (!ev || ev.status !== 'ready') return -1;
    if (preferAllBossAvg) {
      const sumStep = ev.bosses.reduce((s, b) => s + Math.max(0, b.minCutStep + 1) * 10 + Math.max(0, b.comfortCutStep + 1), 0);
      const avgDps = ev.bosses.reduce((s, b) => s + (b.effectivePartyDps || 0), 0) / Math.max(1, ev.bosses.length);
      return sumStep * 1e9 + avgDps;
    }
    const b = ev.bossMap?.[bossId] || ev.bosses?.[0];
    if (!b) return -1;
    return (b.minCutStep + 2) * 1e11 + (b.comfortCutStep + 2) * 1e9 + (b.effectivePartyDps || 0);
  };

  // 단독 기여 사전 정렬 (보스 상성 + 실제/표준 스펙 반영)
  const singles = pool.map(id => {
    const ev = evaluateWorldBoss6PartyCut({ members: [id], parsedSave, heroStatsById, simContext, bossId });
    const b = ev.bossMap?.[bossId] || ev.bosses?.[0];
    const m = b?.memberContributions?.[0];
    return {
      id,
      isSup: Boolean(m?.isSupport ?? HERO_BENCH_30[id].isSup),
      ownDps: Number(m?.ownDps ?? 0),
      amp: Number(m?.ampProvidedPct ?? 0),
      score: preferAllBossAvg
        ? (ev.bosses || []).reduce((s, bx) => s + (bx.effectivePartyDps || 0), 0)
        : Number(b?.effectivePartyDps ?? 0),
    };
  });

  const sups = singles.filter(s => s.isSup).sort((a, b) => (b.amp * 5e4 + b.score) - (a.amp * 5e4 + a.score));
  const dealers = singles.filter(s => !s.isSup).sort((a, b) => b.score - a.score);

  const evalCache = new Map();
  const evalMembers = mem => {
    const key = [...mem].sort().join('|');
    if (evalCache.has(key)) return evalCache.get(key);
    const ev = evaluateWorldBoss6PartyCut({ members: mem, parsedSave, heroStatsById, simContext, bossId });
    const res = { score: scoreEval(ev), ev };
    evalCache.set(key, res);
    return res;
  };

  let best = { members: pool.slice(0, targetSize), score: -1, ev: null };

  // 1~2보조 + 4~5딜러 우선 탐색 (딜러 풀이 부족한 경우에만 3보조 시드 추가)
  const seedSupCounts = dealers.length >= targetSize - 2 ? [1, 2] : [1, 2, 3];
  const maxAllowedSups = dealers.length >= targetSize - 3 ? 3 : targetSize;
  for (const supCnt of seedSupCounts) {
    if (sups.length < supCnt) continue;
    let cur = [
      ...sups.slice(0, supCnt).map(x => x.id),
      ...dealers.slice(0, targetSize - supCnt).map(x => x.id),
    ];
    for (const s of singles) {
      if (cur.length >= targetSize) break;
      if (!cur.includes(s.id)) cur.push(s.id);
    }
    let curRes = evalMembers(cur);
    let improved = true;
    let guard = 0;
    while (improved && guard < 12) {
      improved = false;
      guard += 1;
      for (let i = 0; i < cur.length; i++) {
        let bestSwap = null;
        for (const cand of pool) {
          if (cur.includes(cand)) continue;
          const next = [...cur];
          next[i] = cand;
          const nextSupCnt = next.filter(id => HERO_BENCH_30[id]?.isSup).length;
          if (nextSupCnt > maxAllowedSups) continue;
          const r = evalMembers(next);
          if (r.score > (bestSwap ? bestSwap.score : curRes.score + 1)) {
            bestSwap = { next, ...r };
          }
        }
        if (bestSwap) {
          cur = bestSwap.next;
          curRes = { score: bestSwap.score, ev: bestSwap.ev };
          improved = true;
        }
      }
    }
    if (curRes.score > best.score) {
      best = { members: cur, score: curRes.score, ev: curRes.ev };
    }
  }

  // 보기 좋게 딜러 → 보조(기여도 내림차순) 순 정렬
  const bEval = best.ev?.bossMap?.[bossId] || best.ev?.bosses?.[0] || null;
  const contribMap = new Map((bEval?.memberContributions || []).map(c => [c.heroId, c]));
  const ordered = [...best.members].sort((a, b) => {
    const ca = contribMap.get(a);
    const cb = contribMap.get(b);
    const supDiff = Number(Boolean(ca?.isSupport)) - Number(Boolean(cb?.isSupport));
    if (supDiff !== 0) return supDiff;
    return Number(cb?.effectiveContribDps ?? 0) - Number(ca?.effectiveContribDps ?? 0);
  });

  return {
    members: ordered,
    bossId: bEval?.bossId || bossId,
    dps: bEval?.effectivePartyDps ?? 0,
    comfortCutStep: bEval?.comfortCutStep ?? -1,
    minCutStep: bEval?.minCutStep ?? -1,
    evaluation: best.ev,
    bossEval: bEval,
  };
}

/**
 * 활성 풀에서 대균열 4인 최고 효율/도달 단수 조합 탐색 (보조 1명 이상 우선)
 */
export function recommendBestRift4Party({
  poolHeroIds = null,
  parsedSave = null,
  heroStatsById = null,
  simContext = null,
} = {}) {
  const allIds = Object.keys(HERO_BENCH_30);
  const ownedFallback = Array.isArray(parsedSave?.owned) && parsedSave.owned.length > 0 ? parsedSave.owned : null;
  const rawPool = Array.isArray(poolHeroIds) && poolHeroIds.length > 0 ? poolHeroIds : (ownedFallback || allIds);
  const pool = [...new Set(rawPool.filter(id => HERO_BENCH_30[id]))];
  const targetSize = Math.min(4, pool.length);
  if (targetSize === 0) return { members: [], evaluation: null };

  // 표준 30명 모드 + simContext 정본 시뮬이 있으면 최상위 시뮬 조합을 시드로 활용
  const poolSet = new Set(pool);
  const simSeeds = [];
  if (!parsedSave && !heroStatsById && Array.isArray(simContext?.rows)) {
    for (const r of simContext.rows) {
      if (Array.isArray(r.members) && r.members.length === 4 && r.members.every(id => poolSet.has(id))) {
        simSeeds.push(r.members);
        if (simSeeds.length >= 6) break;
      }
    }
  }

  const scoreRift = ev => {
    if (!ev || ev.status !== 'ready') return -1;
    const minF = ev.minCut?.floor ?? 0;
    const recF = ev.recommendedFarming?.floor ?? 0;
    const comF = ev.comfortCut?.floor ?? 0;
    const lph = ev.recommendedFarming?.legendPlusPerHour ?? 0;
    const partyDps = ev.partySummary?.partyDpsAtRefFloor ?? 0;
    const minT = ev.minCut?.clearTimeSec ?? 300;
    const comT = ev.comfortCut?.clearTimeSec ?? 180;
    // 여유컷·최소컷·추천사냥 단수와 실전 파티 DPS를 균형 반영
    let sc = (comF * 0.55 + minF * 0.45) * 1e6
      + recF * 2e4
      + Math.log10(Math.max(10, partyDps)) * 5e4
      + lph * 50
      - comT * 5
      - minT * 1;

    // 보유 실스펙 탐색 시 딜러(비보조) 자리에 극도로 저스펙 캐릭터(EHP 꼼수용 탱커/미육성)가 육성 딜러를 밀어내는 이상 추천 차단
    if (parsedSave && !heroStatsById) {
      const contribs = ev.partySummary?.memberContributions || [];
      const maxSpec = Math.max(1, ...contribs.map(c => Number(c.specRatioPct ?? 0)));
      for (const c of contribs) {
        if (c.isSupport) continue;
        const sp = Number(c.specRatioPct ?? 0);
        const share = Number(c.dpsSharePct ?? 0);
        if (maxSpec >= 15 && sp < maxSpec * 0.06 && share < 3.0) {
          sc -= 1.8e6;
        } else if (maxSpec >= 15 && sp < maxSpec * 0.10 && share < 5.0) {
          sc -= 6e5;
        }
      }
    }
    return sc;
  };

  const evalCache = new Map();
  const evalMembers = mem => {
    const key = [...mem].sort().join('|');
    if (evalCache.has(key)) return evalCache.get(key);
    const ev = evaluateRiftPartyCut({ members: mem, parsedSave, heroStatsById, simContext });
    const res = { score: scoreRift(ev), ev };
    evalCache.set(key, res);
    return res;
  };

  const resolvedSingles = pool.map(id => {
    const m = resolveMemberSpec(id, { parsedSave, heroStatsById, target: 'rift' });
    const ratio = computeHeroSpecRatio(m, 'rift', 100, 100);
    return {
      id,
      isSup: m.isSupport,
      power: m.bench.riftMargDps * ratio.ratio,
      amp: m.isSupport ? (m.bench.riftAmpPct * ratio.supportReadiness) : 0,
    };
  });
  const sups = resolvedSingles.filter(x => x.isSup).sort((a, b) => (b.amp * 1e4 + b.power) - (a.amp * 1e4 + a.power));
  const dealers = resolvedSingles.filter(x => !x.isSup).sort((a, b) => b.power - a.power);

  const seeds = [...simSeeds];
  for (const supCnt of [1, 2]) {
    if (sups.length < supCnt) continue;
    const s = [...dealers.slice(0, targetSize - supCnt).map(x => x.id), ...sups.slice(0, supCnt).map(x => x.id)];
    for (const x of resolvedSingles) {
      if (s.length >= targetSize) break;
      if (!s.includes(x.id)) s.push(x.id);
    }
    seeds.push(s);
  }
  if (!seeds.length) seeds.push(pool.slice(0, targetSize));

  let best = { members: seeds[0], score: -1, ev: null };
  for (const seed of seeds) {
    let cur = [...seed];
    let curRes = evalMembers(cur);
    let improved = true;
    let guard = 0;
    while (improved && guard < 8) {
      improved = false;
      guard += 1;
      for (let i = 0; i < cur.length; i++) {
        let bestSwap = null;
        for (const cand of pool) {
          if (cur.includes(cand)) continue;
          const next = [...cur];
          next[i] = cand;
          // 보조 1명 이상 유지 권장 (풀에 보조가 있을 때)
          if (sups.length > 0 && !next.some(id => HERO_BENCH_30[id]?.isSup)) continue;
          const r = evalMembers(next);
          if (r.score > (bestSwap ? bestSwap.score : curRes.score + 0.01)) {
            bestSwap = { next, ...r };
          }
        }
        if (bestSwap) {
          cur = bestSwap.next;
          curRes = { score: bestSwap.score, ev: bestSwap.ev };
          improved = true;
        }
      }
    }
    if (curRes.score > best.score) {
      best = { members: cur, score: curRes.score, ev: curRes.ev };
    }
  }

  return { members: best.members, evaluation: best.ev };
}

// ============================================================================
// 8. 파티 장비 최적 분배 엔진 (장착 · 미출전 · 가방 · 창고 1:1 비중복 전역 최적화)
// ============================================================================

const DIST_SLOT_ORDER = Object.freeze(['weapon', 'gloves', 'accessory', 'helmet', 'armor', 'boots']);
const DIST_SLOT_NAMES = Object.freeze({
  weapon: '무기',
  helmet: '투구',
  armor: '갑옷',
  gloves: '장갑',
  boots: '신발',
  accessory: '장신구',
});

function buildMemberSpecFromFast(heroId, prog, evalRes) {
  const hero = HERO_MAP.get(heroId);
  const bench = HERO_BENCH_30[heroId];
  const lo = (prog.activeLoadout ?? []).filter(Boolean);
  const avgRankMult = lo.length > 0
    ? lo.reduce((s, sid) => s + (1 + 0.1 * skillRankSteps(prog.ranks?.[sid] ?? 1)), 0) / lo.length / 2.3
    : (prog.level >= 50 ? 1.0 : 0.65);
  const lowLvScale = prog.level < 50 ? (0.65 + 0.35 * ((prog.level - 1) / 49)) : 1.0;
  const wep = evalRes.equipped?.weapon;
  const exclEngCount =
    (wep?.isExclusive && wep.uniqueId ? 1 : 0)
    + (wep?.engravings?.filter(e => e.heroId === heroId).length ?? 0);

  return {
    heroId,
    name: hero.name,
    aspect: hero.aspect,
    aspectName: ASPECT_NAMES[hero.aspect] ?? hero.aspect,
    role: bench.role,
    isSupport: bench.isSup,
    isPhysical: !bench.isMag && !bench.isHybrid,
    isHybrid: Boolean(bench.isHybrid),
    level: prog.level,
    trLevel: prog.tr?.level ?? 0,
    trSpent: prog.tr?.spent ?? 0,
    trUnspent: prog.tr?.available ?? 0,
    specSource: 'save',
    stats: evalRes.stats,
    effects: evalRes.effects,
    uniques: evalRes.effects?.uniques ?? {},
    uniqueImpact: evalRes.dpsModel?.uniqueImpact ?? null,
    dpsModel: evalRes.dpsModel,
    activeLoadout: prog.activeLoadout ?? null,
    skillRankMult: avgRankMult * lowLvScale,
    exclEngCount: clamp(exclEngCount, 0, 3),
    bench,
  };
}

function quickScoreRiftParty(memberSpecs, refScaling) {
  if (!memberSpecs.length) return 0;
  const supportCount = memberSpecs.filter(m => m.isSupport).length;
  const avgLevel = Math.round(memberSpecs.reduce((s, m) => s + m.level, 0) / memberSpecs.length);
  const rawLvDiff = refScaling.enemyLevel - avgLevel;
  const levelGap = rawLvDiff > RIFT_CONSTANTS.GAP_FREE ? rawLvDiff - RIFT_CONSTANTS.GAP_FREE : 0;
  const levelGapPass = 1 - Math.min(RIFT_CONSTANTS.GAP_RED_CAP, levelGap * RIFT_CONSTANTS.GAP_RED_PER_LV);

  const ratios = memberSpecs.map(m => computeHeroSpecRatio(m, 'rift', refScaling.bossDefense, refScaling.bossMres));
  const bossRatios = memberSpecs.map(m => computeHeroSpecRatio(m, 'wb', refScaling.bossDefense, refScaling.bossMres));

  const armorPartyCap = computePartyArmorAmpCap(memberSpecs.map((m, i) => ({
    heroId: m.heroId,
    isSupport: m.isSupport,
    basicShare: ratios[i].armorProfile?.basicShare ?? 0.2,
    skillShare: ratios[i].armorProfile?.skillShare ?? 0.8,
    directShare: ratios[i].armorProfile?.directShare ?? 0.9,
    armorPartyGroups: ratios[i].armorPartyGroups,
    supportReadiness: m.isSupport ? ratios[i].supportReadiness : 1.0,
  })));
  let ownWaveSum = 0;
  let stdOwnWaveSum = 0;
  let stdTotalMarg = 0;
  let synWeightSum = 0;
  let synWeightedReady = 0;
  let weaponAmpAdd = 0;
  for (let i = 0; i < memberSpecs.length; i += 1) {
    const m = memberSpecs[i];
    const ownBase = Math.min(m.bench.riftMargDps, m.bench.riftRawDps * 0.48);
    const synBase = Math.max(0, m.bench.riftMargDps - ownBase);
    ownWaveSum += ownBase * ratios[i].ratio * (1 + (armorPartyCap.perMemberAmp[i] ?? 0));
    stdOwnWaveSum += ownBase;
    stdTotalMarg += m.bench.riftMargDps;
    synWeightSum += synBase;
    synWeightedReady += synBase * ratios[i].supportReadiness;
    weaponAmpAdd += ((ratios[i].weaponUniqueAmpPct || 0) / 100) * (m.isSupport ? ratios[i].supportReadiness : 1.0);
  }
  const stdSynergyMult = stdOwnWaveSum > 0 ? (stdTotalMarg / stdOwnWaveSum) : 1.0;
  const avgSynReady = synWeightSum > 0 ? (synWeightedReady / synWeightSum) : 1.0;
  const effSynergyMult = (1 + (stdSynergyMult - 1) * avgSynReady) * (1 + weaponAmpAdd);

  const endgameProg = computeWeightedArenaEndgameProg(memberSpecs, ratios, false);
  const arenaUptime = 0.56 + 0.44 * endgameProg;
  const partyDpsBase = Math.max(1, ownWaveSum * effSynergyMult * arenaUptime);

  const ehpList = ratios.map(r => r.ehpRatio);
  const avgEhpRatio = ehpList.reduce((s, v) => s + v, 0) / ehpList.length;
  const minEhpRatio = Math.min(...ehpList);
  const partyEhpTerm = 0.82 * avgEhpRatio + 0.18 * minEhpRatio;
  const supHealRatios = memberSpecs.map((m, i) => (m.isSupport ? ratios[i].healPowerRatio : null)).filter(v => v != null);
  const avgSupHeal = supHealRatios.length > 0 ? supHealRatios.reduce((s, v) => s + v, 0) / supHealRatios.length : 0;
  const healTerm = supportCount > 0 ? (0.45 + 0.55 * Math.sqrt(avgSupHeal)) : 0.45;
  const supSurvFactor = supportCount === 0 ? 0.50 : (supportCount === 1 ? 1.14 : 1.22);
  const survivalCap = 17.99 * partyEhpTerm * healTerm * supSurvFactor;
  const atkScaleVs99 = enemyCurveAtk(refScaling.enemyLevel) / CURVE_ATK_99;
  const enemyThreat = atkScaleVs99 * refScaling.mobAtkMult * (1 + 0.05 * levelGap) * (1 + 0.04 * levelGap);
  const lethalityIndex = survivalCap > 0 ? (enemyThreat / survivalCap) : 9.9;
  const hasSolidHeal = supportCount >= 1 && avgSupHeal >= 0.35;
  const lethStart = hasSolidHeal ? 0.96 : 0.88;
  const wipeThreshold = hasSolidHeal ? (supportCount >= 2 ? 1.42 : 1.38) : 1.15;
  const excessLeth = Math.max(0, lethalityIndex - lethStart);
  const deadTimeMult = clamp(1 - excessLeth * (hasSolidHeal ? 0.45 : 0.65), 0.55, 1.0);
  const noSupDpsPenalty = supportCount === 0 ? (refScaling.floor >= 40 ? 0.84 : 0.92) : 1.0;
  const combatPenalty = levelGapPass * deadTimeMult * noSupDpsPenalty;
  const wavePartyDps = Math.max(1, partyDpsBase * combatPenalty);

  let bossOwnSum = 0;
  let bossAmpSum = 0;
  for (let i = 0; i < memberSpecs.length; i += 1) {
    const mb = memberSpecs[i];
    bossOwnSum += mb.bench.wbDps * bossRatios[i].ratio * (1 + (armorPartyCap.perMemberAmp[i] ?? 0));
    const ampBase = mb.bench.wbAmpPct > 0 ? mb.bench.wbAmpPct : Math.max(0, mb.bench.riftAmpPct) * 0.35;
    bossAmpSum += ((ampBase + (bossRatios[i].weaponUniqueAmpPct || 0)) / 100) * bossRatios[i].supportReadiness;
  }
  const rawSingleBossDps = Math.max(1, bossOwnSum * (1 + bossAmpSum) * 0.75 * combatPenalty);
  const effBossDps = Math.max(1, rawSingleBossDps * (1 - endgameProg) + wavePartyDps * endgameProg);

  const partySpawnMult = clamp(memberSpecs.length, 2, 4) / 4.0;
  const scaledMobHp = (refScaling.estimatedTotalHpPool - refScaling.bossMaxHp) * partySpawnMult;
  const effectiveTotalHp = scaledMobHp + refScaling.bossMaxHp;
  const packMinSec = RIFT_CONSTANTS.TOTAL_PACKS * (RIFT_CONSTANTS.PACK_TELEGRAPH_SEC + 2.6 * (1 - endgameProg));
  const telegraphExtra = RIFT_CONSTANTS.TOTAL_PACKS * RIFT_CONSTANTS.PACK_TELEGRAPH_SEC * (1 - endgameProg);
  const waveRawSec = scaledMobHp / wavePartyDps + telegraphExtra;
  const bossSpawnAtSec = Math.min(RIFT_CONSTANTS.BOSS_AT_SEC, Math.max(packMinSec, waveRawSec));
  const overflowMobHp = Math.max(0, scaledMobHp - wavePartyDps * Math.max(1, RIFT_CONSTANTS.BOSS_AT_SEC - telegraphExtra));
  const bossKillSec = refScaling.bossMaxHp / effBossDps;
  const rawKillSec = bossSpawnAtSec + bossKillSec + (overflowMobHp / wavePartyDps);
  // 유효 파티 DPS = 총 HP / 실질 처치 시간 (진짜 전멸 임계 근접 시에만 생존 페널티 적용)
  const survPenaltyStart = wipeThreshold - 0.10;
  const survBonus = lethalityIndex > survPenaltyStart ? (1 / (1 + (lethalityIndex - survPenaltyStart) * 0.8)) : 1.0;
  return (effectiveTotalHp / Math.max(1, rawKillSec)) * survBonus;
}

function quickScoreBossParty(memberSpecs, bossDef, stepObj) {
  if (!memberSpecs.length) return 0;
  const supportCount = memberSpecs.filter(m => m.isSupport).length;
  const multiSupEfficiency = supportCount <= 1
    ? 0.95
    : (supportCount === 2 ? 0.85 : (supportCount === 3 ? 0.62 : 0.45));
  const ratios = memberSpecs.map(m => computeHeroSpecRatio(m, 'wb', stepObj.defense, stepObj.mres));

  const armorPartyCap = computePartyArmorAmpCap(memberSpecs.map((m, i) => ({
    heroId: m.heroId,
    isSupport: m.isSupport,
    basicShare: ratios[i].armorProfile?.basicShare ?? 0.2,
    skillShare: ratios[i].armorProfile?.skillShare ?? 0.8,
    directShare: ratios[i].armorProfile?.directShare ?? 0.9,
    armorPartyGroups: ratios[i].armorPartyGroups,
    supportReadiness: m.isSupport ? ratios[i].supportReadiness : 1.0,
  })));

  let supAmpSum = 0;
  const rawMembers = memberSpecs.map((m, i) => {
    const aMult = bossDef
      ? (bossDef.weakAspects.includes(m.aspect) ? WB_WEAK_MULT : (bossDef.strongAspects.includes(m.aspect) ? WB_STRONG_MULT : 1.0))
      : 1.0;
    const ownBaseDps = m.bench.wbDps * ratios[i].ratio * aMult * (1 + (armorPartyCap.perMemberAmp[i] ?? 0));
    const baseAmp = m.isSupport ? (m.bench.wbAmpPct / 100) * ratios[i].supportReadiness : 0;
    const wepAmp = ((ratios[i].weaponUniqueAmpPct || 0) / 100) * (m.isSupport ? ratios[i].supportReadiness : 1.0);
    const amp = baseAmp + wepAmp;
    supAmpSum += amp;
    return { member: m, ownBaseDps };
  });

  const dealerAmpMult = 1 + supAmpSum * multiSupEfficiency;
  const supportSelfAmpMult = 1 + Math.min(0.45, supAmpSum * multiSupEfficiency * 0.20);
  const noSupportPenalty = (supportCount === 0 && stepObj.isDistorted) ? 0.72 : 1.0;

  let totalBossDps = 0;
  for (const rm of rawMembers) {
    totalBossDps += rm.ownBaseDps * (rm.member.isSupport ? supportSelfAmpMult : dealerAmpMult) * WB_REAL_UPTIME_FACTOR * noSupportPenalty;
  }
  return Math.max(1, totalBossDps);
}

/**
 * Exact Maximum-Weight Bipartite Matching via Bitmask DP (`M <= 6`, `2^M <= 64`)
 * - weights[memberIdx][itemIdx]: number | null (null = 장착 불가)
 * - 반환: memberIdx -> itemIdx (또는 -1: 미배정)
 */
function solveExactSlotAssignment(memberCount, itemCount, weights) {
  const numMasks = 1 << memberCount;
  const NEG_INF = -1e30;
  let dp = new Float64Array(numMasks).fill(NEG_INF);
  dp[0] = 0;

  // 역추적 테이블: parentMask[itemIdx][mask] = 이전 mask, assignedMember[itemIdx][mask] = 해당 item을 받은 memberIdx (-1이면 미사용)
  const parentMask = Array.from({ length: itemCount }, () => new Int16Array(numMasks).fill(-1));
  const assignedMember = Array.from({ length: itemCount }, () => new Int8Array(numMasks).fill(-1));

  for (let u = 0; u < itemCount; u += 1) {
    const nextDp = Float64Array.from(dp);
    const pRow = parentMask[u];
    const mRow = assignedMember[u];
    for (let mask = 0; mask < numMasks; mask += 1) {
      if (dp[mask] <= NEG_INF * 0.5) continue;
      pRow[mask] = mask;
      mRow[mask] = -1;
    }
    for (let mask = 0; mask < numMasks; mask += 1) {
      const baseVal = dp[mask];
      if (baseVal <= NEG_INF * 0.5) continue;
      for (let i = 0; i < memberCount; i += 1) {
        if (mask & (1 << i)) continue;
        const w = weights[i][u];
        if (w == null) continue;
        const nm = mask | (1 << i);
        const cand = baseVal + w;
        if (cand > nextDp[nm] + 1e-9) {
          nextDp[nm] = cand;
          pRow[nm] = mask;
          mRow[nm] = i;
        }
      }
    }
    dp = nextDp;
  }

  let bestMask = 0;
  let bestVal = dp[0];
  for (let mask = 1; mask < numMasks; mask += 1) {
    if (dp[mask] > bestVal + 1e-9) {
      bestVal = dp[mask];
      bestMask = mask;
    }
  }

  const assignment = new Array(memberCount).fill(-1);
  let curMask = bestMask;
  for (let u = itemCount - 1; u >= 0; u -= 1) {
    const mIdx = assignedMember[u][curMask];
    if (mIdx >= 0) {
      assignment[mIdx] = u;
      curMask = parentMask[u][curMask];
    }
  }
  return { assignment, bestVal };
}

// u_acc_greed (탐욕의 눈) 단일 환산 공식 (표시 계산·파티 루트·드메 목적함수 100% 통일: v1 × 4%p)
function getGreedGoldBonus(rawVal) {
  const v = Number(rawVal ?? 0);
  return Number.isFinite(v) && v > 0 ? v * 0.04 : 0;
}

function getItemLootContribution(item) {
  if (!item) return { drop: 0, gold: 0, isRaider: false, isGreed: false };
  let drop = 0;
  let gold = 0;
  for (const l of item.lines || []) {
    if (l.stat === 'drop_bonus') drop += Number(l.effectiveValue ?? 0);
    else if (l.stat === 'gold_bonus') gold += Number(l.effectiveValue ?? 0);
  }
  for (const s of item.seals || []) {
    if (s.affixId === 'drop') drop += Number(s.rawValue ?? 0);
    else if (s.affixId === 'gold_bonus') gold += Number(s.rawValue ?? 0);
  }
  for (const eng of item.engravings || []) {
    const aid = eng.amplification?.affixId;
    if (aid === 'drop') drop += Number(eng.amplification.rawValue ?? 0);
    else if (aid === 'gold_bonus') gold += Number(eng.amplification.rawValue ?? 0);
  }
  // u_acc_greed (탐욕의 눈): 엘리트 직접 처치 시 기본 처치 골드 v1배 추가 (2.0 / 2.75 / 3.5배 → 대균열 등가 골드 +8~14%p)
  const greedGold = item.uniqueId === 'u_acc_greed' ? getGreedGoldBonus(item.uniqueValue) : 0;
  const isGreed = greedGold > 0;
  if (isGreed) {
    gold += greedGold;
  }
  const fam = item.armorFamily ?? item.setId ?? getArmorFamilyForUnique(item.uniqueId);
  return { drop, gold, isRaider: fam === 'set_raider', isGreed };
}

function computePartyLootStats(memberSpecs, parsedSave) {
  const nodeDrop = Number(parsedSave?.meta?.nodeEffects?.drop ?? 0);
  const nodeGold = Number(parsedSave?.meta?.nodeEffects?.gold ?? 0);
  let memberDrop = 0;
  let memberGold = 0;
  let raider2HeroCount = 0;
  const byHero = {};
  for (const m of memberSpecs) {
    const d = Number(m.stats?.drop_bonus ?? 0);
    const g = Number(m.stats?.gold_bonus ?? 0);
    const rCnt = Number(m.effects?.setCounts?.set_raider ?? 0);
    const r2 = rCnt >= 2;
    const greedGold = getGreedGoldBonus(m.uniques?.u_acc_greed?.value);
    memberDrop += d;
    memberGold += g + (r2 ? 0.15 : 0) + greedGold;
    if (r2) raider2HeroCount += 1;
    byHero[m.heroId] = {
      dropPct: round(d * 100, 2),
      goldPct: round((g + (r2 ? 0.15 : 0) + greedGold) * 100, 2),
      raiderCount: rCnt,
      raider2Active: r2,
      greedActive: greedGold > 0,
    };
  }
  return {
    nodeDropPct: round(nodeDrop * 100, 2),
    nodeGoldPct: round(nodeGold * 100, 2),
    totalDropPct: round((nodeDrop + memberDrop) * 100, 2),
    totalGoldPct: round((nodeGold + memberGold) * 100, 2),
    raider2HeroCount,
    byHero,
  };
}

/**
 * 파티 전체 장비 최적 분배기 (대균열 4인 · 월드 보스 6인 공통)
 * - 파티원 장착 + (옵션)미출전 보유 캐릭터 장착 + 가방 + 창고 전체를 1:1 비중복 풀로 통합
 * - `optimizeMode`: 'asIs' (현재 상태 그대로 즉시 재배치) | 'enhanceReforge' (+15 강화 · 합법 1줄 재련 · 인장 이전 반영)
 * - `optimizeObjective`: 'dps' (최대 화력) | 'lootBoth' (드랍+골드 최대 → 최강) | 'dropMax' (드랍 최대 → 최강) | 'goldMax' (골드 최대 → 최강)
 * - 각 슬롯을 Bitmask DP(2^M <= 64)로 전역 최적 매칭하고 Multi-Pass Coordinate Ascent로 치확/공속/세트 시너지까지 수렴
 */
export function optimizePartyEquipmentDistribution({
  parsedSave = null,
  members = [],
  mode = 'rift',
  bossId = 'wb_vargon',
  optimizeMode = 'asIs',
  optimizeObjective = 'dps',
  includeBenchedEquipped = true,
  enforceLifestealOneLine = true,
  targetEnhancement = 15,
  rollFactor = 1.0,
  transferSeals = false,
  simContext = null,
} = {}) {
  const validObjectives = ['dps', 'lootBoth', 'dropMax', 'goldMax'];
  const objective = validObjectives.includes(optimizeObjective) ? optimizeObjective : 'dps';
  const isLootObj = objective !== 'dps';
  const wantDrop = objective === 'lootBoth' || objective === 'dropMax';
  const wantGold = objective === 'lootBoth' || objective === 'goldMax';
  const extraLootReforgeAffixes = objective === 'lootBoth'
    ? ['drop', 'gold_bonus']
    : (objective === 'dropMax' ? ['drop'] : (objective === 'goldMax' ? ['gold_bonus'] : []));
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const isBoss = mode === 'boss';
  const maxMembers = isBoss ? WB_RAID_SIZE : 4;
  const uniqueMembers = [];
  for (const rawId of Array.isArray(members) ? members : []) {
    const id = String(rawId ?? '');
    if (HERO_BENCH_30[id] && !uniqueMembers.includes(id)) uniqueMembers.push(id);
    if (uniqueMembers.length >= maxMembers) break;
  }

  if (!parsedSave || !parsedSave.equipment || !parsedSave.progress) {
    return { status: 'noSave', message: '세이브본을 먼저 수집해야 파티 장비 최적 분배를 계산할 수 있습니다.' };
  }
  if (!uniqueMembers.length) {
    return { status: 'empty', message: '파티원을 1명 이상 선택해 주세요.' };
  }

  const ownedSet = new Set(Array.isArray(parsedSave.owned) ? parsedSave.owned : []);
  const partySet = new Set(uniqueMembers);
  const optMembers = uniqueMembers.filter(id => ownedSet.has(id) && parsedSave.progress?.[id]);

  // 1) Baseline 파티 평가
  const baselineEval = isBoss
    ? evaluateWorldBoss6PartyCut({ members: uniqueMembers, parsedSave, simContext, bossId })
    : evaluateRiftPartyCut({ members: uniqueMembers, parsedSave, simContext });

  if (!optMembers.length) {
    return {
      status: 'noOwnedMembers',
      message: '현재 파티에 세이브 보유 캐릭터가 없어 장비 분배를 계산할 수 없습니다.',
      baselineEval,
      optimizedEval: baselineEval,
    };
  }

  // 표시용 Baseline 기준점 (Before vs After 동일 단수 비교)
  const refFloor = !isBoss
    ? Math.max(1, baselineEval?.comfortCut?.floor ?? baselineEval?.recommendedFarming?.floor ?? baselineEval?.minCut?.floor ?? 30)
    : 30;
  const refRiftScaling = !isBoss ? getRiftFloorScaling(refFloor) : null;
  const targetBossDef = WORLD_BOSS_MAP.get(bossId) ?? WORLD_BOSS_DEFS[0];
  const baseBossObj = isBoss ? (baselineEval?.bossMap?.[targetBossDef.id] ?? baselineEval?.bosses?.[0]) : null;
  const refBossStepObj = isBoss
    ? WORLD_BOSS_STEPS[clamp(Math.max(0, baseBossObj?.minCutStep ?? 0), 0, WORLD_BOSS_STEPS.length - 1)]
    : WORLD_BOSS_STEPS[7];

  // 최적화 목적함수용 장비-독립 고정 기준점 (회차 간 멱등성 보장: 현재 장착 장비가 바뀌어도 목적함수가 이동하지 않음)
  const avgOptLevel = optMembers.reduce((s, id) => s + Number(parsedSave.progress?.[id]?.level ?? 99), 0) / optMembers.length;
  const optRefFloor = !isBoss
    ? (avgOptLevel >= 95 ? 75 : (avgOptLevel >= 85 ? 30 : 12))
    : 30;
  const optRiftScaling = !isBoss ? getRiftFloorScaling(optRefFloor) : null;
  const optBossStepObj = isBoss
    ? WORLD_BOSS_STEPS[avgOptLevel >= 90 ? 4 : 2]
    : WORLD_BOSS_STEPS[7];

  // 2) 전체 비중복 장비 풀 구성 (파티원 장착 + 미출전 보유 캐릭터 장착 + 가방 + 창고)
  const poolBySlot = Object.fromEntries(EQUIP_SLOTS.map(s => [s, []]));
  const poolByKey = new Map();
  const originCounts = { party: 0, benched: 0, inventory: 0, stash: 0 };

  function registerPoolItem(item, originType, originHeroId, fallbackKey) {
    if (!item || item.isUseal || !EQUIP_SLOTS.includes(item.slot)) return null;
    const poolKey = item.gid ? `gid:${item.gid}` : fallbackKey;
    if (poolByKey.has(poolKey)) return poolByKey.get(poolKey);
    const ownerName = originHeroId ? (HERO_MAP.get(originHeroId)?.name ?? originHeroId) : null;
    const entry = {
      poolKey,
      slot: item.slot,
      item,
      originType,
      originHeroId,
      originHeroName: ownerName,
    };
    poolByKey.set(poolKey, entry);
    poolBySlot[item.slot].push(entry);
    originCounts[originType] = (originCounts[originType] ?? 0) + 1;
    return entry;
  }

  // 파티원 장착 아이템 먼저 등록
  const baselineKeyByHero = {};
  const baselineEquippedByHero = {};
  for (const hid of optMembers) {
    baselineKeyByHero[hid] = {};
    baselineEquippedByHero[hid] = {};
    const eq = parsedSave.equipment?.[hid] || {};
    for (const slot of EQUIP_SLOTS) {
      const it = eq[slot] || null;
      baselineEquippedByHero[hid][slot] = it;
      if (it) {
        const entry = registerPoolItem(it, 'party', hid, `eq:${hid}:${slot}`);
        baselineKeyByHero[hid][slot] = entry ? entry.poolKey : null;
      } else {
        baselineKeyByHero[hid][slot] = null;
      }
    }
  }

  // 미출전 보유 캐릭터 장착 아이템 등록 (옵션)
  if (includeBenchedEquipped) {
    for (const hid of parsedSave.owned || []) {
      if (partySet.has(hid)) continue;
      const eq = parsedSave.equipment?.[hid] || {};
      for (const slot of EQUIP_SLOTS) {
        const it = eq[slot];
        if (it) registerPoolItem(it, 'benched', hid, `eq:${hid}:${slot}`);
      }
    }
  }

  // 가방 / 창고 등록 + poolKey 정규 정렬 (장비 이동 후 재실행 시 풀 순서 변동으로 인한 비결정성 차단)
  (parsedSave.inventory || []).forEach((it, idx) => registerPoolItem(it, 'inventory', null, `inv:${idx}`));
  (parsedSave.stash || []).forEach((it, idx) => registerPoolItem(it, 'stash', null, `stash:${idx}`));
  const isEnhanceMode = optimizeMode === 'enhanceReforge';
  for (const slot of EQUIP_SLOTS) {
    poolBySlot[slot].sort((a, b) => a.poolKey.localeCompare(b.poolKey));
    for (const entry of poolBySlot[slot]) {
      // +15·재련 모드 프리-스크리닝 시 미강화(+0)와 기강화(+15) 간 점수 왜곡 및 회차 간 TOP_K 변동을 차단하기 위해
      // 모든 후보를 동일 targetEnhancement(+15) 기준 스냅샷으로 1회 사전 정규화
      entry.screenItem = (isEnhanceMode && entry.item.enhancement < targetEnhancement)
        ? buildSimulatedItem(entry.item, { enhancement: targetEnhancement })
        : entry.item;
    }
  }

  // 3) 캐릭터별 초고속 평가기 준비
  const fastTarget = isBoss ? 'boss' : 'rift';
  const fastEvals = new Map();
  const baseEvalResByHero = new Map();
  const fixedSpecs = uniqueMembers
    .filter(id => !optMembers.includes(id))
    .map(id => resolveMemberSpec(id, { parsedSave, target: fastTarget }));

  for (const hid of optMembers) {
    const fe = createHeroFastEvaluator(parsedSave, hid, { target: fastTarget });
    fastEvals.set(hid, fe);
    baseEvalResByHero.set(hid, fe.evalLoadout(baselineEquippedByHero[hid]));
  }

  // 현재 작업 중인 배정 맵
  const assignedKey = {};
  const assignedItem = {}; // 실제 적용될 아이템(enhanceReforge 시 simulatedItem)
  const assignedMeta = {}; // { poolEntry, upgradeInfo }
  for (const hid of optMembers) {
    assignedKey[hid] = { ...baselineKeyByHero[hid] };
    assignedItem[hid] = { ...baselineEquippedByHero[hid] };
    assignedMeta[hid] = {};
    for (const slot of EQUIP_SLOTS) {
      const pk = baselineKeyByHero[hid][slot];
      assignedMeta[hid][slot] = {
        poolEntry: pk ? poolByKey.get(pk) : null,
        upgradeInfo: null,
      };
    }
  }

  const curSpecsByHero = new Map();
  const baseSpecsList = [];
  for (const hid of optMembers) {
    const sp = buildMemberSpecFromFast(hid, parsedSave.progress[hid], baseEvalResByHero.get(hid));
    curSpecsByHero.set(hid, sp);
    baseSpecsList.push(sp);
  }
  const baselineLootStats = computePartyLootStats([...baseSpecsList, ...fixedSpecs], parsedSave);
  const baseQuickDpsRef = Math.max(
    1,
    isBoss
      ? quickScoreBossParty([...baseSpecsList, ...fixedSpecs], targetBossDef, refBossStepObj)
      : quickScoreRiftParty([...baseSpecsList, ...fixedSpecs], refRiftScaling),
  );

  const nodeDropBase = Number(parsedSave?.meta?.nodeEffects?.drop ?? 0);
  const nodeGoldBase = Number(parsedSave?.meta?.nodeEffects?.gold ?? 0);
  const farmScanFloors = [];
  for (let f = 16; f <= 100; f += 2) farmScanFloors.push(f);
  if (optRefFloor < 16) {
    for (let f = 1; f <= 15; f += 2) farmScanFloors.push(f);
  }
  const ref99Scaling = getRiftFloorScaling(30);

  function computePartyDropGoldMults(list, allowRaiderHint = false) {
    let dropSum = nodeDropBase;
    let goldSum = nodeGoldBase;
    for (const m of list) {
      dropSum += Number(m.stats?.drop_bonus ?? 0);
      const g = Number(m.stats?.gold_bonus ?? 0);
      const rCnt = Number(m.effects?.setCounts?.set_raider ?? 0);
      const rBonus = rCnt >= 2 ? 0.15 : (allowRaiderHint && rCnt === 1 ? 0.068 : 0);
      const greedGold = getGreedGoldBonus(m.uniques?.u_acc_greed?.value);
      goldSum += g + rBonus + greedGold;
    }
    return { dropMult: 1 + dropSum, goldMult: 1 + goldSum };
  }

  /**
   * 드메(파밍 효율) 초고속 평가기:
   * - 16~100단은 적 Lv.99 / 보스 방어·마저 동일하므로 파티 기본 화력·생존력을 1회 계산 후
   *   클리어 가능 단수 중 시간당 실제 초월·신화(effTph) & 시간당 실제 골드(effGph) 최댓값을 산출한다.
   * - 단수가 낮아지더라도 시간당 실제 파밍 효율이 이득인 선까지만 드메 장비를 챙기도록 자동 균형화!
   */
  function quickBestRiftFarmingScore(memberSpecs, dropMult, goldMult, objMode) {
    if (!memberSpecs.length) return 0;
    const supportCount = memberSpecs.filter(m => m.isSupport).length;
    const avgLevel = Math.round(memberSpecs.reduce((s, m) => s + m.level, 0) / memberSpecs.length);
    const ratios = memberSpecs.map(m => computeHeroSpecRatio(m, 'rift', ref99Scaling.bossDefense, ref99Scaling.bossMres));
    const bossRatios = memberSpecs.map(m => computeHeroSpecRatio(m, 'wb', ref99Scaling.bossDefense, ref99Scaling.bossMres));
    const armorPartyCap = computePartyArmorAmpCap(memberSpecs.map((m, i) => ({
      heroId: m.heroId,
      isSupport: m.isSupport,
      basicShare: ratios[i].armorProfile?.basicShare ?? 0.2,
      skillShare: ratios[i].armorProfile?.skillShare ?? 0.8,
      directShare: ratios[i].armorProfile?.directShare ?? 0.9,
      armorPartyGroups: ratios[i].armorPartyGroups,
      supportReadiness: m.isSupport ? ratios[i].supportReadiness : 1.0,
    })));

    let ownWaveSum = 0;
    let stdOwnWaveSum = 0;
    let stdTotalMarg = 0;
    let synWeightSum = 0;
    let synWeightedReady = 0;
    let weaponAmpAdd = 0;
    let bossOwnSum = 0;
    let bossAmpSum = 0;
    for (let i = 0; i < memberSpecs.length; i += 1) {
      const m = memberSpecs[i];
      const mArmorMult = 1 + (armorPartyCap.perMemberAmp[i] ?? 0);
      const ownBase = Math.min(m.bench.riftMargDps, m.bench.riftRawDps * 0.48);
      const synBase = Math.max(0, m.bench.riftMargDps - ownBase);
      ownWaveSum += ownBase * ratios[i].ratio * mArmorMult;
      stdOwnWaveSum += ownBase;
      stdTotalMarg += m.bench.riftMargDps;
      synWeightSum += synBase;
      synWeightedReady += synBase * ratios[i].supportReadiness;
      weaponAmpAdd += ((ratios[i].weaponUniqueAmpPct || 0) / 100) * (m.isSupport ? ratios[i].supportReadiness : 1.0);

      bossOwnSum += m.bench.wbDps * bossRatios[i].ratio * mArmorMult;
      const ampBase = m.bench.wbAmpPct > 0 ? m.bench.wbAmpPct : Math.max(0, m.bench.riftAmpPct) * 0.35;
      bossAmpSum += ((ampBase + (bossRatios[i].weaponUniqueAmpPct || 0)) / 100) * bossRatios[i].supportReadiness;
    }
    const stdSynergyMult = stdOwnWaveSum > 0 ? (stdTotalMarg / stdOwnWaveSum) : 1.0;
    const avgSynReady = synWeightSum > 0 ? (synWeightedReady / synWeightSum) : 1.0;
    const effSynergyMult = (1 + (stdSynergyMult - 1) * avgSynReady) * (1 + weaponAmpAdd);
    const endgameProg = computeWeightedArenaEndgameProg(memberSpecs, ratios, false);
    const arenaUptimeFactor = 0.56 + 0.44 * endgameProg;
    const partyDpsBase = Math.max(1, ownWaveSum * effSynergyMult * arenaUptimeFactor);
    const bossDpsCore = Math.max(1, bossOwnSum * (1 + bossAmpSum) * 0.75);

    const ehpList = ratios.map(r => r.ehpRatio);
    const partyEhpTerm = 0.65 * (ehpList.reduce((s, v) => s + v, 0) / ehpList.length) + 0.35 * Math.min(...ehpList);
    const supHealRatios = memberSpecs.map((m, i) => (m.isSupport ? ratios[i].healPowerRatio : null)).filter(v => v != null);
    const avgSupHeal = supHealRatios.length > 0 ? supHealRatios.reduce((s, v) => s + v, 0) / supHealRatios.length : 0;
    const healTerm = supportCount > 0 ? (0.45 + 0.55 * Math.sqrt(avgSupHeal)) : 0.45;
    const supSurvFactor = supportCount === 0 ? 0.50 : (supportCount === 1 ? 1.14 : 1.22);
    const survivalCap = 17.99 * partyEhpTerm * healTerm * supSurvFactor;
    const partySpawnMult = clamp(memberSpecs.length, 2, 4) / 4.0;
    const packMinSec = RIFT_CONSTANTS.TOTAL_PACKS * (RIFT_CONSTANTS.PACK_TELEGRAPH_SEC + 2.6 * (1 - endgameProg));
    const telegraphExtra = RIFT_CONSTANTS.TOTAL_PACKS * RIFT_CONSTANTS.PACK_TELEGRAPH_SEC * (1 - endgameProg);

    let bestFarmScore = 0;
    let bestFallbackScore = 0;
    for (let fi = 0; fi < farmScanFloors.length; fi += 1) {
      const f = farmScanFloors[fi];
      const sc = getRiftFloorScaling(f);
      const rawLvDiff = sc.enemyLevel - avgLevel;
      const levelGap = rawLvDiff > RIFT_CONSTANTS.GAP_FREE ? rawLvDiff - RIFT_CONSTANTS.GAP_FREE : 0;
      const levelGapPass = 1 - Math.min(RIFT_CONSTANTS.GAP_RED_CAP, levelGap * RIFT_CONSTANTS.GAP_RED_PER_LV);
      const atkScaleVs99 = sc.enemyLevel >= 99 ? 1.0 : (enemyCurveAtk(sc.enemyLevel) / CURVE_ATK_99);
      const enemyThreat = atkScaleVs99 * sc.mobAtkMult * (1 + 0.05 * levelGap) * (1 + 0.04 * levelGap);
      const lethalityIndex = survivalCap > 0 ? (enemyThreat / survivalCap) : 9.9;
      if (lethalityIndex > 1.15) continue;

      const excessLeth = Math.max(0, lethalityIndex - 0.88);
      const deadTimeMult = clamp(1 - excessLeth * 0.65, 0.55, 1.0);
      const noSupDpsPenalty = supportCount === 0 ? (f >= 40 ? 0.84 : 0.92) : 1.0;
      const combatPenalty = levelGapPass * deadTimeMult * noSupDpsPenalty;
      const wavePartyDps = Math.max(1, partyDpsBase * combatPenalty);
      const rawSingleBossDps = Math.max(1, bossDpsCore * combatPenalty);
      const effBossDps = Math.max(1, rawSingleBossDps * (1 - endgameProg) + wavePartyDps * endgameProg);

      const scaledMobHp = (sc.estimatedTotalHpPool - sc.bossMaxHp) * partySpawnMult;
      const waveRawSec = scaledMobHp / wavePartyDps + telegraphExtra;
      const bossSpawnAtSec = Math.min(RIFT_CONSTANTS.BOSS_AT_SEC, Math.max(packMinSec, waveRawSec));
      const overflowMobHp = Math.max(0, scaledMobHp - wavePartyDps * Math.max(1, RIFT_CONSTANTS.BOSS_AT_SEC - telegraphExtra));
      const bossKillSec = sc.bossMaxHp / effBossDps;
      const rawKillSec = bossSpawnAtSec + bossKillSec + (overflowMobHp / wavePartyDps);
      const lethRevives = excessLeth > 0 ? Math.min(8, Math.round(excessLeth * 22)) : 0;
      const noSupRevives = (supportCount === 0 && f >= 25) ? Math.min(3, Math.floor((f - 15) / 25)) : 0;
      const revivePenaltySec = Math.max(lethRevives, noSupRevives) * RIFT_CONSTANTS.REVIVE_PENALTY_SEC;
      const clearTimeSec = Math.max(RIFT_CONSTANTS.MIN_SPAWN_PACING_SEC, rawKillSec) + revivePenaltySec;
      if (clearTimeSec > RIFT_CONSTANTS.LIMIT_SEC) continue;

      const cycleSec = clearTimeSec + RIFT_CONSTANTS.RUN_OVERHEAD_SEC;
      const effTransPerRun = sc.expectedDropsPerRun.killTranscendentPlus * dropMult + sc.expectedDropsPerRun.chestTranscendentPlus;
      const effTph = (effTransPerRun * sc.dropLevelQualityWeight / cycleSec) * 3600;
      const effGph = ((sc.expectedTotalGoldPerRun * goldMult) / cycleSec) * 3600;
      const effTrXph = (sc.riftXp / cycleSec) * 3600;
      const partyHasTrEligible = memberSpecs.some(m => m.level >= 99 && Number(m.trLevel ?? 0) < TR_CONSTANTS.MAX_LEVEL);

      let floorVal;
      if (objMode === 'dropMax') {
        floorVal = effTph * 1000;
      } else if (objMode === 'goldMax') {
        floorVal = effGph / 1000;
      } else if (!partyHasTrEligible) {
        // 초월 만렙(Lv.300) 또는 Lv.99 미만 미개방 파티: 시간당 초월·신화 기대치 × 시간당 골드 획득량의 기하평균 최대화
        floorVal = Math.sqrt(Math.max(1e-9, effTph * effGph));
      } else {
        // lootBoth (드메 세팅 · 초월 성장 고려): 드랍(0.42) · 골드(0.38) · 초월 XP(0.20) 균형 최대화
        floorVal = Math.pow(Math.max(1e-9, effTph), 0.42)
          * Math.pow(Math.max(1e-9, effGph), 0.38)
          * Math.pow(Math.max(1e-9, effTrXph), 0.20);
      }

      if (clearTimeSec <= RIFT_CONSTANTS.MIN_CUT_MIN_SEC) {
        if (floorVal > bestFarmScore) bestFarmScore = floorVal;
      } else if (floorVal > bestFallbackScore) {
        bestFallbackScore = floorVal;
      }
    }
    return bestFarmScore > 0 ? bestFarmScore : bestFallbackScore;
  }

  // 2026-12-13 정책: 캐릭터별 전체 6부위 중 생명력 흡수 최소 1줄 필수 확보 (이미 1줄 이상 보유 시 추가 강제 없음)
  // - 풀에 Lv.90+(강화모드 4등급+) 생흡 장비가 전혀 없고 저레벨/저등급 장비로만 확보 가능한 경우 해당 생흡 장비만 필터 예외 허용 (장비-독립 → 멱등성 100% 유지)
  const optMemberSet = new Set(optMembers);
  const lifestealAchievableByHero = {};
  const needLowLvLsExemptByHero = {};
  const needLowGrLsExemptByHero = {};
  for (const hid of optMembers) {
    if (!enforceLifestealOneLine) {
      lifestealAchievableByHero[hid] = false;
      needLowLvLsExemptByHero[hid] = false;
      needLowGrLsExemptByHero[hid] = false;
      continue;
    }
    const prog = parsedSave.progress[hid];
    let canGetAny = false;
    let canGetHighLv = false;
    let canGetHighGr = false;
    for (const lsSlot of LIFESTEAL_ELIGIBLE_SLOTS) {
      for (const entry of poolBySlot[lsSlot]) {
        const it = entry.item;
        if (!isWeaponMatchingHeroAttackType(it.baseId, hid)) continue;
        if (prog.level < it.itemLevel) continue;
        const canProvideLs = countItemLifestealLines(it) >= 1 || (isEnhanceMode && (it.lines?.length ?? 0) > 0);
        if (!canProvideLs) continue;
        canGetAny = true;
        if (it.itemLevel >= 90) {
          canGetHighLv = true;
          if (!isEnhanceMode || it.grade >= 4) {
            canGetHighGr = true;
          }
        }
      }
    }
    lifestealAchievableByHero[hid] = canGetAny;
    needLowLvLsExemptByHero[hid] = canGetAny && !canGetHighLv;
    needLowGrLsExemptByHero[hid] = canGetAny && isEnhanceMode && !canGetHighGr;
  }

  function scorePartyList(list, allowRaiderHint = false) {
    let rawScore;
    if (!isLootObj) {
      rawScore = isBoss
        ? quickScoreBossParty(list, targetBossDef, optBossStepObj)
        : quickScoreRiftParty(list, optRiftScaling);
    } else {
      const { dropMult, goldMult } = computePartyDropGoldMults(list, allowRaiderHint);
      if (!isBoss) {
        rawScore = quickBestRiftFarmingScore(list, dropMult, goldMult, objective);
      } else {
        // 월드 보스: 회전 속도(DPS) × 파밍 배율
        const bossDps = quickScoreBossParty(list, targetBossDef, optBossStepObj);
        if (objective === 'dropMax') rawScore = bossDps * dropMult;
        else if (objective === 'goldMax') rawScore = bossDps * goldMult;
        else rawScore = bossDps * Math.sqrt(dropMult * goldMult);
      }
    }
    const baseScore = Math.max(1e-3, Number.isFinite(rawScore) ? rawScore : 0);
    if (enforceLifestealOneLine) {
      let missingLs = 0;
      for (let i = 0; i < list.length; i += 1) {
        const m = list[i];
        if (!m || !optMemberSet.has(m.heroId) || !lifestealAchievableByHero[m.heroId]) continue;
        if ((m.effects?.lifestealLineCount ?? 0) < 1) missingLs += 1;
      }
      if (missingLs > 0) return baseScore * (0.05 ** missingLs);
    }
    return baseScore;
  }

  const M = optMembers.length;

  // 부위별 장비-독립 합법성 필터 기준 (현재 장착 상태와 무관하게 풀에 Lv.90+/전설+ 충분 시 일관 적용)
  const poolHasEnoughLv90BySlot = {};
  const poolHasEnoughGrade4BySlot = {};
  for (const slot of EQUIP_SLOTS) {
    const entries = poolBySlot[slot];
    poolHasEnoughLv90BySlot[slot] = entries.filter(e => (e.item?.itemLevel ?? 0) >= 90).length >= M;
    poolHasEnoughGrade4BySlot[slot] = isEnhanceMode
      && entries.filter(e => (e.item?.grade ?? 0) >= 4 && (e.item?.itemLevel ?? 0) >= 90).length >= M;
  }

  function itemSimSignature(it) {
    if (!it) return 'null';
    return `${it.gid || it.baseId}|${it.enhancement}|${it.uniqueId || ''}|${it.rfLine ?? -1}|${(it.lines || []).map(l => `${l.affixId}:${Math.round((l.rawValue || 0) * 10000)}`).join(',')}`;
  }

  function cloneWorkState(srcKey, srcItem, srcMeta, srcSpecs) {
    const k = {};
    const it = {};
    const mt = {};
    const sp = new Map();
    for (const hid of optMembers) {
      k[hid] = { ...srcKey[hid] };
      it[hid] = { ...srcItem[hid] };
      mt[hid] = { ...srcMeta[hid] };
      sp.set(hid, srcSpecs.get(hid));
    }
    return { assignedKey: k, assignedItem: it, assignedMeta: mt, curSpecsByHero: sp };
  }

  function scoreWorkState(st, overrideHeroId = null, overrideSpec = null, allowRaiderHint = false) {
    const list = [];
    for (const hid of optMembers) {
      list.push(hid === overrideHeroId ? overrideSpec : st.curSpecsByHero.get(hid));
    }
    for (const fs of fixedSpecs) list.push(fs);
    return scorePartyList(list, allowRaiderHint);
  }

  // 4) 고정점 수렴 Coordinate Ascent + 부위별 Exact Bitmask DP
  // - 출처 편향(stayTieBonus/bagTieBonus) 제거 + 장비-독립 기준점 + 변화 없을 때까지 수렴 → 1회차 적용 후 2회차 재실행 시 100% 멱등성 보장
  function runSlotPass(st, allowRaiderHint) {
    let passChanged = false;
    for (const slot of DIST_SLOT_ORDER) {
      const slotEntries = poolBySlot[slot];
      if (!slotEntries.length) continue;

      const beforeSlotPartyScore = scoreWorkState(st, null, null, allowRaiderHint);
      const emptyScoreByIdx = new Array(M).fill(beforeSlotPartyScore);
      const candDetailByMember = Array.from({ length: M }, () => new Map());
      const unionKeys = new Set();
      const partySlotKeys = new Set(optMembers.map(h => st.assignedKey[h][slot]).filter(Boolean));

      for (let i = 0; i < M; i += 1) {
        const hid = optMembers[i];
        const fe = fastEvals.get(hid);
        const prog = parsedSave.progress[hid];
        const baseEqMap = st.assignedItem[hid];
        const origEquippedItem = baselineEquippedByHero[hid][slot];
        const curAssignedKey = st.assignedKey[hid][slot];

        const emptyEval = fe.evalLoadout({ ...baseEqMap, [slot]: null });
        const emptySpec = buildMemberSpecFromFast(hid, prog, emptyEval);
        emptyScoreByIdx[i] = scoreWorkState(st, hid, emptySpec, allowRaiderHint);

        // 장비-독립 합법 후보 필터링 (Lv.90+ 캐릭터 & 풀 충분 시 일관 차단; 풀 부족 시 기존 장착 바닥선 보호)
        const blockLowItemLevel = Boolean(
          prog.level >= 90 && (poolHasEnoughLv90BySlot[slot] || (origEquippedItem && origEquippedItem.itemLevel >= 90)),
        );
        const blockLowGradeUpgrade = Boolean(
          isEnhanceMode && prog.level >= 90 && (poolHasEnoughGrade4BySlot[slot] || (origEquippedItem && origEquippedItem.grade >= 4 && origEquippedItem.itemLevel >= 90)),
        );
        const eligible = [];
        const isLsSlot = LIFESTEAL_ELIGIBLE_SLOTS.includes(slot);
        for (const entry of slotEntries) {
          const it = entry.item;
          const isCurAssigned = entry.poolKey === curAssignedKey;
          if (!isCurAssigned) {
            if (!isWeaponMatchingHeroAttackType(it.baseId, hid)) continue;
            if (prog.level < it.itemLevel) continue;
            const itemCanLs = isLsSlot && (countItemLifestealLines(it) >= 1 || (isEnhanceMode && (it.lines?.length ?? 0) > 0));
            const exemptLowLv = itemCanLs && needLowLvLsExemptByHero[hid];
            const exemptLowGr = itemCanLs && needLowGrLsExemptByHero[hid];
            if (blockLowItemLevel && it.itemLevel < 90 && !exemptLowLv) continue;
            if (blockLowGradeUpgrade && it.grade < 4 && !exemptLowGr) continue;
          }
          eligible.push(entry);
        }

        const preScored = eligible.map(entry => {
          const evalItem = isEnhanceMode ? entry.screenItem : entry.item;
          const ev = fe.evalLoadout({ ...baseEqMap, [slot]: evalItem });
          const sp = buildMemberSpecFromFast(hid, prog, ev);
          const pScore = scoreWorkState(st, hid, sp, allowRaiderHint);
          const mustKeep = partySlotKeys.has(entry.poolKey)
            || (slot === 'weapon' && entry.item.isExclusive && entry.item.exclusiveHeroId === hid);
          const lc = isLootObj ? getItemLootContribution(evalItem) : null;
          const lootPot = lc
            ? ((wantDrop ? lc.drop / 0.05 : 0) + (wantGold ? lc.gold / 0.08 + (lc.isRaider ? 1.1 : 0) : 0))
            : 0;
          return {
            entry,
            ev,
            pScore,
            mustKeep,
            sortKey: pScore,
            dpsSortKey: ev.dpsModel?.dps120 ?? 0,
            gradePotKey: (entry.item.grade * 1000) + ((entry.item.lines?.length ?? 0) * 40) + (entry.item.uniqueId ? 30 : 0) + (lootPot * 25),
            lootSortKey: lootPot * 1000 + (ev.dpsModel?.dps120 ?? 0) * 1e-6,
          };
        });

        const cmpKey = (prop) => (a, b) => (b[prop] - a[prop]) || a.entry.poolKey.localeCompare(b.entry.poolKey);
        const picked = new Map();
        const addTop = (arr, limit) => {
          let added = 0;
          for (let k = 0; k < arr.length && added < limit; k += 1) {
            const pk = arr[k].entry.poolKey;
            if (!picked.has(pk)) {
              picked.set(pk, arr[k]);
              added += 1;
            }
          }
        };
        for (const item of preScored) {
          if (item.mustKeep) picked.set(item.entry.poolKey, item);
        }
        const otherSlotsLsCount = countLoadoutLifestealLines({ ...baseEqMap, [slot]: null });
        const slotNeedsLifesteal = Boolean(
          enforceLifestealOneLine
          && lifestealAchievableByHero[hid]
          && LIFESTEAL_ELIGIBLE_SLOTS.includes(slot)
          && otherSlotsLsCount === 0,
        );
        if (!isLootObj) {
          addTop([...preScored].sort(cmpKey('sortKey')), isEnhanceMode ? 14 : 18);
          if (isEnhanceMode) {
            addTop(preScored.filter(x => x.entry.item.grade >= 5).sort(cmpKey('gradePotKey')), 8);
          }
        } else {
          addTop([...preScored].sort(cmpKey('sortKey')), isEnhanceMode ? 8 : 12);
          addTop([...preScored].sort(cmpKey('dpsSortKey')), isEnhanceMode ? 4 : 6);
          addTop([...preScored].sort(cmpKey('lootSortKey')), isEnhanceMode ? 6 : 8);
          if (isEnhanceMode) {
            addTop(preScored.filter(x => x.entry.item.grade >= 5).sort(cmpKey('gradePotKey')), 6);
          }
        }
        if (enforceLifestealOneLine && LIFESTEAL_ELIGIBLE_SLOTS.includes(slot)) {
          addTop(preScored.filter(x => countItemLifestealLines(x.entry.item) >= 1).sort(cmpKey(slotNeedsLifesteal ? 'sortKey' : 'dpsSortKey')), 6);
        }
        const selected = [...picked.values()];

        for (const cand of selected) {
          const pk = cand.entry.poolKey;
          if (!isEnhanceMode) {
            candDetailByMember[i].set(pk, {
              poolEntry: cand.entry,
              simItem: cand.entry.item,
              evalRes: cand.ev,
              upgradeInfo: null,
              partyScore: cand.pScore,
            });
          } else {
            const singleScoreFn = evRes => {
              const sp = buildMemberSpecFromFast(hid, prog, evRes);
              return scoreWorkState(st, hid, sp, allowRaiderHint);
            };
            const optRes = fe.optimizeSingleItem(slot, cand.entry.item, baseEqMap, {
              targetEnhancement,
              rollFactor,
              transferSeals,
              optimizeWeaponUnique: slot === 'weapon',
              baselineSlotItem: transferSeals ? baselineEquippedByHero[hid][slot] : null,
              scoreFn: singleScoreFn,
              extraAffixIds: extraLootReforgeAffixes,
              requireLifesteal: slotNeedsLifesteal,
            });
            candDetailByMember[i].set(pk, {
              poolEntry: cand.entry,
              simItem: optRes.simulatedItem,
              evalRes: optRes.evalResult,
              upgradeInfo: optRes,
              partyScore: optRes.score,
            });
          }
          unionKeys.add(pk);
        }
      }

      const unionList = [...unionKeys].sort((a, b) => a.localeCompare(b));
      if (!unionList.length) continue;

      // 가중치 행렬 구축: 출처/기존장착 편향 없이 순수 한계 기여도 + 결정론적 미세 타이브레이커(1e-11)
      const weights = Array.from({ length: M }, () => new Array(unionList.length).fill(null));
      for (let i = 0; i < M; i += 1) {
        for (let u = 0; u < unionList.length; u += 1) {
          const pk = unionList[u];
          const detail = candDetailByMember[i].get(pk);
          if (!detail) continue;
          const detTie = (unionList.length - u) * 1e-11 * Math.max(1e-12, Math.abs(beforeSlotPartyScore));
          weights[i][u] = (detail.partyScore - emptyScoreByIdx[i]) + detTie;
        }
      }

      const { assignment } = solveExactSlotAssignment(M, unionList.length, weights);

      const trialKeys = {};
      const trialItems = {};
      const trialMetas = {};
      const trialSpecs = new Map();
      let anyChangeInSlot = false;

      for (let i = 0; i < M; i += 1) {
        const hid = optMembers[i];
        const uIdx = assignment[i];
        const pk = uIdx >= 0 ? unionList[uIdx] : null;
        const detail = pk ? candDetailByMember[i].get(pk) : null;
        trialKeys[hid] = pk;
        trialItems[hid] = detail ? detail.simItem : null;
        trialMetas[hid] = {
          poolEntry: detail ? detail.poolEntry : null,
          upgradeInfo: detail ? detail.upgradeInfo : null,
        };
        if (
          pk !== st.assignedKey[hid][slot]
          || (isEnhanceMode && itemSimSignature(trialItems[hid]) !== itemSimSignature(st.assignedItem[hid][slot]))
        ) {
          anyChangeInSlot = true;
        }
        const fe = fastEvals.get(hid);
        const nextEq = { ...st.assignedItem[hid], [slot]: trialItems[hid] };
        const nextEval = fe.evalLoadout(nextEq);
        trialSpecs.set(hid, buildMemberSpecFromFast(hid, parsedSave.progress[hid], nextEval));
      }

      // 자발적 개인 DPS 하향 교체 방어 (DPS 모드에서 타 파티원이 내 장비를 가져가지 않았는데 개인 DPS가 유의미하게 하락하는 비합리적 교체 차단)
      if (!isLootObj) {
        const assignedKeySet = new Set(Object.values(trialKeys).filter(Boolean));
        let revertedAny = false;
        for (const hid of optMembers) {
          const curK = st.assignedKey[hid][slot];
          const nextK = trialKeys[hid];
          if (!curK || nextK === curK) continue;
          if (assignedKeySet.has(curK)) continue;
          const curSp = st.curSpecsByHero.get(hid);
          const nextSp = trialSpecs.get(hid);
          const curDps = curSp?.dpsModel?.dps120 ?? 0;
          const nextDps = nextSp?.dpsModel?.dps120 ?? 0;
          const dpsDropPct = curDps > 0 ? ((nextDps - curDps) / curDps) * 100 : 0;
          const ampGain = (nextSp?.uniqueImpact?.partyAmp120Pct ?? 0) - (curSp?.uniqueImpact?.partyAmp120Pct ?? 0);
          const cdrGain = (nextSp?.stats?.cdr ?? 0) - (curSp?.stats?.cdr ?? 0);
          const curLs = curSp?.effects?.lifestealLineCount ?? 0;
          const nextLs = nextSp?.effects?.lifestealLineCount ?? 0;
          const securesMandatoryLs = Boolean(enforceLifestealOneLine && curLs === 0 && nextLs >= 1);
          const isValidSupportSynergyGain = Boolean(curSp?.isSupport && (ampGain > 0.5 || cdrGain > 0.025));
          if (!securesMandatoryLs && dpsDropPct < -1.0 && ampGain <= 0.5 && !isValidSupportSynergyGain) {
            trialKeys[hid] = curK;
            trialItems[hid] = st.assignedItem[hid][slot];
            trialMetas[hid] = st.assignedMeta[hid][slot];
            trialSpecs.set(hid, curSp);
            revertedAny = true;
          }
        }
        if (revertedAny) {
          anyChangeInSlot = optMembers.some(
            hid => trialKeys[hid] !== st.assignedKey[hid][slot]
              || (isEnhanceMode && itemSimSignature(trialItems[hid]) !== itemSimSignature(st.assignedItem[hid][slot])),
          );
        }
      }

      if (!anyChangeInSlot) continue;

      const trialPartyList = [
        ...optMembers.map(hid => trialSpecs.get(hid)),
        ...fixedSpecs,
      ];
      const afterSlotPartyScore = scorePartyList(trialPartyList, allowRaiderHint);
      if (afterSlotPartyScore > beforeSlotPartyScore * (1 + 1e-6)) {
        for (const hid of optMembers) {
          st.assignedKey[hid][slot] = trialKeys[hid];
          st.assignedItem[hid][slot] = trialItems[hid];
          st.assignedMeta[hid][slot] = trialMetas[hid];
          st.curSpecsByHero.set(hid, trialSpecs.get(hid));
        }
        passChanged = true;
      }
    }
    return passChanged;
  }

  // 교차 부위 생흡 1줄 최적 위치 탐색: 생흡 1줄이 고가치 부위(예: 무기)에 묶여 있으면 타 생흡 가능 부위(갑옷/장갑/장신구)로 옮겼을 때 순수 파티 점수가 오르는지 동시 탐색
  function polishLifestealSlots(st) {
    if (!enforceLifestealOneLine) return false;
    let movedAny = false;
    for (const hid of optMembers) {
      if (!lifestealAchievableByHero[hid]) continue;
      const curSpec = st.curSpecsByHero.get(hid);
      const lsSlots = curSpec?.effects?.lifestealSlots || [];
      const fe = fastEvals.get(hid);
      const prog = parsedSave.progress[hid];
      const baseEq = st.assignedItem[hid];
      const usedByOthers = new Set();
      for (const oh of optMembers) {
        if (oh === hid) continue;
        for (const sl of EQUIP_SLOTS) {
          const pk = st.assignedKey[oh][sl];
          if (pk) usedByOthers.add(pk);
        }
      }

      const getSlotCands = (sl, needLs) => {
        const origEq = baselineEquippedByHero[hid][sl];
        const blockLowLv = Boolean(prog.level >= 90 && (poolHasEnoughLv90BySlot[sl] || (origEq && origEq.itemLevel >= 90)));
        const blockLowGr = Boolean(isEnhanceMode && prog.level >= 90 && (poolHasEnoughGrade4BySlot[sl] || (origEq && origEq.grade >= 4 && origEq.itemLevel >= 90)));
        const isLsSlot = LIFESTEAL_ELIGIBLE_SLOTS.includes(sl);
        const cands = [];
        for (const entry of poolBySlot[sl]) {
          if (usedByOthers.has(entry.poolKey)) continue;
          const it = entry.item;
          if (!isWeaponMatchingHeroAttackType(it.baseId, hid)) continue;
          if (prog.level < it.itemLevel) continue;
          const itemCanLs = isLsSlot && (countItemLifestealLines(it) >= 1 || (isEnhanceMode && (it.lines?.length ?? 0) > 0));
          const exemptLowLv = itemCanLs && needLowLvLsExemptByHero[hid];
          const exemptLowGr = itemCanLs && needLowGrLsExemptByHero[hid];
          if (blockLowLv && it.itemLevel < 90 && !exemptLowLv) continue;
          if (blockLowGr && it.grade < 4 && !exemptLowGr) continue;
          if (needLs && !isEnhanceMode && countItemLifestealLines(it) < 1) continue;
          cands.push(entry);
        }
        return cands;
      };

      // 생흡 0줄인데 확보 가능한 경우: 사용 가능한 생흡 슬롯 중 최고 파티 점수 장비 강제 복구
      if (lsSlots.length === 0) {
        let bestRecovery = null;
        let bestRecScore = -1;
        for (const dstSlot of LIFESTEAL_ELIGIBLE_SLOTS) {
          const cands = getSlotCands(dstSlot, true);
          for (const entry of cands) {
            let simIt = entry.item;
            let upg = null;
            if (isEnhanceMode) {
              const dstScoreFn = evRes => scoreWorkState(st, hid, buildMemberSpecFromFast(hid, prog, evRes), false);
              upg = fe.optimizeSingleItem(dstSlot, entry.item, baseEq, {
                targetEnhancement,
                rollFactor,
                transferSeals,
                optimizeWeaponUnique: dstSlot === 'weapon',
                baselineSlotItem: transferSeals ? baselineEquippedByHero[hid][dstSlot] : null,
                scoreFn: dstScoreFn,
                extraAffixIds: extraLootReforgeAffixes,
                requireLifesteal: true,
              });
              simIt = upg.simulatedItem;
            }
            const nextEval = fe.evalLoadout({ ...baseEq, [dstSlot]: simIt });
            const nextSpec = buildMemberSpecFromFast(hid, prog, nextEval);
            if ((nextSpec.effects?.lifestealLineCount ?? 0) < 1) continue;
            const sc = scoreWorkState(st, hid, nextSpec, false);
            if (sc > bestRecScore || (sc === bestRecScore && bestRecovery && entry.poolKey.localeCompare(bestRecovery.entry.poolKey) < 0)) {
              bestRecScore = sc;
              bestRecovery = { dstSlot, entry, simIt, upg, nextSpec };
            }
          }
        }
        if (bestRecovery) {
          st.assignedKey[hid][bestRecovery.dstSlot] = bestRecovery.entry.poolKey;
          st.assignedItem[hid][bestRecovery.dstSlot] = bestRecovery.simIt;
          st.assignedMeta[hid][bestRecovery.dstSlot] = { poolEntry: bestRecovery.entry, upgradeInfo: bestRecovery.upg };
          st.curSpecsByHero.set(hid, bestRecovery.nextSpec);
          movedAny = true;
        }
        continue;
      }
      if (lsSlots.length !== 1) continue;
      const curLsSlot = lsSlots[0];
      if (!LIFESTEAL_ELIGIBLE_SLOTS.includes(curLsSlot)) continue;
      const curPartyScore = scoreWorkState(st, null, null, false);
      let bestMove = null;
      let bestMoveScore = curPartyScore * (1 + 1e-5);

      // curLsSlot에서 생흡 제약 없이 최상위 후보 6개 선별
      const curFreeCands = getSlotCands(curLsSlot, false)
        .map(entry => ({ entry, d: fe.evalLoadout({ ...baseEq, [curLsSlot]: isEnhanceMode ? entry.screenItem : entry.item }).dpsModel?.dps120 ?? 0 }))
        .sort((a, b) => (b.d - a.d) || a.entry.poolKey.localeCompare(b.entry.poolKey))
        .slice(0, 6);

      for (const dstSlot of LIFESTEAL_ELIGIBLE_SLOTS) {
        if (dstSlot === curLsSlot) continue;
        const dstLsCands = getSlotCands(dstSlot, true)
          .map(entry => ({
            entry,
            hasNatLs: countItemLifestealLines(entry.item) >= 1 ? 1 : 0,
            d: fe.evalLoadout({ ...baseEq, [dstSlot]: isEnhanceMode ? entry.screenItem : entry.item }).dpsModel?.dps120 ?? 0,
          }))
          .sort((a, b) => (b.hasNatLs - a.hasNatLs) || (b.d - a.d) || a.entry.poolKey.localeCompare(b.entry.poolKey))
          .slice(0, 6);

        for (const dstC of dstLsCands) {
          let dstSim = dstC.entry.item;
          let dstUpg = null;
          if (isEnhanceMode) {
            const dstScoreFn = evRes => {
              const sp = buildMemberSpecFromFast(hid, prog, evRes);
              return scoreWorkState(st, hid, sp, false);
            };
            // curLsSlot을 비운 상태에서 dstSlot이 생흡 1줄을 확보하도록 최적화
            dstUpg = fe.optimizeSingleItem(dstSlot, dstC.entry.item, { ...baseEq, [curLsSlot]: null }, {
              targetEnhancement,
              rollFactor,
              transferSeals,
              optimizeWeaponUnique: dstSlot === 'weapon',
              baselineSlotItem: transferSeals ? baselineEquippedByHero[hid][dstSlot] : null,
              scoreFn: dstScoreFn,
              extraAffixIds: extraLootReforgeAffixes,
              requireLifesteal: true,
            });
            dstSim = dstUpg.simulatedItem;
          }
          if (countItemLifestealLines(dstSim) < 1) continue;

          const eqWithDst = { ...baseEq, [dstSlot]: dstSim };
          for (const srcC of curFreeCands) {
            let srcSim = srcC.entry.item;
            let srcUpg = null;
            if (isEnhanceMode) {
              const srcScoreFn = evRes => {
                const sp = buildMemberSpecFromFast(hid, prog, evRes);
                return scoreWorkState(st, hid, sp, false);
              };
              srcUpg = fe.optimizeSingleItem(curLsSlot, srcC.entry.item, eqWithDst, {
                targetEnhancement,
                rollFactor,
                transferSeals,
                optimizeWeaponUnique: curLsSlot === 'weapon',
                baselineSlotItem: transferSeals ? baselineEquippedByHero[hid][curLsSlot] : null,
                scoreFn: srcScoreFn,
                extraAffixIds: extraLootReforgeAffixes,
                requireLifesteal: false,
              });
              srcSim = srcUpg.simulatedItem;
            }
            const nextEq = { ...eqWithDst, [curLsSlot]: srcSim };
            const nextEval = fe.evalLoadout(nextEq);
            const nextSpec = buildMemberSpecFromFast(hid, prog, nextEval);
            if ((nextSpec.effects?.lifestealLineCount ?? 0) < 1) continue;
            const sc = scoreWorkState(st, hid, nextSpec, false);
            if (sc > bestMoveScore) {
              bestMoveScore = sc;
              bestMove = {
                curLsSlot,
                dstSlot,
                srcEntry: srcC.entry,
                srcSim,
                srcUpg,
                dstEntry: dstC.entry,
                dstSim,
                dstUpg,
                nextSpec,
              };
            }
          }
        }
      }

      if (bestMove) {
        st.assignedKey[hid][bestMove.curLsSlot] = bestMove.srcEntry.poolKey;
        st.assignedItem[hid][bestMove.curLsSlot] = bestMove.srcSim;
        st.assignedMeta[hid][bestMove.curLsSlot] = { poolEntry: bestMove.srcEntry, upgradeInfo: bestMove.srcUpg };
        st.assignedKey[hid][bestMove.dstSlot] = bestMove.dstEntry.poolKey;
        st.assignedItem[hid][bestMove.dstSlot] = bestMove.dstSim;
        st.assignedMeta[hid][bestMove.dstSlot] = { poolEntry: bestMove.dstEntry, upgradeInfo: bestMove.dstUpg };
        st.curSpecsByHero.set(hid, bestMove.nextSpec);
        movedAny = true;
      }
    }
    return movedAny;
  }

  function convergeStrict(st, maxPasses = 8) {
    for (let p = 0; p < maxPasses; p += 1) {
      if (!runSlotPass(st, false)) break;
    }
    for (let lp = 0; lp < 3; lp += 1) {
      if (!polishLifestealSlots(st)) break;
      for (let p = 0; p < 4; p += 1) {
        if (!runSlotPass(st, false)) break;
      }
    }
    return scoreWorkState(st, null, null, false);
  }

  const baseState = cloneWorkState(assignedKey, assignedItem, assignedMeta, curSpecsByHero);
  const baselinePureScore = scoreWorkState(baseState, null, null, false);

  // Branch 1: 순수 목적함수 고정점 수렴
  const sol1 = cloneWorkState(assignedKey, assignedItem, assignedMeta, curSpecsByHero);
  let bestSol = sol1;
  let bestScore = convergeStrict(sol1, 8);

  // Branch 2 (약탈자 2셋 골드 탐색): 힌트 탐색 후 순수 목적함수 고정점 수렴 → 더 높을 때만 채택
  if (wantGold) {
    const sol2 = cloneWorkState(assignedKey, assignedItem, assignedMeta, curSpecsByHero);
    runSlotPass(sol2, true);
    runSlotPass(sol2, true);
    const sc2 = convergeStrict(sol2, 6);
    if (sc2 > bestScore * (1 + 1e-6)) {
      bestSol = sol2;
      bestScore = sc2;
      // 힌트로 새 국소 최적(약탈자 2셋)을 발견한 경우에만 1회 더 힌트 재검증해 2회차 멱등성 완결
      const sol3 = cloneWorkState(bestSol.assignedKey, bestSol.assignedItem, bestSol.assignedMeta, bestSol.curSpecsByHero);
      runSlotPass(sol3, true);
      const sc3 = convergeStrict(sol3, 6);
      if (sc3 > bestScore * (1 + 1e-6)) {
        bestSol = sol3;
        bestScore = sc3;
      }
    }
  }

  // 전체 이득이 극미세 노이즈(0.05% 이하)면 기존 장착 상태 유지 (단, 생흡 미충족 인원이 감소한 경우 무조건 채택)
  const countStateMissingLs = (st) => {
    if (!enforceLifestealOneLine) return 0;
    let miss = 0;
    for (const hid of optMembers) {
      if (!lifestealAchievableByHero[hid]) continue;
      const sp = st.curSpecsByHero.get(hid);
      if ((sp?.effects?.lifestealLineCount ?? 0) < 1) miss += 1;
    }
    return miss;
  };
  const baseMissingLs = countStateMissingLs(baseState);
  const bestMissingLs = countStateMissingLs(bestSol);
  const chosenState = (
    bestMissingLs < baseMissingLs
    || (bestMissingLs === baseMissingLs && bestScore > baselinePureScore * (1 + 0.0005))
  ) ? bestSol : baseState;
  for (const hid of optMembers) {
    for (const slot of EQUIP_SLOTS) {
      assignedKey[hid][slot] = chosenState.assignedKey[hid][slot];
      assignedItem[hid][slot] = chosenState.assignedItem[hid][slot];
      assignedMeta[hid][slot] = chosenState.assignedMeta[hid][slot];
    }
    curSpecsByHero.set(hid, chosenState.curSpecsByHero.get(hid));
  }

  // 5) 최종 안전 검증: 배정된 poolKey 중복 0건 보장 & 최종 heroStatsById 구축
  const usedPoolKeys = new Set();
  const optimizedHeroStatsById = {};
  const finalEvalResByHero = new Map();
  const finalSpecsList = [];

  for (const hid of optMembers) {
    for (const slot of EQUIP_SLOTS) {
      const pk = assignedKey[hid][slot];
      if (!pk) continue;
      if (usedPoolKeys.has(pk)) {
        // 이론상 불가능하지만 방어적으로 원복
        assignedKey[hid][slot] = null;
        assignedItem[hid][slot] = null;
        assignedMeta[hid][slot] = { poolEntry: null, upgradeInfo: null };
      } else {
        usedPoolKeys.add(pk);
      }
    }
    const fe = fastEvals.get(hid);
    const finalRes = fe.evalLoadout(assignedItem[hid]);
    finalEvalResByHero.set(hid, finalRes);
    const specObj = buildMemberSpecFromFast(hid, parsedSave.progress[hid], finalRes);
    finalSpecsList.push(specObj);
    // 대균열 보스 페이즈에서 균열 전용 고유옵션(u_cw_reflux/u_cw_momentum)이 잘못 적용되지 않도록 bossUniqueImpact 분리 평가
    let bossUniqueImpact = specObj.uniqueImpact;
    if (!isBoss) {
      const feBoss = createHeroFastEvaluator(parsedSave, hid, { target: 'boss' });
      bossUniqueImpact = feBoss.evalLoadout(assignedItem[hid])?.dpsModel?.uniqueImpact ?? specObj.uniqueImpact;
    }
    optimizedHeroStatsById[hid] = {
      level: specObj.level,
      trLevel: specObj.trLevel,
      trSpent: specObj.trSpent,
      trUnspent: specObj.trUnspent,
      specSource: 'save',
      stats: specObj.stats,
      effects: specObj.effects,
      uniqueImpact: specObj.uniqueImpact,
      bossUniqueImpact,
      dpsModel: specObj.dpsModel,
      activeLoadout: specObj.activeLoadout,
      skillRankMult: specObj.skillRankMult,
      exclEngCount: specObj.exclEngCount,
    };
  }
  const optimizedLootStats = computePartyLootStats([...finalSpecsList, ...fixedSpecs], parsedSave);

  // 6) 최종 정밀 파티 평가 (Baseline vs Optimized — 동일 기준 단수로 DPS 비교해 단수 이동 왜곡 차단)
  const sameRefFloor = !isBoss ? (baselineEval?.partySummary?.refFloor ?? refFloor) : null;
  const optimizedEval = isBoss
    ? evaluateWorldBoss6PartyCut({ members: uniqueMembers, parsedSave, heroStatsById: optimizedHeroStatsById, simContext, bossId })
    : evaluateRiftPartyCut({ members: uniqueMembers, parsedSave, heroStatsById: optimizedHeroStatsById, simContext, targetFloor: sameRefFloor });

  // 7) 액션 리스트 및 파티원별 6부위 전체표 생성
  const basePartyDps = isBoss
    ? Number(baselineEval?.bossMap?.[targetBossDef.id]?.effectivePartyDps ?? 0)
    : Number(baselineEval?.partySummary?.partyDpsAtRefFloor ?? 0);
  const optPartyDps = isBoss
    ? Number(optimizedEval?.bossMap?.[targetBossDef.id]?.effectivePartyDps ?? 0)
    : Number(optimizedEval?.targetEvaluation?.effectivePartyDps ?? optimizedEval?.partySummary?.partyDpsAtRefFloor ?? 0);
  const partyDpsDelta = Math.round(optPartyDps - basePartyDps);
  const partyDpsDeltaPct = basePartyDps > 0 ? round(((optPartyDps - basePartyDps) / basePartyDps) * 100, 2) : 0;

  // Baseline 파티원별 기여도 맵
  const baseContribList = isBoss
    ? (baselineEval?.bossMap?.[targetBossDef.id]?.memberContributions || [])
    : (baselineEval?.partySummary?.memberContributions || []);
  const optContribList = isBoss
    ? (optimizedEval?.bossMap?.[targetBossDef.id]?.memberContributions || [])
    : (optimizedEval?.partySummary?.memberContributions || []);
  const baseContribMap = new Map(baseContribList.map(c => [c.heroId, c]));
  const optContribMap = new Map(optContribList.map(c => [c.heroId, c]));

  // 어떤 파티원이 누구에게서 장비를 가져갔는지 역매핑 (정확한 '양보' 표기용)
  const finalOwnerByPoolKey = new Map();
  for (const hid of optMembers) {
    for (const slot of EQUIP_SLOTS) {
      const pk = assignedKey[hid][slot];
      if (pk) finalOwnerByPoolKey.set(pk, hid);
    }
  }
  const actions = [];
  const byHero = [];

  for (const hid of optMembers) {
    const hero = HERO_MAP.get(hid);
    const prog = parsedSave.progress[hid];
    const fe = fastEvals.get(hid);
    const baseHeroEval = baseEvalResByHero.get(hid);
    const optHeroEval = finalEvalResByHero.get(hid);
    const baseHeroDps = baseHeroEval.dpsModel.dps120;
    const optHeroDps = optHeroEval.dpsModel.dps120;
    const heroDpsDeltaPct = baseHeroDps > 0 ? round(((optHeroDps - baseHeroDps) / baseHeroDps) * 100, 2) : 0;
    const baseC = baseContribMap.get(hid);
    const optC = optContribMap.get(hid);

    const heroSlots = [];
    for (const slot of EQUIP_SLOTS) {
      const fromKey = baselineKeyByHero[hid][slot];
      const toKey = assignedKey[hid][slot];
      const fromItem = baselineEquippedByHero[hid][slot];
      const toItem = assignedItem[hid][slot];
      const meta = assignedMeta[hid][slot] || {};
      const entry = meta.poolEntry;
      const upg = meta.upgradeInfo;

      const itemChanged = fromKey !== toKey;
      const hasWork = Boolean(
        isEnhanceMode && upg && (
          (upg.costs?.enhanceSteps ?? 0) > 0
          || upg.recommendedReforge
          || upg.recommendedUniqueChange
          || upg.transferredSeals
        ),
      );

      let originLabel = '유지';
      let actionType = 'keep';
      if (itemChanged) {
        if (!entry) {
          originLabel = '장착 해제';
          actionType = 'unequip';
        } else if (entry.originType === 'inventory') {
          originLabel = '가방';
          actionType = 'equip';
        } else if (entry.originType === 'stash') {
          originLabel = '창고';
          actionType = 'equip';
        } else if (entry.originType === 'benched') {
          originLabel = `${entry.originHeroName} (미출전)`;
          actionType = 'move';
        } else if (entry.originType === 'party') {
          originLabel = `${entry.originHeroName} 장착중`;
          actionType = 'swap';
        }
      } else if (hasWork) {
        const onlyUnique = Boolean(upg?.recommendedUniqueChange && !(upg?.costs?.enhanceSteps > 0) && !upg?.recommendedReforge);
        originLabel = onlyUnique
          ? '무기 고유 효과 변경'
          : (upg?.recommendedUniqueChange ? '현재 장착 강화·재련·고유변경' : '현재 장착 강화·재련');
        actionType = 'upgrade';
      }

      // asIs 모드에서도 배정된 무기(grade >= 4)의 고유 효과 변경으로 환산이 유의미하게 오르는 경우 힌트 산출
      let weaponUniqueHint = null;
      if (!isEnhanceMode && slot === 'weapon' && toItem && Number(toItem.grade ?? 0) >= 4) {
        const uPool = getLegalWeaponUniquePool(toItem);
        if (uPool.length > 1) {
          const curEqWithTo = { ...assignedItem[hid], weapon: toItem };
          const baseEvU = fe.evalLoadout(curEqWithTo);
          const baseScU = baseEvU.dpsModel?.dps120 ?? 0;
          let bestUid = toItem.uniqueId ?? null;
          let bestScU = baseScU;
          for (const candUid of uPool) {
            if (candUid === toItem.uniqueId) continue;
            const simU = buildSimulatedItem(toItem, { uniqueId: candUid });
            const evU = fe.evalLoadout({ ...assignedItem[hid], weapon: simU });
            const scU = evU.dpsModel?.dps120 ?? 0;
            if (scU > bestScU + 1e-6) {
              bestScU = scU;
              bestUid = candUid;
            }
          }
          if (bestUid && bestUid !== toItem.uniqueId && baseScU > 0 && bestScU > baseScU * 1.01) {
            const hintDeltaPct = round(((bestScU - baseScU) / baseScU) * 100, 1);
            weaponUniqueHint = {
              fromUniqueId: toItem.uniqueId ?? null,
              fromUniqueName: toItem.uniqueName || '없음',
              toUniqueId: bestUid,
              toUniqueName: uniqueEffects[bestUid]?.name ?? bestUid,
              deltaScorePct: hintDeltaPct,
              deltaPct: hintDeltaPct,
              skillId: EXCLUSIVE_WEAPON_UNIQUE_IMPACTS[bestUid]?.skillId ?? null,
            };
          }
        }
      }

      // 이 슬롯의 개인 DPS 변화량 산출:
      // - 다른 슬롯도 함께 교체/업그레이드된 경우, 최종 배정 세팅(assignedItem[hid])에서
      //   이 슬롯만 원래 장비(fromItem)로 되돌렸을 때의 한계 기여도(marginalDeltaPct)를 함께 계산하여
      //   세트 동시 교체 시너지(예: 장신구 CDR 확보 + 부츠 딜옵션 전환)가 마이너스 오표기되는 현상을 차단한다.
      const otherSlotModified = EQUIP_SLOTS.some(s => {
        if (s === slot) return false;
        if (baselineKeyByHero[hid][s] !== assignedKey[hid][s]) return true;
        const mOther = assignedMeta[hid][s]?.upgradeInfo;
        return Boolean(isEnhanceMode && mOther && (
          (mOther.costs?.enhanceSteps ?? 0) > 0
          || mOther.recommendedReforge
          || mOther.recommendedUniqueChange
          || mOther.transferredSeals
        ));
      });
      let slotStandaloneAsIsDeltaPct = 0;
      let slotStandaloneFinalDeltaPct = 0;
      if (entry && baseHeroDps > 0) {
        const asIsEv = fe.evalLoadout({ ...baselineEquippedByHero[hid], [slot]: entry.item });
        slotStandaloneAsIsDeltaPct = round(((asIsEv.dpsModel.dps120 - baseHeroDps) / baseHeroDps) * 100, 2);
        if (toItem) {
          const finalEv = fe.evalLoadout({ ...baselineEquippedByHero[hid], [slot]: toItem });
          slotStandaloneFinalDeltaPct = round(((finalEv.dpsModel.dps120 - baseHeroDps) / baseHeroDps) * 100, 2);
        }
      }
      let slotMarginalAsIsDeltaPct = slotStandaloneAsIsDeltaPct;
      let slotMarginalFinalDeltaPct = slotStandaloneFinalDeltaPct;
      if (otherSlotModified && optHeroDps > 0 && (itemChanged || hasWork)) {
        const withoutSlotEv = fe.evalLoadout({ ...assignedItem[hid], [slot]: fromItem || null });
        const withoutSlotDps = withoutSlotEv.dpsModel.dps120;
        if (withoutSlotDps > 0) {
          slotMarginalFinalDeltaPct = round(((optHeroDps - withoutSlotDps) / withoutSlotDps) * 100, 2);
          if (entry) {
            const asIsInFinalEv = fe.evalLoadout({ ...assignedItem[hid], [slot]: entry.item });
            slotMarginalAsIsDeltaPct = round(((asIsInFinalEv.dpsModel.dps120 - withoutSlotDps) / withoutSlotDps) * 100, 2);
          } else {
            slotMarginalAsIsDeltaPct = slotMarginalFinalDeltaPct;
          }
        }
      }
      const slotAsIsDeltaPct = otherSlotModified ? slotMarginalAsIsDeltaPct : slotStandaloneAsIsDeltaPct;
      const slotFinalDeltaPct = otherSlotModified ? slotMarginalFinalDeltaPct : slotStandaloneFinalDeltaPct;
      const isSetSynergyGain = Boolean(
        otherSlotModified
        && itemChanged
        && (isEnhanceMode ? slotStandaloneFinalDeltaPct : slotStandaloneAsIsDeltaPct) < -0.05
        && (isEnhanceMode ? slotMarginalFinalDeltaPct : slotMarginalAsIsDeltaPct) >= -0.05,
      );

      // A→B 상세 환산 핸드오프 페이로드 (변경/강화 건에 대해 즉시 생성)
      let handoffPayload = null;
      if ((itemChanged || hasWork) && toItem) {
        const baseActual = computeHeroActualStats(parsedSave, hid, { target: fastTarget });
        handoffPayload = {
          heroId: hid,
          level: prog.level,
          trLevel: prog.tr?.level ?? 0,
          trAlloc: { ...(prog.tr?.alloc ?? {}) },
          slot,
          equippedItem: fromItem?.conversionItem || baseActual?.conversionInput?.equipped?.[slot] || null,
          candidateItem: toItem.conversionItem || entry?.item?.conversionItem || null,
          allEquipped: baseActual?.conversionInput?.equipped || null,
          allocated: baseActual?.conversionInput?.allocated || null,
          otherModifiers: baseActual?.conversionInput?.otherModifiers || [],
          nonTrOtherModifiers: baseActual?.conversionInput?.nonTrOtherModifiers || null,
          actualStats: baseActual?.displayStats || null,
          activeLoadout: prog.activeLoadout ?? null,
          sourceLabel: `파티 장비 분배 · ${hero.name} (${DIST_SLOT_NAMES[slot]} · ${originLabel})`,
        };
      }

      const toLoot = getItemLootContribution(toItem || entry?.item || null);
      const fromLoot = getItemLootContribution(fromItem);
      // 기존 장비(fromKey)를 다른 파티원이 실제로 가져갔는지 판별 (가짜 '파티 분배 양보' 차단)
      const takenByHeroId = (itemChanged && fromKey)
        ? (finalOwnerByPoolKey.get(fromKey) && finalOwnerByPoolKey.get(fromKey) !== hid ? finalOwnerByPoolKey.get(fromKey) : null)
        : null;
      const takenByHeroName = takenByHeroId ? (HERO_MAP.get(takenByHeroId)?.name ?? takenByHeroId) : null;
      const effDeltaCheck = isEnhanceMode ? slotFinalDeltaPct : slotAsIsDeltaPct;
      let tradeoffReason = 'none';
      if (itemChanged && isSetSynergyGain) {
        tradeoffReason = 'set_synergy';
      } else if ((itemChanged || hasWork) && effDeltaCheck < -0.05) {
        if (takenByHeroId) tradeoffReason = 'shared_to_ally';
        else if (enforceLifestealOneLine && (countItemLifestealLines(toItem) > countItemLifestealLines(fromItem) || upg?.recommendedReforge?.toAffixId === LIFESTEAL_AFFIX_ID)) tradeoffReason = 'lifesteal_required';
        else if (isLootObj) tradeoffReason = 'loot_tradeoff';
        else tradeoffReason = 'party_synergy';
      }
      const slotRecord = {
        slot,
        slotName: DIST_SLOT_NAMES[slot],
        itemChanged,
        hasWork,
        actionType,
        originType: entry?.originType || 'none',
        originHeroId: entry?.originHeroId || null,
        originHeroName: entry?.originHeroName || null,
        originLabel,
        fromItemTakenByHeroId: takenByHeroId,
        fromItemTakenByHeroName: takenByHeroName,
        tradeoffReason,
        fromItem,
        rawToItem: entry?.item || null,
        toItem,
        slotAsIsDeltaPct,
        slotFinalDeltaPct,
        slotStandaloneDeltaPct: isEnhanceMode ? slotStandaloneFinalDeltaPct : slotStandaloneAsIsDeltaPct,
        slotMarginalDeltaPct: isEnhanceMode ? slotMarginalFinalDeltaPct : slotMarginalAsIsDeltaPct,
        toDropPct: round(toLoot.drop * 100, 2),
        toGoldPct: round(toLoot.gold * 100, 2),
        toIsRaider: toLoot.isRaider,
        toIsGreed: Boolean(toLoot.isGreed),
        dropDeltaPct: round((toLoot.drop - fromLoot.drop) * 100, 2),
        goldDeltaPct: round((toLoot.gold - fromLoot.gold) * 100, 2),
        recommendedReforge: isEnhanceMode ? (upg?.recommendedReforge ?? null) : null,
        recommendedUniqueChange: isEnhanceMode ? (upg?.recommendedUniqueChange ?? null) : null,
        weaponUniqueHint,
        transferredSeals: Boolean(isEnhanceMode && upg?.transferredSeals),
        costs: isEnhanceMode ? (upg?.costs ?? null) : null,
        workSteps: isEnhanceMode ? (upg?.workSteps ?? []) : [],
        workSummary: isEnhanceMode
          ? (upg?.workSummary || '즉시 교체 가능')
          : (itemChanged ? '추가 강화 없이 즉시 교체' : '현재 유지'),
        handoffPayload,
      };
      heroSlots.push(slotRecord);

      if (itemChanged || hasWork) {
        actions.push({
          id: `${hid}:${slot}`,
          heroId: hid,
          heroName: hero.name,
          role: HERO_BENCH_30[hid].role,
          aspect: hero.aspect,
          aspectName: ASPECT_NAMES[hero.aspect] ?? hero.aspect,
          level: prog.level,
          trLevel: prog.tr?.level ?? 0,
          ...slotRecord,
          heroTotalDeltaPct: heroDpsDeltaPct,
          heroContribBefore: baseC?.effectiveContribDps ?? 0,
          heroContribAfter: optC?.effectiveContribDps ?? 0,
        });
      }
    }

    const blLoot = baselineLootStats.byHero[hid] || { dropPct: 0, goldPct: 0, raider2Active: false };
    const opLoot = optimizedLootStats.byHero[hid] || { dropPct: 0, goldPct: 0, raider2Active: false };
    byHero.push({
      heroId: hid,
      heroName: hero.name,
      role: HERO_BENCH_30[hid].role,
      aspect: hero.aspect,
      aspectName: ASPECT_NAMES[hero.aspect] ?? hero.aspect,
      level: prog.level,
      trLevel: prog.tr?.level ?? 0,
      heroDpsBefore: Math.round(baseHeroDps),
      heroDpsAfter: Math.round(optHeroDps),
      heroDpsDeltaPct,
      contribBefore: baseC?.effectiveContribDps ?? 0,
      contribAfter: optC?.effectiveContribDps ?? 0,
      contribDeltaPct: (baseC?.effectiveContribDps ?? 0) > 0
        ? round((((optC?.effectiveContribDps ?? 0) - baseC.effectiveContribDps) / baseC.effectiveContribDps) * 100, 2)
        : 0,
      dropBeforePct: blLoot.dropPct,
      dropAfterPct: opLoot.dropPct,
      goldBeforePct: blLoot.goldPct,
      goldAfterPct: opLoot.goldPct,
      raider2Before: blLoot.raider2Active,
      raider2After: opLoot.raider2Active,
      changedCount: heroSlots.filter(s => s.itemChanged).length,
      upgradeCount: heroSlots.filter(s => !s.itemChanged && s.hasWork).length,
      lifestealLines: optHeroEval.effects?.lifestealLineCount ?? countLoadoutLifestealLines(assignedItem[hid]),
      lifestealSlots: optHeroEval.effects?.lifestealSlots ?? [],
      lifestealMet: (optHeroEval.effects?.lifestealLineCount ?? countLoadoutLifestealLines(assignedItem[hid])) >= 1,
      lifestealAchievable: Boolean(lifestealAchievableByHero[hid]),
      slots: heroSlots,
    });
  }

  // 액션 정렬: 실제 장비 교체 우선 → 파밍 모드에서는 드랍·골드/약탈자 기여 우선, 일반 모드에서는 기여 DPS 내림차순
  actions.sort((a, b) => {
    const typeScore = t => (t === 'swap' || t === 'move' || t === 'equip' ? 2 : (t === 'upgrade' ? 1 : 0));
    const td = typeScore(b.actionType) - typeScore(a.actionType);
    if (td !== 0) return td;
    if (isLootObj) {
      const lScore = x => (wantDrop ? (x.toDropPct || 0) / 5 : 0) + (wantGold ? (x.toGoldPct || 0) / 8 + (x.toIsRaider ? 1.0 : 0) : 0);
      const ld = lScore(b) - lScore(a);
      if (Math.abs(ld) > 0.05) return ld;
    }
    const contribDiff = (b.heroContribAfter - b.heroContribBefore) - (a.heroContribAfter - a.heroContribBefore);
    if (Math.abs(contribDiff) > 100) return contribDiff;
    return b.slotFinalDeltaPct - a.slotFinalDeltaPct;
  });

  const changedSlotCount = actions.filter(a => a.itemChanged).length;
  const upgradeOnlySlotCount = actions.filter(a => !a.itemChanged && a.hasWork).length;
  const uniqueChangeCount = actions.filter(a => Boolean(a.recommendedUniqueChange)).length;

  // 전후 핵심 지표 요약
  let riftDiff = null;
  let bossDiff = null;
  if (!isBoss) {
    riftDiff = {
      comfortBefore: baselineEval?.comfortCut?.floor ?? null,
      comfortAfter: optimizedEval?.comfortCut?.floor ?? null,
      recBefore: baselineEval?.recommendedFarming?.floor ?? null,
      recAfter: optimizedEval?.recommendedFarming?.floor ?? null,
      minBefore: baselineEval?.minCut?.floor ?? null,
      minAfter: optimizedEval?.minCut?.floor ?? null,
      minTimeBefore: baselineEval?.minCut?.clearTimeSec ?? null,
      minTimeAfter: optimizedEval?.minCut?.clearTimeSec ?? null,
      lphBefore: baselineEval?.recommendedFarming?.legendPlusPerHour ?? null,
      lphAfter: optimizedEval?.recommendedFarming?.legendPlusPerHour ?? null,
      tphBefore: baselineEval?.recommendedFarming?.transcendentPlusPerHour ?? null,
      tphAfter: optimizedEval?.recommendedFarming?.transcendentPlusPerHour ?? null,
      mphBefore: baselineEval?.recommendedFarming?.mythicPlusPerHour ?? null,
      mphAfter: optimizedEval?.recommendedFarming?.mythicPlusPerHour ?? null,
      trXpRecBefore: baselineEval?.recommendedTrXp?.floor ?? null,
      trXpRecAfter: optimizedEval?.recommendedTrXp?.floor ?? null,
      trXpPerHourBefore: baselineEval?.recommendedFarming?.trXpPerHour ?? null,
      trXpPerHourAfter: optimizedEval?.recommendedFarming?.trXpPerHour ?? null,
      trLvPerHourBefore: baselineEval?.recommendedFarming?.trLevelsPerHour ?? null,
      trLvPerHourAfter: optimizedEval?.recommendedFarming?.trLevelsPerHour ?? null,
    };
  } else {
    const bBefore = baselineEval?.bossMap?.[targetBossDef.id] ?? baselineEval?.bosses?.[0];
    const bAfter = optimizedEval?.bossMap?.[targetBossDef.id] ?? optimizedEval?.bosses?.[0];
    bossDiff = {
      bossId: targetBossDef.id,
      bossName: targetBossDef.shortName,
      comfortBefore: bBefore?.comfortCutStep ?? -1,
      comfortAfter: bAfter?.comfortCutStep ?? -1,
      minBefore: bBefore?.minCutStep ?? -1,
      minAfter: bAfter?.minCutStep ?? -1,
      clearTimeBefore: bBefore?.minClearTimeSec ?? null,
      clearTimeAfter: bAfter?.minClearTimeSec ?? null,
      sameStepTimeBefore: bBefore?.steps?.[Math.max(0, bBefore?.minCutStep ?? 0)]?.clearTimeSec ?? null,
      sameStepTimeAfter: bAfter?.steps?.[Math.max(0, bBefore?.minCutStep ?? 0)]?.clearTimeSec ?? null,
      nextStepNum: bAfter?.nextStepNum ?? bBefore?.nextStepNum ?? null,
      nextRatioBefore: bBefore?.nextStepDpsRatioPct ?? null,
      nextRatioAfter: bAfter?.nextStepDpsRatioPct ?? null,
      fiveBossSummary: (optimizedEval?.bosses || []).map(ba => {
        const bb = baselineEval?.bossMap?.[ba.bossId];
        return {
          bossId: ba.bossId,
          shortName: ba.shortName,
          minBefore: bb?.minCutStep ?? -1,
          minAfter: ba.minCutStep ?? -1,
          dpsDeltaPct: (bb?.effectivePartyDps ?? 0) > 0
            ? round(((ba.effectivePartyDps - bb.effectivePartyDps) / bb.effectivePartyDps) * 100, 1)
            : 0,
        };
      }),
    };
  }

  const elapsedMs = Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) * 10) / 10;

  const recBeforeObj = !isBoss ? baselineEval?.recommendedFarming : null;
  const recAfterObj = !isBoss ? optimizedEval?.recommendedFarming : null;
  const tphBefore = recBeforeObj?.transcendentPlusPerHour ?? null;
  const tphAfter = recAfterObj?.transcendentPlusPerHour ?? null;
  const gphBefore = recBeforeObj?.goldPerHour ?? null;
  const gphAfter = recAfterObj?.goldPerHour ?? null;
  const trXpBefore = recBeforeObj?.trXpPerHour ?? null;
  const trXpAfter = recAfterObj?.trXpPerHour ?? null;
  const trLvBefore = recBeforeObj?.trLevelsPerHour ?? null;
  const trLvAfter = recAfterObj?.trLevelsPerHour ?? null;
  const tphDeltaPct = (tphBefore != null && tphBefore > 0 && tphAfter != null)
    ? round(((tphAfter - tphBefore) / tphBefore) * 100, 1)
    : null;
  const gphDeltaPct = (gphBefore != null && gphBefore > 0 && gphAfter != null)
    ? round(((gphAfter - gphBefore) / gphBefore) * 100, 1)
    : null;
  const trXpDeltaPct = (trXpBefore != null && trXpBefore > 0 && trXpAfter != null)
    ? round(((trXpAfter - trXpBefore) / trXpBefore) * 100, 1)
    : null;
  const allTrMaxed = Boolean(baselineEval?.partySummary?.allTrMaxed);
  const avgTrLevel = Number(baselineEval?.partySummary?.avgTrLevel ?? 0);
  const demeBefore = (tphBefore > 0 && gphBefore > 0)
    ? (allTrMaxed || !(trXpBefore > 0) ? Math.sqrt(tphBefore * gphBefore) : (tphBefore ** 0.42) * (gphBefore ** 0.38) * (trXpBefore ** 0.20))
    : null;
  const demeAfter = (tphAfter > 0 && gphAfter > 0)
    ? (allTrMaxed || !(trXpAfter > 0) ? Math.sqrt(tphAfter * gphAfter) : (tphAfter ** 0.42) * (gphAfter ** 0.38) * (trXpAfter ** 0.20))
    : null;
  const demeDeltaPct = (demeBefore != null && demeBefore > 0 && demeAfter != null)
    ? round(((demeAfter - demeBefore) / demeBefore) * 100, 1)
    : null;

  const lootDiff = {
    dropBeforePct: baselineLootStats.totalDropPct,
    dropAfterPct: optimizedLootStats.totalDropPct,
    dropDeltaPct: round(optimizedLootStats.totalDropPct - baselineLootStats.totalDropPct, 2),
    goldBeforePct: baselineLootStats.totalGoldPct,
    goldAfterPct: optimizedLootStats.totalGoldPct,
    goldDeltaPct: round(optimizedLootStats.totalGoldPct - baselineLootStats.totalGoldPct, 2),
    raider2Before: baselineLootStats.raider2HeroCount,
    raider2After: optimizedLootStats.raider2HeroCount,
    nodeDropPct: optimizedLootStats.nodeDropPct,
    nodeGoldPct: optimizedLootStats.nodeGoldPct,
    tphBefore,
    tphAfter,
    tphDeltaPct,
    gphBefore,
    gphAfter,
    gphDeltaPct,
    trXpBefore,
    trXpAfter,
    trXpDeltaPct,
    trLvBefore,
    trLvAfter,
    avgTrLevel,
    allTrMaxed,
    demeDeltaPct,
  };

  return {
    status: 'ready',
    mode: isBoss ? 'boss' : 'rift',
    bossId: isBoss ? targetBossDef.id : null,
    optimizeMode,
    optimizeObjective: objective,
    includeBenchedEquipped,
    members: uniqueMembers,
    optimizedMembers: optMembers,
    poolStats: {
      totalItems: poolByKey.size,
      byOrigin: originCounts,
    },
    summary: {
      baselinePartyDps: Math.round(basePartyDps),
      optimizedPartyDps: Math.round(optPartyDps),
      partyDpsDelta,
      partyDpsDeltaPct,
      changedSlotCount,
      upgradeOnlySlotCount,
      uniqueChangeCount,
      totalActionCount: actions.length,
      riftDiff,
      bossDiff,
      lootDiff,
    },
    actions,
    byHero,
    optimizedHeroStatsById,
    baselineEval,
    optimizedEval,
    elapsedMs,
  };
}

// ============================================================================
// 10. 파티 환산 기반 스킬 트리(4스킬 · 분기 · SP · 전무 연동) 최적화 엔진
//     - 60Hz VoxelSim-Next 40개 합법 스킬 조합(sim-3eng + sim-1eng) 디바이어스 앙상블
//     - 현재 장착 장비(또는 분배 미리보기 장비)의 전용 무기 고유옵션·각인 실시간 결합
//     - 현재 파티원별 환산 DPS 비중 · 보조 딜증 · 생존 안전 게이트(riftSustain) 반영
// ============================================================================

function skillComboKey(skills) {
  return [...(skills || []).map(s => (typeof s === 'string' ? s : s?.id)).filter(Boolean)].sort().join('|');
}

function variantArrayToBranchCode(arr) {
  if (!Array.isArray(arr) || arr.length === 0) return '0';
  const hasA = arr.includes(0);
  const hasB = arr.includes(1);
  if (hasA && hasB) return 'AB';
  if (hasA) return 'A';
  if (hasB) return 'B';
  return '0';
}

function isBranchCodeSatisfied(curBranch, recBranch) {
  const rec = String(recBranch || '0').toUpperCase();
  const cur = String(curBranch || '0').toUpperCase();
  if (!rec || rec === '0' || rec === 'NONE') return true;
  if (rec === 'A') return cur === 'A' || cur === 'AB';
  if (rec === 'B') return cur === 'B' || cur === 'AB';
  if (rec === 'AB') return cur === 'AB';
  return true;
}

function debiasSimEngravings(engravings, skillSet, heroId, targetType) {
  let simDpsMult = 1.0;
  let simAmpAdd = 0.0;
  for (const e of engravings || []) {
    const eid = typeof e === 'string' ? e : e?.id;
    const rec = EXCLUSIVE_WEAPON_UNIQUE_IMPACTS[eid];
    if (!rec || rec.heroId !== heroId) continue;
    if (rec.skillId && !skillSet.has(rec.skillId)) continue;
    const g = Number(e?.grade || 8);
    const refVal = g >= 8
      ? rec.val8
      : (g <= 5 ? rec.val5 : (rec.val5 + (rec.val8 - rec.val5) * ((g - 5) / 3)));
    const imp = computeExclusiveUniqueImpact(eid, refVal, g, 0, targetType, {
      rawCritChance: 1,
      critChance: 1,
      cdr: 0.75,
      atkSpeed: 2.99,
      speedCap: 3.0,
    });
    const effDelta = Math.max(0, imp.delta120Pct || 0);
    simDpsMult *= clamp(Math.pow(1 + effDelta / 100, 0.85), 0.85, 3.8);
    simAmpAdd += clamp(imp.partyAmp120Pct || 0, 0, 35);
  }
  return { simDpsMult, simAmpAdd };
}

function buildObjectiveRankMap(list) {
  const m = new Map();
  if (!Array.isArray(list)) return m;
  list.forEach((item, idx) => {
    const k = skillComboKey(item?.skills);
    if (k && !m.has(k)) m.set(k, { rank: idx + 1, item });
  });
  return m;
}

function computeCadenceFactorForLoadout(heroId, stats, uniques, loadoutIds) {
  if (!stats) return 1.0;
  const userCdr = clamp(stats.cdr ?? 0, 0, 0.75);
  const aspdProf = getHeroAttackSpeedProfile(heroId, {
    cdr: userCdr,
    activeLoadout: loadoutIds,
    uniques: uniques || {},
  });
  const wAspd = aspdProf.realAttackSpeedWeight;
  const baseSpd = heroBases[heroId]?.base_atk_speed || 1.0;
  const effSpd = Math.min(stats.speed_cap ?? (baseSpd * 3.0), stats.atk_speed ?? baseSpd);
  const spdNorm = clamp(effSpd / baseSpd, 0.5, 3.0);
  const satSpd = spdNorm / (1 + 0.18 * Math.max(0, spdNorm - 1));
  const skillRate = (12.0 + 1.8) / (12.0 * (1 - userCdr) + 1.8);
  return Math.max(0.2, (1 - wAspd) * skillRate + wAspd * satSpd);
}

function evaluateHeroSkillCombosForMode({
  heroId,
  mode,
  detail3,
  detail1,
  parsedSave,
  equippedOverride,
  partyEval,
  supportCount,
}) {
  const targetType = mode === 'boss' ? 'boss' : 'rift';
  const baseDetail = detail3 || detail1;
  if (!baseDetail?.skillCombos?.length) return null;

  const bench = HERO_BENCH_30[heroId] || null;
  const heroMeta = HERO_MAP.get(heroId) || null;
  const isSupport = baseDetail.role === 'healer' || Boolean(bench?.isSup);
  const hasSaveProg = Boolean(parsedSave?.progress?.[heroId]);
  const prog = hasSaveProg ? parsedSave.progress[heroId] : null;
  const actual = hasSaveProg
    ? computeHeroActualStats(parsedSave, heroId, {
      target: targetType,
      equippedOverride: equippedOverride || null,
    })
    : null;

  const userExcl = [];
  if (actual) {
    for (const [uid, u] of Object.entries(actual.effects?.uniques || {})) {
      const rec = EXCLUSIVE_WEAPON_UNIQUE_IMPACTS[uid];
      if (rec && rec.heroId === heroId) {
        userExcl.push({
          id: uid,
          name: u.name || rec.name || uid,
          skillId: rec.skillId || null,
          value: Number(u.value ?? rec.val5 ?? 0),
          grade: Number(u.grade ?? 6),
          awaken: Number(u.awaken ?? 0),
          source: u.source || 'intrinsic',
        });
      }
    }
  }

  const statCtx = actual ? {
    rawCritChance: actual.stats.raw_crit_chance ?? actual.stats.crit_chance ?? 0.5,
    critChance: actual.stats.crit_chance ?? 0.5,
    cdr: actual.stats.cdr ?? 0.35,
    atkSpeed: actual.stats.atk_speed ?? 1.5,
    speedCap: actual.stats.speed_cap ?? 3.0,
  } : {
    rawCritChance: 1.0,
    critChance: 1.0,
    cdr: 0.75,
    atkSpeed: 2.99,
    speedCap: 3.0,
  };

  // Party conversion weights from live riftEval / bossEval
  let baseOwnDps = 0;
  let otherPartyOwnDps = 0;
  let partyTotalDps = 0;
  let partySynMult = 1.0;
  let supportReadiness = 1.0;

  if (partyEval) {
    if (mode === 'rift' && partyEval.partySummary) {
      partyTotalDps = Number(partyEval.partySummary.partyDpsAtRefFloor || 0);
      const contribs = partyEval.partySummary.memberContributions || [];
      const totalOwn = contribs.reduce((s, m) => s + Number(m.ownDps || 0), 0);
      const mc = contribs.find(m => m.heroId === heroId);
      if (mc) {
        baseOwnDps = Number(mc.ownDps || 0);
        otherPartyOwnDps = Math.max(0, totalOwn - baseOwnDps);
      }
      partySynMult = totalOwn > 0 && partyTotalDps > 0 ? clamp(partyTotalDps / totalOwn, 1.0, 2.8) : 1.0;
    } else if (mode === 'boss' && Array.isArray(partyEval.memberContributions)) {
      partyTotalDps = Number(partyEval.effectivePartyDps || 0);
      const contribs = partyEval.memberContributions;
      const totalOwnScaled = contribs.reduce((s, m) => s + Number(m.ownDps || 0) * Number(m.aspectMult ?? 1), 0);
      const mc = contribs.find(m => m.heroId === heroId);
      if (mc) {
        baseOwnDps = Number(mc.ownDps || 0) * Number(mc.aspectMult ?? 1);
        otherPartyOwnDps = Math.max(0, totalOwnScaled - baseOwnDps);
      }
      partySynMult = totalOwnScaled > 0 && partyTotalDps > 0 ? clamp(partyTotalDps / totalOwnScaled, 1.0, 2.8) : 1.0;
    }
  }

  if (actual) {
    const lvReadiness = clamp((prog?.level || 99) / 90, 0.15, 1.0);
    const cdrReadiness = clamp(0.62 + 0.38 * (clamp(actual.stats.cdr ?? 0, 0, 0.75) / 0.75), 0.62, 1.02);
    supportReadiness = lvReadiness * cdrReadiness;
  }

  const map1 = new Map((detail1?.skillCombos || []).map(c => [skillComboKey(c.skills), c]));
  const objDps3 = buildObjectiveRankMap(detail3?.objectives?.dps);
  const objTop3 = buildObjectiveRankMap(detail3?.objectives?.topParty);
  const objAmp3 = buildObjectiveRankMap(detail3?.objectives?.amp);
  const objSus3 = buildObjectiveRankMap(detail3?.objectives?.sustain);
  const objDps1 = buildObjectiveRankMap(detail1?.objectives?.dps);
  const objAmp1 = buildObjectiveRankMap(detail1?.objectives?.amp);

  const curLoadout = (prog?.activeLoadout || []).filter(Boolean);
  const curKey = skillComboKey(curLoadout);
  const hasLoadoutSensitiveAspd = heroId === 'chloe' || heroId === 'edes' || heroId === 'ami';
  const baseCadence = (actual && hasLoadoutSensitiveAspd)
    ? computeCadenceFactorForLoadout(heroId, actual.stats, actual.effects?.uniques, curLoadout)
    : 1.0;

  // Ensemble weighting: use 1-engraving dataset more strongly when user has <=1 exclusive unique
  const use1EngBias = hasSaveProg && userExcl.length <= 1 && Boolean(detail1?.skillCombos?.length);
  const w1 = use1EngBias ? 0.50 : (detail1?.skillCombos?.length ? 0.25 : 0.0);
  const w3 = 1 - w1;

  const evaluated = baseDetail.skillCombos.map(c3 => {
    const k = skillComboKey(c3.skills);
    const c1 = map1.get(k) || null;
    const skillIds = (c3.skills || []).map(s => s.id);
    const skillSet = new Set(skillIds);

    const db3 = debiasSimEngravings(c3.bestEngravings, skillSet, heroId, targetType);
    const db1 = c1 ? debiasSimEngravings(c1.bestEngravings, skillSet, heroId, targetType) : db3;

    const rawOwn3 = mode === 'boss' ? Number(c3.wbDps || 0) : Number(c3.riftDps || 0);
    const rawOwn1 = c1 ? (mode === 'boss' ? Number(c1.wbDps || 0) : Number(c1.riftDps || 0)) : rawOwn3;
    const pureOwn = w3 * (rawOwn3 / db3.simDpsMult) + w1 * (rawOwn1 / db1.simDpsMult);

    let pureAmp = 0;
    if (isSupport) {
      const rawAmp3 = mode === 'boss' ? Number(c3.wbAmpPct || 0) : Number(c3.riftAmpPct || 0);
      const rawAmp1 = c1 ? (mode === 'boss' ? Number(c1.wbAmpPct || 0) : Number(c1.riftAmpPct || 0)) : rawAmp3;
      let pa3 = rawAmp3 - db3.simAmpAdd;
      let pa1 = rawAmp1 - db1.simAmpAdd;
      if (mode === 'rift') {
        const oa3 = objAmp3.get(k)?.item;
        if (oa3 && Number.isFinite(oa3.score)) {
          const odb = debiasSimEngravings(oa3.engravings, skillSet, heroId, 'rift');
          pa3 = Math.max(pa3, 0.45 * pa3 + 0.55 * (oa3.score - odb.simAmpAdd));
        }
        const oa1 = objAmp1.get(k)?.item;
        if (oa1 && Number.isFinite(oa1.score)) {
          const odb = debiasSimEngravings(oa1.engravings, skillSet, heroId, 'rift');
          pa1 = Math.max(pa1, 0.45 * pa1 + 0.55 * (oa1.score - odb.simAmpAdd));
        }
      }
      pureAmp = w3 * pa3 + w1 * pa1;
    }

    // Sustain: for supports, use direct 1-support skillCombos sustain (avoid 2-support objectives.sustain inflation)
    const sus3 = Number(c3.riftSustain ?? 0);
    const sus1 = c1 ? Number(c1.riftSustain ?? 0) : sus3;
    const os3 = objSus3.get(k)?.item;
    const baseSus = 0.5 * sus3 + 0.5 * sus1;
    const sustain = isSupport ? baseSus : Math.max(baseSus, os3 ? Number(os3.score || 0) : 0);

    // Multi-party validation anchor in Rift (rewards multi-party proven top builds & damps unvalidated wipe runs)
    let validationMult = 1.0;
    const topPartyRank = objTop3.get(k)?.rank || 0;
    const dpsObjRank = objDps3.get(k)?.rank || 0;
    if (mode === 'rift') {
      const dRank1 = objDps1.get(k)?.rank || 0;
      const aRank3 = objAmp3.get(k)?.rank || 0;
      const bestDpsRank = dpsObjRank && dRank1 ? Math.min(dpsObjRank, dRank1) : (dpsObjRank || dRank1);
      if (bestDpsRank > 0) validationMult += (11 - Math.min(10, bestDpsRank)) * 0.012;
      if (topPartyRank > 0) validationMult += (11 - Math.min(10, topPartyRank)) * 0.009;
      if (isSupport && aRank3 > 0) validationMult += (11 - Math.min(10, aRank3)) * 0.008;
      if (!bestDpsRank && !topPartyRank && !aRank3 && c3.riftOutcome === 'wipe' && (!c1 || c1.riftOutcome === 'wipe')) {
        validationMult *= 0.90;
      }
    }

    // Apply user's actual equipped exclusive uniques (or standard 3-engraving sim values if no save)
    let userDpsMult = 1.0;
    let userAmpAdd = 0.0;
    const activeUniques = [];
    const inactiveUniques = [];
    if (hasSaveProg) {
      for (const u of userExcl) {
        if (u.skillId && !skillSet.has(u.skillId)) {
          inactiveUniques.push(u);
          continue;
        }
        const imp = computeExclusiveUniqueImpact(u.id, u.value, u.grade, u.awaken, targetType, statCtx);
        userDpsMult *= clamp(1 + (imp.delta120Pct || 0) / 100, 0.75, 4.0);
        userAmpAdd += (imp.partyAmp120Pct || 0);
        activeUniques.push({
          ...u,
          delta120Pct: round(imp.delta120Pct || 0, 1),
          partyAmp120Pct: round(imp.partyAmp120Pct || 0, 1),
        });
      }
    } else {
      userDpsMult = db3.simDpsMult;
      userAmpAdd = db3.simAmpAdd;
    }

    // Loadout-sensitive attack speed adjustment (chloe_s8, edes_s8, ami_s2)
    let aspdMultRatio = 1.0;
    if (actual && hasLoadoutSensitiveAspd && baseCadence > 0) {
      const candCadence = computeCadenceFactorForLoadout(heroId, actual.stats, actual.effects?.uniques, skillIds);
      aspdMultRatio = clamp(candCadence / baseCadence, 0.85, 1.25);
    }

    const adjOwn = pureOwn * userDpsMult * validationMult * aspdMultRatio;
    const adjAmp = pureAmp + userAmpAdd;
    const refCombo = (use1EngBias && c1) ? c1 : c3;

    return {
      key: k,
      comboId: refCombo.comboId || c3.comboId,
      settingName: refCombo.settingName || c3.settingName || '',
      skills: (refCombo.skills || c3.skills || []).map(s => ({
        slot: s.slot,
        id: s.id,
        name: s.name || s.id,
        branch: s.branch || '0',
        rank: Number(s.rank ?? 10),
      })),
      passives: (refCombo.passives || c3.passives || []).map(p => ({
        id: p.id,
        name: p.name || p.id,
        rank: Number(p.rank ?? 10),
      })),
      bestEngravings: refCombo.bestEngravings || c3.bestEngravings || [],
      spUsed: Number(refCombo.spUsed ?? c3.spUsed ?? 76),
      spMax: Number(refCombo.spMax ?? c3.spMax ?? 98),
      adjOwn,
      adjAmp: round(adjAmp, 1),
      sustain: round(sustain, 1),
      topPartyRank,
      dpsObjRank,
      activeUniques,
      inactiveUniques,
    };
  });

  // Match current user loadout among 40 legal combos
  const curEntry = (curKey ? evaluated.find(x => x.key === curKey) : null) || null;
  const baselineEntry = curEntry || evaluated[0];

  for (const item of evaluated) {
    const ownRatio = baselineEntry.adjOwn > 0
      ? clamp(item.adjOwn / baselineEntry.adjOwn, 0.2, 3.5)
      : 1.0;
    const ownGainPct = round((ownRatio - 1) * 100, 1);
    const ampDeltaPct = round((item.adjAmp - baselineEntry.adjAmp) * (isSupport ? supportReadiness : 1.0), 1);

    // Party-level conversion impact:
    // - Dealer own DPS scales with party synergy multiplier; support own DPS does not self-amplify
    // - Party amp change scales other party members' own DPS
    const ownScaleMult = isSupport ? 1.0 : partySynMult;
    const partyDeltaDps = partyTotalDps > 0
      ? (baseOwnDps * (ownRatio - 1) * ownScaleMult + otherPartyOwnDps * (ampDeltaPct / 100))
      : 0;
    const partyDeltaPct = partyTotalDps > 0
      ? round((partyDeltaDps / partyTotalDps) * 100, 1)
      : ownGainPct;

    item.ownRatio = round(ownRatio, 4);
    item.ownGainPct = ownGainPct;
    item.ampDeltaPct = ampDeltaPct;
    item.partyDeltaDps = Math.round(partyDeltaDps);
    item.partyDeltaPct = partyDeltaPct;
    item.rankScore = partyTotalDps > 0
      ? (partyTotalDps + partyDeltaDps)
      : (isSupport
        ? (item.adjOwn * 0.45 + (item.adjAmp / 100) * (mode === 'boss' ? 8_000_000 : 28_000_000))
        : (item.adjOwn * (1 + Math.max(0, item.adjAmp) / 100)));
  }

  // Support sustain safety gate in Rift (prevents dropping healing skills and wiping the party)
  let pool = evaluated;
  let sustainGateApplied = false;
  let sustainMinThreshold = 0;
  if (isSupport && mode === 'rift') {
    sustainMinThreshold = supportCount <= 1 ? 70 : 45;
    const safe = evaluated.filter(x => x.sustain >= sustainMinThreshold);
    if (safe.length > 0) {
      pool = safe;
      sustainGateApplied = true;
    } else {
      const relaxed = evaluated.filter(x => x.sustain >= 40);
      if (relaxed.length > 0) {
        pool = relaxed;
        sustainGateApplied = true;
        sustainMinThreshold = 40;
      }
    }
  }

  const sorted = [...pool].sort((a, b) => b.rankScore - a.rankScore);
  const best = sorted[0];

  return {
    heroId,
    heroName: heroMeta?.name || baseDetail.name || heroId,
    isSupport,
    role: isSupport ? 'healer' : 'dps',
    aspect: heroMeta?.aspect || baseDetail.aspectId || 'strife',
    hasSaveProg,
    prog,
    userExcl,
    baseOwnDps,
    otherPartyOwnDps,
    partyTotalDps,
    partySynMult,
    supportReadiness,
    datasetBasis: use1EngBias ? '1eng+3eng' : (detail1?.skillCombos?.length ? '3eng+1eng' : '3eng'),
    sustainGateApplied,
    sustainMinThreshold,
    curLoadout,
    curKey,
    curEntry,
    best,
    top3: sorted.slice(0, 3),
  };
}

/**
 * 단일 파티원 스킬 트리 환산 최적화 (현재 장비·전무/각인·파티 구성 반영)
 */
export function optimizeHeroSkillTree({
  heroId,
  mode = 'rift',
  detail3 = null,
  detail1 = null,
  parsedSave = null,
  equippedOverride = null,
  partyEval = null,
  supportCount = 1,
  checkAltMode = true,
} = {}) {
  const core = evaluateHeroSkillCombosForMode({
    heroId,
    mode,
    detail3,
    detail1,
    parsedSave,
    equippedOverride,
    partyEval,
    supportCount,
  });
  if (!core) return null;

  const { prog, best, curEntry, curLoadout, curKey, hasSaveProg, userExcl } = core;
  const curRanks = prog?.ranks || {};
  const curVariants = prog?.variants || {};
  const curPassives = prog?.passives || {};
  const curLevel = prog?.level ?? 99;
  const maxSp = Math.max(0, curLevel - 1);
  const curSkillSet = new Set(curLoadout);
  const bestSkillSet = new Set(best.skills.map(s => s.id));

  // Skill-by-skill diff (kept vs added, rank, branch satisfaction)
  const skillDiffs = best.skills.map(s => {
    const isKept = hasSaveProg ? curSkillSet.has(s.id) : true;
    const curRank = hasSaveProg ? Math.max(1, Math.trunc(Number(curRanks[s.id] ?? 1))) : s.rank;
    const curBranch = hasSaveProg ? variantArrayToBranchCode(curVariants[s.id]) : s.branch;
    const branchSatisfied = hasSaveProg ? isBranchCodeSatisfied(curBranch, s.branch) : true;
    const rankSatisfied = curRank >= s.rank;
    return {
      ...s,
      isKept,
      curRank,
      curBranch,
      branchSatisfied,
      rankSatisfied,
      needsAction: hasSaveProg && (!isKept || !branchSatisfied || (curLevel >= 76 && !rankSatisfied)),
    };
  });

  const addedSkills = hasSaveProg ? skillDiffs.filter(s => !s.isKept).map(s => s.id) : [];
  const removedSkills = hasSaveProg
    ? curLoadout.filter(sid => !bestSkillSet.has(sid))
    : [];

  // Passive completion check
  const passiveDiffs = (best.passives || []).map(p => {
    const curRank = hasSaveProg ? Math.max(0, Math.trunc(Number(curPassives[p.id] ?? 0))) : p.rank;
    return { ...p, curRank, satisfied: curRank >= p.rank };
  });

  // SP estimate: 4 actives (9pt each at rank 10) + 4 passives (10pt each) + recommended branches (A/B=1, AB=2)
  const recBranchSp = best.skills.reduce((sum, s) => {
    const b = String(s.branch || '0').toUpperCase();
    return sum + (b === 'AB' ? 2 : (b === 'A' || b === 'B' ? 1 : 0));
  }, 0);
  const activeRankSp = best.skills.reduce((sum, s) => sum + Math.max(0, (s.rank || 10) - 1), 0);
  const passiveRankSp = (best.passives || []).reduce((sum, p) => sum + Math.max(0, p.rank || 10), 0);
  const minSpRequired = activeRankSp + passiveRankSp + recBranchSp;
  const fullBranchSp = activeRankSp + passiveRankSp + best.skills.length * 2;

  // Check if currently equipped weapon/engravings are inactive in current loadout
  const curInactiveUniques = hasSaveProg
    ? userExcl.filter(u => u.skillId && !curSkillSet.has(u.skillId))
    : [];

  const sameCombo = hasSaveProg && Boolean(curKey) && curKey === best.key;
  const allBranchesOk = skillDiffs.every(s => s.branchSatisfied);
  const allRanksOk = curLevel < 76 || skillDiffs.every(s => s.rankSatisfied);
  const isAlreadyOptimal = hasSaveProg
    ? (sameCombo && allBranchesOk && allRanksOk)
    : false;
  const needsSkillSwap = hasSaveProg && !sameCombo && (best.partyDeltaPct >= 0.4 || best.ownGainPct >= 1.5 || curInactiveUniques.length > 0);
  const needsBranchOrRankFix = hasSaveProg && sameCombo && (!allBranchesOk || !allRanksOk);

  // Check opposite mode (rift <-> boss) to recommend Preset 1 / Preset 2 split
  let altMode = null;
  if (checkAltMode) {
    const oppMode = mode === 'boss' ? 'rift' : 'boss';
    const oppCore = evaluateHeroSkillCombosForMode({
      heroId,
      mode: oppMode,
      detail3,
      detail1,
      parsedSave,
      equippedOverride,
      partyEval: null,
      supportCount,
    });
    if (oppCore?.best) {
      altMode = {
        mode: oppMode,
        label: oppMode === 'boss' ? '월드 보스' : '대균열',
        differs: oppCore.best.key !== best.key,
        skills: oppCore.best.skills,
      };
    }
  }

  return {
    heroId: core.heroId,
    heroName: core.heroName,
    role: core.role,
    isSupport: core.isSupport,
    aspect: core.aspect,
    mode,
    hasSaveProg,
    currentLevel: curLevel,
    maxSp,
    minSpRequired,
    fullBranchSp,
    datasetBasis: core.datasetBasis,
    sustainGateApplied: core.sustainGateApplied,
    sustainMinThreshold: core.sustainMinThreshold,
    userExcl,
    curInactiveUniques,
    curLoadout,
    curKey,
    curEntry,
    best,
    top3: core.top3,
    skillDiffs,
    passiveDiffs,
    addedSkills,
    removedSkills,
    sameCombo,
    isAlreadyOptimal,
    needsSkillSwap,
    needsBranchOrRankFix,
    altMode,
    baseOwnDps: core.baseOwnDps,
    partySynMult: core.partySynMult,
    supportReadiness: core.supportReadiness,
  };
}

/**
 * 파티 전체(대균열 4인 / 월드 보스 6인) 스킬 트리 환산 최적화 & 예상 파티 상승치 요약
 */
export function optimizePartySkillTrees({
  members = [],
  mode = 'rift',
  detailsByHero = {},
  parsedSave = null,
  equippedOverrideByHero = null,
  partyEval = null,
} = {}) {
  const isBoss = mode === 'boss';
  const supportCount = members.filter(id => HERO_BENCH_30[id]?.isSup).length;
  const rows = [];

  for (const hid of members) {
    const det = detailsByHero?.[hid] || null;
    if (!det?.detail3 && !det?.detail1) continue;
    const res = optimizeHeroSkillTree({
      heroId: hid,
      mode,
      detail3: det.detail3 || null,
      detail1: det.detail1 || null,
      parsedSave,
      equippedOverride: equippedOverrideByHero?.[hid] || null,
      partyEval,
      supportCount,
      checkAltMode: true,
    });
    if (res) rows.push(res);
  }

  // Aggregate projected party DPS when all members adopt their optimal skill trees simultaneously
  let basePartyDps = 0;
  let curOwnSum = 0;
  let projOwnSum = 0;
  let projAmpDeltaSum = 0;
  let partySynMult = 1.0;

  if (partyEval) {
    if (!isBoss && partyEval.partySummary) {
      basePartyDps = Number(partyEval.partySummary.partyDpsAtRefFloor || 0);
      const contribs = partyEval.partySummary.memberContributions || [];
      curOwnSum = contribs.reduce((s, m) => s + Number(m.ownDps || 0), 0);
      partySynMult = curOwnSum > 0 && basePartyDps > 0 ? clamp(basePartyDps / curOwnSum, 1.0, 2.8) : 1.0;
      const rowMap = new Map(rows.map(r => [r.heroId, r]));
      for (const mc of contribs) {
        const own = Number(mc.ownDps || 0);
        const r = rowMap.get(mc.heroId);
        if (r && r.hasSaveProg && r.best.partyDeltaDps > 0) {
          projOwnSum += own * r.best.ownRatio;
          projAmpDeltaSum += r.best.ampDeltaPct;
        } else {
          projOwnSum += own;
        }
      }
    } else if (isBoss && Array.isArray(partyEval.memberContributions)) {
      basePartyDps = Number(partyEval.effectivePartyDps || 0);
      const contribs = partyEval.memberContributions;
      curOwnSum = contribs.reduce((s, m) => s + Number(m.ownDps || 0) * Number(m.aspectMult ?? 1), 0);
      partySynMult = curOwnSum > 0 && basePartyDps > 0 ? clamp(basePartyDps / curOwnSum, 1.0, 2.8) : 1.0;
      const rowMap = new Map(rows.map(r => [r.heroId, r]));
      for (const mc of contribs) {
        const own = Number(mc.ownDps || 0) * Number(mc.aspectMult ?? 1);
        const r = rowMap.get(mc.heroId);
        if (r && r.hasSaveProg && r.best.partyDeltaDps > 0) {
          projOwnSum += own * r.best.ownRatio;
          projAmpDeltaSum += r.best.ampDeltaPct;
        } else {
          projOwnSum += own;
        }
      }
    }
  }

  const ownMult = curOwnSum > 0 ? (projOwnSum / curOwnSum) : 1.0;
  const ampMult = Math.max(0.5, 1 + (projAmpDeltaSum / (100 * Math.max(1.0, partySynMult))));
  const totalPartyGainMult = Math.max(1.0, ownMult * ampMult);
  const projectedPartyDps = basePartyDps > 0 ? Math.round(basePartyDps * totalPartyGainMult) : 0;
  const totalPartyGainPct = round((totalPartyGainMult - 1) * 100, 1);

  // Projected Rift floor delta or World Boss step delta
  let riftProjection = null;
  let bossProjection = null;
  if (!isBoss && partyEval?.comfortCut && totalPartyGainMult > 1.0) {
    const floorDelta = Math.max(0, Math.floor(Math.log(totalPartyGainMult) / Math.log(RIFT_CONSTANTS.HP_GROWTH_OVER16)));
    const comfortBefore = partyEval.comfortCut?.floor ?? null;
    const minBefore = partyEval.minCut?.floor ?? null;
    riftProjection = {
      floorDelta,
      comfortBefore,
      comfortAfter: comfortBefore != null ? comfortBefore + floorDelta : null,
      minBefore,
      minAfter: minBefore != null ? minBefore + floorDelta : null,
    };
  } else if (isBoss && partyEval && projectedPartyDps > 0) {
    let comfortAfter = -1;
    let minAfter = -1;
    for (const st of WORLD_BOSS_STEPS) {
      const clearSec = WB_OPENING_OVERHEAD_SEC + (st.maxHp / Math.max(1, projectedPartyDps));
      if (clearSec <= WB_COMFORT_TIME_SEC) comfortAfter = st.step;
      if (clearSec <= WB_TIME_LIMIT_SEC) minAfter = st.step;
    }
    bossProjection = {
      comfortBefore: partyEval.comfortCutStep ?? -1,
      comfortAfter,
      minBefore: partyEval.minCutStep ?? -1,
      minAfter,
    };
  }

  const improvableCount = rows.filter(r => r.needsSkillSwap || r.needsBranchOrRankFix).length;
  const swapNeededCount = rows.filter(r => r.needsSkillSwap).length;
  const presetSplitCount = rows.filter(r => r.altMode?.differs).length;

  return {
    mode,
    rows,
    summary: {
      memberCount: rows.length,
      improvableCount,
      swapNeededCount,
      presetSplitCount,
      basePartyDps: Math.round(basePartyDps),
      projectedPartyDps,
      totalPartyGainPct,
      riftProjection,
      bossProjection,
    },
  };
}

// ============================================================================
// 11. 보유 각인(가방·창고·장착 무기 통합) 파티 환산 최적 분배 엔진
//     - equipment-swap.mjs:106-130 인게임 합법 규칙 100% 정합:
//       · 전설~신화 무기 1칸 / 신화(改) 무기 2칸 / 영웅 이하 0칸
//       · 무기 본체 고유 효과와 중복 불가 · 같은 무기에 동일 각인 ID 중복 불가
//       · 기본 최종 피해 5*(grade-5) + (grade-4)*awaken + 증폭 부옵 + 연결 스킬 발동 메커니즘 환산
// ============================================================================

const ENG_GRADE_NAMES = Object.freeze({ 5: '불멸', 6: '초월', 7: '신화' });

function computeEngravingFinalPct(grade, awaken = 0) {
  const tier = Math.max(0, Number(grade ?? 5) - 5);
  return 5 * tier + (tier + 1) * Math.max(0, Math.trunc(Number(awaken) || 0));
}

function collectAllOwnedEngravings(parsedSave) {
  const pool = [];
  const seenKeys = new Set();
  const pushUnique = entry => {
    if (!entry?.uniqueId || !entry?.heroId) return;
    const key = entry.instanceKey;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    pool.push(entry);
  };

  // 1) 가방/창고 보유 각인석 (meta.useals / meta.useals_stash / inventory / stash)
  (parsedSave?.useals || []).forEach((u, idx) => {
    const uid = u.uniqueId;
    const excl = EXCLUSIVE_WEAPON_UNIQUE_IMPACTS[uid] || null;
    const heroId = u.heroId || excl?.heroId || null;
    const grade = clamp(Math.trunc(Number(u.grade ?? 5)), 5, 7);
    const awaken = clamp(Math.trunc(Number(u.awaken ?? 0)), 0, 5);
    const isStash = u.source === 'useals_stash' || u.source === 'stash';
    pushUnique({
      instanceKey: u.gid ? `gid:${u.gid}` : `useal:${u.source || 'bag'}:${idx}:${uid}`,
      gid: u.gid || '',
      uniqueId: uid,
      uniqueName: u.uniqueName || uniqueEffects[uid]?.name || uid,
      heroId,
      heroName: HERO_MAP.get(heroId)?.name || heroId,
      skillId: excl?.skillId || null,
      category: excl?.category || 'dps',
      grade,
      gradeName: u.gradeName || ENG_GRADE_NAMES[grade] || `${grade}등급`,
      awaken,
      finalPct: computeEngravingFinalPct(grade, awaken),
      amplification: u.amplification || null,
      originType: isStash ? 'stash' : 'bag',
      originLabel: isStash ? '창고 각인' : '가방 각인',
      originHeroId: null,
      originWeaponGid: null,
      originWeaponName: null,
    });
  });

  // 2) 장착 무기 + 가방/창고 무기에 이미 새겨진 각인
  const collectFromWeapon = (wep, originType, originHeroId = null) => {
    if (!wep || wep.slot !== 'weapon' || !Array.isArray(wep.engravings) || !wep.engravings.length) return;
    wep.engravings.forEach((e, idx) => {
      const uid = e.id;
      const excl = EXCLUSIVE_WEAPON_UNIQUE_IMPACTS[uid] || null;
      const heroId = e.heroId || excl?.heroId || null;
      const grade = clamp(Math.trunc(Number(e.grade ?? 5)), 5, 7);
      const awaken = clamp(Math.trunc(Number(e.awaken ?? 0)), 0, 5);
      const ownerName = originHeroId ? (HERO_MAP.get(originHeroId)?.name || originHeroId) : null;
      const originLabel = originType === 'equipped'
        ? `${ownerName || ''} 장착 무기`
        : (originType === 'stash_weapon' ? '창고 무기 장착중' : '가방 무기 장착중');
      pushUnique({
        instanceKey: e.gid ? `gid:${e.gid}` : `eng:${originType}:${wep.gid || originHeroId || 'w'}:${idx}:${uid}`,
        gid: e.gid || '',
        uniqueId: uid,
        uniqueName: e.name || uniqueEffects[uid]?.name || uid,
        heroId,
        heroName: HERO_MAP.get(heroId)?.name || heroId,
        skillId: excl?.skillId || null,
        category: excl?.category || 'dps',
        grade,
        gradeName: ENG_GRADE_NAMES[grade] || `${grade}등급`,
        awaken,
        finalPct: computeEngravingFinalPct(grade, awaken),
        amplification: e.amplification || null,
        originType,
        originLabel,
        originHeroId,
        originWeaponGid: wep.gid || null,
        originWeaponName: wep.displayName || wep.name || '무기',
      });
    });
  };

  for (const [hid, eq] of Object.entries(parsedSave?.equipment || {})) {
    if (eq?.weapon) collectFromWeapon(eq.weapon, 'equipped', hid);
  }
  for (const it of parsedSave?.inventory || []) {
    if (it?.slot === 'weapon') collectFromWeapon(it, 'bag_weapon', null);
  }
  for (const it of parsedSave?.stash || []) {
    if (it?.slot === 'weapon') collectFromWeapon(it, 'stash_weapon', null);
  }

  return pool;
}

function toWeaponEngravingEntry(u) {
  return {
    id: u.uniqueId,
    name: u.uniqueName,
    heroId: u.heroId,
    grade: u.grade,
    awaken: u.awaken,
    gid: u.gid,
    amplification: u.amplification,
  };
}

/**
 * 파티원별 보유 각인 최적 분배 + 미출전 보유 각인 & 각성(+1각) 가능 요약
 */
export function optimizePartyEngravingDistribution({
  parsedSave = null,
  members = [],
  mode = 'rift',
  bossId = 'wb_vargon',
  equippedOverrideByHero = null,
  partyEval = null,
} = {}) {
  if (!parsedSave) return { status: 'no_save', rows: [], summary: null };

  const isBoss = mode === 'boss';
  const targetType = isBoss ? 'boss' : 'rift';
  const allOwned = collectAllOwnedEngravings(parsedSave);
  const memberSet = new Set(members);

  // 파티 컨텍스트 추출 (파티 전체 DPS 변화율 계산용)
  let basePartyDps = 0;
  let totalOwnSum = 0;
  let partySynMult = 1.0;
  const contribByHero = new Map();
  if (partyEval) {
    if (!isBoss && partyEval.partySummary) {
      basePartyDps = Number(partyEval.partySummary.partyDpsAtRefFloor || 0);
      const contribs = partyEval.partySummary.memberContributions || [];
      totalOwnSum = contribs.reduce((s, m) => s + Number(m.ownDps || 0), 0);
      partySynMult = totalOwnSum > 0 && basePartyDps > 0 ? clamp(basePartyDps / totalOwnSum, 1.0, 2.8) : 1.0;
      for (const m of contribs) contribByHero.set(m.heroId, { ownDps: Number(m.ownDps || 0), aspectMult: 1.0 });
    } else if (isBoss) {
      const bObj = partyEval.bossMap?.[bossId] || partyEval.selectedBoss || partyEval;
      basePartyDps = Number(bObj?.effectivePartyDps || 0);
      const contribs = Array.isArray(bObj?.memberContributions) ? bObj.memberContributions : [];
      totalOwnSum = contribs.reduce((s, m) => s + Number(m.ownDps || 0) * Number(m.aspectMult ?? 1), 0);
      partySynMult = totalOwnSum > 0 && basePartyDps > 0 ? clamp(basePartyDps / totalOwnSum, 1.0, 2.8) : 1.0;
      for (const m of contribs) {
        contribByHero.set(m.heroId, {
          ownDps: Number(m.ownDps || 0) * Number(m.aspectMult ?? 1),
          aspectMult: Number(m.aspectMult ?? 1),
        });
      }
    }
  }

  const rows = [];
  let projOwnSum = 0;
  let projAmpDeltaSum = 0;

  for (const hid of members) {
    const hero = HERO_MAP.get(hid);
    const prog = parsedSave.progress?.[hid];
    if (!hero || !prog) continue;

    const isSupport = Boolean(HERO_BENCH_30[hid]?.isSup);
    const baseEq = equippedOverrideByHero?.[hid]
      ? { ...(parsedSave.equipment?.[hid] || {}), ...equippedOverrideByHero[hid] }
      : { ...(parsedSave.equipment?.[hid] || {}) };
    const targetWep = baseEq.weapon || null;
    const slotCap = targetWep && Number(targetWep.grade ?? 0) >= 4
      ? (Number(targetWep.grade) === 8 ? 2 : 1)
      : 0;
    const activeLoadout = (prog.activeLoadout || []).filter(Boolean);
    const loadoutSet = new Set(activeLoadout);

    const fe = createHeroFastEvaluator(parsedSave, hid, { target: targetType });
    const curEval = fe.evalLoadout(baseEq);
    const curDps = curEval.dpsModel?.dps120 ?? 0;
    const curAmp = curEval.dpsModel?.uniqueImpact?.partyAmp120Pct ?? 0;
    const curEngs = Array.isArray(targetWep?.engravings) ? targetWep.engravings : [];
    const curFinalPct = curEngs
      .filter(e => e.heroId === hid || EXCLUSIVE_WEAPON_UNIQUE_IMPACTS[e.id]?.heroId === hid)
      .reduce((s, e) => s + computeEngravingFinalPct(e.grade, e.awaken), 0);

    const cInfo = contribByHero.get(hid);
    const heroBaseOwnDps = cInfo?.ownDps ?? 0;
    const otherOwnDps = Math.max(0, totalOwnSum - heroBaseOwnDps);
    const ownScaleMult = isSupport ? 1.0 : partySynMult;
    const lvReadiness = clamp((prog.level || 99) / 90, 0.15, 1.0);
    const cdrReadiness = clamp(0.62 + 0.38 * (clamp(curEval.stats?.cdr ?? 0, 0, 0.75) / 0.75), 0.62, 1.02);
    const supReadiness = isSupport ? (lvReadiness * cdrReadiness) : 1.0;

    // 이 캐릭터 전용 보유 각인 전체 (가방 + 창고 + 무기 장착)
    const heroOwned = allOwned.filter(u => u.heroId === hid);
    const statCtx = {
      rawCritChance: curEval.stats?.raw_crit_chance ?? curEval.stats?.crit_chance ?? 0.5,
      critChance: curEval.stats?.crit_chance ?? 0.5,
      cdr: curEval.stats?.cdr ?? 0.35,
      atkSpeed: curEval.stats?.atk_speed ?? 1.5,
      speedCap: curEval.stats?.speed_cap ?? 3.0,
    };

    // 각 보유 각인의 단품 효과 및 스킬 발동 상태 사전 계산
    const enrichedOwned = heroOwned.map(u => {
      const rec = EXCLUSIVE_WEAPON_UNIQUE_IMPACTS[u.uniqueId] || null;
      const skillActive = !u.skillId || loadoutSet.has(u.skillId);
      const val = uniqueEffects[u.uniqueId]?.g?.[u.grade - 4] ?? rec?.val5 ?? 0;
      const imp = rec
        ? computeExclusiveUniqueImpact(u.uniqueId, val, u.grade, u.awaken, targetType, statCtx)
        : { delta120Pct: 0, partyAmp120Pct: 0 };
      const isAlreadyOnTarget = Boolean(
        targetWep && u.originType === 'equipped' && u.originWeaponGid === targetWep.gid
        && curEngs.some(ce => ce.id === u.uniqueId && (ce.gid === u.gid || !ce.gid)),
      );
      const blockedByBodyUnique = Boolean(targetWep?.uniqueId && targetWep.uniqueId === u.uniqueId);
      const hasImmediateImpact = u.finalPct > 0
        || Boolean(u.amplification)
        || (skillActive && ((imp.delta120Pct || 0) > 0.05 || (imp.partyAmp120Pct || 0) > 0.05))
        || (skillActive && (u.category === 'sustain' || u.category === 'utility'));
      return {
        ...u,
        skillActive,
        rawDelta120Pct: round(imp.delta120Pct || 0, 1),
        rawPartyAmp120Pct: round(imp.partyAmp120Pct || 0, 1),
        effDelta120Pct: skillActive ? round(imp.delta120Pct || 0, 1) : 0,
        effPartyAmp120Pct: skillActive ? round(imp.partyAmp120Pct || 0, 1) : 0,
        isAlreadyOnTarget,
        blockedByBodyUnique,
        hasImmediateImpact,
      };
    });

    // 동일 uniqueId에 여러 복사본이 있으면 (이미 장착 > 고등급 > 고각성 > 증폭 보유 > 가방 > 창고) 순으로 대표 1개 선택
    const bestByUid = new Map();
    const sortedForDedup = [...enrichedOwned].sort((a, b) => {
      if (a.isAlreadyOnTarget !== b.isAlreadyOnTarget) return a.isAlreadyOnTarget ? -1 : 1;
      if (b.grade !== a.grade) return b.grade - a.grade;
      if (b.awaken !== a.awaken) return b.awaken - a.awaken;
      const ampA = a.amplification ? 1 : 0;
      const ampB = b.amplification ? 1 : 0;
      if (ampB !== ampA) return ampB - ampA;
      if (a.originType === 'bag' && b.originType !== 'bag') return -1;
      return 0;
    });
    for (const u of sortedForDedup) {
      if (!u.blockedByBodyUnique && !bestByUid.has(u.uniqueId)) {
        bestByUid.set(u.uniqueId, u);
      }
    }
    const distinctEligible = [...bestByUid.values()];

    // 합법 조합(0 / 1 / 2칸) 전수 평가
    const combos = [[]];
    if (slotCap >= 1) {
      for (const u of distinctEligible) {
        if (u.hasImmediateImpact || u.isAlreadyOnTarget) combos.push([u]);
      }
    }
    if (slotCap >= 2) {
      for (let i = 0; i < distinctEligible.length; i += 1) {
        for (let j = i + 1; j < distinctEligible.length; j += 1) {
          const a = distinctEligible[i];
          const b = distinctEligible[j];
          if ((a.hasImmediateImpact || a.isAlreadyOnTarget) && (b.hasImmediateImpact || b.isAlreadyOnTarget)) {
            combos.push([a, b]);
          }
        }
      }
    }

    let bestChoice = {
      combo: [],
      dps: curDps,
      amp: curAmp,
      ownRatio: 1.0,
      personalDeltaPct: 0,
      ampDeltaPct: 0,
      partyDeltaDps: 0,
      partyDeltaPct: 0,
      finalPct: 0,
      score: -1e18,
    };

    if (targetWep && slotCap > 0) {
      for (const combo of combos) {
        const simWep = buildSimulatedItem(targetWep, {
          engravings: combo.map(toWeaponEngravingEntry),
        });
        const ev = fe.evalLoadout({ ...baseEq, weapon: simWep });
        const dps = ev.dpsModel?.dps120 ?? 0;
        const amp = ev.dpsModel?.uniqueImpact?.partyAmp120Pct ?? 0;
        const ownRatio = curDps > 0 ? clamp(dps / curDps, 0.2, 4.0) : 1.0;
        const personalDeltaPct = round((ownRatio - 1) * 100, 1);
        const ampDeltaPct = round((amp - curAmp) * supReadiness, 1);
        const partyDeltaDps = basePartyDps > 0
          ? (heroBaseOwnDps * (ownRatio - 1) * ownScaleMult + otherOwnDps * (ampDeltaPct / 100))
          : 0;
        const partyDeltaPct = basePartyDps > 0 ? round((partyDeltaDps / basePartyDps) * 100, 1) : personalDeltaPct;

        // 동점 보정: 연결 스킬 발동 유틸/생존 각인 소폭 우대 + 이미 장착된 각인 유지 우대
        const utilBonus = combo.reduce((s, u) => s + (u.skillActive && (u.category === 'sustain' || u.category === 'utility') ? 0.002 : 0), 0);
        const keepBonus = combo.reduce((s, u) => s + (u.isAlreadyOnTarget ? 0.0005 : 0), 0);
        const baseScore = basePartyDps > 0 ? (basePartyDps + partyDeltaDps) : (dps * (1 + amp / 100));
        const rankScore = baseScore * (1 + utilBonus + keepBonus);

        if (rankScore > bestChoice.score) {
          bestChoice = {
            combo,
            dps,
            amp,
            ownRatio,
            personalDeltaPct,
            ampDeltaPct,
            partyDeltaDps: Math.round(partyDeltaDps),
            partyDeltaPct,
            finalPct: combo.reduce((s, u) => s + u.finalPct, 0),
            score: rankScore,
          };
        }
      }
    }

    // 현재 장착 각인과 추천 각인 비교
    const recIds = new Set(bestChoice.combo.map(u => u.uniqueId));
    const curIds = new Set(curEngs.map(e => e.id));
    const isSameAsCurrent = recIds.size === curIds.size && [...recIds].every(id => curIds.has(id));
    const recommendedEngravings = bestChoice.combo.map(u => ({
      ...u,
      action: u.isAlreadyOnTarget
        ? 'keep'
        : (u.originType === 'equipped' || u.originType === 'bag_weapon' || u.originType === 'stash_weapon' ? 'transfer' : 'socket'),
      actionLabel: u.isAlreadyOnTarget
        ? '유지'
        : (u.originType === 'stash' ? '창고 → 각인' : (u.originType === 'bag' ? '가방 → 각인' : '무기 이전')),
    }));

    // 대기 중인 해당 캐릭터 보유 각인 (슬롯 부족 / 본체 중복 / 스킬 미장착)
    const standbyOwned = enrichedOwned.filter(u => !bestChoice.combo.some(b => b.instanceKey === u.instanceKey));

    // 파티 합산 예상 DPS 누적
    if (heroBaseOwnDps > 0) {
      if (!isSameAsCurrent && bestChoice.partyDeltaDps > 0) {
        projOwnSum += heroBaseOwnDps * bestChoice.ownRatio;
        projAmpDeltaSum += bestChoice.ampDeltaPct;
      } else {
        projOwnSum += heroBaseOwnDps;
      }
    }

    rows.push({
      heroId: hid,
      heroName: hero.name,
      role: isSupport ? 'healer' : 'dps',
      isSupport,
      aspect: hero.aspect,
      weapon: targetWep
        ? {
          name: targetWep.displayName || targetWep.name,
          grade: targetWep.grade,
          gradeName: targetWep.gradeName,
          isExclusive: Boolean(targetWep.isExclusive),
          uniqueId: targetWep.uniqueId || null,
          uniqueName: targetWep.uniqueName || null,
        }
        : null,
      slotCap,
      currentEngravings: curEngs.map(e => ({
        id: e.id,
        name: e.name || uniqueEffects[e.id]?.name || e.id,
        grade: e.grade,
        gradeName: ENG_GRADE_NAMES[e.grade] || `${e.grade}등급`,
        awaken: e.awaken ?? 0,
        finalPct: computeEngravingFinalPct(e.grade, e.awaken),
        amplification: e.amplification || null,
      })),
      recommendedEngravings,
      standbyOwned,
      totalHeroOwnedCount: enrichedOwned.length,
      isSameAsCurrent,
      needsAction: !isSameAsCurrent && recommendedEngravings.some(e => e.action !== 'keep'),
      curFinalPct,
      recFinalPct: bestChoice.finalPct,
      personalDeltaPct: isSameAsCurrent ? 0 : bestChoice.personalDeltaPct,
      ampDeltaPct: isSameAsCurrent ? 0 : bestChoice.ampDeltaPct,
      partyDeltaDps: isSameAsCurrent ? 0 : bestChoice.partyDeltaDps,
      partyDeltaPct: isSameAsCurrent ? 0 : bestChoice.partyDeltaPct,
    });
  }

  // 전체 보유 각인 중복(각성 +1각 가능) 그룹 및 파티 외 보유 각인(미출전 캐릭터용) 집계
  const byHeroUid = new Map();
  const otherHeroMap = new Map();
  for (const u of allOwned) {
    const k = `${u.heroId}::${u.uniqueId}`;
    const g = byHeroUid.get(k) || {
      heroId: u.heroId,
      heroName: u.heroName,
      uniqueId: u.uniqueId,
      uniqueName: u.uniqueName,
      inParty: memberSet.has(u.heroId),
      count: 0,
      maxGrade: u.grade,
      maxGradeName: u.gradeName,
      maxAwaken: u.awaken,
    };
    g.count += 1;
    if (u.grade > g.maxGrade) { g.maxGrade = u.grade; g.maxGradeName = u.gradeName; }
    if (u.awaken > g.maxAwaken) g.maxAwaken = u.awaken;
    byHeroUid.set(k, g);

    if (!memberSet.has(u.heroId)) {
      const oh = otherHeroMap.get(u.heroId) || {
        heroId: u.heroId,
        heroName: u.heroName,
        isOwnedHero: Boolean(parsedSave.owned?.includes(u.heroId)),
        items: [],
        maxGrade: 0,
      };
      oh.items.push(u);
      oh.maxGrade = Math.max(oh.maxGrade, u.grade);
      otherHeroMap.set(u.heroId, oh);
    }
  }

  const awakenableGroups = [...byHeroUid.values()]
    .filter(g => g.count >= 2 && g.maxAwaken < 5)
    .sort((a, b) => Number(b.inParty) - Number(a.inParty) || b.maxGrade - a.maxGrade || b.count - a.count);

  const otherHeroGroups = [...otherHeroMap.values()]
    .sort((a, b) => b.maxGrade - a.maxGrade || b.items.length - a.items.length || a.heroName.localeCompare(b.heroName, 'ko'));

  const ownMult = totalOwnSum > 0 ? (projOwnSum / totalOwnSum) : 1.0;
  const ampMult = Math.max(0.5, 1 + (projAmpDeltaSum / (100 * Math.max(1.0, partySynMult))));
  const totalGainMult = Math.max(1.0, ownMult * ampMult);
  const totalPartyGainPct = round((totalGainMult - 1) * 100, 1);

  return {
    status: 'ready',
    mode,
    rows,
    awakenableGroups,
    otherHeroGroups,
    summary: {
      totalOwnedCount: allOwned.length,
      partyOwnedCount: rows.reduce((s, r) => s + r.totalHeroOwnedCount, 0),
      actionNeededCount: rows.filter(r => r.needsAction).length,
      awakenableCount: awakenableGroups.length,
      otherHeroCount: otherHeroGroups.length,
      totalPartyGainPct,
    },
  };
}

// ============================================================================
// 11. v1.16.0 (r111) 파티 방어구 세트 · 마법부여 공동 최적화 엔진
//     - 대균열 4인 / 월드 보스 6인 공동 최적화 (DPS / 드메 파밍 모드 지원)
//     - 게임 규칙 PARTY_LIMIT = 8% (봉화·고목 파티피해 상한 및 동일 그룹 중복 비누적) 정밀 반영
//     - 계정 공유 마법부여 스크롤(meta.armor_scrolls) · 무료 재선택(ac) · 토벌 증표(×50) 장바구니 집계
// ============================================================================

const PARTY_SPLIT_3_2 = Object.freeze([
  [0, 1, 2], [0, 1, 3], [0, 1, 4], [0, 2, 3], [0, 2, 4],
  [0, 3, 4], [1, 2, 3], [1, 2, 4], [1, 3, 4], [2, 3, 4],
]);

function summarizePartySetCounts(setCounts) {
  const parts = [];
  for (const sid of ARMOR_SET_IDS) {
    const cnt = Math.max(0, Math.trunc(Number(setCounts?.[sid] ?? 0)));
    if (cnt >= 2) parts.push({ sid, name: sets[sid]?.name ?? sid, cnt });
  }
  parts.sort((a, b) => (b.cnt - a.cnt) || a.name.localeCompare(b.name, 'ko'));
  return parts.length > 0 ? parts.map(p => `${p.name} ${p.cnt}`).join(' + ') : '세트 미완성';
}

function buildSimulatedArmorEquipped(baseEq, targetFamilies) {
  const simEq = { ...baseEq };
  const effectiveFamilies = [];
  const setCounts = {};
  for (let i = 0; i < ARMOR_SET_SLOTS.length; i += 1) {
    const slot = ARMOR_SET_SLOTS[i];
    const it = baseEq?.[slot] ?? null;
    if (!it) {
      effectiveFamilies.push(null);
      continue;
    }
    const curFam = it.grade >= ARMOR_SET_MIN_GRADE
      ? (getArmorFamilyForUnique(it.uniqueId) ?? (it.setId && Object.hasOwn(sets, it.setId) ? it.setId : null))
      : null;
    const canEnchant = Boolean(it.canReselect || (it.grade >= ARMOR_SCROLL_MIN_GRADE && curFam));
    const desired = targetFamilies[i];
    const effFam = (canEnchant && desired && Object.hasOwn(sets, desired)) ? desired : curFam;
    effectiveFamilies.push(effFam);
    if (effFam && it.grade >= ARMOR_SET_MIN_GRADE) {
      setCounts[effFam] = (setCounts[effFam] ?? 0) + 1;
    }
    if (canEnchant && effFam && effFam !== curFam) {
      const uid = getArmorUniqueForFamilySlot(effFam, slot);
      if (uid && Object.hasOwn(uniqueEffects, uid)) {
        simEq[slot] = buildSimulatedItem(it, { uniqueId: uid, canReselect: false });
      }
    }
  }
  return { simEq, effectiveFamilies, setCounts };
}

/**
 * 파티 전체 방어구 세트 · 마법부여 공동 최적화 (`optimizePartyArmorEnchant`)
 * - 호출 양식 1: `optimizePartyArmorEnchant(parsed, partyIds, options)`
 * - 호출 양식 2: `optimizePartyArmorEnchant({ parsedSave, members, mode, objective, bossId })`
 */
export function optimizePartyArmorEnchant(parsedOrOpts, partyIdsArg = null, optionsArg = {}) {
  let parsed;
  let rawPartyIds;
  let opts;
  if (
    parsedOrOpts
    && typeof parsedOrOpts === 'object'
    && !Array.isArray(parsedOrOpts)
    && ('parsedSave' in parsedOrOpts || 'members' in parsedOrOpts)
    && partyIdsArg == null
  ) {
    parsed = parsedOrOpts.parsedSave ?? parsedOrOpts.parsed ?? null;
    rawPartyIds = parsedOrOpts.members ?? parsedOrOpts.partyIds ?? [];
    opts = parsedOrOpts;
  } else {
    parsed = parsedOrOpts;
    rawPartyIds = partyIdsArg ?? optionsArg?.members ?? optionsArg?.partyIds ?? [];
    opts = optionsArg ?? {};
  }

  const rawMode = String(opts.mode ?? 'rift').toLowerCase();
  const mode = (rawMode === 'wb' || rawMode === 'boss') ? 'wb' : 'rift';
  const rawObj = String(opts.objective ?? 'dps').toLowerCase();
  const objective = (rawObj === 'deme' || rawObj === 'lootboth' || rawObj === 'goldmax') ? 'deme' : 'dps';
  const bossId = mode === 'wb' ? (WORLD_BOSS_MAP.has(opts.bossId) ? opts.bossId : WORLD_BOSS_DEFS[0].id) : null;
  const maxMembers = mode === 'wb' ? WB_RAID_SIZE : 4;

  if (!parsed || !parsed.progress || !parsed.equipment) {
    return { status: 'noSave', mode, objective, bossId, partyIds: [], message: '세이브본을 먼저 연동해 주세요.' };
  }

  const toSafeNonNegInt = (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
  };
  const ownedSet = new Set(Array.isArray(parsed.owned) ? parsed.owned : []);
  const allowUnowned = Boolean(opts.allowUnowned);
  const validInputIds = [];
  const partyIds = [];
  for (const rawId of Array.isArray(rawPartyIds) ? rawPartyIds : []) {
    const id = String(rawId ?? '');
    if (HERO_BENCH_30[id] && parsed.progress[id] && !validInputIds.includes(id)) {
      validInputIds.push(id);
      if (allowUnowned || !Array.isArray(parsed.owned) || ownedSet.has(id)) {
        partyIds.push(id);
      }
    }
    if (partyIds.length >= maxMembers) break;
  }
  if (!validInputIds.length) {
    return { status: 'empty', mode, objective, bossId, partyIds: [], message: '파티원을 1명 이상 선택해 주세요.' };
  }
  if (!partyIds.length) {
    return { status: 'noOwnedMembers', mode, objective, bossId, partyIds: [], message: '파티에 세이브 보유 캐릭터가 없어 방어구 마법부여를 최적화할 수 없습니다.' };
  }

  const evalTarget = mode === 'wb' ? 'boss' : 'rift';
  const refRiftScaling = mode === 'rift' ? getRiftFloorScaling(80) : null;
  const targetBossDef = mode === 'wb' ? (WORLD_BOSS_MAP.get(bossId) ?? WORLD_BOSS_DEFS[0]) : null;
  const refBossStepObj = WORLD_BOSS_STEPS[5];

  // 계정 보유 스크롤 · 토벌 증표 (NaN·음수·비유한값 엄격 차단)
  const ownedScrolls = {};
  for (const sid of ARMOR_SET_IDS) {
    ownedScrolls[sid] = toSafeNonNegInt(parsed.meta?.armorScrolls?.[sid]);
  }
  const ownedRaidTokens = toSafeNonNegInt(parsed.meta?.raidTokens);

  // 1) 파티원별 베이스라인 & 후보 방어구 플랜 풀 생성
  const memberData = partyIds.map(heroId => {
    const hero = HERO_MAP.get(heroId);
    const prog = parsed.progress[heroId];
    const bench = HERO_BENCH_30[heroId];
    const baseEq = { ...(parsed.equipment?.[heroId] ?? {}) };
    const fast = createHeroFastEvaluator(parsed, heroId, {
      target: evalTarget,
      activeLoadout: prog.activeLoadout ?? null,
    });
    const baseEvalRes = fast.evalLoadout(baseEq);
    const baseMemberSpec = buildMemberSpecFromFast(heroId, prog, baseEvalRes);
    const curFamilies = ARMOR_SET_SLOTS.map(slot => {
      const it = baseEq[slot];
      if (!it || it.grade < ARMOR_SET_MIN_GRADE) return null;
      return getArmorFamilyForUnique(it.uniqueId) ?? (it.setId && Object.hasOwn(sets, it.setId) ? it.setId : null);
    });

    const singleOpt = optimizeHeroArmorEnchant(parsed, heroId, { mode, objective, topN: 6, allowUnowned });
    const singleOptNoBeacon = bench.isSup
      ? optimizeHeroArmorEnchant(parsed, heroId, { mode, objective, topN: 4, partyBeaconAlready: true, allowUnowned })
      : null;

    // 후보 가족 조합 수집 (중복 시그니처 제거)
    const candMap = new Map();
    const addCandidate = (families, labelHint = null, isCurrent = false) => {
      const built = buildSimulatedArmorEquipped(baseEq, families);
      const sig = built.effectiveFamilies.map(x => x || '_').join('|');
      if (candMap.has(sig)) return candMap.get(sig);
      const evalRes = isCurrent ? baseEvalRes : fast.evalLoadout(built.simEq);
      const spec = isCurrent ? baseMemberSpec : buildMemberSpecFromFast(heroId, prog, evalRes);
      const nw = computeNonWeaponGearMultipliers(heroId, evalRes.effects, evalTarget, {
        stats: evalRes.stats,
        activeLoadout: prog.activeLoadout ?? null,
      });
      // 변경 수 & 무료재선택 제외 스크롤 필요 맵
      let changesCount = 0;
      let freeUsed = 0;
      const scrollNeedByFam = {};
      for (let i = 0; i < 5; i += 1) {
        const it = baseEq[ARMOR_SET_SLOTS[i]];
        const toF = built.effectiveFamilies[i];
        if (!it || toF === curFamilies[i]) continue;
        changesCount += 1;
        if (it.canReselect) freeUsed += 1;
        else if (toF) scrollNeedByFam[toF] = (scrollNeedByFam[toF] ?? 0) + 1;
      }
      const rec = {
        sig,
        isCurrent,
        effectiveFamilies: built.effectiveFamilies,
        setCounts: built.setCounts,
        summaryLabel: labelHint || summarizePartySetCounts(built.setCounts),
        evalRes,
        spec,
        nw,
        personalDps120: evalRes.dpsModel.dps120,
        goldBonusPct: nw.armorGoldBonusPct ?? 0,
        raider2Active: (built.setCounts.set_raider ?? 0) >= 2,
        healMult: nw.armorHealMult ?? 1.0,
        ehpMult: nw.ehpUniqueMult ?? 1.0,
        changesCount,
        freeUsed,
        scrollNeedByFam,
      };
      candMap.set(sig, rec);
      return rec;
    };

    const currentCand = addCandidate(curFamilies, null, true);

    // 단일 최적화 상위 후보 + 0증표 후보 포함
    for (const p of [...(singleOpt.topPlans ?? []), ...(singleOptNoBeacon?.topPlans ?? []), singleOpt.zeroCostPlan].filter(Boolean)) {
      addCandidate(p.slotActions.map(sa => sa.toFamilyId));
    }

    // 역할·파티 시너지 핵심 후보 강제 포함 (봉화 5, 고목 5, 약탈자 5, 3+약탈자2, 봉화3+약탈자2, 고목3+약탈자2)
    const mandatory5 = bench.isSup
      ? ['set_beacon', 'set_elder', 'set_raider', 'set_dawn', 'set_dune']
      : ['set_dawn', 'set_scale', 'set_rapid', 'set_legion', 'set_ember', 'set_weave', 'set_dune', 'set_raider'];
    for (const fam of mandatory5) {
      addCandidate([fam, fam, fam, fam, fam]);
    }
    if (objective === 'deme' || mode === 'rift') {
      const topPrimary = singleOpt.topPlans?.[0]?.primaryFamilyId ?? (bench.isSup ? 'set_beacon' : 'set_dawn');
      const pairPrimaries = bench.isSup
        ? ['set_beacon', 'set_elder', topPrimary]
        : [topPrimary, 'set_dawn', 'set_scale', 'set_ember', 'set_legion'];
      for (const pFam of new Set(pairPrimaries.filter(f => f && f !== 'set_raider'))) {
        // 약탈자 2셋은 장갑(처형자)+장신구(탐욕의 눈) 우선 배치 포함
        addCandidate([pFam, pFam, 'set_raider', pFam, 'set_raider']);
        addCandidate(['set_raider', pFam, 'set_raider', pFam, pFam]);
      }
    }
    if (bench.isSup) {
      // 봉화 3 + 고목 2 / 고목 3 + 봉화 2 / 고목 5
      addCandidate(['set_beacon', 'set_elder', 'set_beacon', 'set_elder', 'set_beacon']);
      addCandidate(['set_elder', 'set_elder', 'set_beacon', 'set_elder', 'set_beacon']);
    }

    // 0증표 전용 후보도 확보 (보유 스크롤·무료 재선택만으로 변경 가능한 부분 조합 + 보유 스크롤 계열별 최적 1장/2장 교체)
    const ownedFamList = ARMOR_SET_IDS.filter(sid => ownedScrolls[sid] > 0);
    const hasFreeOrOwned = ARMOR_SET_SLOTS.some(sl => {
      const it = baseEq[sl];
      return it && (it.canReselect || (it.grade >= ARMOR_SCROLL_MIN_GRADE && ownedFamList.length > 0));
    });
    if (hasFreeOrOwned) {
      const topFams = [...new Set([
        ...(singleOpt.topPlans ?? []).map(p => p.primaryFamilyId).filter(Boolean),
        ...(bench.isSup ? ['set_beacon', 'set_elder'] : []),
        ...(objective === 'deme' ? ['set_raider'] : []),
        ...curFamilies.filter(Boolean),
        ...ownedFamList,
      ])].slice(0, 6);
      const freeIdx = [];
      for (let i = 0; i < 5; i += 1) {
        if (baseEq[ARMOR_SET_SLOTS[i]]?.canReselect) freeIdx.push(i);
      }
      if (freeIdx.length > 0 && freeIdx.length <= 3) {
        const tmp = [...curFamilies];
        const enumFree = (pos) => {
          if (pos === freeIdx.length) {
            addCandidate(tmp);
            return;
          }
          const si = freeIdx[pos];
          tmp[si] = curFamilies[si];
          enumFree(pos + 1);
          for (const f of topFams) {
            if (f === curFamilies[si]) continue;
            tmp[si] = f;
            enumFree(pos + 1);
          }
          tmp[si] = curFamilies[si];
        };
        enumFree(0);
      }
      // 희소 공유 스크롤 재배정 대응: 보유 스크롤이 있는 모든 계열에 대해 1부위 단일 교체 최선 후보를 전 멤버에 포함
      for (const fam of ownedFamList) {
        let bestOneSlot = null;
        for (let si = 0; si < 5; si += 1) {
          const it = baseEq[ARMOR_SET_SLOTS[si]];
          if (!it || curFamilies[si] === fam) continue;
          if (!it.canReselect && it.grade < ARMOR_SCROLL_MIN_GRADE) continue;
          const arr = [...curFamilies];
          arr[si] = fam;
          const cand = addCandidate(arr);
          if (!bestOneSlot || cand.personalDps120 > bestOneSlot.personalDps120) {
            bestOneSlot = cand;
          }
        }
      }
    }

    return {
      heroId,
      heroName: hero.name,
      level: Number(prog?.level ?? 99),
      role: bench.role,
      isSupport: bench.isSup,
      aspect: hero.aspect,
      aspectName: ASPECT_NAMES[hero.aspect] ?? hero.aspect,
      owned: ownedSet.has(heroId),
      baseEq,
      curFamilies,
      currentCand,
      candidates: [...candMap.values()],
      basePersonalDps120: Math.max(1, currentCand.personalDps120),
    };
  });

  // 파티 순열 불변성 보장을 위한 정규 heroId 정렬 순서
  const canonicalOrder = memberData
    .map((_, idx) => idx)
    .sort((a, b) => memberData[a].heroId.localeCompare(memberData[b].heroId));

  // 2) 파티 단위 평가기 (PARTY_LIMIT = 8% 상한 + 공유 스크롤/토벌증표 비용 집계)
  function evaluatePartyChoice(choiceIndices) {
    const chosen = choiceIndices.map((ci, mi) => memberData[mi].candidates[ci]);
    // 내부 수치 합산도 heroId 정규 순서로 수행해 부동소수점·순열 완전 불변 보장
    const orderedChosen = canonicalOrder.map(mi => chosen[mi]);
    const orderedMembers = canonicalOrder.map(mi => memberData[mi]);
    const specs = orderedChosen.map(c => c.spec);
    const partyDps = mode === 'wb'
      ? quickScoreBossParty(specs, targetBossDef, refBossStepObj)
      : quickScoreRiftParty(specs, refRiftScaling);

    // 방어구 파티피해 상한 (8% 캡) 실측 (computeHeroSpecRatio와 동일한 lvReadiness × cdrReadiness 반영)
    const capInfo = computePartyArmorAmpCap(orderedChosen.map((c, idx) => {
      const m = orderedMembers[idx];
      const lvR = clamp((m.level ?? 99) / 90, 0.15, 1.0);
      const cdrR = clamp(0.62 + 0.38 * (clamp(c.spec.stats?.cdr ?? 0, 0, 0.75) / 0.75), 0.62, 1.02);
      return {
        heroId: m.heroId,
        isSupport: m.isSupport,
        basicShare: c.nw.profile?.basicShare ?? 0.2,
        skillShare: c.nw.profile?.skillShare ?? 0.8,
        directShare: c.nw.profile?.directShare ?? 0.9,
        armorPartyGroups: c.nw.armorPartyGroups,
        supportReadiness: m.isSupport ? lvR * cdrR : 1.0,
      };
    }));

    let goldBonusPct = 0;
    let raider2Count = 0;
    let supHealGeo = 1.0;
    let supCnt = 0;
    const totalScrollNeed = {};
    let totalChanges = 0;
    let freeUsed = 0;
    for (let i = 0; i < chosen.length; i += 1) {
      const c = chosen[i];
      goldBonusPct += c.goldBonusPct;
      if (c.raider2Active) raider2Count += 1;
      if (memberData[i].isSupport) {
        supHealGeo *= c.healMult * Math.pow(c.ehpMult, 0.5);
        supCnt += 1;
      }
      totalChanges += c.changesCount;
      freeUsed += c.freeUsed;
      for (const [fam, cnt] of Object.entries(c.scrollNeedByFam)) {
        totalScrollNeed[fam] = (totalScrollNeed[fam] ?? 0) + cnt;
      }
    }
    let scrollsToBuy = 0;
    let scrollsUsedFromOwned = 0;
    for (const [fam, need] of Object.entries(totalScrollNeed)) {
      const own = ownedScrolls[fam] ?? 0;
      const used = Math.min(own, need);
      scrollsUsedFromOwned += used;
      scrollsToBuy += Math.max(0, need - own);
    }
    const totalTokensNeeded = scrollsToBuy * ARMOR_SCROLL_PRICE;

    // 보조 치유·보호막(고목 2/3/5셋)은 동급 파티 DPS에서 생존 안정성 우위 가중 (봉화 상한 도달 시 2보조 고목 분담 유도)
    const supUtilFactor = supCnt > 0 ? Math.pow(supHealGeo, 0.085 / supCnt) : 1.0;
    let objectiveScore;
    if (objective === 'deme' && mode === 'rift') {
      // 드메 파밍 목적 함수: 클리어 속도(DPS^0.55) × 골드 획득 배율((1+gold)^0.95)
      objectiveScore = Math.pow(Math.max(1, partyDps), 0.55) * Math.pow(1 + goldBonusPct / 100, 0.95) * supUtilFactor;
    } else {
      objectiveScore = partyDps * supUtilFactor;
    }

    return {
      chosen,
      partyDps,
      goldBonusPct: round(goldBonusPct, 2),
      beaconAmpPct: capInfo.effectivePartyAmpPct,
      beaconCapHit: capInfo.capHit,
      raider2Count,
      totalChanges,
      freeUsed,
      scrollsUsedFromOwned,
      scrollsToBuy,
      totalTokensNeeded,
      objectiveScore,
    };
  }

  const baseIndices = memberData.map(m => m.candidates.indexOf(m.currentCand));
  const basePartyEval = evaluatePartyChoice(baseIndices);

  // 3) 공동 최적화 (순서 불변 Canonical Coordinate Ascent + 전 멤버 페어 동시 스왑으로 희소 스크롤 재배정 보장)
  function choiceCanonicalSig(indices) {
    return indices
      .map((ci, mi) => `${memberData[mi].heroId}:${memberData[mi].candidates[ci].sig}`)
      .sort()
      .join(';');
  }

  function runJointOptimize({ zeroTokensOnly = false } = {}) {
    const curIdx = [...baseIndices];
    const isFeasible = (ev) => (
      Number.isFinite(ev.objectiveScore)
      && Number.isFinite(ev.totalTokensNeeded)
      && (!zeroTokensOnly || (ev.totalTokensNeeded === 0 && ev.scrollsToBuy === 0))
    );
    const isBetter = (candEv, candIndices, refEv, refIndices) => {
      if (!isFeasible(candEv)) return false;
      if (!isFeasible(refEv)) return true;
      const relTol = refEv.objectiveScore * 1e-4;
      if (candEv.objectiveScore > refEv.objectiveScore + relTol) return true;
      if (Math.abs(candEv.objectiveScore - refEv.objectiveScore) <= relTol) {
        if (candEv.totalTokensNeeded !== refEv.totalTokensNeeded) return candEv.totalTokensNeeded < refEv.totalTokensNeeded;
        if (candEv.totalChanges !== refEv.totalChanges) return candEv.totalChanges < refEv.totalChanges;
        return choiceCanonicalSig(candIndices) < choiceCanonicalSig(refIndices);
      }
      return false;
    };

    // 초기 시드: 파티 배열 순서에 의존하지 않도록 매 스텝 전체 멤버 중 한계 이득 최대인 변경부터 탐욕 적용
    let bestEval = evaluatePartyChoice(curIdx);
    const seededMembers = new Set();
    for (let step = 0; step < memberData.length; step += 1) {
      let bestStepMi = -1;
      let bestStepCi = -1;
      let bestStepEv = bestEval;
      let bestStepIdx = [...curIdx];
      for (const mi of canonicalOrder) {
        if (seededMembers.has(mi)) continue;
        const origCi = curIdx[mi];
        for (let ci = 0; ci < memberData[mi].candidates.length; ci += 1) {
          if (ci === origCi) continue;
          curIdx[mi] = ci;
          const ev = evaluatePartyChoice(curIdx);
          if (isBetter(ev, curIdx, bestStepEv, bestStepIdx)) {
            bestStepEv = ev;
            bestStepMi = mi;
            bestStepCi = ci;
            bestStepIdx = [...curIdx];
          }
        }
        curIdx[mi] = origCi;
      }
      if (bestStepMi < 0) break;
      curIdx[bestStepMi] = bestStepCi;
      bestEval = bestStepEv;
      seededMembers.add(bestStepMi);
    }

    // 페어 동시 스왑용 각 멤버 상위 후보 인덱스 캐시 (현재 + 개인 점수 상위 + 0증표 후보)
    const pairCandIndicesByMember = memberData.map((m, mi) => {
      const idxs = new Set([baseIndices[mi]]);
      const scored = m.candidates.map((c, ci) => ({
        ci,
        score: c.personalDps120 * (1 + (objective === 'deme' ? c.goldBonusPct / 100 : 0)),
        zeroCheap: Object.entries(c.scrollNeedByFam).every(([f, cnt]) => cnt <= (ownedScrolls[f] ?? 0)),
      }));
      scored.sort((a, b) => b.score - a.score);
      for (const s of scored.slice(0, 12)) idxs.add(s.ci);
      for (const s of scored.filter(x => x.zeroCheap).slice(0, 10)) idxs.add(s.ci);
      return [...idxs];
    });

    for (let pass = 0; pass < 5; pass += 1) {
      let improved = false;
      // 단일 멤버 개선 탐색 (멤버 순서 불변: 가장 큰 개선을 주는 멤버부터 적용)
      for (let round = 0; round < memberData.length; round += 1) {
        let pickMi = -1;
        let pickCi = -1;
        let pickEv = bestEval;
        let pickIdx = [...curIdx];
        for (const mi of canonicalOrder) {
          const origCi = curIdx[mi];
          for (let ci = 0; ci < memberData[mi].candidates.length; ci += 1) {
            if (ci === origCi) continue;
            curIdx[mi] = ci;
            const ev = evaluatePartyChoice(curIdx);
            if (isBetter(ev, curIdx, pickEv, pickIdx)) {
              pickEv = ev;
              pickMi = mi;
              pickCi = ci;
              pickIdx = [...curIdx];
            }
          }
          curIdx[mi] = origCi;
        }
        if (pickMi < 0) break;
        curIdx[pickMi] = pickCi;
        bestEval = pickEv;
        improved = true;
      }

      // 전 멤버 페어 (i, j) 동시 스왑: 전체 페어 중 전역 최고 개선안 1건을 선택해 확정 → 파티 순열 100% 불변
      const n = canonicalOrder.length;
      let bestGlobalPair = null;
      let bestGlobalEv = bestEval;
      let bestGlobalIdx = [...curIdx];
      for (let oi = 0; oi < n; oi += 1) {
        const i = canonicalOrder[oi];
        const origI = curIdx[i];
        const listI = pairCandIndicesByMember[i].includes(origI)
          ? pairCandIndicesByMember[i]
          : [origI, ...pairCandIndicesByMember[i]];
        for (let oj = oi + 1; oj < n; oj += 1) {
          const j = canonicalOrder[oj];
          const origJ = curIdx[j];
          const listJ = pairCandIndicesByMember[j].includes(origJ)
            ? pairCandIndicesByMember[j]
            : [origJ, ...pairCandIndicesByMember[j]];
          for (let a = 0; a < listI.length; a += 1) {
            const ci = listI[a];
            curIdx[i] = ci;
            for (let b = 0; b < listJ.length; b += 1) {
              const cj = listJ[b];
              curIdx[j] = cj;
              const ev = evaluatePartyChoice(curIdx);
              if (isBetter(ev, curIdx, bestGlobalEv, bestGlobalIdx)) {
                bestGlobalEv = ev;
                bestGlobalPair = [i, j, ci, cj];
                bestGlobalIdx = [...curIdx];
              }
            }
          }
          curIdx[j] = origJ;
        }
        curIdx[i] = origI;
      }
      if (bestGlobalPair) {
        const [bi, bj, bci, bcj] = bestGlobalPair;
        curIdx[bi] = bci;
        curIdx[bj] = bcj;
        bestEval = bestGlobalEv;
        improved = true;
      }
      if (!improved) break;
    }

    if (zeroTokensOnly && !isFeasible(bestEval)) {
      return { indices: [...baseIndices], eval: basePartyEval };
    }
    return { indices: curIdx, eval: bestEval };
  }

  const optimalRun = runJointOptimize({ zeroTokensOnly: false });
  const zeroRun = runJointOptimize({ zeroTokensOnly: true });

  // 4) 최종 결과 및 공유 스크롤 장바구니/작업표 조립
  function buildPartyOutput(runResult) {
    const ev = runResult.eval;
    const remOwned = { ...ownedScrolls };
    const shoppingMap = {};
    const actions = [];
    const membersOut = [];

    for (let mi = 0; mi < memberData.length; mi += 1) {
      const m = memberData[mi];
      const cand = ev.chosen[mi];
      const curSummary = summarizePartySetCounts(m.currentCand.setCounts);
      const recSummary = summarizePartySetCounts(cand.setCounts);
      let mChanges = 0;
      let mFree = 0;
      let mScrolls = 0;

      const slotActions = ARMOR_SET_SLOTS.map((slot, si) => {
        const it = m.baseEq[slot] ?? null;
        const fromFam = m.curFamilies[si];
        const toFam = cand.effectiveFamilies[si];
        if (!it) {
          return {
            heroId: m.heroId,
            heroName: m.heroName,
            isSupport: m.isSupport,
            slot,
            slotName: DIST_SLOT_NAMES[slot] ?? slot,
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
        const fromUid = it.uniqueId ?? null;
        const fromUName = fromUid ? (uniqueEffects[fromUid]?.fullName ?? uniqueEffects[fromUid]?.name ?? fromUid) : null;
        const toUid = toFam ? getArmorUniqueForFamilySlot(toFam, slot) : fromUid;
        const toUName = toUid ? (uniqueEffects[toUid]?.fullName ?? uniqueEffects[toUid]?.name ?? toUid) : null;
        const toAv = toUid ? getArmorUniqueValues(toUid, it.grade) : null;

        let action = 'keep';
        let actionLabel = '유지';
        let scrollNeeded = 0;
        let tokensNeeded = 0;
        const notes = [];

        const canEnchant = Boolean(it.canReselect || (it.grade >= ARMOR_SCROLL_MIN_GRADE && fromFam));
        if (!canEnchant) {
          action = toFam === fromFam ? 'keep' : 'cannot_enchant';
          actionLabel = action === 'keep' ? '유지' : '마부 불가';
        } else if (toFam !== fromFam) {
          mChanges += 1;
          if (!shoppingMap[toFam]) {
            shoppingMap[toFam] = {
              familyId: toFam,
              familyName: sets[toFam]?.name ?? toFam,
              scrollName: `${sets[toFam]?.prefix ?? ''} 마법부여 스크롤`.trim(),
              needed: 0,
              owned: ownedScrolls[toFam] ?? 0,
              usedOwned: 0,
              toBuy: 0,
              tokensNeeded: 0,
              freeReselectCount: 0,
            };
          }
          if (it.canReselect) {
            action = 'free_reselect';
            actionLabel = '무료 재선택';
            mFree += 1;
            shoppingMap[toFam].freeReselectCount += 1;
            notes.push(`구 ${sets[it.choiceFrom]?.name ?? it.choiceFrom ?? '세트'} 무료 재선택`);
          } else {
            scrollNeeded = 1;
            mScrolls += 1;
            shoppingMap[toFam].needed += 1;
            if ((remOwned[toFam] ?? 0) > 0) {
              remOwned[toFam] -= 1;
              action = 'use_scroll';
              actionLabel = '스크롤 보유';
              shoppingMap[toFam].usedOwned += 1;
            } else {
              action = 'buy_scroll';
              actionLabel = `증표 ${ARMOR_SCROLL_PRICE} 구매`;
              tokensNeeded = ARMOR_SCROLL_PRICE;
              shoppingMap[toFam].toBuy += 1;
              shoppingMap[toFam].tokensNeeded += ARMOR_SCROLL_PRICE;
            }
          }
          if (it.locked) notes.push('잠금 해제 필요');
        }
        if (notes.length === 0 && toAv?.desc) notes.push(toAv.desc);

        const row = {
          heroId: m.heroId,
          heroName: m.heroName,
          isSupport: m.isSupport,
          slot,
          slotName: DIST_SLOT_NAMES[slot] ?? slot,
          equipped: true,
          itemGid: it.gid || null,
          itemName: it.displayName || it.name,
          grade: it.grade,
          gradeName: it.gradeName ?? null,
          locked: Boolean(it.locked),
          fromFamilyId: fromFam,
          fromFamilyName: fromFam ? (sets[fromFam]?.name ?? fromFam) : null,
          fromUniqueId: fromUid,
          fromUniqueName: fromUName,
          toFamilyId: toFam,
          toFamilyName: toFam ? (sets[toFam]?.name ?? toFam) : null,
          toUniqueId: toUid,
          toUniqueName: toUName,
          toUniqueDesc: toAv?.desc ?? null,
          action,
          actionLabel,
          scrollNeeded,
          tokensNeeded,
          note: notes.join(' · '),
        };
        if (action === 'free_reselect' || action === 'use_scroll' || action === 'buy_scroll') {
          actions.push(row);
        }
        return row;
      });

      const personalDeltaPct = round(((cand.personalDps120 / m.basePersonalDps120) - 1) * 100, 2);
      // 이 멤버 1명만 변경했을 때의 파티 DPS 기여
      const probeIdx = [...runResult.indices];
      probeIdx[mi] = baseIndices[mi];
      const withoutThisEv = evaluatePartyChoice(probeIdx);
      const partyContribDeltaPct = withoutThisEv.partyDps > 0
        ? round(((ev.partyDps - withoutThisEv.partyDps) / withoutThisEv.partyDps) * 100, 2)
        : 0;
      const goldDeltaPct = round(cand.goldBonusPct - m.currentCand.goldBonusPct, 2);

      // 한 줄 추천 근거
      let reason = '';
      if (mChanges === 0) reason = '현재 방어구 세트가 파티 최적 구성입니다.';
      else if ((cand.setCounts.set_beacon ?? 0) >= 5) reason = '봉화 5세트로 파티 직접 피해 증폭(상한 8%) 담당';
      else if ((cand.setCounts.set_elder ?? 0) >= 5) reason = '고목 5세트로 봉화 중복 없이 동료 치유 +6% 증폭 및 보호막 분담';
      else if (objective === 'deme' && (cand.setCounts.set_raider ?? 0) >= 2) reason = `드메 파밍: ${recSummary} (약탈자 2셋 골드 +15%p 확보)`;
      else reason = `${recSummary} 구성으로 파티 DPS ${partyContribDeltaPct >= 0 ? '+' : ''}${partyContribDeltaPct}% 기여`;

      membersOut.push({
        heroId: m.heroId,
        heroName: m.heroName,
        role: m.role,
        isSupport: m.isSupport,
        aspect: m.aspect,
        aspectName: m.aspectName,
        currentSummary: curSummary,
        recommendedSummary: recSummary,
        currentSetCounts: { ...m.currentCand.setCounts },
        recommendedSetCounts: { ...cand.setCounts },
        personalDpsDeltaPct: personalDeltaPct,
        partyContributionDeltaPct: partyContribDeltaPct,
        goldDeltaPct,
        changesCount: mChanges,
        freeReselectUsed: mFree,
        scrollsNeeded: mScrolls,
        reason,
        slotActions,
      });
    }

    const scrollShoppingList = Object.values(shoppingMap)
      .filter(s => s.needed > 0 || s.freeReselectCount > 0)
      .sort((a, b) => (b.toBuy - a.toBuy) || (b.needed - a.needed) || a.familyName.localeCompare(b.familyName, 'ko'));

    const partyDpsDeltaPct = basePartyEval.partyDps > 0
      ? round(((ev.partyDps - basePartyEval.partyDps) / basePartyEval.partyDps) * 100, 2)
      : 0;
    const partyGoldDeltaPct = round(ev.goldBonusPct - basePartyEval.goldBonusPct, 2);
    const totalScrollsNeeded = ev.scrollsUsedFromOwned + ev.scrollsToBuy;
    const tokensShortfall = Math.max(0, ev.totalTokensNeeded - ownedRaidTokens);

    return {
      summary: {
        partyDpsDeltaPct,
        partyGoldDeltaPct,
        currentGoldBonusPct: basePartyEval.goldBonusPct,
        recommendedGoldBonusPct: ev.goldBonusPct,
        currentBeaconAmpPct: basePartyEval.beaconAmpPct,
        recommendedBeaconAmpPct: ev.beaconAmpPct,
        beaconCapPct: round(ARMOR_PARTY_LIMIT * 100, 1),
        raider2CountBefore: basePartyEval.raider2Count,
        raider2CountAfter: ev.raider2Count,
        totalChanges: ev.totalChanges,
        freeReselectUsed: ev.freeUsed,
        scrollsUsedFromOwned: ev.scrollsUsedFromOwned,
        scrollsToBuy: ev.scrollsToBuy,
        totalScrollsNeeded,
        totalTokensNeeded: ev.totalTokensNeeded,
        ownedRaidTokens,
        tokensShortfall,
        affordableNow: ev.totalTokensNeeded <= ownedRaidTokens,
      },
      scrollShoppingList,
      members: membersOut,
      actions,
    };
  }

  const finalOut = buildPartyOutput(optimalRun);
  let zeroOut = buildPartyOutput(zeroRun);
  // 0증표 요약 최종 사후 검증 (토큰 합계·유료 구매가 0이 아니면 현재 유지안으로 안전 폴백)
  const zeroActionTokens = zeroOut.actions.reduce((s, a) => s + (Number(a.tokensNeeded) || 0), 0);
  if (
    !Number.isFinite(zeroOut.summary.totalTokensNeeded)
    || zeroOut.summary.totalTokensNeeded !== 0
    || zeroOut.summary.scrollsToBuy !== 0
    || zeroActionTokens !== 0
  ) {
    zeroOut = buildPartyOutput({ indices: [...baseIndices], eval: basePartyEval });
  }

  // 핵심 분배 근거 노트 생성
  const notes = [];
  const beaconMembers = finalOut.members.filter(m => (m.recommendedSetCounts.set_beacon ?? 0) >= 3);
  const elderMembers = finalOut.members.filter(m => (m.recommendedSetCounts.set_elder ?? 0) >= 3);
  if (beaconMembers.length > 0 && elderMembers.length > 0) {
    notes.push(
      `방어구 파티피해 상한(+8% · 동일 계열 비누적)에 따라 ${beaconMembers.map(m => m.heroName).join('·')}에게 봉화, ${elderMembers.map(m => m.heroName).join('·')}에게 고목 세트를 분산 배정했습니다.`,
    );
  } else if (beaconMembers.length === 1) {
    notes.push(`${beaconMembers[0].heroName}의 봉화 세트로 파티 직접 피해 증폭(+${finalOut.summary.recommendedBeaconAmpPct}% / 상한 8%)을 확보합니다.`);
  }
  if (objective === 'deme' && mode === 'rift' && finalOut.summary.raider2CountAfter > 0) {
    notes.push(
      `드메 파밍 모드: ${finalOut.summary.raider2CountAfter}명 약탈자 2세트(+${finalOut.summary.raider2CountAfter * 15}%p) 포함 방어구 골드 보너스 +${finalOut.summary.recommendedGoldBonusPct}%p.`,
    );
  }
  if (finalOut.summary.freeReselectUsed > 0) {
    notes.push(`무료 1회 재선택 ${finalOut.summary.freeReselectUsed}건을 우선 활용해 토벌 증표 ${finalOut.summary.freeReselectUsed * ARMOR_SCROLL_PRICE}개를 절약했습니다.`);
  }

  return {
    status: 'ready',
    mode,
    objective,
    bossId,
    partyIds,
    summary: finalOut.summary,
    scrollShoppingList: finalOut.scrollShoppingList,
    members: finalOut.members,
    actions: finalOut.actions,
    zeroCostSummary: {
      partyDpsDeltaPct: zeroOut.summary.partyDpsDeltaPct,
      partyGoldDeltaPct: zeroOut.summary.partyGoldDeltaPct,
      totalChanges: zeroOut.summary.totalChanges,
      freeReselectUsed: zeroOut.summary.freeReselectUsed,
      scrollsUsedFromOwned: zeroOut.summary.scrollsUsedFromOwned,
      actions: zeroOut.actions,
      members: zeroOut.members.map(m => ({
        heroId: m.heroId,
        heroName: m.heroName,
        currentSummary: m.currentSummary,
        recommendedSummary: m.recommendedSummary,
        changesCount: m.changesCount,
        slotActions: m.slotActions,
      })),
    },
    notes,
  };
}
