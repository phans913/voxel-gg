/**
 * Voxel.GG v2 — Party Conversion Workbench (#파티환산)
 * Proposal A: Dual Workbench Board
 * - Mode 1: Rift 4-Hero Cut (Comfort 2-3m / Recommended Farming Floor / Minimum 4-5m + Floor Scaling Table)
 * - Mode 2: World Boss 6-Hero Cut (5 Bosses Summary Grid + Step 0~7 Table + 6-Hero Matchup & Contribution Breakdown)
 * - Seamlessly binds `src/conversion/party-conversion-engine.mjs` when available, supporting both
 *   local save.json actual stats (with party_sets 1~3 / raid_party 1-click presets) and 30-hero standard trial.
 */

import {
  ASPECT_LABELS, esc, avatarHtml, aspectTag, rolePill, coaxialBarHtml,
  fmtDps, fmtPct, fmtSignedPct, fmtSec, fmtMinSec, fmtMult, fmtInt,
} from '../format.js';
import { store } from '../state.js';
import { loadPartiesIndex } from '../data-adapter.js';
import { saveStore, loadPartyConversionEngine } from '../save-store.js';
import { openSaveModal } from '../overlays/save-modal.js';

const WORLD_BOSS_ORDER = [
  { id: 'wb_vargon', name: '바르곤' },
  { id: 'wb_zephyr', name: '제피르' },
  { id: 'wb_aurel', name: '아우렐' },
  { id: 'wb_valkar', name: '발카르' },
  { id: 'wb_pyrion', name: '피리온' },
];

const CUT_META = {
  recommended: { label: '추천 사냥', cls: 'cut-recommended' },
  comfort: { label: '여유컷', cls: 'cut-comfort' },
  normal: { label: '적정', cls: 'cut-normal' },
  minimum: { label: '최소컷', cls: 'cut-minimum' },
  impossible: { label: '불가', cls: 'cut-impossible' },
};

const EQUIP_SLOT_ORDER = ['weapon', 'helmet', 'armor', 'gloves', 'boots', 'accessory'];
const EQUIP_SLOT_LABELS = {
  weapon: '무기',
  helmet: '투구',
  armor: '갑옷',
  gloves: '장갑',
  boots: '신발',
  accessory: '장신구',
};

function fmtGoldCompact(n) {
  const v = Number(n ?? 0);
  if (!Number.isFinite(v) || v <= 0) return '0';
  if (v >= 1e8) return `${(v / 1e8).toFixed(2)}억`;
  if (v >= 1e4) return `${(v / 1e4).toFixed(1)}만`;
  return fmtInt(Math.round(v));
}

function fmtFloorDelta(before, after) {
  if (before == null && after == null) return '—';
  const bStr = before != null ? `${fmtInt(before)}단` : '미달';
  const aStr = after != null ? `${fmtInt(after)}단` : '미달';
  if (before === after) return `${aStr} <small style="font-weight:600;color:var(--ink-muted)">(유지)</small>`;
  const diff = (after ?? 0) - (before ?? 0);
  const diffCls = diff > 0 ? 'var(--accent-positive)' : 'var(--accent-negative)';
  return `${bStr} → ${aStr} <small style="font-weight:700;color:${diffCls}">(${diff > 0 ? `+${diff}` : diff}단)</small>`;
}

function fmtStepDelta(before, after) {
  const f = s => (s == null || s < 0 ? '미달' : `${s}단`);
  if (before === after) return `${f(after)} <small style="font-weight:600;color:var(--ink-muted)">(유지)</small>`;
  const diff = (after ?? -1) - (before ?? -1);
  const diffCls = diff > 0 ? 'var(--accent-positive)' : 'var(--accent-negative)';
  return `${f(before)} → ${f(after)} <small style="font-weight:700;color:${diffCls}">(${diff > 0 ? `+${diff}` : diff}단)</small>`;
}

function originPillCls(actionType, originType) {
  if (actionType === 'upgrade') return 'is-upgrade';
  if (actionType === 'keep') return 'is-keep';
  if (originType === 'party') return 'is-swap';
  if (originType === 'benched') return 'is-benched';
  if (originType === 'stash') return 'is-stash';
  if (originType === 'inventory') return 'is-bag';
  return 'is-keep';
}

function itemMetaLine(it) {
  if (!it) return '빈 슬롯';
  const parts = [];
  if (it.gradeName) parts.push(it.gradeName);
  if (it.itemLevel) parts.push(`Lv.${it.itemLevel}`);
  if (it.uniqueName) parts.push(`고유:${it.uniqueName}`);
  else if (it.setName) parts.push(`세트:${it.setName}`);
  return parts.join(' · ');
}

function fmtSecWithMin(sec) {
  if (sec == null || !Number.isFinite(Number(sec))) return '—';
  const n = Number(sec);
  return n >= 60 ? `${fmtSec(n)} (${fmtMinSec(n)})` : fmtSec(n);
}

function buildWeaponUniqueTooltip(uniques) {
  if (!Array.isArray(uniques) || !uniques.length) return '';
  return uniques.map(u => {
    const src = u.source === 'engraving' ? '각인' : '본체';
    if (!u.active) return `${u.name}(${src} · ${u.inactiveReason || '미발동'} 0%)`;
    if (u.category === 'amp') return `${u.name}(${src} · 파티 딜증 +${Number(u.partyAmp120Pct ?? 0).toFixed(1)}%)`;
    if (u.category === 'sustain') return `${u.name}(${src} · 생존)`;
    if (u.category === 'utility') return `${u.name}(${src} · 유틸)`;
    return `${u.name}(${src} · ${fmtSignedPct(Number(u.delta120Pct ?? 0), 1)})`;
  }).join(' / ');
}

function renderMemberWeaponUniquePillsHtml(m) {
  if (!m) return '';
  const multPct = Number(m.weaponUniqueMultPct ?? 0);
  const ampPct = Number(m.weaponUniqueAmpPct ?? 0);
  const uniques = Array.isArray(m.weaponUniques) ? m.weaponUniques : [];
  const tip = buildWeaponUniqueTooltip(uniques);
  const pills = [];

  if (Math.abs(multPct) >= 0.05) {
    const cls = multPct > 0 ? 'is-dps' : 'is-neg';
    pills.push(`<span class="wu-pill ${cls}"${tip ? ` title="${esc(tip)}"` : ''}>무기 고유 ${fmtSignedPct(multPct, 1)}</span>`);
  }
  if (ampPct >= 0.05) {
    pills.push(`<span class="wu-pill is-amp"${tip ? ` title="${esc(tip)}"` : ''}>파티 딜증 +${ampPct.toFixed(1)}%</span>`);
  }
  if (!pills.length && uniques.length > 0) {
    const inactive = uniques.find(u => !u.active);
    if (inactive) {
      const lbl = inactive.inactiveReason === '연결 스킬 미장착' ? '연결 스킬 미장착 (0%)' : '고유 미발동 (0%)';
      pills.push(`<span class="wu-pill is-warn"${tip ? ` title="${esc(tip)}"` : ''}>${esc(lbl)}</span>`);
    } else {
      const hasSustain = uniques.some(u => u.category === 'sustain');
      const hasUtil = uniques.some(u => u.category === 'utility');
      if (hasSustain || hasUtil) {
        pills.push(`<span class="wu-pill ${hasSustain ? 'is-sustain' : 'is-util'}"${tip ? ` title="${esc(tip)}"` : ''}>무기 고유 · ${hasSustain ? '생존' : '유틸'}</span>`);
      }
    }
  }
  return pills.length ? `<div class="wu-pill-row" style="margin-top:3px">${pills.join('')}</div>` : '';
}

function classifyCutKey(rawKey, isRecommended = false) {
  if (isRecommended) return 'recommended';
  const s = String(rawKey || '').toLowerCase();
  if (s.includes('recommend') || s === '추천' || s === '최적') return 'recommended';
  if (s.includes('comfort') || s.includes('easy') || s === '여유') return 'comfort';
  if (s.includes('min') || s.includes('limit') || s === '최소' || s === '한계') return 'minimum';
  if (s.includes('impos') || s.includes('fail') || s.includes('timeout') || s === '불가' || s === '초과') return 'impossible';
  return 'normal';
}

function getSavePartyPresets() {
  const parsed = saveStore.parsed;
  if (!parsed) return { riftSets: [], raidParty: [] };

  const rawSets = Array.isArray(parsed.partySets)
    ? parsed.partySets
    : (Array.isArray(parsed.raw?.party_sets) ? parsed.raw.party_sets : []);
  const activeParty = Array.isArray(parsed.party)
    ? parsed.party
    : (Array.isArray(parsed.raw?.party) ? parsed.raw.party : []);
  const raidParty = Array.isArray(parsed.raidParty)
    ? parsed.raidParty
    : (Array.isArray(parsed.raw?.raid_party) ? parsed.raw.raid_party : []);

  const riftSets = [];
  rawSets.forEach((arr, i) => {
    if (Array.isArray(arr) && arr.length > 0) {
      riftSets.push({ label: `세이브 파티 ${i + 1}`, members: arr.slice(0, 4) });
    }
  });
  if (!riftSets.length && activeParty.length > 0) {
    riftSets.push({ label: '현재 파티', members: activeParty.slice(0, 4) });
  }
  return { riftSets, raidParty: raidParty.slice(0, 6) };
}

function buildDefaultMembers(ctx, count) {
  const ownedIds = saveStore.isLinked && !store.partyConvUi.useStandardSpec
    ? (saveStore.parsed?.ownedHeroIds || [])
    : ctx.heroes.map(h => h.id);

  const pool = ownedIds
    .map(id => ctx.heroesById.get(id))
    .filter(Boolean)
    .sort((a, b) => {
      if (saveStore.isLinked && !store.partyConvUi.useStandardSpec) {
        const la = Number(saveStore.parsed?.heroes?.[a.id]?.level ?? 0);
        const lb = Number(saveStore.parsed?.heroes?.[b.id]?.level ?? 0);
        if (lb !== la) return lb - la;
      }
      const sa = Number(a.rift?.voxelScore ?? a.worldBoss?.voxelScore ?? 0);
      const sb = Number(b.rift?.voxelScore ?? b.worldBoss?.voxelScore ?? 0);
      return sb - sa;
    });

  const healers = pool.filter(h => h.partyRole === 'healer');
  const dealers = pool.filter(h => h.partyRole !== 'healer');
  const chosen = [];
  const targetSupports = count >= 6 ? Math.min(2, healers.length) : Math.min(1, healers.length);
  for (let i = 0; i < Math.min(count - targetSupports, dealers.length); i++) {
    chosen.push(dealers[i].id);
  }
  for (let i = 0; i < targetSupports; i++) {
    chosen.push(healers[i].id);
  }
  for (const h of pool) {
    if (chosen.length >= count) break;
    if (!chosen.includes(h.id)) chosen.push(h.id);
  }
  return chosen.slice(0, count);
}

function normalizeRiftEval(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const ps = raw.partySummary || {};
  const comfort = raw.comfortCut || null;
  const minimum = raw.minCut || raw.minimumCut || null;
  const recommended = raw.recommendedFarming || null;
  const recFloor = recommended?.floor ?? null;

  const rawRows = Array.isArray(raw.floorTable) ? raw.floorTable : [];
  const rows = rawRows.map(r => {
    const floor = Number(r.floor ?? 0);
    const isRec = Boolean(r.isRecommended || (recFloor != null && floor === Number(recFloor)));
    const cutKey = classifyCutKey(r.cutType ?? r.cutLabel, isRec);
    return {
      floor,
      cutKey,
      cutLabel: r.cutLabel ?? CUT_META[cutKey]?.label ?? '적정',
      dropLevel: r.dropLevel ?? null,
      mobHpMult: r.mobHpMult ?? null,
      mobAtkMult: r.mobAtkMult ?? null,
      legendaryMult: r.legendaryGradeMult ?? r.legendaryMult ?? null,
      isGradeMultCapped: Boolean(r.isGradeMultCapped),
      shardChancePct: r.shardChancePct ?? null,
      expectedLegendPlusPerRun: r.expectedLegendPlusPerRun ?? null,
      legendPlusPerHour: r.legendPlusPerHour ?? r.farmingIndexPerHour ?? null,
      farmingIndexScore: r.farmingIndexScore ?? null,
      rewardMult: r.rewardMult ?? null,
      clearTimeSec: r.clearTimeSec ?? null,
      clearable: Boolean(r.clearable),
      wipeRisk: Boolean(r.wipeRisk),
      lethalityIndex: r.lethalityIndex ?? null,
      raw: r,
    };
  });

  const te = raw.targetEvaluation || null;
  const targetEval = te ? {
    floor: Number(te.floor ?? 0),
    cutKey: classifyCutKey(te.cutType ?? te.cutLabel, Boolean(te.isRecommended || (recFloor != null && Number(te.floor) === Number(recFloor)))),
    cutLabel: te.cutLabel ?? null,
    dropLevel: te.dropLevel ?? null,
    mobHpMult: te.mobHpMult ?? null,
    mobAtkMult: te.mobAtkMult ?? null,
    legendaryMult: te.legendaryGradeMult ?? null,
    isGradeMultCapped: Boolean(te.isGradeMultCapped),
    clearTimeSec: te.clearTimeSec ?? null,
    legendPlusPerHour: te.legendPlusPerHour ?? te.farmingIndexPerHour ?? null,
    wipeRisk: Boolean(te.wipeRisk),
    clearable: Boolean(te.clearable),
  } : null;

  const rawMembers = Array.isArray(ps.memberContributions) ? ps.memberContributions : [];
  const memberBreakdown = rawMembers.map(m => ({
    heroId: m.heroId || m.id,
    heroName: m.name || m.heroName,
    role: m.role,
    aspect: m.aspect,
    dps: m.effectiveContribDps ?? m.ownDps ?? null,
    ownDps: m.ownDps ?? null,
    sharePct: m.dpsSharePct ?? null,
    ampPct: m.ampProvidedPct ?? null,
    specSource: m.specSource || ps.specMode || 'standard',
    level: m.level ?? 99,
    weaponUniqueMultPct: Number(m.weaponUniqueMultPct ?? 0),
    weaponUniqueAmpPct: Number(m.weaponUniqueAmpPct ?? 0),
    weaponUniques: Array.isArray(m.weaponUniques) ? m.weaponUniques : [],
  }));

  return {
    partyDps: ps.partyDpsAtRefFloor ?? raw.partyDps ?? null,
    refFloor: ps.refFloor ?? null,
    supportCount: ps.supportCount ?? null,
    supportAmpPct: ps.supportAmpPct ?? null,
    sustainScore: ps.sustainScore ?? null,
    sustainGrade: ps.sustainGrade ?? null,
    specSource: ps.specMode ?? 'standard',
    comfort: comfort ? {
      floor: comfort.floor ?? null,
      clearTimeSec: comfort.clearTimeSec ?? null,
      dropLevel: comfort.dropLevel ?? null,
      mobHpMult: comfort.mobHpMult ?? null,
      legendaryMult: comfort.legendaryGradeMult ?? null,
      legendPlusPerHour: comfort.legendPlusPerHour ?? comfort.farmingIndexPerHour ?? null,
      note: comfort.note ?? '2~3분 내 안정 파밍 구간 (≤ 180초)',
    } : null,
    recommended: recommended ? {
      floor: recommended.floor ?? recFloor,
      clearTimeSec: recommended.clearTimeSec ?? null,
      dropLevel: recommended.dropLevel ?? null,
      mobHpMult: recommended.mobHpMult ?? null,
      legendaryMult: recommended.legendaryGradeMult ?? null,
      legendPlusPerHour: recommended.legendPlusPerHour ?? recommended.farmingIndexPerHour ?? null,
      vsComfortPct: recommended.gainVsComfortPct ?? null,
      note: recommended.reason ?? recommended.note ?? '시간당 전설+ 드랍 효율 최적 단수',
    } : null,
    minimum: minimum ? {
      floor: minimum.floor ?? null,
      clearTimeSec: minimum.clearTimeSec ?? null,
      dropLevel: minimum.dropLevel ?? null,
      mobHpMult: minimum.mobHpMult ?? null,
      legendaryMult: minimum.legendaryGradeMult ?? null,
      legendPlusPerHour: minimum.legendPlusPerHour ?? minimum.farmingIndexPerHour ?? null,
      note: minimum.note ?? '제한시간 300초 내 등반 한계 (240~300초)',
    } : null,
    rows,
    targetEval,
    memberBreakdown,
    warnings: Array.isArray(ps.warnings) ? ps.warnings : (Array.isArray(raw.warnings) ? raw.warnings : []),
    calibration: raw.calibration || null,
    raw,
  };
}

function normalizeBossEval(raw, catalog) {
  if (!raw || typeof raw !== 'object') return null;

  const ps = raw.partySummary || {};
  const rawBosses = Array.isArray(raw.bosses) ? raw.bosses : [];

  const bosses = rawBosses.map(b => {
    const bid = b.bossId || b.id;
    const wm = catalog?.worldMatchups?.[bid] || {};
    const stepListRaw = Array.isArray(b.steps) ? b.steps : [];
    const steps = stepListRaw.map(s => {
      const cutKey = classifyCutKey(s.cutType ?? s.cutLabel ?? (s.clearable ? 'normal' : 'impossible'));
      return {
        step: Number(s.step ?? 0),
        stepLabel: s.label ? `${s.step}단` : `${s.step ?? 0}단계`,
        stepSubLabel: s.label ? s.label.replace(' / ', ' · ') : '',
        shortStepLabel: `${s.step ?? 0}단`,
        cutKey,
        cutLabel: s.cutLabel ?? CUT_META[cutKey]?.label ?? '—',
        bossHp: s.bossHp ?? null,
        requiredDps: s.requiredDps600s ?? null,
        comfortRequiredDps: s.comfortRequiredDps360s ?? null,
        dpsRatioPct: s.dpsRatioPct ?? null,
        clearTimeSec: s.clearTimeSec ?? null,
        timeLimitSec: b.timeLimitSec ?? 600,
        clearable: Boolean(s.clearable),
      };
    });

    const fmtStepNum = stepNum => (stepNum == null || stepNum < 0 ? '미달' : `${stepNum}단`);
    const fmtStepSub = (stepNum, stepName) => {
      if (stepNum == null || stepNum < 0 || !stepName) return '';
      const parts = String(stepName).split(' / ');
      return parts[1] || parts[0] || '';
    };

    const rawMembers = Array.isArray(b.memberContributions) ? b.memberContributions : [];
    const memberBreakdown = rawMembers.map(m => ({
      heroId: m.heroId || m.id,
      heroName: m.name || m.heroName,
      role: m.role,
      aspect: m.aspect,
      aspectMult: Number(m.aspectMult ?? 1),
      matchupTag: m.matchupTag || 'neutral',
      specSource: m.specSource || ps.specMode || 'standard',
      dps: m.effectiveContribDps ?? m.ownDps ?? null,
      ownDps: m.ownDps ?? null,
      sharePct: m.dpsSharePct ?? null,
      ampPct: m.ampProvidedPct ?? null,
      level: m.level ?? 99,
      weaponUniqueMultPct: Number(m.weaponUniqueMultPct ?? 0),
      weaponUniqueAmpPct: Number(m.weaponUniqueAmpPct ?? 0),
      weaponUniques: Array.isArray(m.weaponUniques) ? m.weaponUniques : [],
    }));

    return {
      bossId: bid,
      bossName: b.name || WORLD_BOSS_ORDER.find(x => x.id === bid)?.name || bid,
      shortName: b.shortName || WORLD_BOSS_ORDER.find(x => x.id === bid)?.name || bid,
      weak: b.weakAspects || wm.weak || [],
      strong: b.strongAspects || wm.strong || [],
      weakMult: b.weakMult ?? 1.3,
      strongMult: b.strongMult ?? 0.7,
      timeLimitSec: b.timeLimitSec ?? 600,
      comfortTimeLimitSec: b.comfortTimeLimitSec ?? 360,
      comfortStep: b.comfortCutStep ?? -1,
      comfortStepLabel: fmtStepNum(b.comfortCutStep),
      comfortStepSub: fmtStepSub(b.comfortCutStep, b.comfortCutLabel),
      comfortClearTimeSec: b.comfortClearTimeSec ?? null,
      minimumStep: b.minCutStep ?? -1,
      minimumStepLabel: fmtStepNum(b.minCutStep),
      minimumStepSub: fmtStepSub(b.minCutStep, b.minCutLabel),
      minClearTimeSec: b.minClearTimeSec ?? null,
      partyDps: b.effectivePartyDps ?? null,
      matchupSummary: b.matchupSummary || null,
      bestClearTimeSec: b.minClearTimeSec ?? b.comfortClearTimeSec ?? null,
      dpsRatioPct: b.focusStepDpsRatioPct ?? null,
      nextStepNum: b.nextStepNum ?? null,
      nextStepLabel: b.nextStepLabel ?? '',
      nextStepDpsRatioPct: b.nextStepDpsRatioPct ?? b.focusStepDpsRatioPct ?? null,
      nextStepRequiredDps: b.nextStepRequiredDps ?? null,
      nextStepClearTimeSec: b.nextStepClearTimeSec ?? null,
      steps,
      memberBreakdown,
    };
  });

  return {
    bosses,
    partySummary: ps,
    warnings: Array.isArray(ps.warnings) ? ps.warnings : [],
    raw,
  };
}

export async function renderPartyConversionView(main, ctx, route) {
  const ui = store.partyConvUi;

  // Apply URL query or cross-page handoff from conversion/index.html (#rift / #boss)
  const handoff = saveStore.consumePartyConversionHandoff();
  if (handoff) {
    if (handoff.mode === 'boss' || handoff.mode === 'rift') ui.mode = handoff.mode;
    if (Array.isArray(handoff.members) && handoff.members.length) {
      if (ui.mode === 'boss') {
        ui.bossMembers = handoff.members.slice(0, 6);
        ui.bossInitialized = true;
      } else {
        ui.riftMembers = handoff.members.slice(0, 4);
        ui.riftInitialized = true;
      }
    }
    if (handoff.bossId) ui.selectedBossId = handoff.bossId;
    if (handoff.targetFloor != null) ui.targetFloorInput = Number(handoff.targetFloor);
  }
  const qMode = route?.params?.get('모드');
  if (qMode === '보스' || qMode === 'boss') ui.mode = 'boss';
  else if (qMode === '균열' || qMode === 'rift') ui.mode = 'rift';

  const [engine, partiesIndex] = await Promise.all([
    loadPartyConversionEngine(),
    loadPartiesIndex(ctx.engravingMode).catch(() => null),
  ]);
  const simContextObj = {
    rows: partiesIndex?.rows || null,
    riftParties: partiesIndex?.rows || null,
    heroesSummary: ctx.heroesSummary || null,
  };
  let equipDistCache = { key: '', result: null };

  function computeEquipDistCached(members, isBoss, usingSave) {
    if (!usingSave || ui.projectLowLevelOwned || !engine || typeof engine.optimizePartyEquipmentDistribution !== 'function' || !members.length) {
      return null;
    }
    const key = [
      isBoss ? 'boss' : 'rift',
      isBoss ? (ui.selectedBossId || 'wb_vargon') : '',
      members.join(','),
      ui.equipDistMode || 'asIs',
      ui.equipDistIncludeBenched ? '1' : '0',
      saveStore.meta?.syncedAt || '',
      saveStore.parsed?.summary?.equippedCount ?? 0,
      saveStore.parsed?.summary?.bagCount ?? 0,
      saveStore.parsed?.summary?.stashCount ?? 0,
    ].join('|');
    if (equipDistCache.key === key && equipDistCache.result) {
      return equipDistCache.result;
    }
    try {
      const res = engine.optimizePartyEquipmentDistribution({
        parsedSave: saveStore.parsed,
        members,
        mode: isBoss ? 'boss' : 'rift',
        bossId: ui.selectedBossId || 'wb_vargon',
        optimizeMode: ui.equipDistMode === 'enhanceReforge' ? 'enhanceReforge' : 'asIs',
        includeBenchedEquipped: Boolean(ui.equipDistIncludeBenched),
        simContext: simContextObj,
      });
      equipDistCache = { key, result: res };
      return res;
    } catch (err) {
      return { status: 'error', message: String(err?.message || err) };
    }
  }

  function ensureInitialMembers() {
    const presets = getSavePartyPresets();
    if (!ui.riftInitialized) {
      if (saveStore.isLinked && !ui.useStandardSpec && presets.riftSets[0]?.members?.length) {
        ui.riftMembers = presets.riftSets[0].members.slice(0, 4);
        ui.presetLabel = presets.riftSets[0].label;
      } else {
        ui.riftMembers = buildDefaultMembers(ctx, 4);
        ui.presetLabel = saveStore.isLinked && !ui.useStandardSpec ? '보유 추천 4인' : '표준 4인 체험';
      }
      ui.riftInitialized = true;
    }
    if (!ui.bossInitialized) {
      if (saveStore.isLinked && !ui.useStandardSpec && presets.raidParty.length) {
        ui.bossMembers = presets.raidParty.slice(0, 6);
        ui.activePresetKey = 'raid';
      } else {
        ui.bossMembers = buildDefaultMembers(ctx, 6);
        ui.activePresetKey = 'auto';
      }
      ui.projectLowLevelOwned = false;
      ui.presetNotice = null;
      ui.bossInitialized = true;
    }
  }

  function syncModeUrlAndTitle() {
    const isBoss = ui.mode === 'boss';
    const modeLabel = isBoss ? '월드 보스 6인' : '대균열 4인';
    const modeSuffix = ctx.engravingMode === 1 ? ' (각인 1개)' : '';
    document.title = `파티 환산 · ${modeLabel}${modeSuffix} · OBT r101 | 복셀.GG`;
    const params = new URLSearchParams(location.hash.includes('?') ? location.hash.slice(location.hash.indexOf('?') + 1) : '');
    params.set('모드', isBoss ? '보스' : '균열');
    const nextHash = `#파티환산?${params.toString()}`;
    if (location.hash !== nextHash) {
      try {
        history.replaceState(null, '', nextHash);
      } catch { /* ignore */ }
    }
  }

  function render() {
    ensureInitialMembers();
    const linked = saveStore.isLinked;
    const usingSave = linked && !ui.useStandardSpec;
    const isBoss = ui.mode === 'boss';
    const maxSlots = isBoss ? 6 : 4;
    const members = isBoss ? ui.bossMembers : ui.riftMembers;
    const presets = getSavePartyPresets();

    const memberObjs = members.map(id => ctx.heroesById.get(id)).filter(Boolean);
    const supportCount = memberObjs.filter(h => h.partyRole === 'healer').length;

    // Evaluate with official party-conversion-engine.mjs
    let riftEval = null;
    let bossEvalBundle = null;
    let evalError = null;
    const projectedBundle = (usingSave && isBoss && ui.projectLowLevelOwned && typeof engine?.buildProjectedSaveStatsForOwned === 'function')
      ? engine.buildProjectedSaveStatsForOwned(saveStore.parsed, { target: 'boss' })
      : null;

    if (ui.projectLowLevelOwned && ui.equipDistPreview) {
      ui.equipDistPreview = false;
    }
    if (ui.equipDistHeroFilter !== 'all' && !members.includes(ui.equipDistHeroFilter)) {
      ui.equipDistHeroFilter = 'all';
    }

    const equipDist = computeEquipDistCached(members, isBoss, usingSave);
    const previewActive = Boolean(
      usingSave
      && !ui.projectLowLevelOwned
      && ui.equipDistPreview
      && equipDist?.status === 'ready'
      && equipDist.optimizedHeroStatsById,
    );
    const activeHeroStatsById = projectedBundle?.heroStatsById
      || (previewActive ? equipDist.optimizedHeroStatsById : null);

    if (engine && members.length > 0) {
      try {
        if (!isBoss && typeof engine.evaluateRiftPartyCut === 'function') {
          const rawRift = engine.evaluateRiftPartyCut({
            members,
            parsedSave: usingSave ? saveStore.parsed : null,
            heroStatsById: previewActive ? equipDist.optimizedHeroStatsById : null,
            simContext: simContextObj,
            targetFloor: ui.targetFloorInput || undefined,
          });
          riftEval = normalizeRiftEval(rawRift);
          if (ui.targetFloorInput == null && riftEval?.recommended?.floor != null) {
            ui.targetFloorInput = riftEval.recommended.floor;
          }
        } else if (isBoss && typeof engine.evaluateWorldBoss6PartyCut === 'function') {
          const rawBoss = engine.evaluateWorldBoss6PartyCut({
            members,
            parsedSave: usingSave ? saveStore.parsed : null,
            heroStatsById: activeHeroStatsById,
            simContext: simContextObj,
          });
          bossEvalBundle = normalizeBossEval(rawBoss, ctx.catalog);
        }
      } catch (err) {
        evalError = String(err?.message || err);
      }
    }

    const activeBossMeta = WORLD_BOSS_ORDER.find(b => b.id === ui.selectedBossId) || WORLD_BOSS_ORDER[0];
    const autoBtnLabel = isBoss ? `${activeBossMeta.name} 추천 6인` : `추천 ${maxSlots}인 채우기`;

    // Build roster pool
    const ownedSet = saveStore.ownedSet;
    const searchLower = ui.rosterSearch.trim().toLowerCase();
    const rosterPool = ctx.heroes
      .filter(h => {
        if (usingSave && !ownedSet.has(h.id)) return false;
        if (ui.rosterRole !== 'all' && h.partyRole !== ui.rosterRole) return false;
        if (ui.rosterAspect !== 'all' && h.aspect !== ui.rosterAspect) return false;
        if (searchLower && !h.name.toLowerCase().includes(searchLower) && !h.id.toLowerCase().includes(searchLower)) return false;
        return true;
      })
      .sort((a, b) => {
        if (usingSave) {
          const la = Number(saveStore.parsed?.heroes?.[a.id]?.level ?? 0);
          const lb = Number(saveStore.parsed?.heroes?.[b.id]?.level ?? 0);
          if (lb !== la) return lb - la;
        }
        return a.name.localeCompare(b.name, 'ko');
      });

    main.innerHTML = `
      <section class="telemetry-strip" aria-label="파티 환산 상태">
        <div class="telemetry-head">
          <h1 tabindex="-1">파티 환산 · ${isBoss ? '월드 보스 6인' : '대균열 4인'}</h1>
          ${usingSave
            ? `<span class="trust-badge">내 세이브 실스펙 · 보유 ${saveStore.parsed.ownedHeroIds.length}/${ctx.heroes.length}명</span>`
            : `<span class="meta-pill">표준 30명 체험 모드</span>`}
          ${!isBoss
            ? `<span class="meta-pill ${supportCount >= 1 ? 'status-live' : 'status-pending'}">보조 ${supportCount}명${supportCount >= 1 ? ' 충족' : ' · 유지 주의'}</span>`
            : `<span class="meta-pill">6인 레이드 편성 · ${members.length}/6</span>`}
        </div>
        <div class="telemetry-meta">
          ${!linked
            ? `<button type="button" class="btn-primary" id="pc-collect-save" style="min-height:28px;font-size:12px;padding:0 11px">세이브본 수집</button>`
            : `<button type="button" class="btn-xs" id="pc-toggle-spec-src">${usingSave ? '30명 표준 체험으로 전환' : '내 세이브 실스펙으로 복귀'}</button>`}
          <a class="btn-xs" href="./conversion/index.html#${isBoss ? 'boss' : 'rift'}">환산 워크벤치로 →</a>
        </div>
      </section>

      <div class="view-body">
        ${!linked ? `
          <section class="panel" style="border-color:var(--accent-crystal-border);background:var(--accent-crystal-dim);padding:10px 14px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
            <div style="font-size:12.5px;color:var(--ink-primary)">
              <strong>표준 30명 체험 모드</strong> · <span style="color:var(--ink-secondary)">세이브본을 수집하면 내 보유 캐릭터의 실제 육성·장착 6부위 스펙과 <code>party_sets 1~3</code>·<code>raid_party</code>가 즉시 반영됩니다.</span>
            </div>
            <button type="button" class="btn-primary" id="pc-collect-save-banner" style="min-height:30px;font-size:12px;padding:0 12px">세이브본 수집</button>
          </section>` : ''}

        <!-- Mode Switch + Save Party Presets -->
        <div class="toolbar" role="region" aria-label="파티 환산 모드 및 프리셋">
          <div class="toolbar-group" role="group" aria-label="파티 환산 모드">
            <button type="button" class="seg-btn" data-pc-mode="rift" aria-pressed="${!isBoss}">대균열 4인</button>
            <button type="button" class="seg-btn" data-pc-mode="boss" aria-pressed="${isBoss}">월드 보스 6인</button>
          </div>

          <div class="toolbar-group" role="group" aria-label="원클릭 파티 채우기">
            ${!isBoss
              ? presets.riftSets.map((ps, idx) => `
                  <button type="button" class="seg-btn" data-pc-preset="rift-${idx}" aria-pressed="${ui.activePresetKey === `rift-${idx}`}" title="${esc(ps.members.join(', '))}">${esc(ps.label)}</button>
                `).join('')
              : (presets.raidParty.length
                ? `<button type="button" class="seg-btn" data-pc-preset="raid" aria-pressed="${ui.activePresetKey === 'raid'}">세이브 레이드 6인</button>`
                : '')}
            <button type="button" class="seg-btn" data-pc-preset="auto" aria-pressed="${ui.activePresetKey === 'auto'}">${esc(autoBtnLabel)}</button>
            <button type="button" class="seg-btn" data-pc-preset="clear" aria-pressed="${ui.activePresetKey === 'clear'}">비우기</button>
          </div>

          <span class="toolbar-spacer"></span>

          ${equipDist?.status === 'ready' ? `
            <button type="button" class="btn-xs" id="pc-jump-equip-dist" style="border-color:var(--accent-crystal-border);color:var(--accent-crystal)">
              장비 분배 최적화${equipDist.summary.partyDpsDeltaPct > 0.05 ? ` (DPS ${fmtSignedPct(equipDist.summary.partyDpsDeltaPct, 1)})` : ''}
            </button>
          ` : ''}

          ${linked ? `
            <button type="button" class="btn-xs" id="pc-toggle-spec-src-inline">${usingSave ? '30명 표준 체험' : '내 실스펙 복귀'}</button>
          ` : ''}

          <button type="button" class="btn-ghost" id="pc-toggle-roster" aria-expanded="${ui.rosterOpen}">
            ${ui.rosterOpen ? '캐릭터 선택 접기' : `캐릭터 선택 (${usingSave ? `보유 ${saveStore.parsed.ownedHeroIds.length}명` : '전체 30명'})`}
          </button>
        </div>

        <div class="mobile-ref-strip" aria-label="파티 환산 빠른 이동">
          <a class="btn-xs" href="./conversion/index.html#${isBoss ? 'boss' : 'rift'}">환산 워크벤치로 →</a>
          <a class="btn-xs" href="./conversion/index.html#account">내 계정 · 6대 스탯</a>
        </div>

        <!-- Party Slot Dock (4 or 6 slots) -->
        <section class="panel" aria-label="현재 파티 편성">
          <div class="panel-head">
            <h2>
              <span>${isBoss ? '월드 보스 6인 편성' : '대균열 4인 편성'}</span>
              <span class="count-pill">${members.length} / ${maxSlots}명</span>
            </h2>
            <span style="font-size:11.5px;color:var(--ink-secondary)">
              ${usingSave
                ? (projectedBundle
                  ? `주력 실제 스펙 + 미육성 보유 캐릭터 동급 Lv.${projectedBundle.coreLevel} 육성 가정 반영`
                  : '장착 6부위 · 초월 · 석상 · 도감 실제 스펙 반영')
                : '표준 99레벨 기준 체험 · 상단 세이브본 수집 시 내 실제 스펙 반영'}
            </span>
          </div>

          ${isBoss && ui.presetNotice ? `
            <div class="notice-banner" style="margin:0 12px 10px;border-color:${ui.presetNotice.tone === 'projected' ? 'var(--accent-crystal-border)' : 'var(--border-subtle)'};background:${ui.presetNotice.tone === 'projected' ? 'var(--accent-crystal-dim)' : 'var(--bg-rail)'};display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
              <div style="font-size:12px;line-height:1.5">
                <strong>${esc(ui.presetNotice.title)}</strong>
                ${ui.presetNotice.detail ? `<div style="color:var(--ink-secondary);margin-top:2px">${esc(ui.presetNotice.detail)}</div>` : ''}
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                ${usingSave && isBoss && ui.projectLowLevelOwned
                  ? `<button type="button" class="btn-xs" id="pc-toggle-projected">현재 실스펙 그대로 보기</button>`
                  : ''}
                ${usingSave && isBoss && !ui.projectLowLevelOwned && ui.presetNotice.offerProjected
                  ? `<button type="button" class="btn-xs" id="pc-toggle-projected">동급 육성 시 추천 6인 비교</button>`
                  : ''}
                ${ui.presetNotice.targetBossId && ui.presetNotice.targetBossId !== ui.selectedBossId
                  ? `<button type="button" class="btn-xs" data-pc-preset="auto">${esc(activeBossMeta.name)} 추천 6인 적용</button>`
                  : ''}
              </div>
            </div>` : ''}

          <div class="pc-slot-dock ${isBoss ? 'is-six' : ''}">
            ${Array.from({ length: maxSlots }, (_, idx) => {
              const hid = members[idx];
              const h = hid ? ctx.heroesById.get(hid) : null;
              if (!h) {
                return `
                  <button type="button" class="pc-slot-card is-empty" data-pc-open-roster="1">
                    <span>+ ${idx + 1}번 슬롯 추가</span>
                  </button>`;
              }
              const lv = usingSave ? (saveStore.parsed?.heroes?.[h.id]?.level ?? 1) : 99;
              const isProjected = Boolean(projectedBundle?.heroStatsById?.[h.id]);
              return `
                <div class="pc-slot-card">
                  ${avatarHtml(h, 'sm')}
                  <div class="pc-slot-info">
                    <div class="pc-slot-name">${esc(h.name)}</div>
                    <div class="pc-slot-sub">
                      <span class="num">${isProjected ? `Lv.${lv}→${projectedBundle.coreLevel}*` : `Lv.${lv}`}</span>
                      ${rolePill(h.partyRole)}
                      ${aspectTag(h.aspect)}
                    </div>
                  </div>
                  <button type="button" class="pc-slot-remove" data-pc-remove="${esc(h.id)}" aria-label="${esc(h.name)} 제외" title="파티에서 제외">×</button>
                </div>`;
            }).join('')}
          </div>

          <!-- Collapsible Hero Roster Picker -->
          <div id="pc-roster-drawer" ${ui.rosterOpen ? '' : 'hidden'} style="border-top:1px solid var(--border-subtle);padding:10px 12px;background:var(--bg-rail)">
            <div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:8px">
              <input type="search" id="pc-roster-search" class="filter-input" value="${esc(ui.rosterSearch)}" placeholder="캐릭터 이름 검색..." aria-label="파티원 검색" style="width:170px">
              <div class="toolbar-group" role="group" aria-label="역할 필터">
                ${[['all', '전체'], ['dps', '딜러'], ['healer', '보조']].map(([v, l]) => `
                  <button type="button" class="seg-btn" data-pc-role="${v}" aria-pressed="${ui.rosterRole === v}">${l}</button>
                `).join('')}
              </div>
              <div class="toolbar-group" role="group" aria-label="특성 필터">
                ${[['all', '전체'], ...Object.entries(ASPECT_LABELS)].map(([v, l]) => `
                  <button type="button" class="seg-btn" data-pc-aspect="${v}" aria-pressed="${ui.rosterAspect === v}">${l}</button>
                `).join('')}
              </div>
              <span style="margin-left:auto;font-size:11.5px;color:var(--ink-muted)">클릭하여 추가/제거 (${members.length}/${maxSlots})</span>
            </div>
            <div class="roster-grid">
              ${rosterPool.map(h => {
                const selected = members.includes(h.id);
                const lv = usingSave ? (saveStore.parsed?.heroes?.[h.id]?.level ?? 1) : 99;
                return `
                  <button type="button" class="roster-tile" data-pc-pick="${esc(h.id)}" data-selected="${selected}">
                    ${avatarHtml(h, 'md')}
                    <span>${esc(h.name)}</span>
                    <span class="num" style="font-size:10px;color:${selected ? 'var(--accent-crystal)' : 'var(--ink-muted)'}">
                      ${selected ? '선택됨' : (usingSave ? `Lv.${lv}` : (h.partyRole === 'healer' ? '보조' : '딜러'))}
                    </span>
                  </button>`;
              }).join('') || '<p style="font-size:12px;color:var(--ink-muted);padding:8px">조건에 맞는 캐릭터가 없습니다.</p>'}
            </div>
          </div>
        </section>

        ${!engine ? `
          <div class="notice-banner">
            <div>
              <strong>파티 환산 엔진(<code>party-conversion-engine.mjs</code>) 연결 대기 중</strong>
              <p style="margin-top:4px;color:var(--ink-secondary)">파티 편성·세이브 프리셋 UI는 준비 완료되었습니다. PCK r102 기반 대균열 4인·월드 보스 6인 엔진이 합류하면 여유컷·최소컷·추천 사냥 단수·5보스 도달 단계가 즉시 계산됩니다.</p>
            </div>
          </div>` : ''}

        ${evalError ? `
          <div class="notice-banner" style="border-color:rgba(251,113,133,0.45);background:var(--accent-negative-bg)">
            <div>
              <strong>파티 환산 계산 오류</strong>
              <p style="margin-top:4px">${esc(evalError)}</p>
            </div>
          </div>` : ''}

        ${members.length === 0 ? `
          <div class="empty-box panel">
            <strong>파티원을 1명 이상 선택해 주세요</strong>
            <p style="font-size:12.5px">상단의 <strong>추천 ${maxSlots}인 채우기</strong>나 세이브 파티 프리셋으로 바로 시작할 수 있습니다.</p>
          </div>` : ''}

        ${previewActive ? `
          <div class="notice-banner" style="border-color:var(--accent-crystal-border);background:var(--accent-crystal-dim);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
            <div style="font-size:12.5px;line-height:1.5">
              <strong>최적 장비 분배 미리보기 적용 중</strong> ·
              <span style="color:var(--ink-secondary)">
                ${ui.equipDistMode === 'enhanceReforge' ? '+15 강화·1줄 재련 포함 최적 분배' : '현재 상태 그대로(0원) 재배치'} 적용 시 예상 환산입니다
                (파티 DPS <strong class="num" style="color:var(--accent-positive)">${fmtSignedPct(equipDist.summary.partyDpsDeltaPct, 1)}</strong> · 교체 ${equipDist.summary.changedSlotCount}건).
              </span>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="btn-xs" id="pc-dist-preview-off-banner">원래 장착 스펙으로 복귀</button>
            </div>
          </div>` : ''}

        ${engine && members.length > 0 && !isBoss && riftEval ? renderRiftBoardHtml(ctx, riftEval, members) : ''}
        ${engine && members.length > 0 && isBoss && bossEvalBundle ? renderBossBoardHtml(ctx, bossEvalBundle, members) : ''}
        ${engine && members.length > 0 ? renderPartyEquipDistPanelHtml(ctx, equipDist, members, { usingSave, isBoss, previewActive, activeBossMeta }) : ''}
      </div>`;

    bindEvents(riftEval, bossEvalBundle, members, equipDist);
    syncModeUrlAndTitle();

    // Always sync right inspector with current Party Conversion view selection
    if (!isBoss && riftEval?.rows?.length) {
      const targetRow = riftEval.rows.find(r => r.floor === ui.selectedFloor)
        || riftEval.rows.find(r => r.cutKey === 'recommended')
        || riftEval.rows[0];
      if (targetRow) {
        ui.selectedFloor = targetRow.floor;
        store.inspectorTarget = { type: 'party-conv-floor', id: `floor-${targetRow.floor}`, data: { row: targetRow, evaluation: riftEval, members } };
        store.emit('inspector');
      }
    } else if (isBoss && bossEvalBundle?.bosses?.length) {
      const activeBoss = bossEvalBundle.bosses.find(b => b.bossId === ui.selectedBossId) || bossEvalBundle.bosses[0];
      if (activeBoss) {
        ui.selectedBossId = activeBoss.bossId;
        store.inspectorTarget = { type: 'party-conv-boss', id: activeBoss.bossId, data: { bossEval: activeBoss, members } };
        store.emit('inspector');
      }
    }
  }

  function renderRiftBoardHtml(ctx, ev, members) {
    const c = ev.comfort;
    const rec = ev.recommended;
    const min = ev.minimum;
    const rows = ev.rows || [];
    const maxLph = Math.max(0.01, ...rows.map(r => Number(r.legendPlusPerHour ?? 0)));
    const targetVal = ui.targetFloorInput ?? rec?.floor ?? c?.floor ?? 100;
    const targetRow = ev.targetEval || rows.find(r => r.floor === Number(targetVal)) || null;
    const memberList = Array.isArray(ev.memberBreakdown) ? ev.memberBreakdown : [];
    const maxRiftShare = Math.max(1, ...memberList.map(m => Number(m.sharePct ?? 0)));

    return `
      <!-- 3-KPI Contrast Cards: Comfort / Recommended Farming / Minimum Limit -->
      <section class="pc-kpi-trio" aria-label="대균열 4인 핵심 환산컷">
        <article class="pc-kpi-card is-comfort">
          <div class="pc-kpi-head">
            <span>여유컷 · 안정 파밍 (2~3분)</span>
            <span class="pc-cut-badge cut-comfort">≤ 180초</span>
          </div>
          <div class="pc-kpi-floor">${c?.floor != null ? `${fmtInt(c.floor)}단` : '미달'}</div>
          <div class="pc-kpi-meta">
            <span>예상 <strong>${fmtSecWithMin(c?.clearTimeSec)}</strong></span>
            ${c?.legendaryMult != null ? `<span>전설+ <strong>${fmtMult(c.legendaryMult)}</strong></span>` : ''}
            ${c?.legendPlusPerHour != null ? `<span>시당 <strong>${Number(c.legendPlusPerHour).toFixed(1)}개</strong></span>` : ''}
          </div>
          <div class="pc-kpi-note">${esc(c?.note || '2~3분 내 쾌적 주회 가능한 최대 단수')}</div>
        </article>

        <article class="pc-kpi-card is-recommended">
          <div class="pc-kpi-head">
            <span>추천 사냥 단수 · 최고 전설+/시간</span>
            <span class="pc-cut-badge cut-recommended">최적 파밍</span>
          </div>
          <div class="pc-kpi-floor">${rec?.floor != null ? `${fmtInt(rec.floor)}단` : '—'}</div>
          <div class="pc-kpi-meta">
            <span>예상 <strong>${fmtSecWithMin(rec?.clearTimeSec)}</strong></span>
            ${rec?.legendPlusPerHour != null ? `<span>시당 전설+ <strong>${Number(rec.legendPlusPerHour).toFixed(1)}개</strong></span>` : ''}
            ${rec?.vsComfortPct != null ? `<span style="color:var(--accent-positive)">여유컷 대비 <strong>${fmtSignedPct(rec.vsComfortPct, 1)}</strong></span>` : ''}
          </div>
          <div class="pc-kpi-note">${esc(rec?.note || '99제 개방(16단+) · 전설+ 드랍 배수(100단 3.00× 캡) ÷ (예상 시간 + 15초)')}</div>
        </article>

        <article class="pc-kpi-card is-minimum">
          <div class="pc-kpi-head">
            <span>최소컷 · 등반 한계 (4~5분)</span>
            <span class="pc-cut-badge cut-minimum">240~300초</span>
          </div>
          <div class="pc-kpi-floor">${min?.floor != null ? `${fmtInt(min.floor)}단` : '미달'}</div>
          <div class="pc-kpi-meta">
            <span>예상 <strong>${fmtSecWithMin(min?.clearTimeSec)}</strong></span>
            ${min?.mobHpMult != null ? `<span>몹 HP <strong>${fmtMult(min.mobHpMult)}</strong></span>` : ''}
            ${min?.legendPlusPerHour != null ? `<span>시당 <strong>${Number(min.legendPlusPerHour).toFixed(1)}개</strong></span>` : ''}
          </div>
          <div class="pc-kpi-note">${esc(min?.note || '제한시간 300초 내 돌파 가능한 최대 등반 단수')}</div>
        </article>
      </section>

      ${ev.warnings?.length ? `
        <div class="notice-banner">
          <div>${ev.warnings.map(w => `<div>• ${esc(w)}</div>`).join('')}</div>
        </div>` : ''}

      <!-- Floor Comparison Table + Target Floor Mini Simulator -->
      <section class="panel" aria-label="대균열 단수별 비교표">
        <div class="panel-head">
          <h2>
            <span>단수별 몹 배수 · 전설+ 확률 배수 · 시간당 파밍 효율</span>
            <span class="count-pill">파티 DPS ${fmtDps(ev.partyDps)}${ev.sustainGrade ? ` · 유지 ${ev.sustainGrade}` : ''}</span>
          </h2>
          <span style="font-size:11.5px;color:var(--ink-secondary)">전설+ 배수 100단 3.00× 캡 · 16단+ 99제 개방 · 행 클릭 시 우측 4인 분해</span>
        </div>

        <div class="pc-target-bar">
          <div class="pc-target-controls">
            <strong>목표 단수 직접 확인</strong>
            <input type="range" id="pc-target-range" min="1" max="150" step="1" value="${esc(targetVal)}" aria-label="목표 단수 슬라이더">
            <input type="number" id="pc-target-input" min="1" max="200" step="1" value="${esc(targetVal)}" aria-label="목표 단수 입력">
            <span>단</span>
          </div>
          ${targetRow ? `
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span class="pc-cut-badge ${CUT_META[targetRow.cutKey]?.cls || 'cut-normal'}">${esc(targetRow.cutLabel || CUT_META[targetRow.cutKey]?.label || '적정')}</span>
              <span>예상 <strong class="num">${targetRow.clearTimeSec != null ? fmtSec(targetRow.clearTimeSec) : '제한 초과'}</strong></span>
              <span>몹 <strong class="num">${fmtMult(targetRow.mobHpMult)}</strong></span>
              <span>전설+ <strong class="num" style="color:var(--accent-crystal)">${fmtMult(targetRow.legendaryMult)}${targetRow.isGradeMultCapped ? ' (캡)' : ''}</strong></span>
              ${targetRow.legendPlusPerHour != null ? `<span>시당 <strong class="num" style="color:var(--accent-positive)">${Number(targetRow.legendPlusPerHour).toFixed(1)}개</strong></span>` : ''}
              ${targetRow.wipeRisk ? `<span class="pc-cut-badge cut-impossible">생존 주의</span>` : ''}
            </div>` : ''}
        </div>

        <div class="table-scroll">
          <table class="data-grid responsive-cards" aria-label="대균열 단수별 파밍 효율 비교">
            <thead>
              <tr>
                <th scope="col">단수</th>
                <th scope="col">컷 구분</th>
                <th scope="col" class="num-col">몹 HP 배수</th>
                <th scope="col" class="num-col">몹 공격 배수</th>
                <th scope="col" class="num-col">전설+ 확률 배수</th>
                <th scope="col" class="num-col">예상 클리어 시간</th>
                <th scope="col">시간당 전설+ 파밍 효율</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map(r => {
                const cm = CUT_META[r.cutKey] || CUT_META.normal;
                const pct = r.farmingIndexScore != null
                  ? Math.min(100, Math.max(0, Number(r.farmingIndexScore)))
                  : (r.legendPlusPerHour != null ? Math.min(100, (Number(r.legendPlusPerHour) / maxLph) * 100) : 0);
                const barTone = r.cutKey === 'recommended' ? 'positive' : (r.cutKey === 'impossible' || r.wipeRisk ? 'negative' : '');
                return `
                  <tr class="selectable ${ui.selectedFloor === r.floor ? 'is-selected' : ''}" data-pc-floor="${r.floor}">
                    <td data-label="단수">
                      <strong class="num">${fmtInt(r.floor)}단</strong>
                      ${r.dropLevel ? `<span style="font-size:10.5px;color:var(--ink-muted);margin-left:3px">${r.dropLevel}제</span>` : ''}
                    </td>
                    <td data-label="컷 구분">
                      <span class="pc-cut-badge ${cm.cls}">${esc(r.cutLabel || cm.label)}</span>
                      ${r.wipeRisk ? `<span class="pc-cut-badge cut-impossible" style="margin-left:3px">전멸 위험</span>` : ''}
                    </td>
                    <td class="num-col" data-label="몹 HP 배수"><span class="num">${fmtMult(r.mobHpMult)}</span></td>
                    <td class="num-col" data-label="몹 공격 배수"><span class="num">${fmtMult(r.mobAtkMult)}</span></td>
                    <td class="num-col" data-label="전설+ 배수">
                      <span class="num" style="color:var(--accent-crystal);font-weight:700">${fmtMult(r.legendaryMult)}</span>
                      ${r.isGradeMultCapped ? `<span style="font-size:10px;color:var(--ink-muted)"> 캡</span>` : ''}
                    </td>
                    <td class="num-col" data-label="예상 시간">
                      <div class="metric-stack">
                        <span class="metric-val">${r.clearTimeSec != null ? fmtSec(r.clearTimeSec) : '제한 초과'}</span>
                        ${r.clearTimeSec != null && Number(r.clearTimeSec) >= 60 ? `<span class="metric-sub">${fmtMinSec(r.clearTimeSec)}</span>` : (r.clearTimeSec == null ? `<span class="metric-sub">&gt; 300초</span>` : '')}
                      </div>
                    </td>
                    <td class="card-span-2" data-label="시간당 전설+">
                      ${coaxialBarHtml(pct, r.legendPlusPerHour != null ? `${Number(r.legendPlusPerHour).toFixed(1)}개/시` : '—', barTone)}
                    </td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </section>

      ${memberList.length ? `
        <section class="panel" aria-label="대균열 4인 개별 기여도 분해">
          <div class="panel-head">
            <h2>
              <span>대균열 ${ev.refFloor != null ? `${fmtInt(ev.refFloor)}단 기준 · ` : ''}4인 기여 분해</span>
              <span class="count-pill">${memberList.length}명</span>
            </h2>
            <span style="font-size:11.5px;color:var(--ink-secondary)">무기 고유 옵션 · 각인 실측 기여 반영</span>
          </div>
          <div class="pc-contrib-list">
            ${memberList.map(m => {
              const h = ctx.heroesById.get(m.heroId) || { id: m.heroId, name: m.heroName || m.heroId, aspect: m.aspect || 'strife', partyRole: m.role || 'dps' };
              const barPct = m.sharePct != null ? Math.min(100, (Number(m.sharePct) / maxRiftShare) * 100) : 0;
              return `
                <div class="pc-contrib-row">
                  <div style="display:flex;align-items:center;gap:8px;min-width:0">
                    ${avatarHtml(h, 'sm')}
                    <div style="min-width:0">
                      <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
                        <strong style="font-size:12.5px">${esc(h.name)}</strong>
                        ${rolePill(h.partyRole)}
                        ${aspectTag(h.aspect)}
                      </div>
                      <div style="font-size:11px;color:var(--ink-muted)">
                        Lv.${esc(m.level ?? 99)}${m.ampPct ? ` · 동료 딜증 ${fmtSignedPct(m.ampPct, 1)}` : ''}${m.ownDps != null ? ` · 본인 ${fmtDps(m.ownDps)}` : ''}
                      </div>
                      ${renderMemberWeaponUniquePillsHtml(m)}
                    </div>
                  </div>
                  <div style="display:flex;flex-direction:column;gap:3px;min-width:0">
                    <div style="display:flex;justify-content:space-between;font-size:11.5px;gap:6px">
                      <strong class="num">${m.dps != null ? fmtDps(m.dps) : '—'}</strong>
                      <span class="num" style="color:var(--ink-secondary)">${m.sharePct != null ? fmtPct(m.sharePct, 1) : '—'}</span>
                    </div>
                    <div class="coaxial-track" style="width:100%">
                      <div class="coaxial-fill" style="width:${barPct.toFixed(1)}%"></div>
                    </div>
                  </div>
                  <a class="btn-xs" href="./conversion/index.html#account/${encodeURIComponent(h.id)}">보강 →</a>
                </div>`;
            }).join('')}
          </div>
        </section>` : ''}`;
  }

  function renderBossBoardHtml(ctx, bundle, members) {
    const bosses = bundle.bosses || [];
    const activeBoss = bosses.find(b => b.bossId === ui.selectedBossId) || bosses[0] || null;
    const memberList = activeBoss?.memberBreakdown || [];
    const maxShare = Math.max(1, ...memberList.map(m => Number(m.sharePct ?? 0)));

    return `
      <!-- 5 World Boss Summary Cards (PCK r102: Weak 1.3x / Strong 0.7x / 600s limit) -->
      <section class="pc-wb-grid" aria-label="5대 월드 보스 6인 도달 단계 요약">
        ${bosses.map(b => {
          const isSelected = activeBoss && b.bossId === activeBoss.bossId;
          const nextRatio = b.nextStepDpsRatioPct != null ? Number(b.nextStepDpsRatioPct) : Number(b.dpsRatioPct ?? 0);
          const pct = Math.min(100, Math.max(0, nextRatio));
          const progressLbl = b.nextStepNum != null
            ? `${b.nextStepNum}단 ${fmtPct(nextRatio, 0)}`
            : '7단 완주';
          return `
            <button type="button" class="pc-wb-card" data-pc-boss="${esc(b.bossId)}" aria-pressed="${isSelected}">
              <div class="pc-wb-title">
                <span>${esc(b.shortName || b.bossName)}</span>
                <span class="num" style="font-size:11px;color:var(--ink-secondary)">${b.bestClearTimeSec != null ? fmtSec(b.bestClearTimeSec) : '600초 초과'}</span>
              </div>
              <div style="display:flex;gap:3px;flex-wrap:wrap">
                ${(b.weak || []).map(a => `<span class="pc-matchup-pill is-weak" title="약점 1.3×">약 ${esc(ASPECT_LABELS[a] || a)}</span>`).join('')}
                ${(b.strong || []).map(a => `<span class="pc-matchup-pill is-strong" title="강점 0.7×">강 ${esc(ASPECT_LABELS[a] || a)}</span>`).join('')}
              </div>
              <div class="pc-wb-steps">
                <div class="pc-wb-step-box">
                  <span>여유 (≤360초)</span>
                  <strong style="color:var(--accent-positive)">${esc(b.comfortStepLabel)}${b.comfortStepSub ? `<small style="font-weight:500;color:var(--ink-muted);margin-left:3px">${esc(b.comfortStepSub)}</small>` : ''}</strong>
                </div>
                <div class="pc-wb-step-box">
                  <span>최소 (≤600초)</span>
                  <strong style="color:var(--accent-warning)">${esc(b.minimumStepLabel)}${b.minimumStepSub ? `<small style="font-weight:500;color:var(--ink-muted);margin-left:3px">${esc(b.minimumStepSub)}</small>` : ''}</strong>
                </div>
              </div>
              <div style="font-size:11px;color:var(--ink-muted);display:flex;justify-content:space-between">
                <span>상성 반영 DPS</span>
                <strong class="num" style="color:var(--ink-primary)">${fmtDps(b.partyDps)}</strong>
              </div>
              ${coaxialBarHtml(pct, progressLbl, b.nextStepNum == null || nextRatio >= 100 ? 'positive' : '')}
            </button>`;
        }).join('')}
      </section>

      ${bundle.warnings?.length ? `
        <div class="notice-banner">
          <div>${bundle.warnings.map(w => `<div>• ${esc(w)}</div>`).join('')}</div>
        </div>` : ''}

      ${activeBoss ? `
        <div class="account-split">
          <!-- Left: Step 0~7 Cut Table -->
          <section class="panel" aria-label="${esc(activeBoss.bossName)} 단계별 환산컷">
            <div class="panel-head">
              <h2>
                <span>${esc(activeBoss.bossName)} · 단계별 6인 환산컷 (Step 0~7)</span>
              </h2>
              <span class="count-pill">제한 600초 · 약점 1.3× / 강점 0.7×</span>
            </div>
            <div class="table-scroll">
              <table class="data-grid responsive-cards">
                <thead>
                  <tr>
                    <th scope="col">단계</th>
                    <th scope="col">컷 구분</th>
                    <th scope="col" class="num-col">필요 DPS (600초)</th>
                    <th scope="col" class="num-col">현재 대비</th>
                    <th scope="col" class="num-col">예상 클리어</th>
                  </tr>
                </thead>
                <tbody>
                  ${(activeBoss.steps || []).map(s => {
                    const cm = CUT_META[s.cutKey] || CUT_META.normal;
                    const ratioCls = Number(s.dpsRatioPct) >= 166 ? 'positive' : Number(s.dpsRatioPct) >= 100 ? '' : 'negative';
                    return `
                      <tr>
                        <td data-label="단계">
                          <div class="metric-stack" style="align-items:flex-start">
                            <strong class="num">${esc(s.stepLabel)}</strong>
                            ${s.stepSubLabel ? `<span class="metric-sub">${esc(s.stepSubLabel)}</span>` : ''}
                          </div>
                        </td>
                        <td data-label="컷 구분"><span class="pc-cut-badge ${cm.cls}">${esc(s.cutLabel || cm.label)}</span></td>
                        <td class="num-col" data-label="필요 DPS"><span class="num">${fmtDps(s.requiredDps)}</span></td>
                        <td class="num-col" data-label="현재 대비"><span class="metric-val ${ratioCls}">${s.dpsRatioPct != null ? fmtPct(s.dpsRatioPct, 1) : '—'}</span></td>
                        <td class="num-col" data-label="예상 클리어">
                          <div class="metric-stack">
                            <span class="metric-val">${s.clearTimeSec != null ? fmtSec(s.clearTimeSec) : '시간 초과'}</span>
                            ${s.clearTimeSec != null && Number(s.clearTimeSec) >= 60 ? `<span class="metric-sub">${fmtMinSec(s.clearTimeSec)}</span>` : ''}
                          </div>
                        </td>
                      </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </section>

          <!-- Right: 6-Hero Individual Contribution & Matchup Breakdown -->
          <section class="panel" aria-label="6인 개별 기여도 분해">
            <div class="panel-head">
              <h2>${esc(activeBoss.shortName)} · 6인 상성 &amp; 기여 분해</h2>
              <span class="count-pill">
                ${activeBoss.matchupSummary ? `유리 ${activeBoss.matchupSummary.weakCount} · 중립 ${activeBoss.matchupSummary.neutralCount} · 불리 ${activeBoss.matchupSummary.strongCount}` : `${members.length}명`}
              </span>
            </div>
            <div class="pc-contrib-list">
              ${memberList.map(m => {
                const h = ctx.heroesById.get(m.heroId) || { id: m.heroId, name: m.heroName || m.heroId, aspect: m.aspect || 'strife', partyRole: m.role || 'dps' };
                const mult = Number(m.aspectMult ?? 1);
                const mCls = mult > 1.05 ? 'is-weak' : mult < 0.95 ? 'is-strong' : 'is-neutral';
                const mLbl = mult > 1.05 ? `유리 ${mult.toFixed(1)}×` : mult < 0.95 ? `불리 ${mult.toFixed(1)}×` : '중립 1.0×';
                const barPct = m.sharePct != null ? Math.min(100, (Number(m.sharePct) / maxShare) * 100) : 0;
                return `
                  <div class="pc-contrib-row">
                    <div style="display:flex;align-items:center;gap:8px;min-width:0">
                      ${avatarHtml(h, 'sm')}
                      <div style="min-width:0">
                        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
                          <strong style="font-size:12.5px">${esc(h.name)}</strong>
                          <span class="pc-matchup-pill ${mCls}">${mLbl}</span>
                        </div>
                        <div style="font-size:11px;color:var(--ink-muted)">
                          ${h.partyRole === 'healer' ? '보조' : '딜러'}${m.ampPct ? ` · 딜증 ${fmtSignedPct(m.ampPct, 1)}` : ''}${m.ownDps != null ? ` · 본인 ${fmtDps(m.ownDps)}` : ''}
                        </div>
                        ${renderMemberWeaponUniquePillsHtml(m)}
                      </div>
                    </div>
                    <div style="display:flex;flex-direction:column;gap:3px;min-width:0">
                      <div style="display:flex;justify-content:space-between;font-size:11.5px;gap:6px">
                        <strong class="num">${m.dps != null ? fmtDps(m.dps) : '—'}</strong>
                        <span class="num" style="color:var(--ink-secondary)">${m.sharePct != null ? fmtPct(m.sharePct, 1) : '—'}</span>
                      </div>
                      <div class="coaxial-track" style="width:100%">
                        <div class="coaxial-fill ${mult > 1.05 ? 'positive' : ''}" style="width:${barPct.toFixed(1)}%"></div>
                      </div>
                    </div>
                    <a class="btn-xs" href="./conversion/index.html#account/${encodeURIComponent(h.id)}">보강 →</a>
                  </div>`;
              }).join('')}
            </div>
          </section>
        </div>` : ''}
    `;
  }

  function renderPartyEquipDistPanelHtml(ctx, dist, members, { usingSave, isBoss, previewActive, activeBossMeta }) {
    if (!usingSave) {
      return `
        <section class="panel" id="pc-equip-dist-panel" aria-label="파티 장비 최적 분배">
          <div class="panel-head">
            <h2>
              <span>파티 장비 최적 분배 · 장착·가방·창고 통합</span>
              <span class="count-pill">세이브 필요</span>
            </h2>
          </div>
          <div style="padding:14px 16px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px">
            <div style="font-size:12.5px;color:var(--ink-secondary);line-height:1.55">
              세이브본을 수집하면 현재 보유 중인 모든 장비(파티원 장착 · 미출전 장착 · 가방 · 창고)를 <strong>1:1 비중복 전역 최적화</strong>로 재배치해
              파티 환산(여유컷·최소컷·보스 클리어 시간)을 가장 크게 올리는 장비 분배 플랜을 바로 제시합니다.
            </div>
            <button type="button" class="btn-primary" id="pc-dist-collect-save" style="min-height:30px;font-size:12px;padding:0 12px">세이브본 수집</button>
          </div>
        </section>`;
    }

    if (ui.projectLowLevelOwned) {
      return `
        <section class="panel" id="pc-equip-dist-panel" aria-label="파티 장비 최적 분배">
          <div class="panel-head">
            <h2>
              <span>파티 장비 최적 분배 · 장착·가방·창고 통합</span>
              <span class="count-pill">동급 육성 가정 중</span>
            </h2>
            <button type="button" class="btn-xs" id="pc-dist-exit-projected">현재 실스펙으로 전환</button>
          </div>
          <div style="padding:12px 14px;font-size:12px;color:var(--ink-secondary)">
            현재 미육성 보유 캐릭터를 주력 동급 육성으로 가정해 비교 중입니다. 실제 보유 장비를 파티원에게 분배하려면 <strong>현재 실스펙으로 전환</strong>해 주세요.
          </div>
        </section>`;
    }

    if (!dist || dist.status !== 'ready') {
      return `
        <section class="panel" id="pc-equip-dist-panel" aria-label="파티 장비 최적 분배">
          <div class="panel-head">
            <h2><span>파티 장비 최적 분배 · 장착·가방·창고 통합</span></h2>
          </div>
          <div style="padding:14px;font-size:12.5px;color:var(--ink-secondary)">
            ${esc(dist?.message || '현재 파티의 보유 캐릭터 장비 분배를 계산할 수 없습니다.')}
          </div>
        </section>`;
    }

    const sum = dist.summary;
    const isEnh = dist.optimizeMode === 'enhanceReforge';
    const actions = Array.isArray(dist.actions) ? dist.actions : [];
    const byHero = Array.isArray(dist.byHero) ? dist.byHero : [];

    const filteredActions = actions.filter(a => {
      if (ui.equipDistHeroFilter !== 'all' && a.heroId !== ui.equipDistHeroFilter) return false;
      if (ui.equipDistSlotFilter !== 'all' && a.slot !== ui.equipDistSlotFilter) return false;
      return true;
    });
    const visibleHeroes = ui.equipDistHeroFilter === 'all'
      ? byHero
      : byHero.filter(h => h.heroId === ui.equipDistHeroFilter);

    const originStats = dist.poolStats?.byOrigin || {};
    const poolSummaryText = `총 ${fmtInt(dist.poolStats?.totalItems ?? 0)}점 (파티 ${originStats.party ?? 0} · 미출전 ${originStats.benched ?? 0} · 가방 ${originStats.inventory ?? 0} · 창고 ${originStats.stash ?? 0})`;
    const dpsDeltaCls = sum.partyDpsDeltaPct > 0.05 ? 'var(--accent-positive)' : 'var(--ink-muted)';

    const renderKpiStrip = () => {
      if (!isBoss && sum.riftDiff) {
        const rd = sum.riftDiff;
        const lphBefore = rd.lphBefore != null ? Number(rd.lphBefore).toFixed(1) : '—';
        const lphAfter = rd.lphAfter != null ? Number(rd.lphAfter).toFixed(1) : '—';
        return `
          <div class="pc-dist-kpi-strip" aria-label="장비 분배 전후 대균열 환산 변화">
            <div class="pc-dist-kpi is-highlight">
              <span class="pc-dist-kpi-label">대균열 파티 DPS</span>
              <div class="pc-dist-kpi-val">
                <span>${fmtDps(sum.baselinePartyDps)} → ${fmtDps(sum.optimizedPartyDps)}</span>
                <span style="color:${dpsDeltaCls};font-size:13px">${fmtSignedPct(sum.partyDpsDeltaPct, 1)}</span>
              </div>
              <span class="pc-dist-kpi-sub">교체·이동 ${sum.changedSlotCount}건${isEnh && sum.upgradeOnlySlotCount ? ` · 기존강화 ${sum.upgradeOnlySlotCount}건` : ''} (${dist.elapsedMs}ms)</span>
            </div>
            <div class="pc-dist-kpi">
              <span class="pc-dist-kpi-label">여유컷 (≤ 180초)</span>
              <div class="pc-dist-kpi-val">${fmtFloorDelta(rd.comfortBefore, rd.comfortAfter)}</div>
              <span class="pc-dist-kpi-sub">2~3분 안정 주회 한계</span>
            </div>
            <div class="pc-dist-kpi">
              <span class="pc-dist-kpi-label">추천 사냥 단수</span>
              <div class="pc-dist-kpi-val">${fmtFloorDelta(rd.recBefore, rd.recAfter)}</div>
              <span class="pc-dist-kpi-sub">시당 전설+ ${lphBefore} → <strong>${lphAfter}개</strong></span>
            </div>
            <div class="pc-dist-kpi">
              <span class="pc-dist-kpi-label">최소컷 (≤ 300초)</span>
              <div class="pc-dist-kpi-val">${fmtFloorDelta(rd.minBefore, rd.minAfter)}</div>
              <span class="pc-dist-kpi-sub">예상 ${fmtSec(rd.minTimeBefore)} → ${fmtSec(rd.minTimeAfter)}</span>
            </div>
          </div>`;
      }
      if (isBoss && sum.bossDiff) {
        const bd = sum.bossDiff;
        const timeDelta = (bd.sameStepTimeBefore != null && bd.sameStepTimeAfter != null)
          ? Math.round((bd.sameStepTimeAfter - bd.sameStepTimeBefore) * 10) / 10
          : null;
        const timeDeltaStr = timeDelta != null && Math.abs(timeDelta) >= 0.5
          ? ` (${timeDelta < 0 ? `${timeDelta.toFixed(1)}초 단축` : `+${timeDelta.toFixed(1)}초`})`
          : '';
        const ratioDelta = (bd.nextRatioBefore != null && bd.nextRatioAfter != null)
          ? Math.round((bd.nextRatioAfter - bd.nextRatioBefore) * 10) / 10
          : null;
        return `
          <div class="pc-dist-kpi-strip" aria-label="장비 분배 전후 월드 보스 환산 변화">
            <div class="pc-dist-kpi is-highlight">
              <span class="pc-dist-kpi-label">${esc(bd.bossName)} 상성 반영 DPS</span>
              <div class="pc-dist-kpi-val">
                <span>${fmtDps(sum.baselinePartyDps)} → ${fmtDps(sum.optimizedPartyDps)}</span>
                <span style="color:${dpsDeltaCls};font-size:13px">${fmtSignedPct(sum.partyDpsDeltaPct, 1)}</span>
              </div>
              <span class="pc-dist-kpi-sub">교체·이동 ${sum.changedSlotCount}건${isEnh && sum.upgradeOnlySlotCount ? ` · 기존강화 ${sum.upgradeOnlySlotCount}건` : ''} (${dist.elapsedMs}ms)</span>
            </div>
            <div class="pc-dist-kpi">
              <span class="pc-dist-kpi-label">여유 / 최소 도달 단계</span>
              <div class="pc-dist-kpi-val" style="font-size:13.5px">
                <span>여유 ${fmtStepDelta(bd.comfortBefore, bd.comfortAfter)}</span>
              </div>
              <span class="pc-dist-kpi-sub">최소(≤600초): ${fmtStepDelta(bd.minBefore, bd.minAfter)}</span>
            </div>
            <div class="pc-dist-kpi">
              <span class="pc-dist-kpi-label">현재 단계 예상 클리어</span>
              <div class="pc-dist-kpi-val">
                <span>${fmtSec(bd.sameStepTimeBefore)} → ${fmtSec(bd.sameStepTimeAfter)}</span>
              </div>
              <span class="pc-dist-kpi-sub" style="color:${timeDelta != null && timeDelta < -0.5 ? 'var(--accent-positive)' : 'var(--ink-secondary)'}">
                ${bd.minBefore >= 0 ? `Step ${bd.minBefore} 기준${timeDeltaStr}` : 'Step 0 기준'}
              </span>
            </div>
            <div class="pc-dist-kpi">
              <span class="pc-dist-kpi-label">${bd.nextStepNum != null ? `다음 단계 (${bd.nextStepNum}단) 달성률` : '최종 단계 완주'}</span>
              <div class="pc-dist-kpi-val">
                <span>${bd.nextRatioBefore != null ? fmtPct(bd.nextRatioBefore, 1) : '—'} → ${bd.nextRatioAfter != null ? fmtPct(bd.nextRatioAfter, 1) : '—'}</span>
              </div>
              <span class="pc-dist-kpi-sub" style="color:${ratioDelta > 0 ? 'var(--accent-positive)' : 'var(--ink-secondary)'}">
                ${ratioDelta != null ? `${ratioDelta >= 0 ? '+' : ''}${ratioDelta.toFixed(1)}%p 변화` : '5보스 상성 동시 반영'}
              </span>
            </div>
          </div>
          ${Array.isArray(bd.fiveBossSummary) && bd.fiveBossSummary.length ? `
            <div class="pc-dist-boss-chips" aria-label="5대 보스 분배 효과 요약">
              <span style="font-size:11px;color:var(--ink-muted);align-self:center;margin-right:2px">5보스 파급 효과:</span>
              ${bd.fiveBossSummary.map(fb => `
                <span class="pc-dist-boss-chip ${fb.bossId === bd.bossId ? 'is-active' : ''}">
                  <strong>${esc(fb.shortName)}</strong>
                  <span class="num" style="color:${fb.dpsDeltaPct > 0.05 ? 'var(--accent-positive)' : 'var(--ink-muted)'}">${fmtSignedPct(fb.dpsDeltaPct, 1)}</span>
                  ${fb.minAfter !== fb.minBefore ? `<span class="num" style="color:var(--accent-crystal)">${fb.minBefore}→${fb.minAfter}단</span>` : ''}
                </span>
              `).join('')}
            </div>` : ''}`;
      }
      return '';
    };

    const renderActionsTable = () => {
      if (!filteredActions.length) {
        return `
          <div class="empty-box" style="padding:22px">
            <strong>${actions.length ? '선택한 필터 조건에 해당하는 교체 항목이 없습니다' : '현재 장비 배치가 이미 최적 상태입니다'}</strong>
            <p style="font-size:12px">
              ${!actions.length && !isEnh
                ? '즉시 재배치로 더 올릴 수 있는 장비가 없습니다. 상단에서 <strong>[+15 강화·1줄 재련 포함]</strong>을 선택하면 잠재력 높은 가방·창고·기존 장비 육성 분배를 확인할 수 있습니다.'
                : '다른 캐릭터 또는 전체 부위 필터로 확인해 보세요.'}
            </p>
          </div>`;
      }

      return `
        <div class="table-scroll">
          <table class="data-grid responsive-cards" aria-label="파티 장비 최적 분배 플랜">
            <thead>
              <tr>
                <th scope="col">대상 파티원</th>
                <th scope="col">부위 · 출처</th>
                <th scope="col">현재 → 추천 배정 장비</th>
                <th scope="col" class="num-col">개인 DPS Δ</th>
                <th scope="col">추천 재련 · 작업</th>
                <th scope="col" class="num-col">A→B 비교</th>
              </tr>
            </thead>
            <tbody>
              ${filteredActions.map((a, idx) => {
                const h = ctx.heroesById.get(a.heroId) || { id: a.heroId, name: a.heroName, aspect: a.aspect, partyRole: a.role };
                const dVal = isEnh ? a.slotFinalDeltaPct : a.slotAsIsDeltaPct;
                const dCls = dVal > 0.05 ? 'positive' : dVal < -0.05 ? 'negative' : 'muted';
                const isTradeoff = dVal < -0.05 && a.itemChanged;
                const rf = a.recommendedReforge;
                const chips = [];
                if (isEnh && a.costs?.enhanceSteps > 0) {
                  chips.push(`+${a.costs.fromEnh}→+${a.costs.toEnh} (${fmtGoldCompact(a.costs.enhanceGold)}G)`);
                }
                if (rf) {
                  chips.push(`${rf.lockedExistingReforgeLine ? '고정재련줄' : `${rf.lineIndex + 1}번줄`}: ${rf.fromText} → ${rf.toText}`);
                }
                if (a.transferredSeals) chips.push('인장 이전 포함');
                const toDisplay = a.toItem?.displayName || a.rawToItem?.displayName || '—';
                const fromDisplay = a.fromItem?.displayName || '빈 슬롯';

                return `
                  <tr>
                    <td data-label="대상 파티원">
                      <div style="display:flex;align-items:center;gap:7px">
                        ${avatarHtml(h, 'xs')}
                        <div style="min-width:0">
                          <div style="font-weight:700;font-size:12.5px">${esc(h.name)}</div>
                          <div style="display:flex;gap:3px;align-items:center;margin-top:1px">
                            ${rolePill(h.partyRole)}
                            <span class="num" style="font-size:10.5px;color:${a.heroTotalDeltaPct >= 0 ? 'var(--accent-positive)' : 'var(--ink-muted)'}">
                              총 ${fmtSignedPct(a.heroTotalDeltaPct, 1)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td data-label="부위 · 출처">
                      <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap">
                        <span class="code-id">${esc(a.slotName)}</span>
                        <span class="pc-origin-pill ${originPillCls(a.actionType, a.originType)}">${esc(a.originLabel)}</span>
                      </div>
                    </td>
                    <td class="card-span-2" data-label="추천 배정 장비">
                      ${a.itemChanged ? `
                        <div style="font-size:11px;color:var(--ink-muted);text-decoration:line-through">${esc(fromDisplay)}</div>
                        <div style="font-weight:700;color:var(--ink-primary)">→ ${esc(toDisplay)}</div>
                      ` : `
                        <div style="font-weight:700;color:var(--ink-primary)">${esc(toDisplay)} <span style="font-size:10.5px;color:var(--accent-positive);font-weight:600">(장비 유지 · 강화/재련)</span></div>
                      `}
                      <div style="font-size:11px;color:var(--ink-muted)">${esc(itemMetaLine(a.toItem || a.rawToItem))}</div>
                    </td>
                    <td class="num-col" data-label="개인 DPS Δ">
                      <div class="metric-stack">
                        <span class="metric-val ${dCls}">${fmtSignedPct(dVal, 2)}</span>
                        ${isTradeoff
                          ? `<span class="metric-sub" title="기존 장비를 다른 파티원에게 넘겨 파티 전체 화력을 높이는 상호 분배">파티 분배 양보</span>`
                          : (isEnh && a.itemChanged && Math.abs(a.slotAsIsDeltaPct - a.slotFinalDeltaPct) > 0.1
                            ? `<span class="metric-sub">그대로 ${fmtSignedPct(a.slotAsIsDeltaPct, 1)}</span>`
                            : '')}
                      </div>
                    </td>
                    <td class="card-span-2" data-label="추천 재련 · 작업">
                      ${chips.length ? `
                        <div class="affix-chip-list">
                          ${chips.map(ch => `<span class="affix-chip is-recommended">${esc(ch)}</span>`).join('')}
                        </div>
                      ` : `<span style="font-size:11.5px;color:var(--ink-secondary)">${esc(a.workSummary)}</span>`}
                    </td>
                    <td class="num-col no-label" data-label="A→B 비교">
                      ${a.handoffPayload
                        ? `<button type="button" class="btn-xs" data-dist-ab="${esc(a.id)}" style="border-color:var(--accent-crystal-border);color:var(--accent-crystal)">A→B 상세 →</button>`
                        : `<span style="font-size:11px;color:var(--ink-muted)">—</span>`}
                    </td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>`;
    };

    const renderMatrixGrid = () => `
      <div class="pc-dist-matrix" aria-label="파티원별 6부위 최종 분배표">
        ${visibleHeroes.map(hr => {
          const h = ctx.heroesById.get(hr.heroId) || { id: hr.heroId, name: hr.heroName, aspect: hr.aspect, partyRole: hr.role };
          const dCls = hr.heroDpsDeltaPct > 0.05 ? 'var(--accent-positive)' : hr.heroDpsDeltaPct < -0.05 ? 'var(--accent-negative)' : 'var(--ink-muted)';
          return `
            <article class="pc-dist-hero-card">
              <div class="pc-dist-hero-head">
                <div style="display:flex;align-items:center;gap:7px">
                  ${avatarHtml(h, 'sm')}
                  <div>
                    <div style="display:flex;align-items:center;gap:4px">
                      <strong style="font-size:13px">${esc(h.name)}</strong>
                      ${rolePill(h.partyRole)}
                      ${aspectTag(h.aspect)}
                    </div>
                    <div style="font-size:11px;color:var(--ink-muted)">
                      Lv.${hr.level} · 교체 ${hr.changedCount}부위${hr.upgradeCount ? ` · 기존강화 ${hr.upgradeCount}부위` : ''}
                    </div>
                  </div>
                </div>
                <div style="text-align:right">
                  <div class="num" style="font-size:12.5px;font-weight:800;color:${dCls}">개인 ${fmtSignedPct(hr.heroDpsDeltaPct, 1)}</div>
                  <div class="num" style="font-size:11px;color:var(--ink-secondary)">기여 ${fmtDps(hr.contribBefore)} → ${fmtDps(hr.contribAfter)}</div>
                </div>
              </div>
              <div class="pc-dist-slot-list">
                ${hr.slots.map(s => {
                  const rowCls = s.itemChanged ? 'is-changed' : (s.hasWork ? 'is-upgrade-only' : '');
                  const itemTitle = s.toItem?.displayName || s.rawToItem?.displayName || '빈 슬롯';
                  const rf = s.recommendedReforge;
                  return `
                    <div class="pc-dist-slot-row ${rowCls}">
                      <span class="code-id">${esc(s.slotName)}</span>
                      <div style="min-width:0">
                        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
                          <strong style="font-size:12px;color:${s.itemChanged ? 'var(--ink-primary)' : 'var(--ink-secondary)'}">${esc(itemTitle)}</strong>
                          <span class="pc-origin-pill ${originPillCls(s.actionType, s.originType)}">${esc(s.originLabel)}</span>
                        </div>
                        ${rf ? `<div style="font-size:10.5px;color:var(--accent-crystal);margin-top:2px">재련: ${esc(rf.fromText)} → ${esc(rf.toText)}</div>` : ''}
                      </div>
                      <div style="display:flex;align-items:center;gap:5px;justify-content:flex-end">
                        ${(s.itemChanged || s.hasWork) && s.handoffPayload
                          ? `<button type="button" class="btn-xs" data-dist-ab="${esc(`${hr.heroId}:${s.slot}`)}">A→B</button>`
                          : `<span style="font-size:11px;color:var(--ink-muted)">유지</span>`}
                      </div>
                    </div>`;
                }).join('')}
              </div>
            </article>`;
        }).join('')}
      </div>`;

    return `
      <section class="panel" id="pc-equip-dist-panel" aria-label="파티 장비 최적 분배">
        <div class="panel-head">
          <h2>
            <span>파티 장비 최적 분배 · ${isBoss ? `${esc(activeBossMeta.name)} 6인` : '대균열 4인'}</span>
            <span class="count-pill">교체 ${sum.changedSlotCount}건${isEnh && sum.upgradeOnlySlotCount ? ` · 강화/재련 ${sum.upgradeOnlySlotCount}건` : ''}</span>
          </h2>
          <span style="font-size:11.5px;color:var(--ink-secondary)">${esc(poolSummaryText)} · 1:1 비중복 전역 매칭</span>
        </div>

        <div class="pc-dist-controls">
          <div class="toolbar-group" role="group" aria-label="장비 분배 기준">
            <button type="button" class="seg-btn" data-dist-mode="asIs" aria-pressed="${!isEnh}">현재 그대로 재배치 (0원)</button>
            <button type="button" class="seg-btn" data-dist-mode="enhanceReforge" aria-pressed="${isEnh}">+15 강화 · 1줄 재련 포함</button>
          </div>

          <button type="button" class="seg-btn" id="pc-dist-toggle-benched" aria-pressed="${Boolean(ui.equipDistIncludeBenched)}" title="미출전 보유 캐릭터가 장착 중인 장비까지 분배 풀에 포함합니다">
            미출전 장착템 포함: ${ui.equipDistIncludeBenched ? 'ON' : 'OFF'}
          </button>

          <span class="toolbar-spacer"></span>

          <button type="button" class="${previewActive ? 'btn-ghost' : 'btn-primary'}" id="pc-dist-toggle-preview" style="min-height:28px;font-size:12px;padding:0 11px">
            ${previewActive ? '원래 장착 스펙으로 복귀' : '이 분배로 파티 환산 미리보기'}
          </button>
        </div>

        ${renderKpiStrip()}

        <div class="pc-dist-subbar">
          <div class="toolbar-group" role="group" aria-label="분배 결과 보기 형식">
            <button type="button" class="seg-btn" data-dist-view="actions" aria-pressed="${ui.equipDistView !== 'matrix'}">교체·이동 플랜 (${actions.length}건)</button>
            <button type="button" class="seg-btn" data-dist-view="matrix" aria-pressed="${ui.equipDistView === 'matrix'}">파티원별 6부위 전체표</button>
          </div>

          <div class="toolbar-group" role="group" aria-label="파티원 필터">
            <button type="button" class="seg-btn" data-dist-hero="all" aria-pressed="${ui.equipDistHeroFilter === 'all'}">전체</button>
            ${byHero.map(hr => `
              <button type="button" class="seg-btn" data-dist-hero="${esc(hr.heroId)}" aria-pressed="${ui.equipDistHeroFilter === hr.heroId}">${esc(hr.heroName)}</button>
            `).join('')}
          </div>

          ${ui.equipDistView !== 'matrix' ? `
            <div class="toolbar-group" role="group" aria-label="부위 필터" style="margin-left:auto">
              ${[['all', '전체 부위'], ...EQUIP_SLOT_ORDER.map(s => [s, EQUIP_SLOT_LABELS[s]])].map(([val, lbl]) => `
                <button type="button" class="seg-btn" data-dist-slot="${val}" aria-pressed="${ui.equipDistSlotFilter === val}">${lbl}</button>
              `).join('')}
            </div>` : ''}
        </div>

        ${ui.equipDistView === 'matrix' ? renderMatrixGrid() : renderActionsTable()}
      </section>`;
  }

  function bindEvents(riftEval, bossEvalBundle, members, equipDist) {
    const onCollectSave = async e => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = '수집 중...';
      const res = await saveStore.collectDefaultSave();
      if (!res?.ok && res?.code !== 'ABORTED') {
        btn.disabled = false;
        btn.textContent = '세이브본 수집';
        openSaveModal({ reason: res?.message, onSynced: () => { ui.useStandardSpec = false; ui.riftInitialized = false; ui.bossInitialized = false; render(); } });
      } else if (res?.ok) {
        ui.useStandardSpec = false;
        ui.riftInitialized = false;
        ui.bossInitialized = false;
        render();
      } else {
        btn.disabled = false;
        btn.textContent = '세이브본 수집';
      }
    };
    main.querySelector('#pc-collect-save')?.addEventListener('click', onCollectSave);
    main.querySelector('#pc-collect-save-banner')?.addEventListener('click', onCollectSave);
    main.querySelector('#pc-dist-collect-save')?.addEventListener('click', onCollectSave);

    main.querySelector('#pc-jump-equip-dist')?.addEventListener('click', () => {
      main.querySelector('#pc-equip-dist-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    main.querySelector('#pc-dist-exit-projected')?.addEventListener('click', () => {
      ui.projectLowLevelOwned = false;
      render();
    });

    main.querySelectorAll('[data-dist-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.equipDistMode = btn.dataset.distMode === 'enhanceReforge' ? 'enhanceReforge' : 'asIs';
        render();
      });
    });

    main.querySelector('#pc-dist-toggle-benched')?.addEventListener('click', () => {
      ui.equipDistIncludeBenched = !ui.equipDistIncludeBenched;
      render();
    });

    const toggleDistPreview = () => {
      ui.equipDistPreview = !ui.equipDistPreview;
      render();
    };
    main.querySelector('#pc-dist-toggle-preview')?.addEventListener('click', toggleDistPreview);
    main.querySelector('#pc-dist-preview-off-banner')?.addEventListener('click', () => {
      ui.equipDistPreview = false;
      render();
    });

    main.querySelectorAll('[data-dist-view]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.equipDistView = btn.dataset.distView === 'matrix' ? 'matrix' : 'actions';
        render();
      });
    });

    main.querySelectorAll('[data-dist-hero]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.equipDistHeroFilter = btn.dataset.distHero || 'all';
        render();
      });
    });

    main.querySelectorAll('[data-dist-slot]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.equipDistSlotFilter = btn.dataset.distSlot || 'all';
        render();
      });
    });

    main.querySelectorAll('[data-dist-ab]').forEach(btn => {
      btn.addEventListener('click', () => {
        const actionId = btn.dataset.distAb;
        const action = (equipDist?.actions || []).find(a => a.id === actionId);
        if (!action?.handoffPayload) return;
        saveStore.setConversionHandoff(action.handoffPayload);
        window.location.href = './conversion/index.html#character';
      });
    });

    const onToggleSpecSrc = () => {
      ui.useStandardSpec = !ui.useStandardSpec;
      ui.projectLowLevelOwned = false;
      ui.presetNotice = null;
      ui.riftInitialized = false;
      ui.bossInitialized = false;
      render();
    };
    main.querySelector('#pc-toggle-spec-src')?.addEventListener('click', onToggleSpecSrc);
    main.querySelector('#pc-toggle-spec-src-inline')?.addEventListener('click', onToggleSpecSrc);

    main.querySelector('#pc-toggle-projected')?.addEventListener('click', () => {
      ui.projectLowLevelOwned = !ui.projectLowLevelOwned;
      if (!ui.projectLowLevelOwned) {
        const bName = (WORLD_BOSS_ORDER.find(b => b.id === ui.selectedBossId) || WORLD_BOSS_ORDER[0]).name;
        ui.presetNotice = {
          tone: 'info',
          title: `${bName} 추천 6인의 현재 보유 실스펙 평가`,
          detail: '미육성 캐릭터가 포함되어 현재 실스펙에서는 화력이 낮을 수 있습니다. 주력 동급 육성 시 성능을 다시 보려면 우측 버튼을 눌러주세요.',
          offerProjected: true,
          targetBossId: ui.selectedBossId,
        };
      } else if (ui.presetNotice) {
        ui.presetNotice.tone = 'projected';
        ui.presetNotice.offerProjected = false;
      }
      render();
    });

    main.querySelectorAll('[data-pc-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.mode = btn.dataset.pcMode;
        ui.presetNotice = null;
        render();
      });
    });

    const sameHeroSet = (a, b) => {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
      const sa = [...a].sort().join('|');
      const sb = [...b].sort().join('|');
      return sa === sb;
    };

    const applyRecommendedBossParty = () => {
      const usingSaveNow = saveStore.isLinked && !ui.useStandardSpec;
      const targetBossId = ui.selectedBossId || 'wb_vargon';
      const targetBossName = (WORLD_BOSS_ORDER.find(b => b.id === targetBossId) || WORLD_BOSS_ORDER[0]).name;
      const poolIds = usingSaveNow
        ? (saveStore.parsed?.ownedHeroIds || [])
        : ctx.heroes.map(h => h.id);
      const presetsNow = getSavePartyPresets();
      const raidMembers = presetsNow.raidParty;

      if (!engine || typeof engine.recommendBestWorldBoss6Party !== 'function') {
        ui.bossMembers = buildDefaultMembers(ctx, 6);
        ui.projectLowLevelOwned = false;
        ui.activePresetKey = 'auto';
        ui.presetNotice = null;
        return;
      }

      const fmtStep = st => (st == null || st < 0 ? '미달' : `${st}단`);

      if (usingSaveNow) {
        const optReal = engine.recommendBestWorldBoss6Party({
          poolHeroIds: poolIds,
          bossId: targetBossId,
          parsedSave: saveStore.parsed,
          simContext: simContextObj,
        });
        const raidEv = raidMembers.length
          ? engine.evaluateWorldBoss6PartyCut({ members: raidMembers, parsedSave: saveStore.parsed, simContext: simContextObj })?.bossMap?.[targetBossId]
          : null;

        if (!raidMembers.length || !sameHeroSet(optReal.members, raidMembers)) {
          ui.bossMembers = optReal.members.slice(0, 6);
          ui.projectLowLevelOwned = false;
          ui.activePresetKey = 'auto';
          const deltaPct = raidEv?.effectivePartyDps > 0
            ? ((optReal.dps - raidEv.effectivePartyDps) / raidEv.effectivePartyDps) * 100
            : null;
          ui.presetNotice = {
            tone: 'info',
            title: `${targetBossName} 보유 실스펙 추천 6인 적용`,
            detail: raidEv
              ? `세이브 레이드 대비 ${fmtDps(raidEv.effectivePartyDps)} → ${fmtDps(optReal.dps)} (${fmtSignedPct(deltaPct, 1)}) · 최소컷 ${fmtStep(raidEv.minCutStep)} → ${fmtStep(optReal.minCutStep)}`
              : `${targetBossName} 약점·상성 및 현재 실스펙 기준 최고 화력 6인 조합입니다.`,
            targetBossId,
          };
          return;
        }

        // 현재 실스펙 기준 최선이 세이브 레이드 6인과 완전히 동일한 경우:
        // 미육성 보유 캐릭터를 주력 평균 스펙으로 동급 육성 가정한 보스별 약점 최적 6인을 제시
        const proj = typeof engine.buildProjectedSaveStatsForOwned === 'function'
          ? engine.buildProjectedSaveStatsForOwned(saveStore.parsed, { target: 'boss' })
          : null;
        if (proj && proj.projectedHeroIds.length > 0) {
          const optProj = engine.recommendBestWorldBoss6Party({
            poolHeroIds: poolIds,
            bossId: targetBossId,
            parsedSave: saveStore.parsed,
            heroStatsById: proj.heroStatsById,
            simContext: simContextObj,
          });
          if (!sameHeroSet(optProj.members, raidMembers)) {
            ui.bossMembers = optProj.members.slice(0, 6);
            ui.projectLowLevelOwned = true;
            ui.activePresetKey = 'auto';
            const deltaPct = raidEv?.effectivePartyDps > 0
              ? ((optProj.dps - raidEv.effectivePartyDps) / raidEv.effectivePartyDps) * 100
              : null;
            const stepDiff = raidEv
              ? `여유 ${fmtStep(raidEv.comfortCutStep)}→${fmtStep(optProj.comfortCutStep)} · 최소 ${fmtStep(raidEv.minCutStep)}→${fmtStep(optProj.minCutStep)}`
              : '';
            ui.presetNotice = {
              tone: 'projected',
              title: `${targetBossName} 보유 상성 추천 6인 (미육성 캐릭터 주력 동급 Lv.${proj.coreLevel} 가정)`,
              detail: `현재 실스펙에서는 세이브 레이드 6인이 이미 최선(미육성 ${proj.projectedHeroIds.length}명)입니다. 동급 육성 시 ${fmtDps(raidEv?.effectivePartyDps)} → ${fmtDps(optProj.dps)} (${fmtSignedPct(deltaPct, 1)} · ${stepDiff})로 상승합니다.`,
              targetBossId,
            };
            return;
          }
        }

        ui.bossMembers = optReal.members.slice(0, 6);
        ui.projectLowLevelOwned = false;
        ui.activePresetKey = 'auto';
        ui.presetNotice = {
          tone: 'info',
          title: `현재 세이브 레이드 6인이 이미 ${targetBossName} 최강 조합입니다`,
          detail: `보유 캐릭터 풀 기준 더 높은 화력의 6인 조합이 없어 기존 편성이 유지됩니다 (${fmtDps(optReal.dps)} · 여유 ${fmtStep(optReal.comfortCutStep)} / 최소 ${fmtStep(optReal.minCutStep)}).`,
          targetBossId,
        };
        return;
      }

      // 30명 표준 체험 모드: 선택 보스 약점 1.3x + 보조 시너지 최적 6인
      const optStd = engine.recommendBestWorldBoss6Party({
        poolHeroIds: poolIds,
        bossId: targetBossId,
        parsedSave: null,
        simContext: simContextObj,
      });
      const raidStdEv = raidMembers.length
        ? engine.evaluateWorldBoss6PartyCut({ members: raidMembers, parsedSave: null, simContext: simContextObj })?.bossMap?.[targetBossId]
        : null;
      ui.bossMembers = optStd.members.slice(0, 6);
      ui.projectLowLevelOwned = false;
      ui.activePresetKey = 'auto';
      const deltaPct = raidStdEv?.effectivePartyDps > 0
        ? ((optStd.dps - raidStdEv.effectivePartyDps) / raidStdEv.effectivePartyDps) * 100
        : null;
      ui.presetNotice = {
        tone: 'info',
        title: `${targetBossName} 표준 30명 추천 6인 적용`,
        detail: raidStdEv
          ? `세이브 레이드 6인 대비 ${fmtDps(raidStdEv.effectivePartyDps)} → ${fmtDps(optStd.dps)} (${fmtSignedPct(deltaPct, 1)}) · 여유 ${fmtStep(raidStdEv.comfortCutStep)}→${fmtStep(optStd.comfortCutStep)} · 최소 ${fmtStep(raidStdEv.minCutStep)}→${fmtStep(optStd.minCutStep)}`
          : `${targetBossName} 약점(1.3×) 기준 최고 화력 6인 (${fmtDps(optStd.dps)} · 여유 ${fmtStep(optStd.comfortCutStep)} / 최소 ${fmtStep(optStd.minCutStep)})`,
        targetBossId,
      };
    };

    main.querySelectorAll('[data-pc-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.pcPreset;
        const presets = getSavePartyPresets();
        if (key === 'clear') {
          if (ui.mode === 'boss') {
            ui.bossMembers = [];
            ui.projectLowLevelOwned = false;
          } else {
            ui.riftMembers = [];
          }
          ui.activePresetKey = 'clear';
          ui.presetNotice = null;
          ui.rosterOpen = true;
        } else if (key === 'auto') {
          if (ui.mode === 'boss') {
            applyRecommendedBossParty();
          } else {
            const usingSaveNow = saveStore.isLinked && !ui.useStandardSpec;
            const poolIds = usingSaveNow ? (saveStore.parsed?.ownedHeroIds || []) : ctx.heroes.map(h => h.id);
            if (engine && typeof engine.recommendBestRift4Party === 'function') {
              const recRift = engine.recommendBestRift4Party({
                poolHeroIds: poolIds,
                parsedSave: usingSaveNow ? saveStore.parsed : null,
                simContext: simContextObj,
              });
              ui.riftMembers = recRift.members.slice(0, 4);
            } else {
              ui.riftMembers = buildDefaultMembers(ctx, 4);
            }
            ui.activePresetKey = 'auto';
            ui.presetNotice = null;
          }
        } else if (key === 'raid' && presets.raidParty.length) {
          ui.bossMembers = presets.raidParty.slice(0, 6);
          ui.projectLowLevelOwned = false;
          ui.activePresetKey = 'raid';
          ui.presetNotice = null;
        } else if (key.startsWith('rift-')) {
          const idx = Number(key.slice(5));
          if (presets.riftSets[idx]?.members?.length) {
            ui.riftMembers = presets.riftSets[idx].members.slice(0, 4);
            ui.activePresetKey = key;
            ui.presetNotice = null;
          }
        }
        render();
      });
    });

    const toggleRoster = () => {
      ui.rosterOpen = !ui.rosterOpen;
      render();
    };
    main.querySelector('#pc-toggle-roster')?.addEventListener('click', toggleRoster);
    main.querySelectorAll('[data-pc-open-roster]').forEach(btn => btn.addEventListener('click', () => {
      ui.rosterOpen = true;
      render();
    }));

    main.querySelectorAll('[data-pc-remove]').forEach(btn => {
      btn.addEventListener('click', () => {
        const hid = btn.dataset.pcRemove;
        if (ui.mode === 'boss') ui.bossMembers = ui.bossMembers.filter(x => x !== hid);
        else ui.riftMembers = ui.riftMembers.filter(x => x !== hid);
        ui.activePresetKey = 'custom';
        ui.presetNotice = null;
        render();
      });
    });

    main.querySelectorAll('[data-pc-pick]').forEach(btn => {
      btn.addEventListener('click', () => {
        const hid = btn.dataset.pcPick;
        const isBoss = ui.mode === 'boss';
        const maxSlots = isBoss ? 6 : 4;
        const cur = isBoss ? [...ui.bossMembers] : [...ui.riftMembers];
        const idx = cur.indexOf(hid);
        if (idx >= 0) cur.splice(idx, 1);
        else {
          if (cur.length >= maxSlots) cur.shift();
          cur.push(hid);
        }
        if (isBoss) ui.bossMembers = cur;
        else ui.riftMembers = cur;
        ui.activePresetKey = 'custom';
        ui.presetNotice = null;
        render();
      });
    });

    main.querySelector('#pc-roster-search')?.addEventListener('input', e => {
      ui.rosterSearch = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const nextInput = main.querySelector('#pc-roster-search');
      if (nextInput) {
        nextInput.focus();
        if (pos != null) nextInput.setSelectionRange(pos, pos);
      }
    });

    main.querySelectorAll('[data-pc-role]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.rosterRole = btn.dataset.pcRole;
        render();
      });
    });

    main.querySelectorAll('[data-pc-aspect]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.rosterAspect = btn.dataset.pcAspect;
        render();
      });
    });

    // Rift target floor slider/input
    const applyTargetFloor = val => {
      const n = Math.max(1, Math.min(300, Math.trunc(Number(val) || 1)));
      ui.targetFloorInput = n;
      render();
    };
    main.querySelector('#pc-target-range')?.addEventListener('change', e => applyTargetFloor(e.target.value));
    main.querySelector('#pc-target-input')?.addEventListener('change', e => applyTargetFloor(e.target.value));

    // Rift table row click -> Inspector
    main.querySelectorAll('tr[data-pc-floor]').forEach(tr => {
      tr.addEventListener('click', () => {
        const floor = Number(tr.dataset.pcFloor);
        ui.selectedFloor = floor;
        const row = riftEval?.rows?.find(r => r.floor === floor);
        if (row) {
          store.inspect({ type: 'party-conv-floor', id: `floor-${floor}`, data: { row, evaluation: riftEval, members } });
        }
        main.querySelectorAll('tr[data-pc-floor]').forEach(r => r.classList.toggle('is-selected', Number(r.dataset.pcFloor) === floor));
      });
    });

    // World Boss card click
    main.querySelectorAll('[data-pc-boss]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.selectedBossId = btn.dataset.pcBoss;
        const bossEval = bossEvalBundle?.bosses?.find(b => b.bossId === ui.selectedBossId);
        if (bossEval) {
          store.inspect({ type: 'party-conv-boss', id: bossEval.bossId, data: { bossEval, members } });
        }
        render();
      });
    });
  }

  render();
  const unsub = saveStore.subscribe(() => {
    equipDistCache = { key: '', result: null };
    ui.riftInitialized = false;
    ui.bossInitialized = false;
    render();
  });
  return () => unsub();
}
