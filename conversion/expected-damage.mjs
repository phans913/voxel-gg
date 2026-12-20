import { damageDifference } from './calculations.mjs';
import { uniqueValue } from './equipment-swap.mjs';
import { release, patchSha256, riftBossIds, worldBosses, worldBossSteps } from './obt-catalog.mjs';

const supportedUniques = ['u_cw_giant', 'u_glove_execute', 'u_helm_focus'];
const ratio = value => Number.isFinite(value) && value >= 0 && value <= 1;
const nonnegative = value => Number.isFinite(value) && value >= 0;
const recorded = value => typeof value === 'string' && value.trim().length > 0;
const cap = n => Math.min(1, Math.max(0, n));

// Uniform(0.95, 1.05) 구간에서 max(1, round(damage))의 연속분포 기대값.
function roundedExpectation(damage) {
  if (damage <= 0) return 1;
  const low = Math.max(1.5, damage * 0.95), high = damage * 1.05;
  if (high <= 1.5) return 1;
  // 한 정수 칸의 중점 기준 적분을 사용해 큰 피해에서 제곱 간 차감 오차를 줄인다.
  const from = Math.floor(low + 0.5), to = Math.floor(high + 0.5);
  const below = Math.max(0, 1.5 - damage * 0.95);
  if (from === to) return (below + from * (high - low)) / (0.1 * damage);
  const first = from * (from + 0.5 - low);
  const last = to * (high - (to - 0.5));
  const middle = (from + to) * (to - from - 1) / 2;
  return (below + first + middle + last) / (0.1 * damage);
}

function effectFactor(side, event) {
  let factor = 1;
  for (const effect of side.effects) {
    if (effect.kind === 'set4' && effect.id === 'set_elder') continue; // 본인 직접 타격
    if (effect.kind === 'set4' && effect.id === 'set_dune') {
      if (typeof event.duneActive !== 'boolean') return null;
      if (event.duneActive) factor *= 1.12;
      continue;
    }
    if (effect.kind !== 'unique' || !supportedUniques.includes(effect.id)) return null;
    let active;
    if (effect.id === 'u_cw_giant') continue; // 대상 피해 항에서 합산
    if (effect.id === 'u_glove_execute') {
      if (!ratio(event.targetHpFraction)) return null;
      active = event.targetHpFraction < 0.2;
    }
    if (effect.id === 'u_helm_focus') {
      if (typeof event.focusActive !== 'boolean' || typeof event.isBasic !== 'boolean') return null;
      active = event.focusActive && !event.isBasic;
    }
    if (active) {
      factor *= 1 + uniqueValue(effect.id, effect.grade, effect.awaken) / 100;
    }
  }
  return factor;
}

function expectedHit(side, level, event, gearFactor) {
  const { stats } = side;
  const { type, target, coefficient, extraBase, defense, aspectMatch, aspectResistance,
    otherMultiplier, finalOut, canCrit, forceCrit, critBonus, critMultAdd } = event;
  if (!['physical', 'magical'].includes(type) || !['normal', 'elite', 'boss'].includes(target) ||
      ![coefficient, extraBase, otherMultiplier, finalOut].every(nonnegative) || !Number.isFinite(defense) || !ratio(event.defenseIgnore) ||
      !['strong', 'weak', 'neutral'].includes(aspectMatch) || !Number.isFinite(aspectResistance) ||
      typeof canCrit !== 'boolean' || typeof forceCrit !== 'boolean' ||
      ![critBonus, critMultAdd].every(Number.isFinite)) return null;
  const attack = type === 'physical' ? stats.phys_atk : stats.mag_atk;
  const defenseBase = 100 + level * 10;
  const aspect = (1 + stats.aspect_out) * (1 - Math.min(0.5, aspectResistance)) *
    (aspectMatch === 'strong' ? 0.7 : aspectMatch === 'weak' ? 1.3 : 1);
  const giant = side.effects.find(effect => effect.id === 'u_cw_giant');
  const giantAdd = giant && target !== 'normal' ? giant.value / 100 : 0;
  const targetBonus = stats[target + '_dmg'] + giantAdd;
  const effectiveDefense = Math.max(0, defense * (1 - event.defenseIgnore));
  const base = (attack * coefficient + extraBase) * (defenseBase / (defenseBase + effectiveDefense)) *
    (1 + targetBonus) * (1 + stats.dmg_amp) * aspect * otherMultiplier * gearFactor * finalOut; // finalOut는 각인·한계돌파까지 적용한 원본 최종 배율
  const crit = canCrit ? (forceCrit ? 1 : cap(stats.crit_chance + critBonus)) : 0;
  return (1 - crit) * roundedExpectation(base) + crit * roundedExpectation(base * (stats.crit_mult + critMultAdd));
}

function sumEvents(side, level, events) {
  if (!Array.isArray(events)) return { code: 'missingHitRecord' };
  const unsupported = side.effects.filter(effect => !(effect.kind === 'unique' && supportedUniques.includes(effect.id)) &&
    !(effect.kind === 'set4' && ['set_dune', 'set_elder'].includes(effect.id)));
  if (unsupported.length) return { code: 'unsupportedEffects', effects: unsupported };
  let total = 0;
  for (const event of events) {
    if (!event || !nonnegative(event.expectedHits)) return { code: 'missingHitCount' };
    const factor = effectFactor(side, event);
    if (factor === null) return { code: 'missingEffectCondition' };
    const value = expectedHit(side, level, event, factor);
    if (!Number.isFinite(value)) return { code: 'missingHitTerms' };
    total += event.expectedHits * value;
  }
  return Number.isFinite(total) ? { total } : { code: 'invalidDamage' };
}

// 제한된 직접 타격 모형. 입력한 구간의 A·B별 적중 수/대상 분포를 교환하지 않는다.
// 이 원시 결과는 공식 캐릭터 환산이나 클리어컷을 만들지 않는다.
export function compareDirectHitRecords(swap, record) {
  if (swap?.status !== 'ready') return { status: swap?.status ?? 'inputRequired', value: null, issues: swap?.issues ?? [] };
  const encounter = record?.encounter;
  const validContent = encounter?.content === 'rift'
    ? Number.isSafeInteger(encounter.floor) && encounter.floor >= 1 && riftBossIds.includes(encounter.bossId)
    : encounter?.content === 'worldBoss' && worldBosses.some(row => row.id === encounter.bossId) &&
      Number.isInteger(encounter.step) && encounter.step >= 0 && encounter.step < worldBossSteps.length;
  if (!validContent || record.release !== release || record.patchSha256 !== patchSha256 || record.heroId !== swap.heroId ||
      record.level !== swap.level || !recorded(record.window) || !recorded(record.sourceRef) ||
      record.beforeStateKey !== swap.before.stateKey || record.afterStateKey !== swap.after.stateKey ||
      !recorded(record.commonConditions) || record.coverage !== 'ownerDirectHitsBeforeReceive') {
    return { status: 'missingEvidence', value: null, issues: [{ code: 'unmatchedRecord' }] };
  }
  const a = sumEvents(swap.before, swap.level, record.before);
  const b = sumEvents(swap.after, swap.level, record.after);
  const issues = [a, b].flatMap((result, i) => result.code ? [{ side: i === 0 ? 'A' : 'B', ...result }] : []);
  if (issues.length) return { status: 'missingEvidence', value: null, issues };
  return { status: 'ready', value: damageDifference(a.total, b.total), coverage: record.coverage,
    encounter, window: record.window, sourceRef: record.sourceRef, issues: [] };
}
