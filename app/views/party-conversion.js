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
  fmtDps, fmtPct, fmtSignedPct, fmtSec, fmtMinSec, fmtMult, fmtInt, formatBranchCode,
} from '../format.js';
import { store } from '../state.js';
import { loadPartiesIndex, loadHeroDetailSim } from '../data-adapter.js';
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

const FIXED_STAT_META = {
  phys_atk: { label: '물리 공격력', fmt: 'int' },
  mag_atk: { label: '마법 공격력', fmt: 'int' },
  atk: { label: '물리·마법 공격력', fmt: 'int' },
  max_hp: { label: '최대 HP', fmt: 'int' },
  max_mp: { label: '최대 MP', fmt: 'int' },
  defense: { label: '방어력', fmt: 'int' },
  mres: { label: '마법 저항', fmt: 'int' },
  atk_speed_pct: { label: '공격 속도', fmt: 'pct' },
  move_speed: { label: '이동 속도', fmt: 'pct' },
  crit_chance: { label: '치명타 확률', fmt: 'pct' },
  crit_mult: { label: '치명타 피해', fmt: 'pct' },
  dmg_red: { label: '받는 피해 감소', fmt: 'pct' },
  evade: { label: '회피', fmt: 'pct' },
  lifesteal: { label: '생명력 흡수', fmt: 'pct' },
  cdr: { label: '재사용 대기시간 감소', fmt: 'pct' },
  heal_power: { label: '회복량', fmt: 'pct' },
  max_hp_pct: { label: '최대 HP', fmt: 'pct' },
  reach: { label: '사정거리', fmt: 'dec' },
  skill_area_phys: { label: '물리 스킬 범위', fmt: 'dec' },
  skill_area_mag: { label: '마법 스킬 범위', fmt: 'dec' },
};

const AFFIX_LABEL_MAP = {
  phys_flat: ['물리 공격력', 'flat'],
  mag_flat: ['마법 공격력', 'flat'],
  phys_pct: ['물리 공격력 %', 'pct'],
  mag_pct: ['마법 공격력 %', 'pct'],
  atk_speed: ['공격 속도', 'pct'],
  crit_chance: ['치명타 확률', 'pct'],
  crit_dmg: ['치명타 피해', 'pct'],
  boss_dmg: ['보스 대상 피해', 'pct'],
  elite_dmg: ['엘리트 대상 피해', 'pct'],
  normal_dmg: ['일반 대상 피해', 'pct'],
  hp_pct: ['최대 HP', 'pct'],
  defense: ['방어력', 'pct'],
  mres: ['마법 저항', 'pct'],
  dmg_red: ['받는 피해 감소', 'pct'],
  status_resist: ['상태이상 저항', 'pct'],
  move_speed: ['이동 속도', 'pct'],
  cdr: ['쿨타임 감소', 'pct'],
  lifesteal: ['생명력 흡수', 'pct'],
  mp_regen: ['마나 재생', 'dec'],
  skill_area_phys: ['물리 스킬 범위', 'flat'],
  skill_area_mag: ['마법 스킬 범위', 'flat'],
  reach: ['사정거리', 'flat'],
  xp_bonus: ['경험치 획득', 'pct'],
  gold_bonus: ['골드 획득', 'pct'],
  drop: ['드롭 확률', 'pct'],
  str: ['근력', 'flat'],
  int: ['지능', 'flat'],
  agi: ['민첩', 'flat'],
  vit: ['체력', 'flat'],
  luk: ['행운', 'flat'],
  itu: ['직관', 'flat'],
  asp_dmg_strife: ['투쟁 피해 증가', 'pct'],
  asp_dmg_element: ['원소 피해 증가', 'pct'],
  asp_dmg_nature: ['자연 피해 증가', 'pct'],
  asp_dmg_holy: ['신성 피해 증가', 'pct'],
  asp_dmg_psionic: ['이능 피해 증가', 'pct'],
  asp_dmg_all: ['모든 특성 피해 증가', 'pct'],
  asp_res_strife: ['받는 투쟁 피해 감소', 'pct'],
  asp_res_element: ['받는 원소 피해 감소', 'pct'],
  asp_res_nature: ['받는 자연 피해 감소', 'pct'],
  asp_res_holy: ['받는 신성 피해 감소', 'pct'],
  asp_res_psionic: ['받는 이능 피해 감소', 'pct'],
  asp_res_all: ['받는 모든 특성 피해 감소', 'pct'],
};

const SEAL_BOSS_NAMES = {
  wb_vargon: '바르곤',
  wb_zephyr: '제피르',
  wb_aurel: '아우렐',
  wb_valkar: '발카르',
  wb_pyrion: '피리온',
};

const GRADE_COLORS = {
  1: '#9ca3af',
  2: '#60a5fa',
  3: '#c084fc',
  4: '#f59e0b',
  5: '#fb7185',
  6: '#2dd4bf',
  7: '#f43f5e',
  8: '#fbbf24',
};

const GRADE_NAMES_BY_NUM = {
  1: '일반', 2: '희귀', 3: '영웅', 4: '전설',
  5: '불멸', 6: '초월', 7: '신화', 8: '신화(改)',
};

function fmtFixedStatValue(stat, value) {
  const meta = FIXED_STAT_META[stat];
  const n = Number(value ?? 0);
  if (!meta) return `+${n}`;
  if (meta.fmt === 'pct') return `+${(n * 100).toFixed(1)}%`;
  if (meta.fmt === 'dec') return `+${Number(n.toFixed(1))}`;
  return `+${fmtInt(Math.round(n))}`;
}

function fmtAffixLineValue(fmt, val) {
  const n = Number(val ?? 0);
  if (fmt === 'pct') return `+${n.toFixed(1)}%`;
  if (fmt === 'dec') return `+${n.toFixed(1)}`;
  return `+${fmtInt(Math.round(n))}`;
}

function buildItemTooltipHtml(entry) {
  const item = entry?.item;
  if (!item) return '';
  const gradeNum = Number(item.grade ?? 1);
  const gradeColor = GRADE_COLORS[gradeNum] || '#cbd5e1';
  const gradeName = item.gradeName || GRADE_NAMES_BY_NUM[gradeNum] || `${gradeNum}등급`;
  const enh = Number(item.enhancement ?? 0);
  const titleText = item.displayName || `${item.name || '장비'}${enh > 0 ? ` +${enh}` : ''}`;
  const fixedList = Array.isArray(item.fixedStats) ? item.fixedStats : [];
  const lines = Array.isArray(item.lines) ? item.lines : [];
  const seals = Array.isArray(item.seals) ? item.seals : [];
  const engravings = Array.isArray(item.engravings) ? item.engravings : [];
  const rf = entry.recommendedReforge || null;
  const uc = entry.recommendedUniqueChange || null;
  const afterItem = entry.afterItem && entry.afterItem !== item ? entry.afterItem : null;
  const isModifiedPreview = Boolean(
    afterItem
    && (Number(afterItem.enhancement ?? 0) !== enh || rf || uc),
  );

  const fixedHtml = fixedList.length ? `
    <div class="pc-itip-section">
      <div class="pc-itip-sec-title">기본 옵션</div>
      ${fixedList.map(fs => {
        const meta = FIXED_STAT_META[fs.stat];
        return `
          <div class="pc-itip-row is-fixed">
            <span>${esc(meta?.label || fs.stat)}</span>
            <strong class="num">${esc(fmtFixedStatValue(fs.stat, fs.value))}</strong>
          </div>`;
      }).join('')}
    </div>` : '';

  const linesHtml = lines.length ? `
    <div class="pc-itip-section">
      <div class="pc-itip-sec-title">
        <span>부옵션 (${lines.length}줄)</span>
        ${item.rfCount > 0 ? `<span style="color:var(--ink-muted)">재련 ${item.rfCount}회</span>` : ''}
      </div>
      ${lines.map(l => {
        const isRfTarget = Boolean(rf && rf.lineIndex === l.index);
        const valText = fmtAffixLineValue(l.fmt, l.displayEffective ?? l.displayRaw);
        return `
          <div class="pc-itip-row ${isRfTarget ? 'is-rf-target' : ''}">
            <span class="pc-itip-affix-name">
              ${esc(l.name || AFFIX_LABEL_MAP[l.affixId]?.[0] || l.affixId)}
              ${l.isReforgedLine ? `<span class="pc-itip-tag is-rf">재련</span>` : ''}
              ${isRfTarget ? `<span class="pc-itip-tag is-rec">추천 재련줄</span>` : ''}
            </span>
            <span class="pc-itip-affix-val num">
              <strong>${esc(valText)}</strong>
              ${l.rollPct != null ? `<small>${Math.round(Number(l.rollPct))}%</small>` : ''}
            </span>
          </div>`;
      }).join('')}
    </div>` : `
    <div class="pc-itip-section">
      <div style="font-size:11px;color:var(--ink-muted)">부옵션 없음</div>
    </div>`;

  const extras = [];
  if (item.uniqueName) {
    extras.push(`<div class="pc-itip-extra is-unique"><strong>고유 옵션</strong> · ${esc(item.uniqueName)}</div>`);
  }
  if (engravings.length) {
    for (const eng of engravings) {
      const gLbl = GRADE_NAMES_BY_NUM[eng.grade] || `${eng.grade}등급`;
      const ampMeta = eng.amplification?.affixId ? AFFIX_LABEL_MAP[eng.amplification.affixId] : null;
      const ampStr = eng.amplification?.affixId
        ? ` · 증폭 ${ampMeta ? ampMeta[0] : eng.amplification.affixId} ${fmtAffixLineValue(ampMeta ? ampMeta[1] : 'flat', eng.amplification.displayValue)}`
        : '';
      extras.push(`<div class="pc-itip-extra is-eng"><strong>각인</strong> · ${esc(eng.name || eng.id)} (${esc(gLbl)}${eng.awaken > 0 ? ` +${eng.awaken}각` : ''}${esc(ampStr)})</div>`);
    }
  }
  if (item.setName) {
    extras.push(`<div class="pc-itip-extra is-set"><strong>세트</strong> · ${esc(item.setName)}</div>`);
  }
  if (seals.length) {
    for (const s of seals) {
      const bName = SEAL_BOSS_NAMES[s.id] || s.id;
      const aMeta = s.affixId ? AFFIX_LABEL_MAP[s.affixId] : null;
      const aStr = s.affixId ? ` · ${aMeta ? aMeta[0] : s.affixId} ${fmtAffixLineValue(aMeta ? aMeta[1] : 'flat', s.displayValue)}` : '';
      extras.push(`<div class="pc-itip-extra is-seal"><strong>인장</strong> · ${esc(bName)} ${s.tier}단${esc(aStr)}</div>`);
    }
  }

  const extrasHtml = extras.length ? `<div class="pc-itip-section">${extras.join('')}</div>` : '';

  const previewHtml = isModifiedPreview ? `
    <div class="pc-itip-section is-preview">
      <div class="pc-itip-sec-title" style="color:var(--accent-crystal)">+15강 · 재련 · 무기 고유변경 적용 시</div>
      ${Number(afterItem.enhancement ?? 0) !== enh ? `<div class="pc-itip-preview-line">강화: +${enh} → <strong>+${Number(afterItem.enhancement ?? 0)}</strong></div>` : ''}
      ${rf ? `<div class="pc-itip-preview-line">추천 재련: ${esc(rf.fromText)} → <strong style="color:var(--accent-positive)">${esc(rf.toText)}</strong></div>` : ''}
      ${uc ? `<div class="pc-itip-preview-line">무기 고유 변경: ${esc(uc.fromUniqueName)} → <strong style="color:#fde68a">${esc(uc.toUniqueName)}</strong>${uc.personalDeltaPct ? ` <span style="color:var(--accent-positive)">(개인 ${fmtSignedPct(uc.personalDeltaPct, 1)})</span>` : ''}</div>` : ''}
      <div style="font-size:10px;color:var(--ink-muted);margin-top:2px">▲ 상단 수치는 현재 보관 중인 원본 장비 스펙입니다</div>
    </div>` : '';

  return `
    <div class="pc-itip-head" style="border-left:3px solid ${gradeColor}">
      <div class="pc-itip-title-row">
        <strong style="color:${gradeColor}">${esc(titleText)}</strong>
        ${item.locked ? `<span class="pc-itip-tag is-lock">잠금</span>` : ''}
      </div>
      <div class="pc-itip-sub">
        <span style="color:${gradeColor};font-weight:700">${esc(gradeName)}</span>
        <span>Lv.${fmtInt(item.itemLevel ?? 99)}</span>
        <span>${esc(item.slotName || EQUIP_SLOT_LABELS[item.slot] || '')}</span>
        ${entry.originLabel ? `<span class="pc-itip-origin">${esc(entry.originLabel)}</span>` : ''}
      </div>
    </div>
    ${fixedHtml}
    ${linesHtml}
    ${extrasHtml}
    ${previewHtml}
  `;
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
      expectedTranscendentPlusPerRun: r.expectedTranscendentPlusPerRun ?? null,
      expectedMythicPlusPerRun: r.expectedMythicPlusPerRun ?? null,
      legendPlusPerHour: r.legendPlusPerHour ?? null,
      transcendentPlusPerHour: r.transcendentPlusPerHour ?? r.farmingIndexPerHour ?? null,
      mythicPlusPerHour: r.mythicPlusPerHour ?? null,
      goldPerHour: r.goldPerHour ?? null,
      riftXpPerRun: r.riftXpPerRun ?? null,
      trXpPerHour: r.trXpPerHour ?? null,
      trLevelsPerHour: r.trLevelsPerHour ?? null,
      isRecommendedTrXp: Boolean(r.isRecommendedTrXp),
      isRecommendedItem: Boolean(r.isRecommendedItem),
      itemEfficiencyPct: r.itemEfficiencyPct ?? null,
      trXpEfficiencyPct: r.trXpEfficiencyPct ?? null,
      balancedScore: r.balancedScore ?? null,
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
    expectedTranscendentPlusPerRun: te.expectedTranscendentPlusPerRun ?? null,
    expectedMythicPlusPerRun: te.expectedMythicPlusPerRun ?? null,
    legendPlusPerHour: te.legendPlusPerHour ?? null,
    transcendentPlusPerHour: te.transcendentPlusPerHour ?? te.farmingIndexPerHour ?? null,
    mythicPlusPerHour: te.mythicPlusPerHour ?? null,
    riftXpPerRun: te.riftXpPerRun ?? null,
    trXpPerHour: te.trXpPerHour ?? null,
    trLevelsPerHour: te.trLevelsPerHour ?? null,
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
    trLevel: m.trLevel ?? 0,
    trUnspent: m.trUnspent ?? 0,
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
    avgTrLevel: ps.avgTrLevel ?? 0,
    allTrMaxed: Boolean(ps.allTrMaxed),
    trEligibleCount: ps.trEligibleCount ?? 0,
    trEligibleRatio: ps.trEligibleRatio ?? 0,
    hasTrEligible: Boolean(ps.hasTrEligible),
    trNextNeedXp: ps.trNextNeedXp ?? 0,
    specSource: ps.specMode ?? 'standard',
    comfort: comfort ? {
      floor: comfort.floor ?? null,
      clearTimeSec: comfort.clearTimeSec ?? null,
      dropLevel: comfort.dropLevel ?? null,
      mobHpMult: comfort.mobHpMult ?? null,
      legendaryMult: comfort.legendaryGradeMult ?? null,
      legendPlusPerHour: comfort.legendPlusPerHour ?? null,
      transcendentPlusPerHour: comfort.transcendentPlusPerHour ?? comfort.farmingIndexPerHour ?? null,
      mythicPlusPerHour: comfort.mythicPlusPerHour ?? null,
      trXpPerHour: comfort.trXpPerHour ?? null,
      trLevelsPerHour: comfort.trLevelsPerHour ?? null,
      note: comfort.note ?? '2~3분 내 안정 파밍 구간 (≤ 180초)',
    } : null,
    recommended: recommended ? {
      floor: recommended.floor ?? recFloor,
      mode: recommended.mode ?? 'itemOnly',
      itemEfficiencyPct: recommended.itemEfficiencyPct ?? null,
      trXpEfficiencyPct: recommended.trXpEfficiencyPct ?? null,
      clearTimeSec: recommended.clearTimeSec ?? null,
      dropLevel: recommended.dropLevel ?? null,
      mobHpMult: recommended.mobHpMult ?? null,
      legendaryMult: recommended.legendaryGradeMult ?? null,
      legendPlusPerHour: recommended.legendPlusPerHour ?? null,
      transcendentPlusPerHour: recommended.transcendentPlusPerHour ?? recommended.farmingIndexPerHour ?? null,
      mythicPlusPerHour: recommended.mythicPlusPerHour ?? null,
      trXpPerHour: recommended.trXpPerHour ?? null,
      trLevelsPerHour: recommended.trLevelsPerHour ?? null,
      vsComfortPct: recommended.gainVsComfortPct ?? null,
      note: recommended.reason ?? recommended.note ?? '시간당 99제 초월·신화 드랍 및 초월 경험치 균형 최적 단수',
    } : null,
    recommendedItem: raw.recommendedItem ? {
      floor: raw.recommendedItem.floor ?? null,
      clearTimeSec: raw.recommendedItem.clearTimeSec ?? null,
      transcendentPlusPerHour: raw.recommendedItem.transcendentPlusPerHour ?? null,
      mythicPlusPerHour: raw.recommendedItem.mythicPlusPerHour ?? null,
      trXpPerHour: raw.recommendedItem.trXpPerHour ?? null,
      trLevelsPerHour: raw.recommendedItem.trLevelsPerHour ?? null,
    } : null,
    recommendedTrXp: raw.recommendedTrXp ? {
      floor: raw.recommendedTrXp.floor ?? null,
      clearTimeSec: raw.recommendedTrXp.clearTimeSec ?? null,
      riftXpPerRun: raw.recommendedTrXp.riftXpPerRun ?? null,
      trXpPerHour: raw.recommendedTrXp.trXpPerHour ?? null,
      trLevelsPerHour: raw.recommendedTrXp.trLevelsPerHour ?? null,
      transcendentPlusPerHour: raw.recommendedTrXp.transcendentPlusPerHour ?? null,
      mythicPlusPerHour: raw.recommendedTrXp.mythicPlusPerHour ?? null,
      vsRecPct: raw.recommendedTrXp.vsRecPct ?? null,
      reason: raw.recommendedTrXp.reason ?? '',
    } : null,
    minimum: minimum ? {
      floor: minimum.floor ?? null,
      clearTimeSec: minimum.clearTimeSec ?? null,
      dropLevel: minimum.dropLevel ?? null,
      mobHpMult: minimum.mobHpMult ?? null,
      legendaryMult: minimum.legendaryGradeMult ?? null,
      legendPlusPerHour: minimum.legendPlusPerHour ?? null,
      transcendentPlusPerHour: minimum.transcendentPlusPerHour ?? minimum.farmingIndexPerHour ?? null,
      mythicPlusPerHour: minimum.mythicPlusPerHour ?? null,
      trXpPerHour: minimum.trXpPerHour ?? null,
      trLevelsPerHour: minimum.trLevelsPerHour ?? null,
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
  let mythicGrowthCache = { key: '', result: null };
  let armorEnchantCache = { key: '', result: null };
  let armorEnchantObjectiveOverride = null; // null (auto-sync with equipDistObjective) | 'dps' | 'deme'
  let armorEnchantPlanMode = 'final'; // 'final' | 'zeroCost'
  let armorEnchantTableScope = 'changes'; // 'changes' | 'all'
  let armorEnchantHeroFilter = 'all';
  let armorEnchantActionFilter = 'all'; // 'all' | 'free' | 'scroll'
  const heroSkillDetailCache = new Map();
  const skillDetailInFlight = new Set();
  const expandedSkillAlts = new Set();
  let showOtherHeroEngravings = false;
  let destroyed = false;
  const itemTooltipRegistry = new Map();
  let activeTipTrigger = null;

  function ensureHeroSkillDetails(memberIds) {
    if (!Array.isArray(memberIds) || !memberIds.length) return;
    const missing = memberIds.filter(hid => !heroSkillDetailCache.has(hid) && !skillDetailInFlight.has(hid));
    if (!missing.length) return;
    missing.forEach(hid => skillDetailInFlight.add(hid));
    Promise.all(missing.map(async hid => {
      try {
        const [detail3, detail1] = await Promise.all([
          loadHeroDetailSim(hid, 3).catch(() => null),
          ctx.sim1EngAvailable !== false ? loadHeroDetailSim(hid, 1).catch(() => null) : Promise.resolve(null),
        ]);
        heroSkillDetailCache.set(hid, { detail3, detail1, loaded: true });
      } finally {
        skillDetailInFlight.delete(hid);
      }
    })).then(() => {
      if (!destroyed) render();
    });
  }

  function getTooltipEl() {
    let el = document.getElementById('pc-item-tooltip');
    if (!el) {
      el = document.createElement('div');
      el.id = 'pc-item-tooltip';
      el.className = 'pc-item-tooltip';
      el.setAttribute('role', 'tooltip');
      el.hidden = true;
      document.body.appendChild(el);
    }
    return el;
  }

  function positionItemTooltip(el, clientX, clientY, anchorEl = null) {
    const pad = 12;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const rect = el.getBoundingClientRect();
    let x;
    let y;
    if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
      x = clientX + 16;
      y = clientY + 14;
      if (x + rect.width + pad > vw) x = clientX - rect.width - 16;
      if (y + rect.height + pad > vh) y = clientY - rect.height - 14;
    } else if (anchorEl) {
      const ar = anchorEl.getBoundingClientRect();
      x = ar.left;
      y = ar.bottom + 8;
      if (x + rect.width + pad > vw) x = vw - rect.width - pad;
      if (y + rect.height + pad > vh) y = ar.top - rect.height - 8;
    } else {
      x = pad;
      y = pad;
    }
    x = Math.max(pad, Math.min(vw - rect.width - pad, x));
    y = Math.max(pad, Math.min(vh - rect.height - pad, y));
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y)}px`;
  }

  function showItemTooltip(key, ev, anchorEl) {
    const entry = itemTooltipRegistry.get(key);
    if (!entry?.item) return;
    const el = getTooltipEl();
    el.innerHTML = buildItemTooltipHtml(entry);
    el.hidden = false;
    activeTipTrigger = anchorEl || null;
    const hasPtr = ev && Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY) && (ev.clientX !== 0 || ev.clientY !== 0);
    positionItemTooltip(el, hasPtr ? ev.clientX : NaN, hasPtr ? ev.clientY : NaN, anchorEl);
  }

  function hideItemTooltip() {
    const el = document.getElementById('pc-item-tooltip');
    if (el) el.hidden = true;
    activeTipTrigger = null;
  }

  const onWindowScrollOrKey = e => {
    if (e.type === 'keydown' && e.key !== 'Escape') return;
    hideItemTooltip();
  };
  window.addEventListener('scroll', onWindowScrollOrKey, true);
  window.addEventListener('keydown', onWindowScrollOrKey);

  function computeEquipDistCached(members, isBoss, usingSave) {
    if (!usingSave || ui.projectLowLevelOwned || !engine || typeof engine.optimizePartyEquipmentDistribution !== 'function' || !members.length) {
      return null;
    }
    const key = [
      isBoss ? 'boss' : 'rift',
      isBoss ? (ui.selectedBossId || 'wb_vargon') : '',
      members.join(','),
      ui.equipDistMode || 'asIs',
      ui.equipDistObjective || 'dps',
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
        optimizeObjective: ui.equipDistObjective || 'dps',
        includeBenchedEquipped: Boolean(ui.equipDistIncludeBenched),
        simContext: simContextObj,
      });
      equipDistCache = { key, result: res };
      return res;
    } catch (err) {
      return { status: 'error', message: String(err?.message || err) };
    }
  }

  function computeMythicGrowthCached(usingSave) {
    if (!usingSave || !engine || typeof engine.evaluateMythicExclusiveGrowthPotential !== 'function') {
      return null;
    }
    const baseRift = (ui.mythicPreview?.mode === 'rift' && Array.isArray(ui.mythicPreview.prevMembers))
      ? ui.mythicPreview.prevMembers
      : ui.riftMembers;
    const baseBoss = (ui.mythicPreview?.mode === 'boss' && Array.isArray(ui.mythicPreview.prevMembers))
      ? ui.mythicPreview.prevMembers
      : ui.bossMembers;
    const key = [
      baseRift.join(','),
      baseBoss.join(','),
      ui.selectedBossId || 'wb_aurel',
      saveStore.meta?.syncedAt || '',
      saveStore.parsed?.summary?.equippedCount ?? 0,
      saveStore.parsed?.summary?.bagCount ?? 0,
      saveStore.parsed?.summary?.stashCount ?? 0,
    ].join('|');
    if (mythicGrowthCache.key === key && mythicGrowthCache.result) {
      return mythicGrowthCache.result;
    }
    try {
      const res = engine.evaluateMythicExclusiveGrowthPotential({
        parsedSave: saveStore.parsed,
        riftMembers: baseRift,
        raidMembers: baseBoss,
        bossId: ui.selectedBossId || 'wb_aurel',
        minGrade: 7,
        simContext: simContextObj,
      });
      mythicGrowthCache = { key, result: res };
      return res;
    } catch {
      return null;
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
    document.title = `파티 환산 · ${modeLabel} · OBT r111 | 복셀.GG`;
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
    hideItemTooltip();
    itemTooltipRegistry.clear();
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
    const mythicGrowth = computeMythicGrowthCached(usingSave);
    const mythicPreviewActive = Boolean(
      usingSave
      && ui.mythicPreview
      && ui.mythicPreview.mode === (isBoss ? 'boss' : 'rift')
      && ui.mythicPreview.override
      && members.includes(ui.mythicPreview.heroId),
    );
    const previewActive = Boolean(
      usingSave
      && !ui.projectLowLevelOwned
      && !mythicPreviewActive
      && ui.equipDistPreview
      && equipDist?.status === 'ready'
      && equipDist.optimizedHeroStatsById,
    );
    const activeHeroStatsById = mythicPreviewActive
      ? { [ui.mythicPreview.heroId]: ui.mythicPreview.override }
      : (projectedBundle?.heroStatsById
        || (previewActive ? equipDist.optimizedHeroStatsById : null));

    if (engine && members.length > 0) {
      try {
        if (!isBoss && typeof engine.evaluateRiftPartyCut === 'function') {
          const rawRift = engine.evaluateRiftPartyCut({
            members,
            parsedSave: usingSave ? saveStore.parsed : null,
            heroStatsById: mythicPreviewActive
              ? { [ui.mythicPreview.heroId]: ui.mythicPreview.override }
              : (previewActive ? equipDist.optimizedHeroStatsById : null),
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
            : `<span class="meta-pill">표준 ${ctx.heroes.length}명 체험 모드</span>`}
          ${!isBoss
            ? `<span class="meta-pill ${supportCount >= 1 ? 'status-live' : 'status-pending'}">보조 ${supportCount}명${supportCount >= 1 ? ' 충족' : ' · 유지 주의'}</span>`
            : `<span class="meta-pill">6인 레이드 편성 · ${members.length}/6</span>`}
        </div>
        <div class="telemetry-meta">
          ${!linked
            ? `<button type="button" class="btn-primary" id="pc-collect-save" style="min-height:28px;font-size:12px;padding:0 11px">세이브본 수집</button>`
            : `<button type="button" class="btn-xs" id="pc-toggle-spec-src">${usingSave ? `${ctx.heroes.length}명 표준 체험으로 전환` : '내 세이브 실스펙으로 복귀'}</button>`}
          <a class="btn-xs" href="./conversion/index.html#${isBoss ? 'boss' : 'rift'}">환산 워크벤치로 →</a>
        </div>
      </section>

      <div class="view-body">
        ${!linked ? `
          <section class="panel" style="border-color:var(--accent-crystal-border);background:var(--accent-crystal-dim);padding:10px 14px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
            <div style="font-size:12.5px;color:var(--ink-primary)">
              <strong>표준 ${ctx.heroes.length}명 체험 모드</strong> · <span style="color:var(--ink-secondary)">세이브본을 수집하면 내 보유 캐릭터의 실제 육성·장착 6부위 스펙과 <code>party_sets 1~3</code>·<code>raid_party</code>가 즉시 반영됩니다.</span>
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
            <button type="button" class="btn-xs" id="pc-toggle-spec-src-inline">${usingSave ? `${ctx.heroes.length}명 표준 체험` : '내 실스펙 복귀'}</button>
          ` : ''}

          <button type="button" class="btn-ghost" id="pc-toggle-roster" aria-expanded="${ui.rosterOpen}">
            ${ui.rosterOpen ? '캐릭터 선택 접기' : `캐릭터 선택 (${usingSave ? `보유 ${saveStore.parsed.ownedHeroIds.length}명` : `전체 ${ctx.heroes.length}명`})`}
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
                  ? `주력 실제 스펙 + 미육성 보유 캐릭터 동급 Lv.${projectedBundle.coreLevel}${projectedBundle.coreTrLevel > 0 ? ` · 초월 Lv.${projectedBundle.coreTrLevel}` : ''} 육성 가정 반영`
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
              const hr = usingSave ? saveStore.parsed?.heroes?.[h.id] : null;
              const lv = usingSave ? (hr?.level ?? 1) : 99;
              const trLv = usingSave ? Number(hr?.trLevel ?? hr?.tr ?? 0) : 0;
              const isProjected = Boolean(projectedBundle?.heroStatsById?.[h.id]);
              const projTr = Number(projectedBundle?.coreTrLevel ?? 0);
              const lvText = isProjected
                ? `Lv.${lv}→${projectedBundle.coreLevel}${projTr > 0 ? `·초${projTr}` : ''}*`
                : `Lv.${lv}${trLv > 0 ? `·초${trLv}` : ''}`;
              return `
                <div class="pc-slot-card">
                  ${avatarHtml(h, 'sm')}
                  <div class="pc-slot-info">
                    <div class="pc-slot-name">${esc(h.name)}</div>
                    <div class="pc-slot-sub">
                      <span class="num">${lvText}</span>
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
                const hr = usingSave ? saveStore.parsed?.heroes?.[h.id] : null;
                const lv = usingSave ? (hr?.level ?? 1) : 99;
                const trLv = usingSave ? Number(hr?.trLevel ?? hr?.tr ?? 0) : 0;
                return `
                  <button type="button" class="roster-tile" data-pc-pick="${esc(h.id)}" data-selected="${selected}">
                    ${avatarHtml(h, 'md')}
                    <span>${esc(h.name)}</span>
                    <span class="num" style="font-size:10px;color:${selected ? 'var(--accent-crystal)' : 'var(--ink-muted)'}">
                      ${selected ? '선택됨' : (usingSave ? `Lv.${lv}${trLv > 0 ? `·초${trLv}` : ''}` : (h.partyRole === 'healer' ? '보조' : '딜러'))}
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
              <p style="margin-top:4px;color:var(--ink-secondary)">파티 편성·세이브 프리셋 UI는 준비 완료되었습니다. PCK r111 기반 대균열 4인·월드 보스 6인 엔진이 합류하면 여유컷·최소컷·추천 사냥 단수·5보스 도달 단계가 즉시 계산됩니다.</p>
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

        ${mythicPreviewActive ? `
          <div class="notice-banner" style="border-color:rgba(251,191,36,0.5);background:rgba(245,158,11,0.10);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
            <div style="font-size:12.5px;line-height:1.5">
              <strong style="color:#fde68a">전용 신화 무기 육성 미리보기 적용 중 · ${esc(ui.mythicPreview.heroName)}</strong> ·
              <span style="color:var(--ink-secondary)">${esc(ui.mythicPreview.label)}</span>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="btn-xs" id="pc-mythic-preview-off">원래 파티·실스펙으로 복귀</button>
            </div>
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
        ${engine && usingSave && members.length > 0 ? renderPartyStatAllocationPanelHtml(ctx, members, { isBoss, previewActive, equipDist }) : ''}
        ${engine && members.length > 0 ? renderPartySkillTreePanelHtml(ctx, members, { isBoss, usingSave, previewActive, equipDist, riftEval, bossEvalBundle, activeBossMeta }) : ''}
        ${engine && usingSave && mythicGrowth?.status === 'ready' && mythicGrowth.candidates?.length ? renderMythicExclusiveGrowthPanelHtml(ctx, mythicGrowth, { isBoss, mythicPreviewActive }) : ''}
        ${engine && members.length > 0 ? renderPartyEquipDistPanelHtml(ctx, equipDist, members, { usingSave, isBoss, previewActive, activeBossMeta }) : ''}
        ${engine && usingSave && members.length > 0 ? renderPartyEngravingDistPanelHtml(ctx, members, { isBoss, previewActive, equipDist, riftEval, bossEvalBundle, activeBossMeta }) : ''}
        ${engine && usingSave && members.length > 0 ? renderPartyArmorEnchantPanelHtml(ctx, members, { isBoss, activeBossMeta }) : ''}
      </div>`;

    bindEvents(riftEval, bossEvalBundle, members, equipDist, mythicGrowth);
    ensureHeroSkillDetails(members);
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
    const trRec = ev.recommendedTrXp;
    const min = ev.minimum;
    const rows = ev.rows || [];
    const maxTph = Math.max(0.001, ...rows.map(r => Number(r.transcendentPlusPerHour ?? 0)));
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
            ${c?.transcendentPlusPerHour != null ? `<span>초월+ <strong>${Number(c.transcendentPlusPerHour).toFixed(2)}/시</strong></span>` : ''}
            ${c?.mythicPlusPerHour != null ? `<span>신화+ <strong>${Number(c.mythicPlusPerHour).toFixed(2)}/시</strong></span>` : ''}
            ${c?.trXpPerHour ? `<span style="color:#c4b5fd">초월 <strong>${!ev.allTrMaxed && c.trLevelsPerHour ? `+${Number(c.trLevelsPerHour).toFixed(2)}렙/시` : `${fmtGoldCompact(c.trXpPerHour)}XP/시`}</strong></span>` : ''}
          </div>
          <div class="pc-kpi-note">${esc(c?.note || '2~3분 내 쾌적 주회 가능한 최대 단수')}</div>
        </article>

        <article class="pc-kpi-card is-recommended">
          <div class="pc-kpi-head">
            <span>${ev.hasTrEligible ? '추천 사냥 단수 · 장비·초월 균형' : '추천 사냥 단수 · 최고 초월·신화/시간'}</span>
            <span class="pc-cut-badge cut-recommended">${ev.hasTrEligible ? '장비·초월 균형' : '초월·신화 최적'}</span>
          </div>
          <div class="pc-kpi-floor">${rec?.floor != null ? `${fmtInt(rec.floor)}단` : '—'}</div>
          <div class="pc-kpi-meta">
            <span>예상 <strong>${fmtSecWithMin(rec?.clearTimeSec)}</strong></span>
            ${rec?.transcendentPlusPerHour != null ? `<span>초월+ <strong>${Number(rec.transcendentPlusPerHour).toFixed(2)}/시</strong></span>` : ''}
            ${rec?.mythicPlusPerHour != null ? `<span>신화+ <strong>${Number(rec.mythicPlusPerHour).toFixed(2)}/시</strong></span>` : ''}
            ${rec?.trXpPerHour ? `<span style="color:#c4b5fd">초월 <strong>${ev.hasTrEligible && rec.trLevelsPerHour ? `+${Number(rec.trLevelsPerHour).toFixed(2)}렙/시` : `${fmtGoldCompact(rec.trXpPerHour)}XP/시`}</strong></span>` : ''}
            ${ev.hasTrEligible && rec?.itemEfficiencyPct != null ? `<span style="color:var(--accent-positive)">장비 <strong>${Number(rec.itemEfficiencyPct).toFixed(0)}%</strong> · 초월XP <strong>${Number(rec.trXpEfficiencyPct ?? 0).toFixed(0)}%</strong></span>` : (rec?.vsComfortPct != null ? `<span style="color:var(--accent-positive)">여유컷 대비 <strong>${fmtSignedPct(rec.vsComfortPct, 1)}</strong></span>` : '')}
          </div>
          <div class="pc-kpi-note">${esc(rec?.note || '99제 개방(16단+) · 초월·신화 드랍과 초월 경험치 균형 최적 단수')}</div>
        </article>

        <article class="pc-kpi-card is-minimum">
          <div class="pc-kpi-head">
            <span>최소컷 · 등반 한계 (4~5분)</span>
            <span class="pc-cut-badge cut-minimum">240~300초</span>
          </div>
          <div class="pc-kpi-floor">${min?.floor != null ? `${fmtInt(min.floor)}단` : '미달'}</div>
          <div class="pc-kpi-meta">
            <span>예상 <strong>${fmtSecWithMin(min?.clearTimeSec)}</strong></span>
            ${min?.transcendentPlusPerHour != null ? `<span>초월+ <strong>${Number(min.transcendentPlusPerHour).toFixed(2)}/시</strong></span>` : ''}
            ${min?.mythicPlusPerHour != null ? `<span>신화+ <strong>${Number(min.mythicPlusPerHour).toFixed(2)}/시</strong></span>` : ''}
            ${min?.trXpPerHour ? `<span style="color:#c4b5fd">초월 <strong>${ev.hasTrEligible && min.trLevelsPerHour ? `+${Number(min.trLevelsPerHour).toFixed(2)}렙/시` : `${fmtGoldCompact(min.trXpPerHour)}XP/시`}</strong></span>` : ''}
          </div>
          <div class="pc-kpi-note">${esc(min?.note || '제한시간 300초 내 돌파 가능한 최대 등반 단수')}</div>
        </article>
      </section>

      ${ev.hasTrEligible && trRec?.floor != null ? `
        <div class="pc-tr-xp-strip" aria-label="목적별 특화 사냥 단수 3점 비교">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span class="tr-badge">${ev.avgTrLevel > 0 ? `파티 평균 초월 Lv.${fmtInt(ev.avgTrLevel)}` : '장비·초월 파밍 비교'}</span>
            ${ev.recommendedItem?.floor != null ? `<span>장비 특화(초월·신화 최대): <strong>${fmtInt(ev.recommendedItem.floor)}단</strong> <span class="num" style="color:var(--ink-secondary)">(초월+ ${Number(ev.recommendedItem.transcendentPlusPerHour).toFixed(2)}/시)</span></span>` : ''}
            <span style="color:var(--ink-muted)">·</span>
            <span style="color:var(--accent-crystal)">균형 추천: <strong>${fmtInt(rec?.floor ?? trRec.floor)}단</strong></span>
            <span style="color:var(--ink-muted)">·</span>
            <span>초월 특화(초월 XP 최대): <strong>${fmtInt(trRec.floor)}단</strong> <span class="num" style="color:#c4b5fd">(${fmtGoldCompact(trRec.trXpPerHour)} XP/시${trRec.trLevelsPerHour ? ` · +${Number(trRec.trLevelsPerHour).toFixed(2)}렙/시` : ''}${trRec.vsRecPct > 1 ? ` · 균형 대비 +${Number(trRec.vsRecPct).toFixed(0)}%` : ''})</span></span>
          </div>
          <span style="font-size:11px;color:var(--ink-muted)">초월 경험치는 단수당 ×1.12배 증가 — 균형 추천 단수가 장비(초월·신화)와 초월 경험치를 골고루 챙깁니다</span>
        </div>` : (ev.allTrMaxed ? `
        <div class="pc-tr-xp-strip" aria-label="초월 만렙 자동 전환 안내">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span class="tr-badge">초월 Lv.300 만렙</span>
            <span style="font-size:12px;color:var(--ink-secondary)">파티 전원 초월 Lv.300 달성 — 추천 사냥 단수가 순수 초월·신화 아이템 최대 효율로 자동 전환되었습니다.</span>
          </div>
        </div>` : '')}

      ${ev.warnings?.length ? `
        <div class="notice-banner">
          <div>${ev.warnings.map(w => `<div>• ${esc(w)}</div>`).join('')}</div>
        </div>` : ''}

      <!-- Floor Comparison Table + Target Floor Mini Simulator -->
      <section class="panel" aria-label="대균열 단수별 비교표">
        <div class="panel-head">
          <h2>
            <span>단수별 몹 배수 · 초월·신화 확률 배수 · 시간당 파밍 효율</span>
            <span class="count-pill">파티 DPS ${fmtDps(ev.partyDps)}${ev.sustainGrade ? ` · 유지 ${ev.sustainGrade}` : ''}</span>
          </h2>
          <span style="font-size:11.5px;color:var(--ink-secondary)">초월·신화 배수 100단 3.00× 캡 · 16단+ 99제 개방 · 행 클릭 시 우측 4인 분해</span>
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
              <span>초월·신화 <strong class="num" style="color:var(--accent-crystal)">${fmtMult(targetRow.legendaryMult)}${targetRow.isGradeMultCapped ? ' (캡)' : ''}</strong></span>
              ${targetRow.transcendentPlusPerHour != null ? `<span>초월+ <strong class="num" style="color:var(--accent-positive)">${Number(targetRow.transcendentPlusPerHour).toFixed(2)}/시</strong></span>` : ''}
              ${targetRow.mythicPlusPerHour != null ? `<span>신화+ <strong class="num" style="color:var(--accent-crystal)">${Number(targetRow.mythicPlusPerHour).toFixed(2)}/시</strong></span>` : ''}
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
                <th scope="col" class="num-col">초월·신화 배수</th>
                <th scope="col" class="num-col">예상 클리어 시간</th>
                <th scope="col" class="num-col">시간당 초월 XP</th>
                <th scope="col">시간당 초월+ / 신화+ 효율</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map(r => {
                const cm = CUT_META[r.cutKey] || CUT_META.normal;
                const pct = r.farmingIndexScore != null
                  ? Math.min(100, Math.max(0, Number(r.farmingIndexScore)))
                  : (r.transcendentPlusPerHour != null ? Math.min(100, (Number(r.transcendentPlusPerHour) / maxTph) * 100) : 0);
                const barTone = r.cutKey === 'recommended' ? 'positive' : (r.cutKey === 'impossible' || r.wipeRisk ? 'negative' : '');
                return `
                  <tr class="selectable ${ui.selectedFloor === r.floor ? 'is-selected' : ''}" data-pc-floor="${r.floor}">
                    <td data-label="단수">
                      <strong class="num">${fmtInt(r.floor)}단</strong>
                      ${r.dropLevel ? `<span style="font-size:10.5px;color:var(--ink-muted);margin-left:3px">${r.dropLevel}제</span>` : ''}
                    </td>
                    <td data-label="컷 구분">
                      <span class="pc-cut-badge ${cm.cls}">${esc(r.cutLabel || cm.label)}</span>
                      ${r.isRecommendedItem && r.cutKey !== 'recommended' && ev.hasTrEligible ? `<span class="pc-cut-badge cut-comfort" style="margin-left:3px;font-size:10px;padding:1px 5px">장비최적</span>` : ''}
                      ${r.isRecommendedTrXp && ev.hasTrEligible ? `<span class="tr-badge" style="margin-left:3px;font-size:10px;padding:1px 5px">초월최적</span>` : ''}
                      ${r.wipeRisk ? `<span class="pc-cut-badge cut-impossible" style="margin-left:3px">전멸 위험</span>` : ''}
                    </td>
                    <td class="num-col" data-label="몹 HP 배수"><span class="num">${fmtMult(r.mobHpMult)}</span></td>
                    <td class="num-col" data-label="몹 공격 배수"><span class="num">${fmtMult(r.mobAtkMult)}</span></td>
                    <td class="num-col" data-label="초월·신화 배수">
                      <span class="num" style="color:var(--accent-crystal);font-weight:700">${fmtMult(r.legendaryMult)}</span>
                      ${r.isGradeMultCapped ? `<span style="font-size:10px;color:var(--ink-muted)"> 캡</span>` : ''}
                    </td>
                    <td class="num-col" data-label="예상 시간">
                      <div class="metric-stack">
                        <span class="metric-val">${r.clearTimeSec != null ? fmtSec(r.clearTimeSec) : '제한 초과'}</span>
                        ${r.clearTimeSec != null && Number(r.clearTimeSec) >= 60 ? `<span class="metric-sub">${fmtMinSec(r.clearTimeSec)}</span>` : (r.clearTimeSec == null ? `<span class="metric-sub">&gt; 300초</span>` : '')}
                      </div>
                    </td>
                    <td class="num-col" data-label="시간당 초월 XP">
                      <div class="metric-stack">
                        <span class="metric-val" style="color:${r.trXpPerHour ? '#c4b5fd' : 'var(--ink-muted)'}">${r.trXpPerHour ? `${fmtGoldCompact(r.trXpPerHour)}/시` : '—'}</span>
                        ${r.trXpPerHour && !ev.allTrMaxed && r.trLevelsPerHour ? `<span class="metric-sub">+${Number(r.trLevelsPerHour).toFixed(2)}렙/시</span>` : ''}
                      </div>
                    </td>
                    <td class="card-span-2" data-label="시간당 초월+ / 신화+">
                      ${coaxialBarHtml(pct, r.transcendentPlusPerHour != null ? `초월+ ${Number(r.transcendentPlusPerHour).toFixed(2)}/시` : '—', barTone)}
                      ${r.mythicPlusPerHour != null ? `<div style="font-size:10.5px;color:var(--ink-muted);text-align:right;margin-top:2px">신화+ ${Number(r.mythicPlusPerHour).toFixed(2)}개/시</div>` : ''}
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
                        Lv.${esc(m.level ?? 99)}${Number(m.trLevel ?? 0) > 0 ? ` · 초월 ${fmtInt(m.trLevel)}` : ''}${Number(m.trUnspent ?? 0) > 0 ? ` (+${fmtInt(m.trUnspent)}pt)` : ''}${m.ampPct ? ` · 동료 딜증 ${fmtSignedPct(m.ampPct, 1)}` : ''}${m.ownDps != null ? ` · 본인 ${fmtDps(m.ownDps)}` : ''}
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

  function renderPartyStatAllocationPanelHtml(ctx, members, { isBoss, previewActive, equipDist }) {
    if (!engine || typeof engine.optimizeHeroStatAllocation !== 'function' || !saveStore.parsed) return '';
    const evalTarget = isBoss ? 'boss' : 'rift';
    const rows = [];
    for (const hid of members) {
      if (!saveStore.parsed.progress?.[hid]) continue;
      let eqOverride = null;
      if (previewActive && equipDist?.byHero) {
        const bh = equipDist.byHero.find(x => x.heroId === hid);
        if (bh?.slots?.length) {
          eqOverride = Object.fromEntries(bh.slots.map(s => [s.slot, s.toItem || null]));
        }
      }
      try {
        const res = engine.optimizeHeroStatAllocation(saveStore.parsed, hid, {
          targetLevel: 99,
          target: evalTarget,
          equippedOverride: eqOverride,
        });
        if (res && !res.error) rows.push(res);
      } catch { /* skip */ }
    }
    if (!rows.length) return '';

    const needsOptCount = rows.filter(r => !r.isAlreadyOptimal && r.dpsGainPct >= 0.5).length;

    return `
      <section class="panel" id="pc-stat-alloc-panel" aria-label="파티원별 99렙 최적 스탯 포인트 배치">
        <div class="panel-head">
          <h2>
            <span>파티원별 99렙 최적 스탯 포인트 배치 (490pt)</span>
            <span class="count-pill">${previewActive ? '분배 미리보기 장비 기준' : '현재 장착 장비 기준'}${needsOptCount > 0 ? ` · 개선 가능 ${needsOptCount}명` : ' · 전원 최적화'}</span>
          </h2>
          <span style="font-size:11.5px;color:var(--ink-secondary)">${isBoss ? '월드 보스 단일 딜 기준' : '대균열 기준'} · 스탯별 상한 200pt · 쿨감 75%/치확 100% 상한 자동 반영</span>
        </div>

        <div class="table-scroll">
          <table class="data-grid responsive-cards" aria-label="파티원별 99렙 스탯 포인트 최적화 표">
            <thead>
              <tr>
                <th scope="col">파티원</th>
                <th scope="col">현재 스탯 배치</th>
                <th scope="col">99렙 추천 배치 (490pt · 증감)</th>
                <th scope="col" class="num-col">기대 DPS Δ</th>
                <th scope="col">쿨감 · 치확 변화 &amp; 상한 근거</th>
                <th scope="col" class="num-col">상세</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map(r => {
                const h = ctx.heroesById.get(r.heroId) || { id: r.heroId, name: r.heroName, aspect: 'strife', partyRole: r.isSupport ? 'healer' : 'dps' };
                const curList = r.orderedStats.filter(s => s.current > 0);
                const optList = r.orderedStats.filter(s => s.optimal > 0);
                const gainCls = r.dpsGainPct > 0.5 ? 'positive' : 'muted';
                const cdrChanged = Math.abs(r.optimalStats.cdrPct - r.currentStats.cdrPct) >= 0.1;
                const critChanged = Math.abs(r.optimalStats.critChancePct - r.currentStats.critChancePct) >= 0.1;
                return `
                  <tr>
                    <td data-label="파티원">
                      <div style="display:flex;align-items:center;gap:7px">
                        ${avatarHtml(h, 'xs')}
                        <div style="min-width:0">
                          <div style="font-weight:700;font-size:12.5px">${esc(h.name)}</div>
                          <div style="font-size:10.5px;color:var(--ink-muted)">
                            Lv.${r.currentLevel} (${r.currentSpent}pt) ${r.isSupport ? '· 보조' : '· 딜러'}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td data-label="현재 스탯 배치">
                      <div class="pc-alloc-chips">
                        ${curList.length
                          ? curList.map(s => `<span class="pc-alloc-chip">${esc(s.label)} ${s.current}</span>`).join('')
                          : '<span style="font-size:11px;color:var(--ink-muted)">미투자 (0pt)</span>'}
                      </div>
                    </td>
                    <td class="card-span-2" data-label="99렙 추천 배치">
                      <div class="pc-alloc-chips">
                        ${optList.map(s => {
                          const d = s.diff;
                          const dHtml = d > 0
                            ? `<span style="color:var(--accent-positive)">+${d}</span>`
                            : (d < 0 ? `<span style="color:var(--accent-warning)">${d}</span>` : '');
                          return `<span class="pc-alloc-chip is-opt"><strong>${esc(s.label)} ${s.optimal}</strong>${dHtml}</span>`;
                        }).join('')}
                        ${r.orderedStats.filter(s => s.optimal === 0 && s.current > 0).map(s => `
                          <span class="pc-alloc-chip" style="opacity:0.7;text-decoration:line-through">${esc(s.label)} 0 <span style="color:var(--accent-warning)">-${s.current}</span></span>
                        `).join('')}
                      </div>
                    </td>
                    <td class="num-col" data-label="기대 DPS Δ">
                      <div class="metric-stack">
                        <span class="metric-val ${gainCls}">${r.isAlreadyOptimal ? '최적' : fmtSignedPct(r.dpsGainPct, 2)}</span>
                        ${r.currentLevel < 99 ? `<span class="metric-sub">99렙 기준</span>` : ''}
                      </div>
                    </td>
                    <td class="card-span-2" data-label="상한 근거">
                      <div style="font-size:11px;color:var(--ink-secondary);line-height:1.45">
                        <span>쿨감 <strong class="num">${r.currentStats.cdrPct}%${cdrChanged ? `→${r.optimalStats.cdrPct}%` : ''}</strong></span>
                        ·
                        <span>치확 <strong class="num">${r.currentStats.critChancePct}%${critChanged ? `→${r.optimalStats.critChancePct}%` : ''}</strong></span>
                        ${r.capNotes?.[1] ? `<div style="font-size:10.5px;color:var(--ink-muted)">${esc(r.capNotes[1])}</div>` : ''}
                      </div>
                    </td>
                    <td class="num-col no-label" data-label="상세">
                      <a class="btn-xs" href="./conversion/index.html#account/${encodeURIComponent(r.heroId)}">스탯·업글 →</a>
                    </td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </section>`;
  }

  function renderPartySkillTreePanelHtml(ctx, members, { isBoss, usingSave, previewActive, equipDist, riftEval, bossEvalBundle, activeBossMeta }) {
    if (!engine || typeof engine.optimizePartySkillTrees !== 'function' || !members.length) return '';

    const pendingCount = members.filter(hid => !heroSkillDetailCache.has(hid)).length;
    if (pendingCount > 0) {
      return `
        <section class="panel" id="pc-skill-tree-panel" aria-label="파티원별 최적 스킬 트리 환산">
          <div class="panel-head">
            <h2>
              <span>파티원별 최적 스킬 트리 환산</span>
              <span class="count-pill">60Hz 스킬 조합 데이터 불러오는 중 (${members.length - pendingCount}/${members.length})...</span>
            </h2>
          </div>
          <div style="padding:14px;font-size:12px;color:var(--ink-secondary)">
            파티원별 40개 합법 스킬 조합 실측 데이터와 현재 장착 장비·전무 각인을 대조하고 있습니다...
          </div>
        </section>`;
    }

    const detailsByHero = {};
    for (const hid of members) {
      const entry = heroSkillDetailCache.get(hid);
      if (entry) detailsByHero[hid] = entry;
    }

    let equippedOverrideByHero = null;
    if (usingSave && previewActive && equipDist?.byHero) {
      equippedOverrideByHero = {};
      for (const bh of equipDist.byHero) {
        if (bh?.slots?.length) {
          equippedOverrideByHero[bh.heroId] = Object.fromEntries(bh.slots.map(s => [s.slot, s.toItem || null]));
        }
      }
    }

    const rawPartyEval = isBoss
      ? (bossEvalBundle?.raw?.bossMap?.[activeBossMeta?.id] || bossEvalBundle?.raw?.selectedBoss || null)
      : (riftEval?.raw || null);

    const opt = engine.optimizePartySkillTrees({
      members,
      mode: isBoss ? 'boss' : 'rift',
      detailsByHero,
      parsedSave: usingSave ? saveStore.parsed : null,
      equippedOverrideByHero,
      partyEval: rawPartyEval,
    });
    if (!opt || !opt.rows?.length) return '';

    const { summary } = opt;
    const basisLabel = usingSave
      ? (previewActive ? '분배 미리보기 장비 기준' : '현재 장착 장비 기준')
      : '표준 3각인 기준';

    // Helper: lookup skill & branch names/descriptions from catalog
    const getSkillCatalogMeta = (heroObj, skillId) => {
      const invSk = heroObj?.investment?.skills?.find(x => x.id === skillId) || null;
      const baseSk = heroObj?.skills?.find(x => x.id === skillId) || null;
      return {
        name: invSk?.name || baseSk?.name || skillId,
        invSk,
        branchOptions: invSk?.branchOptions || [],
      };
    };

    const fmtBranchShort = (branch, invSk) => {
      const code = String(branch || '0').toUpperCase();
      if (!code || code === '0' || code === 'NONE') return { label: '자유', tip: '핵심 필수 분기 없음 (99렙 여유 SP로 AB 모두 해금 가능)' };
      const vars = invSk?.branchOptions || [];
      if (code === 'A') return { label: `A${vars[0]?.name ? `·${vars[0].name}` : ''}`, tip: vars[0] ? `A · ${vars[0].name}: ${vars[0].description || ''}` : '분기 A 권장' };
      if (code === 'B') return { label: `B${vars[1]?.name ? `·${vars[1].name}` : ''}`, tip: vars[1] ? `B · ${vars[1].name}: ${vars[1].description || ''}` : '분기 B 권장' };
      if (code === 'AB') {
        const t = [vars[0] ? `A · ${vars[0].name}: ${vars[0].description || ''}` : '', vars[1] ? `B · ${vars[1].name}: ${vars[1].description || ''}` : ''].filter(Boolean).join(' / ');
        return { label: 'AB', tip: t || 'A·B 양쪽 분기 모두 해금 권장' };
      }
      return { label: formatBranchCode(branch, invSk), tip: '' };
    };

    const projSummaryPill = (() => {
      if (!usingSave || !(summary.totalPartyGainPct > 0.3)) return '';
      if (!isBoss && summary.riftProjection && summary.riftProjection.floorDelta > 0) {
        const rp = summary.riftProjection;
        return `전원 최적화 시 파티 DPS +${summary.totalPartyGainPct.toFixed(1)}% · 여유컷 ${rp.comfortBefore}→${rp.comfortAfter}단 (+${rp.floorDelta}단)`;
      }
      if (isBoss && summary.bossProjection) {
        const bp = summary.bossProjection;
        const stepStr = bp.minAfter > bp.minBefore ? ` · 최소컷 ${bp.minBefore}→${bp.minAfter}단` : '';
        return `전원 최적화 시 ${activeBossMeta?.name || '보스'} DPS +${summary.totalPartyGainPct.toFixed(1)}%${stepStr}`;
      }
      return `전원 최적화 시 파티 DPS +${summary.totalPartyGainPct.toFixed(1)}%`;
    })();

    return `
      <section class="panel" id="pc-skill-tree-panel" aria-label="파티원별 최적 스킬 트리 환산">
        <div class="panel-head">
          <h2>
            <span>파티원별 최적 스킬 트리 환산</span>
            <span class="count-pill">
              ${esc(basisLabel)}${usingSave
                ? (summary.improvableCount > 0 ? ` · 개선 가능 ${summary.improvableCount}명` : ' · 전원 최적화')
                : ` · ${summary.memberCount}명`}
            </span>
          </h2>
          ${projSummaryPill
            ? `<span class="pc-skill-proj-badge">${esc(projSummaryPill)}</span>`
            : `<span style="font-size:11.5px;color:var(--ink-secondary)">${isBoss ? `${esc(activeBossMeta?.name || '월드 보스')} 단일전 기준` : '대균열 광역·유지력 기준'} · 40개 합법 조합 × 장착 전무/각인 환산</span>`}
        </div>

        <div class="table-scroll">
          <table class="data-grid responsive-cards" aria-label="파티원별 스킬 트리 환산 최적화 표">
            <thead>
              <tr>
                <th scope="col">파티원</th>
                ${usingSave ? `<th scope="col">현재 스킬 트리 (세이브)</th>` : ''}
                <th scope="col">추천 최적 스킬 트리 · 분기 · SP</th>
                <th scope="col" class="num-col">${usingSave ? '환산 효과 (개인 / 파티)' : '60Hz 기준 지표'}</th>
                <th scope="col" class="num-col">대안 · 상세</th>
              </tr>
            </thead>
            <tbody>
              ${opt.rows.map(r => {
                const h = ctx.heroesById.get(r.heroId) || { id: r.heroId, name: r.heroName, aspect: r.aspect, partyRole: r.role };
                const altOpen = expandedSkillAlts.has(r.heroId);
                const removedSet = new Set(r.removedSkills || []);
                const partyGainCls = r.best.partyDeltaPct >= 1.0 ? 'positive' : (r.best.partyDeltaPct > 0.2 ? '' : 'muted');
                const ownGainCls = r.best.ownGainPct >= 1.5 ? 'positive' : (r.best.ownGainPct < -1.0 ? 'negative' : 'muted');
                const altSkillsStr = r.altMode?.differs
                  ? r.altMode.skills.map(s => `${getSkillCatalogMeta(h, s.id).name}${s.branch && s.branch !== '0' ? `(${s.branch})` : ''}`).join(' + ')
                  : '';

                return `
                  <tr>
                    <td data-label="파티원">
                      <div style="display:flex;align-items:center;gap:7px">
                        ${avatarHtml(h, 'xs')}
                        <div style="min-width:0">
                          <div style="font-weight:700;font-size:12.5px">${esc(h.name)}</div>
                          <div style="font-size:10.5px;color:var(--ink-muted)">
                            ${usingSave ? `Lv.${r.currentLevel} (SP ${r.maxSp})` : 'Lv.99 (SP 98)'} · ${r.isSupport ? '보조' : '딜러'}
                          </div>
                          ${r.userExcl.length ? `
                            <div class="pc-skill-excl-row">
                              ${r.userExcl.map(u => `<span class="pc-skill-excl-tag" title="장착 전용 옵션 · 연결 스킬: ${esc(getSkillCatalogMeta(h, u.skillId).name)}">${esc(u.name)}</span>`).join('')}
                            </div>` : ''}
                        </div>
                      </div>
                    </td>

                    ${usingSave ? `
                      <td data-label="현재 스킬 트리">
                        <div class="pc-skill-chips">
                          ${r.curLoadout.length
                            ? r.curLoadout.map(sid => {
                              const meta = getSkillCatalogMeta(h, sid);
                              const isOut = removedSet.has(sid);
                              return `<span class="pc-skill-chip ${isOut ? 'is-out' : ''}" title="${isOut ? '추천 스킬 트리에서 제외' : '유지'}">${esc(meta.name)}${isOut ? '<em class="pc-sk-tag is-out">OUT</em>' : ''}</span>`;
                            }).join('')
                            : '<span style="font-size:11px;color:var(--ink-muted)">스킬 미장착</span>'}
                        </div>
                        ${r.curInactiveUniques.length ? `
                          <div class="pc-skill-warn-line">
                            ⚠ 현재 미발동 전무/각인: ${r.curInactiveUniques.map(u => `<strong>${esc(u.name)}</strong>(${esc(getSkillCatalogMeta(h, u.skillId).name)} 미장착)`).join(', ')}
                          </div>` : ''}
                      </td>` : ''}

                    <td class="card-span-2" data-label="추천 스킬 트리">
                      <div class="pc-skill-chips">
                        ${r.skillDiffs.map(sd => {
                          const meta = getSkillCatalogMeta(h, sd.id);
                          const br = fmtBranchShort(sd.branch, meta.invSk);
                          const isNew = usingSave && !sd.isKept;
                          const needBr = usingSave && sd.isKept && !sd.branchSatisfied;
                          const tipParts = [
                            `${meta.name} (권장 Lv.${sd.rank}${usingSave ? `, 현재 Lv.${sd.curRank}` : ''})`,
                            br.tip,
                            needBr ? `현재 분기(${sd.curBranch}) → ${sd.branch} 추가 해금 필요` : '',
                          ].filter(Boolean).join(' · ');
                          return `
                            <span class="pc-skill-chip ${isNew ? 'is-in' : 'is-opt'}" title="${esc(tipParts)}">
                              ${isNew ? '<em class="pc-sk-tag is-in">IN</em>' : ''}
                              <strong>${esc(meta.name)}</strong>
                              <span class="pc-sk-br ${needBr ? 'is-need' : ''}">${esc(br.label)}</span>
                            </span>`;
                        }).join('')}
                      </div>

                      <div class="pc-skill-submeta">
                        <span>SP <strong>${r.minSpRequired}</strong>/${r.maxSp}${r.maxSp >= r.fullBranchSp ? ` (전분기 AB ${r.fullBranchSp}pt 가능)` : ''}</span>
                        ${r.best.activeUniques.length ? `
                          <span class="pc-skill-meta-ok">
                            전무 발동: ${r.best.activeUniques.map(u => `${esc(u.name)}${u.delta120Pct ? `(${fmtSignedPct(u.delta120Pct, 1)})` : (u.partyAmp120Pct ? `(딜증+${u.partyAmp120Pct}%)` : '')}`).join(', ')}
                          </span>` : ''}
                        ${r.best.inactiveUniques.length ? `
                          <span style="color:var(--ink-muted)" title="보유 전용 옵션의 증가폭보다 기본 스킬 킷 화력이 더 높아 해당 스킬을 제외했습니다. 대안 TOP 3에서 발동 조합을 비교할 수 있습니다.">
                            (${r.best.inactiveUniques.map(u => esc(u.name)).join(', ')}보다 기본 킷 우세)
                          </span>` : ''}
                        ${r.sustainGateApplied ? `<span style="color:var(--accent-crystal)">유지력 ${r.best.sustain.toFixed(0)}% 안전 보장</span>` : ''}
                        ${r.altMode?.differs ? `
                          <span class="pc-skill-preset-pill" title="${esc(r.altMode.label)} 추천: ${esc(altSkillsStr)}">
                            프리셋 1·2 분리 권장
                          </span>` : ''}
                      </div>
                    </td>

                    <td class="num-col" data-label="환산 효과">
                      <div class="metric-stack">
                        ${usingSave ? `
                          ${r.isAlreadyOptimal
                            ? `<span class="metric-val muted">최적 유지</span>`
                            : `<span class="metric-val ${partyGainCls}">파티 ${fmtSignedPct(r.best.partyDeltaPct, 1)}</span>`}
                          <span class="metric-sub ${ownGainCls}">
                            ${r.isSupport
                              ? `딜증 ${r.curEntry ? `${r.curEntry.adjAmp.toFixed(1)}%→` : ''}${r.best.adjAmp.toFixed(1)}%`
                              : `개인 ${fmtSignedPct(r.best.ownGainPct, 1)}`}
                          </span>
                        ` : `
                          <span class="metric-val">${r.isSupport ? `딜증 +${r.best.adjAmp.toFixed(1)}%` : fmtDps(r.best.adjOwn)}</span>
                          <span class="metric-sub">${isBoss ? '180초 월보' : `유지력 ${r.best.sustain.toFixed(0)}%`}</span>
                        `}
                      </div>
                    </td>

                    <td class="num-col no-label" data-label="대안 · 상세">
                      <div style="display:flex;gap:4px;justify-content:flex-end;flex-wrap:wrap">
                        <button type="button" class="btn-xs" data-pc-skill-alt="${esc(r.heroId)}" aria-expanded="${altOpen}">
                          ${altOpen ? '대안 닫기' : '대안 TOP 3'}
                        </button>
                        <a class="btn-xs" href="#캐릭터/${encodeURIComponent(r.heroId)}?탭=${encodeURIComponent('스킬 투자')}">도감 →</a>
                      </div>
                    </td>
                  </tr>
                  ${altOpen ? `
                    <tr class="pc-skill-alt-row">
                      <td colspan="${usingSave ? 5 : 4}">
                        <div class="pc-skill-alt-box">
                          <div class="pc-skill-alt-head">
                            <strong>${esc(h.name)} · ${isBoss ? `${esc(activeBossMeta?.name || '월드 보스')} 단일전` : '대균열'} 환산 TOP 3 스킬 트리</strong>
                            <span style="font-size:11px;color:var(--ink-muted)">기준 데이터: ${esc(r.datasetBasis)} · 40개 합법 조합 전수 평가</span>
                          </div>
                          <div class="pc-skill-alt-list">
                            ${r.top3.map((cand, idx) => {
                              const isCur = usingSave && cand.key === r.curKey;
                              return `
                                <div class="pc-skill-alt-item ${idx === 0 ? 'is-best' : ''}">
                                  <span class="pc-skill-alt-rank">#${idx + 1}</span>
                                  <div class="pc-skill-chips" style="flex:1">
                                    ${cand.skills.map(s => {
                                      const meta = getSkillCatalogMeta(h, s.id);
                                      const br = fmtBranchShort(s.branch, meta.invSk);
                                      return `<span class="pc-skill-chip ${idx === 0 ? 'is-opt' : ''}" title="${esc(br.tip)}"><strong>${esc(meta.name)}</strong><span class="pc-sk-br">${esc(br.label)}</span></span>`;
                                    }).join('')}
                                    ${isCur ? '<span class="pc-sk-tag is-cur">현재 장착</span>' : ''}
                                    ${cand.activeUniques.length ? `<span class="pc-skill-meta-ok">발동: ${cand.activeUniques.map(u => esc(u.name)).join(', ')}</span>` : ''}
                                  </div>
                                  <div class="pc-skill-alt-nums num">
                                    ${usingSave
                                      ? `<strong style="color:${cand.partyDeltaPct > 0.2 ? 'var(--accent-positive)' : 'var(--ink-secondary)'}">파티 ${fmtSignedPct(cand.partyDeltaPct, 1)}</strong>
                                         <span>개인 ${fmtSignedPct(cand.ownGainPct, 1)}</span>`
                                      : `<strong>${fmtDps(cand.adjOwn)}</strong>`}
                                    ${r.isSupport ? `<span>딜증 ${cand.adjAmp.toFixed(1)}%</span>` : ''}
                                    ${!isBoss ? `<span>유지력 ${cand.sustain.toFixed(0)}%</span>` : ''}
                                  </div>
                                </div>`;
                            }).join('')}
                          </div>
                        </div>
                      </td>
                    </tr>` : ''}`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </section>`;
  }

  function renderMythicExclusiveGrowthPanelHtml(ctx, growth, { isBoss, mythicPreviewActive }) {
    const core = growth.coreSpec || { coreLevel: 99, coreTrLevel: 0 };
    const list = Array.isArray(growth.candidates) ? growth.candidates : [];
    if (!list.length) return '';

    const verdictCls = v => (v === 'must_raise' ? 'v-must' : (v === 'recommended' ? 'v-rec' : (v === 'situational' ? 'v-sit' : 'v-keep')));

    return `
      <section class="panel" id="pc-mythic-growth-panel" aria-label="보유 전용 신화 무기 육성 잠재력 진단">
        <div class="panel-head">
          <h2>
            <span>보유 전용 신화 무기 · 육성 잠재력 진단</span>
            <span class="count-pill">${list.length}명 탐지</span>
          </h2>
          <span style="font-size:11.5px;color:var(--ink-secondary)">
            주력 동급(Lv.${fmtInt(core.coreLevel)}${core.coreTrLevel > 0 ? ` · 초월 Lv.${fmtInt(core.coreTrLevel)}` : ''} · 동급 방어구 5부위) + 보유 전무 <code>+15강·1줄 재련</code> 기준
          </span>
        </div>

        <div class="pc-mythic-grid">
          ${list.map((c, idx) => {
            const h = ctx.heroesById.get(c.heroId) || { id: c.heroId, name: c.heroName, aspect: c.aspect, partyRole: c.role };
            const tipKey = `mythic-wep-${idx}`;
            const curSec = isBoss ? c.boss : c.rift;
            const otherSec = isBoss ? c.rift : c.boss;
            if (c.weapon) {
              itemTooltipRegistry.set(tipKey, {
                item: c.weapon,
                afterItem: null,
                recommendedReforge: curSec?.recommendedReforge || null,
                originLabel: `${c.weaponLocation} · ${c.heroName} 전용 무기`,
              });
            }
            const isPreviewThis = mythicPreviewActive && ui.mythicPreview?.heroId === c.heroId;
            const rSwap = c.rift?.bestSwap;
            const rSame = c.rift?.bestSameRoleSwap;
            const bSwap = c.boss?.bestSwap;
            const rf = curSec?.recommendedReforge;
            const stageTag = !c.isOwned
              ? '미보유 (영입 시)'
              : (c.isAlreadyBuilt
                ? `Lv.${c.currentLevel}${c.currentTrLevel > 0 ? ` · 초월 ${c.currentTrLevel}` : ''} (주력급)`
                : `Lv.${c.currentLevel}${c.currentTrLevel > 0 ? `·초${c.currentTrLevel}` : '·초0'} → Lv.${c.targetLevel}${c.targetTrLevel > 0 ? `·초${c.targetTrLevel}` : ''}`);

            const fmtDeltaColor = v => (Number(v) > 0.5 ? 'var(--accent-positive)' : (Number(v) < -0.5 ? 'var(--accent-negative)' : 'var(--ink-secondary)'));

            return `
              <article class="pc-mythic-card ${c.verdict === 'must_raise' ? 'is-must' : ''}">
                <div class="pc-mythic-head">
                  <div style="display:flex;align-items:center;gap:8px;min-width:0">
                    ${avatarHtml(h, 'sm')}
                    <div style="min-width:0">
                      <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
                        <strong style="font-size:13.5px">${esc(c.heroName)}</strong>
                        ${rolePill(h.partyRole)}
                        ${aspectTag(h.aspect)}
                      </div>
                      <div style="font-size:11px;color:var(--ink-muted);margin-top:1px">${esc(stageTag)}</div>
                    </div>
                  </div>
                  <span class="pc-mythic-verdict ${verdictCls(c.verdict)}">${esc(c.verdictLabel)}</span>
                </div>

                <div style="font-size:12px;line-height:1.45">
                  <span class="code-id" style="color:#fde68a;border-color:rgba(251,191,36,0.4)">${esc(c.weapon?.gradeName || '신화')}</span>
                  <span class="pc-item-hover-trigger" data-item-tip="${tipKey}" tabindex="0" style="font-weight:700;margin-left:3px">
                    ${esc(c.weapon?.displayName || c.weapon?.name || '전용 무기')}
                  </span>
                  <span style="font-size:11px;color:var(--ink-muted);margin-left:4px">
                    (${esc(c.weaponLocation)}${c.weapon?.uniqueName ? ` · 고유:${esc(c.weapon.uniqueName)}` : ''})
                  </span>
                  ${curSec?.uniqueDelta120Pct ? `<span class="wu-pill is-dps" style="margin-left:4px">고유 +${Number(curSec.uniqueDelta120Pct).toFixed(1)}%</span>` : ''}
                  ${curSec?.uniquePartyAmpPct ? `<span class="wu-pill is-amp" style="margin-left:4px">파티 딜증 +${Number(curSec.uniquePartyAmpPct).toFixed(1)}%</span>` : ''}
                </div>

                <div class="pc-mythic-metrics">
                  ${rSwap ? `
                    <div class="pc-mythic-metric-row">
                      <span><strong>대균열 4인</strong> (${rSwap.replacedName ? `${esc(rSwap.replacedName)} 교체` : '현재 편성 육성'})</span>
                      <span class="num" style="font-weight:700;color:${fmtDeltaColor(rSwap.dpsDeltaPct)}">
                        DPS ${fmtSignedPct(rSwap.dpsDeltaPct, 1)} · 여유 ${rSwap.comfortBefore}→${rSwap.comfortAfter}단
                      </span>
                    </div>
                    ${rSame && rSame.replacedId && rSame.replacedId !== rSwap.replacedId ? `
                      <div class="pc-mythic-metric-row" style="color:var(--ink-secondary);font-size:11px">
                        <span>└ 동일 역할(${esc(rSame.replacedName)} 1:1 교체)</span>
                        <span class="num" style="color:${fmtDeltaColor(rSame.dpsDeltaPct)}">
                          DPS ${fmtSignedPct(rSame.dpsDeltaPct, 1)} · 여유 ${rSame.comfortBefore}→${rSame.comfortAfter}단
                        </span>
                      </div>` : ''}` : ''}

                  ${bSwap ? `
                    <div class="pc-mythic-metric-row">
                      <span><strong>월드 보스 6인</strong> (${bSwap.replacedName ? `${esc(bSwap.replacedName)} 교체` : '현재 편성 육성'})</span>
                      <span class="num" style="font-weight:700;color:${fmtDeltaColor(bSwap.neutralDeltaPct)}">
                        중립 ${fmtSignedPct(bSwap.neutralDeltaPct, 1)}${bSwap.totalStepUp > 0 ? ` · ${bSwap.totalStepUp}보스 단계↑` : ''}
                      </span>
                    </div>
                    <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:2px">
                      ${(bSwap.fiveBossDeltas || []).map(fb => `
                        <span class="pc-dist-boss-chip ${fb.stepDelta > 0 ? 'is-active' : ''}" style="padding:1px 6px;font-size:10.5px">
                          <strong>${esc(fb.shortName)}</strong>
                          <span class="num" style="color:${fmtDeltaColor(fb.dpsDeltaPct)}">${fmtSignedPct(fb.dpsDeltaPct, 1)}</span>
                          ${fb.stepDelta > 0 ? `<span class="num" style="color:var(--accent-crystal)">${fb.minBefore}→${fb.minAfter}단</span>` : ''}
                        </span>`).join('')}
                    </div>` : ''}
                </div>

                ${rf || c.linkedSkillMissing ? `
                  <div class="affix-chip-list">
                    ${rf ? `<span class="affix-chip is-recommended">전무 추천 재련: ${rf.lineIndex + 1}번줄 ${esc(rf.fromText)} → ${esc(rf.toText)}</span>` : ''}
                    ${c.linkedSkillMissing ? `<span class="affix-chip" style="color:#fde68a;border-color:rgba(251,191,36,0.4)">연결 스킬 장착 필수</span>` : ''}
                  </div>` : ''}

                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-top:auto;padding-top:2px">
                  <span style="font-size:11px;color:var(--ink-muted)">기준: ${esc(curSec?.donorName || '주력')} 5부위 동급 환산</span>
                  <div style="display:flex;gap:5px;flex-wrap:wrap">
                    <button type="button" class="btn-xs" data-mythic-preview="${esc(c.heroId)}" style="border-color:rgba(251,191,36,0.45);color:#fde68a">
                      ${isPreviewThis ? '미리보기 해제' : `${isBoss ? '월드 보스' : '대균열'} 육성 미리보기`}
                    </button>
                    ${c.isOwned ? `<a class="btn-xs" href="./conversion/index.html#account/${encodeURIComponent(c.heroId)}">스탯·장비 →</a>` : ''}
                  </div>
                </div>
              </article>`;
          }).join('')}
        </div>
      </section>`;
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
    const objective = dist.optimizeObjective || ui.equipDistObjective || 'dps';
    const isLootObj = objective !== 'dps';
    const objectiveLabels = {
      dps: '최대 화력',
      lootBoth: '드메 세팅 (드랍·골드·초월 XP 균형)',
      dropMax: '드랍 효율 최대 (시간당 초월·신화 최대)',
      goldMax: '골드 효율 최대 (시간당 골드 최대)',
    };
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
    const dpsDeltaCls = sum.partyDpsDeltaPct > 0.05 ? 'var(--accent-positive)' : (sum.partyDpsDeltaPct < -0.05 ? 'var(--accent-negative)' : 'var(--ink-muted)');

    const renderLootSummaryBar = () => {
      const ld = sum.lootDiff;
      if (!ld) return '';
      if (!isLootObj && Math.abs(ld.dropDeltaPct) < 0.05 && Math.abs(ld.goldDeltaPct) < 0.05) return '';
      const dDeltaCls = ld.dropDeltaPct > 0.05 ? 'var(--accent-positive)' : (ld.dropDeltaPct < -0.05 ? 'var(--accent-negative)' : 'var(--ink-muted)');
      const gDeltaCls = ld.goldDeltaPct > 0.05 ? 'var(--accent-positive)' : (ld.goldDeltaPct < -0.05 ? 'var(--accent-negative)' : 'var(--ink-muted)');
      const tphDeltaCls = (ld.tphDeltaPct ?? 0) > 0.05 ? 'var(--accent-positive)' : ((ld.tphDeltaPct ?? 0) < -0.05 ? 'var(--accent-negative)' : 'var(--ink-muted)');
      const gphDeltaCls = (ld.gphDeltaPct ?? 0) > 0.05 ? 'var(--accent-positive)' : ((ld.gphDeltaPct ?? 0) < -0.05 ? 'var(--accent-negative)' : 'var(--ink-muted)');
      const trXpDeltaCls = (ld.trXpDeltaPct ?? 0) > 0.05 ? 'var(--accent-positive)' : ((ld.trXpDeltaPct ?? 0) < -0.05 ? 'var(--accent-negative)' : 'var(--ink-muted)');
      const demeCls = (ld.demeDeltaPct ?? 0) > 0.05 ? 'var(--accent-positive)' : ((ld.demeDeltaPct ?? 0) < -0.05 ? 'var(--accent-negative)' : 'var(--ink-muted)');
      return `
        <div class="pc-dist-loot-bar ${isLootObj ? 'is-active' : ''}" aria-label="파티 드메 파밍 효율 요약">
          <div class="pc-dist-loot-metric">
            <span class="pc-dist-loot-label">파티 드랍</span>
            <strong class="num" style="color:#67e8f9">+${ld.dropBeforePct.toFixed(1)}% → +${ld.dropAfterPct.toFixed(1)}%</strong>
            <span class="num" style="color:${dDeltaCls}">(${ld.dropDeltaPct >= 0 ? '+' : ''}${ld.dropDeltaPct.toFixed(1)}%p)</span>
            ${!isBoss && ld.tphBefore != null && ld.tphAfter != null ? `
              <span class="num" style="color:var(--ink-secondary)">· 초월+ <strong>${Number(ld.tphBefore).toFixed(2)}→${Number(ld.tphAfter).toFixed(2)}/시</strong> <span style="color:${tphDeltaCls};font-weight:700">(${fmtSignedPct(ld.tphDeltaPct, 1)})</span></span>` : ''}
          </div>
          <div class="pc-dist-loot-metric">
            <span class="pc-dist-loot-label">파티 골드</span>
            <strong class="num" style="color:#fbbf24">+${ld.goldBeforePct.toFixed(1)}% → +${ld.goldAfterPct.toFixed(1)}%</strong>
            <span class="num" style="color:${gDeltaCls}">(${ld.goldDeltaPct >= 0 ? '+' : ''}${ld.goldDeltaPct.toFixed(1)}%p)</span>
            ${ld.raider2After > 0 ? `<span class="pc-itip-tag is-rf" title="파티원 1명당 약탈자의 행장 2셋 = 파티 골드 +15%">약탈2셋 ${ld.raider2After}/${byHero.length}명</span>` : ''}
            ${!isBoss && ld.gphBefore != null && ld.gphAfter != null ? `
              <span class="num" style="color:var(--ink-secondary)">· <strong>${fmtGoldCompact(ld.gphBefore)}→${fmtGoldCompact(ld.gphAfter)}G/시</strong> <span style="color:${gphDeltaCls};font-weight:700">(${fmtSignedPct(ld.gphDeltaPct, 1)})</span></span>` : ''}
          </div>
          ${!isBoss && ld.trXpBefore != null && ld.trXpAfter != null ? `
            <div class="pc-dist-loot-metric">
              <span class="pc-dist-loot-label">초월 XP</span>
              <strong class="num" style="color:#c4b5fd">${fmtGoldCompact(ld.trXpBefore)}→${fmtGoldCompact(ld.trXpAfter)}/시</strong>
              <span class="num" style="color:${trXpDeltaCls};font-weight:700">(${fmtSignedPct(ld.trXpDeltaPct, 1)})</span>
              ${!ld.allTrMaxed && ld.trLvBefore != null && ld.trLvAfter != null ? `<span class="num" style="color:var(--ink-secondary)">· +${Number(ld.trLvBefore).toFixed(2)}→<strong>+${Number(ld.trLvAfter).toFixed(2)}렙/시</strong></span>` : ''}
            </div>` : ''}
          ${isLootObj ? `
            <span style="font-size:11px;color:var(--ink-secondary);margin-left:auto">
              ${!isBoss && ld.demeDeltaPct != null && objective === 'lootBoth'
                ? `${ld.allTrMaxed ? '드메' : '드메+초월'} 종합 <strong class="num" style="color:${demeCls}">${fmtSignedPct(ld.demeDeltaPct, 1)}</strong> · `
                : ''}단수·초월 XP 손실 대비 시간당 효율이 이득인 선까지만 드메 배정
            </span>` : ''}
        </div>`;
    };

    const renderItemLootBadges = (dropPct, goldPct, isRaider, isGreed = false) => {
      const tags = [];
      if (Number(dropPct) > 0.01) tags.push(`<span class="pc-itip-tag is-rec">드랍 +${Number(dropPct).toFixed(1)}%</span>`);
      if (Number(goldPct) > 0.01) tags.push(`<span class="pc-itip-tag is-rf">골드 +${Number(goldPct).toFixed(1)}%</span>`);
      if (isRaider) tags.push(`<span class="pc-itip-tag" style="color:#86efac;background:rgba(134,239,172,0.12);border:1px solid rgba(134,239,172,0.35)">약탈자</span>`);
      if (isGreed) tags.push(`<span class="pc-itip-tag" style="color:#fde68a;background:rgba(251,191,36,0.12);border:1px solid rgba(251,191,36,0.35)">탐욕의 눈</span>`);
      return tags.length ? ` <span style="display:inline-flex;gap:3px;vertical-align:middle;margin-left:3px">${tags.join('')}</span>` : '';
    };

    const renderKpiStrip = () => {
      if (!isBoss && sum.riftDiff) {
        const rd = sum.riftDiff;
        const tphBefore = rd.tphBefore != null ? Number(rd.tphBefore).toFixed(2) : '—';
        const tphAfter = rd.tphAfter != null ? Number(rd.tphAfter).toFixed(2) : '—';
        const mphBefore = rd.mphBefore != null ? Number(rd.mphBefore).toFixed(2) : '—';
        const mphAfter = rd.mphAfter != null ? Number(rd.mphAfter).toFixed(2) : '—';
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
              <span class="pc-dist-kpi-label">${(rd.trLvPerHourBefore > 0 || rd.trLvPerHourAfter > 0) ? '추천 사냥 단수 (장비·초월 균형)' : '추천 사냥 단수 (초월·신화)'}</span>
              <div class="pc-dist-kpi-val">${fmtFloorDelta(rd.recBefore, rd.recAfter)}</div>
              <span class="pc-dist-kpi-sub">초월+ ${tphBefore}→<strong>${tphAfter}/시</strong>${(rd.trLvPerHourBefore > 0 || rd.trLvPerHourAfter > 0) ? ` · 초월 +${Number(rd.trLvPerHourBefore ?? 0).toFixed(2)}→<strong>+${Number(rd.trLvPerHourAfter ?? 0).toFixed(2)}렙/시</strong>` : ` · 신화+ ${mphBefore}→<strong>${mphAfter}</strong>`}</span>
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
                <th scope="col">현재 → 추천 배정 장비 <span style="font-weight:500;font-size:10.5px;color:var(--ink-muted)">(마우스 올리면 전체 옵션)</span></th>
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
                const tradeoffReason = a.tradeoffReason || (dVal < -0.05 && a.itemChanged ? (a.fromItemTakenByHeroName ? 'shared_to_ally' : (isLootObj ? 'loot_tradeoff' : 'party_synergy')) : 'none');
                const tradeoffMeta = tradeoffReason === 'lifesteal_required'
                  ? { label: '필수 생흡 1줄 확보', title: '6부위 중 생명력 흡수 최소 1줄을 확보하기 위한 배정 (이미 1줄 이상 보유 시 추가 강제 없음)' }
                  : (tradeoffReason === 'shared_to_ally'
                    ? { label: `${a.fromItemTakenByHeroName}에게 양보`, title: `기존 장비를 ${a.fromItemTakenByHeroName}에게 넘겨 파티 전체 효율을 높이는 상호 분배` }
                    : (tradeoffReason === 'loot_tradeoff'
                      ? { label: '드메(드랍·골드) 확보', title: '시간당 드랍·골드 효율을 높이기 위한 파밍 세팅 분배' }
                      : (tradeoffReason === 'set_synergy'
                        ? { label: '세트 동시 교체 시너지', title: '함께 교체된 다른 부위와 조합되어 최종 세팅 기준 한계 기여도가 상승하는 배정' }
                        : (tradeoffReason === 'party_synergy'
                          ? { label: '파티 시너지 보강', title: '파티 딜증·쿨감·생존 기여를 높이는 분배' }
                          : null))));
                const rf = a.recommendedReforge;
                const uc = a.recommendedUniqueChange;
                const uh = !isEnh ? a.weaponUniqueHint : null;
                const chips = [];
                if (isEnh && a.costs?.enhanceSteps > 0) {
                  chips.push({ text: `+${a.costs.fromEnh}→+${a.costs.toEnh} (${fmtGoldCompact(a.costs.enhanceGold)}G)`, kind: 'rec' });
                }
                if (rf) {
                  chips.push({ text: `${rf.lockedExistingReforgeLine ? '고정재련줄' : `${rf.lineIndex + 1}번줄`}: ${rf.fromText} → ${rf.toText}`, kind: 'rec' });
                }
                if (uc) {
                  const pctStr = uc.personalDeltaPct && Math.abs(uc.personalDeltaPct - uc.deltaScorePct) >= 0.4
                    ? `개인 +${uc.personalDeltaPct.toFixed(1)}% · 파티 +${uc.deltaScorePct.toFixed(1)}%`
                    : `+${uc.deltaScorePct.toFixed(1)}%`;
                  chips.push({ text: `무기 고유변경: ${uc.fromUniqueName} → ${uc.toUniqueName} (${pctStr})`, kind: 'unique' });
                } else if (uh) {
                  chips.push({ text: `고유변경 팁: ${uh.fromUniqueName} → ${uh.toUniqueName} (개인 +${uh.deltaScorePct.toFixed(1)}%)`, kind: 'hint' });
                }
                if (a.transferredSeals) chips.push({ text: '인장 이전 포함', kind: 'rec' });
                const toDisplay = a.toItem?.displayName || a.rawToItem?.displayName || '—';
                const fromDisplay = a.fromItem?.displayName || '빈 슬롯';
                const fromTipKey = a.fromItem ? `act-from-${idx}` : '';
                if (fromTipKey) {
                  itemTooltipRegistry.set(fromTipKey, {
                    item: a.fromItem,
                    originLabel: `${h.name} 현재 장착`,
                  });
                }
                const toBaseItem = a.rawToItem || a.toItem || null;
                const toTipKey = toBaseItem ? `act-to-${idx}` : '';
                if (toTipKey) {
                  itemTooltipRegistry.set(toTipKey, {
                    item: toBaseItem,
                    afterItem: isEnh ? a.toItem : null,
                    recommendedReforge: a.recommendedReforge,
                    recommendedUniqueChange: a.recommendedUniqueChange,
                    originLabel: a.originLabel,
                  });
                }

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
                        <div style="font-size:11px;color:var(--ink-muted)">
                          ${fromTipKey
                            ? `<span class="pc-item-hover-trigger is-from" data-item-tip="${fromTipKey}" tabindex="0">${esc(fromDisplay)}</span>`
                            : `<span style="text-decoration:line-through">${esc(fromDisplay)}</span>`}
                        </div>
                        <div style="font-weight:700;color:var(--ink-primary)">
                          → ${toTipKey
                            ? `<span class="pc-item-hover-trigger" data-item-tip="${toTipKey}" tabindex="0">${esc(toDisplay)}</span>`
                            : esc(toDisplay)}
                        </div>
                      ` : `
                        <div style="font-weight:700;color:var(--ink-primary)">
                          ${toTipKey
                            ? `<span class="pc-item-hover-trigger" data-item-tip="${toTipKey}" tabindex="0">${esc(toDisplay)}</span>`
                            : esc(toDisplay)}
                          <span style="font-size:10.5px;color:var(--accent-positive);font-weight:600">(${uc ? '장비 유지 · 고유변경/강화' : '장비 유지 · 강화/재련'})</span>
                        </div>
                      `}
                      <div style="font-size:11px;color:var(--ink-muted)">
                        ${esc(itemMetaLine(a.rawToItem || a.toItem))}
                        ${isLootObj ? renderItemLootBadges(a.toDropPct, a.toGoldPct, a.toIsRaider, a.toIsGreed) : ''}
                      </div>
                    </td>
                    <td class="num-col" data-label="개인 DPS Δ">
                      <div class="metric-stack">
                        <span class="metric-val ${dCls}">${fmtSignedPct(dVal, 2)}</span>
                        ${tradeoffMeta
                          ? `<span class="metric-sub" title="${esc(tradeoffMeta.title)}">${esc(tradeoffMeta.label)}</span>`
                          : (isEnh && a.itemChanged && Math.abs(a.slotAsIsDeltaPct - a.slotFinalDeltaPct) > 0.1
                            ? `<span class="metric-sub">그대로 ${fmtSignedPct(a.slotAsIsDeltaPct, 1)}</span>`
                            : '')}
                      </div>
                    </td>
                    <td class="card-span-2" data-label="추천 재련 · 작업">
                      ${chips.length ? `
                        <div class="affix-chip-list">
                          ${chips.map(ch => `<span class="affix-chip ${ch.kind === 'unique' ? 'is-unique-chg' : (ch.kind === 'hint' ? 'is-unique-hint' : 'is-recommended')}">${esc(ch.text)}</span>`).join('')}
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
                      Lv.${hr.level}${Number(hr.trLevel ?? 0) > 0 ? ` · 초월 ${fmtInt(hr.trLevel)}` : ''} · 교체 ${hr.changedCount}부위${hr.upgradeCount ? ` · 기존강화 ${hr.upgradeCount}부위` : ''}
                      ${hr.lifestealMet
                        ? ` · <span style="color:var(--accent-positive);font-weight:600" title="6부위 중 생명력 흡수 1줄 이상 확보됨 (추가 강제 없음)">생흡 ${hr.lifestealLines}줄 (${(hr.lifestealSlots || []).map(sl => EQUIP_SLOT_LABELS[sl] || sl).join('/')})</span>`
                        : ` · <span style="color:var(--accent-warning);font-weight:600" title="보유 장비 풀에 생명력 흡수 부옵 장비가 없어 확보 불가 (재련 필요)">생흡 0줄 (확보 필요)</span>`}
                      ${isLootObj ? ` · 드랍 +${Number(hr.dropAfterPct ?? 0).toFixed(1)}% · 골드 +${Number(hr.goldAfterPct ?? 0).toFixed(1)}%${hr.raider2After ? ' (약탈2)' : ''}` : ''}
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
                  const uc = s.recommendedUniqueChange;
                  const uh = !isEnh ? s.weaponUniqueHint : null;
                  const matItem = s.rawToItem || s.toItem || null;
                  const matTipKey = matItem ? `mat-${hr.heroId}-${s.slot}` : '';
                  if (matTipKey) {
                    itemTooltipRegistry.set(matTipKey, {
                      item: matItem,
                      afterItem: isEnh ? s.toItem : null,
                      recommendedReforge: rf,
                      recommendedUniqueChange: uc,
                      originLabel: s.originLabel,
                    });
                  }
                  return `
                    <div class="pc-dist-slot-row ${rowCls}">
                      <span class="code-id">${esc(s.slotName)}</span>
                      <div style="min-width:0">
                        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
                          ${matTipKey
                            ? `<strong class="pc-item-hover-trigger" data-item-tip="${matTipKey}" tabindex="0" style="font-size:12px;color:${s.itemChanged ? 'var(--ink-primary)' : 'var(--ink-secondary)'}">${esc(itemTitle)}</strong>`
                            : `<strong style="font-size:12px;color:${s.itemChanged ? 'var(--ink-primary)' : 'var(--ink-secondary)'}">${esc(itemTitle)}</strong>`}
                          <span class="pc-origin-pill ${originPillCls(s.actionType, s.originType)}">${esc(s.originLabel)}</span>
                          ${isLootObj ? renderItemLootBadges(s.toDropPct, s.toGoldPct, s.toIsRaider) : ''}
                        </div>
                        ${rf ? `<div style="font-size:10.5px;color:var(--accent-crystal);margin-top:2px">재련: ${esc(rf.fromText)} → ${esc(rf.toText)}</div>` : ''}
                        ${uc ? `<div style="font-size:10.5px;color:#fde68a;margin-top:2px">무기 고유변경: ${esc(uc.fromUniqueName)} → <strong>${esc(uc.toUniqueName)}</strong> (${uc.personalDeltaPct ? `개인 +${uc.personalDeltaPct.toFixed(1)}%` : `+${uc.deltaScorePct.toFixed(1)}%`})</div>` : ''}
                        ${!uc && uh ? `<div style="font-size:10.5px;color:var(--ink-secondary);margin-top:2px">고유변경 팁: ${esc(uh.fromUniqueName)} → <strong style="color:#fde68a">${esc(uh.toUniqueName)}</strong> (개인 +${uh.deltaScorePct.toFixed(1)}%)</div>` : ''}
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
            <span class="count-pill">교체 ${sum.changedSlotCount}건${isEnh && sum.upgradeOnlySlotCount ? ` · 강화/재련 ${sum.upgradeOnlySlotCount}건` : ''}${isEnh && sum.uniqueChangeCount ? ` · 무기 고유변경 ${sum.uniqueChangeCount}건` : ''}</span>
          </h2>
          <span style="font-size:11.5px;color:var(--ink-secondary)">${esc(poolSummaryText)} · 1:1 비중복 전역 매칭 · 전원 생흡 1줄 필수</span>
        </div>

        <div class="pc-dist-controls">
          <div class="toolbar-group" role="group" aria-label="최적화 목표 선택">
            <button type="button" class="seg-btn" data-dist-objective="dps" aria-pressed="${objective === 'dps'}" title="파티 화력(DPS)만 최대로 최적화">최대 화력</button>
            <button type="button" class="seg-btn" data-dist-objective="lootBoth" aria-pressed="${objective === 'lootBoth'}" title="드메 세팅: 단수·클리어 속도 손실 대비 시간당 초월·신화 + 골드 효율이 최대가 되는 선까지만 드랍·골드·약탈자 2셋을 챙깁니다">드메 세팅 (드랍+골드)</button>
            <button type="button" class="seg-btn" data-dist-objective="dropMax" aria-pressed="${objective === 'dropMax'}" title="단수·클리어 속도 포함 시간당 99제 초월·신화 실제 획득량이 최대가 되는 세팅">드랍 효율 최대</button>
            <button type="button" class="seg-btn" data-dist-objective="goldMax" aria-pressed="${objective === 'goldMax'}" title="단수·클리어 속도 포함 시간당 실제 골드 획득량(약탈자 2셋 포함)이 최대가 되는 세팅">골드 효율 최대</button>
          </div>

          <div class="toolbar-group" role="group" aria-label="장비 분배 기준">
            <button type="button" class="seg-btn" data-dist-mode="asIs" aria-pressed="${!isEnh}">현재 그대로 재배치 (0원)</button>
            <button type="button" class="seg-btn" data-dist-mode="enhanceReforge" aria-pressed="${isEnh}" title="+15 강화, 합법 1줄 재련, 무기 고유 효과 변경, 인장 이전까지 모두 반영합니다">+15 강화 · 1줄 재련 · 무기 고유변경</button>
          </div>

          <button type="button" class="seg-btn" id="pc-dist-toggle-benched" aria-pressed="${Boolean(ui.equipDistIncludeBenched)}" title="미출전 보유 캐릭터가 장착 중인 장비까지 분배 풀에 포함합니다">
            미출전 장착템 포함: ${ui.equipDistIncludeBenched ? 'ON' : 'OFF'}
          </button>

          <span class="toolbar-spacer"></span>

          <button type="button" class="${previewActive ? 'btn-ghost' : 'btn-primary'}" id="pc-dist-toggle-preview" style="min-height:28px;font-size:12px;padding:0 11px">
            ${previewActive ? '원래 장착 스펙으로 복귀' : '이 분배로 파티 환산 미리보기'}
          </button>
        </div>

        ${renderLootSummaryBar()}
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

  function renderPartyEngravingDistPanelHtml(ctx, members, { isBoss, previewActive, equipDist, riftEval, bossEvalBundle, activeBossMeta }) {
    if (!engine || typeof engine.optimizePartyEngravingDistribution !== 'function' || !saveStore.parsed || !members.length) return '';

    let equippedOverrideByHero = null;
    if (previewActive && equipDist?.byHero) {
      equippedOverrideByHero = {};
      for (const bh of equipDist.byHero) {
        if (bh?.slots?.length) {
          equippedOverrideByHero[bh.heroId] = Object.fromEntries(bh.slots.map(s => [s.slot, s.toItem || null]));
        }
      }
    }
    const rawPartyEval = isBoss
      ? (bossEvalBundle?.raw?.bossMap?.[activeBossMeta?.id] || bossEvalBundle?.raw?.selectedBoss || null)
      : (riftEval?.raw || null);

    const engPlan = engine.optimizePartyEngravingDistribution({
      parsedSave: saveStore.parsed,
      members,
      mode: isBoss ? 'boss' : 'rift',
      bossId: activeBossMeta?.id || 'wb_vargon',
      equippedOverrideByHero,
      partyEval: rawPartyEval,
    });
    if (!engPlan || engPlan.status !== 'ready') return '';

    const sum = engPlan.summary;
    const fmtSkillName = (heroObj, skillId) => {
      if (!skillId) return '';
      const sk = heroObj?.investment?.skills?.find(x => x.id === skillId)
        || heroObj?.skills?.find(x => x.id === skillId);
      return sk?.name || skillId;
    };
    const fmtAmpStr = amp => {
      if (!amp?.affixId) return '';
      const meta = AFFIX_LABEL_MAP[amp.affixId];
      const lbl = meta ? meta[0] : amp.affixId;
      const val = fmtAffixLineValue(meta ? meta[1] : 'flat', amp.displayValue ?? amp.rawValue);
      return `증폭 ${lbl} ${val}`;
    };

    return `
      <section class="panel" id="pc-engraving-dist-panel" aria-label="파티원별 보유 각인 최적 분배">
        <div class="panel-head">
          <h2>
            <span>파티원별 보유 각인 최적 분배</span>
            <span class="count-pill">
              총 보유 ${fmtInt(sum.totalOwnedCount)}개 (파티용 ${fmtInt(sum.partyOwnedCount)}개${sum.actionNeededCount > 0 ? ` · 신규 장착 권장 ${sum.actionNeededCount}명` : ' · 배치 완료'})
            </span>
          </h2>
          ${sum.totalPartyGainPct > 0.1
            ? `<span class="pc-skill-proj-badge">보유 각인 적용 시 ${isBoss ? `${esc(activeBossMeta?.name || '보스')} ` : ''}파티 DPS +${sum.totalPartyGainPct.toFixed(1)}%</span>`
            : `<span style="font-size:11.5px;color:var(--ink-secondary)">${previewActive ? '분배 미리보기 무기 기준' : '현재 장착 무기 기준'} · 전설~신화 1칸 / 신화(改) 2칸 · 본체 고유 중복 불가</span>`}
        </div>

        <div class="table-scroll">
          <table class="data-grid responsive-cards" aria-label="파티원별 보유 각인 최적 분배 표">
            <thead>
              <tr>
                <th scope="col">파티원 · 대상 무기</th>
                <th scope="col">현재 각인</th>
                <th scope="col">추천 각인 배치 · 출처 · 발동 상태</th>
                <th scope="col" class="num-col">환산 효과 (파티 / 개인)</th>
              </tr>
            </thead>
            <tbody>
              ${engPlan.rows.map(r => {
                const h = ctx.heroesById.get(r.heroId) || { id: r.heroId, name: r.heroName, aspect: r.aspect, partyRole: r.role };
                const wep = r.weapon;
                const pCls = r.partyDeltaPct > 0.2 ? 'positive' : 'muted';
                return `
                  <tr>
                    <td data-label="파티원 · 대상 무기">
                      <div style="display:flex;align-items:center;gap:7px">
                        ${avatarHtml(h, 'xs')}
                        <div style="min-width:0">
                          <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap">
                            <strong style="font-size:12.5px">${esc(h.name)}</strong>
                            ${rolePill(h.partyRole)}
                          </div>
                          <div style="font-size:10.5px;color:var(--ink-secondary);margin-top:1px">
                            ${wep
                              ? `${esc(wep.name)} <span class="num" style="color:var(--ink-muted)">(${esc(wep.gradeName)} · 슬롯 ${r.slotCap}칸${wep.uniqueName ? ` · 본체:${esc(wep.uniqueName)}` : ''})</span>`
                              : '<span style="color:var(--accent-warning)">무기 미장착 (전설+ 무기 필요)</span>'}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td data-label="현재 각인">
                      ${r.currentEngravings.length
                        ? `<div class="pc-eng-chips">
                            ${r.currentEngravings.map(ce => `
                              <span class="pc-eng-chip">
                                <strong>${esc(ce.name)}</strong>
                                <small>${esc(ce.gradeName)}${ce.awaken > 0 ? `+${ce.awaken}각` : ''}</small>
                              </span>`).join('')}
                          </div>`
                        : `<span style="font-size:11px;color:var(--ink-muted)">${r.slotCap > 0 ? `빈 슬롯 (0/${r.slotCap})` : '슬롯 없음'}</span>`}
                    </td>

                    <td class="card-span-2" data-label="추천 각인 배치">
                      ${r.recommendedEngravings.length ? `
                        <div class="pc-eng-chips">
                          ${r.recommendedEngravings.map(e => {
                            const skName = fmtSkillName(h, e.skillId);
                            const ampStr = fmtAmpStr(e.amplification);
                            const actCls = e.action === 'keep' ? 'is-keep' : 'is-socket';
                            const effParts = [];
                            if (e.finalPct > 0) effParts.push(`최종피해 +${e.finalPct}%`);
                            if (e.effDelta120Pct > 0.05) effParts.push(`본인 +${e.effDelta120Pct.toFixed(1)}%`);
                            if (e.effPartyAmp120Pct > 0.05) effParts.push(`파티 딜증 +${e.effPartyAmp120Pct.toFixed(1)}%`);
                            if (ampStr) effParts.push(ampStr);
                            return `
                              <span class="pc-eng-chip ${actCls}" title="출처: ${esc(e.originLabel)} · 연결 스킬: ${esc(skName || '공통')} (${e.skillActive ? '장착 발동' : '미장착'})">
                                <em class="pc-eng-act ${actCls}">${esc(e.actionLabel)}</em>
                                <strong>${esc(e.uniqueName)}</strong>
                                <small>${esc(e.gradeName)}${e.awaken > 0 ? `+${e.awaken}각` : ''}</small>
                                ${effParts.length ? `<span class="pc-eng-eff">${esc(effParts.join(' · '))}</span>` : ''}
                                ${!e.skillActive && skName ? `<span class="pc-eng-warn">스킬(${esc(skName)}) 미장착</span>` : ''}
                              </span>`;
                          }).join('')}
                        </div>` : `
                        <span style="font-size:11px;color:var(--ink-muted)">
                          ${r.slotCap === 0
                            ? (r.totalHeroOwnedCount > 0 ? `전용 각인 ${r.totalHeroOwnedCount}개 보유 — 전설 이상 무기 장착 시 개방` : '전용 보유 각인 없음')
                            : (r.totalHeroOwnedCount > 0 ? '보유 각인 중 즉시 발동 가능 항목 없음 (하단 대기 참고)' : '전용 보유 각인 없음')}
                        </span>`}

                      ${r.standbyOwned.length ? `
                        <div class="pc-eng-standby">
                          대기 보유 각인: ${r.standbyOwned.map(u => {
                            const skName = fmtSkillName(h, u.skillId);
                            const reason = u.blockedByBodyUnique
                              ? '무기 본체와 중복'
                              : (!u.skillActive
                                ? `${skName ? `${skName} 미장착` : '연결 스킬 미장착'}${u.rawDelta120Pct > 0.5 || u.rawPartyAmp120Pct > 0.5 ? ` · 장착 시 ${u.rawDelta120Pct > 0.5 ? `+${u.rawDelta120Pct}%` : ''}${u.rawPartyAmp120Pct > 0.5 ? ` 딜증+${u.rawPartyAmp120Pct}%` : ''}` : ''}`
                                : '슬롯 한도 초과');
                            return `<span class="pc-eng-standby-item"><strong>${esc(u.uniqueName)}</strong>(${esc(u.gradeName)} · ${esc(u.originLabel)} · ${esc(reason)})</span>`;
                          }).join(' ')}
                        </div>` : ''}
                    </td>

                    <td class="num-col" data-label="환산 효과">
                      <div class="metric-stack">
                        ${r.needsAction
                          ? `<span class="metric-val ${pCls}">파티 ${fmtSignedPct(r.partyDeltaPct, 1)}</span>
                             <span class="metric-sub">${r.isSupport && r.ampDeltaPct > 0.1 ? `딜증 +${r.ampDeltaPct.toFixed(1)}%p` : `개인 ${fmtSignedPct(r.personalDeltaPct, 1)}`}</span>`
                          : `<span class="metric-val muted">${r.currentEngravings.length ? '최적 유지' : '—'}</span>
                             ${r.curFinalPct > 0 ? `<span class="metric-sub">최종 +${r.curFinalPct}%</span>` : ''}`}
                      </div>
                    </td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>

        ${(engPlan.awakenableGroups.length > 0 || engPlan.otherHeroGroups.length > 0) ? `
          <div class="pc-eng-footer">
            ${engPlan.awakenableGroups.length > 0 ? `
              <div class="pc-eng-awaken-bar">
                <strong style="color:#fde68a;font-size:11.5px">각성(+1각) 가능 중복 각인 (${engPlan.awakenableGroups.length}종)</strong>
                <div class="pc-eng-chips">
                  ${engPlan.awakenableGroups.map(g => `
                    <span class="pc-eng-chip is-awaken">
                      <strong>${esc(g.heroName)} · ${esc(g.uniqueName)}</strong>
                      <small>${esc(g.maxGradeName)} ×${g.count}</small>
                    </span>`).join('')}
                </div>
              </div>` : ''}

            ${engPlan.otherHeroGroups.length > 0 ? `
              <div class="pc-eng-others-wrap">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
                  <span style="font-size:11.5px;color:var(--ink-secondary)">
                    파티 외 캐릭터 보유 각인 <strong>${engPlan.otherHeroGroups.length}명</strong> (총 ${engPlan.otherHeroGroups.reduce((s, g) => s + g.items.length, 0)}개 · 창고/가방)
                  </span>
                  <button type="button" class="btn-xs" id="pc-eng-toggle-others" aria-expanded="${showOtherHeroEngravings}">
                    ${showOtherHeroEngravings ? '미출전 각인 접기' : '미출전 보유 각인 전체 보기'}
                  </button>
                </div>
                ${showOtherHeroEngravings ? `
                  <div class="pc-eng-others-grid">
                    ${engPlan.otherHeroGroups.map(g => `
                      <div class="pc-eng-other-card">
                        <div style="font-weight:700;font-size:11.5px;margin-bottom:3px">
                          ${esc(g.heroName)} <span style="font-weight:500;color:var(--ink-muted)">(${g.items.length}개${g.isOwnedHero ? '' : ' · 미보유'})</span>
                        </div>
                        <div class="pc-eng-chips">
                          ${g.items.map(u => `
                            <span class="pc-eng-chip">
                              <strong>${esc(u.uniqueName)}</strong>
                              <small>${esc(u.gradeName)}${u.awaken > 0 ? `+${u.awaken}각` : ''}</small>
                            </span>`).join('')}
                        </div>
                      </div>`).join('')}
                  </div>` : ''}
              </div>` : ''}
          </div>` : ''}
      </section>`;
  }

  function renderPartyArmorEnchantActionBadgeHtml(sa) {
    const act = sa?.action || 'keep';
    if (act === 'free_reselect') {
      return `<span class="wu-pill is-dps" title="구버전 방어구 최초 1회 무료 재선택">${esc(sa.actionLabel || '무료 재선택')}</span>`;
    }
    if (act === 'use_scroll') {
      return `<span class="wu-pill is-amp" title="보유 마법부여 스크롤 사용">${esc(sa.actionLabel || '스크롤 보유')}</span>`;
    }
    if (act === 'buy_scroll') {
      const tk = Number(sa.tokensNeeded ?? 50);
      return `<span class="wu-pill is-warn" title="토벌 증표 ${tk}개 구매 필요">${esc(sa.actionLabel || `증표 ${tk} 구매`)}</span>`;
    }
    if (act === 'cannot_enchant') {
      return `<span class="wu-pill is-neg" title="${esc(sa.note || '전설 4등급 이상만 마법부여 가능')}">${esc(sa.actionLabel || '불가')}</span>`;
    }
    return `<span class="wu-pill is-src">${esc(sa.actionLabel || '유지')}</span>`;
  }

  function computePartyArmorEnchantCached(members, isBoss, activeBossMeta) {
    if (!engine || typeof engine.optimizePartyArmorEnchant !== 'function' || !saveStore.parsed || !members.length) {
      return null;
    }
    const autoObj = (!isBoss && ui.equipDistObjective && ui.equipDistObjective !== 'dps') ? 'deme' : 'dps';
    const resolvedObj = armorEnchantObjectiveOverride || autoObj;
    const key = [
      isBoss ? 'wb' : 'rift',
      isBoss ? (activeBossMeta?.id || 'wb_vargon') : '',
      resolvedObj,
      members.join(','),
      saveStore.meta?.syncedAt || '',
      saveStore.parsed?.summary?.equippedCount ?? 0,
    ].join('|');
    if (armorEnchantCache.key === key && armorEnchantCache.result) {
      return { plan: armorEnchantCache.result, resolvedObj };
    }
    try {
      const plan = engine.optimizePartyArmorEnchant(saveStore.parsed, members, {
        mode: isBoss ? 'wb' : 'rift',
        objective: resolvedObj,
        bossId: activeBossMeta?.id || 'wb_vargon',
      });
      armorEnchantCache = { key, result: plan };
      return { plan, resolvedObj };
    } catch {
      return null;
    }
  }

  function renderPartyArmorEnchantPanelHtml(ctx, members, { isBoss, activeBossMeta }) {
    const computed = computePartyArmorEnchantCached(members, isBoss, activeBossMeta);
    const plan = computed?.plan;
    if (!plan || plan.status !== 'ready') return '';
    const resolvedObj = computed.resolvedObj;
    const isDeme = resolvedObj === 'deme';
    const isZero = armorEnchantPlanMode === 'zeroCost' && Boolean(plan.zeroCostSummary);

    if (armorEnchantHeroFilter !== 'all' && !members.includes(armorEnchantHeroFilter)) {
      armorEnchantHeroFilter = 'all';
    }

    const sum = plan.summary || {};
    const zSum = plan.zeroCostSummary || {};
    const activeDpsDelta = Number(isZero ? (zSum.partyDpsDeltaPct ?? 0) : (sum.partyDpsDeltaPct ?? 0));
    const activeGoldDelta = Number(isZero ? (zSum.partyGoldDeltaPct ?? 0) : (sum.partyGoldDeltaPct ?? 0));
    const activeChanges = Number(isZero ? (zSum.totalChanges ?? 0) : (sum.totalChanges ?? 0));
    const activeFree = Number(isZero ? (zSum.freeReselectUsed ?? 0) : (sum.freeReselectUsed ?? 0));
    const activeOwnedScrolls = Number(isZero ? (zSum.scrollsUsedFromOwned ?? 0) : (sum.scrollsUsedFromOwned ?? 0));
    const activeBuyScrolls = isZero ? 0 : Number(sum.scrollsToBuy ?? 0);
    const activeTokens = isZero ? 0 : Number(sum.totalTokensNeeded ?? 0);
    const activeTotalScrolls = isZero ? activeOwnedScrolls : Number(sum.totalScrollsNeeded ?? (activeOwnedScrolls + activeBuyScrolls));

    const activeMembers = Array.isArray(isZero ? zSum.members : plan.members)
      ? (isZero ? zSum.members : plan.members)
      : (Array.isArray(plan.members) ? plan.members : []);
    const activeActions = Array.isArray(isZero ? zSum.actions : plan.actions)
      ? (isZero ? zSum.actions : plan.actions)
      : [];
    const shoppingList = Array.isArray(plan.scrollShoppingList) ? plan.scrollShoppingList : [];
    const notes = Array.isArray(plan.notes) ? plan.notes : [];

    const allSlotRows = activeMembers.flatMap(m => (m.slotActions || []).map(sa => ({
      ...sa,
      heroId: m.heroId,
      heroName: m.heroName,
      isSupport: m.isSupport,
    })));
    const baseRows = armorEnchantTableScope === 'all' ? allSlotRows : activeActions;
    const filteredRows = baseRows.filter(r => {
      if (armorEnchantHeroFilter !== 'all' && r.heroId !== armorEnchantHeroFilter) return false;
      if (armorEnchantActionFilter === 'free' && r.action !== 'free_reselect') return false;
      if (armorEnchantActionFilter === 'scroll' && r.action !== 'use_scroll' && r.action !== 'buy_scroll') return false;
      return true;
    });

    const dpsCls = activeDpsDelta > 0.05 ? 'var(--accent-positive)' : (activeDpsDelta < -0.05 ? 'var(--accent-negative)' : 'var(--ink-secondary)');
    const goldCls = activeGoldDelta > 0.05 ? 'var(--accent-warning)' : (activeGoldDelta < -0.05 ? 'var(--accent-negative)' : 'var(--ink-secondary)');

    return `
      <style id="pc-armor-enchant-styles">
        .pc-ae-member-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
          padding: 10px 12px;
          border-top: 1px solid var(--border-subtle);
          border-bottom: 1px solid var(--border-subtle);
        }
        .pc-ae-member-grid.is-six {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
        @media (max-width: 900px) {
          .pc-ae-member-grid.is-six { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        }
        @media (max-width: 620px) {
          .pc-ae-member-grid,
          .pc-ae-member-grid.is-six { grid-template-columns: minmax(0, 1fr); }
        }
        .pc-ae-member-card {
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
        .pc-ae-member-card:hover {
          border-color: var(--border-strong);
          background: var(--bg-hover);
        }
        .pc-ae-member-card[aria-pressed="true"] {
          border-color: var(--accent-crystal);
          background: var(--accent-crystal-dim);
        }
        .pc-ae-cart-strip {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 6px;
          padding: 9px 12px;
          background: var(--bg-rail);
          border-top: 1px solid var(--border-subtle);
          font-size: 11.5px;
        }
        .pc-ae-cart-chip {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 3px 8px;
          border-radius: var(--radius-xs);
          border: 1px solid var(--border-hairline);
          background: var(--bg-canvas);
          color: var(--ink-primary);
          font-size: 11.5px;
        }
        .pc-ae-cart-chip.is-buy {
          border-color: rgba(251, 191, 36, 0.42);
        }
      </style>

      <section class="panel" id="pc-armor-enchant-panel" aria-label="파티 방어구 세트 및 마법부여 최적화">
        <div class="panel-head" style="flex-wrap:wrap;gap:8px">
          <h2>
            <span>파티 방어구 세트 · 마법부여 최적화 · ${isBoss ? `${esc(activeBossMeta?.name || '월드 보스')} 6인` : '대균열 4인'}</span>
            <span class="count-pill">변경 ${fmtInt(activeChanges)}부위 · 무료 ${fmtInt(activeFree)} · 스크롤 ${fmtInt(activeTotalScrolls)}장</span>
          </h2>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <div class="toolbar-group" role="group" aria-label="방어구 최적화 목표">
              <button type="button" class="seg-btn" data-pc-ae-obj="dps" aria-pressed="${!isDeme}">일반 화력 (DPS)</button>
              <button type="button" class="seg-btn" data-pc-ae-obj="deme" aria-pressed="${isDeme}">드메 파밍 (골드·약탈자)</button>
            </div>
            <div class="toolbar-group" role="group" aria-label="방어구 플랜 기준">
              <button type="button" class="seg-btn" data-pc-ae-plan="final" aria-pressed="${!isZero}">최종 목표 최적안</button>
              <button type="button" class="seg-btn" data-pc-ae-plan="zeroCost" aria-pressed="${isZero}">즉시 0증표 최적안</button>
            </div>
          </div>
        </div>

        <!-- Party Armor Enchant KPI Strip -->
        <div class="pc-dist-kpi-strip" aria-label="파티 방어구 마법부여 핵심 요약">
          <div class="pc-dist-kpi is-highlight">
            <span class="pc-dist-kpi-label">파티 예상 DPS 변화</span>
            <div class="pc-dist-kpi-val">
              <span style="color:${dpsCls}">${fmtSignedPct(activeDpsDelta, 2)}</span>
            </div>
            <span class="pc-dist-kpi-sub">봉화 파티 증폭 ${Number(sum.currentBeaconAmpPct ?? 0).toFixed(1)}% → <strong>${Number(sum.recommendedBeaconAmpPct ?? 0).toFixed(1)}%</strong> (상한 ${fmtInt(sum.beaconCapPct ?? 8)}%)</span>
          </div>

          <div class="pc-dist-kpi">
            <span class="pc-dist-kpi-label">파티 골드 보너스 (약탈자·탐욕의 눈)</span>
            <div class="pc-dist-kpi-val">
              <span style="color:${goldCls}">${activeGoldDelta >= 0 ? '+' : ''}${activeGoldDelta.toFixed(0)}%p</span>
            </div>
            <span class="pc-dist-kpi-sub">+${Number(sum.currentGoldBonusPct ?? 0).toFixed(0)}% → +${Number(sum.recommendedGoldBonusPct ?? 0).toFixed(0)}% · 약탈2셋 ${fmtInt(sum.raider2CountBefore ?? 0)}→${fmtInt(sum.raider2CountAfter ?? 0)}명</span>
          </div>

          <div class="pc-dist-kpi">
            <span class="pc-dist-kpi-label">마법부여 작업 · 스크롤</span>
            <div class="pc-dist-kpi-val">
              <span>${fmtInt(activeTotalScrolls)}장 필요</span>
              <span style="font-size:12px;color:var(--accent-positive)">무료 ${fmtInt(activeFree)}회</span>
            </div>
            <span class="pc-dist-kpi-sub">보유 스크롤 ${fmtInt(activeOwnedScrolls)}장 사용 · 추가 구매 ${fmtInt(activeBuyScrolls)}장</span>
          </div>

          <div class="pc-dist-kpi">
            <span class="pc-dist-kpi-label">필요 토벌 증표 vs 보유</span>
            <div class="pc-dist-kpi-val">
              <span style="color:${isZero || sum.affordableNow ? 'var(--accent-positive)' : 'var(--accent-warning)'}">${fmtInt(activeTokens)}</span>
              <span style="font-size:12px;color:var(--ink-secondary)">/ 보유 ${fmtInt(sum.ownedRaidTokens ?? 0)}</span>
            </div>
            <span class="pc-dist-kpi-sub">
              ${isZero
                ? '0증표 즉시 적용 (무료 재선택 + 보유 스크롤)'
                : (sum.affordableNow ? '보유 증표로 즉시 완성 가능' : `증표 ${fmtInt(sum.tokensShortfall ?? 0)}개 부족`)}
            </span>
          </div>
        </div>

        ${notes.length ? `
          <div class="panel-note">
            <span>${notes.map(n => esc(n)).join(' · ')}</span>
          </div>` : ''}

        <!-- Scroll Shopping Cart by Family -->
        <div class="pc-ae-cart-strip" aria-label="계열별 마법부여 스크롤 장바구니">
          <strong style="color:var(--ink-secondary)">계열별 스크롤 장바구니:</strong>
          ${shoppingList.length ? shoppingList.map(sc => `
            <span class="pc-ae-cart-chip ${sc.toBuy > 0 ? 'is-buy' : ''}" title="${esc(sc.scrollName || `${sc.familyName} 마법부여 스크롤`)}">
              <strong>${esc(sc.familyName)}</strong>
              <span class="num">필요 ${fmtInt(sc.needed)}</span>
              <span class="num" style="color:var(--ink-secondary)">보유 ${fmtInt(sc.owned)}</span>
              ${sc.freeReselectCount > 0 ? `<span class="num" style="color:var(--accent-positive)">무료 ${fmtInt(sc.freeReselectCount)}</span>` : ''}
              ${sc.toBuy > 0
                ? `<span class="num" style="color:var(--accent-warning);font-weight:700">구매 ${fmtInt(sc.toBuy)}장 (${fmtInt(sc.tokensNeeded)}증표)</span>`
                : `<span style="color:var(--accent-positive)">충족</span>`}
            </span>`).join('')
            : `<span style="color:var(--ink-muted)">추가 스크롤 필요 없음 (현재 구성 유지 또는 무료 재선택만으로 완료)</span>`}
        </div>

        <!-- Per-Member Recommended Set Summary Cards -->
        <div class="pc-ae-member-grid ${activeMembers.length > 4 ? 'is-six' : ''}" aria-label="파티원별 방어구 세트 추천 요약">
          ${activeMembers.map(m => {
            const h = ctx.heroesById.get(m.heroId) || { id: m.heroId, name: m.heroName, aspect: m.aspect, partyRole: m.role };
            const isSelected = armorEnchantHeroFilter === m.heroId;
            const pVal = Number(m.partyContributionDeltaPct ?? 0);
            const sVal = Number(m.personalDpsDeltaPct ?? 0);
            const gVal = Number(m.goldDeltaPct ?? 0);
            const dCls = (m.isSupport ? pVal : sVal) > 0.05 ? 'var(--accent-positive)' : 'var(--ink-secondary)';
            return `
              <button type="button" class="pc-ae-member-card" data-pc-ae-hero="${esc(m.heroId)}" aria-pressed="${isSelected}" title="클릭 시 하단 작업표를 ${esc(h.name)} 부위만 필터링">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                  <div style="display:flex;align-items:center;gap:6px;min-width:0">
                    ${avatarHtml(h, 'xs')}
                    <strong style="font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(h.name)}</strong>
                    ${rolePill(h.partyRole)}
                  </div>
                  <span class="num" style="font-size:12px;font-weight:800;color:${dCls};white-space:nowrap">
                    ${m.isSupport ? `파티 ${fmtSignedPct(pVal, 1)}` : `개인 ${fmtSignedPct(sVal, 1)}`}
                  </span>
                </div>
                <div style="font-size:12px;line-height:1.4">
                  <span style="color:var(--ink-secondary)">${esc(m.currentSummary || '미활성')}</span>
                  <span style="color:var(--accent-crystal);font-weight:700"> → </span>
                  <strong style="color:var(--ink-primary)">${esc(m.recommendedSummary || '유지')}</strong>
                </div>
                <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;font-size:11px;color:var(--ink-muted)">
                  <span>변경 ${fmtInt(m.changesCount ?? 0)}부위</span>
                  ${Number(m.freeReselectUsed ?? 0) > 0 ? `<span style="color:var(--accent-positive)">무료 ${fmtInt(m.freeReselectUsed)}</span>` : ''}
                  ${Number(m.scrollsNeeded ?? 0) > 0 ? `<span style="color:var(--accent-warning)">스크롤 ${fmtInt(m.scrollsNeeded)}</span>` : ''}
                  ${Math.abs(gVal) >= 0.1 ? `<span class="num" style="color:var(--accent-warning)">골드 ${gVal > 0 ? '+' : ''}${gVal.toFixed(0)}%p</span>` : ''}
                </div>
                ${m.reason ? `<div style="font-size:10.5px;color:var(--ink-muted);line-height:1.35">${esc(m.reason)}</div>` : ''}
              </button>`;
          }).join('')}
        </div>

        <!-- Filterable Slot-by-Slot Enchant Action Table -->
        <div class="pc-dist-subbar">
          <div class="toolbar-group" role="group" aria-label="작업표 표시 범위">
            <button type="button" class="seg-btn" data-pc-ae-scope="changes" aria-pressed="${armorEnchantTableScope !== 'all'}">변경 부위만 (${activeActions.length}건)</button>
            <button type="button" class="seg-btn" data-pc-ae-scope="all" aria-pressed="${armorEnchantTableScope === 'all'}">전원 5부위 전체표 (${allSlotRows.length}건)</button>
          </div>

          <div class="toolbar-group" role="group" aria-label="작업 구분 필터">
            <button type="button" class="seg-btn" data-pc-ae-act="all" aria-pressed="${armorEnchantActionFilter === 'all'}">전체 작업</button>
            <button type="button" class="seg-btn" data-pc-ae-act="free" aria-pressed="${armorEnchantActionFilter === 'free'}">무료 재선택</button>
            <button type="button" class="seg-btn" data-pc-ae-act="scroll" aria-pressed="${armorEnchantActionFilter === 'scroll'}">스크롤 필요</button>
          </div>

          <div class="toolbar-group" role="group" aria-label="대상 파티원 필터" style="margin-left:auto">
            <button type="button" class="seg-btn" data-pc-ae-hero="all" aria-pressed="${armorEnchantHeroFilter === 'all'}">전체</button>
            ${activeMembers.map(m => `
              <button type="button" class="seg-btn" data-pc-ae-hero="${esc(m.heroId)}" aria-pressed="${armorEnchantHeroFilter === m.heroId}">${esc(m.heroName)}</button>
            `).join('')}
          </div>
        </div>

        <div class="table-scroll">
          ${filteredRows.length ? `
            <table class="data-grid responsive-cards" aria-label="파티 방어구 마법부여 작업표">
              <thead>
                <tr>
                  <th scope="col">대상 파티원</th>
                  <th scope="col">부위</th>
                  <th scope="col">장비명 (등급)</th>
                  <th scope="col">현재 계열·고유 → 추천 계열·고유</th>
                  <th scope="col">무료 재선택 / 스크롤</th>
                  <th scope="col">비고 · 효과</th>
                </tr>
              </thead>
              <tbody>
                ${filteredRows.map(r => {
                  const h = ctx.heroesById.get(r.heroId) || { id: r.heroId, name: r.heroName };
                  const fromTxt = r.fromUniqueName
                    ? `${r.fromUniqueName}${r.fromFamilyName ? ` (${r.fromFamilyName})` : ''}`
                    : (r.fromFamilyName || '없음');
                  const toTxt = r.toUniqueName
                    ? `${r.toUniqueName}${r.toFamilyName ? ` (${r.toFamilyName})` : ''}`
                    : (r.toFamilyName || '유지');
                  const isChange = r.action !== 'keep' && r.action !== 'cannot_enchant';
                  return `
                    <tr style="${isChange ? 'background:rgba(56,189,248,0.04)' : ''}">
                      <td data-label="대상 파티원" style="white-space:nowrap">
                        <div style="display:flex;align-items:center;gap:6px">
                          ${avatarHtml(h, 'xs')}
                          <strong>${esc(r.heroName || h.name)}</strong>
                        </div>
                      </td>
                      <td data-label="부위" style="white-space:nowrap"><span class="code-id" style="white-space:nowrap">${esc(r.slotName)}</span></td>
                      <td data-label="장비명" style="white-space:nowrap">
                        ${r.equipped
                          ? `<strong>${esc(r.itemName || r.slotName)}</strong> <span class="code-id" style="white-space:nowrap">${esc(r.gradeName || `${r.grade}등급`)}</span>`
                          : `<span style="color:var(--ink-muted)">미장착</span>`}
                      </td>
                      <td class="card-span-2" data-label="현재 → 추천" title="${esc(r.toUniqueDesc || '')}">
                        <span style="color:var(--ink-secondary)">${esc(fromTxt)}</span>
                        ${isChange ? ` <span style="color:var(--accent-crystal);font-weight:700">→</span> <strong style="color:var(--ink-primary)">${esc(toTxt)}</strong>` : ''}
                      </td>
                      <td data-label="작업 구분" style="white-space:nowrap">${renderPartyArmorEnchantActionBadgeHtml(r)}</td>
                      <td class="card-span-2" data-label="비고" style="font-size:11.5px;color:var(--ink-secondary)">
                        ${esc(r.toUniqueDesc || r.note || '—')}
                      </td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>` : `
            <div class="empty-box" style="padding:20px">
              <strong>선택한 조건에 해당하는 마법부여 변경 항목이 없습니다</strong>
              <p style="font-size:12px">상단에서 <strong>[전원 5부위 전체표]</strong> 또는 다른 작업 필터를 선택해 전체 장착 현황을 확인할 수 있습니다.</p>
            </div>`}
        </div>
      </section>`;
  }

  function bindEvents(riftEval, bossEvalBundle, members, equipDist, mythicGrowth) {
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

    main.querySelectorAll('[data-dist-objective]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextObj = btn.dataset.distObjective;
        ui.equipDistObjective = ['dps', 'lootBoth', 'dropMax', 'goldMax'].includes(nextObj) ? nextObj : 'dps';
        armorEnchantObjectiveOverride = null;
        render();
      });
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

    const exitMythicPreview = () => {
      if (ui.mythicPreview?.prevMembers) {
        if (ui.mythicPreview.mode === 'boss') ui.bossMembers = [...ui.mythicPreview.prevMembers];
        else ui.riftMembers = [...ui.mythicPreview.prevMembers];
      }
      ui.mythicPreview = null;
      render();
    };
    main.querySelector('#pc-mythic-preview-off')?.addEventListener('click', exitMythicPreview);

    main.querySelectorAll('[data-mythic-preview]').forEach(btn => {
      btn.addEventListener('click', () => {
        const hid = btn.dataset.mythicPreview;
        const isBossNow = ui.mode === 'boss';
        if (ui.mythicPreview?.heroId === hid && ui.mythicPreview?.mode === (isBossNow ? 'boss' : 'rift')) {
          exitMythicPreview();
          return;
        }
        const cand = (mythicGrowth?.candidates || []).find(c => c.heroId === hid);
        const sec = isBossNow ? cand?.boss : cand?.rift;
        if (!cand || !sec?.projectedOverride) return;
        const prevMembers = (ui.mythicPreview?.mode === (isBossNow ? 'boss' : 'rift') && Array.isArray(ui.mythicPreview.prevMembers))
          ? [...ui.mythicPreview.prevMembers]
          : [...(isBossNow ? ui.bossMembers : ui.riftMembers)];
        const nextMembers = Array.isArray(sec.previewMembers) && sec.previewMembers.length
          ? [...sec.previewMembers]
          : prevMembers;
        if (isBossNow) ui.bossMembers = nextMembers.slice(0, 6);
        else ui.riftMembers = nextMembers.slice(0, 4);
        ui.equipDistPreview = false;
        ui.projectLowLevelOwned = false;
        const swapDesc = sec.bestSwap?.replacedName
          ? `${sec.bestSwap.replacedName} 교체 → ${cand.heroName} 동급 Lv.${cand.targetLevel}${cand.targetTrLevel > 0 ? `·초월 ${cand.targetTrLevel}` : ''} + 보유 전무 +15·재련 반영`
          : `현재 편성에서 ${cand.heroName} 동급 Lv.${cand.targetLevel}${cand.targetTrLevel > 0 ? `·초월 ${cand.targetTrLevel}` : ''} + 보유 전무 +15·재련 반영`;
        ui.mythicPreview = {
          heroId: hid,
          heroName: cand.heroName,
          mode: isBossNow ? 'boss' : 'rift',
          prevMembers,
          override: sec.projectedOverride,
          label: swapDesc,
        };
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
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

    // Item hover tooltip (party equipment distribution plan & 6-slot matrix)
    main.querySelectorAll('[data-item-tip]').forEach(el => {
      const key = el.dataset.itemTip;
      el.addEventListener('mouseenter', ev => showItemTooltip(key, ev, el));
      el.addEventListener('mousemove', ev => {
        const tip = document.getElementById('pc-item-tooltip');
        if (tip && !tip.hidden) positionItemTooltip(tip, ev.clientX, ev.clientY, el);
      });
      el.addEventListener('mouseleave', () => {
        if (activeTipTrigger === el) hideItemTooltip();
      });
      el.addEventListener('focusin', ev => showItemTooltip(key, ev, el));
      el.addEventListener('focusout', () => {
        if (activeTipTrigger === el) hideItemTooltip();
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
      ui.mythicPreview = null;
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
        if (ui.mythicPreview?.prevMembers) {
          if (ui.mythicPreview.mode === 'boss') ui.bossMembers = [...ui.mythicPreview.prevMembers];
          else ui.riftMembers = [...ui.mythicPreview.prevMembers];
          ui.mythicPreview = null;
        }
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
        title: `${targetBossName} 표준 ${ctx.heroes.length}명 추천 6인 적용`,
        detail: raidStdEv
          ? `세이브 레이드 6인 대비 ${fmtDps(raidStdEv.effectivePartyDps)} → ${fmtDps(optStd.dps)} (${fmtSignedPct(deltaPct, 1)}) · 여유 ${fmtStep(raidStdEv.comfortCutStep)}→${fmtStep(optStd.comfortCutStep)} · 최소 ${fmtStep(raidStdEv.minCutStep)}→${fmtStep(optStd.minCutStep)}`
          : `${targetBossName} 약점(1.3×) 기준 최고 화력 6인 (${fmtDps(optStd.dps)} · 여유 ${fmtStep(optStd.comfortCutStep)} / 최소 ${fmtStep(optStd.minCutStep)})`,
        targetBossId,
      };
    };

    main.querySelectorAll('[data-pc-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.mythicPreview = null;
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

    main.querySelectorAll('[data-pc-skill-alt]').forEach(btn => {
      btn.addEventListener('click', () => {
        const hid = btn.dataset.pcSkillAlt;
        if (!hid) return;
        if (expandedSkillAlts.has(hid)) expandedSkillAlts.delete(hid);
        else expandedSkillAlts.add(hid);
        render();
      });
    });

    main.querySelector('#pc-eng-toggle-others')?.addEventListener('click', () => {
      showOtherHeroEngravings = !showOtherHeroEngravings;
      render();
    });

    main.querySelectorAll('[data-pc-ae-obj]').forEach(btn => {
      btn.addEventListener('click', () => {
        armorEnchantObjectiveOverride = btn.dataset.pcAeObj === 'deme' ? 'deme' : 'dps';
        render();
      });
    });

    main.querySelectorAll('[data-pc-ae-plan]').forEach(btn => {
      btn.addEventListener('click', () => {
        armorEnchantPlanMode = btn.dataset.pcAePlan === 'zeroCost' ? 'zeroCost' : 'final';
        render();
      });
    });

    main.querySelectorAll('[data-pc-ae-scope]').forEach(btn => {
      btn.addEventListener('click', () => {
        armorEnchantTableScope = btn.dataset.pcAeScope === 'all' ? 'all' : 'changes';
        render();
      });
    });

    main.querySelectorAll('[data-pc-ae-act]').forEach(btn => {
      btn.addEventListener('click', () => {
        armorEnchantActionFilter = btn.dataset.pcAeAct || 'all';
        render();
      });
    });

    main.querySelectorAll('[data-pc-ae-hero]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextHero = btn.dataset.pcAeHero || 'all';
        armorEnchantHeroFilter = (nextHero !== 'all' && armorEnchantHeroFilter === nextHero && btn.classList.contains('pc-ae-member-card'))
          ? 'all'
          : nextHero;
        render();
      });
    });
  }

  render();
  const unsub = saveStore.subscribe(() => {
    equipDistCache = { key: '', result: null };
    armorEnchantCache = { key: '', result: null };
    ui.riftInitialized = false;
    ui.bossInitialized = false;
    render();
  });
  return () => {
    destroyed = true;
    hideItemTooltip();
    window.removeEventListener('scroll', onWindowScrollOrKey, true);
    window.removeEventListener('keydown', onWindowScrollOrKey);
    unsub();
  };
}
