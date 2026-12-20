import { affixes } from './r110-catalog.mjs';
import { equipmentLineRange, projectOptionStat } from './calculations.mjs';
import { rebuildEquipmentSwap, slots } from './equipment-swap.mjs';
import { itemAffixes } from './r110-equipment.mjs';

// 99제 초월 한 줄. 강화 전 원래 최대 롤과 같은 강화 단계에서의 적용량을 구분한다.
export function maxLineOptions(slot, enhancement = null, reference = null) {
  if (!slots.includes(slot)) return { status: 'inputRequired', rows: [], field: 'slot' };
  if (enhancement !== null && (!Number.isInteger(enhancement) || enhancement < 0 || enhancement > 15)) {
    return { status: 'inputRequired', rows: [], field: 'enhancement' };
  }
  const rows = Object.entries(affixes).map(([affixId, affix]) => {
    const args = { affixId, slot, itemLevel: 99, grade: 6 };
    const base = equipmentLineRange({ ...args, enhancement: 0 });
    const row = { affixId, family: affix.family, name: affix.name };
    if (!base) return { ...row, status: 'ineligible', baseMax: null, effectiveMax: null };
    const effectiveMax = enhancement === null ? null : equipmentLineRange({ ...args, enhancement }).max;
    const line = { ...row, status: 'eligible', baseMax: base.max, effectiveMax, unit: base.unit };
    if (reference) {
      const terms = reference.terms?.[affix.stat];
      line.projection = { status: 'inputRequired', value: null };
      if (terms && effectiveMax !== null) {
        try {
          const value = projectOptionStat({ heroId: reference.heroId, affixId, amount: effectiveMax, terms });
          line.projection = { status: 'ready', value };
        } catch (e) {
          if (!(e instanceof TypeError || e instanceof RangeError)) throw e;
          line.projection.reason = e.message;
        }
      }
    }
    return line;
  });
  return { status: 'ready', itemLevel: 99, grade: 6, slot, enhancement, rows };
}

// 현재 99제 초월 장비에서 같은 한 줄만 바꾼다. 다른 줄과 기본·고유·세트는 그대로 입력한다.
export function projectMaxLines(input, lineIndex) {
  const item = input?.equipped?.[input.slot];
  if (!item || item.grade !== 6 || item.itemLevel !== 99 || !Array.isArray(item.lines) ||
      !Number.isInteger(lineIndex) || lineIndex < 0 || lineIndex >= item.lines.length) {
    return { status: 'inputRequired', rows: [], field: '99제 초월 장비와 교체할 줄' };
  }
  const table = maxLineOptions(input.slot, item.enhancement);
  const otherLines = item.lines.filter((_, i) => i !== lineIndex);
  const rows = table.rows.map(row => {
    if (row.status === 'ineligible') return row;
    const group = itemAffixes[row.affixId].group;
    if (otherLines.some(line => line?.affixId === row.affixId || (group && itemAffixes[line?.affixId]?.group === group))) {
      return { ...row, status: 'ineligible', reason: 'existingLine' };
    }
    const lines = item.lines.map((line, i) => i === lineIndex
      ? { affixId: row.affixId, amountKind: 'roll', amount: row.baseMax } : line);
    const swap = rebuildEquipmentSwap({ ...input, candidate: { ...item, lines } });
    return { ...row, swap };
  });
  return { ...table, rows };
}
