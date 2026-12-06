import { affixes, heroes } from './r110-catalog.mjs';

function affixFor(id) {
  if (!Object.hasOwn(affixes, id)) throw new RangeError('알 수 없는 r110 장비 옵션');
  return affixes[id];
}

function requireNumber(value, label) {
  if (!Number.isFinite(value)) throw new TypeError(label + '에 유한한 숫자가 필요합니다.');
  return value;
}

// 생성 가능한 일반 장비 한 줄의 범위. 어느 값을 비교에 쓸지는 호출자가 결정한다.
// 고유 각인과 인장은 별도 규칙을 사용한다.
export function equipmentLineRange({ affixId, slot, itemLevel, grade, enhancement }) {
  const affix = affixFor(affixId);
  const steps = [1, 10, 20, 30, 40, 50, 60, 70, 80, 90, 99];
  if (!steps.includes(itemLevel) ||
      !Number.isInteger(grade) || grade < 1 || grade > 8 ||
      !Number.isInteger(enhancement) || enhancement < 0 || enhancement > 15) {
    throw new RangeError('장비 레벨·등급·강화 수치를 확인하세요.');
  }
  if (!['weapon', 'helmet', 'armor', 'gloves', 'boots', 'accessory'].includes(slot)) {
    throw new RangeError('장비 부위를 확인하세요.');
  }
  if (grade === 1 || !affix.slots.includes(slot)) return null;
  let bounds;
  if (affix.family === 'attackFlat') {
    const index = steps.indexOf(itemLevel);
    const budget = 310 * 1.3 ** (index - 3);
    const weapon = Math.floor(budget * 0.8 * (index === 0 ? 0.5 : 0.7) + 0.0001);
    bounds = [0.25, 0.5].map(share => Math.max(1, Math.round(weapon * share)));
  } else {
    const tier = [30, 50, 70, 90].filter(level => level <= itemLevel).length;
    bounds = affix.baseRangePctByTier[tier];
  }
  const enhancementFactor = 1 + 0.05 * Math.floor(enhancement / 5);
  const [min, max] = bounds.map(endpoint => endpoint * enhancementFactor);
  return { min, max, unit: affix.family === 'attackFlat' ? 'points' : 'percent' };
}

// 누락된 플래그를 false로 간주하지 않는다. Combat.deal의 대상별 피해 분기.
export function classifyTarget({ isBoss, isEnemy, eliteKind }) {
  if (isBoss === true) return 'boss';
  if (isBoss !== false) return null;
  if (isEnemy === false) return 'other';
  if (isEnemy !== true || typeof eliteKind !== 'string') return null;
  return eliteKind === '' ? 'normal' : 'elite';
}

// 동일 캐릭터·동일 조건에서 이미 짝지어진 피해량 두 개의 순수 산술.
export function damageDifference(before, after) {
  requireNumber(before, '기준 피해량');
  requireNumber(after, '후보 피해량');
  if (before < 0 || after < 0) throw new RangeError('피해량은 0 이상이어야 합니다.');
  const delta = after - before;
  return { before, after, delta, changePct: before === 0 ? null : requireNumber(delta / before * 100, '피해 증감률') };
}

// 각 후보를 동일한 교체 전 능력치로부터 계산한다. amount는 실제 적용량의
// 부호 있는 증감이다. 백분율은 화면 단위, terms는 StatBlock 내부 단위다.
export function projectOptionStat({ heroId, affixId, amount, terms }) {
  const hero = heroes.find(row => row.id === heroId);
  if (!hero) throw new RangeError('캐릭터를 확인하세요.');
  const affix = affixFor(affixId);
  requireNumber(amount, '옵션 증감량');
  const term = name => requireNumber(terms?.[name], name);
  let stat = affix.stat;
  let before;
  let after;
  if (affix.family === 'aspectDamage') {
    stat = 'aspect_out';
    before = term('aspectOut');
    const applies = affixId === 'asp_dmg_all' || affixId === 'asp_dmg_' + hero.aspect;
    after = before + (applies ? amount / 100 : 0);
  } else {
    const baseWithFlat = term('baseWithFlat');
    const pct = term('pct');
    const delta = affix.family === 'attackFlat' ? amount : amount / 100;
    before = baseWithFlat * (1 + pct);
    after = affix.mode === 'pct' ? baseWithFlat * (1 + pct + delta) : (baseWithFlat + delta) * (1 + pct);
    if (stat === 'phys_atk' || stat === 'mag_atk') {
      const invested = term('investedPoints');
      if (!Number.isSafeInteger(invested) || invested < 0) throw new RangeError('투자 포인트를 확인하세요.');
      const factor = 1 + Math.floor(invested / 10) * 0.01;
      before *= factor;
      after *= factor;
    }
    if (stat === 'crit_chance' || stat === 'atk_speed') {
      const cap = stat === 'crit_chance' ? 1 : term('speedCap');
      if (cap <= 0) throw new RangeError('공격 속도 상한을 확인하세요.');
      before = Math.min(cap, before);
      after = Math.min(cap, after);
    }
  }
  requireNumber(before, '변경 전 능력치');
  requireNumber(after, '변경 후 능력치');
  return { stat, before, after, delta: after - before };
}
