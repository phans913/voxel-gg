import { release, gameVersion, packSha256, patchSha256, heroes, worldBosses, worldBossSteps, riftBossIds, affixes } from './obt-catalog.mjs';
import { maxLineOptions, projectMaxLines } from './max-lines.mjs';
import { investmentSnapshot, rebuildEquipmentSwap } from './equipment-swap.mjs';
import { compareDirectHitRecords } from './expected-damage.mjs';
import { compareEncounterDps, defaultDpsSort, dpsWindows } from './dps-windows.mjs';

export { release, gameVersion, packSha256, patchSha256, heroes, worldBosses, worldBossSteps, riftBosses, riftBossIds, affixes } from './obt-catalog.mjs';
export { classifyTarget, damageDifference, equipmentLineRange, projectOptionStat } from './calculations.mjs';
export { baseItems, heroBases, itemAffixes, sets, uniqueEffects, sealBonuses } from './obt-equipment.mjs';
export { baseFields, slots, uniqueValue, investmentSnapshot } from './equipment-swap.mjs';
export { maxLineOptions, projectMaxLines, rebuildEquipmentSwap, compareDirectHitRecords };
export { compareEncounterDps, defaultDpsSort, dpsWindows, dpsContextKey, maxLineStateKey } from './dps-windows.mjs';

export const schemaVersion = 3;
export const screens = {
  riftCut: '균열 환산컷',
  bossCut: '보스 환산컷',
  character: '캐릭터 환산',
};
export const families = {
  attackPct: '공격력 %',
  attackFlat: '고정 공격력',
  aspectDamage: '특성 피해 %',
  attackSpeed: '공격 속도 %',
  critChance: '치명타 확률 %',
  critDamage: '치명타 피해 %',
  bossDamage: '보스 대상 피해 %',
  eliteDamage: '엘리트 대상 피해 %',
};

// 성장 메뉴에 표시된 단위 그대로 받는다. 세부 조건은 해당 계산에만 요청한다.
export const statFields = {
  physicalAttack: { label: '물리 공격력', unit: 'points' },
  magicalAttack: { label: '마법 공격력', unit: 'points' },
  aspectDamagePct: { label: '본인 특성 피해 증가', unit: 'percent' },
  attackSpeed: { label: '공격 속도', unit: 'perSecond' },
  attackSpeedCap: { label: '공격 속도 상한', unit: 'perSecond' },
  critChancePct: { label: '치명타 확률', unit: 'percent', max: 100 },
  critDamagePct: { label: '치명타 피해', unit: 'percent' },
  bossDamagePct: { label: '보스 대상 피해', unit: 'percent' },
  eliteDamagePct: { label: '엘리트 대상 피해', unit: 'percent' },
  normalDamagePct: { label: '일반 몬스터 대상 피해', unit: 'percent' },
};

// 각 결정은 승인 시 이 모듈과 결정기록.md를 함께 갱신한다.
export const decisions = Object.freeze({
  comparisonAmount: 'maxRoll99TranscendentSameSlot',
  equipmentComparison: 'actualWholeItemReplacement',
  damageScope: 'ownerEffectiveDamageFromBattleStart',
  dpsWindows,
  defaultDpsSort,
  referenceUnit: null,
  riftCutMethod: null,
  bossCutMethod: null,
});

function numberFromForm(raw, field, issues, { min, max, integer } = {}) {
  if (raw == null || (typeof raw === 'string' && raw.trim() === '')) return null;
  const decimal = typeof raw === 'string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw.trim());
  const value = decimal ? Number(raw) : raw;
  if (!Number.isFinite(value) || (min != null && value < min) || (max != null && value > max) ||
      (integer && !Number.isSafeInteger(value))) {
    issues.push({ field, code: 'invalidNumber' });
    return null;
  }
  return value;
}

function choice(raw, field, ids, issues) {
  if (raw == null || raw === '') return null;
  if (ids.includes(raw)) return raw;
  issues.push({ field, code: 'unknownChoice' });
  return null;
}

function readSpec(draft, issues) {
  const heroId = choice(draft.heroId, 'heroId', heroes.map(hero => hero.id), issues);
  const level = numberFromForm(draft.level, 'level', issues, { min: 1, max: 99, integer: true });
  const stats = {};
  for (const [key, field] of Object.entries(statFields)) {
    // 버프·패시브의 음수 보정도 기록할 수 있다.
    const min = ['points', 'perSecond'].includes(field.unit) || key === 'critChancePct' ? 0 : undefined;
    stats[key] = numberFromForm(draft.stats?.[key], 'stats.' + key, issues, { min, max: field.max });
  }
  if (stats.attackSpeed !== null && stats.attackSpeedCap !== null && stats.attackSpeed > stats.attackSpeedCap) {
    issues.push({ field: 'stats.attackSpeed', code: 'aboveSpeedCap' });
  }
  return { heroId, level, stats };
}

function readLines(raw, issues) {
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    issues.push({ field: 'optionLines', code: 'expectedArray' });
    return [];
  }
  return raw.map((line, index) => {
    const field = 'optionLines.' + index;
    const affixId = choice(line?.affixId, field + '.affixId', Object.keys(affixes), issues);
    const role = choice(line?.role, field + '.role', ['equipped', 'candidate'], issues);
    const amount = numberFromForm(line?.amount, field + '.amount', issues, { min: 0 });
    const slot = choice(line?.slot, field + '.slot', ['weapon', 'helmet', 'armor', 'gloves', 'boots', 'accessory'], issues);
    if (affixId && slot && !affixes[affixId].slots.includes(slot)) {
      issues.push({ field: field + '.slot', code: 'ineligibleSlot' });
    }
    return { role, affixId, amount, slot };
  });
}

function readEncounter(content, draft, issues) {
  if (content === 'rift') {
    return {
      content,
      floor: numberFromForm(draft.floor, 'floor', issues, { min: 1, integer: true }),
      bossId: choice(draft.bossId, 'bossId', riftBossIds, issues),
    };
  }
  if (content === 'worldBoss') {
    return {
      content,
      bossId: choice(draft.bossId, 'bossId', worldBosses.map(boss => boss.id), issues),
      step: numberFromForm(draft.step, 'step', issues, { min: 0, max: worldBossSteps.length - 1, integer: true }),
    };
  }
  return null;
}

function pending(decisionIds, evidenceNeeded) {
  return {
    status: 'pending',
    value: null,
    pendingDecisions: decisionIds.filter(id => decisions[id] === null),
    evidenceNeeded,
  };
}

// 정상 입력도 결정·근거 없이 산출값으로 승격하지 않는다.
export function getScreen(screenId, draft = {}) {
  if (!Object.hasOwn(screens, screenId)) throw new RangeError('알 수 없는 스펙 환산 화면');
  const issues = [];
  const content = screenId === 'character'
    ? choice(draft.content, 'content', ['rift', 'worldBoss'], issues)
    : screenId === 'riftCut' ? 'rift' : 'worldBoss';
  const encounter = readEncounter(content, draft, issues);
  const encounterValid = !issues.some(i => ['floor','bossId','step','content'].includes(i.field));
  const result = { schemaVersion, release, gameVersion, packSha256, patchSha256, screenId, title: screens[screenId], encounter, issues };
  if (screenId === 'character') {
    result.spec = readSpec(draft, issues);
    result.optionLines = readLines(draft.optionLines, issues);
    const input = { ...draft.swap, heroId: result.spec.heroId, level: result.spec.level };
    result.maxLines = draft.maxLineIndex != null ? projectMaxLines(input, draft.maxLineIndex)
      : maxLineOptions(draft.maxLineSlot ?? input.slot, draft.maxLineEnhancement ?? null,
        draft.maxLineTerms ? { heroId: result.spec.heroId, terms: draft.maxLineTerms } : null);
    result.swap = rebuildEquipmentSwap(input);
    if (draft.investment) result.investment = investmentSnapshot({ ...draft.investment, heroId: result.spec.heroId, level: result.spec.level });
    result.directHits = {};
    result.comparison = { seconds: dpsWindows, defaultSort: defaultDpsSort, byContent: {} };
    for (const contentId of ['rift', 'worldBoss']) {
      const record = draft.hitRecords?.[contentId];
      const e = record?.encounter;
      const matchesChoice = contentId !== content || (encounterValid && e?.bossId === encounter?.bossId &&
        (contentId === 'rift' ? e?.floor === encounter?.floor : e?.step === encounter?.step));
      result.directHits[contentId] = matchesChoice && e?.content === contentId
        ? compareDirectHitRecords(result.swap, record) : { status: 'missingEvidence', value: null };
      const group = draft.effectiveDamage?.[contentId];
      const target = contentId === content
        ? (encounterValid ? encounter : null)
        : readEncounter(contentId, group?.context?.encounter ?? {}, issues);
      const context = { ...group?.context, encounter: target, heroId: result.spec.heroId, level: result.spec.level, release, patchSha256 };
      result.comparison.byContent[contentId] = compareEncounterDps(context, group, result.swap, result.maxLines,
        draft.maxLineReferenceKey);
    }
    result.conversion = pending(['damageScope', 'referenceUnit'], ['matchedReference']);
  } else {
    const method = screenId === 'riftCut' ? 'riftCutMethod' : 'bossCutMethod';
    result.cut = pending(['damageScope', 'referenceUnit', method], ['compatibleClearEvidence']);
  }
  return result;
}
