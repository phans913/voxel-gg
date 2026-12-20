/**
 * Voxel.GG v2 — No-JSON Visual Spec Conversion Workbench
 * Directly powers the official 8-module OBT spec conversion engine (`./spec-conversion.mjs` etc.)
 * Replaces legacy raw JSON textareas for engravings & seals with visual chip builders,
 * provides live A→B delta dashboard + 1-click Alice weapon swap preset.
 */

import {
  affixes, families, getScreen, heroes, release, riftBosses, screens,
  statFields, worldBosses, worldBossSteps, investmentSnapshot, sealBonuses,
} from './spec-conversion.mjs';
import { baseItems, exclusiveWeapons, itemAffixes, sets, uniqueEffects } from './obt-equipment.mjs';
import { windowTable } from './window-table.js';
import {
  compareEquipmentSwapDps,
  optimizeStatAllocationDirect,
  TR_CONSTANTS,
  TR_TIERS,
  TR_META,
  evaluateTrTiers,
  buildTrModifiers,
} from './save-sync-engine.mjs';
import { saveStore, APPDATA_HINT_PATH, loadSaveEngine, loadPartyConversionEngine } from '../app/save-store.js';
import { loadAlloutBundle } from '../app/data-adapter.js';
import { openSaveModal } from '../app/overlays/save-modal.js';
import {
  SLOT_LABELS, esc, aspectTag, rolePill, coaxialBarHtml,
  fmtDps, fmtPct, fmtSignedPct, fmtSec, fmtMinSec, fmtMult, fmtInt,
} from '../app/format.js';

const form = document.querySelector('#conversion-form');
const fields = form.elements;
const modeLinks = [...document.querySelectorAll('.conversion-tabs a')];
const screenIds = { rift: 'riftCut', boss: 'bossCut', character: 'character' };
const statUnits = { points: '', percent: '%', perSecond: '회/초' };
const slotNames = { weapon: '무기', helmet: '투구', armor: '갑옷', gloves: '장갑', boots: '신발', accessory: '장신구' };
const gradeChoices = ['일반', '희귀', '영웅', '전설', '불멸', '초월', '신화', '신화(改)'].map((label, i) => [String(i + 1), label]);
const itemLevels = [1, 10, 20, 30, 40, 50, 60, 70, 80, 90, 99].map(n => [String(n), `Lv.${n}`]);
const enhancements = Array.from({ length: 16 }, (_, n) => [String(n), '+' + n]);
const sealNames = {
  wb_vargon: '바르곤 인장',
  wb_zephyr: '제피르 인장',
  wb_aurel: '아우렐 인장',
  wb_valkar: '발카르 인장',
  wb_pyrion: '피리온 인장',
};

const numFmt = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 4 });
const pctFmt = new Intl.NumberFormat('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

let mode = 'account';
let context = null;
let selectedAccountHeroId = null;
let accountUpgradeSlot = 'all';
let accountAnalysisTarget = 'rift'; // 'rift' (대균열: 범위·일반·엘리트 포함) | 'boss' (단일 보스)
let accountArmorObjective = 'dps'; // 'dps' | 'deme'
let accountArmorPlanKey = 'top0'; // 'zero' | 'top0' | 'top1' | 'top2'
let primaryEffMode = 'invest'; // 'invest' (+10pt 스탯 투자) | 'equip' (99제 +15강 1줄 장비 옵션)
let trEffFilter = 'open'; // 'open' (현재 해금 단계) | 'all' (전체 16종)
let accountRescueState = null;
let charDpsTarget = 'boss';

const UNIQUE_GRADE_LABELS = {
  1: '일반', 2: '희귀', 3: '영웅', 4: '전설',
  5: '불멸', 6: '초월', 7: '신화', 8: '신화(改)',
};
const UNIQUE_CAT_LABELS = {
  dps: '화력',
  amp: '파티 딜증',
  sustain: '생존',
  utility: '유틸',
};

const SWAP_ISSUE_MESSAGES = {
  unknownBase: '장비 종류를 선택해 주세요.',
  ineligibleSlot: '선택한 부위와 맞지 않는 장비 또는 옵션입니다.',
  ineligibleWeapon: '선택한 캐릭터가 장착할 수 없는 전용 무기입니다.',
  invalidGrade: '장비 등급이 올바르지 않습니다 (전용 무기는 전설 4등급 이상).',
  ineligibleLevel: '장비 장착 레벨이 캐릭터 레벨보다 높거나 미지정입니다.',
  invalidEnhancement: '강화 단계는 +0 ~ +15 범위여야 합니다.',
  incompleteOrInvalidLines: '일반 옵션 줄 수가 장비 등급 규격과 다릅니다 (전설 2~4 · 불멸 3~5 · 초월 4~6 · 신화 6 · 신화(改) 7줄).',
  unknownAffix: '비어 있는 일반 옵션 종류를 선택하거나 줄을 삭제해 주세요.',
  invalidAmount: '일반 옵션 수치가 해당 장비 레벨 허용 범위를 벗어났습니다.',
  duplicateLine: '같은 계열의 일반 옵션이 중복되었습니다.',
  invalidSet: '세트 옵션은 방어구·장신구 3등급 이상에서만 장착 가능합니다.',
  ineligibleUnique: '본체 고유 효과는 4등급 이상 호환 장비에만 장착할 수 있습니다.',
  invalidEngravings: '추가 각인 개수가 무기 등급 한도를 초과했습니다 (4~7등급 최대 1개 · 8등급 신화改 최대 2개).',
  invalidEngraving: '각인 옵션이 본체/기존 각인과 중복되거나 해당 캐릭터 전용 무기 각인이 아닙니다.',
  engravingGrowthRequired: '각인 각성·증폭 항목이 올바르지 않습니다.',
  invalidAmplification: '각인 증폭 옵션 수치가 해당 각인 등급의 허용 범위를 벗어났습니다.',
  invalidSeals: '인장은 방어구·장신구 전용이며 8등급 최대 2개·그 외 최대 1개까지 부착할 수 있습니다.',
  invalidSeal: '인장 종류 또는 단계(1~8단계)가 올바르지 않습니다.',
  missingOrInvalid: '필수 입력값이 비어 있거나 숫자가 아닙니다.',
};

function formatSwapIssuesKo(issues) {
  const seen = new Set();
  const out = [];
  for (const iss of Array.isArray(issues) ? issues : []) {
    const code = iss?.code || '';
    const field = String(iss?.field || '');
    const sidePrefix = field.startsWith('candidate')
      ? '[교체 후보 B] '
      : (field.startsWith('equipped') || field.startsWith('equipment.') ? '[장비 A/B] ' : '');
    const msg = `${sidePrefix}${SWAP_ISSUE_MESSAGES[code] || `${field || '입력'} (${code || '오류'})`}`;
    if (!seen.has(msg)) {
      seen.add(msg);
      out.push(msg);
    }
  }
  return out;
}

function fmtUniqueGradeAwaken(d) {
  if (!d) return '';
  const gLbl = UNIQUE_GRADE_LABELS[d.grade] || (d.grade ? `${d.grade}등급` : '');
  if (d.source === 'engraving') return `${gLbl} ${Number(d.awaken ?? 0)}각`.trim();
  return gLbl;
}

function renderUniqueImpactBadgeHtml(d) {
  if (!d) return '';
  if (!d.active) {
    const reason = d.inactiveReason || '미발동';
    return `<span class="wu-pill is-warn">${esc(reason)} (0%)</span>`;
  }
  const d120 = Number(d.delta120Pct ?? 0);
  const pAmp = Number(d.partyAmp120Pct ?? 0);
  if (d.category === 'amp') {
    const pills = [`<span class="wu-pill is-amp">파티 딜증 +${pAmp.toFixed(1)}%</span>`];
    if (Math.abs(d120) >= 0.05) {
      pills.push(`<span class="wu-pill ${d120 > 0 ? 'is-dps' : 'is-neg'}">본체 ${fmtSignedPct(d120, 1)}</span>`);
    }
    return pills.join('');
  }
  if (d.category === 'sustain' || d.category === 'utility') {
    const catCls = d.category === 'sustain' ? 'is-sustain' : 'is-util';
    const catLbl = UNIQUE_CAT_LABELS[d.category] || d.category;
    const pills = [`<span class="wu-pill ${catCls}">${esc(catLbl)}</span>`];
    if (Math.abs(d120) >= 0.05) {
      pills.push(`<span class="wu-pill ${d120 > 0 ? 'is-dps' : 'is-neg'}">${fmtSignedPct(d120, 1)}</span>`);
    } else {
      pills.push(`<span class="wu-pill">DPS +0%</span>`);
    }
    return pills.join('');
  }
  const cls = d120 > 0.005 ? 'is-dps' : (d120 < -0.005 ? 'is-neg' : '');
  return `<span class="wu-pill ${cls}">120초 ${fmtSignedPct(d120, 2)}</span>`;
}

function renderUniqueDetailItemHtml(d) {
  const srcLabel = d.source === 'engraving' ? '각인' : '본체';
  const kindSuffix = d.kind === 'common' ? ' · 범용' : '';
  const gradeStr = fmtUniqueGradeAwaken(d);
  const d30 = Number(d.delta30Pct ?? 0);
  const d120 = Number(d.delta120Pct ?? 0);
  const show30Sub = d.active && d.category === 'dps' && Math.abs(d30 - d120) >= 0.25;
  return `
    <div class="unique-detail-item ${d.active ? '' : 'is-inactive'}">
      <div class="unique-detail-top">
        <span class="unique-detail-name">
          <span>${esc(d.name || d.id)}</span>
          <span class="wu-pill is-src">${esc(srcLabel)}${esc(kindSuffix)}</span>
          ${gradeStr ? `<span class="unique-detail-meta">${esc(gradeStr)}</span>` : ''}
        </span>
        <span class="wu-pill-row">
          ${renderUniqueImpactBadgeHtml(d)}
          ${show30Sub ? `<span class="wu-pill" title="30초 단기 기여">30초 ${fmtSignedPct(d30, 1)}</span>` : ''}
        </span>
      </div>
      ${d.note ? `<div class="unique-detail-note">${esc(d.note)}</div>` : ''}
    </div>`;
}

function renderUniqueComparisonBlockHtml(uniqueImpact, targetType, activeLoadout) {
  if (!uniqueImpact) return '';
  const beforeList = Array.isArray(uniqueImpact.beforeDetails) ? uniqueImpact.beforeDetails : [];
  const afterList = Array.isArray(uniqueImpact.afterDetails) ? uniqueImpact.afterDetails : [];
  const d120 = Number(uniqueImpact.deltaUnique120Pct ?? 0);
  const d30 = Number(uniqueImpact.deltaUnique30Pct ?? 0);
  const dCls = d120 > 0.005 ? 'is-dps' : (d120 < -0.005 ? 'is-neg' : '');
  const hasLoadout = Array.isArray(activeLoadout) && activeLoadout.length > 0;
  const targetLbl = targetType === 'rift' ? '대균열 기준' : '단일 보스 기준';

  const renderSide = (title, mult120, list, isCand) => `
    <div class="unique-side-col ${isCand ? 'is-candidate' : ''}">
      <div class="unique-side-head">
        <strong>${esc(title)}</strong>
        <span class="num">고유 배율 <strong>${Number(mult120 ?? 1).toFixed(3)}×</strong></span>
      </div>
      ${list.length
        ? list.map(renderUniqueDetailItemHtml).join('')
        : `<div style="font-size:11.5px;color:var(--ink-muted)">적용된 무기 고유 옵션 없음 (×1.000)</div>`}
    </div>`;

  return `
    <section class="unique-impact-box" id="unique-impact-breakdown" aria-label="무기 고유 옵션 및 각인 기여 분해">
      <div class="unique-impact-head">
        <span class="unique-impact-title">
          <span>무기 고유 옵션 · 각인 효과 기여</span>
          <span class="wu-pill ${dCls}">120초 Δ ${fmtSignedPct(d120, 2)}</span>
          ${Math.abs(d30 - d120) >= 0.05 ? `<span class="wu-pill">30초 ${fmtSignedPct(d30, 2)}</span>` : ''}
        </span>
        <span class="wu-pill-row">
          <span class="wu-pill is-src">${esc(targetLbl)}</span>
          <span class="wu-pill is-src">${hasLoadout ? '장착 4스킬 검증' : '연결 스킬 장착 가정'}</span>
        </span>
      </div>
      <div class="unique-impact-cols">
        ${renderSide('현재 장착 A', uniqueImpact.beforeMult120, beforeList, false)}
        ${renderSide('교체 후보 B', uniqueImpact.afterMult120, afterList, true)}
      </div>
    </section>`;
}

function renderCompactUniquePillHtml(d, includeKindPrefix = true) {
  if (!d) return '';
  const prefix = includeKindPrefix
    ? (d.kind === 'common' ? '범용' : (d.source === 'engraving' ? '각인' : '전무'))
    : (d.source === 'engraving' ? '각인' : '본체');
  const titleText = `${d.name} (${prefix}${d.grade ? ` · ${fmtUniqueGradeAwaken(d)}` : ''})${d.note ? ` — ${d.note}` : ''}`;
  if (!d.active) {
    const shortReason = d.inactiveReason === '연결 스킬 미장착' ? '미장착 0%' : '미발동 0%';
    return `<span class="wu-pill is-warn" title="${esc(titleText)}">${esc(prefix)} · ${esc(d.name)} (${shortReason})</span>`;
  }
  const d120 = Number(d.delta120Pct ?? 0);
  const pAmp = Number(d.partyAmp120Pct ?? 0);
  if (d.category === 'amp') {
    return `<span class="wu-pill is-amp" title="${esc(titleText)}">${esc(prefix)} · ${esc(d.name)} 파티 +${pAmp.toFixed(1)}%</span>`;
  }
  if (d.category === 'sustain' || d.category === 'utility') {
    const cls = d.category === 'sustain' ? 'is-sustain' : 'is-util';
    const catLbl = UNIQUE_CAT_LABELS[d.category] || d.category;
    return `<span class="wu-pill ${cls}" title="${esc(titleText)}">${esc(prefix)} · ${esc(d.name)} (${esc(catLbl)})</span>`;
  }
  const cls = d120 > 0.05 ? 'is-dps' : (d120 < -0.05 ? 'is-neg' : '');
  return `<span class="wu-pill ${cls}" title="${esc(titleText)}">${esc(prefix)} · ${esc(d.name)} ${fmtSignedPct(d120, 1)}</span>`;
}

function renderUpgradeUniqueBadgesHtml(slot, uniqueImpact, item) {
  const d120 = uniqueImpact ? Number(uniqueImpact.deltaUnique120Pct ?? 0) : 0;
  const afterDetails = Array.isArray(uniqueImpact?.afterDetails) ? uniqueImpact.afterDetails : [];
  if (slot !== 'weapon' && Math.abs(d120) < 0.05) return '';
  const pills = [];
  if (uniqueImpact && (slot === 'weapon' || Math.abs(d120) >= 0.05)) {
    const dCls = d120 > 0.05 ? 'is-dps' : (d120 < -0.05 ? 'is-neg' : '');
    const bMult = Number(uniqueImpact.beforeMult120 ?? 1).toFixed(3);
    const aMult = Number(uniqueImpact.afterMult120 ?? 1).toFixed(3);
    pills.push(`<span class="wu-pill ${dCls}" title="무기 고유 옵션 순수 배율 변화: ${bMult}× → ${aMult}×">고유 Δ ${fmtSignedPct(d120, 1)}</span>`);
  }
  if (slot === 'weapon') {
    for (const d of afterDetails) {
      pills.push(renderCompactUniquePillHtml(d, true));
    }
    if (!afterDetails.length && item?.uniqueId) {
      const uName = uniqueEffects[item.uniqueId]?.name || item.uniqueId;
      pills.push(`<span class="wu-pill is-src">${esc(uName)}</span>`);
    }
  }
  if (!pills.length) return '';
  return `<div class="wu-pill-row" style="margin-top:4px">${pills.join('')}</div>`;
}

function renderEquippedWeaponUniquesHtml(actual) {
  const details = actual?.uniqueImpact?.details || actual?.dpsModel?.uniqueImpact?.details || [];
  if (!details.length) return '';
  return `<div class="wu-pill-row" style="margin-top:4px">${details.map(d => renderCompactUniquePillHtml(d, false)).join('')}</div>`;
}

// Visual state for engravings & seals (no raw JSON textareas!)
const visualExtras = {
  equipped: { engravings: [], seals: [] },
  candidate: { engravings: [], seals: [] },
};

const itemControls = {};

function el(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function addChoices(sel, entries) {
  for (const [k, v] of entries) sel.add(new Option(v, k));
}

function numeric(v) {
  return v === '' || v == null ? null : Number(v);
}

// Initialize dropdowns
addChoices(fields.character, [...heroes].sort((a, b) => a.name.localeCompare(b.name, 'ko')).map(h => [h.id, h.name]));
addChoices(fields.boss, worldBosses.map(b => [b.id, b.name]));
addChoices(fields.step, worldBossSteps.map((s, i) => [String(i), s]));
addChoices(fields.riftBoss, riftBosses.map(b => [b.id, b.name]));
addChoices(fields.gearSlot, Object.entries(slotNames));
addChoices(fields.enhancement, enhancements);
fields.gearSlot.value = 'weapon';
fields.enhancement.value = '0';

// Current stats fields
for (const [id, stat] of Object.entries(statFields)) {
  const label = el('label');
  label.className = 'field';
  const unit = statUnits[stat.unit];
  label.append(el('span', stat.label + (unit ? ` (${unit})` : '')));
  const input = el('input');
  input.type = 'number';
  input.step = 'any';
  input.inputMode = 'decimal';
  input.name = 'stat-' + id;
  if (stat.max !== undefined) input.max = String(stat.max);
  label.append(input);
  document.getElementById('current-stats').append(label);
}

// Stat allocation investment panel
const investNames = { strength: '힘', intelligence: '지능', agility: '민첩', vitality: '체력', luck: '행운', intuition: '직감' };
const investHost = document.getElementById('invest-inputs');
for (const [id, name] of Object.entries(investNames)) {
  const label = el('label');
  label.className = 'field';
  label.append(el('span', `${name} 투자`));
  const input = el('input');
  input.type = 'number';
  input.min = '0';
  input.max = '200';
  input.step = '1';
  input.name = 'alloc-' + id;
  input.value = '0';
  label.append(input);
  investHost.append(label);
}

// Transcendence (초월) 4-tier 16-stat allocation panel
const trInputsHost = document.getElementById('tr-inputs');
if (trInputsHost) {
  TR_TIERS.forEach((keys, tierIdx) => {
    const group = el('div');
    group.className = 'tr-tier-group';
    const head = el('div');
    head.className = 'tr-tier-group-head';
    head.innerHTML = `<strong>${tierIdx + 1}단계</strong><span data-tr-tier-meta="${tierIdx}" style="font-size:11px;color:var(--ink-muted)">${tierIdx === 0 ? '기본 해금' : `${tierIdx}단계 ${TR_CONSTANTS.GATE}pt 필요`}</span>`;
    const grid = el('div');
    grid.className = 'conv-fields';
    for (const key of keys) {
      const meta = TR_META[key];
      const label = el('label');
      label.className = 'field';
      label.title = `${meta.name} (${meta.effect} · 최대 ${TR_CONSTANTS.STAT_CAP}pt)`;
      label.append(el('span', `${meta.name} (${meta.perPtText})`));
      const input = el('input');
      input.type = 'number';
      input.min = '0';
      input.max = String(TR_CONSTANTS.STAT_CAP);
      input.step = '1';
      input.value = '0';
      input.inputMode = 'numeric';
      input.name = 'tr-' + key;
      label.append(input);
      grid.append(label);
    }
    group.append(head, grid);
    trInputsHost.append(group);
  });
}

function readTrAllocFromForm() {
  const out = {};
  for (const key of Object.keys(TR_META)) {
    const v = Math.max(0, Math.min(TR_CONSTANTS.STAT_CAP, Math.trunc(numeric(fields.namedItem('tr-' + key)?.value) ?? 0)));
    if (v > 0) out[key] = v;
  }
  return out;
}

function setTrFormValues(trLevel, trAlloc = {}) {
  if (fields.trLevel) fields.trLevel.value = String(Math.max(0, Math.min(TR_CONSTANTS.MAX_LEVEL, Math.trunc(Number(trLevel ?? 0)))));
  for (const key of Object.keys(TR_META)) {
    const inp = fields.namedItem('tr-' + key);
    if (inp) inp.value = String(Math.max(0, Math.min(TR_CONSTANTS.STAT_CAP, Math.trunc(Number(trAlloc?.[key] ?? 0)))));
  }
}

function getCurrentTrState() {
  const lv = numeric(fields.level?.value) ?? 99;
  const isLv99 = lv >= 99;
  const trLevel = isLv99
    ? Math.max(0, Math.min(TR_CONSTANTS.MAX_LEVEL, Math.trunc(numeric(fields.trLevel?.value) ?? 0)))
    : 0;
  const trAlloc = isLv99 ? readTrAllocFromForm() : {};
  const tierInfo = evaluateTrTiers(trAlloc);
  const trMods = isLv99 && trLevel > 0 ? buildTrModifiers(trAlloc, trLevel, { enforceGate: false }) : [];
  return { isLv99, trLevel, trAlloc, tierInfo, trMods };
}

function updateTrFormStatus() {
  const { isLv99, trLevel, tierInfo } = getCurrentTrState();
  if (fields.trLevel) fields.trLevel.disabled = !isLv99;
  const badge = document.getElementById('tr-summary-badge');
  const statusEl = document.getElementById('tr-gate-status');
  if (badge) {
    if (!isLv99) {
      badge.textContent = 'Lv.99 미만 (미개방)';
      badge.style.color = 'var(--ink-muted)';
    } else {
      const remain = trLevel - tierInfo.spent;
      badge.textContent = `초월 Lv.${trLevel} · ${tierInfo.spent}/${trLevel}pt${remain > 0 ? ` (미투자 +${remain}pt)` : (remain < 0 ? ` (${Math.abs(remain)}pt 초과)` : '')}`;
      badge.style.color = remain < 0 ? 'var(--accent-warning)' : 'var(--accent-crystal)';
    }
  }
  if (statusEl) {
    if (!isLv99) {
      statusEl.textContent = '캐릭터 레벨이 99일 때만 초월 레벨과 초월 스탯이 적용됩니다.';
    } else if (tierInfo.spent > trLevel) {
      statusEl.textContent = `투자 합(${tierInfo.spent}pt)이 초월 레벨(${trLevel})보다 많습니다. 초월 레벨을 올리거나 포인트를 조정해 주세요.`;
    } else {
      statusEl.textContent = `단계별 투자: ${tierInfo.tierSums.map((s, i) => `${i + 1}단계 ${s}pt`).join(' · ')} (단계당 ${TR_CONSTANTS.GATE}pt로 다음 단계 해금)`;
    }
  }
  TR_TIERS.forEach((_, tierIdx) => {
    const metaEl = document.querySelector(`[data-tr-tier-meta="${tierIdx}"]`);
    if (!metaEl) return;
    const sum = tierInfo.tierSums[tierIdx];
    const open = isLv99 && tierInfo.tiersOpen[tierIdx];
    if (tierIdx === 0) {
      metaEl.textContent = `${sum}pt 투자 · 다음 단계 ${Math.min(sum, TR_CONSTANTS.GATE)}/${TR_CONSTANTS.GATE}`;
      metaEl.style.color = sum >= TR_CONSTANTS.GATE ? 'var(--accent-positive)' : 'var(--ink-muted)';
    } else {
      metaEl.textContent = open
        ? `해금됨 · ${sum}pt 투자`
        : `잠김 (${tierIdx}단계 ${tierInfo.tierSums[tierIdx - 1]}/${TR_CONSTANTS.GATE}pt)`;
      metaEl.style.color = open ? 'var(--accent-positive)' : 'var(--accent-warning)';
    }
  });
}

document.getElementById('tr-reset-inputs')?.addEventListener('click', () => {
  setTrFormValues(numeric(fields.trLevel?.value) ?? 0, {});
  updateTrFormStatus();
  render();
});

function replaceChoices(control, choices) {
  const saved = control.value;
  const first = control.options[0];
  control.replaceChildren(first);
  addChoices(control, choices);
  if ([...control.options].some(o => o.value === saved)) control.value = saved;
}

function getEligibleEngravings() {
  const heroId = fields.character.value;
  const heroBase = exclusiveWeapons[heroId];
  return Object.entries(uniqueEffects)
    .filter(([, u]) => Boolean(u.base) && (!heroBase || u.base === heroBase))
    .map(([id, u]) => [id, u.name]);
}

function getMaxEngravingSlots(role) {
  if (fields.gearSlot.value !== 'weapon') return 0;
  const grade = numeric(itemControls[role]?.grade?.value) ?? 0;
  return grade >= 8 ? 2 : (grade >= 4 ? 1 : 0);
}

function getMaxSealSlots(role) {
  if (fields.gearSlot.value === 'weapon') return 0;
  const grade = numeric(itemControls[role]?.grade?.value) ?? 0;
  return grade >= 8 ? 2 : 1;
}

function normalizeEngravingEntry(e) {
  const amp = e?.amplification && e.amplification.affixId && Number.isFinite(Number(e.amplification.amount))
    ? {
        affixId: e.amplification.affixId,
        amount: Number(e.amplification.amount),
        amountKind: e.amplification.amountKind || 'effective',
      }
    : null;
  return {
    id: e?.id || '',
    grade: Math.max(5, Math.min(7, Math.trunc(Number(e?.grade ?? 7)) || 7)),
    awaken: Math.max(0, Math.min(5, Math.trunc(Number(e?.awaken ?? 0)) || 0)),
    amplification: amp,
  };
}

function normalizeSealEntry(s) {
  const rawStep = Number.isInteger(Number(s?.step))
    ? Number(s.step)
    : (Number.isFinite(Number(s?.tier)) ? Number(s.tier) - 1 : 0);
  const step = Math.max(0, Math.min(7, Math.trunc(rawStep)));
  return {
    id: s?.id || '',
    step,
    line: s?.line ?? null,
  };
}

function renderChipBuilders(role) {
  const slot = fields.gearSlot.value;
  // Engravings builder (weapons only)
  const engHost = document.getElementById(`${role}-engravings`);
  engHost.hidden = slot !== 'weapon';
  if (slot === 'weapon') {
    const list = visualExtras[role].engravings;
    const maxEng = getMaxEngravingSlots(role);
    const choices = getEligibleEngravings();
    const affixEntries = Object.entries(itemAffixes)
      .filter(([, a]) => a.slots.includes('weapon'))
      .map(([id, a]) => [id, a.name]);
    const canAddEng = maxEng > 0 && list.length < maxEng && choices.length > 0;
    const emptyHint = maxEng === 0
      ? '전설(4등급) 이상 무기부터 각인 장착 가능'
      : '장착된 추가 각인 없음';

    engHost.innerHTML = `
      <div class="chip-builder-head">
        <span>추가 각인 (${list.length}/${maxEng})${maxEng === 1 ? ' <small style="font-weight:500;color:var(--ink-muted)">· 8등급 2소켓</small>' : ''}</span>
        <button type="button" class="btn-xs" data-add-eng="${role}" ${canAddEng ? '' : 'disabled'}>+ 각인 추가</button>
      </div>
      <div class="chip-list">
        ${list.map((eng, idx) => `
          <div class="chip-row-editor" data-eng-idx="${idx}">
            <div class="chip-row-fields">
              <select data-eng-field="id" aria-label="각인 선택">
                <option value="">각인 선택</option>
                ${choices.map(([id, name]) => `<option value="${id}" ${eng.id === id ? 'selected' : ''}>${name}</option>`).join('')}
              </select>
              <select data-eng-field="grade" aria-label="각인 등급">
                ${[['5', '불멸(5)'], ['6', '초월(6)'], ['7', '신화(7)']].map(([g, l]) => `<option value="${g}" ${String(eng.grade) === g ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
              <select data-eng-field="awaken" aria-label="각성 단계">
                ${[0, 1, 2, 3, 4, 5].map(a => `<option value="${a}" ${Number(eng.awaken) === a ? 'selected' : ''}>${a}각</option>`).join('')}
              </select>
              <select data-eng-field="ampAffix" aria-label="증폭 옵션">
                <option value="">증폭 옵션 없음</option>
                ${affixEntries.map(([id, name]) => `<option value="${id}" ${eng.amplification?.affixId === id ? 'selected' : ''}>${name}</option>`).join('')}
              </select>
              <input type="number" step="any" data-eng-field="ampAmount" placeholder="증폭 수치" value="${eng.amplification?.amount ?? ''}" aria-label="증폭 수치">
            </div>
            <button type="button" class="btn-xs" data-del-eng="${idx}" aria-label="각인 삭제">×</button>
          </div>`).join('') || `<span style="font-size:11px;color:var(--ink-muted)">${emptyHint}</span>`}
      </div>`;

    engHost.querySelector(`[data-add-eng="${role}"]`)?.addEventListener('click', () => {
      if (list.length >= getMaxEngravingSlots(role)) return;
      const occupied = new Set([
        itemControls[role]?.uniqueId?.value || '',
        ...list.map(e => e.id || ''),
      ].filter(Boolean));
      const nextId = choices.find(([id]) => !occupied.has(id))?.[0] || choices[0]?.[0] || '';
      list.push({ id: nextId, grade: 7, awaken: 5, amplification: null });
      renderChipBuilders(role);
      render();
    });
    engHost.querySelectorAll('[data-del-eng]').forEach(btn => {
      btn.addEventListener('click', () => {
        list.splice(Number(btn.dataset.delEng), 1);
        renderChipBuilders(role);
        render();
      });
    });
    engHost.querySelectorAll('.chip-row-editor').forEach(row => {
      const idx = Number(row.dataset.engIdx);
      const syncEngRow = ev => {
        const id = row.querySelector('[data-eng-field="id"]').value;
        const grade = Number(row.querySelector('[data-eng-field="grade"]').value);
        const awaken = Number(row.querySelector('[data-eng-field="awaken"]').value);
        const ampAffixSel = row.querySelector('[data-eng-field="ampAffix"]');
        const ampAmountInp = row.querySelector('[data-eng-field="ampAmount"]');
        const ampAffix = ampAffixSel.value;
        if (ev?.target === ampAffixSel && !ampAffix) {
          ampAmountInp.value = '';
        }
        const ampAmount = numeric(ampAmountInp.value);
        list[idx] = {
          id,
          grade,
          awaken,
          amplification: (ampAffix && ampAmount != null)
            ? { affixId: ampAffix, amount: ampAmount, amountKind: 'effective' }
            : null,
        };
        render();
      };
      row.addEventListener('change', syncEngRow);
      row.addEventListener('input', syncEngRow);
    });
  }

  // World Boss Seals builder (non-weapon slots only)
  const sealHost = document.getElementById(`${role}-seals`);
  sealHost.hidden = slot === 'weapon';
  if (slot !== 'weapon') {
    const sList = visualExtras[role].seals;
    const maxSeals = getMaxSealSlots(role);
    const sealKeys = Object.keys(sealBonuses || sealNames);
    sealHost.innerHTML = `
      <div class="chip-builder-head">
        <span>월드 보스 인장 (${sList.length}/${maxSeals})</span>
        <button type="button" class="btn-xs" data-add-seal="${role}" ${sList.length >= maxSeals ? 'disabled' : ''}>+ 인장 추가</button>
      </div>
      <div class="chip-list">
        ${sList.map((s, idx) => {
          const curStep = normalizeSealEntry(s).step;
          return `
            <div class="chip-row-editor" data-seal-idx="${idx}">
              <div class="chip-row-fields">
                <select data-seal-field="id" aria-label="인장 선택">
                  ${sealKeys.map(k => `<option value="${k}" ${s.id === k ? 'selected' : ''}>${sealNames[k] || k}</option>`).join('')}
                </select>
                <select data-seal-field="step" aria-label="인장 단계">
                  ${[0, 1, 2, 3, 4, 5, 6, 7].map(st => `<option value="${st}" ${curStep === st ? 'selected' : ''}>${st + 1}단계 · ${worldBossSteps[st] || `Step ${st}`}</option>`).join('')}
                </select>
              </div>
              <button type="button" class="btn-xs" data-del-seal="${idx}" aria-label="인장 삭제">×</button>
            </div>`;
        }).join('') || '<span style="font-size:11px;color:var(--ink-muted)">부착된 인장 없음</span>'}
      </div>`;

    sealHost.querySelector(`[data-add-seal="${role}"]`)?.addEventListener('click', () => {
      if (sList.length >= getMaxSealSlots(role)) return;
      sList.push({ id: sealKeys[0] || 'wb_vargon', step: 0, line: null });
      renderChipBuilders(role);
      render();
    });
    sealHost.querySelectorAll('[data-del-seal]').forEach(btn => {
      btn.addEventListener('click', () => {
        sList.splice(Number(btn.dataset.delSeal), 1);
        renderChipBuilders(role);
        render();
      });
    });
    sealHost.querySelectorAll('[data-seal-idx]').forEach(row => {
      const idx = Number(row.dataset.sealIdx);
      row.addEventListener('change', () => {
        const prev = sList[idx];
        sList[idx] = {
          id: row.querySelector('[data-seal-field="id"]').value,
          step: Number(row.querySelector('[data-seal-field="step"]').value),
          line: prev?.line ?? null,
        };
        render();
      });
    });
  }
}

const ARMOR_SLOTS_SET = new Set(['helmet', 'armor', 'gloves', 'boots', 'accessory']);

function getArmorUniqueGradeIdx(grade) {
  const g = Number(grade ?? 4);
  if (g >= 7) return 3;
  if (g === 6) return 2;
  if (g === 5) return 1;
  return 0;
}

function formatArmorUniqueDesc(uid, grade) {
  const u = uid ? uniqueEffects[uid] : null;
  if (!u || !u.desc) return '';
  const idx = getArmorUniqueGradeIdx(grade);
  const v1 = Array.isArray(u.g) ? u.g[Math.min(idx, u.g.length - 1)] : (u.v ?? '');
  const v2 = Array.isArray(u.g2) ? u.g2[Math.min(idx, u.g2.length - 1)] : '';
  const v3 = Array.isArray(u.g3) ? u.g3[Math.min(idx, u.g3.length - 1)] : '';
  return String(u.desc)
    .replace(/\{v1\}/g, String(v1))
    .replace(/\{v\}/g, String(v1))
    .replace(/\{v2\}/g, String(v2))
    .replace(/\{v3\}/g, String(v3));
}

function getActiveArmorSetSteps(count) {
  const n = Number(count ?? 0);
  const out = [];
  if (n >= 2) out.push(2);
  if (n >= 3) out.push(3);
  if (n >= 5) out.push(5);
  return out;
}

function renderArmorSetComparisonBlockHtml(swap, eqItem, candItem, slot, dpsEval) {
  if (!ARMOR_SLOTS_SET.has(slot)) return '';
  const beforeCounts = swap?.before?.setCounts || {};
  const afterCounts = swap?.after?.setCounts || {};
  const famIds = [...new Set([...Object.keys(beforeCounts), ...Object.keys(afterCounts)])]
    .filter(id => sets[id] && ((beforeCounts[id] ?? 0) > 0 || (afterCounts[id] ?? 0) > 0))
    .sort((a, b) => Math.max(afterCounts[b] ?? 0, beforeCounts[b] ?? 0) - Math.max(afterCounts[a] ?? 0, beforeCounts[a] ?? 0));

  const eqU = eqItem?.uniqueId ? uniqueEffects[eqItem.uniqueId] : null;
  const candU = candItem?.uniqueId ? uniqueEffects[candItem.uniqueId] : null;
  if (!famIds.length && !eqU && !candU) return '';

  const armorDeltaPct = Number(
    dpsEval?.armorImpact?.delta120Pct
    ?? dpsEval?.armorSetImpact?.delta120Pct
    ?? 0,
  );
  const hasArmorDelta = Math.abs(armorDeltaPct) >= 0.01;

  const setRowsHtml = famIds.map(fid => {
    const s = sets[fid];
    const bCnt = Number(beforeCounts[fid] ?? 0);
    const aCnt = Number(afterCounts[fid] ?? 0);
    const bSteps = getActiveArmorSetSteps(bCnt);
    const aSteps = getActiveArmorSetSteps(aCnt);
    const gained = aSteps.filter(st => !bSteps.includes(st));
    const lost = bSteps.filter(st => !aSteps.includes(st));
    const highestAfter = aSteps.length ? aSteps[aSteps.length - 1] : 0;
    const descParts = aSteps.map(st => `${st}셋: ${s[`p${st}`] || ''}`).filter(Boolean);
    return `
      <div class="unique-detail-item ${lost.length && !gained.length ? 'is-inactive' : ''}">
        <div class="unique-detail-top">
          <span class="unique-detail-name">
            <span>${esc(s.name)}</span>
            <span class="code-id">${bCnt}부위 → ${aCnt}부위</span>
          </span>
          <span class="wu-pill-row">
            ${gained.map(st => `<span class="wu-pill is-dps">+${st}셋 활성</span>`).join('')}
            ${lost.map(st => `<span class="wu-pill is-neg">-${st}셋 해제</span>`).join('')}
            ${!gained.length && !lost.length && highestAfter ? `<span class="wu-pill is-src">${highestAfter}셋 유지</span>` : ''}
            ${!gained.length && !lost.length && !highestAfter ? `<span class="wu-pill">미발동</span>` : ''}
          </span>
        </div>
        ${descParts.length ? `<div class="unique-detail-note">${esc(descParts.join(' / '))}</div>` : ''}
      </div>`;
  }).join('');

  const renderArmorUniqueSide = (label, item, u, isCand) => `
    <div class="unique-side-col ${isCand ? 'is-candidate' : ''}">
      <div class="unique-side-head">
        <strong>${esc(label)} · ${esc(SLOT_LABELS[slot] || slot)}</strong>
        <span class="code-id">${u?.family && sets[u.family] ? esc(sets[u.family].name) : '계열 없음'}</span>
      </div>
      ${u ? `
        <div class="unique-detail-item">
          <div class="unique-detail-top">
            <span class="unique-detail-name">
              <span>${esc(u.fullName || u.name)}</span>
              <span class="unique-detail-meta">${esc(UNIQUE_GRADE_LABELS[item?.grade] || `${item?.grade || 4}등급`)}</span>
            </span>
          </div>
          <div class="unique-detail-note">${esc(formatArmorUniqueDesc(item.uniqueId, item?.grade || 4))}</div>
        </div>` : `<div style="font-size:11.5px;color:var(--ink-muted)">방어구 고유 효과 미선택 (전설 4등급+)</div>`}
    </div>`;

  return `
    <section class="unique-impact-box" id="armor-set-comparison-box" aria-label="방어구 2/3/5세트 및 고유 효과 비교">
      <div class="unique-impact-head">
        <span class="unique-impact-title">
          <span>방어구 2/3/5세트 · 고유 효과 (A → B)</span>
          ${hasArmorDelta ? `<span class="wu-pill ${armorDeltaPct > 0 ? 'is-dps' : 'is-neg'}">방어구 Δ ${fmtSignedPct(armorDeltaPct, 2)}</span>` : ''}
        </span>
        <span class="wu-pill is-src">v1.16.0 10계열 자동 재계산</span>
      </div>
      ${setRowsHtml ? `<div style="display:flex;flex-direction:column;gap:5px">${setRowsHtml}</div>` : ''}
      <div class="unique-impact-cols">
        ${renderArmorUniqueSide('현재 장착 A', eqItem, eqU, false)}
        ${renderArmorUniqueSide('교체 후보 B', candItem, candU, true)}
      </div>
    </section>`;
}

function refreshItem(role) {
  const controls = itemControls[role];
  const slot = fields.gearSlot.value;
  const isArmor = ARMOR_SLOTS_SET.has(slot);
  const allowedBases = Object.entries(baseItems).filter(([id, base]) => base.slot === slot &&
    (slot !== 'weapon' || id.startsWith('common_') || exclusiveWeapons[fields.character.value] === id));
  replaceChoices(controls.baseId, allowedBases.map(([k, b]) => [k, b.label]));
  if (isArmor && !controls.baseId.value && allowedBases.length === 1) {
    controls.baseId.value = allowedBases[0][0];
  }
  replaceChoices(controls.setId, slot && slot !== 'weapon' ? Object.entries(sets).map(([id, s]) => [id, `${s.name} (2/3/5셋)`]) : []);
  const selectedBase = controls.baseId.value || (isArmor ? slot : '');
  const unique = Object.entries(uniqueEffects).filter(([, u]) => selectedBase &&
    (u.base === selectedBase || (isArmor && u.slot === slot) || (u.common && selectedBase.startsWith('common_'))));
  replaceChoices(controls.uniqueId, unique.map(([id, u]) => [
    id,
    isArmor && u.family && sets[u.family] ? `${u.fullName || u.name} · ${sets[u.family].name}` : (u.fullName || u.name),
  ]));
  renderChipBuilders(role);
}

function initItemEditor(role) {
  const controls = {};
  const host = document.getElementById(role + '-item');
  for (const [key, labelText, choices] of [
    ['baseId', '장비 종류', []],
    ['itemLevel', '장착 레벨', itemLevels],
    ['grade', '장비 등급', gradeChoices],
    ['enhancement', '강화', enhancements],
    ['setId', '세트 계열 (2/3/5)', []],
    ['uniqueId', '본체 고유 효과', []],
  ]) {
    const wrap = el('label');
    wrap.className = 'field';
    wrap.append(el('span', labelText));
    const sel = el('select');
    sel.name = `${role}-${key}`;
    sel.add(new Option('선택', ''));
    addChoices(sel, choices);
    controls[key] = sel;
    wrap.append(sel);
    host.append(wrap);
  }
  itemControls[role] = controls;
  controls.baseId.addEventListener('change', () => { refreshItem(role); render(); });
  controls.grade.addEventListener('change', () => { renderChipBuilders(role); render(); });
  controls.setId.addEventListener('change', () => {
    const slot = fields.gearSlot.value;
    if (ARMOR_SLOTS_SET.has(slot)) {
      const famId = controls.setId.value;
      const g = numeric(controls.grade.value) ?? 0;
      if (famId && sets[famId] && g >= 3) {
        const curU = uniqueEffects[controls.uniqueId.value];
        if (!curU || curU.family !== famId) {
          const matchUid = (sets[famId].ids || []).find(id => uniqueEffects[id]?.slot === slot);
          if (matchUid && [...controls.uniqueId.options].some(o => o.value === matchUid)) {
            controls.uniqueId.value = matchUid;
          }
        }
      }
    }
    render();
  });
  controls.uniqueId.addEventListener('change', () => {
    const slot = fields.gearSlot.value;
    if (ARMOR_SLOTS_SET.has(slot)) {
      const u = uniqueEffects[controls.uniqueId.value];
      if (u?.family && sets[u.family]) {
        controls.setId.value = u.family;
      }
    }
    renderChipBuilders(role);
    render();
  });
  refreshItem(role);
}

function populateAffixSelect(sel, slot) {
  const prev = sel.value;
  sel.replaceChildren(new Option('옵션 선택', ''));
  for (const [fam, name] of Object.entries(families)) {
    const grp = el('optgroup');
    grp.label = name;
    for (const [id, affix] of Object.entries(affixes)) {
      if (affix.family === fam && affix.slots.includes(slot)) grp.append(new Option(affix.name, id));
    }
    if (grp.children.length) sel.append(grp);
  }
  const other = el('optgroup');
  other.label = '기타 옵션';
  for (const [id, opt] of Object.entries(itemAffixes)) {
    if (!Object.hasOwn(affixes, id) && opt.slots.includes(slot)) other.append(new Option(opt.name, id));
  }
  if (other.children.length) sel.append(other);
  if ([...sel.options].some(o => o.value === prev)) sel.value = prev;
}

function addLine(role, src) {
  const row = el('div');
  row.className = 'option-line-row';
  const opt = el('select');
  opt.name = 'affixId';
  populateAffixSelect(opt, fields.gearSlot.value);
  opt.value = src?.affixId || '';

  const amount = el('input');
  amount.type = 'number';
  amount.step = 'any';
  amount.min = '0';
  amount.placeholder = '수치';
  amount.value = src?.amount ?? '';

  const kind = el('select');
  kind.name = 'amountKind';
  addChoices(kind, [['effective', '강화 반영'], ['roll', '강화 전']]);
  kind.value = src?.amountKind || 'effective';

  const del = el('button', '×');
  del.type = 'button';
  del.className = 'btn-xs';
  del.setAttribute('aria-label', '옵션 줄 삭제');
  del.addEventListener('click', () => { row.remove(); render(); });

  row.append(opt, amount, kind, del);
  document.getElementById(role + '-lines').append(row);
}

function readLines(role) {
  return [...document.getElementById(role + '-lines').children].map(row => ({
    role,
    slot: fields.gearSlot.value,
    affixId: row.querySelector('[name="affixId"]').value,
    amount: row.querySelector('input').value,
    amountKind: row.querySelector('[name="amountKind"]').value,
  }));
}

function readItem(role) {
  const c = itemControls[role];
  const isWeapon = fields.gearSlot.value === 'weapon';
  const uniqueId = c.uniqueId.value || null;
  const derivedFam = !isWeapon && uniqueId && uniqueEffects[uniqueId]?.family ? uniqueEffects[uniqueId].family : null;
  return {
    baseId: c.baseId.value,
    itemLevel: numeric(c.itemLevel.value),
    grade: numeric(c.grade.value),
    enhancement: numeric(c.enhancement.value),
    setId: c.setId.value || derivedFam || null,
    uniqueId,
    engravings: isWeapon
      ? visualExtras[role].engravings.filter(e => e.id).map(normalizeEngravingEntry)
      : [],
    seals: isWeapon
      ? []
      : visualExtras[role].seals.filter(s => s.id).map(normalizeSealEntry),
    lines: readLines(role)
      .filter(r => r.affixId || r.amount !== '')
      .map(r => ({ affixId: r.affixId, amount: numeric(r.amount), amountKind: r.amountKind })),
  };
}

function loadSide(role, item) {
  const c = itemControls[role];
  refreshItem(role);
  c.baseId.value = item?.baseId ?? '';
  refreshItem(role);
  const derivedFam = item?.uniqueId && uniqueEffects[item.uniqueId]?.family ? uniqueEffects[item.uniqueId].family : null;
  for (const k of ['grade', 'itemLevel', 'enhancement', 'setId', 'uniqueId']) {
    c[k].value = (k === 'setId' ? (item?.setId ?? derivedFam ?? '') : (item?.[k] ?? ''));
  }
  visualExtras[role].engravings = structuredClone(item?.engravings || []).map(normalizeEngravingEntry);
  visualExtras[role].seals = structuredClone(item?.seals || []).map(normalizeSealEntry);
  renderChipBuilders(role);

  const lines = document.getElementById(role + '-lines');
  lines.replaceChildren();
  for (const l of item?.lines || []) addLine(role, l);
  if (!lines.children.length) addLine(role);
}

// Init both sides
for (const role of ['equipped', 'candidate']) {
  initItemEditor(role);
  addLine(role);
  document.getElementById('add-' + role).addEventListener('click', () => addLine(role));
}

document.getElementById('copy-gear').addEventListener('click', () => {
  const src = readItem('equipped');
  loadSide('candidate', src);
  render();
});

document.querySelectorAll('[data-comp-type]').forEach(btn => {
  btn.addEventListener('click', () => {
    fields.comparisonType.value = btn.dataset.compType;
    document.querySelectorAll('[data-comp-type]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.compType === fields.comparisonType.value)));
    showInputs();
    render();
  });
});

document.querySelectorAll('[data-dps-target]').forEach(btn => {
  btn.addEventListener('click', () => {
    charDpsTarget = btn.dataset.dpsTarget === 'rift' ? 'rift' : 'boss';
    document.querySelectorAll('[data-dps-target]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.dpsTarget === charDpsTarget)));
    render();
  });
});

fields.gearSlot.addEventListener('change', () => {
  for (const role of ['equipped', 'candidate']) refreshItem(role);
  for (const row of document.querySelectorAll('.option-line-row')) {
    populateAffixSelect(row.querySelector('[name="affixId"]'), fields.gearSlot.value);
  }
  showInputs();
  render();
});

fields.character.addEventListener('change', () => {
  for (const role of ['equipped', 'candidate']) refreshItem(role);
  render();
});

function showInputs() {
  const isChar = mode === 'character';
  document.getElementById('hero-input').hidden = !isChar;
  document.getElementById('hero-level').hidden = !isChar;
  const heroTrEl = document.getElementById('hero-tr-level');
  if (heroTrEl) heroTrEl.hidden = !isChar;
  document.getElementById('spec-input').hidden = !isChar;
  document.getElementById('review-invest').hidden = !isChar;
  const reviewTrEl = document.getElementById('review-tr');
  if (reviewTrEl) reviewTrEl.hidden = !isChar;
  document.getElementById('comparison-options').hidden = !isChar;
  document.getElementById('rift-target').hidden = mode === 'boss';
  document.getElementById('rift-boss').hidden = mode === 'boss';
  document.getElementById('boss-target').hidden = mode === 'rift';
  document.getElementById('boss-step').hidden = mode === 'rift';

  const isMax = isChar && fields.comparisonType.value === 'maximum';
  document.getElementById('maximum').hidden = !isMax;
  document.getElementById('enhancement-wrap').hidden = !isMax;
  document.getElementById('replacement').hidden = !isChar || isMax;

  const item = context?.swap?.equipped?.[fields.gearSlot.value];
  const canPickLine = isMax && item?.itemLevel === 99 && item.grade === 6 && item.enhancement === numeric(fields.enhancement.value);
  document.getElementById('line-index-label').hidden = !canPickLine;
  if (canPickLine) {
    replaceChoices(fields.lineIndex, item.lines.map((l, i) => [String(i), `${i + 1} · ${itemAffixes[l.affixId]?.name ?? l.affixId}`]));
  }
}

function buildDraft(content) {
  const slot = fields.gearSlot.value;
  const record = context?.swap;
  const allocated = Object.fromEntries(Object.keys(investNames).map(k => [k, numeric(fields.namedItem('alloc-' + k)?.value) ?? 0]));
  const optionLines = fields.comparisonType.value === 'replacement'
    ? [...readLines('equipped'), ...readLines('candidate')].filter(r => Object.hasOwn(affixes, r.affixId) && r.amountKind === 'effective')
    : [];

  const data = {
    heroId: fields.character.value,
    level: fields.level.value,
    content,
    floor: fields.floor.value,
    step: fields.step.value,
    bossId: content === 'worldBoss' ? fields.boss.value : fields.riftBoss.value,
    stats: Object.fromEntries(Object.keys(statFields).map(k => [k, fields.namedItem('stat-' + k).value])),
    optionLines,
    maxLineSlot: slot,
    maxLineEnhancement: numeric(fields.enhancement.value),
    swap: { slot },
  };

  const sameHero = context?.heroId === data.heroId && context?.level === numeric(data.level);
  const common = sameHero && record ? record : {};
  const trState = getCurrentTrState();
  const baseOtherMods = Array.isArray(common.nonTrOtherModifiers)
    ? common.nonTrOtherModifiers
    : (Array.isArray(common.otherModifiers) ? common.otherModifiers : []);
  const combinedOtherMods = Array.isArray(common.nonTrOtherModifiers)
    ? [...baseOtherMods, ...trState.trMods]
    : (trState.trMods.length > 0 && !sameHero ? trState.trMods : (trState.trMods.length > 0 ? [...baseOtherMods, ...trState.trMods] : baseOtherMods));
  if (fields.comparisonType.value === 'replacement') {
    data.swap = {
      base: common.base,
      allocated: common.allocated || allocated,
      otherModifiers: combinedOtherMods,
      slot,
      equipped: { ...(common.equipped || {}), [slot]: readItem('equipped') },
      candidate: readItem('candidate'),
    };
  } else if (sameHero && slot === context.maxLineSlot && data.maxLineEnhancement === context.maxLineEnhancement) {
    data.maxLineReferenceKey = context.maxLineReferenceKey;
    data.maxLineTerms = context.maxLineTerms;
    const idx = numeric(fields.lineIndex.value);
    if (idx !== null && common.equipped?.[slot]) {
      data.swap = { ...common, otherModifiers: combinedOtherMods, slot };
      data.maxLineIndex = idx;
    }
  }
  return data;
}

function updateInvestmentPreview() {
  updateTrFormStatus();
  const allocated = Object.fromEntries(Object.keys(investNames).map(k => [k, numeric(fields.namedItem('alloc-' + k)?.value) ?? 0]));
  const emptyEquipped = Object.fromEntries(Object.keys(slotNames).map(k => [k, null]));
  const trState = getCurrentTrState();
  const st = investmentSnapshot({
    heroId: fields.character.value,
    level: numeric(fields.level.value),
    allocated,
    equipped: emptyEquipped,
    otherModifiers: trState.trMods,
  });
  const out = document.getElementById('invest-result');
  if (st.status !== 'ready') {
    out.textContent = '캐릭터와 레벨(1~99)을 선택하면 미장착 능력치가 즉시 계산됩니다.';
    return;
  }
  const trNote = trState.isLv99 && trState.tierInfo.spent > 0 ? ` (초월 Lv.${trState.trLevel} · ${trState.tierInfo.spent}pt 반영)` : '';
  out.textContent = `물공 ${numFmt.format(st.stats.phys_atk)} · 마공 ${numFmt.format(st.stats.mag_atk)} · 최대 HP ${numFmt.format(st.stats.max_hp)} · 최대 MP ${numFmt.format(st.stats.max_mp)}${trNote}`;
}

function renderOptimalStatAllocationCardHtml(allocRes, {
  titleSuffix = '',
  showApplyBtn = false,
  applyBtnId = 'apply-opt-alloc-btn',
  showOpenSwapBtn = false,
  openSwapBtnId = 'acct-open-opt-alloc-ab',
} = {}) {
  if (!allocRes || allocRes.error || !Array.isArray(allocRes.orderedStats)) return '';
  const gain = Number(allocRes.dpsGainPct ?? 0);
  const gainBadge = allocRes.isAlreadyOptimal
    ? `<span class="wu-pill is-dps">이미 최적 배치</span>`
    : (gain > 0.05
      ? `<span class="wu-pill is-dps">최적화 시 DPS ${fmtSignedPct(gain, 2)}</span>`
      : `<span class="wu-pill">현재 배치 동급 (${fmtSignedPct(gain, 2)})</span>`);
  const lvHint = allocRes.currentLevel < allocRes.targetLevel
    ? `현재 Lv.${allocRes.currentLevel}(${allocRes.currentSpent}pt) → 99렙 ${allocRes.budget}pt 기준`
    : `99렙 ${allocRes.budget}pt · 상한 200pt/스탯`;

  return `
    <div class="stat-alloc-box" aria-label="99렙 기준 최적 스탯 포인트 배치">
      <div class="stat-alloc-head">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <strong style="font-size:12.5px">99렙 최적 스탯 포인트 배치${titleSuffix ? ` (${esc(titleSuffix)})` : ''}</strong>
          <span class="code-id">${esc(lvHint)}</span>
          ${gainBadge}
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap">
          ${showApplyBtn ? `<button type="button" class="btn-xs" id="${esc(applyBtnId)}" style="border-color:var(--accent-crystal-border);color:var(--accent-crystal)">99렙 추천 배치 적용</button>` : ''}
          ${showOpenSwapBtn ? `<button type="button" class="btn-xs" id="${esc(openSwapBtnId)}" style="border-color:var(--accent-crystal-border);color:var(--accent-crystal)">추천 배치로 A↔B 열기 →</button>` : ''}
        </div>
      </div>

      <div class="stat-alloc-grid">
        ${allocRes.orderedStats.map(s => {
          const d = Number(s.diff ?? 0);
          const dCls = d > 0 ? 'is-up' : (d < 0 ? 'is-down' : '');
          const dTxt = d > 0 ? `+${d}` : (d < 0 ? `${d}` : '유지');
          return `
            <div class="stat-alloc-cell ${s.optimal > 0 ? 'is-active' : ''}">
              <span class="stat-alloc-cell-lbl">${esc(s.label)}</span>
              <span class="stat-alloc-cell-val">${fmtInt(s.optimal)}<span style="font-size:10px;font-weight:500;color:var(--ink-muted)">pt</span></span>
              <span class="stat-alloc-cell-diff ${dCls}">현재 ${fmtInt(s.current)} (${dTxt})</span>
            </div>`;
        }).join('')}
      </div>

      <div class="stat-alloc-notes">
        <span>쿨감 <strong class="num">${allocRes.currentStats.cdrPct}% → ${allocRes.optimalStats.cdrPct}%</strong></span>
        <span>치확 <strong class="num">${allocRes.currentStats.critChancePct}% → ${allocRes.optimalStats.critChancePct}%</strong></span>
        <span>치뎀 <strong class="num">${allocRes.currentStats.critDamagePct}% → ${allocRes.optimalStats.critDamagePct}%</strong></span>
        <span>공속 <strong class="num">${allocRes.currentStats.atkSpeed} → ${allocRes.optimalStats.atkSpeed}회/초</strong></span>
      </div>
      ${allocRes.capNotes?.length ? `
        <div style="font-size:11px;color:var(--ink-muted);line-height:1.45">
          ${allocRes.capNotes.map(n => `• ${esc(n)}`).join(' &nbsp; ')}
        </div>` : ''}
    </div>`;
}

function render(onSubmit = false) {
  if (!Object.hasOwn(screenIds, mode)) return;
  updateInvestmentPreview();
  const contents = mode === 'character' ? ['rift', 'worldBoss'] : [mode === 'boss' ? 'worldBoss' : 'rift'];
  const views = contents.map(c => getScreen(screenIds[mode], buildDraft(c)));

  const deltaHost = document.getElementById('delta-highlights');
  const resultHost = document.getElementById('conversion-result');
  const evHost = document.getElementById('evidence-body');
  const pill = document.getElementById('swap-status-pill');
  const targetSwitch = document.getElementById('swap-target-switch');

  if (targetSwitch) {
    targetSwitch.hidden = !(mode === 'character' && fields.comparisonType.value === 'replacement');
    targetSwitch.querySelectorAll('[data-dps-target]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.dpsTarget === charDpsTarget)));
  }

  deltaHost.innerHTML = '';
  resultHost.innerHTML = '';
  evHost.innerHTML = `<p>적용 엔진 · OBT 1.16.0 r${release} 공식 환산 모듈</p>`;

  const swap = views[0].swap;
  if (mode === 'character' && fields.comparisonType.value === 'replacement') {
    if (swap?.status === 'ready') {
      const heroId = fields.character.value;
      const isSaveContext = Boolean(saveStore.isLinked && (context?.fromSave || !context || context.heroId !== heroId));
      const limitBreak = isSaveContext
        ? Number(saveStore.parsed?.meta?.gacha?.limits?.[heroId] ?? saveStore.parsed?.meta?.gacha?.limit?.[heroId] ?? 0)
        : 0;
      const activeLoadout = context?.heroId === heroId
        ? (context.activeLoadout ?? null)
        : (isSaveContext ? (saveStore.parsed?.progress?.[heroId]?.activeLoadout ?? null) : null);
      const eqItemNow = readItem('equipped');
      const candItemNow = readItem('candidate');
      const beforeEngravingIds = (eqItemNow.engravings || []).map(e => e.id).filter(Boolean);
      const afterEngravingIds = (candItemNow.engravings || []).map(e => e.id).filter(Boolean);
      const dpsEval = compareEquipmentSwapDps(swap, {
        limitBreak,
        target: charDpsTarget,
        activeLoadout,
        beforeEngravingIds,
        afterEngravingIds,
      });
      const hasDps = dpsEval?.status === 'ready' && dpsEval.dps120 && dpsEval.dps30;
      const uniqueImpact = dpsEval?.uniqueImpact || null;
      const showUniqueSection = Boolean(
        uniqueImpact && (
          fields.gearSlot.value === 'weapon'
          || (uniqueImpact.beforeDetails?.length || 0) > 0
          || (uniqueImpact.afterDetails?.length || 0) > 0
          || Math.abs(Number(uniqueImpact.deltaUnique120Pct ?? 0)) > 1e-6
          || Math.abs(Number(uniqueImpact.deltaUnique30Pct ?? 0)) > 1e-6
        ),
      );
      const targetNameKo = charDpsTarget === 'rift' ? '대균열' : '단일 보스';

      if (hasDps) {
        const d120 = dpsEval.dps120.deltaPct;
        pill.textContent = `120초 ${fmtSignedPct(d120, 2)}`;
        const loadoutNote = Array.isArray(activeLoadout) && activeLoadout.length > 0
          ? `장착 스킬(${activeLoadout.length}개) 검증`
          : '스킬 미지정(연결 스킬 장착 가정)';
        evHost.innerHTML += `<p>기대 DPS 모델 · 30초 / 120초 ${targetNameKo} 기준 (한계돌파 +${limitBreak} · ${loadoutNote}) · PCK 원문 스탯 합산 반영</p>`;
        if (showUniqueSection) {
          evHost.innerHTML += `<p>무기 고유 옵션 · 전무 320종 60Hz Controlled A/B 실측 + 범용 8종 모델 적용 (각인 기본 최종피해와 이중 합산 0%)</p>`;
        }
      } else {
        pill.textContent = '실시간 계산 완료';
      }

      const before = swap.before.stats;
      const after = swap.after.stats;
      const mainAtkKey = after.mag_atk >= after.phys_atk ? 'mag_atk' : 'phys_atk';
      const mainAtkLabel = mainAtkKey === 'mag_atk' ? '마법 공격력' : '물리 공격력';

      const dpsCardsHtml = hasDps ? [
        [`기대 DPS · 120초 (${targetNameKo})`, dpsEval.dps120],
        [`기대 DPS · 30초 (단기)`, dpsEval.dps30],
      ].map(([label, d]) => {
        const cls = d.deltaPct > 1e-6 ? 'positive' : d.deltaPct < -1e-6 ? 'negative' : '';
        const sign = d.delta > 0 ? '+' : '';
        return `
          <div class="delta-card ${cls}" data-dps-card="${label.includes('120') ? '120s' : '30s'}">
            <span class="delta-label">${label}</span>
            <span class="delta-main">${fmtSignedPct(d.deltaPct, 2)}</span>
            <span class="delta-sub">${fmtDps(d.before)} → ${fmtDps(d.after)} (${sign}${fmtDps(d.delta)})</span>
          </div>`;
      }).join('') : '';

      const uniqueSummaryCardHtml = showUniqueSection ? (() => {
        const du120 = Number(uniqueImpact.deltaUnique120Pct ?? 0);
        const du30 = Number(uniqueImpact.deltaUnique30Pct ?? 0);
        const cls = du120 > 1e-6 ? 'positive' : du120 < -1e-6 ? 'negative' : '';
        return `
          <div class="delta-card is-wide ${cls}" data-unique-summary="1">
            <span class="delta-label">무기 고유 옵션 · 각인 메커니즘 기여 (${targetNameKo})</span>
            <span class="delta-main">${fmtSignedPct(du120, 2)}</span>
            <span class="delta-sub">120초 배율 ${Number(uniqueImpact.beforeMult120 ?? 1).toFixed(3)}× → ${Number(uniqueImpact.afterMult120 ?? 1).toFixed(3)}× · 30초 ${fmtSignedPct(du30, 2)}</span>
          </div>`;
      })() : '';

      const statCards = [
        [mainAtkLabel, before[mainAtkKey], after[mainAtkKey], ''],
        ['특성 피해 증가', before.aspect_out * 100, after.aspect_out * 100, '%'],
        ['치명타 피해', before.crit_mult * 100, after.crit_mult * 100, '%'],
        [Math.abs(swap.after.engravingFinalPct - swap.before.engravingFinalPct) > 1e-6 ? '장착 각인 최종 피해' : '보스 대상 피해',
          Math.abs(swap.after.engravingFinalPct - swap.before.engravingFinalPct) > 1e-6 ? swap.before.engravingFinalPct : before.boss_dmg * 100,
          Math.abs(swap.after.engravingFinalPct - swap.before.engravingFinalPct) > 1e-6 ? swap.after.engravingFinalPct : after.boss_dmg * 100,
          '%'],
      ];

      const statCardsHtml = statCards.map(([label, a, b, unit]) => {
        const diff = b - a;
        const pct = a > 0 && unit === '' ? ((b - a) / a) * 100 : null;
        const cls = diff > 1e-6 ? 'positive' : diff < -1e-6 ? 'negative' : '';
        const sign = diff > 0 ? '+' : '';
        return `
          <div class="delta-card ${cls}">
            <span class="delta-label">${label}</span>
            <span class="delta-main">${sign}${numFmt.format(diff)}${unit}${pct != null ? ` (${sign}${pctFmt.format(pct)}%)` : ''}</span>
            <span class="delta-sub">${numFmt.format(a)}${unit} → ${numFmt.format(b)}${unit}</span>
          </div>`;
      }).join('');

      deltaHost.innerHTML = dpsCardsHtml + uniqueSummaryCardHtml + statCardsHtml;

      const dpsRowsHtml = hasDps ? [
        ['기대 DPS (120초)', dpsEval.dps120],
        ['기대 DPS (30초)', dpsEval.dps30],
      ].map(([name, d]) => {
        const cls = d.deltaPct > 1e-6 ? 'positive' : d.deltaPct < -1e-6 ? 'negative' : 'muted';
        const sign = d.delta > 0 ? '+' : '';
        return `
          <tr style="background:rgba(56,189,248,0.06)">
            <th>${name}</th>
            <td>${fmtDps(d.before)}</td>
            <td>${fmtDps(d.after)}</td>
            <td class="metric-val ${cls}">${sign}${fmtDps(d.delta)} (${fmtSignedPct(d.deltaPct, 2)})</td>
          </tr>`;
      }).join('') : '';

      const uniqueRowHtml = showUniqueSection ? (() => {
        const du120 = Number(uniqueImpact.deltaUnique120Pct ?? 0);
        const cls = du120 > 1e-6 ? 'positive' : du120 < -1e-6 ? 'negative' : 'muted';
        return `
          <tr style="background:rgba(52,211,153,0.05)">
            <th>무기 고유 옵션 배율 (120초)</th>
            <td>${Number(uniqueImpact.beforeMult120 ?? 1).toFixed(3)}×</td>
            <td>${Number(uniqueImpact.afterMult120 ?? 1).toFixed(3)}×</td>
            <td class="metric-val ${cls}">${fmtSignedPct(du120, 2)}</td>
          </tr>`;
      })() : '';

      const rows = [
        ['물리 공격력', before.phys_atk, after.phys_atk, ''],
        ['마법 공격력', before.mag_atk, after.mag_atk, ''],
        ['공격 속도', before.atk_speed, after.atk_speed, '회/초'],
        ['치명타 확률', before.crit_chance * 100, after.crit_chance * 100, '%'],
        ['치명타 피해', before.crit_mult * 100, after.crit_mult * 100, '%'],
        ['특성 피해 증가', before.aspect_out * 100, after.aspect_out * 100, '%'],
        ['보스 대상 피해', before.boss_dmg * 100, after.boss_dmg * 100, '%'],
        ['전환 후 쿨감', before.cdr * 100, after.cdr * 100, '%'],
        ['각인 최종 피해 보너스', swap.before.engravingFinalPct, swap.after.engravingFinalPct, '%'],
      ];

      // 현재 장착 A(및 교체 B 선택 시) 기준 Lv.99(490pt) 최적 스탯 포인트 배치 계산
      let charAllocA = null;
      try {
        const draftA = buildDraft(charDpsTarget === 'rift' ? 'rift' : 'worldBoss');
        if (draftA?.swap?.equipped && fields.character.value) {
          charAllocA = optimizeStatAllocationDirect({
            heroId: fields.character.value,
            targetLevel: 99,
            currentLevel: numeric(fields.level.value) ?? 99,
            target: charDpsTarget,
            equipped: draftA.swap.equipped,
            otherModifiers: draftA.swap.otherModifiers || [],
            limitBreak: saveStore.parsed?.meta?.gacha?.limits?.[fields.character.value] ?? 0,
            activeLoadout,
            currentAlloc: draftA.swap.allocated || null,
          });
        }
      } catch { charAllocA = null; }

      const armorSetBlockHtml = renderArmorSetComparisonBlockHtml(swap, eqItemNow, candItemNow, fields.gearSlot.value, dpsEval);

      resultHost.innerHTML = `
        ${showUniqueSection ? renderUniqueComparisonBlockHtml(uniqueImpact, charDpsTarget, activeLoadout) : ''}
        ${armorSetBlockHtml}
        <div class="dps-scroll">
          <table>
            <thead><tr><th>지표 · 능력치</th><th>현재 A</th><th>교체 B</th><th>변화량 (Δ)</th></tr></thead>
            <tbody>
              ${dpsRowsHtml}
              ${uniqueRowHtml}
              ${rows.map(([name, a, b, u]) => {
                const d = b - a;
                const cls = d > 1e-6 ? 'positive' : d < -1e-6 ? 'negative' : 'muted';
                return `
                  <tr>
                    <th>${name}</th>
                    <td>${numFmt.format(a)}${u}</td>
                    <td>${numFmt.format(b)}${u}</td>
                    <td class="metric-val ${cls}">${d > 0 ? '+' : ''}${numFmt.format(d)}${u}</td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
        ${charAllocA ? renderOptimalStatAllocationCardHtml(charAllocA, {
          titleSuffix: `현재 장비 A · ${charDpsTarget === 'rift' ? '대균열' : '단일 보스'}`,
          showApplyBtn: true,
          applyBtnId: 'apply-opt-alloc-btn',
        }) : ''}`;

      if (charAllocA) {
        resultHost.querySelector('#apply-opt-alloc-btn')?.addEventListener('click', () => {
          fields.level.value = '99';
          for (const k of Object.keys(investNames)) {
            const inp = fields.namedItem('alloc-' + k);
            if (inp) inp.value = String(charAllocA.optimalAlloc[k] ?? 0);
          }
          if (context && typeof context === 'object') {
            context = { ...context, level: 99, allocated: { ...charAllocA.optimalAlloc } };
          }
          render();
        });
      }
    } else {
      const swapIssues = Array.isArray(swap?.issues) ? swap.issues : [];
      const hasAnyGear = Boolean(fields.character.value && (readItem('equipped').baseId || readItem('candidate').baseId));
      const issueReasons = hasAnyGear && swapIssues.length ? formatSwapIssuesKo(swapIssues) : [];
      pill.textContent = issueReasons.length ? '입력 확인 필요' : '입력 대기';
      resultHost.innerHTML = `
        ${issueReasons.length ? `
          <div class="crit-cap-alert" style="margin:0" role="alert">
            <strong>비교 조건을 확인해 주세요</strong>
            <ul style="margin:4px 0 0 16px;padding:0;list-style:disc;display:flex;flex-direction:column;gap:2px">
              ${issueReasons.map(msg => `<li>${esc(msg)}</li>`).join('')}
            </ul>
          </div>` : ''}
        <p style="font-size:12.5px;color:var(--ink-secondary)">캐릭터·레벨과 A/B 장비 종류·등급을 선택하거나 상단의 <strong>앨리스 무기 교체 예시 불러오기</strong>를 눌러 즉시 비교해 보세요.</p>`;
    }
  } else if (mode === 'character' && fields.comparisonType.value === 'maximum') {
    const ml = views[0].maxLines;
    pill.textContent = ml.status === 'ready' ? `${ml.rows.length}종 한 줄` : '부위 선택';
    if (ml.status === 'ready') {
      resultHost.innerHTML = `
        <div class="dps-scroll">
          <table>
            <thead><tr><th>99제 초월 옵션</th><th>강화 전 최고</th><th>+${ml.enhancement ?? 0}강 최고</th></tr></thead>
            <tbody>
              ${ml.rows.map(r => {
                const u = r.unit === 'percent' ? '%' : '';
                return `<tr><th>${r.name}</th><td>${numFmt.format(r.baseMax)}${u}</td><td>${r.effectiveMax != null ? numFmt.format(r.effectiveMax) + u : '—'}</td></tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>`;
    }
  } else {
    pill.textContent = '컷 근거 대기';
    resultHost.innerHTML = `<p style="font-size:12.5px;color:var(--ink-secondary)">${screens[screenIds[mode]]} · 클리어 실측 근거와 컷 산정 기준 확정 시 자동 연결됩니다.</p>`;
  }

  if (onSubmit && views[0].issues?.length) {
    evHost.innerHTML += `<p style="color:var(--accent-warning)">검증 알림: ${views[0].issues.map(i => `${i.field}(${i.code})`).join(', ')}</p>`;
  }
}

async function loadJsonDocument(doc, sourceLabel) {
  if (!['1.11.1', '1.12.1', '1.12.2', '1.12.3', '1.13.0', '1.14.0', '1.15.0', '1.16.0'].includes(String(doc.gameVersion)) || !['101', '102', '104', '105', '106', '107', '108', '109', '110', '111', String(release)].includes(String(doc.release))) {
    throw new Error('OBT 1.11.1 ~ 1.16.0 기록만 불러올 수 있습니다.');
  }
  const raw = doc.swap ?? (doc.equipped ? doc : null);
  const slot = raw?.slot || doc.maxLineSlot || 'weapon';
  const hero = doc.heroId ?? raw?.heroId;
  const level = numeric(doc.level ?? raw?.level) ?? 99;
  const item = raw?.equipped?.[slot];

  context = {
    heroId: hero,
    level,
    fromSave: false,
    activeLoadout: Array.isArray(doc.activeLoadout) ? doc.activeLoadout : null,
    swap: raw,
    hitRecords: doc.hitRecords,
    effectiveDamage: doc.effectiveDamage,
    maxLineReferenceKey: doc.maxLineReferenceKey,
    maxLineTerms: doc.maxLineTerms,
    maxLineSlot: doc.maxLineSlot ?? slot,
    maxLineEnhancement: numeric(doc.maxLineEnhancement ?? item?.enhancement) ?? 0,
  };

  fields.character.value = hero;
  fields.level.value = level;
  fields.gearSlot.value = slot;
  fields.enhancement.value = context.maxLineEnhancement;
  if (raw?.allocated) {
    for (const [k, v] of Object.entries(raw.allocated)) {
      const inp = fields.namedItem('alloc-' + k);
      if (inp) inp.value = v ?? 0;
    }
  }
  loadSide('equipped', item);
  loadSide('candidate', raw?.candidate);
  fields.comparisonType.value = 'replacement';
  document.querySelectorAll('[data-comp-type]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.compType === 'replacement')));
  document.getElementById('context-state').textContent = `불러옴 · ${sourceLabel}`;
  showInputs();
  render();
}

document.getElementById('sample-swap').addEventListener('click', async () => {
  if (mode !== 'character') location.hash = '#character';
  try {
    const res = await fetch('../data/example-alice.json');
    if (!res.ok) throw new Error('예시 파일을 찾을 수 없습니다.');
    await loadJsonDocument(await res.json(), '앨리스 무기 교체 예시 (거인 사냥 → 꼬리별 귀환 + 월식 굴절 5각)');
  } catch (err) {
    document.getElementById('context-state').textContent = err.message;
  }
});

document.getElementById('context-file').addEventListener('change', async e => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    await loadJsonDocument(JSON.parse(await file.text()), file.name);
  } catch (err) {
    document.getElementById('context-state').textContent = err.message || 'JSON 형식 오류';
  }
});

document.getElementById('export-json').addEventListener('click', () => {
  const payload = {
    gameVersion: '1.16.0',
    release,
    heroId: fields.character.value,
    level: numeric(fields.level.value) ?? 99,
    swap: {
      slot: fields.gearSlot.value,
      equipped: { [fields.gearSlot.value]: readItem('equipped') },
      candidate: readItem('candidate'),
    },
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `voxelgg-swap-${payload.heroId || 'custom'}.json`;
  a.click();
});

function normalizeConversionItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.baseId) return raw;
  // Support compact raw save.json item keys fallback if needed
  const lines = Array.isArray(raw.lines)
    ? raw.lines
    : (Array.isArray(raw.affixes) ? raw.affixes : []);
  return {
    baseId: raw.baseId || raw.b || '',
    itemLevel: raw.itemLevel ?? raw.l ?? 99,
    grade: raw.grade ?? raw.t ?? 6,
    enhancement: raw.enhancement ?? raw.e ?? 0,
    setId: raw.setId ?? raw.s ?? null,
    uniqueId: raw.uniqueId ?? raw.u ?? null,
    engravings: Array.isArray(raw.engravings) ? raw.engravings : [],
    seals: Array.isArray(raw.seals) ? raw.seals : [],
    lines,
  };
}

function injectSaveSwapIntoConversion(payload) {
  if (!payload?.heroId) return;
  const slot = payload.slot || 'weapon';
  const heroId = payload.heroId;
  const level = Number(payload.level ?? 99);
  const eqItem = normalizeConversionItem(payload.equippedItem);
  const candItem = normalizeConversionItem(payload.candidateItem || payload.equippedItem);

  const resolvedLoadout = Array.isArray(payload.activeLoadout)
    ? payload.activeLoadout
    : (saveStore.parsed?.progress?.[heroId]?.activeLoadout ?? null);
  const progTr = saveStore.parsed?.progress?.[heroId]?.tr || null;
  const resolvedTrLevel = Number(payload.trLevel ?? progTr?.level ?? 0);
  const resolvedTrAlloc = payload.trAlloc && typeof payload.trAlloc === 'object'
    ? payload.trAlloc
    : (progTr?.alloc && typeof progTr.alloc === 'object' ? progTr.alloc : {});

  context = {
    heroId,
    level,
    trLevel: resolvedTrLevel,
    trAlloc: { ...resolvedTrAlloc },
    fromSave: true,
    activeLoadout: resolvedLoadout,
    swap: {
      allocated: payload.allocated || undefined,
      otherModifiers: payload.otherModifiers || [],
      nonTrOtherModifiers: Array.isArray(payload.nonTrOtherModifiers) ? payload.nonTrOtherModifiers : null,
      slot,
      equipped: { ...(payload.allEquipped || {}), [slot]: eqItem },
      candidate: candItem,
    },
    maxLineSlot: slot,
    maxLineEnhancement: Number(eqItem?.enhancement ?? 0),
  };

  fields.character.value = heroId;
  fields.level.value = level;
  setTrFormValues(resolvedTrLevel, resolvedTrAlloc);
  updateTrFormStatus();
  fields.gearSlot.value = slot;
  fields.enhancement.value = Number(eqItem?.enhancement ?? 0);

  if (payload.allocated) {
    for (const [k, v] of Object.entries(payload.allocated)) {
      const inp = fields.namedItem('alloc-' + k);
      if (inp) inp.value = v ?? 0;
    }
  }

  // Fill current stat window from displayStats (matches statFields keys directly)
  if (payload.actualStats) {
    for (const [k, v] of Object.entries(payload.actualStats)) {
      const inp = fields.namedItem('stat-' + k);
      if (inp && v != null && Number.isFinite(Number(v))) {
        inp.value = String(Number(Number(v).toFixed(4)));
      }
    }
  }

  for (const role of ['equipped', 'candidate']) refreshItem(role);
  loadSide('equipped', eqItem);
  loadSide('candidate', candItem);
  fields.comparisonType.value = 'replacement';
  document.querySelectorAll('[data-comp-type]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.compType === 'replacement')));
  document.getElementById('context-state').textContent = `연동됨 · ${payload.sourceLabel || `${heroId} (${SLOT_LABELS[slot] || slot})`}`;

  if (location.hash !== '#character') {
    location.hash = '#character';
  } else {
    showInputs();
    render();
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}

/* --------------------------------------------------------------------------
   4th Tab: My All-Out War 5-Stage Personal Recommendation + Hero Drill-Down
   -------------------------------------------------------------------------- */
let convCatalog = null;
let convHeroesById = new Map();
let convAlloutBundle = null;
let convRiftPartiesRows = null;
let selectedMyAoHeroId = null;

async function ensureRiftPartiesRows() {
  if (convRiftPartiesRows !== null) return convRiftPartiesRows;
  try {
    const res = await fetch('../data/sim/parties-s1plus-index.json', { cache: 'no-cache' });
    if (res.ok) {
      const json = await res.json();
      convRiftPartiesRows = Array.isArray(json?.rows) ? json.rows : [];
    } else {
      convRiftPartiesRows = [];
    }
  } catch {
    convRiftPartiesRows = [];
  }
  return convRiftPartiesRows;
}

async function ensureAlloutDeps() {
  if (!convCatalog) {
    try {
      const res = await fetch('../data/catalog.json', { cache: 'no-cache' });
      if (res.ok) {
        convCatalog = await res.json();
        convHeroesById = new Map((convCatalog.heroes || []).map(h => [
          h.id,
          { ...h, portrait: h.portrait ? h.portrait.replace(/^\.\//, '../') : `../assets/portraits/${h.id}.webp` },
        ]));
      }
    } catch { /* fallback to spec-conversion heroes */ }
  }
}

function convAvatarHtml(heroId, size = 'sm') {
  const h = convHeroesById.get(heroId) || heroes.find(x => x.id === heroId) || { id: heroId, name: heroId };
  const initial = h.name ? h.name[0] : '?';
  const aspect = h.aspect ? ` data-aspect="${esc(h.aspect)}"` : '';
  const img = h.portrait ? `<img src="${esc(h.portrait)}" alt="" loading="lazy" onerror="this.remove()">` : '';
  return `<span class="avatar ${size}"${aspect} aria-hidden="true">${esc(initial)}${img}</span>`;
}

async function renderMyAlloutView() {
  const host = document.getElementById('my-allout-workspace');
  if (!host) return;
  host.innerHTML = `<div class="empty-box"><p>내 보유 캐릭터 기준 5속성 총력전 추천 구성을 불러오는 중입니다...</p></div>`;

  await ensureAlloutDeps();

  if (!saveStore.isLinked) {
    const lp = saveStore.localPreview;
    host.innerHTML = `
      <section class="save-dropzone">
        <span class="trust-badge">로컬 전용 · 서버 전송 없음</span>
        <h2 style="font-size:17px">내 보유 캐릭터 기준 5속성 총력전 1·2파티 추천</h2>
        <p style="font-size:13px;color:var(--ink-secondary);max-width:56ch">
          복셀피아 <code>save.json</code>을 연동하면 현재 보유 캐릭터와 실제 육성·장비셋 기준으로 5개 총력전(피의 사냥터 ~ 별이 지는 바다) 비중복 8인 파티를 추천하고,
          추천된 캐릭터를 클릭해 <strong>6대 스탯 효율(실전 공속 포함) · 가방/창고 강화·재련 업그레이드 → A→B 교체 환산</strong>까지 한 번에 이어서 분석할 수 있습니다.
        </p>
        <div class="save-actions-row">
          <button type="button" class="btn-primary" id="myao-local-auto">세이브본 수집 (%APPDATA%\\Voxelpia)</button>
          <button type="button" class="btn-ghost" id="myao-open-modal">다른 폴더 / 파일 선택</button>
        </div>
      </section>`;
    host.querySelector('#myao-local-auto')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = '세이브본 수집 중...';
      const res = await saveStore.collectDefaultSave();
      if (!res?.ok && res?.code !== 'ABORTED') {
        btn.disabled = false;
        btn.textContent = '세이브본 수집 (%APPDATA%\\Voxelpia)';
        openSaveModal({ reason: res?.message, onSynced: () => renderMyAlloutView() });
      } else if (res?.ok) {
        renderMyAlloutView();
      } else {
        btn.disabled = false;
        btn.textContent = '세이브본 수집 (%APPDATA%\\Voxelpia)';
      }
    });
    host.querySelector('#myao-open-modal')?.addEventListener('click', () => {
      openSaveModal({ onSynced: () => renderMyAlloutView() });
    });
    return;
  }

  const recs = saveStore.recommendMyAlloutParties(convAlloutBundle, convHeroesById) || [];
  const ownedIds = saveStore.parsed?.ownedHeroIds || [];
  if (!selectedMyAoHeroId || !ownedIds.includes(selectedMyAoHeroId)) {
    const firstMember = recs.find(r => r.bestPair)?.bestPair?.party1?.members?.[0];
    selectedMyAoHeroId = firstMember || ownedIds[0] || null;
  }

  const renderMemberButtons = (members, heroPowerMap) => (members || []).map((id, idx) => {
    const h = convHeroesById.get(id) || heroes.find(x => x.id === id) || { id, name: id };
    const lv = heroPowerMap?.get(id)?.level ?? saveStore.parsed?.heroes?.[id]?.level ?? 1;
    return `
      <button type="button" class="my-ao-hero-btn" data-my-ao-hero="${esc(id)}" aria-pressed="${id === selectedMyAoHeroId}" title="${esc(h.name)} 클릭 시 6대 스탯 효율 및 가방 업그레이드 분석">
        ${convAvatarHtml(id, 'sm')}
        <span>${idx === 0 ? '★' : ''}${esc(h.name)}</span>
        <span class="num" style="font-size:10px;color:var(--ink-muted)">Lv.${lv}</span>
      </button>`;
  }).join('');

  host.innerHTML = `
    <div class="my-ao-split">
      <!-- Left: 5-Stage Personal Recommended 1P + 2P (Disjoint 8 Heroes) -->
      <div class="my-ao-stage-list">
        ${!convAlloutBundle?.hasData ? `
          <div class="notice-banner">
            <div>
              <strong>총력전 시뮬 데이터(<code>allout-parties-index.json</code>) 집계 대기 중</strong>
              <p style="margin-top:3px;color:var(--ink-secondary)">전수 시뮬 완료 전에도 보유 캐릭터를 클릭해 우측에서 6대 스탯 효율·가방 업그레이드 분석과 A→B 환산 주입을 바로 사용할 수 있습니다.</p>
            </div>
          </div>` : ''}

        ${recs.map(r => {
          const st = r.stage;
          const pair = r.bestPair;
          return `
            <article class="my-ao-card">
              <div class="my-ao-card-head">
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                  <strong style="font-size:14.5px">${esc(st.name)}</strong>
                  <span class="code-id">${esc(st.weekday || st.id.toUpperCase())}</span>
                  <span style="font-size:11.5px;color:var(--ink-secondary)">1R 약점 ${aspectTag(Array.isArray(st.slot1?.weak) ? st.slot1.weak[0] : st.slot1?.weak)} · 2R 약점 ${aspectTag(Array.isArray(st.slot2?.weak) ? st.slot2.weak[0] : st.slot2?.weak)}</span>
                  ${r.matchMode ? `<span class="meta-pill ${r.matchMode === 'exactSim' ? 'status-live' : ''}">${r.matchMode === 'exactSim' ? '실측 시뮬' : r.matchMode === 'hybridFallback' ? '하이브리드' : '상성 추천'}</span>` : ''}
                </div>
                ${pair ? `
                  <div style="display:flex;gap:6px;flex-wrap:wrap">
                    ${pair.estClearTimeSec != null ? `<span class="meta-pill status-live">예상 합산 <strong>${fmtSec(pair.estClearTimeSec)}</strong></span>` : ''}
                    ${pair.combinedDps ? `<span class="meta-pill">합산 DPS <strong class="num">${fmtDps(pair.combinedDps)}</strong></span>` : ''}
                  </div>` : ''}
              </div>

              ${pair ? `
                <div class="pair8-parties">
                  <div class="pair8-slot-box">
                    <div class="pair8-slot-head">
                      <span><strong>1파티</strong> (클릭하여 스탯·장비 분석)</span>
                      <span class="num">${pair.party1?.clearTimeSec != null ? fmtSec(pair.party1.clearTimeSec) : ''}</span>
                    </div>
                    <div class="my-ao-party-grid">${renderMemberButtons(pair.party1?.members, r.heroPowerMap)}</div>
                  </div>
                  <div class="pair8-slot-box">
                    <div class="pair8-slot-head">
                      <span><strong>2파티</strong> (1파티와 비중복)</span>
                      <span class="num">${pair.party2?.clearTimeSec != null ? fmtSec(pair.party2.clearTimeSec) : ''}</span>
                    </div>
                    <div class="my-ao-party-grid">${renderMemberButtons(pair.party2?.members, r.heroPowerMap)}</div>
                  </div>
                </div>` : `
                <div style="font-size:12px;color:var(--ink-secondary);padding:8px;background:var(--bg-canvas);border-radius:5px">
                  ${esc(r.fallbackNote || '보유 캐릭터 기준 추천 조합 데이터가 아직 준비 중입니다.')}
                </div>`}
            </article>`;
        }).join('')}

        ${!recs.some(r => r.bestPair) && ownedIds.length ? `
          <section class="panel">
            <div class="panel-head"><h2>내 보유 캐릭터 빠른 선택 (${ownedIds.length}명)</h2></div>
            <div style="padding:10px;display:grid;grid-template-columns:repeat(auto-fill,minmax(72px,1fr));gap:6px">
              ${renderMemberButtons(ownedIds, null)}
            </div>
          </section>` : ''}
      </div>

      <!-- Right: Sticky Hero Drill-Down (5 Stat Efficiencies + Bag/Stash Upgrades -> 1-Click A->B) -->
      <aside class="conv-right">
        <section class="panel conv-sticky" id="my-ao-drilldown">
          <div class="empty-box"><p>추천 파티에서 캐릭터를 선택하세요.</p></div>
        </section>
      </aside>
    </div>`;

  host.querySelectorAll('[data-my-ao-hero]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedMyAoHeroId = btn.dataset.myAoHero;
      host.querySelectorAll('[data-my-ao-hero]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.myAoHero === selectedMyAoHeroId)));
      renderMyAlloutDrilldown(selectedMyAoHeroId);
    });
  });

  if (selectedMyAoHeroId) {
    await renderMyAlloutDrilldown(selectedMyAoHeroId);
  }
}

async function renderMyAlloutDrilldown(heroId) {
  const panel = document.getElementById('my-ao-drilldown');
  if (!panel || !heroId) return;
  const h = convHeroesById.get(heroId) || heroes.find(x => x.id === heroId) || { id: heroId, name: heroId };
  const heroRec = saveStore.parsed?.heroes?.[heroId];

  panel.innerHTML = `
    <div class="panel-head">
      <h2>${convAvatarHtml(heroId, 'sm')} <span>${esc(h.name)} · 스탯·장비 진단</span></h2>
      <span class="count-pill">Lv.${esc(heroRec?.level ?? 99)}</span>
    </div>
    <div class="empty-box" style="padding:20px"><p>6대 스탯 효율 및 가방·창고 업그레이드 계산 중...</p></div>`;

  const analysis = await saveStore.getHeroAnalysis(heroId);
  const actual = analysis?.actualStats;
  const stats = actual?.stats || actual?.finalStats || null;
  const eff = analysis?.statEfficiencies;
  const rawMetrics = eff?.stats || eff?.metrics || eff?.efficiencies || [];
  const critStatus = eff?.critStatus || actual?.critStatus || null;
  const critWarn = (eff?.critWarning || critStatus?.capped || critStatus?.overcapped)
    ? {
        capped: true,
        overflowPct: critStatus?.wastedCritPct ?? 0,
        currentPct: critStatus?.rawCritPct ?? critStatus?.effectiveCritPct,
        capPct: 100,
        message: eff?.critWarning,
      }
    : null;
  const rawCands = Array.isArray(analysis?.bagUpgrades)
    ? analysis.bagUpgrades
    : (analysis?.bagUpgrades?.topUpgrades || analysis?.bagUpgrades?.candidates || analysis?.bagUpgrades?.upgrades || []);

  const maxEff = Math.max(0.01, ...rawMetrics.map(m => Math.abs(Number(m.maxLine99Enh15?.delta120Pct ?? m.unit?.delta120Pct ?? m.deltaPct120PerMaxLine ?? 0))));

  panel.innerHTML = `
    <div class="panel-head">
      <h2 style="gap:6px">${convAvatarHtml(heroId, 'sm')} <span>${esc(h.name)} · Lv.${esc(heroRec?.level ?? 99)}</span></h2>
      <button type="button" class="btn-xs" id="drill-open-char">A→B 기본 불러오기</button>
    </div>

    <div class="conv-body" style="display:flex;flex-direction:column;gap:12px">
      ${!analysis?.engineReady ? `
        <div class="notice-banner" style="font-size:12px">
          <span>상세 계산 엔진(<code>save-sync-engine.mjs</code>) 로딩 대기 중입니다.</span>
        </div>` : ''}

      <!-- 6 Core Stat Efficiencies (with Real Attack Speed Attenuation Bar) -->
      <div>
        <div style="font-size:12px;font-weight:700;color:var(--ink-secondary);margin-bottom:6px">6대 스탯 상승 효율 (실전 공속 포함 · 99제 +15강 1줄)</div>
        ${renderSixStatEfficienciesHtml(eff, actual, true)}
      </div>

      <!-- Bag/Stash Upgrade Candidates TOP 5 -->
      <div style="border-top:1px solid var(--border-hairline);padding-top:10px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <strong style="font-size:12.5px">가방·창고 강화/재련 업그레이드 TOP</strong>
          <a class="btn-xs" href="#account/${encodeURIComponent(heroId)}">전체 보기</a>
        </div>
        ${rawCands.length ? `
          <div style="display:flex;flex-direction:column;gap:8px">
            ${rawCands.slice(0, 5).map((c, idx) => {
              const slot = c.slot || c.item?.slot || 'weapon';
              const it = c.item || c.candidate || {};
              const name = it.displayName || it.name || it.label || convCatalog?.bases?.[it.baseId || it.b] || it.baseId || it.b || '장비';
              const dAsIs = c.asIs?.delta120Pct ?? c.asIs?.deltaPct120 ?? null;
              const dUp = c.enhancedAndReforged?.delta120Pct ?? c.upgraded?.deltaPct120 ?? null;
              const dFair = c.fairCeiling?.delta120Pct ?? dUp;
              const isCeilUp = c.fairCeiling ? Boolean(c.fairCeiling.isCeilingUpgrade) : (Number(dFair) > 0.05);
              const isImmOnly = Boolean(c.fairCeiling?.isImmediateOnly);
              const rf = c.enhancedAndReforged?.recommendedReforge;
              const recAff = rf?.toText ? [`${rf.fromText || ''} → ${rf.toText}`] : (c.recommendedAffixes || []);
              const work = c.workSummary || (Array.isArray(c.workSteps) ? c.workSteps.join(' · ') : '');
              const linesBrief = Array.isArray(it.lines) ? it.lines.map(l => `${l.name || l.affixId} ${l.fmt === 'pct' ? `+${Number(l.displayEffective ?? 0).toFixed(1)}%` : `+${Math.round(Number(l.displayEffective ?? 0))}`}`).join(' · ') : '';
              return `
                <div class="my-ao-cand-card">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
                    <div>
                      <span class="code-id">${esc(SLOT_LABELS[slot] || slot)}</span>
                      <strong style="margin-left:4px">${esc(name)}</strong>
                      ${isImmOnly ? '<span class="role-pill" style="margin-left:4px;color:var(--accent-warning);border-color:var(--accent-warning)">임시 교체</span>' : (isCeilUp ? '<span class="role-pill" style="margin-left:4px;color:var(--accent-positive)">천장 우위</span>' : '')}
                    </div>
                    <span class="num" style="color:${isCeilUp ? 'var(--accent-positive)' : 'var(--accent-warning)'};font-weight:800">${isImmOnly ? (dAsIs != null ? fmtSignedPct(dAsIs, 2) : '—') : (dFair != null ? fmtSignedPct(dFair, 2) : '—')}</span>
                  </div>
                  ${linesBrief ? `<div style="font-size:10.5px;color:var(--ink-muted)">보유 부옵: ${esc(linesBrief)}</div>` : ''}
                  <div style="font-size:11px;color:var(--ink-secondary);display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px">
                    <span>그대로 ${dAsIs != null ? fmtSignedPct(dAsIs, 2) : '—'} · 동조건(+15·재련) 천장 ${dFair != null ? fmtSignedPct(dFair, 2) : '—'}</span>
                    ${work ? `<span>${esc(work)}</span>` : ''}
                  </div>
                  ${renderUpgradeUniqueBadgesHtml(slot, c.uniqueImpact || c.enhancedAndReforged?.uniqueImpact, it)}
                  ${recAff.length ? `
                    <div class="affix-chip-list">
                      ${recAff.map(a => `<span class="affix-chip is-recommended">${esc(typeof a === 'string' ? a : (a.name || a.affixId))}</span>`).join('')}
                    </div>` : ''}
                  <div style="display:flex;gap:6px;margin-top:2px">
                    <button type="button" class="btn-xs" data-drill-ab="${idx}" data-drill-mode="asis" style="flex:1">그대로 A→B</button>
                    <button type="button" class="btn-primary" data-drill-ab="${idx}" data-drill-mode="upgraded" style="flex:1;min-height:26px;font-size:11.5px;padding:0 8px">동조건(+15·재련) A→B</button>
                  </div>
                </div>`;
            }).join('')}
          </div>` : `<p style="font-size:12px;color:var(--ink-muted)">${analysis?.engineReady ? '현재 장착보다 높은 가방·창고 후보가 없습니다.' : '엔진 연결 후 업그레이드 후보가 표시됩니다.'}</p>`}
      </div>
    </div>`;

  panel.querySelector('#drill-open-char')?.addEventListener('click', () => {
    const eqW = actual?.conversionInput?.equipped?.weapon || heroRec?.equipped?.weapon?.conversionItem || heroRec?.equipped?.weapon || null;
    injectSaveSwapIntoConversion({
      heroId,
      level: heroRec?.level ?? 99,
      trLevel: actual?.conversionInput?.trLevel ?? heroRec?.trLevel ?? 0,
      trAlloc: actual?.conversionInput?.trAlloc ?? heroRec?.trAlloc ?? {},
      slot: 'weapon',
      equippedItem: eqW,
      candidateItem: eqW,
      allEquipped: actual?.conversionInput?.equipped || heroRec?.equipped,
      allocated: actual?.conversionInput?.allocated || heroRec?.alloc,
      otherModifiers: actual?.conversionInput?.otherModifiers || [],
      nonTrOtherModifiers: actual?.conversionInput?.nonTrOtherModifiers || null,
      actualStats: actual?.displayStats || null,
      activeLoadout: saveStore.parsed?.progress?.[heroId]?.activeLoadout ?? null,
      sourceLabel: `${h.name} 현재 장착`,
    });
  });

  panel.querySelectorAll('[data-primary-eff-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      primaryEffMode = btn.dataset.primaryEffMode === 'equip' ? 'equip' : 'invest';
      renderMyAlloutDrilldown(heroId);
    });
  });

  panel.querySelectorAll('[data-tr-eff-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      trEffFilter = btn.dataset.trEffFilter === 'all' ? 'all' : 'open';
      renderMyAlloutDrilldown(heroId);
    });
  });

  panel.querySelectorAll('[data-drill-ab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const c = rawCands[Number(btn.dataset.drillAb)];
      if (!c) return;
      const modeKind = btn.dataset.drillMode;
      const slot = c.slot || c.item?.slot || 'weapon';
      const cp = c.conversionSwapPayload || c.conversionPayload || {};
      const candItem = modeKind === 'asis'
        ? (cp.asIsCandidate || c.item?.conversionItem || c.item)
        : (cp.reforgedCandidate || cp.maxPotentialCandidate || c.enhancedAndReforged?.simulatedItem?.conversionItem || cp.asIsCandidate || c.item?.conversionItem || c.item);
      const eqItem = modeKind === 'asis'
        ? (actual?.conversionInput?.equipped?.[slot] || c.equippedItem?.conversionItem || heroRec?.equipped?.[slot]?.conversionItem || c.equippedItem || null)
        : (cp.equippedReforged || actual?.conversionInput?.equipped?.[slot] || c.equippedItem?.conversionItem || heroRec?.equipped?.[slot]?.conversionItem || c.equippedItem || null);
      injectSaveSwapIntoConversion({
        heroId,
        level: cp.level ?? heroRec?.level ?? 99,
        trLevel: actual?.conversionInput?.trLevel ?? heroRec?.trLevel ?? 0,
        trAlloc: actual?.conversionInput?.trAlloc ?? heroRec?.trAlloc ?? {},
        slot,
        equippedItem: eqItem,
        candidateItem: candItem,
        allEquipped: actual?.conversionInput?.equipped || null,
        allocated: actual?.conversionInput?.allocated || heroRec?.alloc,
        otherModifiers: actual?.conversionInput?.otherModifiers || [],
        nonTrOtherModifiers: actual?.conversionInput?.nonTrOtherModifiers || null,
        actualStats: actual?.displayStats || null,
        activeLoadout: cp.activeLoadout ?? saveStore.parsed?.progress?.[heroId]?.activeLoadout ?? null,
        sourceLabel: `${h.name} ${SLOT_LABELS[slot] || slot} (${modeKind === 'asis' ? '그대로' : '동조건 +15·재련 비교'})`,
      });
    });
  });
}

/* --------------------------------------------------------------------------
   Shared 6-Stat Efficiency Renderer (Proposal A: Real Attack Speed Attenuation Bar)
   -------------------------------------------------------------------------- */
const ACCT_SLOT_ORDER = ['weapon', 'helmet', 'armor', 'gloves', 'boots', 'accessory'];

function normalizeStatMetrics(eff) {
  if (!eff) return [];
  const rawList = Array.isArray(eff.stats)
    ? eff.stats
    : (Array.isArray(eff.metrics) ? eff.metrics : (Array.isArray(eff.efficiencies) ? eff.efficiencies : []));
  return rawList.map(m => {
    const key = m.key || m.id || '';
    const isAs = key === 'attackSpeed' || key === 'atk_speed' || key === 'atkSpeed';
    const d120Max = m.maxLine99Enh15?.delta120Pct ?? m.maxLine99Base?.delta120Pct ?? m.deltaPct120PerMaxLine ?? null;
    const d30Max = m.maxLine99Enh15?.delta30Pct ?? m.maxLine99Base?.delta30Pct ?? m.deltaPct30PerMaxLine ?? null;
    const d120Unit = m.unit?.delta120Pct ?? m.deltaPct120PerUnit ?? m.delta120Pct ?? null;
    const d30Unit = m.unit?.delta30Pct ?? m.deltaPct30PerUnit ?? m.delta30Pct ?? null;
    const realWeight = m.realAttackSpeedWeight ?? m.realWeight ?? m.effectiveWeight ?? eff?.atkSpeedProfile?.realAttackSpeedWeight ?? null;
    const theoretical120 = m.maxLine99Enh15?.theoreticalDelta120Pct
      ?? m.maxLine99Base?.theoreticalDelta120Pct
      ?? m.theoreticalMaxLine120Pct
      ?? m.theoreticalDelta120Pct
      ?? (isAs && d120Max != null && realWeight != null && Number(realWeight) > 0.02 ? Number(d120Max) / Number(realWeight) : null);
    return {
      key,
      isAs,
      label: m.label || m.name || (isAs ? '공격 속도 (실전)' : key) || '스탯',
      currentDisplay: m.currentDisplay || '',
      unitStepLabel: m.unitLabel || m.unitStepLabel || m.stepLabel || '',
      delta120Unit: d120Unit,
      delta30Unit: d30Unit,
      maxLineLabel: m.maxLine99Enh15?.amountLabel || m.maxLine99Base?.amountLabel || m.maxLine99Label || '99제 +15 1줄',
      delta120Max: d120Max,
      delta30Max: d30Max,
      theoretical120,
      realWeight,
      theoreticalWeight: m.theoreticalAttackSpeedWeight ?? eff?.atkSpeedProfile?.theoreticalWeight ?? null,
      downtimeAttenuationPct: m.downtimeAttenuationPct ?? eff?.atkSpeedProfile?.downtimeAttenuationPct ?? null,
      aspdTier: m.aspdTier ?? eff?.atkSpeedProfile?.tier ?? null,
      aspdTierLabel: m.aspdTierLabel ?? eff?.atkSpeedProfile?.tierLabel ?? '',
      reason: m.reason || eff?.atkSpeedProfile?.reason || '',
      note: m.warning || m.note || '',
      capped: Boolean(m.capMeta?.capped || m.capMeta?.overcapped || m.capped || m.isCapped),
      capMeta: m.capMeta || null,
    };
  });
}

function renderSixStatEfficienciesHtml(eff, actual, compact = false) {
  const effList = normalizeStatMetrics(eff);
  if (!effList.length) {
    return `<div class="empty-box" style="padding:${compact ? '12px' : '20px'}"><p style="font-size:12px">6대 스탯(공% · 고정공 · 치확 · 치뎀 · 보뎀 · 실전 공속) 효율 계산 대기 중입니다.</p></div>`;
  }

  const maxEff120 = Math.max(
    0.01,
    ...effList.map(m => Math.abs(Number(m.delta120Max ?? m.delta120Unit ?? 0))),
    ...effList.filter(m => m.isAs && m.theoretical120 != null).map(m => Math.min(Math.abs(Number(m.theoretical120)), 25)),
  );

  const critStatus = eff?.critStatus || actual?.critStatus || null;
  const critWarnMsg = eff?.critWarning || null;
  const critWarn = (critWarnMsg || critStatus?.capped || critStatus?.overcapped)
    ? {
        overflowPct: critStatus?.wastedCritPct ?? 0,
        currentPct: critStatus?.rawCritPct ?? critStatus?.effectiveCritPct,
        capPct: 100,
        message: critWarnMsg,
      }
    : null;

  const asMetric = effList.find(m => m.isAs);
  const asStatus = eff?.attackSpeedStatus || eff?.atkSpeedStatus || asMetric?.capMeta || actual?.attackSpeedStatus || null;
  const asWarnMsg = eff?.attackSpeedWarning || eff?.atkSpeedWarning || asMetric?.note || null;
  const asWarn = (asWarnMsg || asStatus?.capped || asStatus?.overcapped)
    ? {
        overflow: asStatus?.overcapped || Number(asStatus?.wastedPct ?? asStatus?.overflowPct ?? 0) > 0,
        message: asWarnMsg || `공격속도가 상한(3.00배)에 도달해 추가 공속 옵션 효율이 제한됩니다.`,
      }
    : null;

  const rowsHtml = effList.map(m => {
    const mainDelta = m.delta120Max ?? m.delta120Unit ?? 0;
    const realPctBar = Math.min(100, (Math.abs(Number(mainDelta)) / maxEff120) * 100);

    if (m.isAs) {
      const ghostVal = m.theoretical120 != null ? Math.max(Math.abs(Number(mainDelta)), Math.abs(Number(m.theoretical120))) : Math.abs(Number(mainDelta));
      const ghostPctBar = Math.min(100, (ghostVal / maxEff120) * 100);
      const wNum = m.realWeight != null ? Number(m.realWeight) : null;
      const wTier = m.capped
        ? 'is-capped'
        : (m.aspdTier === 'core' || (wNum != null && wNum >= 0.3) ? 'is-high' : (m.aspdTier === 'medium' || (wNum != null && wNum >= 0.12) ? 'is-mid' : 'is-low'));
      const tierText = m.aspdTierLabel || (wNum != null && wNum >= 0.3 ? '공속 핵심' : (wNum != null && wNum >= 0.12 ? '보조 효율' : '스킬 위주'));
      const dtText = m.downtimeAttenuationPct != null ? ` · 다운타임 -${Number(m.downtimeAttenuationPct).toFixed(0)}%` : '';
      const weightLabel = wNum != null
        ? `${tierText} · 실전 가중 ${(wNum * 100).toFixed(0)}%${dtText}`
        : `${tierText}${dtText}`;

      return `
        <div class="stat-eff-row is-as-row">
          <div class="stat-eff-head">
            <strong>
              ${esc(m.label)}
              ${m.currentDisplay ? `<span style="font-weight:500;color:var(--ink-muted)">(${esc(m.currentDisplay)})</span>` : ''}
            </strong>
            <span class="num" style="color:${m.capped ? 'var(--accent-warning)' : (Number(mainDelta) >= 3.0 ? 'var(--accent-positive)' : 'var(--accent-crystal)')}">
              ${m.delta120Max != null ? `${esc(m.maxLineLabel)} ${fmtSignedPct(m.delta120Max, 2)}` : (m.delta120Unit != null ? fmtSignedPct(m.delta120Unit, 2) : '—')}
            </span>
          </div>
          <div class="stat-eff-bars">
            <div class="as-compare-track" title="빗금: 이론 최대 공속 효율 / 실선: 실전 다운타임 감쇠 반영">
              <div class="as-ghost-fill" style="width:${ghostPctBar.toFixed(1)}%"></div>
              <div class="as-real-fill ${wTier}" style="width:${realPctBar.toFixed(1)}%"></div>
            </div>
            <span class="metric-sub">${m.delta30Max != null ? `30초 ${fmtSignedPct(m.delta30Max, 2)}` : (m.delta120Unit != null ? `단위 ${fmtSignedPct(m.delta120Unit, 2)}` : '')}</span>
          </div>
          <div class="as-meta-row">
            <span class="as-weight-pill ${wTier}">${esc(weightLabel)}</span>
            <span class="num" style="color:var(--ink-muted)">
              ${m.theoretical120 != null ? `이론 ${fmtSignedPct(m.theoretical120, 2)} → 실전 ${fmtSignedPct(mainDelta, 2)}` : (m.delta120Unit != null ? `${esc(m.unitStepLabel || '단위')} ${fmtSignedPct(m.delta120Unit, 2)}` : '')}
            </span>
          </div>
          ${m.reason ? `<div class="as-reason-text">${esc(m.reason)}</div>` : ''}
        </div>`;
    }

    const tone = m.capped ? '' : (Number(mainDelta) > 0 ? 'positive' : '');
    return `
      <div class="stat-eff-row">
        <div class="stat-eff-head">
          <strong>${esc(m.label)} ${m.unitStepLabel ? `<span style="font-weight:500;color:var(--ink-muted)">(${esc(m.unitStepLabel)})</span>` : ''}</strong>
          <span class="num" style="color:${m.capped ? 'var(--accent-warning)' : 'var(--accent-positive)'}">
            ${m.delta120Max != null ? `99제 1줄 ${fmtSignedPct(m.delta120Max, 2)}` : (m.delta120Unit != null ? fmtSignedPct(m.delta120Unit, 2) : '—')}
          </span>
        </div>
        <div class="stat-eff-bars">
          ${coaxialBarHtml(realPctBar, m.delta120Unit != null ? `단위 ${fmtSignedPct(m.delta120Unit, 2)}` : '—', tone)}
          <span class="metric-sub">${m.delta30Max != null ? `30초 ${fmtSignedPct(m.delta30Max, 2)}` : (m.delta30Unit != null ? `30초 ${fmtSignedPct(m.delta30Unit, 2)}` : '')}</span>
        </div>
        ${m.note ? `<span style="font-size:11px;color:var(--accent-warning)">${esc(m.note)}</span>` : ''}
      </div>`;
  }).join('');

function formatPrimaryStatDiffText(diff, isPhysical, isHybrid = false) {
  if (!diff) return '';
  const parts = [];
  if (isHybrid && (Math.abs(Number(diff.physAtk || 0)) >= 0.1 || Math.abs(Number(diff.magAtk || 0)) >= 0.1)) {
    if (Math.abs(Number(diff.physAtk || 0)) >= 0.1) {
      parts.push(`물공 +${Number(diff.physAtk).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}`);
    }
    if (Math.abs(Number(diff.magAtk || 0)) >= 0.1) {
      parts.push(`마공 +${Number(diff.magAtk).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}`);
    }
  } else if (Math.abs(Number(diff.mainAtk || 0)) >= 0.1) {
    parts.push(`${isPhysical ? '물공' : '마공'} +${Number(diff.mainAtk).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}`);
  }
  if (Math.abs(Number(diff.critChancePct || 0)) >= 0.01) parts.push(`치확 +${Number(diff.critChancePct).toFixed(2)}%p`);
  if (Math.abs(Number(diff.critMultPct || 0)) >= 0.01) parts.push(`치뎀 +${Number(diff.critMultPct).toFixed(2)}%p`);
  if (Math.abs(Number(diff.atkSpeed || 0)) >= 0.001) parts.push(`공속 +${Number(diff.atkSpeed).toFixed(3)}x`);
  if (Math.abs(Number(diff.convertedCdrPct || 0)) >= 0.01) parts.push(`쿨감→마공 +${Number(diff.convertedCdrPct).toFixed(2)}%p`);
  else if (Math.abs(Number(diff.cdrPct || 0)) >= 0.01) parts.push(`쿨감 +${Number(diff.cdrPct).toFixed(2)}%p`);
  if (Math.abs(Number(diff.maxHp || 0)) >= 1) parts.push(`HP +${Math.round(Number(diff.maxHp)).toLocaleString('ko-KR')}`);
  if (Math.abs(Number(diff.defense || 0)) >= 0.1) parts.push(`방어 +${Number(diff.defense).toFixed(1)}`);
  if (Math.abs(Number(diff.mres || 0)) >= 0.1) parts.push(`마저 +${Number(diff.mres).toFixed(1)}`);
  if (Math.abs(Number(diff.dmgRedPct || 0)) >= 0.01) parts.push(`받피감 +${Number(diff.dmgRedPct).toFixed(1)}%p`);
  if (Math.abs(Number(diff.maxMp || 0)) >= 1 && parts.length < 3) parts.push(`MP +${Math.round(Number(diff.maxMp))}`);
  return parts.join(' · ');
}

function renderPrimaryStatEfficienciesHtml(eff, actual, combatMaxEff120, compact = false) {
  const list = Array.isArray(eff?.primaryStats) ? eff.primaryStats : [];
  if (!list.length) return '';

  const isEquip = primaryEffMode === 'equip';
  const isHybrid = Boolean(eff?.hero?.isHybrid ?? actual?.hero?.isHybrid);
  const isPhysical = Boolean(eff?.hero?.isPhysical ?? actual?.hero?.isPhysical);
  const summary = eff?.primarySummary || {};
  const sorted = [...list].sort((a, b) => {
    if (isEquip) return b.equipLine99Enh15.delta120Pct - a.equipLine99Enh15.delta120Pct;
    if (Boolean(a.investCapped) !== Boolean(b.investCapped)) return a.investCapped ? 1 : -1;
    return b.invest10.delta120Pct - a.invest10.delta120Pct;
  });

  const maxPrimaryScale = isEquip
    ? Math.max(0.01, combatMaxEff120, ...sorted.map(p => Math.abs(Number(p.equipLine99Enh15.delta120Pct ?? 0))))
    : Math.max(0.01, ...sorted.map(p => Math.abs(Number(p.investCapped ? (p.invest10.referenceDelta120Pct ?? 0) : (p.invest10.delta120Pct ?? 0)))));

  const rowsHtml = sorted.map((p, idx) => {
    const isCappedInvest = !isEquip && Boolean(p.investCapped);
    const mainVal = isEquip ? Number(p.equipLine99Enh15.delta120Pct ?? 0) : Number(p.invest10.delta120Pct ?? 0);
    const refVal = isCappedInvest ? Number(p.invest10.referenceDelta120Pct ?? 0) : mainVal;
    const main30 = isEquip ? Number(p.equipLine99Enh15.delta30Pct ?? 0) : Number(p.invest10.delta30Pct ?? 0);
    const subVal = isEquip ? Number(p.invest10.delta120Pct ?? 0) : Number(p.equipLine99Enh15.delta120Pct ?? 0);
    const pctBar = Math.min(100, (Math.abs(isCappedInvest ? 0 : mainVal) / maxPrimaryScale) * 100);
    const isTop = idx === 0 && !isCappedInvest && mainVal > 0.001;
    const isSurvivalOnly = !isCappedInvest && mainVal <= 0.0001 && (p.key === 'vitality' || (!isHybrid && ((p.key === 'strength' && !isPhysical) || (p.key === 'intelligence' && isPhysical))));
    const barTone = isTop ? 'positive' : (p.warning || isCappedInvest ? '' : (mainVal > 0.001 ? 'positive' : ''));
    const diffText = formatPrimaryStatDiffText(isEquip ? p.equipLine99Enh15.statDiff : p.invest10.statDiff, isPhysical, isHybrid);
    const barRightText = isEquip
      ? `99제+0 ${fmtSignedPct(p.equipLine99Base.delta120Pct, 2)}`
      : (isCappedInvest
        ? `장비 확보 ${fmtSignedPct(p.equipLine99Enh15.delta120Pct, 2)}`
        : `1pt ${fmtSignedPct(p.invest10.perPoint120Pct, 3)}`);
    const subBadge = isEquip
      ? (p.investCapped ? '투자 200/200 상한' : `스탯 ${esc(p.invest10.amountLabel)} ${fmtSignedPct(subVal, 2)}`)
      : (isCappedInvest ? `참고 10pt 가치 ${fmtSignedPct(refVal, 2)}` : `장비 1줄 ${fmtSignedPct(subVal, 2)}`);

    return `
      <div class="stat-eff-row primary-eff-row ${isTop ? 'is-primary-top' : ''}">
        <div class="stat-eff-head">
          <strong style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
            <span>${esc(p.label)}</span>
            <span style="font-weight:500;color:var(--ink-muted);font-size:11.5px">(총 ${fmtInt(p.currentTotal)} · 투자 ${fmtInt(p.allocatedPoints)}/${fmtInt(p.maxAllocPoints ?? 200)}pt)</span>
            ${isTop ? `<span class="primary-rank-pill">#1 추천</span>` : ''}
            ${isCappedInvest ? `<span class="primary-tier-pill" style="color:var(--accent-warning);border-color:rgba(251,191,36,0.45);background:rgba(251,191,36,0.1)">투자 상한 · 장비로만 확보</span>` : ''}
            ${!isEquip && !isCappedInvest && p.hasInvestTierBonus && p.investBonusText && (p.key === 'vitality' || isHybrid || (p.key === 'strength' && isPhysical) || (p.key === 'intelligence' && !isPhysical)) ? `<span class="primary-tier-pill" title="${esc(p.investBonusText)}">${p.key === 'vitality' ? '10pt 받피감+1%p' : (p.key === 'strength' ? '10pt 최종물공+1%' : '10pt 최종마공+1%')}${p.pointsToNextTier ? ` · 다음 ${p.pointsToNextTier}pt` : ''}</span>` : ''}
          </strong>
          <span class="num" style="color:${isCappedInvest ? 'var(--accent-warning)' : (isSurvivalOnly ? 'var(--ink-secondary)' : (p.warning ? 'var(--accent-warning)' : (isTop ? 'var(--accent-positive)' : 'var(--accent-crystal)')))};font-weight:700;white-space:nowrap">
            ${isEquip
              ? `99제+15 (${esc(p.equipLine99Enh15.amountLabel)}) ${fmtSignedPct(mainVal, 2)}`
              : (isCappedInvest ? `상한 (장비 1줄 ${fmtSignedPct(p.equipLine99Enh15.delta120Pct, 2)})` : `${esc(p.invest10.amountLabel)} ${fmtSignedPct(mainVal, 2)}`)}
          </span>
        </div>
        <div class="stat-eff-bars">
          ${coaxialBarHtml(pctBar, barRightText, barTone)}
          <span class="metric-sub" style="white-space:nowrap">${subBadge}${isCappedInvest ? '' : ` · 30초 ${fmtSignedPct(main30, 2)}`}</span>
        </div>
        <div class="primary-eff-meta">
          <span>${esc(diffText || p.formulaText)}</span>
        </div>
        ${p.warning ? `<span style="font-size:11px;color:var(--accent-warning)">${esc(p.warning)}</span>` : ''}
      </div>`;
  }).join('');

  return `
    <div class="primary-eff-section ${compact ? 'is-compact' : ''}">
      <div class="primary-eff-header">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <strong style="font-size:${compact ? '12px' : '12.5px'}">6대 기본 능력치 효율 (근력·지능·민첩·체력·행운·직관)</strong>
          <span class="code-id">투자 ${fmtInt(summary.spentStatPoints ?? 0)}pt${Number(summary.unspentStatPoints ?? 0) > 0 ? ` · 미투자 +${fmtInt(summary.unspentStatPoints)}pt` : ''}</span>
        </div>
        <div class="toolbar-group" role="group" aria-label="기본 능력치 효율 기준 선택">
          <button type="button" class="seg-btn" data-primary-eff-mode="invest" aria-pressed="${!isEquip}" title="스탯 포인트 직접 투자 (+10pt 기준, 근력·지능·체력 10pt 보너스 포함)">스탯 찍기 (+10pt)</button>
          <button type="button" class="seg-btn" data-primary-eff-mode="equip" aria-pressed="${isEquip}" title="장비 부옵 99제 +15강 1줄(+34.5) 기준 — 위 6대 전투 스탯과 동일 스케일 비교">장비 1줄 (+34.5)</button>
        </div>
      </div>
      ${summary.recommendationText ? `
        <div class="primary-eff-summary">${esc(summary.recommendationText)}</div>` : ''}
      <div class="primary-eff-note">
        ${isEquip
          ? '전 부위(무기·투구·갑옷·장갑·신발·장신구) 출현 · 위 6대 전투 스탯 99제 +15강 1줄과 동일 막대 축으로 직접 비교합니다.'
          : '직접 투자 시 <strong>근력·지능 10pt당 최종 공격력 +1% 곱연산</strong>, <strong>체력 10pt당 받피감 +1%p</strong> 보너스가 추가 적용됩니다(장비 옵션에는 미적용).'}
      </div>
      <div style="display:flex;flex-direction:column;gap:${compact ? '7px' : '9px'}">${rowsHtml}</div>
    </div>`;
}

  const alertsHtml = (critWarn || asWarn) ? `
    <div class="${compact ? '' : 'cap-alert-stack'}" style="${compact ? 'display:flex;flex-direction:column;gap:6px;margin-top:8px' : ''}">
      ${critWarn ? `
        <div class="crit-cap-alert ${Number(critWarn.overflowPct) > 0 ? 'is-overflow' : ''}" style="${compact ? 'margin:0' : ''}">
          <strong>치명타 확률 상한 경고</strong> · ${esc(critWarn.message || `현재 치확 ${fmtPct(critWarn.currentPct, 1)} / 상한 ${fmtPct(critWarn.capPct ?? 100, 0)}`)}
        </div>` : ''}
      ${asWarn ? `
        <div class="crit-cap-alert ${asWarn.overflow ? 'is-overflow' : ''}" style="${compact ? 'margin:0' : ''}">
          <strong>공격속도 상한 경고</strong> · ${esc(asWarn.message)}
        </div>` : ''}
    </div>` : '';

function renderTranscendenceEfficienciesHtml(eff, actual, compact = false) {
  const list = Array.isArray(eff?.transcendenceStats) ? eff.transcendenceStats : [];
  const summary = eff?.transcendenceSummary || null;
  if (!list.length || !summary) return '';

  const showAll = trEffFilter === 'all' || !summary.unlocked;
  const visible = showAll ? list : list.filter(t => t.tierOpen);
  const sorted = [...visible].sort((a, b) => {
    if (a.tierOpen !== b.tierOpen) return a.tierOpen ? -1 : 1;
    if (a.isMaxed !== b.isMaxed) return a.isMaxed ? 1 : -1;
    return (b.perPoint.delta120Pct - a.perPoint.delta120Pct) || (a.tier - b.tier);
  });

  const maxTrScale = Math.max(0.01, ...list.map(t => Math.abs(Number(t.perPoint.delta120Pct ?? 0))));
  const bestOpenKey = summary.bestOpenKey;

  const rowsHtml = sorted.map(t => {
    const val = Number(t.perPoint.delta120Pct ?? 0);
    const val30 = Number(t.perPoint.delta30Pct ?? 0);
    const pctBar = Math.min(100, (Math.abs(val) / maxTrScale) * 100);
    const isTop = t.key === bestOpenKey && t.tierOpen && !t.isMaxed && val > 0.0001;
    const isFarming = t.category === 'farming';
    const isSustain = t.category === 'sustain' || t.category === 'utility';
    const barTone = isTop ? 'positive' : (!t.tierOpen || t.isMaxed || t.warning ? '' : (val > 0.001 ? 'positive' : ''));
    const rightText = t.isMaxed
      ? `상한 (${t.allocated}/${t.cap})`
      : (t.step5.amount > 1 ? `+${t.step5.amount}pt ${fmtSignedPct(t.step5.delta120Pct, 2)}` : `잔여 ${t.remaining}pt`);

    return `
      <div class="stat-eff-row primary-eff-row tr-eff-row ${isTop ? 'is-primary-top' : ''} ${!t.tierOpen ? 'is-tr-locked' : ''}">
        <div class="stat-eff-head">
          <strong style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
            <span class="tr-tier-pill t${t.tier + 1}">${esc(t.tierLabel)}</span>
            <span>${esc(t.name)}</span>
            <span style="font-weight:500;color:var(--ink-muted);font-size:11.5px">(${t.allocated}/${t.cap}pt · ${esc(t.perPtText)})</span>
            ${isTop ? `<span class="primary-rank-pill">#1 추천</span>` : ''}
            ${isFarming ? `<span class="primary-tier-pill" style="color:#fbbf24;border-color:rgba(251,191,36,0.45);background:rgba(251,191,36,0.1)">드메 파밍</span>` : ''}
            ${!t.tierOpen ? `<span class="primary-tier-pill" style="color:var(--ink-muted);border-color:var(--border-subtle);background:transparent">잠김 · ${t.tier}단계 +${t.gateRemaining}pt</span>` : ''}
            ${t.isMaxed ? `<span class="primary-tier-pill" style="color:var(--accent-positive);border-color:rgba(52,211,153,0.4);background:rgba(52,211,153,0.08)">MAX</span>` : ''}
          </strong>
          <span class="num" style="color:${!t.tierOpen ? 'var(--ink-muted)' : (t.warning ? 'var(--accent-warning)' : (isTop ? 'var(--accent-positive)' : (isSustain || isFarming ? 'var(--ink-secondary)' : 'var(--accent-crystal)')))};font-weight:700;white-space:nowrap">
            1pt ${fmtSignedPct(val, 2)}
          </span>
        </div>
        <div class="stat-eff-bars">
          ${coaxialBarHtml(pctBar, rightText, barTone)}
          <span class="metric-sub" style="white-space:nowrap">30초 ${fmtSignedPct(val30, 2)}</span>
        </div>
        ${t.warning ? `<span style="font-size:11px;color:var(--accent-warning)">${esc(t.warning)}</span>` : ''}
      </div>`;
  }).join('');

  return `
    <div class="primary-eff-section tr-eff-section ${compact ? 'is-compact' : ''}">
      <div class="primary-eff-header">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <strong style="font-size:${compact ? '12px' : '12.5px'}">초월 스탯 효율 (4단계 · 16종)</strong>
          <span class="tr-badge">초월 Lv.${fmtInt(summary.trLevel)} / ${summary.maxLevel}</span>
          <span class="code-id">투자 ${fmtInt(summary.spent)}/${fmtInt(summary.trLevel)}pt${summary.unspent > 0 ? ` · 미투자 +${fmtInt(summary.unspent)}pt` : ''}</span>
          ${summary.unlocked && summary.trLevel < summary.maxLevel ? `<span style="font-size:11px;color:var(--ink-muted)">다음 레벨 ${summary.progressPct.toFixed(1)}%</span>` : ''}
        </div>
        <div class="toolbar-group" role="group" aria-label="초월 스탯 필터">
          <button type="button" class="seg-btn" data-tr-eff-filter="open" aria-pressed="${!showAll}">해금 단계만</button>
          <button type="button" class="seg-btn" data-tr-eff-filter="all" aria-pressed="${showAll}">전체 16종</button>
        </div>
      </div>
      ${summary.recommendationText ? `
        <div class="primary-eff-summary" style="${summary.unspent > 0 ? 'border-color:rgba(251,191,36,0.45);background:rgba(251,191,36,0.08)' : ''}">${esc(summary.recommendationText)}</div>` : ''}
      <div class="primary-eff-note">
        단계별 투자 현황: ${summary.tierSums.map((s, i) => `<strong>${i + 1}단계</strong> ${s}pt${i > 0 && !summary.tiersOpen[i] ? '(잠김)' : ''}`).join(' · ')} (단계당 ${summary.gatePerTier}pt 투자 시 다음 단계 해금)
      </div>
      <div style="display:flex;flex-direction:column;gap:${compact ? '7px' : '8px'}">${rowsHtml}</div>
    </div>`;
}

  const primaryHtml = renderPrimaryStatEfficienciesHtml(eff, actual, maxEff120, compact);
  const trHtml = renderTranscendenceEfficienciesHtml(eff, actual, compact);
  return `<div class="${compact ? '' : 'stat-eff-list'}" style="${compact ? 'display:flex;flex-direction:column;gap:7px' : ''}">${rowsHtml}</div>${alertsHtml}${primaryHtml}${trHtml}`;
}

/* --------------------------------------------------------------------------
   1st Tab (Default): Integrated Account Hub (#account | #account/{heroId})
   -------------------------------------------------------------------------- */
function acctItemGradeLabel(item) {
  const g = item?.grade ?? item?.t;
  if (g == null) return '';
  return convCatalog?.grades?.[String(g)] || `${g}등급`;
}

function acctItemEnhLabel(item) {
  const e = Number(item?.enhancement ?? item?.e ?? 0);
  return e > 0 ? `+${e}` : '+0';
}

function acctItemDisplayName(item) {
  if (!item) return '미장착';
  if (item.name || item.label) return item.name || item.label;
  const baseId = item.baseId || item.b;
  return convCatalog?.bases?.[baseId] || baseId || '장비';
}

function normalizeUpgradeCandidates(bagUpgrades) {
  if (!bagUpgrades) return [];
  const list = Array.isArray(bagUpgrades)
    ? bagUpgrades
    : (bagUpgrades.topUpgrades || bagUpgrades.candidates || bagUpgrades.upgrades || []);
  return list.map((c, idx) => {
    const rf = c.enhancedAndReforged?.recommendedReforge;
    const recAffixes = [];
    if (rf?.toText) {
      recAffixes.push(`${rf.lockedExistingReforgeLine ? '고정재련줄' : `${(rf.lineIndex ?? 0) + 1}번줄`}: ${rf.fromText || ''} → ${rf.toText}`);
    } else if (Array.isArray(c.recommendedAffixes)) {
      recAffixes.push(...c.recommendedAffixes);
    }
    if (c.enhancedAndReforged?.transferredSeals) recAffixes.push('인장 이전 포함');
    const itemObj = c.item || c.candidate || null;
    const itemLines = Array.isArray(itemObj?.lines)
      ? itemObj.lines.map(l => {
          const val = Number(l.displayEffective ?? l.displayRaw ?? 0);
          const fmtVal = l.fmt === 'pct' ? `+${val.toFixed(1)}%` : (l.fmt === 'dec' ? `+${val.toFixed(1)}` : `+${Math.round(val)}`);
          return `${l.name || l.affixId} ${fmtVal}`;
        })
      : [];
    const fairDelta120 = c.fairCeiling?.delta120Pct ?? null;
    const fairDelta30 = c.fairCeiling?.delta30Pct ?? null;
    return {
      uid: c.gid || c.uid || c.id || `cand-${idx}`,
      source: c.source || 'inventory',
      slot: c.slot || itemObj?.slot || 'weapon',
      item: itemObj,
      itemLines,
      currentEquipped: c.equippedItem || c.currentEquipped || null,
      equippedCeiling: c.equippedCeiling || null,
      asIsDelta120: c.asIs?.delta120Pct ?? c.asIs?.deltaPct120 ?? null,
      asIsDelta30: c.asIs?.delta30Pct ?? c.asIs?.deltaPct30 ?? null,
      upDelta120: c.enhancedAndReforged?.delta120Pct ?? c.upgraded?.deltaPct120 ?? null,
      upDelta30: c.enhancedAndReforged?.delta30Pct ?? c.upgraded?.deltaPct30 ?? null,
      fairDelta120,
      fairDelta30,
      isCeilingUpgrade: c.fairCeiling ? Boolean(c.fairCeiling.isCeilingUpgrade) : (Number(c.enhancedAndReforged?.delta120Pct ?? 0) > 0.05),
      isImmediateOnly: Boolean(c.fairCeiling?.isImmediateOnly),
      recommendedAffixes: recAffixes,
      workSummary: c.workSummary || (Array.isArray(c.workSteps) ? c.workSteps.join(' · ') : ''),
      uniqueImpact: c.uniqueImpact || c.enhancedAndReforged?.uniqueImpact || null,
      asIsUniqueImpact: c.asIs?.uniqueImpact || null,
      targetItem: c.enhancedAndReforged?.simulatedItem || c.upgraded?.targetItem || null,
      conversionPayload: c.conversionSwapPayload || c.conversionPayload || null,
      raw: c,
    };
  });
}

async function renderIntegratedAccountView(requestedHeroId = null) {
  const host = document.getElementById('account-workspace');
  if (!host) return;
  await ensureAlloutDeps();

  const linked = saveStore.isLinked;
  const lp = saveStore.localPreview;

  if (!linked) {
    host.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:12px">
        <section class="panel" style="border-color:var(--accent-crystal-border);background:var(--accent-crystal-dim)">
          <div style="padding:18px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:14px">
            <div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <strong style="font-size:16px">복셀피아 세이브본 자동 수집</strong>
                <span class="meta-pill">기본 경로 <code>${esc(lp.defaultPath || `${APPDATA_HINT_PATH}\\save.json`)}</code></span>
              </div>
              <p style="font-size:12.5px;color:var(--ink-secondary);margin-top:6px;max-width:64ch">
                <strong>세이브본 수집</strong>을 누르면 <code>%APPDATA%\\Voxelpia</code> 경로의 세이브를 브라우저 로컬에서 읽어 보유 캐릭터, 장착 6부위, <strong>6대 스탯 효율(실전 공격속도 포함)</strong>, 가방·창고 업그레이드 TOP, 대균열 4인·보스 6인 파티 환산컷을 즉시 구성합니다.
                ${!lp.available ? ' (정적 웹 환경에서는 기본 경로를 클립보드에 복사한 뒤 폴더 선택 창을 엽니다.)' : ''}
              </p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              <button type="button" class="btn-primary" id="acct-local-auto" style="min-height:38px;padding:0 16px;font-size:13.5px">세이브본 수집</button>
              <a class="btn-ghost" href="../index.html#파티환산">파티 환산 40명 표준 체험 →</a>
            </div>
          </div>
        </section>

        ${accountRescueState ? `
          <div class="path-rescue-box">
            <strong>${esc(accountRescueState.title || 'save.json을 찾지 못했습니다')}</strong>
            <p style="margin:0;color:var(--ink-secondary)">
              복셀피아 실제 세이브는 아래 Windows 경로에 저장됩니다. 경로를 복사해 폴더 선택 창 주소창에 붙여넣어 주세요.
            </p>
            <div class="path-copy-row">
              <code class="path-code">${esc(accountRescueState.hintPath || APPDATA_HINT_PATH)}</code>
              <button type="button" class="btn-xs" id="acct-copy-path">경로 복사</button>
              <button type="button" class="btn-primary" style="min-height:28px;font-size:12px;padding:0 10px" id="acct-retry-dir">다시 폴더 선택</button>
            </div>
          </div>` : ''}

        <details class="panel" style="padding:10px 14px">
          <summary style="cursor:pointer;font-size:12.5px;font-weight:700;color:var(--ink-secondary)">다른 폴더 · 파일에서 직접 불러오기 (백업본 / 드래그앤드롭)</summary>
          <section class="save-dropzone" id="acct-dropzone" style="margin-top:10px;padding:18px">
            <p style="font-size:12.5px;color:var(--ink-secondary);max-width:54ch">
              다른 위치의 세이브 폴더나 <code>save.json</code> / <code>save.json.bak</code> 파일을 선택하거나 이곳에 드롭할 수 있습니다.
            </p>
            <div class="save-actions-row">
              <button type="button" class="btn-ghost" id="acct-pick-dir">폴더 선택 (자동 탐색)</button>
              <button type="button" class="btn-ghost" id="acct-pick-file">save.json 파일 선택</button>
              ${saveStore.hasStoredHandle ? `<button type="button" class="btn-ghost" id="acct-refresh-handle">↻ 기억된 폴더 다시 불러오기</button>` : ''}
            </div>
            <input type="file" id="acct-dir-input" webkitdirectory directory multiple hidden>
            <input type="file" id="acct-file-input" accept=".json,.bak,application/json" hidden>
          </section>
        </details>

        <div class="detail-kpi-strip">
          <div class="kpi-box">
            <span class="kpi-label">보유 캐릭터 · 장착 6부위</span>
            <span class="kpi-value" style="font-size:14px">실제 육성 스탯 합산</span>
            <span class="kpi-sub">레벨·투자·초월·석상·도감·장비·세트·인장 반영</span>
          </div>
          <div class="kpi-box">
            <span class="kpi-label">6대 스탯 효율 분석</span>
            <span class="kpi-value" style="font-size:14px">공% · 고공 · 치확 · 치뎀 · 보뎀 · 실전 공속</span>
            <span class="kpi-sub">실전 다운타임 감쇠 비교 바 · 치확/공속 상한 경고</span>
          </div>
          <div class="kpi-box">
            <span class="kpi-label">가방·창고 업그레이드 TOP</span>
            <span class="kpi-value" style="font-size:14px">그대로 vs 최대강화+재련</span>
            <span class="kpi-sub">추천 재련 옵션 · 같은 워크벤치 내 A→B 즉시 주입</span>
          </div>
          <div class="kpi-box">
            <span class="kpi-label">파티 환산 (대균열 · 보스)</span>
            <span class="kpi-value" style="font-size:14px">대균열 4인 · 월드 보스 6인</span>
            <span class="kpi-sub">여유컷/추천 사냥 단수/최소컷 · 5보스 도달 단계 · 장비/각인/스킬 최적화</span>
          </div>
        </div>
      </div>`;

    bindAccountUnlinkedEvents(host);
    return;
  }

  // Linked Account State
  const parsed = saveStore.parsed;
  const meta = saveStore.meta;
  const ownedIds = parsed.ownedHeroIds || [];
  const ownedHeroes = ownedIds
    .map(id => convHeroesById.get(id) || heroes.find(h => h.id === id))
    .filter(Boolean)
    .sort((a, b) => {
      const la = Number(parsed.heroes?.[a.id]?.level ?? 0);
      const lb = Number(parsed.heroes?.[b.id]?.level ?? 0);
      if (lb !== la) return lb - la;
      return a.name.localeCompare(b.name, 'ko');
    });

  if (requestedHeroId && ownedIds.includes(requestedHeroId)) {
    selectedAccountHeroId = requestedHeroId;
  }
  if (!selectedAccountHeroId || !ownedIds.includes(selectedAccountHeroId)) {
    selectedAccountHeroId = ownedHeroes[0]?.id || ownedIds[0] || null;
  }

  const activeHeroId = selectedAccountHeroId;
  const activeHero = activeHeroId ? (convHeroesById.get(activeHeroId) || heroes.find(h => h.id === activeHeroId)) : null;
  const activeRec = activeHeroId ? parsed.heroes?.[activeHeroId] : null;

  host.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:12px">
      <div class="panel" style="padding:10px 14px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div style="display:flex;align-items:center;flex-wrap:wrap;gap:8px">
          <span class="trust-badge">로컬 연동됨 · 보유 ${ownedIds.length}/${convCatalog?.heroes?.length || 40}명</span>
          <span class="meta-pill">가방 <strong>${fmtInt(parsed.summary?.bagCount ?? parsed.inventory?.length ?? 0)}</strong> · 창고 <strong>${fmtInt(parsed.summary?.stashCount ?? parsed.stash?.length ?? 0)}</strong></span>
          <span style="font-size:11.5px;color:var(--ink-muted)">출처: ${esc(meta?.path || meta?.fileName || 'save.json')}${meta?.fallbackUsed ? ' (AppData 자동 폴백)' : ''}</span>
        </div>
        <div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px">
          <button type="button" class="btn-xs" id="acct-refresh-btn">↻ 다시 수집</button>
          <button type="button" class="btn-xs" id="acct-change-btn">경로 변경</button>
          <a class="btn-primary" style="min-height:28px;font-size:12px;padding:0 10px" href="../index.html#파티환산">내 파티 환산 (4인·6인) →</a>
          <button type="button" class="btn-xs" id="acct-clear-btn" style="color:var(--accent-negative)">연동 해제</button>
        </div>
      </div>

      <section class="roster-drawer" aria-label="내 보유 캐릭터 선택">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;font-size:12px;color:var(--ink-secondary)">
          <strong>내 보유 캐릭터 (${ownedHeroes.length}명) — 클릭하여 6대 스탯 효율 · 가방 업그레이드 분석</strong>
        </div>
        <div class="roster-grid">
          ${ownedHeroes.map(h => {
            const hr = parsed.heroes?.[h.id];
            const lv = hr?.level ?? 1;
            const trLv = Number(hr?.trLevel ?? hr?.tr ?? 0);
            const trUnspent = Number(hr?.trUnspent ?? 0);
            return `
              <button type="button" class="roster-tile" data-acct-hero="${esc(h.id)}" data-selected="${h.id === activeHeroId}">
                ${convAvatarHtml(h.id, 'md')}
                <span>${esc(h.name)}</span>
                <span class="num" style="font-size:10px;color:${trLv > 0 ? 'var(--accent-crystal)' : 'var(--ink-muted)'}">
                  Lv.${lv}${trLv > 0 ? ` · 초${trLv}` : ''}${trUnspent > 0 ? ` (+${trUnspent})` : ''}
                </span>
              </button>`;
          }).join('')}
        </div>
      </section>

      <div id="acct-hero-workspace">
        <div class="empty-box"><p>${esc(activeHero?.name || '캐릭터')} 실제 스탯 · 6대 스탯 효율 · 업그레이드 후보를 계산하는 중입니다...</p></div>
      </div>
    </div>`;

  host.querySelector('#acct-refresh-btn')?.addEventListener('click', async () => {
    const res = await saveStore.refreshSavedSource();
    if (res?.ok) {
      renderIntegratedAccountView();
      return;
    }
    if (res?.code === 'PICK_FILE_DIRECT') {
      saveStore.openQuickFilePicker(r => {
        if (r?.ok) renderIntegratedAccountView();
        else openSaveModal({ reason: r?.message || '세이브 다시 불러오기에 실패했습니다.', onSynced: () => renderIntegratedAccountView() });
      });
      return;
    }
    openSaveModal({ reason: res?.message || '세이브 다시 불러오기에 실패했습니다.', onSynced: () => renderIntegratedAccountView() });
  });
  host.querySelector('#acct-change-btn')?.addEventListener('click', () => {
    openSaveModal({ onSynced: () => renderIntegratedAccountView() });
  });
  host.querySelector('#acct-clear-btn')?.addEventListener('click', async () => {
    await saveStore.clearSave();
  });
  host.querySelectorAll('[data-acct-hero]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedAccountHeroId = btn.dataset.acctHero;
      renderIntegratedAccountView(selectedAccountHeroId);
    });
  });

  if (activeHeroId && activeHero) {
    await renderIntegratedAccountHeroPanel(host.querySelector('#acct-hero-workspace'), activeHero, activeRec);
  }
}

function renderArmorEnchantActionBadgeHtml(sa) {
  const act = sa?.action || 'keep';
  if (act === 'free_reselect') {
    return `<span class="wu-pill is-dps" title="구버전 방어구 최초 1회 무료 재선택 가능">${esc(sa.actionLabel || '무료 재선택')}</span>`;
  }
  if (act === 'use_scroll') {
    return `<span class="wu-pill is-amp" title="보유 마법부여 스크롤 1장 사용">${esc(sa.actionLabel || '스크롤 보유')}</span>`;
  }
  if (act === 'buy_scroll') {
    const tk = Number(sa.tokensNeeded ?? 50);
    return `<span class="wu-pill is-warn" title="토벌 증표 ${tk}개로 스크롤 구매 필요">${esc(sa.actionLabel || `증표 ${tk} 구매`)}</span>`;
  }
  if (act === 'cannot_enchant') {
    return `<span class="wu-pill is-neg" title="${esc(sa.note || '전설(4등급) 이상 방어구만 마법부여 가능')}">${esc(sa.actionLabel || '불가')}</span>`;
  }
  return `<span class="wu-pill is-src">${esc(sa.actionLabel || '유지')}</span>`;
}

function renderAccountArmorEnchantPanelHtml(armorOpt, hero) {
  if (!armorOpt || armorOpt.status !== 'ready') return '';
  const cur = armorOpt.current || {};
  const res = armorOpt.resources || {};
  const prof = armorOpt.combatProfile || {};
  const zeroPlan = armorOpt.zeroCostPlan || null;
  const topPlans = Array.isArray(armorOpt.topPlans) ? armorOpt.topPlans.slice(0, 3) : [];
  const scrollEntries = Object.entries(res.armorScrolls || {}).filter(([, n]) => Number(n) > 0);
  const scrollTip = scrollEntries.length
    ? scrollEntries.map(([fid, n]) => `${sets[fid]?.name || fid} ${n}장`).join(' · ')
    : '보유 마법부여 스크롤 없음';

  const planTabs = [];
  if (zeroPlan) {
    planTabs.push({ key: 'zero', tag: '즉시 0증표', plan: zeroPlan });
  }
  topPlans.forEach((p, i) => {
    planTabs.push({ key: `top${i}`, tag: i === 0 ? '목표 #1' : `목표 #${i + 1}`, plan: p });
  });
  if (!planTabs.length) return '';

  const activeEntry = planTabs.find(t => t.key === accountArmorPlanKey) || planTabs.find(t => t.key === 'top0') || planTabs[0];
  accountArmorPlanKey = activeEntry.key;
  const selectedPlan = activeEntry.plan;
  const cost = selectedPlan.cost || {};
  const slotActions = Array.isArray(selectedPlan.slotActions) ? selectedPlan.slotActions : [];

  const fmtPlanPrimaryDelta = p => {
    const isSup = Boolean(armorOpt.isSupport);
    const partyVal = Number(p.partyValueDeltaPct ?? p.partyAmpDeltaPct ?? 0);
    const dpsVal = Number(p.dpsDeltaPct ?? 0);
    const mainVal = isSup && Math.abs(partyVal) >= 0.01 ? partyVal : dpsVal;
    const cls = mainVal > 0.05 ? 'var(--accent-positive)' : (mainVal < -0.05 ? 'var(--accent-negative)' : 'var(--ink-secondary)');
    const lbl = isSup && Math.abs(partyVal) >= 0.01 ? `파티 ${fmtSignedPct(partyVal, 2)}` : `DPS ${fmtSignedPct(dpsVal, 2)}`;
    return { lbl, cls, dpsVal, partyVal };
  };

  return `
    <style id="acct-armor-enchant-styles">
      .ae-resource-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        padding: 9px 14px;
        background: var(--bg-rail);
        border-bottom: 1px solid var(--border-subtle);
        font-size: 12px;
      }
      .ae-current-5grid {
        display: grid;
        grid-template-columns: repeat(5, minmax(0, 1fr));
        gap: 6px;
        padding: 10px 14px;
        border-bottom: 1px solid var(--border-subtle);
      }
      .ae-slot-mini {
        padding: 7px 9px;
        background: var(--bg-canvas);
        border: 1px solid var(--border-hairline);
        border-radius: var(--radius-xs);
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
      }
      .ae-slot-mini.is-reselect {
        border-color: rgba(52, 211, 153, 0.45);
      }
      .ae-plan-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 8px;
        padding: 10px 14px;
        border-bottom: 1px solid var(--border-subtle);
        background: var(--bg-rail);
      }
      .ae-plan-card {
        text-align: left;
        padding: 9px 11px;
        background: var(--bg-canvas);
        border: 1px solid var(--border-hairline);
        border-radius: var(--radius-sm);
        display: flex;
        flex-direction: column;
        gap: 5px;
        min-width: 0;
        transition: border-color var(--dur-fast) var(--ease-ui), background var(--dur-fast) var(--ease-ui);
      }
      .ae-plan-card:hover {
        border-color: var(--border-strong);
        background: var(--bg-hover);
      }
      .ae-plan-card[aria-pressed="true"] {
        border-color: var(--accent-crystal);
        background: var(--accent-crystal-dim);
      }
      .ae-plan-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 4px;
        flex-wrap: wrap;
      }
      .ae-plan-summary-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        padding: 8px 14px;
        border-bottom: 1px solid var(--border-subtle);
        font-size: 12px;
        color: var(--ink-secondary);
      }
      @media (max-width: 1080px) {
        .ae-current-5grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        .ae-plan-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
      @media (max-width: 640px) {
        .ae-current-5grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .ae-plan-grid { grid-template-columns: minmax(0, 1fr); }
      }
    </style>

    <section class="panel" id="acct-armor-enchant-panel" aria-label="방어구 세트 마법부여 최적화">
      <div class="panel-head" style="flex-wrap:wrap;gap:8px">
        <h2>
          <span>방어구 세트 · 마법부여 최적화</span>
          <span class="count-pill">${esc(cur.summaryLabel || '세트 미활성')}</span>
          ${Array.isArray(prof.tags) && prof.tags.length ? prof.tags.slice(0, 3).map(t => `<span class="role-pill">${esc(t)}</span>`).join('') : ''}
        </h2>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <div class="toolbar-group" role="group" aria-label="방어구 평가 콘텐츠">
            <button type="button" class="seg-btn" data-acct-target="rift" aria-pressed="${accountAnalysisTarget === 'rift'}">대균열</button>
            <button type="button" class="seg-btn" data-acct-target="boss" aria-pressed="${accountAnalysisTarget === 'boss'}">월드 보스</button>
          </div>
          <div class="toolbar-group" role="group" aria-label="방어구 최적화 목표">
            <button type="button" class="seg-btn" data-acct-armor-obj="dps" aria-pressed="${accountArmorObjective === 'dps'}">화력 최적</button>
            <button type="button" class="seg-btn" data-acct-armor-obj="deme" aria-pressed="${accountArmorObjective === 'deme'}">드메 파밍</button>
          </div>
        </div>
      </div>

      <!-- Current Active Sets + Free Reselect + Scrolls & Raid Tokens Summary -->
      <div class="ae-resource-bar">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <span style="color:var(--ink-muted);font-weight:600">현재 활성 세트:</span>
          ${Array.isArray(cur.activeSets) && cur.activeSets.length
            ? cur.activeSets.map(as => `<span class="wu-pill is-src">${esc(as.label || `${as.familyName} ${as.count}부위`)}</span>`).join('')
            : `<span style="color:var(--ink-muted)">없음 (2/3/5부위 미충족)</span>`}
          ${Number(cur.freeReselectCount ?? 0) > 0
            ? `<span class="wu-pill is-dps">무료 재선택 가능 ${cur.freeReselectCount}부위</span>`
            : `<span class="code-id">무료 재선택 0부위</span>`}
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <span class="meta-pill" title="${esc(scrollTip)}">보유 스크롤 <strong class="num">${fmtInt(res.totalScrolls ?? 0)}장</strong></span>
          <span class="meta-pill">토벌 증표 <strong class="num">${fmtInt(res.raidTokens ?? 0)}개</strong> (최대 ${fmtInt(res.affordableScrolls ?? 0)}장 구매 · 장당 ${fmtInt(res.scrollPrice ?? 50)})</span>
        </div>
      </div>

      <!-- Current 5 Armor Pieces Strip -->
      <div class="ae-current-5grid" aria-label="현재 장착 5부위 방어구 현황">
        ${(cur.slots || []).map(sl => `
          <div class="ae-slot-mini ${sl.canReselect ? 'is-reselect' : ''}" title="${esc(sl.uniqueDesc || sl.itemName || '미장착')}">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:4px">
              <span style="font-size:11px;font-weight:700;color:var(--ink-muted)">${esc(sl.slotName)}</span>
              ${sl.equipped
                ? `<span class="code-id">${esc(sl.gradeName || `${sl.grade}등급`)}${sl.enhancement > 0 ? ` +${sl.enhancement}` : ''}</span>`
                : `<span class="code-id">미장착</span>`}
            </div>
            <div style="font-size:12px;font-weight:700;color:var(--ink-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
              ${sl.equipped ? esc(sl.uniqueName || sl.itemName || '고유 없음') : '빈 슬롯'}
            </div>
            <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;font-size:10.5px;color:var(--ink-secondary)">
              ${sl.familyName ? `<span class="code-id">${esc(sl.familyName)}</span>` : `<span>계열 없음</span>`}
              ${sl.canReselect ? `<span class="wu-pill is-dps" style="padding:0 5px;font-size:10px">무료 재선택</span>` : (!sl.canEnchant && sl.equipped ? `<span style="color:var(--ink-muted)">부여 불가</span>` : '')}
            </div>
          </div>`).join('')}
      </div>

      <!-- Plan Selector Cards (Zero-Cost Immediate + Target Top 3) -->
      <div class="ae-plan-grid" role="group" aria-label="방어구 세트 추천안 선택">
        ${planTabs.map(({ key, tag, plan }) => {
          const d = fmtPlanPrimaryDelta(plan);
          const pc = plan.cost || {};
          const goldD = Number(plan.goldDeltaPct ?? 0);
          const costStr = Number(pc.changesCount ?? 0) === 0
            ? '변경 없음'
            : (Number(pc.tokensNeeded ?? 0) === 0
              ? `0증표 (무료 ${pc.freeReselectUsed ?? 0} · 보유 ${pc.scrollsUsedFromOwned ?? 0})`
              : `증표 ${fmtInt(pc.tokensNeeded)} (구매 ${pc.scrollsToBuy ?? 0} · 무료 ${pc.freeReselectUsed ?? 0})`);
          return `
            <button type="button" class="ae-plan-card" data-acct-armor-plan="${esc(key)}" aria-pressed="${key === activeEntry.key}">
              <div class="ae-plan-head">
                <span class="code-id" style="${key === 'zero' ? 'color:var(--accent-positive);border-color:rgba(52,211,153,0.4)' : (key === 'top0' ? 'color:var(--accent-crystal);border-color:var(--accent-crystal-border)' : '')}">${esc(tag)}</span>
                <span class="num" style="font-size:12.5px;font-weight:800;color:${d.cls}">${esc(d.lbl)}</span>
              </div>
              <div style="font-size:13px;font-weight:700;color:var(--ink-primary);display:flex;align-items:center;gap:5px;flex-wrap:wrap">
                <span>${esc(plan.label || '추천 조합')}</span>
                ${plan.isCurrent ? `<span class="code-id">현재</span>` : ''}
              </div>
              <div style="font-size:11px;color:var(--ink-secondary);display:flex;flex-wrap:wrap;gap:6px">
                ${armorOpt.isSupport && Math.abs(d.dpsVal) >= 0.05 ? `<span class="num">개인 ${fmtSignedPct(d.dpsVal, 1)}</span>` : ''}
                ${Math.abs(goldD) >= 0.1 ? `<span class="num" style="color:var(--accent-warning)">골드 ${goldD > 0 ? '+' : ''}${goldD.toFixed(0)}%p</span>` : ''}
                <span>${esc(costStr)}</span>
              </div>
              ${plan.reason ? `<div style="font-size:11px;color:var(--ink-muted);line-height:1.38">${esc(plan.reason)}</div>` : ''}
            </button>`;
        }).join('')}
      </div>

      <!-- Selected Plan Summary & Slot-by-Slot Execution Table -->
      <div class="ae-plan-summary-bar">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <strong style="color:var(--ink-primary)">${esc(activeEntry.tag)} · ${esc(selectedPlan.label)}</strong>
          <span>예상 <strong class="num" style="color:${fmtPlanPrimaryDelta(selectedPlan).cls}">${esc(fmtPlanPrimaryDelta(selectedPlan).lbl)}</strong></span>
          ${Math.abs(Number(selectedPlan.partyAmpDeltaPct ?? 0)) >= 0.05 ? `<span>파티 딜증 <strong class="num" style="color:var(--accent-crystal)">${fmtSignedPct(selectedPlan.partyAmpDeltaPct, 2)}p</strong></span>` : ''}
          ${Math.abs(Number(selectedPlan.goldDeltaPct ?? 0)) >= 0.1 ? `<span>파티 골드 <strong class="num" style="color:var(--accent-warning)">${Number(selectedPlan.goldDeltaPct) > 0 ? '+' : ''}${Number(selectedPlan.goldDeltaPct).toFixed(0)}%p</strong></span>` : ''}
          ${Math.abs(Number(selectedPlan.ehpDeltaPct ?? 0)) >= 0.1 ? `<span>생존 <strong class="num">${fmtSignedPct(selectedPlan.ehpDeltaPct, 1)}</strong></span>` : ''}
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <span>변경 <strong>${fmtInt(cost.changesCount ?? 0)}부위</strong> · 무료 <strong>${fmtInt(cost.freeReselectUsed ?? 0)}</strong> · 보유 스크롤 <strong>${fmtInt(cost.scrollsUsedFromOwned ?? 0)}</strong> · 구매 <strong>${fmtInt(cost.scrollsToBuy ?? 0)}장</strong></span>
          <span class="wu-pill ${cost.affordableNow ? 'is-dps' : 'is-warn'}">
            ${Number(cost.tokensNeeded ?? 0) === 0 ? '0증표 즉시 가능' : (cost.affordableNow ? `${fmtInt(cost.tokensNeeded)}증표 (즉시 구매 가능)` : `${fmtInt(cost.tokensNeeded)}증표 (보유 ${fmtInt(res.raidTokens ?? 0)})`)}
          </span>
        </div>
      </div>

      <div class="table-scroll">
        <table class="data-grid responsive-cards" aria-label="${esc(hero.name)} 방어구 부위별 마법부여 실행표">
          <thead>
            <tr>
              <th scope="col">부위</th>
              <th scope="col">장비명 (등급)</th>
              <th scope="col">현재 고유 (계열) → 추천 고유 (계열)</th>
              <th scope="col">작업 구분</th>
              <th scope="col">효과 요약</th>
            </tr>
          </thead>
          <tbody>
            ${slotActions.map(sa => {
              const fromTxt = sa.fromUniqueName
                ? `${sa.fromUniqueName}${sa.fromFamilyName ? ` (${sa.fromFamilyName})` : ''}`
                : (sa.fromFamilyName ? `${sa.fromFamilyName} 계열` : '없음');
              const toTxt = sa.toUniqueName
                ? `${sa.toUniqueName}${sa.toFamilyName ? ` (${sa.toFamilyName})` : ''}`
                : (sa.toFamilyName ? `${sa.toFamilyName} 계열` : '유지');
              const isChange = sa.action !== 'keep' && sa.action !== 'cannot_enchant';
              return `
                <tr style="${isChange ? 'background:rgba(56,189,248,0.04)' : ''}">
                  <td data-label="부위" style="white-space:nowrap"><span class="code-id" style="white-space:nowrap">${esc(sa.slotName)}</span></td>
                  <td data-label="장비명" style="white-space:nowrap">
                    ${sa.equipped
                      ? `<strong>${esc(sa.itemName || sa.slotName)}</strong> <span class="code-id" style="white-space:nowrap">${esc(sa.gradeName || `${sa.grade}등급`)}</span>`
                      : `<span style="color:var(--ink-muted)">미장착</span>`}
                  </td>
                  <td class="card-span-2" data-label="현재 → 추천" title="${esc(sa.toUniqueDesc || '')}">
                    <span style="color:var(--ink-secondary)">${esc(fromTxt)}</span>
                    ${isChange ? ` <span style="color:var(--accent-crystal);font-weight:700">→</span> <strong style="color:var(--ink-primary)">${esc(toTxt)}</strong>` : ''}
                  </td>
                  <td data-label="작업 구분">${renderArmorEnchantActionBadgeHtml(sa)}</td>
                  <td class="card-span-2" data-label="효과 요약" style="font-size:11.5px;color:var(--ink-secondary)">
                    ${esc(sa.toUniqueDesc || sa.note || '—')}
                  </td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    </section>`;
}

async function renderIntegratedAccountHeroPanel(panelHost, hero, heroRec) {
  if (!panelHost) return;
  const [analysis, saveEng] = await Promise.all([
    saveStore.getHeroAnalysis(hero.id, { target: accountAnalysisTarget }),
    loadSaveEngine().catch(() => null),
  ]);
  const actual = analysis?.actualStats;
  const stats = actual?.stats || actual?.finalStats || null;
  const eff = analysis?.statEfficiencies;
  const candidates = normalizeUpgradeCandidates(analysis?.bagUpgrades);
  const visibleCands = accountUpgradeSlot === 'all' ? candidates : candidates.filter(c => c.slot === accountUpgradeSlot);
  const equippedMap = actual?.equipped || heroRec?.equipped || {};
  const ds = actual?.displayStats || null;

  let armorOpt = null;
  if (saveEng && typeof saveEng.optimizeHeroArmorEnchant === 'function' && saveStore.parsed) {
    try {
      armorOpt = saveEng.optimizeHeroArmorEnchant(saveStore.parsed, hero.id, {
        mode: accountAnalysisTarget === 'boss' ? 'wb' : 'rift',
        objective: accountArmorObjective,
        topN: 3,
      });
    } catch { armorOpt = null; }
  }

  const statsKpiHtml = (ds || stats) ? `
    <div class="stats-grid" style="padding:0 12px 12px">
      ${[
        ['물리 공격력', fmtInt(ds?.physicalAttack ?? stats?.phys_atk)],
        ['마법 공격력', fmtInt(ds?.magicalAttack ?? stats?.mag_atk)],
        ['치명타 확률', fmtPct(ds?.critChancePct ?? ((stats?.crit_chance ?? 0) * 100), 1)],
        ['치명타 피해', fmtPct(ds?.critDamagePct ?? ((stats?.crit_mult ?? 0) * 100), 1)],
        ['보스 피해', fmtPct(ds?.bossDamagePct ?? ((stats?.boss_dmg ?? 0) * 100), 1)],
        ['공격 속도', (ds?.attackSpeed ?? stats?.atk_speed) != null ? `${Number(ds?.attackSpeed ?? stats?.atk_speed).toFixed(2)}회/초` : '—'],
        ['특성 피해', fmtPct(ds?.aspectDamagePct ?? ((stats?.aspect_out ?? 0) * 100), 1)],
        ['기대 DPS (120초)', (eff?.baseline?.dps120 ?? actual?.dpsModel?.dps120) != null ? fmtDps(eff?.baseline?.dps120 ?? actual?.dpsModel?.dps120) : '—'],
      ].map(([k, v]) => `<div class="stat-tile"><span>${k}</span><strong>${esc(v)}</strong></div>`).join('')}
    </div>` : '';

  panelHost.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:12px">
      <div class="account-split">
        <!-- Left: Hero Actual Stats + 6-Slot Equipped Gear -->
        <section class="panel">
          <div class="panel-head">
            <h2>
              ${convAvatarHtml(hero.id, 'sm')}
              <span>${esc(hero.name)} · Lv.${esc(heroRec?.level ?? 99)}</span>
              ${Number(actual?.hero?.trLevel ?? heroRec?.trLevel ?? 0) > 0
                ? `<span class="tr-badge" title="초월 투자 ${actual?.hero?.trSpent ?? heroRec?.trSpent ?? 0}/${actual?.hero?.trLevel ?? heroRec?.trLevel ?? 0}pt">초월 Lv.${fmtInt(actual?.hero?.trLevel ?? heroRec?.trLevel ?? 0)}${Number(actual?.hero?.trUnspent ?? heroRec?.trUnspent ?? 0) > 0 ? ` · +${fmtInt(actual?.hero?.trUnspent ?? heroRec?.trUnspent ?? 0)}pt` : ''}</span>`
                : ''}
              ${hero.partyRole ? rolePill(hero.partyRole) : ''}
              ${hero.aspect ? aspectTag(hero.aspect) : ''}
            </h2>
            <button type="button" class="btn-xs" id="acct-open-ab-direct" style="border-color:var(--accent-crystal-border);color:var(--accent-crystal)">장비 교체 A↔B로 열기 →</button>
          </div>
          <div class="equip-6-grid">
            ${ACCT_SLOT_ORDER.map(slot => {
              const it = equippedMap?.[slot] || null;
              const name = acctItemDisplayName(it);
              const grade = acctItemGradeLabel(it);
              const enh = it ? acctItemEnhLabel(it) : '';
              const ilv = it?.itemLevel ?? it?.l;
              return `
                <button type="button" class="equip-slot-card ${it ? '' : 'is-empty'}" data-acct-slot-ab="${slot}" title="클릭 시 이 부위를 장비 교체 A↔B 탭으로 열기">
                  <div class="equip-slot-head">
                    <span style="color:var(--ink-muted);font-weight:700">${esc(SLOT_LABELS[slot])}</span>
                    ${it ? `<span class="code-id">${esc(grade)} ${esc(enh)}</span>` : '<span class="code-id">비어있음</span>'}
                  </div>
                  <div class="equip-slot-name">${esc(name)}</div>
                  <div class="equip-slot-meta">
                    ${ilv ? `<span>Lv.${ilv}</span>` : ''}
                    ${(() => {
                      const uid = it?.uniqueId || it?.u;
                      const famId = it?.armorFamily || it?.setId || it?.s || (uid && uniqueEffects[uid]?.family) || null;
                      const famName = famId ? (convCatalog?.sets?.[famId]?.name || sets[famId]?.name || famId) : null;
                      const uShort = slot !== 'weapon' && uid ? (uniqueEffects[uid]?.name || it?.uniqueName || '') : '';
                      const canRe = Boolean(it?.canReselect || (Array.isArray(it?.ac) && it.ac.length > 0));
                      return [
                        famName ? `<span>${esc(famName)}${uShort ? ` · ${esc(uShort)}` : ''}</span>` : '',
                        canRe ? `<span style="color:var(--accent-positive);font-weight:700">무료재선택</span>` : '',
                      ].filter(Boolean).join('');
                    })()}
                  </div>
                  ${slot === 'weapon' ? renderEquippedWeaponUniquesHtml(actual) : ''}
                </button>`;
            }).join('')}
          </div>
          ${statsKpiHtml}
        </section>

        <!-- Right: 6 Core Stat Efficiencies + 6 Primary + 16 Transcendence + Lv.99 Optimal Allocation -->
        <section class="panel">
          <div class="panel-head">
            <h2>스탯 상승 효율 · 99렙 최적 스탯 배치</h2>
            <span class="count-pill">120초 / 30초</span>
          </div>
          ${renderSixStatEfficienciesHtml(eff, actual, false)}
          <div style="padding:0 14px 14px">
            ${renderOptimalStatAllocationCardHtml(analysis?.statAllocation, {
              titleSuffix: accountAnalysisTarget === 'rift' ? '현재 장비 · 대균열' : '현재 장비 · 단일 보스',
              showOpenSwapBtn: true,
              openSwapBtnId: 'acct-open-opt-alloc-ab',
            })}
          </div>
        </section>
      </div>

      <!-- v1.16.0 Armor Set & Enchant Optimization Panel -->
      ${renderAccountArmorEnchantPanelHtml(armorOpt, hero)}

      <!-- Bag & Stash Enhance / Reforge Upgrade Candidates TOP List -->
      <section class="panel">
        <div class="panel-head">
          <h2>
            <span>가방 · 창고 강화/재련 업그레이드 후보 TOP</span>
            <span class="count-pill">${visibleCands.length}건</span>
          </h2>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <div class="toolbar-group" role="group" aria-label="업그레이드 평가 기준">
              <button type="button" class="seg-btn" data-acct-target="rift" aria-pressed="${accountAnalysisTarget === 'rift'}" title="대균열 다수전 기준: 스킬 범위·일반/엘리트/보스 피해 모두 반영">대균열 기준</button>
              <button type="button" class="seg-btn" data-acct-target="boss" aria-pressed="${accountAnalysisTarget === 'boss'}" title="단일 보스(월드 보스) 기준: 보스 피해 집중 평가">단일 보스 기준</button>
            </div>
            <div class="toolbar-group" role="group" aria-label="업그레이드 부위 필터">
              ${[['all', '전체'], ...ACCT_SLOT_ORDER.map(s => [s, SLOT_LABELS[s]])].map(([val, label]) => `
                <button type="button" class="seg-btn" data-upg-slot="${val}" aria-pressed="${accountUpgradeSlot === val}">${label}</button>
              `).join('')}
            </div>
          </div>
        </div>
        <div class="panel-note">
          <span><strong>동조건 공정 비교 (${accountAnalysisTarget === 'rift' ? '대균열 · 범위/일반/엘리트 포함' : '단일 보스 집중'})</strong> · 현재 장착 장비와 가방 후보 모두 동일하게 <code>+15강 · 1줄 재련</code>했을 때 실제로 천장이 더 높은 후보(또는 작업 없이 즉시 이득인 임시 교체 후보)만 선별하며, 6부위 중 <strong>생명력 흡수 최소 1줄</strong>을 유지·확보합니다.</span>
        </div>
        ${analysis?.bagUpgrades?.lifestealStatus ? (() => {
          const ls = analysis.bagUpgrades.lifestealStatus;
          if (ls.met) {
            const slotNames = (ls.slots || []).map(sl => SLOT_LABELS[sl] || sl).join(' · ');
            return `
              <div style="padding:7px 14px;border-bottom:1px solid var(--border-hairline);background:rgba(52,211,153,0.06);display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:11.5px;color:var(--ink-secondary)">
                <span class="role-pill" style="color:var(--accent-positive);border-color:rgba(52,211,153,0.45)">생명력 흡수 ${ls.lineCount ?? ls.count ?? ls.slots?.length ?? 1}줄 보유 중</span>
                <span>확보 부위: <strong>${esc(slotNames || '장착 장비')}</strong> · 이미 1줄 이상 보유 중이므로 추가 생명력 흡수를 강제하지 않습니다 (단일 보유 부위 교체 시에만 생흡 유지 보호).</span>
              </div>`;
          }
          return `
            <div style="padding:8px 14px;border-bottom:1px solid var(--border-hairline);background:rgba(251,191,36,0.08);display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:11.5px;color:var(--ink-primary)">
              <span class="role-pill" style="color:var(--accent-warning);border-color:rgba(251,191,36,0.5)">생명력 흡수 0줄 · 1줄 확보 필요</span>
              <span>${esc(ls.note || '6부위(무기/갑옷/장갑/장신구) 중 1곳에 생명력 흡수 1줄 확보를 권장합니다.')}</span>
            </div>`;
        })() : ''}
        ${(analysis?.bagUpgrades?.equippedSelfUpgrades?.length || 0) > 0 ? `
          <div style="padding:8px 14px;border-bottom:1px solid var(--border-hairline);background:rgba(255,255,255,0.02);display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:11.5px">
            <strong style="color:var(--ink-secondary)">현재 장착 장비 그대로 +15·재련 시:</strong>
            ${analysis.bagUpgrades.equippedSelfUpgrades.map(eqU => `
              <button type="button" class="btn-xs" data-acct-self-upgrade="${esc(eqU.slot)}" title="${esc(eqU.workSummary)}" style="font-size:11px">
                ${esc(eqU.slotName)}(${esc(eqU.item?.gradeName || '')}) <strong style="color:var(--accent-positive)">+${Number(eqU.delta120Pct).toFixed(1)}%</strong>
              </button>
            `).join('')}
          </div>` : ''}

        <div class="table-scroll">
          ${visibleCands.length ? `
            <table class="data-grid responsive-cards" aria-label="가방 창고 업그레이드 후보">
              <thead>
                <tr>
                  <th scope="col">부위 · 판정</th>
                  <th scope="col">후보 장비 · 보유 부옵</th>
                  <th scope="col" class="num-col">그대로 교체 Δ</th>
                  <th scope="col" class="num-col">동조건(+15·재련) 천장 Δ</th>
                  <th scope="col">추천 재련 옵션 · 작업</th>
                  <th scope="col" class="num-col">A→B 비교</th>
                </tr>
              </thead>
              <tbody>
                ${visibleCands.slice(0, 25).map(c => {
                  const name = acctItemDisplayName(c.item);
                  const grade = acctItemGradeLabel(c.item);
                  const enh = acctItemEnhLabel(c.item);
                  const eqName = c.currentEquipped ? `${acctItemDisplayName(c.currentEquipped)} (${acctItemGradeLabel(c.currentEquipped)} ${acctItemEnhLabel(c.currentEquipped)})` : '미장착';
                  const asIsCls = Number(c.asIsDelta120) > 0.05 ? 'positive' : Number(c.asIsDelta120) < -0.05 ? 'negative' : 'muted';
                  const fairVal = c.fairDelta120 != null ? c.fairDelta120 : c.upDelta120;
                  const fairCls = Number(fairVal) > 0.05 ? 'positive' : Number(fairVal) < -0.05 ? 'negative' : 'muted';
                  return `
                    <tr>
                      <td data-label="부위 · 판정">
                        <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap">
                          <span class="code-id">${esc(SLOT_LABELS[c.slot] || c.slot)}</span>
                          <span class="role-pill">${c.source === 'stash' ? '창고' : '가방'}</span>
                          ${c.isImmediateOnly
                            ? '<span class="role-pill" style="color:var(--accent-warning);border-color:var(--accent-warning)" title="작업 없이 지금 갈아끼면 이득이지만, 현재 장착 장비를 +15·재련하면 역전됩니다">임시 교체</span>'
                            : (c.isCeilingUpgrade ? '<span class="role-pill" style="color:var(--accent-positive)">천장 우위</span>' : '')}
                        </div>
                      </td>
                      <td class="card-span-2" data-label="후보 장비 · 보유 부옵">
                        <div style="font-weight:700">${esc(name)}</div>
                        <div style="font-size:11px;color:var(--ink-muted)">${esc(grade)} ${esc(enh)} · Lv.${esc(c.item?.itemLevel ?? c.item?.l ?? 99)} · vs 현재: ${esc(eqName)}</div>
                        ${c.itemLines?.length ? `
                          <div class="affix-chip-list" style="margin-top:3px">
                            ${c.itemLines.map(ln => `<span class="affix-chip">${esc(ln)}</span>`).join('')}
                          </div>` : ''}
                        ${renderUpgradeUniqueBadgesHtml(c.slot, c.uniqueImpact, c.item)}
                      </td>
                      <td class="num-col" data-label="그대로 교체">
                        <div class="metric-stack">
                          <span class="metric-val ${asIsCls}">${c.asIsDelta120 != null ? fmtSignedPct(c.asIsDelta120, 2) : '—'}</span>
                          <span class="metric-sub">${c.asIsDelta30 != null ? `30초 ${fmtSignedPct(c.asIsDelta30, 2)}` : ''}</span>
                        </div>
                      </td>
                      <td class="num-col" data-label="동조건 천장">
                        <div class="metric-stack">
                          <span class="metric-val ${fairCls}">${fairVal != null ? fmtSignedPct(fairVal, 2) : '—'}</span>
                          <span class="metric-sub">${c.upDelta120 != null ? `현상태比 ${fmtSignedPct(c.upDelta120, 1)}` : ''}${c.equippedCeiling ? ` (현장비 +${Number(c.equippedCeiling.delta120Pct).toFixed(1)}%)` : ''}</span>
                        </div>
                      </td>
                      <td class="card-span-2" data-label="추천 재련 · 작업">
                        <div class="affix-chip-list">
                          ${(c.recommendedAffixes || []).map(a => `<span class="affix-chip is-recommended">${esc(typeof a === 'string' ? a : (a.name || a.label || a.affixId))}</span>`).join('')}
                        </div>
                        ${c.workSummary ? `<div style="font-size:11px;color:var(--ink-muted);margin-top:3px">${esc(c.workSummary)}</div>` : ''}
                      </td>
                      <td class="num-col no-label" data-label="A→B 비교">
                        <div style="display:flex;gap:4px;justify-content:flex-end;flex-wrap:wrap">
                          <button type="button" class="btn-xs" data-acct-send-ab="${esc(c.uid)}" data-send-mode="asis">그대로</button>
                          <button type="button" class="btn-xs" data-acct-send-ab="${esc(c.uid)}" data-send-mode="upgraded" style="border-color:var(--accent-crystal-border);color:var(--accent-crystal)">동조건 A→B</button>
                        </div>
                      </td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>` : `
            <div class="empty-box" style="padding:24px">
              <strong>${analysis?.engineReady ? '동조건(+15·재련) 천장에서 현재 장착 장비를 이기는 가방·창고 후보가 없습니다' : '가방·창고 업그레이드 분석 준비 중입니다'}</strong>
              <p style="font-size:12px">현재 장착 중인 장비의 등급·옵션 잠재력이 가장 높습니다. 상단의 [현재 장착 장비 그대로 +15·재련] 버튼을 눌러 강화·재련 효율을 확인해 보세요.</p>
            </div>`}
        </div>
      </section>
    </div>`;

  const openSlotInSwap = slot => {
    const eq = actual?.conversionInput?.equipped?.[slot] || equippedMap?.[slot]?.conversionItem || equippedMap?.[slot] || null;
    injectSaveSwapIntoConversion({
      heroId: hero.id,
      level: heroRec?.level ?? 99,
      trLevel: actual?.conversionInput?.trLevel ?? heroRec?.trLevel ?? 0,
      trAlloc: actual?.conversionInput?.trAlloc ?? heroRec?.trAlloc ?? {},
      slot,
      equippedItem: eq,
      candidateItem: eq,
      allEquipped: actual?.conversionInput?.equipped || heroRec?.equipped || null,
      allocated: actual?.conversionInput?.allocated || heroRec?.alloc || null,
      otherModifiers: actual?.conversionInput?.otherModifiers || [],
      nonTrOtherModifiers: actual?.conversionInput?.nonTrOtherModifiers || null,
      actualStats: actual?.displayStats || null,
      activeLoadout: saveStore.parsed?.progress?.[hero.id]?.activeLoadout ?? null,
      sourceLabel: `내 계정 · ${hero.name} (${SLOT_LABELS[slot] || slot})`,
    });
  };

  panelHost.querySelector('#acct-open-ab-direct')?.addEventListener('click', () => openSlotInSwap('weapon'));
  panelHost.querySelector('#acct-open-opt-alloc-ab')?.addEventListener('click', () => {
    const optAlloc = analysis?.statAllocation?.optimalAlloc;
    const eq = actual?.conversionInput?.equipped?.weapon || equippedMap?.weapon?.conversionItem || equippedMap?.weapon || null;
    injectSaveSwapIntoConversion({
      heroId: hero.id,
      level: 99,
      trLevel: actual?.conversionInput?.trLevel ?? heroRec?.trLevel ?? 0,
      trAlloc: actual?.conversionInput?.trAlloc ?? heroRec?.trAlloc ?? {},
      slot: 'weapon',
      equippedItem: eq,
      candidateItem: eq,
      allEquipped: actual?.conversionInput?.equipped || heroRec?.equipped || null,
      allocated: optAlloc || actual?.conversionInput?.allocated || heroRec?.alloc || null,
      otherModifiers: actual?.conversionInput?.otherModifiers || [],
      nonTrOtherModifiers: actual?.conversionInput?.nonTrOtherModifiers || null,
      actualStats: actual?.displayStats || null,
      activeLoadout: saveStore.parsed?.progress?.[hero.id]?.activeLoadout ?? null,
      sourceLabel: `내 계정 · ${hero.name} (99렙 최적 스탯 배치 적용)`,
    });
  });
  panelHost.querySelectorAll('[data-acct-slot-ab]').forEach(btn => {
    btn.addEventListener('click', () => openSlotInSwap(btn.dataset.acctSlotAb));
  });
  panelHost.querySelectorAll('[data-primary-eff-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      primaryEffMode = btn.dataset.primaryEffMode === 'equip' ? 'equip' : 'invest';
      renderIntegratedAccountHeroPanel(panelHost, hero, heroRec);
    });
  });
  panelHost.querySelectorAll('[data-tr-eff-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      trEffFilter = btn.dataset.trEffFilter === 'all' ? 'all' : 'open';
      renderIntegratedAccountHeroPanel(panelHost, hero, heroRec);
    });
  });
  panelHost.querySelectorAll('[data-upg-slot]').forEach(btn => {
    btn.addEventListener('click', () => {
      accountUpgradeSlot = btn.dataset.upgSlot;
      renderIntegratedAccountHeroPanel(panelHost, hero, heroRec);
    });
  });
  panelHost.querySelectorAll('[data-acct-target]').forEach(btn => {
    btn.addEventListener('click', () => {
      accountAnalysisTarget = btn.dataset.acctTarget === 'boss' ? 'boss' : 'rift';
      renderIntegratedAccountHeroPanel(panelHost, hero, heroRec);
    });
  });
  panelHost.querySelectorAll('[data-acct-armor-obj]').forEach(btn => {
    btn.addEventListener('click', () => {
      accountArmorObjective = btn.dataset.acctArmorObj === 'deme' ? 'deme' : 'dps';
      renderIntegratedAccountHeroPanel(panelHost, hero, heroRec);
    });
  });
  panelHost.querySelectorAll('[data-acct-armor-plan]').forEach(btn => {
    btn.addEventListener('click', () => {
      accountArmorPlanKey = btn.dataset.acctArmorPlan || 'top0';
      renderIntegratedAccountHeroPanel(panelHost, hero, heroRec);
    });
  });
  panelHost.querySelectorAll('[data-acct-self-upgrade]').forEach(btn => {
    btn.addEventListener('click', () => {
      const slot = btn.dataset.acctSelfUpgrade;
      const selfRec = analysis?.bagUpgrades?.equippedCeilingBySlot?.[slot];
      if (!selfRec) return;
      const eqConv = actual?.conversionInput?.equipped?.[slot] || selfRec.item?.conversionItem || null;
      injectSaveSwapIntoConversion({
        heroId: hero.id,
        level: heroRec?.level ?? 99,
        trLevel: actual?.conversionInput?.trLevel ?? heroRec?.trLevel ?? 0,
        trAlloc: actual?.conversionInput?.trAlloc ?? heroRec?.trAlloc ?? {},
        slot,
        equippedItem: eqConv,
        candidateItem: selfRec.conversionItem || eqConv,
        allEquipped: actual?.conversionInput?.equipped || null,
        allocated: actual?.conversionInput?.allocated || heroRec?.alloc || null,
        otherModifiers: actual?.conversionInput?.otherModifiers || [],
        nonTrOtherModifiers: actual?.conversionInput?.nonTrOtherModifiers || null,
        actualStats: actual?.displayStats || null,
        activeLoadout: saveStore.parsed?.progress?.[hero.id]?.activeLoadout ?? null,
        sourceLabel: `내 계정 · ${hero.name} 현재 장착 ${SLOT_LABELS[slot] || slot} (+15·재련 시뮬)`,
      });
    });
  });
  panelHost.querySelectorAll('[data-acct-send-ab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const cand = visibleCands.find(x => x.uid === btn.dataset.acctSendAb);
      if (!cand) return;
      const isAsIs = btn.dataset.sendMode === 'asis';
      const cp = cand.conversionPayload || {};
      const eqConv = isAsIs
        ? (actual?.conversionInput?.equipped?.[cand.slot] || cand.currentEquipped?.conversionItem || equippedMap?.[cand.slot]?.conversionItem || cand.currentEquipped || null)
        : (cp.equippedReforged || actual?.conversionInput?.equipped?.[cand.slot] || cand.currentEquipped?.conversionItem || equippedMap?.[cand.slot]?.conversionItem || cand.currentEquipped || null);
      const candConv = isAsIs
        ? (cp.asIsCandidate || cand.item?.conversionItem || cand.item || null)
        : (cp.reforgedCandidate || cp.maxPotentialCandidate || cand.targetItem?.conversionItem || cp.asIsCandidate || cand.item?.conversionItem || cand.item || null);
      injectSaveSwapIntoConversion({
        heroId: hero.id,
        level: cp.level ?? heroRec?.level ?? 99,
        trLevel: actual?.conversionInput?.trLevel ?? heroRec?.trLevel ?? 0,
        trAlloc: actual?.conversionInput?.trAlloc ?? heroRec?.trAlloc ?? {},
        slot: cp.slot || cand.slot,
        equippedItem: eqConv,
        candidateItem: candConv,
        allEquipped: actual?.conversionInput?.equipped || null,
        allocated: actual?.conversionInput?.allocated || heroRec?.alloc || null,
        otherModifiers: actual?.conversionInput?.otherModifiers || [],
        nonTrOtherModifiers: actual?.conversionInput?.nonTrOtherModifiers || null,
        actualStats: actual?.displayStats || null,
        activeLoadout: cp.activeLoadout ?? saveStore.parsed?.progress?.[hero.id]?.activeLoadout ?? null,
        sourceLabel: `내 계정 · ${hero.name} ${SLOT_LABELS[cand.slot] || cand.slot} (${isAsIs ? '그대로' : '동조건 +15·재련 비교'})`,
      });
    });
  });
}

function bindAccountUnlinkedEvents(host) {
  const handleFeedback = res => {
    if (!res || res.code === 'ABORTED') return;
    if (res.ok) {
      accountRescueState = null;
      renderIntegratedAccountView();
      return;
    }
    accountRescueState = { title: res.message || '연동 오류', hintPath: res.hintPath || APPDATA_HINT_PATH };
    renderIntegratedAccountView();
  };

  host.querySelector('#acct-local-auto')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '세이브본 수집 중...';
    const res = await saveStore.collectDefaultSave();
    if (res?.code === 'NEEDS_FIRST_PICK') {
      btn.disabled = false;
      btn.textContent = '세이브본 수집';
      openSaveModal({ reason: res.message, onSynced: () => renderIntegratedAccountView() });
      return;
    }
    if (res?.code === 'USE_FALLBACK_INPUT') {
      btn.disabled = false;
      btn.textContent = '세이브본 수집';
      host.querySelector('#acct-file-input')?.click();
      return;
    }
    if (!res?.ok) {
      btn.disabled = false;
      btn.textContent = '세이브본 수집';
    }
    handleFeedback(res);
  });

  const triggerDir = () => {
    const inp = host.querySelector('#acct-dir-input');
    if (inp) { inp.value = ''; inp.click(); }
  };
  host.querySelector('#acct-pick-dir')?.addEventListener('click', triggerDir);
  host.querySelector('#acct-retry-dir')?.addEventListener('click', triggerDir);

  host.querySelector('#acct-pick-file')?.addEventListener('click', () => {
    const inp = host.querySelector('#acct-file-input');
    if (inp) { inp.value = ''; inp.click(); }
  });
  host.querySelector('#acct-refresh-handle')?.addEventListener('click', async () => {
    handleFeedback(await saveStore.refreshSavedSource());
  });
  host.querySelector('#acct-dir-input')?.addEventListener('change', async e => {
    if (!e.target.files?.length) return;
    handleFeedback(await saveStore.importDirectoryFileList(e.target.files));
  });
  host.querySelector('#acct-file-input')?.addEventListener('change', async e => {
    const f = e.target.files?.[0];
    if (!f) return;
    handleFeedback(await saveStore.importFile(f));
  });
  host.querySelector('#acct-copy-path')?.addEventListener('click', async e => {
    try {
      await navigator.clipboard.writeText(accountRescueState?.hintPath || APPDATA_HINT_PATH);
      e.currentTarget.textContent = '복사됨 ✓';
    } catch {
      e.currentTarget.textContent = '직접 복사';
    }
  });
  const dz = host.querySelector('#acct-dropzone');
  dz?.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('is-dragover'); });
  dz?.addEventListener('dragleave', () => dz.classList.remove('is-dragover'));
  dz?.addEventListener('drop', async e => {
    e.preventDefault();
    dz.classList.remove('is-dragover');
    handleFeedback(await saveStore.importFromDrop(e.dataTransfer));
  });
}

/* --------------------------------------------------------------------------
   3rd Tab Bridge: 4-Hero Rift / 6-Hero World Boss Cut Summary inside #rift|#boss
   -------------------------------------------------------------------------- */
async function renderPartyCutBridge(subMode) {
  const host = document.getElementById('conv-party-cut-bridge');
  if (!host) return;
  const isBoss = subMode === 'boss';
  await ensureAlloutDeps();
  const [partyEngine, riftRows] = await Promise.all([
    loadPartyConversionEngine(),
    ensureRiftPartiesRows(),
  ]);
  const simCtx = riftRows?.length ? { rows: riftRows, riftParties: riftRows } : null;

  const linked = saveStore.isLinked;
  const parsed = saveStore.parsed;
  let members = [];
  if (!isBoss) {
    const ps = Array.isArray(parsed?.partySets) && parsed.partySets[0]?.length ? parsed.partySets[0] : (Array.isArray(parsed?.party) ? parsed.party : []);
    members = linked && ps.length ? ps.slice(0, 4) : (linked ? (parsed.ownedHeroIds || []).slice(0, 4) : ['alice', 'ruri', 'chloe', 'rozelin']);
  } else {
    const rp = Array.isArray(parsed?.raidParty) && parsed.raidParty.length ? parsed.raidParty : [];
    members = linked && rp.length ? rp.slice(0, 6) : (linked ? (parsed.ownedHeroIds || []).slice(0, 6) : ['alice', 'ruri', 'chloe', 'estea', 'rozelin', 'historie']);
  }

  let cardsHtml = '';
  if (partyEngine) {
    try {
      if (!isBoss && typeof partyEngine.evaluateRiftPartyCut === 'function') {
        const res = partyEngine.evaluateRiftPartyCut({ members, parsedSave: linked ? parsed : null, simContext: simCtx });
        const c = res?.comfortCut;
        const r = res?.recommendedFarming;
        const trRec = res?.recommendedTrXp;
        const m = res?.minCut;
        const pDps = res?.partySummary?.partyDpsAtRefFloor ?? res?.partyDps;
        const avgTr = Number(res?.partySummary?.avgTrLevel ?? 0);
        const hasTrElig = Boolean(res?.partySummary?.hasTrEligible);
        cardsHtml = `
          <div class="conv-bridge-cards">
            <div class="conv-bridge-card" style="border-top:2px solid var(--accent-positive)">
              <span>여유컷 (2~3분 안정 파밍)</span>
              <strong style="color:var(--accent-positive)">${c?.floor != null ? `${fmtInt(c.floor)}단` : '미달'}</strong>
              <span class="num">${c?.clearTimeSec != null ? `${fmtSec(c.clearTimeSec)}${hasTrElig && c.trLevelsPerHour ? ` · 초월 +${Number(c.trLevelsPerHour).toFixed(2)}렙/시` : ''}` : '—'}</span>
            </div>
            <div class="conv-bridge-card" style="border-top:2px solid var(--accent-crystal)">
              <span>${hasTrElig ? '추천 사냥 단수 (장비·초월 균형)' : '추천 사냥 단수 (초월·신화 최적)'}</span>
              <strong style="color:var(--accent-crystal)">${r?.floor != null ? `${fmtInt(r.floor)}단` : '—'}</strong>
              <span class="num">${r?.clearTimeSec != null ? `${fmtSec(r.clearTimeSec)}${r.transcendentPlusPerHour != null ? ` · 초월+ ${Number(r.transcendentPlusPerHour).toFixed(2)}/시` : ''}${hasTrElig && r.trLevelsPerHour ? ` · +${Number(r.trLevelsPerHour).toFixed(2)}렙/시` : ''}` : '—'}</span>
            </div>
            <div class="conv-bridge-card" style="border-top:2px solid var(--accent-warning)">
              <span>최소컷 (4~5분)${hasTrElig && trRec?.floor != null ? ` · 초월특화 ${trRec.floor}단` : ''}</span>
              <strong style="color:var(--accent-warning)">${m?.floor != null ? `${fmtInt(m.floor)}단` : '미달'}</strong>
              <span class="num">${m?.clearTimeSec != null ? `${fmtSec(m.clearTimeSec)}${hasTrElig && trRec?.trLevelsPerHour ? ` · 초월특화 +${Number(trRec.trLevelsPerHour).toFixed(2)}렙/시` : ''}` : '—'}</span>
            </div>
            <div class="conv-bridge-card">
              <span>4인 예상 파티 DPS${avgTr > 0 ? ` · 평균 초월 ${avgTr}` : ''}</span>
              <strong>${fmtDps(pDps)}</strong>
              <span>${linked ? '내 세이브 4인 실스펙' : '표준 4인 체험 기준'}${res?.partySummary?.sustainGrade ? ` · 유지 ${res.partySummary.sustainGrade}` : ''}</span>
            </div>
          </div>`;
      } else if (isBoss && typeof partyEngine.evaluateWorldBoss6PartyCut === 'function') {
        const res = partyEngine.evaluateWorldBoss6PartyCut({ members, parsedSave: linked ? parsed : null, simContext: simCtx });
        const list = Array.isArray(res?.bosses) ? res.bosses : [];
        cardsHtml = `
          <div class="conv-bridge-cards">
            ${list.slice(0, 5).map(b => `
              <div class="conv-bridge-card">
                <span>${esc(b.shortName || b.name || b.bossId)}</span>
                <strong style="font-size:13px">
                  <span style="color:var(--accent-positive)">여유 ${b.comfortCutStep != null && b.comfortCutStep >= 0 ? `${b.comfortCutStep}단` : '미달'}</span>
                  ·
                  <span style="color:var(--accent-warning)">최소 ${b.minCutStep != null && b.minCutStep >= 0 ? `${b.minCutStep}단` : '미달'}</span>
                </strong>
                <span class="num">DPS ${fmtDps(b.effectivePartyDps)} · ${b.minClearTimeSec != null ? fmtSec(b.minClearTimeSec) : '600초 초과'}</span>
              </div>`).join('')}
          </div>`;
      }
    } catch { /* fallback below */ }
  }

  host.innerHTML = `
    <section class="panel" style="border-color:var(--accent-crystal-border)">
      <div class="panel-head">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <div class="toolbar-group" role="group" aria-label="조합 환산컷 종류">
            <a class="seg-btn" href="#rift" aria-current="${!isBoss ? 'page' : 'false'}">대균열 4인 환산컷</a>
            <a class="seg-btn" href="#boss" aria-current="${isBoss ? 'page' : 'false'}">월드 보스 6인 환산컷</a>
          </div>
          <span class="meta-pill">${linked ? '내 세이브 편성 실스펙' : '표준 체험 편성'} · ${members.map(id => convHeroesById.get(id)?.name || heroes.find(h => h.id === id)?.name || id).join(', ')}</span>
        </div>
        <button type="button" class="btn-primary" id="conv-jump-party-conv" style="min-height:28px;font-size:12px;padding:0 10px">파티 환산에서 멤버 편집 · 상세 보기 →</button>
      </div>
      <div class="conv-party-bridge">
        ${cardsHtml || `<p style="font-size:12px;color:var(--ink-secondary)">파티 환산 엔진(<code>party-conversion-engine.mjs</code>) 연결 시 현재 ${isBoss ? '6인 레이드' : '4인 대균열'} 편성의 여유컷·최소컷·추천 사냥 단수 요약이 이 자리에 실시간 표시됩니다.</p>`}
      </div>
    </section>`;

  host.querySelector('#conv-jump-party-conv')?.addEventListener('click', () => {
    saveStore.setPartyConversionHandoff({
      mode: isBoss ? 'boss' : 'rift',
      members,
    });
    location.assign(`../index.html#파티환산?모드=${isBoss ? '보스' : '균열'}`);
  });
}

function syncConversionSaveChrome() {
  const dock = document.getElementById('topbar-save-dock');
  const label = document.getElementById('topbar-save-label');
  const refreshBtn = document.getElementById('topbar-save-refresh');
  const railDot = document.getElementById('rail-save-dot');
  const linked = saveStore.isLinked;

  dock?.classList.toggle('is-linked', linked);
  if (railDot) railDot.hidden = !linked;
  if (refreshBtn) refreshBtn.hidden = !linked;
  if (label) {
    if (linked) {
      label.textContent = `내 계정 · ${saveStore.parsed?.ownedHeroIds?.length ?? 0}명`;
    } else {
      label.textContent = '세이브본 수집';
    }
  }

  // Quick-fill bar in #character
  const qfBar = document.getElementById('save-quickfill-bar');
  const qfHero = document.getElementById('sqf-hero');
  if (qfBar && qfHero) {
    qfBar.hidden = !(linked && mode === 'character');
    if (linked) {
      const prev = qfHero.value;
      const ownedIds = saveStore.parsed?.ownedHeroIds || [];
      const sorted = [...ownedIds]
        .map(id => [id, heroes.find(h => h.id === id)?.name || id])
        .sort((a, b) => a[1].localeCompare(b[1], 'ko'));
      qfHero.replaceChildren(...sorted.map(([id, name]) => new Option(name, id)));
      if (prev && ownedIds.includes(prev)) qfHero.value = prev;
    }
  }
}

document.getElementById('topbar-save-btn')?.addEventListener('click', async () => {
  if (saveStore.isLinked) {
    if (mode === 'account') {
      openSaveModal({
        onSynced: () => {
          syncConversionSaveChrome();
          renderIntegratedAccountView();
        },
      });
    } else {
      location.hash = '#account';
    }
    return;
  }
  const label = document.getElementById('topbar-save-label');
  if (label) label.textContent = '수집 중...';
  const res = await saveStore.collectDefaultSave();
  syncConversionSaveChrome();
  if (res?.ok) {
    if (mode === 'account') renderIntegratedAccountView();
    else if (mode === 'allout') renderMyAlloutView();
    else if (mode === 'rift' || mode === 'boss') renderPartyCutBridge(mode);
  } else if (res?.code !== 'ABORTED') {
    openSaveModal({
      reason: res?.message || '%APPDATA%\\Voxelpia 경로에서 세이브를 자동 수집하지 못했습니다.',
      onSynced: () => {
        syncConversionSaveChrome();
        if (mode === 'account') renderIntegratedAccountView();
        else if (mode === 'allout') renderMyAlloutView();
        else if (mode === 'rift' || mode === 'boss') renderPartyCutBridge(mode);
      },
    });
  }
});

document.getElementById('topbar-save-refresh')?.addEventListener('click', async () => {
  const res = await saveStore.refreshSavedSource();
  if (res?.ok) {
    if (mode === 'account') renderIntegratedAccountView();
    else if (mode === 'allout') renderMyAlloutView();
    else if (mode === 'rift' || mode === 'boss') renderPartyCutBridge(mode);
    return;
  }
  if (res?.code === 'PICK_FILE_DIRECT') {
    saveStore.openQuickFilePicker(r => {
      if (r?.ok) {
        if (mode === 'account') renderIntegratedAccountView();
        else if (mode === 'allout') renderMyAlloutView();
        else if (mode === 'rift' || mode === 'boss') renderPartyCutBridge(mode);
      } else {
        openSaveModal({ reason: r?.message || '세이브 다시 불러오기에 실패했습니다.' });
      }
    });
    return;
  }
  openSaveModal({ reason: res?.message || '세이브 다시 불러오기에 실패했습니다.' });
});

document.getElementById('sqf-apply-equipped')?.addEventListener('click', async () => {
  const heroId = document.getElementById('sqf-hero')?.value;
  const slot = document.getElementById('sqf-slot')?.value || 'weapon';
  if (!heroId || !saveStore.isLinked) return;
  const analysis = await saveStore.getHeroAnalysis(heroId);
  const heroRec = saveStore.parsed?.heroes?.[heroId];
  const eq = analysis?.actualStats?.conversionInput?.equipped?.[slot] || heroRec?.equipped?.[slot] || null;
  injectSaveSwapIntoConversion({
    heroId,
    level: heroRec?.level ?? 99,
    trLevel: analysis?.actualStats?.conversionInput?.trLevel ?? heroRec?.trLevel ?? 0,
    trAlloc: analysis?.actualStats?.conversionInput?.trAlloc ?? heroRec?.trAlloc ?? {},
    slot,
    equippedItem: eq,
    candidateItem: eq,
    allEquipped: analysis?.actualStats?.conversionInput?.equipped || heroRec?.equipped,
    allocated: analysis?.actualStats?.conversionInput?.allocated || heroRec?.alloc,
    otherModifiers: analysis?.actualStats?.conversionInput?.otherModifiers || [],
    nonTrOtherModifiers: analysis?.actualStats?.conversionInput?.nonTrOtherModifiers || null,
    actualStats: analysis?.actualStats?.displayStats || null,
    activeLoadout: saveStore.parsed?.progress?.[heroId]?.activeLoadout ?? null,
    sourceLabel: `내 세이브 · ${heroes.find(h => h.id === heroId)?.name || heroId} (${SLOT_LABELS[slot] || slot})`,
  });
});

function navigate() {
  const rawHash = location.hash.slice(1);
  const [rawKey = '', rawHeroId = ''] = rawHash.split('/').map(seg => {
    try { return decodeURIComponent(seg); } catch { return seg; }
  });
  const key = rawKey.trim();
  const isAccount = !key || key === 'account' || key === '내계정' || key === '계정' || key === 'allout';
  mode = isAccount ? 'account' : (Object.hasOwn(screenIds, key) ? key : 'account');

  const titleMap = {
    account: '내 계정 · 6대 스탯 & 업글',
    character: '장비 교체 A↔B 환산',
    rift: '균열 4인 · 보스 6인 환산컷',
    boss: '균열 4인 · 보스 6인 환산컷',
  };
  const title = titleMap[mode] || '스펙 환산 워크벤치';
  document.getElementById('mode-heading').textContent = title;
  document.title = `${title} · OBT r111 | 복셀.GG`;

  const activeTabKey = (mode === 'rift' || mode === 'boss') ? 'cut' : mode;
  modeLinks.forEach(a => {
    if (a.dataset.convTab === activeTabKey) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  const acctWs = document.getElementById('account-workspace');
  const stdWs = document.getElementById('conv-standard-workspace');
  const aoWs = document.getElementById('my-allout-workspace');
  const bridgeWs = document.getElementById('conv-party-cut-bridge');
  const sampleBtn = document.getElementById('sample-swap');

  if (acctWs) acctWs.hidden = mode !== 'account';
  if (aoWs) aoWs.hidden = mode !== 'allout';
  if (stdWs) stdWs.hidden = (mode === 'account' || mode === 'allout');
  if (bridgeWs) bridgeWs.hidden = !(mode === 'rift' || mode === 'boss');
  if (sampleBtn) sampleBtn.hidden = mode !== 'character';

  syncConversionSaveChrome();
  if (mode === 'account') {
    renderIntegratedAccountView(rawHeroId || null);
  } else if (mode === 'allout') {
    renderMyAlloutView();
  } else {
    if (mode === 'rift' || mode === 'boss') {
      renderPartyCutBridge(mode);
    }
    showInputs();
    render();
  }
}

form.addEventListener('input', () => render());
form.addEventListener('submit', e => { e.preventDefault(); render(true); });
window.addEventListener('hashchange', navigate);
saveStore.subscribe(() => {
  syncConversionSaveChrome();
  if (mode === 'account') renderIntegratedAccountView();
  else if (mode === 'allout') renderMyAlloutView();
  else if (mode === 'rift' || mode === 'boss') renderPartyCutBridge(mode);
});

async function bootConversion() {
  await saveStore.init();
  syncConversionSaveChrome();
  const pendingHandoff = saveStore.consumeConversionHandoff();
  if (pendingHandoff) {
    injectSaveSwapIntoConversion(pendingHandoff);
  } else {
    navigate();
  }
}

bootConversion();
