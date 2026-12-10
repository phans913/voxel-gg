import { release, patchSha256, heroes, riftBossIds, worldBossSteps, worldBosses } from './obt-catalog.mjs';

export const dpsWindows = Object.freeze([30, 120]);
export const defaultDpsSort = Object.freeze({ seconds: 120, field: 'changePct', direction: 'desc' });
const textPresent = value => typeof value === 'string' && value.trim().length > 0;
const nonnegative = value => Number.isFinite(value) && value >= 0;

// 기록 생산자가 전투 시작 시 확정한 공통 조건. A/B의 장비 식별은 별도로 한다.
export function dpsContextKey(context) {
  const { encounter, heroId, level, conditionsId, targetScope, kind } = context ?? {};
  if (!encounter || context.release !== release || context.patchSha256 !== patchSha256 || !heroes.some(hero => hero.id === heroId) ||
      !Number.isInteger(level) || level < 1 || level > 99 || !textPresent(conditionsId) ||
      !textPresent(targetScope) || !['observed', 'expected'].includes(kind)) return null;
  const { content, bossId } = encounter;
  let stage;
  if (content === 'rift') {
    stage = encounter.floor;
    if (!Number.isSafeInteger(stage) || stage < 1 || (bossId !== null && !riftBossIds.includes(bossId))) return null;
  } else if (content === 'worldBoss') {
    stage = encounter.step;
    if (!Number.isInteger(stage) || stage < 0 || stage >= worldBossSteps.length ||
        !worldBosses.some(boss => boss.id === bossId)) return null;
  } else return null;
  return JSON.stringify([release, patchSha256, content, stage, bossId, heroId, level, conditionsId, targetScope, kind]);
}

function readDamage(record, contextKey, stateKey) {
  const empty = reason => ({ reason, damage: {} });
  if (!stateKey) return empty('inputRequired');
  if (!record) return empty('missingEvidence');
  if (!contextKey || record.contextKey !== contextKey || record.stateKey !== stateKey) return empty('unmatchedRecord');
  if (record.metric !== 'ownerEffectiveDamage' || record.origin !== 'battleStart' || !textPresent(record.sourceRef)) {
    return empty('missingEvidence');
  }
  const damage = {};
  if (Object.hasOwn(record, 'events')) {
    if (Object.hasOwn(record, 'totals') || !Array.isArray(record.events) || !nonnegative(record.completeThroughSeconds)) {
      return empty('invalidRecord');
    }
    const sums = { 30: 0, 120: 0 };
    for (const hit of record.events) {
      if (!nonnegative(hit?.seconds) || !nonnegative(hit.effectiveDamage)) return empty('invalidRecord');
      for (const seconds of dpsWindows) {
        if (hit.seconds <= seconds) sums[seconds] += hit.effectiveDamage;
      }
    }
    for (const seconds of dpsWindows) {
      if (record.completeThroughSeconds >= seconds) damage[seconds] = sums[seconds];
    }
  } else {
    if (!record.totals || typeof record.totals !== 'object' || Array.isArray(record.totals)) return empty('invalidRecord');
    for (const seconds of dpsWindows) {
      if (record.totals[seconds] != null) damage[seconds] = record.totals[seconds];
    }
  }
  if (!Object.values(damage).every(nonnegative) || damage[120] < damage[30]) return empty('invalidRecord');
  return { damage, reason: 'missingWindow', sourceRef: record.sourceRef };
}

function compareWindow(seconds, a, b) {
  const beforeDamage = a.damage[seconds] ?? null;
  const afterDamage = b.damage[seconds] ?? null;
  const beforeDps = beforeDamage === null ? null : beforeDamage / seconds;
  const afterDps = afterDamage === null ? null : afterDamage / seconds;
  const ready = beforeDamage !== null && afterDamage !== null;
  const deltaDamage = ready ? afterDamage - beforeDamage : null;
  const deltaDps = ready ? deltaDamage / seconds : null;
  const rate = ready && beforeDamage > 0 ? deltaDamage / beforeDamage * 100 : null;
  return {
    seconds, status: ready ? 'ready' : 'unavailable',
    beforeDamage, afterDamage, beforeDps, afterDps, deltaDamage, deltaDps,
    changePct: Number.isFinite(rate) ? rate : null,
    rateStatus: !ready ? 'unavailable' : beforeDamage === 0 ? 'zeroBaseline' : Number.isFinite(rate) ? 'ready' : 'overflow',
    beforeIssue: beforeDamage === null ? a.reason : null, afterIssue: afterDamage === null ? b.reason : null,
    beforeSourceRef: a.sourceRef ?? null, afterSourceRef: b.sourceRef ?? null,
  };
}

function rankBySustainedDps(rows) {
  const increase = row => row.windows[defaultDpsSort.seconds][defaultDpsSort.field];
  rows.sort((a, b) => {
    const x = increase(a), y = increase(b);
    if (x === y) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return y - x;
  });
  let rank = null;
  for (const [index, row] of rows.entries()) {
    const value = increase(row);
    if (value !== null && (index === 0 || value !== increase(rows[index - 1]))) rank = index + 1;
    row.rank = value === null ? null : rank;
  }
  return rows;
}

// 규격화된 한 줄의 모델 입력을 공통 기준 스펙과 연결한다.
export function maxLineStateKey(referenceKey, table, row) {
  if (!textPresent(referenceKey) || table?.itemLevel !== 99 || table.grade !== 6 ||
      row?.status !== 'eligible' || !nonnegative(row.effectiveMax) || !textPresent(row.affixId)) return null;
  return JSON.stringify([referenceKey, 'maxRoll', table.slot, 99, 6, table.enhancement, row.affixId, row.effectiveMax]);
}

export function compareEncounterDps(context, group, swap, maxLines, referenceKey = null) {
  const requested = dpsContextKey(context);
  const key = requested && requested === dpsContextKey(group?.context) ? requested : null;
  const baselineByState = new Map();
  function windowsFor(pair, record, eligibility, baseline, standardAfterKey) {
    const beforeKey = pair ? pair.before?.stateKey : referenceKey;
    const afterKey = pair ? pair.after?.stateKey : standardAfterKey;
    const matched = !pair?.before || (context?.heroId === pair.heroId && context?.level === pair.level);
    if (!baselineByState.has(baseline)) baselineByState.set(baseline, new Map());
    const cache = baselineByState.get(baseline);
    const contextKey = matched ? key : null;
    if (!cache.has(beforeKey)) cache.set(beforeKey, readDamage(baseline, key, beforeKey));
    const a = matched ? cache.get(beforeKey) : { damage: {}, reason: 'unmatchedRecord' };
    const b = eligibility === 'ineligible' || pair?.status === 'ineligible'
      ? { damage: {}, reason: 'ineligible' } : readDamage(record, contextKey, afterKey);
    return Object.fromEntries(dpsWindows.map(seconds => [seconds, compareWindow(seconds, a, b)]));
  }
  const rows = maxLines.rows.map(row => ({
    affixId: row.affixId, name: row.name, family: row.family, eligibility: row.status,
    windows: windowsFor(row.swap, group?.maxLines?.[row.affixId], row.status, group?.maxLineBefore ?? group?.before,
      maxLineStateKey(referenceKey, maxLines, row)),
  }));
  return {
    context, defaultSort: defaultDpsSort, seconds: dpsWindows,
    equipment: { windows: windowsFor(swap, group?.equipment, swap.status, group?.before) },
    maxLines: rankBySustainedDps(rows),
  };
}
