/**
 * 복셀피아(소숏농 RPG) OBT v1.11.1 (release 102 / P101·P102)
 * 브라우저 전용(무서버) 파티 환산컷 엔진:
 *   1) 대균열 단수별 몹 HP·ATK 배수 & 전설/불멸/초월/신화/신화(改) 드랍 확률·보상 스케일링 (`getRiftFloorScaling`)
 *   2) 대균열 4인 조합 여유컷(2~3분 내, ≤180s) · 최소컷(4~5분 내, 240~300s) · 추천 사냥(파밍) 단수 엔진 (`evaluateRiftPartyCut`)
 *   3) 월드 보스 6인 조합 5대 보스 × Step 0~7 환산컷 엔진 (`evaluateWorldBoss6PartyCut`)
 *
 * 근거 원문 (Voxelpia_OBT_v1.11.1_r101/client/releases/102-340ecf2453934a2e935a659bf932fe68):
 * - scripts/run/rift_manager.gdc, scripts/run/rift_gen.gdc, scripts/run/tower_gen.gdc
 * - scripts/items/loot.gdc, scripts/items/item_db.gdc
 * - scripts/enemy/enemy.gdc, scripts/stage/stage_manager.gdc, scripts/core/game_state.gdc
 * - scripts/raid/wb_const.gdc, scripts/raid/wb_tier.gdc, scripts/raid/wb_boss.gdc, scripts/raid/raid_def.gdc
 * - scripts/combat/aspect.gdc, scripts/combat/damage_calc.gdc, scripts/progression/skill_tree_slot.gdc
 *
 * 교차 캘리브레이션 근거:
 * - 60Hz VoxelSim-Next (`07_고속시뮬_r101_v2`): 대균열 100단 13,968개 생존 파티 & 18,550개 편성, 월드 보스 161개 딜러×보조 페어
 * - 실게임 `save.json` 라이브 클리어 기록 교차 검증 (대균열 24단, 월드 보스 아우렐/바르곤 Step 0~2)
 */

import { heroes } from './obt-catalog.mjs';
import { heroBases } from './obt-equipment.mjs';
import {
  computeHeroActualStats,
  getHeroAttackSpeedProfile,
  isBaseUsableByHero,
  createHeroFastEvaluator,
} from './save-sync-engine.mjs';

const EQUIP_SLOTS = Object.freeze(['weapon', 'helmet', 'armor', 'gloves', 'boots', 'accessory']);

export const PARTY_CONV_VERSION = '1.1.0-r102';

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
const WB_BOSS_BASE_MRES = 50.0; // wb_boss.relevel은 defense만 레벨 비례 증가, mres는 50 고정!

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
    const defense = WB_BOSS_BASE_DEF + 2.0 * (level - 1);
    const mres = WB_BOSS_BASE_MRES;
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
// 2. 30명 정본 60Hz VoxelSim-Next 기준 벤치마크 테이블 (Lv.99 3각인 기준)
//    - riftMargDps: 대균열 100단 13,968개 생존 파티 OLS 한계 기여 DPS (Top 100 MAPE 5.62%)
//    - riftRawDps / riftAmpPct / riftSustain: 07_고속시뮬_r101_v2/export/heroes-summary.json
//    - wbDps / wbAmpPct: 07_고속시뮬_r101_v2/export/boss-rankings.json (180s 중립 바르곤 Step 7)
//    - zeroEngRatio: combat-kernel.mjs 0각인 vs 3각인 실측 비율
// ============================================================================

const HERO_MAP = new Map(heroes.map(h => [h.id, h]));

const REF_BENCH_SPEC = Object.freeze({
  level: 99,
  physAtk: 22303,
  magAtk: 22303,
  aliceMagAtk: 39030, // cdr_to_mag (+75% 전환)
  critChance: 1.0,
  critMult: 3.43,
  bossDmg: 0.703,
  eliteDmg: 0.40,
  normalDmg: 0.624,
  cdr: 0.75,
  atkSpeed: 2.99,
  primaryArea: 51,    // r101-compiled.json.gz: 물리캐 physArea=51, 마법캐 magArea=51
  maxHp: 21204,
  defense: 2067,
  mres: 1228,
  ehp: 61414,         // 21204 / (1 - 2067/(2067+1090))
  riftBossDef: 1440,
  riftBossMres: 1080,
  wbDef: 256,
  wbMres: 50,
});

const HERO_BENCH_30 = Object.freeze({
  hayeon:     { role: 'dps',    isSup: false, isMag: false, riftMargDps: 9125088,  riftRawDps: 14973202, riftAmpPct: 16.4, riftSustain: 80.8, wbDps: 5350752, wbAmpPct: 0.0,  zeroEngRatio: 0.38 },
  eliarnes:   { role: 'dps',    isSup: false, isMag: false, riftMargDps: 5369704,  riftRawDps: 11902372, riftAmpPct: 5.2,  riftSustain: 67.3, wbDps: 4480443, wbAmpPct: 0.0,  zeroEngRatio: 0.84 },
  ruri:       { role: 'dps',    isSup: false, isMag: true,  riftMargDps: 5145984,  riftRawDps: 10005786, riftAmpPct: 4.3,  riftSustain: 69.8, wbDps: 4389563, wbAmpPct: 0.0,  zeroEngRatio: 0.64 },
  ami:        { role: 'dps',    isSup: false, isMag: false, riftMargDps: 5733003,  riftRawDps: 13390250, riftAmpPct: 1.6,  riftSustain: 73.6, wbDps: 4291221, wbAmpPct: 0.0,  zeroEngRatio: 0.84 },
  baekriyeon: { role: 'dps',    isSup: false, isMag: false, riftMargDps: 3323042,  riftRawDps: 7642686,  riftAmpPct: 2.3,  riftSustain: 65.8, wbDps: 3852393, wbAmpPct: 0.0,  zeroEngRatio: 0.95 },
  seodohee:   { role: 'dps',    isSup: false, isMag: false, riftMargDps: 5516986,  riftRawDps: 13381768, riftAmpPct: 2.3,  riftSustain: 77.1, wbDps: 3756505, wbAmpPct: 0.0,  zeroEngRatio: 0.91 },
  alice:      { role: 'dps',    isSup: false, isMag: true,  riftMargDps: 5151537,  riftRawDps: 9025981,  riftAmpPct: 4.1,  riftSustain: 69.7, wbDps: 3605335, wbAmpPct: 0.0,  zeroEngRatio: 0.96 },
  narang:     { role: 'dps',    isSup: false, isMag: false, riftMargDps: 4185605,  riftRawDps: 6293534,  riftAmpPct: 12.3, riftSustain: 74.4, wbDps: 3586275, wbAmpPct: 0.0,  zeroEngRatio: 0.84 },
  sia:        { role: 'dps',    isSup: false, isMag: true,  riftMargDps: 9350000,  riftRawDps: 16605724, riftAmpPct: 0.7,  riftSustain: 71.8, wbDps: 4875895, wbAmpPct: 0.0,  zeroEngRatio: 0.77 },
  yuhaneul:   { role: 'dps',    isSup: false, isMag: false, riftMargDps: 6072713,  riftRawDps: 13887651, riftAmpPct: 1.7,  riftSustain: 69.5, wbDps: 3406622, wbAmpPct: 0.0,  zeroEngRatio: 0.77 },
  chloe:      { role: 'dps',    isSup: false, isMag: false, riftMargDps: 5248735,  riftRawDps: 9188128,  riftAmpPct: 9.8,  riftSustain: 71.0, wbDps: 3251523, wbAmpPct: 0.0,  zeroEngRatio: 0.76 },
  suu:        { role: 'dps',    isSup: false, isMag: true,  riftMargDps: 5349065,  riftRawDps: 6862748,  riftAmpPct: 26.3, riftSustain: 71.0, wbDps: 3135116, wbAmpPct: 0.0,  zeroEngRatio: 0.62 },
  moyongseol: { role: 'dps',    isSup: false, isMag: false, riftMargDps: 4473540,  riftRawDps: 12561190, riftAmpPct: 0.3,  riftSustain: 78.9, wbDps: 3130597, wbAmpPct: 0.0,  zeroEngRatio: 0.79 },
  elise:      { role: 'dps',    isSup: false, isMag: true,  riftMargDps: 7385975,  riftRawDps: 20124214, riftAmpPct: -3.6, riftSustain: 75.4, wbDps: 3085743, wbAmpPct: 0.0,  zeroEngRatio: 0.84 },
  noah:       { role: 'dps',    isSup: false, isMag: false, riftMargDps: 8190460,  riftRawDps: 25022072, riftAmpPct: 2.2,  riftSustain: 78.8, wbDps: 3057916, wbAmpPct: 0.0,  zeroEngRatio: 0.98 },
  goeunha:    { role: 'dps',    isSup: false, isMag: false, riftMargDps: 2984940,  riftRawDps: 7162243,  riftAmpPct: 3.6,  riftSustain: 68.1, wbDps: 2927059, wbAmpPct: 0.0,  zeroEngRatio: 0.82 },
  dangnarin:  { role: 'dps',    isSup: false, isMag: true,  riftMargDps: 4780000,  riftRawDps: 10133503, riftAmpPct: 7.2,  riftSustain: 71.6, wbDps: 2620635, wbAmpPct: 0.0,  zeroEngRatio: 0.90 },
  estea:      { role: 'dps',    isSup: false, isMag: false, riftMargDps: 6150000,  riftRawDps: 13261417, riftAmpPct: 0.0,  riftSustain: 80.7, wbDps: 2642246, wbAmpPct: 0.0,  zeroEngRatio: 0.93 },
  lulu:       { role: 'dps',    isSup: false, isMag: true,  riftMargDps: 5439805,  riftRawDps: 11120629, riftAmpPct: 9.0,  riftSustain: 70.6, wbDps: 2552832, wbAmpPct: 0.0,  zeroEngRatio: 0.89 },
  ophelia:    { role: 'dps',    isSup: false, isMag: true,  riftMargDps: 5016832,  riftRawDps: 7034082,  riftAmpPct: 23.1, riftSustain: 80.0, wbDps: 2460672, wbAmpPct: 0.0,  zeroEngRatio: 0.84 },
  yuri:       { role: 'dps',    isSup: false, isMag: false, riftMargDps: 4836488,  riftRawDps: 9526637,  riftAmpPct: 6.5,  riftSustain: 66.6, wbDps: 2082152, wbAmpPct: 0.0,  zeroEngRatio: 0.88 },
  citrina:    { role: 'dps',    isSup: false, isMag: false, riftMargDps: 6602590,  riftRawDps: 15236514, riftAmpPct: 2.6,  riftSustain: 70.7, wbDps: 1844416, wbAmpPct: 0.0,  zeroEngRatio: 0.94 },
  edes:       { role: 'dps',    isSup: false, isMag: false, riftMargDps: 5252998,  riftRawDps: 8861601,  riftAmpPct: 8.8,  riftSustain: 67.1, wbDps: 1816693, wbAmpPct: 0.0,  zeroEngRatio: 0.84 },
  rozelin:    { role: 'healer', isSup: true,  isMag: true,  riftMargDps: 8829488,  riftRawDps: 14378503, riftAmpPct: 25.5, riftSustain: 98.9, wbDps: 3154921, wbAmpPct: 28.8, zeroEngRatio: 0.72 },
  luna:       { role: 'healer', isSup: true,  isMag: true,  riftMargDps: 7715550,  riftRawDps: 12419250, riftAmpPct: 17.3, riftSustain: 71.0, wbDps: 2910121, wbAmpPct: 12.8, zeroEngRatio: 0.78 },
  pina:       { role: 'healer', isSup: true,  isMag: true,  riftMargDps: 7464620,  riftRawDps: 7676636,  riftAmpPct: 31.3, riftSustain: 99.1, wbDps: 2544143, wbAmpPct: 20.6, zeroEngRatio: 0.93 },
  historie:   { role: 'healer', isSup: true,  isMag: true,  riftMargDps: 10807173, riftRawDps: 4516584,  riftAmpPct: 29.4, riftSustain: 94.0, wbDps: 1712511, wbAmpPct: 46.4, zeroEngRatio: 0.95 },
  cecilia:    { role: 'healer', isSup: true,  isMag: false, riftMargDps: 2985515,  riftRawDps: 9572324,  riftAmpPct: 17.8, riftSustain: 85.0, wbDps: 1962115, wbAmpPct: 33.7, zeroEngRatio: 0.92 },
  batty:      { role: 'healer', isSup: true,  isMag: false, riftMargDps: 7542183,  riftRawDps: 3604346,  riftAmpPct: 44.4, riftSustain: 54.8, wbDps: 855277,  wbAmpPct: 68.2, zeroEngRatio: 0.93 },
  jupiter:    { role: 'healer', isSup: true,  isMag: false, riftMargDps: 3615892,  riftRawDps: 7804578,  riftAmpPct: 5.5,  riftSustain: 53.8, wbDps: 1975739, wbAmpPct: 6.3,  zeroEngRatio: 0.84 },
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

/**
 * 1. 대균열 단수별 몹 HP·ATK 배수, 보스 스탯, 전설/고등급 드랍 확률 배수 및 판당 기대 보상 계산
 * - PCK r102 원문 100% 그대로 구현 (rift_gen.gdc, enemy.gdc, loot.gdc, item_db.gdc)
 */
export function getRiftFloorScaling(floor) {
  const f = Math.max(1, Math.trunc(Number(floor) || 1));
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

  const normalRates = computeRiftGradeRatesPct(f, 0);
  const eliteRates = computeRiftGradeRatesPct(f, 1);
  const bossRates = computeRiftGradeRatesPct(f, 2);

  // 4인 1판당 기대 드랍 개수 (720마리 중 일반/엘리트 + 보스 처치 0.4 + 클리어 상자 2개)
  const normalDrops = RIFT_CONSTANTS.TOTAL_MOBS_4P * (1 - eliteRate) * AVG_NORMAL_DROP_CHANCE;
  const eliteDrops = RIFT_CONSTANTS.TOTAL_MOBS_4P * eliteRate * ELITE_DROP_CHANCE;
  const bossDrops = BOSS_KILL_EXPECTED_DROPS + RIFT_CLEAR_CHEST_DROPS;
  const totalItems = normalDrops + eliteDrops + bossDrops;

  const calcExpectedTier = key =>
    (normalDrops * normalRates[key] + eliteDrops * eliteRates[key] + bossDrops * bossRates[key]) / 100.0;

  const legendPlus = calcExpectedTier('legendPlusTotal');
  const immortalPlus = calcExpectedTier('immortalPlusTotal');
  const transcendentPlus = calcExpectedTier('transcendentPlusTotal');
  const mythicPlus = calcExpectedTier('mythicPlusTotal');

  // 16단(99제 장비 개방 기준, legendPlus ≈ 0.4184개/판) 대비 보상 배수 (장비 레벨 가치 가중: 70제 0.35, 80제 0.52, 90제 0.74, 99제 1.00)
  const dropLevelQualityWeight = dropLevel >= 99 ? 1.0 : (dropLevel >= 90 ? 0.74 : (dropLevel >= 80 ? 0.52 : 0.35));
  const baseline16LegendPlus = 0.4184;
  const rewardMult = (legendPlus / baseline16LegendPlus) * dropLevelQualityWeight;

  return {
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
    gradeRatesPct: {
      normal: normalRates,
      elite: eliteRates,
      boss: bossRates,
    },
    expectedDropsPerRun: {
      totalItems: round(totalItems, 2),
      legendPlus: round(legendPlus, 4),
      immortalPlus: round(immortalPlus, 4),
      transcendentPlus: round(transcendentPlus, 4),
      mythicPlus: round(mythicPlus, 5),
    },
    rewardMult: round(rewardMult, 3),
  };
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
  const mainAtk = isAlice ? REF_BENCH_SPEC.aliceMagAtk : REF_BENCH_SPEC.physAtk;
  return {
    heroId,
    name: hero.name,
    aspect: hero.aspect,
    aspectName: ASPECT_NAMES[hero.aspect] ?? hero.aspect,
    role: bench.role,
    isSupport: bench.isSup,
    isPhysical: !bench.isMag,
    level: REF_BENCH_SPEC.level,
    specSource: 'standard',
    stats: {
      phys_atk: bench.isMag ? 2659 : mainAtk,
      mag_atk: bench.isMag ? mainAtk : 2659,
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
      skill_area_phys: bench.isMag ? 32 : REF_BENCH_SPEC.primaryArea,
      skill_area_mag: bench.isMag ? REF_BENCH_SPEC.primaryArea : 32,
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
      isPhysical: !bench.isMag,
      level: lv,
      specSource: custom.specSource ?? 'custom',
      stats: custom.stats,
      uniques: custom.effects?.uniques ?? {},
      uniqueImpact: custom.uniqueImpact ?? custom.dpsModel?.uniqueImpact ?? null,
      activeLoadout: custom.activeLoadout ?? null,
      skillRankMult: custom.skillRankMult ?? 1.0,
      exclEngCount: custom.exclEngCount ?? 3,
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
      isPhysical: !bench.isMag,
      level: actual.hero.level,
      specSource: 'save',
      stats: actual.stats,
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
    uniques: {},
    uniqueImpact: null,
    activeLoadout: null,
    skillRankMult: 1.0,
    exclEngCount: 3,
    bench,
  };
}

/**
 * 기준 60Hz 벤치마크(`REF_BENCH_SPEC`) 대비 개별 캐릭터 화력 배율 계산
 */
function computeHeroSpecRatio(member, mode, enemyDef, enemyMres) {
  if (member.specSource === 'standard') {
    const refDef = mode === 'wb' ? REF_BENCH_SPEC.wbDef : REF_BENCH_SPEC.riftBossDef;
    const refMres = mode === 'wb' ? REF_BENCH_SPEC.wbMres : REF_BENCH_SPEC.riftBossMres;
    const curMit = damagePassThrough(member.isPhysical ? enemyDef : enemyMres, 99);
    const refMit = damagePassThrough(member.isPhysical ? refDef : refMres, 99);
    const aspdProfile = getHeroAttackSpeedProfile(member.heroId, { cdr: member.heroId === 'alice' ? 0 : REF_BENCH_SPEC.cdr });
    return {
      ratio: curMit / refMit,
      supportReadiness: 1.0,
      ehpRatio: 1.0,
      healPowerRatio: 1.0,
      realAttackSpeedWeight: aspdProfile.realAttackSpeedWeight,
      weaponUniqueMult: 1.0,
      weaponUniqueAmpPct: 0,
      userArea: REF_BENCH_SPEC.primaryArea,
      userCdr: member.heroId === 'alice' ? 0 : REF_BENCH_SPEC.cdr,
    };
  }

  const st = member.stats;
  const isAlice = member.heroId === 'alice';
  const userAtk = member.isPhysical ? (st.phys_atk ?? 100) : (st.mag_atk ?? 100);
  const refAtk = isAlice ? REF_BENCH_SPEC.aliceMagAtk : (member.isPhysical ? REF_BENCH_SPEC.physAtk : REF_BENCH_SPEC.magAtk);

  const effCrit = clamp(st.crit_chance ?? 0.05, 0, 1);
  const userCrit = 1 + effCrit * Math.max(0, (st.crit_mult ?? 1.5) - 1);
  const refCrit = 1 + REF_BENCH_SPEC.critChance * (REF_BENCH_SPEC.critMult - 1);

  const giantAdd = member.uniques?.u_cw_giant ? (member.uniques.u_cw_giant.value / 100) : 0;
  const userTarget = mode === 'wb'
    ? 1 + (st.boss_dmg ?? 0) + giantAdd
    : 1 + 0.30 * ((st.boss_dmg ?? 0) + giantAdd) + 0.35 * ((st.elite_dmg ?? 0) + giantAdd) + 0.35 * (st.normal_dmg ?? 0);
  const refTarget = mode === 'wb'
    ? 1 + REF_BENCH_SPEC.bossDmg
    : 1 + 0.30 * REF_BENCH_SPEC.bossDmg + 0.35 * REF_BENCH_SPEC.eliteDmg + 0.35 * REF_BENCH_SPEC.normalDmg;

  // r101-compiled.json.gz: 로젤린만 livePassives.dmg_amp = 0.40 기본 포함 -> 이중 계산 방지
  const refDmgAmp = member.heroId === 'rozelin' ? 0.40 : 0.0;
  const userMult = ((1 + (st.dmg_amp ?? 0)) / (1 + refDmgAmp)) * (1 + (st.aspect_out ?? 0)) * (st.final_out ?? 1.0);

  // 실전 공속 계수 + CDR 기반 회전율 비율
  const userCdr = clamp(st.cdr ?? 0, 0, 0.75);
  const refCdr = isAlice ? 0 : REF_BENCH_SPEC.cdr;
  const aspdProfile = getHeroAttackSpeedProfile(member.heroId, {
    cdr: userCdr,
    activeLoadout: member.activeLoadout,
    uniques: member.uniques,
  });
  const wAspd = aspdProfile.realAttackSpeedWeight;
  const cdrRatio = isAlice ? 1.0 : ((1 - refCdr) / Math.max(0.25, 1 - userCdr));
  const baseSpd = heroBases[member.heroId]?.base_atk_speed || 1.0;
  const userSpdNorm = clamp((st.atk_speed ?? baseSpd) / baseSpd, 0.5, 3.0);
  const refSpdNorm = clamp(REF_BENCH_SPEC.atkSpeed / baseSpd, 0.5, 3.0);
  const sat = r => r / (1 + 0.18 * Math.max(0, r - 1));
  const aspdRatio = sat(userSpdNorm) / sat(refSpdNorm);
  const cadenceRatio = (1 - wAspd) * cdrRatio + wAspd * aspdRatio;

  // 무기 고유 옵션 반영 (이중 합산 차단: u_cw_giant는 userTarget에 1회만, 각인 기본 최종피해는 st.final_out에 1회만 반영됨)
  // - 전무 고유 옵션(본체/각인): save-sync-engine의 60Hz 실측 exclMult120이 있으면 zeroEngRatio 기준선에 실측 배율 적용
  // - 범용 무기 고유 옵션(u_cw_giant 제외 7종): commonNonGiantMult120 적용
  const z0 = member.bench.zeroEngRatio;
  const ui = member.uniqueImpact;
  const hasExclDetails = Boolean(ui?.details?.some(d => d.kind === 'exclusive'));
  let engRatio;
  if (ui && hasExclDetails) {
    const exclMult = ui.exclMult120 ?? 1.0;
    engRatio = clamp(z0 * exclMult, z0 * 0.85, 1.35);
  } else if (ui && member.specSource === 'save' && member.exclEngCount === 0) {
    engRatio = z0;
  } else {
    engRatio = member.exclEngCount >= 3
      ? 1.0
      : z0 + (1.0 - z0) * (member.exclEngCount / 3);
  }
  const commonWeaponNonGiantMult = ui?.commonNonGiantMult120 ?? 1.0;
  const weaponUniqueMult = ui?.mult120 ?? 1.0;
  const weaponUniqueAmpPct = ui?.partyAmp120Pct ?? 0;

  // 대균열 광역 범위(skill_area) 2D 면적 보정 (compiled 기준 물리/마법 주속성 모두 primaryArea=51)
  const userArea = member.isPhysical ? (st.skill_area_phys ?? 0) : (st.skill_area_mag ?? 0);
  let areaRatio = 1.0;
  if (mode === 'rift') {
    areaRatio = clamp(((1 + userArea / 100) / (1 + REF_BENCH_SPEC.primaryArea / 100)) ** 1.45, 0.42, 1.15);
  }

  // 방어/마저 관통 비율 (DamageCalc.reduction)
  const refDef = mode === 'wb' ? REF_BENCH_SPEC.wbDef : REF_BENCH_SPEC.riftBossDef;
  const refMres = mode === 'wb' ? REF_BENCH_SPEC.wbMres : REF_BENCH_SPEC.riftBossMres;
  const userMit = damagePassThrough(member.isPhysical ? enemyDef : enemyMres, member.level);
  const refMit = damagePassThrough(member.isPhysical ? refDef : refMres, 99);
  const mitRatio = userMit / refMit;

  const ratio = (userAtk / refAtk)
    * (userCrit / refCrit)
    * (userTarget / refTarget)
    * userMult
    * cadenceRatio
    * member.skillRankMult
    * engRatio
    * commonWeaponNonGiantMult
    * areaRatio
    * mitRatio;

  // 보조/디버퍼의 파티 딜증 가동률은 본체 공격력보다 쿨감·레벨·생존력에 비례
  const lvReadiness = clamp(member.level / 90, 0.15, 1.0);
  const cdrReadiness = clamp(0.55 + 0.45 * (userCdr / 0.60), 0.55, 1.05);
  const supportReadiness = lvReadiness * cdrReadiness;

  // 실질 생존 EHP 비율 (대균열 고단 몹 ATK 전멸/부활 판정용, DamageCalc.reduction 기준)
  const defPass = damagePassThrough(st.defense ?? 100, 99);
  const mresPass = damagePassThrough(st.mres ?? 100, 99);
  const dmgRed = clamp(st.dmg_red ?? 0, 0, 0.9);
  const ehp = (st.max_hp ?? 1500) / Math.max(0.08, ((defPass + mresPass) * 0.5) * (1 - dmgRed));
  const ehpRatio = clamp(ehp / REF_BENCH_SPEC.ehp, 0.03, 2.5);
  const healPowerRatio = clamp((userAtk / refAtk) * (1 + (st.heal_power ?? 0)) * cdrReadiness, 0.05, 1.8);

  return {
    ratio: Math.max(0.0001, ratio),
    supportReadiness,
    ehpRatio,
    healPowerRatio,
    realAttackSpeedWeight: wAspd,
    weaponUniqueMult,
    weaponUniqueAmpPct,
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

    let ownWaveSum = 0;
    let stdOwnWaveSum = 0;
    let stdTotalMarg = 0;
    let synWeightSum = 0;
    let synWeightedReady = 0;
    for (let i = 0; i < resolved.length; i += 1) {
      const m = resolved[i];
      const ownBase = Math.min(m.bench.riftMargDps, m.bench.riftRawDps * 0.48);
      const synBase = Math.max(0, m.bench.riftMargDps - ownBase);
      ownWaveSum += ownBase * ratios[i].ratio;
      stdOwnWaveSum += ownBase;
      stdTotalMarg += m.bench.riftMargDps;
      synWeightSum += synBase;
      synWeightedReady += synBase * ratios[i].supportReadiness;
    }
    const stdSynergyMult = stdOwnWaveSum > 0 ? (stdTotalMarg / stdOwnWaveSum) : 1.0;
    const avgSynReady = synWeightSum > 0 ? (synWeightedReady / synWeightSum) : 1.0;
    const effSynergyMult = 1 + (stdSynergyMult - 1) * avgSynReady;

    // 3D 아레나 몹 분산·이동 가동률 (광역 범위 +51%·CDR 75% 풀종결에서 1.00, 육성 중 0.56~1.00 부드러운 전환)
    const isAllStandard = specMode === 'standard';
    const avgArea = ratios.reduce((s, r) => s + (r.userArea ?? 0), 0) / ratios.length;
    const avgCdr = ratios.reduce((s, r) => s + (r.userCdr ?? 0), 0) / ratios.length;
    const avgWaveRatio = ratios.reduce((s, r) => s + r.ratio, 0) / ratios.length;
    const endgameProg = isAllStandard
      ? 1.0
      : clamp((avgArea / 51) * 0.45 + (avgCdr / 0.75) * 0.25 + clamp(avgWaveRatio / 0.35, 0, 1) * 0.30, 0, 1);
    const arenaUptime = 0.56 + 0.44 * endgameProg;

    let partyDpsBase = Math.max(1, ownWaveSum * effSynergyMult * arenaUptime);
    const synergyTotal = Math.max(0, partyDpsBase - ownWaveSum * arenaUptime);
    const memberContribs = [];
    for (let i = 0; i < resolved.length; i += 1) {
      const m = resolved[i];
      const ownBase = Math.min(m.bench.riftMargDps, m.bench.riftRawDps * 0.48);
      const synBase = Math.max(0, m.bench.riftMargDps - ownBase);
      const ownDps = ownBase * ratios[i].ratio * arenaUptime;
      const synShare = synWeightSum > 0 ? (synBase * ratios[i].supportReadiness) / Math.max(1e-6, synWeightedReady) : 0;
      const synergyDps = synergyTotal * synShare;
      const effDps = ownDps + synergyDps;
      memberContribs.push({
        member: m,
        ratioObj: ratios[i],
        ownDps,
        synergyDps,
        ampProvidedPct: round(ampTerms[i] * 100, 1),
        effDps,
      });
    }

    // simContext 60Hz 정본 100단 앵커 보정 적용 (단수별 방어/레벨 변화 보존)
    if (exactSimScale !== 1.0) {
      partyDpsBase *= exactSimScale;
      for (const mc of memberContribs) mc.effDps *= exactSimScale;
    }

    // 실질 생존력(EHP + 보조 치유력) vs 단수별 적 ATK 위협도 (Rift 100 기준 17.99x)
    const ehpList = ratios.map(r => r.ehpRatio);
    const avgEhpRatio = ehpList.reduce((s, v) => s + v, 0) / ehpList.length;
    const minEhpRatio = Math.min(...ehpList);
    const partyEhpTerm = 0.65 * avgEhpRatio + 0.35 * minEhpRatio;
    const supHealRatios = resolved
      .map((m, i) => (m.isSupport ? ratios[i].healPowerRatio : null))
      .filter(v => v != null);
    const avgSupHeal = supHealRatios.length > 0
      ? supHealRatios.reduce((s, v) => s + v, 0) / supHealRatios.length
      : 0;
    const healTerm = supportCount > 0 ? (0.45 + 0.55 * Math.sqrt(avgSupHeal)) : 0.45;
    const supSurvFactor = supportCount === 0 ? 0.50 : (supportCount === 1 ? 1.08 : 1.16);
    const survivalCap = 17.99 * partyEhpTerm * healTerm * supSurvFactor;
    const atkScaleVs99 = enemyCurveAtk(sc.enemyLevel) / CURVE_ATK_99;
    const enemyThreat = atkScaleVs99 * sc.mobAtkMult * (1 + 0.05 * levelGap) * (1 + 0.04 * levelGap);
    const lethalityIndex = survivalCap > 0 ? (enemyThreat / survivalCap) : 9.9;

    // 0-보조 또는 생존 한계 근접(lethality > 0.88) 시 사망·부활 페널티(-10s/회) 및 전멸(lethality > 1.15) 반영
    const excessLeth = Math.max(0, lethalityIndex - 0.88);
    const wipeRisk = lethalityIndex > 1.15;
    const deadTimeMult = clamp(1 - excessLeth * 0.65, 0.55, 1.0);
    const noSupDpsPenalty = supportCount === 0 ? (floor >= 40 ? 0.84 : 0.92) : 1.0;
    const combatPenalty = levelGapPass * deadTimeMult * noSupDpsPenalty;
    const wavePartyDps = Math.max(1, partyDpsBase * combatPenalty);

    // Phase 2: 보스 단일 표적 DPS (대균열 보스 def/mres 관통 반영 · 100단 풀종결에서는 wavePartyDps에 연속 수렴)
    let bossOwnSum = 0;
    let bossAmpSum = 0;
    for (let i = 0; i < resolvedBoss.length; i += 1) {
      const mb = resolvedBoss[i];
      bossOwnSum += mb.bench.wbDps * bossRatios[i].ratio;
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
    const lethRevives = excessLeth > 0 ? Math.min(8, Math.round(excessLeth * 22)) : 0;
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

    // 시간당 전설+ 파밍 지수 = (판당 기대 전설+ × 장비레벨 품질 가중) / (클리어 시간 + 런 오버헤드) × 3600
    const cycleSec = clearTimeSec + runOverheadSec;
    const legendPlusPerHour = clearable
      ? (sc.expectedDropsPerRun.legendPlus / cycleSec) * 3600
      : 0;
    const farmingIndexPerHour = clearable
      ? (sc.expectedDropsPerRun.legendPlus * sc.dropLevelQualityWeight / cycleSec) * 3600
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
      farmingIndexPerHour: round(farmingIndexPerHour, 3),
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

  // 추천 사냥(파밍) 단수: 안정 클리어(<= 240s, 불가 시 <= 300s) 중 시간당 전설+ 파밍 지수 최대 단수
  const farmPool = clearableAll.filter(e => e.clearTimeSec <= RIFT_CONSTANTS.MIN_CUT_MIN_SEC);
  const effectiveFarmPool = farmPool.length > 0 ? farmPool : clearableAll;
  let recEv = null;
  for (const e of effectiveFarmPool) {
    if (!recEv || e.farmingIndexPerHour > recEv.farmingIndexPerHour + 1e-6) {
      recEv = e;
    }
  }

  const peakFarmIdx = recEv?.farmingIndexPerHour || 1;

  // 목표 단수 평가 (지정 없으면 추천 단수 또는 1단)
  const desiredFloor = targetFloor != null && Number.isFinite(Number(targetFloor))
    ? Math.max(1, Math.trunc(Number(targetFloor)))
    : (recEv?.floor ?? 1);
  const targetEv = evals.find(e => e.floor === desiredFloor) ?? evalFloor(desiredFloor);

  // 단수별 비교표 행 포맷터
  const formatRow = ev => ({
    floor: ev.floor,
    cutType: ev.floor === recEv?.floor ? 'recommended' : ev.cutType,
    cutLabel: ev.floor === recEv?.floor ? '추천' : ev.cutLabel,
    baseCutLabel: ev.cutLabel,
    isComfortCut: ev.floor === comfortEv?.floor,
    isRecommended: ev.floor === recEv?.floor,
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
    farmingIndexPerHour: ev.farmingIndexPerHour,
    farmingIndexScore: ev.clearable ? round((ev.farmingIndexPerHour / peakFarmIdx) * 100, 1) : 0,
  });

  // 비교표 구간 생성: 핵심 단수(추천/여유/최소/목표 + 주변 단수) 정렬·중복 제거
  const tableFloors = new Set();
  const pivotLo = Math.max(1, Math.min(recEv?.floor ?? 1, comfortEv?.floor ?? 1) - 10);
  const pivotHi = Math.min(evals[evals.length - 1]?.floor ?? 30, (minEv?.floor ?? 15) + 5);
  const span = pivotHi - pivotLo;
  const step = span > 28 ? 3 : (span > 16 ? 2 : 1);
  for (let f = pivotLo; f <= pivotHi; f += step) tableFloors.add(f);
  for (const keyF of [comfortEv?.floor, recEv?.floor, minEv?.floor, desiredFloor, 16, 40, 70, 100]) {
    if (keyF && keyF >= 1 && keyF <= Math.max(pivotHi + 4, desiredFloor)) {
      if (keyF <= pivotHi + 4 || keyF === desiredFloor) tableFloors.add(keyF);
    }
  }
  const floorTable = [...tableFloors]
    .sort((a, b) => a - b)
    .map(f => evals.find(e => e.floor === f) ?? evalFloor(f))
    .map(formatRow);

  // 추천 단수 해설 문구 생성
  let recReason = '현재 스펙으로는 대균열 1단 클리어가 어렵습니다. 캐릭터 레벨·무기 강화 후 재도전해 주세요.';
  if (recEv) {
    const parts = [];
    if (recEv.scaling.dropLevel === 99) {
      parts.push('99제 최종 장비 드랍 구간');
    } else {
      parts.push(`${recEv.scaling.dropLevel}제 장비 구간(16단부터 99제 개방)`);
    }
    parts.push(`전설+ 배수 ×${recEv.scaling.legendaryGradeMult.toFixed(2)}`);
    parts.push(`예상 ${recEv.clearTimeSec}초 (시간당 전설+ ${recEv.legendPlusPerHour.toFixed(1)}개)`);
    if (recEv.floor >= 100) {
      parts.push('100단에서 전설 확률 배수 3.00x 상한 도달 — 초과 등반은 파밍 비효율');
    } else if (minEv && minEv.floor > recEv.floor) {
      const minLossPct = minEv.farmingIndexPerHour > 0
        ? round(((recEv.farmingIndexPerHour - minEv.farmingIndexPerHour) / minEv.farmingIndexPerHour) * 100, 1)
        : 0;
      if (minLossPct > 1) {
        parts.push(`최소컷(${minEv.floor}단) 대비 시간당 파밍 효율 +${minLossPct}%`);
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
      legendPlusPerHour: comfortEv.legendPlusPerHour,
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
      legendPlusPerHour: minEv.legendPlusPerHour,
      farmingIndexPerHour: minEv.farmingIndexPerHour,
      note: `제한시간 300초 내 등반 한계 (${minEv.clearTimeSec}초)`,
    } : null,
    recommendedFarming: recEv ? {
      floor: recEv.floor,
      clearTimeSec: recEv.clearTimeSec,
      cutLabel: recEv.cutLabel,
      dropLevel: recEv.scaling.dropLevel,
      mobHpMult: recEv.scaling.mobHpMult,
      mobAtkMult: recEv.scaling.mobAtkMult,
      legendaryGradeMult: recEv.scaling.legendaryGradeMult,
      expectedLegendPlusPerRun: recEv.scaling.expectedDropsPerRun.legendPlus,
      legendPlusPerHour: recEv.legendPlusPerHour,
      farmingIndexPerHour: recEv.farmingIndexPerHour,
      gainVsComfortPct: (comfortEv && comfortEv.farmingIndexPerHour > 0)
        ? round(((recEv.farmingIndexPerHour - comfortEv.farmingIndexPerHour) / comfortEv.farmingIndexPerHour) * 100, 1)
        : 0,
      reason: recReason,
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
 *   * Step 0~7 정확한 HP(10.75M ~ 55.0B), 방어(118~256), 마저(50 고정!), 레벨(30/50/70/99)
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

  // 다중 보조 시너지 체감 공식 (1보조 100%, 2보조 85%, 3+보조 72% — 버프/취약 중첩 한계 반영)
  const multiSupEfficiency = supportCount <= 1 ? 0.95 : (supportCount === 2 ? 0.85 : 0.72);

  // 주어진 보스(또는 중립)와 특정 Step에서의 6인 파티 DPS 계산
  function evalBossAtStep(bossDef, stepObj) {
    const ratios = resolved.map(m => computeHeroSpecRatio(m, 'wb', stepObj.defense, stepObj.mres));

    let supAmpSum = 0;
    const rawMembers = resolved.map((m, i) => {
      const aMult = bossDef
        ? (bossDef.weakAspects.includes(m.aspect) ? WB_WEAK_MULT : (bossDef.strongAspects.includes(m.aspect) ? WB_STRONG_MULT : 1.0))
        : 1.0;
      const matchupTag = aMult > 1 ? 'weakAdvantage' : (aMult < 1 ? 'strongPenalty' : 'neutral');
      const ownBaseDps = m.bench.wbDps * ratios[i].ratio * aMult;
      const amp = m.isSupport ? (m.bench.wbAmpPct / 100) * ratios[i].supportReadiness : 0;
      supAmpSum += amp;
      return {
        member: m,
        ratioObj: ratios[i],
        aMult,
        matchupTag,
        ownBaseDps,
        amp,
      };
    });

    const dealerAmpMult = 1 + supAmpSum * multiSupEfficiency;
    const supportSelfAmpMult = 1 + supAmpSum * 0.35;

    // 0-보조 파티는 왜곡(Step 3+)에서 대붕괴 생존 패널티 적용
    const noSupportPenalty = (supportCount === 0 && stepObj.isDistorted) ? 0.72 : 1.0;

    let totalBossDps = 0;
    const memberContribs = rawMembers.map(rm => {
      const boostedOwn = rm.ownBaseDps * (rm.member.isSupport ? supportSelfAmpMult : dealerAmpMult);
      const liveOwn = boostedOwn * WB_REAL_UPTIME_FACTOR * noSupportPenalty;
      totalBossDps += liveOwn;
      return { ...rm, liveOwn };
    });

    // 보조가 딜러들에게 더해 준 간접 증폭 DPS를 기여도 분해에 병기
    const totalDealerRawLive = rawMembers
      .filter(rm => !rm.member.isSupport)
      .reduce((s, rm) => s + rm.ownBaseDps * WB_REAL_UPTIME_FACTOR * noSupportPenalty, 0);
    const totalAddedAmpDps = totalDealerRawLive * (dealerAmpMult - 1);

    const contributions = memberContribs.map(mc => {
      const ampShareDps = (supAmpSum > 0 && mc.amp > 0) ? totalAddedAmpDps * (mc.amp / supAmpSum) : 0;
      // 효과 기여 DPS: 딜러는 본인 순수+증폭 전 기준 + 보조는 본인딜 + 부여 증폭량
      const effectiveContribDps = mc.member.isSupport
        ? mc.liveOwn + ampShareDps
        : mc.ownBaseDps * WB_REAL_UPTIME_FACTOR * noSupportPenalty;
      return {
        heroId: mc.member.heroId,
        name: mc.member.name,
        aspect: mc.member.aspect,
        aspectName: mc.member.aspectName,
        role: mc.member.role,
        isSupport: mc.member.isSupport,
        level: mc.member.level,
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

/**
 * 보유 캐릭터 중 미육성(저레벨·미착용) 캐릭터를 현재 계정의 주력 상위 캐릭터 평균 스펙으로
 * 동급 육성 가정한 `heroStatsById` 맵을 생성한다. (이미 육성된 주력 캐릭터는 실제 세이브 스펙 유지)
 */
export function buildProjectedSaveStatsForOwned(parsedSave, { target = 'boss' } = {}) {
  const owned = Array.isArray(parsedSave?.owned)
    ? parsedSave.owned.filter(id => HERO_BENCH_30[id])
    : [];
  if (!owned.length) return { heroStatsById: {}, coreLevel: 99, coreHeroIds: [], projectedHeroIds: [] };

  const actuals = owned.map(id => {
    const actual = computeHeroActualStats(parsedSave, id, { target });
    const prog = parsedSave?.progress?.[id] || {};
    const lv = Number(actual?.hero?.level ?? prog.level ?? 1);
    const bench = HERO_BENCH_30[id];
    const mainAtk = bench.isMag ? Number(actual?.stats?.mag_atk ?? 100) : Number(actual?.stats?.phys_atk ?? 100);
    const lo = (prog.activeLoadout ?? []).filter(Boolean);
    const avgRankMult = lo.length > 0
      ? lo.reduce((s, sid) => s + (1 + 0.1 * skillRankSteps(prog.ranks?.[sid] ?? 1)), 0) / lo.length / 2.3
      : (lv >= 50 ? 1.0 : 0.65);
    const wep = actual?.equipped?.weapon;
    const exclEngCount =
      (wep?.isExclusive && wep.uniqueId ? 1 : 0)
      + (wep?.engravings?.filter(e => e.heroId === id).length ?? 0);
    return { id, lv, mainAtk, stats: actual.stats, avgRankMult, exclEngCount };
  });

  actuals.sort((a, b) => (b.lv - a.lv) || (b.mainAtk - a.mainAtk));
  const highCores = actuals.filter(x => x.lv >= 50).slice(0, 4);
  const cores = highCores.length > 0 ? highCores : actuals.slice(0, Math.min(4, actuals.length));
  const avg = fn => cores.reduce((s, x) => s + fn(x), 0) / cores.length;

  const coreLevel = Math.max(1, Math.round(avg(x => x.lv)));
  const coreMainAtk = Math.max(100, avg(x => x.mainAtk));
  const coreAvgRank = clamp(avg(x => x.avgRankMult), 0.65, 1.0);
  const coreExclEng = Math.round(clamp(avg(x => x.exclEngCount), 0, 3));

  const templateStats = {
    phys_atk: coreMainAtk,
    mag_atk: coreMainAtk,
    crit_chance: clamp(avg(x => Number(x.stats.crit_chance ?? 0.05)), 0.05, 1.0),
    crit_mult: Math.max(1.5, avg(x => Number(x.stats.crit_mult ?? 1.5))),
    boss_dmg: Math.max(0, avg(x => Number(x.stats.boss_dmg ?? 0))),
    elite_dmg: Math.max(0, avg(x => Number(x.stats.elite_dmg ?? 0))),
    normal_dmg: Math.max(0, avg(x => Number(x.stats.normal_dmg ?? 0))),
    dmg_amp: 0,
    aspect_out: 0,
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
  for (const item of actuals) {
    const isUnderbuilt = item.lv < Math.max(15, coreLevel - 15) || item.mainAtk < coreMainAtk * 0.45;
    if (!isUnderbuilt) continue;
    const bench = HERO_BENCH_30[item.id];
    const isAlice = item.id === 'alice';
    heroStatsById[item.id] = {
      level: coreLevel,
      specSource: 'projected',
      stats: {
        ...templateStats,
        phys_atk: bench.isMag ? Math.round(coreMainAtk * 0.25) : coreMainAtk,
        mag_atk: bench.isMag ? coreMainAtk : Math.round(coreMainAtk * 0.25),
        cdr: isAlice ? 0 : templateStats.cdr,
      },
      skillRankMult: coreAvgRank,
      exclEngCount: coreExclEng,
    };
    projectedHeroIds.push(item.id);
  }

  return {
    heroStatsById,
    coreLevel,
    coreHeroIds: cores.map(x => x.id),
    projectedHeroIds,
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
  const rawPool = Array.isArray(poolHeroIds) && poolHeroIds.length > 0 ? poolHeroIds : allIds;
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

  for (const supCnt of [1, 2, 3]) {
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
  const rawPool = Array.isArray(poolHeroIds) && poolHeroIds.length > 0 ? poolHeroIds : allIds;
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
    const minT = ev.minCut?.clearTimeSec ?? 300;
    return minF * 1e6 + comF * 1e4 + recF * 100 + lph * 10 - minT * 0.01;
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
      power: m.bench.riftDps * ratio.ratio,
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
    isPhysical: !bench.isMag,
    level: prog.level,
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

  let ownWaveSum = 0;
  let stdOwnWaveSum = 0;
  let stdTotalMarg = 0;
  let synWeightSum = 0;
  let synWeightedReady = 0;
  for (let i = 0; i < memberSpecs.length; i += 1) {
    const m = memberSpecs[i];
    const ownBase = Math.min(m.bench.riftMargDps, m.bench.riftRawDps * 0.48);
    const synBase = Math.max(0, m.bench.riftMargDps - ownBase);
    ownWaveSum += ownBase * ratios[i].ratio;
    stdOwnWaveSum += ownBase;
    stdTotalMarg += m.bench.riftMargDps;
    synWeightSum += synBase;
    synWeightedReady += synBase * ratios[i].supportReadiness;
  }
  const stdSynergyMult = stdOwnWaveSum > 0 ? (stdTotalMarg / stdOwnWaveSum) : 1.0;
  const avgSynReady = synWeightSum > 0 ? (synWeightedReady / synWeightSum) : 1.0;
  const effSynergyMult = 1 + (stdSynergyMult - 1) * avgSynReady;

  const avgArea = ratios.reduce((s, r) => s + (r.userArea ?? 0), 0) / ratios.length;
  const avgCdr = ratios.reduce((s, r) => s + (r.userCdr ?? 0), 0) / ratios.length;
  const avgWaveRatio = ratios.reduce((s, r) => s + r.ratio, 0) / ratios.length;
  const endgameProg = clamp((avgArea / 51) * 0.45 + (avgCdr / 0.75) * 0.25 + clamp(avgWaveRatio / 0.35, 0, 1) * 0.30, 0, 1);
  const arenaUptime = 0.56 + 0.44 * endgameProg;
  const partyDpsBase = Math.max(1, ownWaveSum * effSynergyMult * arenaUptime);

  const ehpList = ratios.map(r => r.ehpRatio);
  const avgEhpRatio = ehpList.reduce((s, v) => s + v, 0) / ehpList.length;
  const minEhpRatio = Math.min(...ehpList);
  const partyEhpTerm = 0.65 * avgEhpRatio + 0.35 * minEhpRatio;
  const supHealRatios = memberSpecs.map((m, i) => (m.isSupport ? ratios[i].healPowerRatio : null)).filter(v => v != null);
  const avgSupHeal = supHealRatios.length > 0 ? supHealRatios.reduce((s, v) => s + v, 0) / supHealRatios.length : 0;
  const healTerm = supportCount > 0 ? (0.45 + 0.55 * Math.sqrt(avgSupHeal)) : 0.45;
  const supSurvFactor = supportCount === 0 ? 0.50 : (supportCount === 1 ? 1.08 : 1.16);
  const survivalCap = 17.99 * partyEhpTerm * healTerm * supSurvFactor;
  const atkScaleVs99 = enemyCurveAtk(refScaling.enemyLevel) / CURVE_ATK_99;
  const enemyThreat = atkScaleVs99 * refScaling.mobAtkMult * (1 + 0.05 * levelGap) * (1 + 0.04 * levelGap);
  const lethalityIndex = survivalCap > 0 ? (enemyThreat / survivalCap) : 9.9;
  const excessLeth = Math.max(0, lethalityIndex - 0.88);
  const deadTimeMult = clamp(1 - excessLeth * 0.65, 0.55, 1.0);
  const noSupDpsPenalty = supportCount === 0 ? (refScaling.floor >= 40 ? 0.84 : 0.92) : 1.0;
  const combatPenalty = levelGapPass * deadTimeMult * noSupDpsPenalty;
  const wavePartyDps = Math.max(1, partyDpsBase * combatPenalty);

  let bossOwnSum = 0;
  let bossAmpSum = 0;
  for (let i = 0; i < memberSpecs.length; i += 1) {
    const mb = memberSpecs[i];
    bossOwnSum += mb.bench.wbDps * bossRatios[i].ratio;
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
  // 유효 파티 DPS = 총 HP / 실질 처치 시간 (보스+웨이브+생존 모두 반영)
  const survBonus = lethalityIndex > 0.95 ? (1 / (1 + (lethalityIndex - 0.95) * 0.8)) : 1.0;
  return (effectiveTotalHp / Math.max(1, rawKillSec)) * survBonus;
}

function quickScoreBossParty(memberSpecs, bossDef, stepObj) {
  if (!memberSpecs.length) return 0;
  const supportCount = memberSpecs.filter(m => m.isSupport).length;
  const multiSupEfficiency = supportCount <= 1 ? 0.95 : (supportCount === 2 ? 0.85 : 0.72);
  const ratios = memberSpecs.map(m => computeHeroSpecRatio(m, 'wb', stepObj.defense, stepObj.mres));

  let supAmpSum = 0;
  const rawMembers = memberSpecs.map((m, i) => {
    const aMult = bossDef
      ? (bossDef.weakAspects.includes(m.aspect) ? WB_WEAK_MULT : (bossDef.strongAspects.includes(m.aspect) ? WB_STRONG_MULT : 1.0))
      : 1.0;
    const ownBaseDps = m.bench.wbDps * ratios[i].ratio * aMult;
    const amp = m.isSupport ? (m.bench.wbAmpPct / 100) * ratios[i].supportReadiness : 0;
    supAmpSum += amp;
    return { member: m, ownBaseDps };
  });

  const dealerAmpMult = 1 + supAmpSum * multiSupEfficiency;
  const supportSelfAmpMult = 1 + supAmpSum * 0.35;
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

/**
 * 파티 전체 장비 최적 분배기 (대균열 4인 · 월드 보스 6인 공통)
 * - 파티원 장착 + (옵션)미출전 보유 캐릭터 장착 + 가방 + 창고 전체를 1:1 비중복 풀로 통합
 * - `optimizeMode`: 'asIs' (현재 상태 그대로 즉시 재배치) | 'enhanceReforge' (+15 강화 · 합법 1줄 재련 · 인장 이전 반영)
 * - 각 슬롯을 Bitmask DP(2^M <= 64)로 전역 최적 매칭하고 2-Pass Coordinate Ascent로 치확/공속/세트 시너지까지 수렴
 */
export function optimizePartyEquipmentDistribution({
  parsedSave = null,
  members = [],
  mode = 'rift',
  bossId = 'wb_vargon',
  optimizeMode = 'asIs',
  includeBenchedEquipped = true,
  targetEnhancement = 15,
  rollFactor = 1.0,
  transferSeals = true,
  simContext = null,
} = {}) {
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

  // 평가 기준점 (대균열: 현재 최소컷/추천 단수, 월드 보스: 선택 보스 & 도달 단계)
  const refFloor = !isBoss
    ? Math.max(1, baselineEval?.minCut?.floor ?? baselineEval?.recommendedFarming?.floor ?? baselineEval?.partySummary?.refFloor ?? 30)
    : 30;
  const refRiftScaling = !isBoss ? getRiftFloorScaling(refFloor) : null;
  const targetBossDef = WORLD_BOSS_MAP.get(bossId) ?? WORLD_BOSS_DEFS[0];
  const baseBossObj = isBoss ? (baselineEval?.bossMap?.[targetBossDef.id] ?? baselineEval?.bosses?.[0]) : null;
  const refBossStepObj = isBoss
    ? WORLD_BOSS_STEPS[clamp(Math.max(0, baseBossObj?.minCutStep ?? 0), 0, WORLD_BOSS_STEPS.length - 1)]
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

  // 가방 / 창고 등록
  (parsedSave.inventory || []).forEach((it, idx) => registerPoolItem(it, 'inventory', null, `inv:${idx}`));
  (parsedSave.stash || []).forEach((it, idx) => registerPoolItem(it, 'stash', null, `stash:${idx}`));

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
  for (const hid of optMembers) {
    curSpecsByHero.set(hid, buildMemberSpecFromFast(hid, parsedSave.progress[hid], baseEvalResByHero.get(hid)));
  }

  function scoreCurrentParty(overrideHeroId = null, overrideSpec = null) {
    const list = [];
    for (const hid of optMembers) {
      list.push(hid === overrideHeroId ? overrideSpec : curSpecsByHero.get(hid));
    }
    for (const fs of fixedSpecs) list.push(fs);
    return isBoss
      ? quickScoreBossParty(list, targetBossDef, refBossStepObj)
      : quickScoreRiftParty(list, refRiftScaling);
  }

  const isEnhanceMode = optimizeMode === 'enhanceReforge';
  const M = optMembers.length;

  // 4) 2-Pass Coordinate Ascent + 부위별 Exact Bitmask DP
  const PASSES = 2;
  for (let pass = 0; pass < PASSES; pass += 1) {
    for (const slot of DIST_SLOT_ORDER) {
      const slotEntries = poolBySlot[slot];
      if (!slotEntries.length) continue;

      const beforeSlotPartyScore = scoreCurrentParty();
      const stayTieBonus = beforeSlotPartyScore * 0.0008; // 0.08% 미만 노이즈 스왑 방지
      const bagTieBonus = beforeSlotPartyScore * 0.00015;
      const benchTieBonus = beforeSlotPartyScore * 0.00008;

      // 각 멤버가 해당 슬롯을 비웠을 때의 기준 점수 + 멤버별 유망 후보 선별
      const emptyScoreByIdx = new Array(M).fill(beforeSlotPartyScore);
      const candDetailByMember = Array.from({ length: M }, () => new Map()); // poolKey -> { simItem, evalRes, upgradeInfo, partyScore }
      const unionKeys = new Set();

      for (let i = 0; i < M; i += 1) {
        const hid = optMembers[i];
        const fe = fastEvals.get(hid);
        const prog = parsedSave.progress[hid];
        const baseEqMap = assignedItem[hid];
        const origKey = baselineKeyByHero[hid][slot];
        const curAssignedKey = assignedKey[hid][slot];

        // 슬롯 비움 기준
        const emptyEval = fe.evalLoadout({ ...baseEqMap, [slot]: null });
        const emptySpec = buildMemberSpecFromFast(hid, prog, emptyEval);
        emptyScoreByIdx[i] = scoreCurrentParty(hid, emptySpec);

        // 장착 합법 후보 필터링
        const eligible = [];
        for (const entry of slotEntries) {
          const it = entry.item;
          const isOwnBaseline = entry.poolKey === origKey;
          if (!isOwnBaseline) {
            if (!isBaseUsableByHero(it.baseId, hid)) continue;
            if (prog.level < it.itemLevel) continue;
          }
          eligible.push(entry);
        }

        // 고속 프리-스크리닝: 현재 상태 점수로 상위 K개(+자기 기존/현재 배정/전용무기) 선별
        const preScored = eligible.map(entry => {
          const ev = fe.evalLoadout({ ...baseEqMap, [slot]: entry.item });
          const sp = buildMemberSpecFromFast(hid, prog, ev);
          const pScore = scoreCurrentParty(hid, sp);
          const mustKeep = entry.poolKey === origKey
            || entry.poolKey === curAssignedKey
            || (slot === 'weapon' && entry.item.isExclusive && entry.item.exclusiveHeroId === hid);
          // enhanceReforge 모드에서는 미강화 고등급(6~8등급)·99제 템이 잠재력이 크므로 등급/레벨 가중 프리점수 병행
          const potentialHint = isEnhanceMode
            ? pScore * (1 + Math.max(0, entry.item.grade - 4) * 0.04 + Math.max(0, 15 - entry.item.enhancement) * 0.015)
            : pScore;
          return { entry, ev, pScore, mustKeep, sortKey: potentialHint };
        });

        preScored.sort((a, b) => (Number(b.mustKeep) - Number(a.mustKeep)) || (b.sortKey - a.sortKey));
        const TOP_K = isEnhanceMode ? 9 : 14;
        const selected = preScored.slice(0, Math.min(preScored.length, TOP_K));
        // mustKeep 중 누락 방지
        for (let k = TOP_K; k < preScored.length; k += 1) {
          if (preScored[k].mustKeep) selected.push(preScored[k]);
        }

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
              return scoreCurrentParty(hid, sp);
            };
            const optRes = fe.optimizeSingleItem(slot, cand.entry.item, baseEqMap, {
              targetEnhancement,
              rollFactor,
              transferSeals,
              baselineSlotItem: baselineEquippedByHero[hid][slot],
              scoreFn: singleScoreFn,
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

      const unionList = [...unionKeys];
      if (!unionList.length) continue;

      // 가중치 행렬 구축: weights[i][u] = (partyScore - emptyScore) + tieBreaker
      const weights = Array.from({ length: M }, () => new Array(unionList.length).fill(null));
      for (let i = 0; i < M; i += 1) {
        const hid = optMembers[i];
        const origKey = baselineKeyByHero[hid][slot];
        for (let u = 0; u < unionList.length; u += 1) {
          const pk = unionList[u];
          const detail = candDetailByMember[i].get(pk);
          if (!detail) continue;
          let tie = 0;
          if (pk === origKey) tie = stayTieBonus;
          else if (detail.poolEntry.originType === 'inventory' || detail.poolEntry.originType === 'stash') tie = bagTieBonus;
          else if (detail.poolEntry.originType === 'benched') tie = benchTieBonus;
          weights[i][u] = (detail.partyScore - emptyScoreByIdx[i]) + tie;
        }
      }

      const { assignment } = solveExactSlotAssignment(M, unionList.length, weights);

      // 후보 배정 시뮬레이션 → 실제 전체 파티 점수가 직전보다 하락하지 않는 경우에만 커밋 (단조성 보장)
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
        if (pk !== assignedKey[hid][slot] || (detail?.upgradeInfo && isEnhanceMode)) {
          anyChangeInSlot = true;
        }
        const fe = fastEvals.get(hid);
        const nextEq = { ...assignedItem[hid], [slot]: trialItems[hid] };
        const nextEval = fe.evalLoadout(nextEq);
        trialSpecs.set(hid, buildMemberSpecFromFast(hid, parsedSave.progress[hid], nextEval));
      }

      if (!anyChangeInSlot) continue;

      const trialPartyList = [
        ...optMembers.map(hid => trialSpecs.get(hid)),
        ...fixedSpecs,
      ];
      const afterSlotPartyScore = isBoss
        ? quickScoreBossParty(trialPartyList, targetBossDef, refBossStepObj)
        : quickScoreRiftParty(trialPartyList, refRiftScaling);

      if (afterSlotPartyScore >= beforeSlotPartyScore - 1e-3) {
        for (const hid of optMembers) {
          assignedKey[hid][slot] = trialKeys[hid];
          assignedItem[hid][slot] = trialItems[hid];
          assignedMeta[hid][slot] = trialMetas[hid];
          curSpecsByHero.set(hid, trialSpecs.get(hid));
        }
      }
    }
  }

  // 5) 최종 안전 검증: 배정된 poolKey 중복 0건 보장 & 최종 heroStatsById 구축
  const usedPoolKeys = new Set();
  const optimizedHeroStatsById = {};
  const finalEvalResByHero = new Map();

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
    optimizedHeroStatsById[hid] = {
      level: specObj.level,
      specSource: 'save',
      stats: specObj.stats,
      effects: specObj.effects,
      uniqueImpact: specObj.uniqueImpact,
      dpsModel: specObj.dpsModel,
      activeLoadout: specObj.activeLoadout,
      skillRankMult: specObj.skillRankMult,
      exclEngCount: specObj.exclEngCount,
    };
  }

  // 6) 최종 정밀 파티 평가 (Baseline vs Optimized)
  const optimizedEval = isBoss
    ? evaluateWorldBoss6PartyCut({ members: uniqueMembers, parsedSave, heroStatsById: optimizedHeroStatsById, simContext, bossId })
    : evaluateRiftPartyCut({ members: uniqueMembers, parsedSave, heroStatsById: optimizedHeroStatsById, simContext });

  // 7) 액션 리스트 및 파티원별 6부위 전체표 생성
  const basePartyDps = isBoss
    ? Number(baselineEval?.bossMap?.[targetBossDef.id]?.effectivePartyDps ?? 0)
    : Number(baselineEval?.partySummary?.partyDpsAtRefFloor ?? 0);
  const optPartyDps = isBoss
    ? Number(optimizedEval?.bossMap?.[targetBossDef.id]?.effectivePartyDps ?? 0)
    : Number(optimizedEval?.partySummary?.partyDpsAtRefFloor ?? 0);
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

  // 어떤 파티원이 누구에게서 장비를 가져갔는지 (상호 스왑 표시용)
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
        originLabel = '현재 장착 강화·재련';
        actionType = 'upgrade';
      }

      // 이 슬롯 단일 변경 시 해당 캐릭터 개인 DPS 변화량
      let slotAsIsDeltaPct = 0;
      let slotFinalDeltaPct = 0;
      if (entry && baseHeroDps > 0) {
        const asIsEv = fe.evalLoadout({ ...baselineEquippedByHero[hid], [slot]: entry.item });
        slotAsIsDeltaPct = round(((asIsEv.dpsModel.dps120 - baseHeroDps) / baseHeroDps) * 100, 2);
        if (toItem) {
          const finalEv = fe.evalLoadout({ ...baselineEquippedByHero[hid], [slot]: toItem });
          slotFinalDeltaPct = round(((finalEv.dpsModel.dps120 - baseHeroDps) / baseHeroDps) * 100, 2);
        }
      }

      // A→B 상세 환산 핸드오프 페이로드 (변경/강화 건에 대해 즉시 생성)
      let handoffPayload = null;
      if ((itemChanged || hasWork) && toItem) {
        const baseActual = computeHeroActualStats(parsedSave, hid, { target: fastTarget });
        handoffPayload = {
          heroId: hid,
          level: prog.level,
          slot,
          equippedItem: fromItem?.conversionItem || baseActual?.conversionInput?.equipped?.[slot] || null,
          candidateItem: toItem.conversionItem || entry?.item?.conversionItem || null,
          allEquipped: baseActual?.conversionInput?.equipped || null,
          allocated: baseActual?.conversionInput?.allocated || null,
          otherModifiers: baseActual?.conversionInput?.otherModifiers || [],
          actualStats: baseActual?.displayStats || null,
          activeLoadout: prog.activeLoadout ?? null,
          sourceLabel: `파티 장비 분배 · ${hero.name} (${DIST_SLOT_NAMES[slot]} · ${originLabel})`,
        };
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
        fromItem,
        rawToItem: entry?.item || null,
        toItem,
        slotAsIsDeltaPct,
        slotFinalDeltaPct,
        recommendedReforge: isEnhanceMode ? (upg?.recommendedReforge ?? null) : null,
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
          ...slotRecord,
          heroTotalDeltaPct: heroDpsDeltaPct,
          heroContribBefore: baseC?.effectiveContribDps ?? 0,
          heroContribAfter: optC?.effectiveContribDps ?? 0,
        });
      }
    }

    byHero.push({
      heroId: hid,
      heroName: hero.name,
      role: HERO_BENCH_30[hid].role,
      aspect: hero.aspect,
      aspectName: ASPECT_NAMES[hero.aspect] ?? hero.aspect,
      level: prog.level,
      heroDpsBefore: Math.round(baseHeroDps),
      heroDpsAfter: Math.round(optHeroDps),
      heroDpsDeltaPct,
      contribBefore: baseC?.effectiveContribDps ?? 0,
      contribAfter: optC?.effectiveContribDps ?? 0,
      contribDeltaPct: (baseC?.effectiveContribDps ?? 0) > 0
        ? round((((optC?.effectiveContribDps ?? 0) - baseC.effectiveContribDps) / baseC.effectiveContribDps) * 100, 2)
        : 0,
      changedCount: heroSlots.filter(s => s.itemChanged).length,
      upgradeCount: heroSlots.filter(s => !s.itemChanged && s.hasWork).length,
      slots: heroSlots,
    });
  }

  // 액션 정렬: 실제 장비 교체 우선 → 캐릭터 기여 증가/개인 상승률 내림차순
  actions.sort((a, b) => {
    const typeScore = t => (t === 'swap' || t === 'move' || t === 'equip' ? 2 : (t === 'upgrade' ? 1 : 0));
    const td = typeScore(b.actionType) - typeScore(a.actionType);
    if (td !== 0) return td;
    const contribDiff = (b.heroContribAfter - b.heroContribBefore) - (a.heroContribAfter - a.heroContribBefore);
    if (Math.abs(contribDiff) > 100) return contribDiff;
    return b.slotFinalDeltaPct - a.slotFinalDeltaPct;
  });

  const changedSlotCount = actions.filter(a => a.itemChanged).length;
  const upgradeOnlySlotCount = actions.filter(a => !a.itemChanged && a.hasWork).length;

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

  return {
    status: 'ready',
    mode: isBoss ? 'boss' : 'rift',
    bossId: isBoss ? targetBossDef.id : null,
    optimizeMode,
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
      totalActionCount: actions.length,
      riftDiff,
      bossDiff,
    },
    actions,
    byHero,
    optimizedHeroStatsById,
    baselineEval,
    optimizedEval,
    elapsedMs,
  };
}
