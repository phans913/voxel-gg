/**
 * Voxel.GG v2 — Formatting & Domain Visual Helpers
 * Enforces project numeric contracts:
 * - DPS: comma-separated integer for display (raw precision preserved for sorting/tiers)
 * - Percentages (amp, share, sustain, clearRate): preserve % unit and sign for amp
 * - Time: seconds (초)
 * - Null/missing values: em-dash (—) with explicit reason
 */

export const ASPECT_LABELS = {
  strife: '투쟁',
  nature: '자연',
  element: '원소',
  holy: '신성',
  psionic: '이능',
};

export const ROLE_LABELS = {
  dps: '딜러',
  healer: '보조',
  tank: '탱커',
  interrupter: '차단',
};

export const SLOT_LABELS = {
  weapon: '무기',
  helmet: '투구',
  armor: '갑옷',
  gloves: '장갑',
  boots: '신발',
  accessory: '장신구',
};

export const ENGRAVING_SLOT_LABELS = {
  body: '본체',
  seal1: '각인 1',
  seal2: '각인 2',
};

export function fmtEngravingSlot(slot) {
  return ENGRAVING_SLOT_LABELS[slot] || slot || '각인';
}

export const STAT_LABELS = {
  base_hp: ['기본 HP', ''],
  base_mp: ['기본 MP', ''],
  base_phys_atk: ['물리 공격력', ''],
  base_mag_atk: ['마법 공격력', ''],
  base_defense: ['방어력', ''],
  base_mres: ['마법 저항', ''],
  base_crit_chance: ['치명타 확률', '%', 100],
  base_crit_mult: ['치명타 배율', '%', 100],
  base_move_speed: ['이동 속도', ''],
  base_atk_speed: ['기본 공속', '회/초'],
  mp_regen: ['MP 회복', '/초'],
  hp_regen: ['HP 회복', '/초'],
  base_dmg_red_cap: ['피해감소 상한', '%', 100],
  blood_mage: ['혈마법사(MP→HP)', 'bool'],
  manaless: ['마나 미사용', 'bool'],
  fury: ['분노 자원', 'bool'],
  cdr_to_mag: ['쿨감→마공 전환', 'bool'],
  spend_heal: ['자원소모 회복', 'bool'],
};

const intFmt = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const dec1Fmt = new Intl.NumberFormat('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const dec2Fmt = new Intl.NumberFormat('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rawFmt = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 6 });

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]);
}

export function fmtDps(val) {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  return intFmt.format(Math.round(Number(val)));
}

export function fmtInt(val) {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  return intFmt.format(Math.round(Number(val)));
}

export function fmtPct(val, digits = 1) {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  return (digits === 2 ? dec2Fmt : dec1Fmt).format(n) + '%';
}

export function fmtSignedPct(val, digits = 2) {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  if (Object.is(n, -0) || n === 0) return '0.0%';
  const prefix = n > 0 ? '+' : '';
  return prefix + (digits === 1 ? dec1Fmt : dec2Fmt).format(n) + '%';
}

export function fmtSec(val) {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  return dec1Fmt.format(Number(val)) + '초';
}

export function fmtMinSec(val) {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  const total = Math.max(0, Number(val));
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  if (m <= 0) return `${dec1Fmt.format(s)}초`;
  return `${m}분 ${Math.round(s)}초`;
}

export function fmtMult(val, digits = 2) {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  if (n >= 1000) return `${intFmt.format(Math.round(n))}×`;
  return (digits === 1 ? dec1Fmt : dec2Fmt).format(n) + '×';
}

export function fmtScore(val) {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  return dec2Fmt.format(Number(val));
}

export function fmtCount(val) {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  return Number.isInteger(n) ? `${intFmt.format(n)}회` : `${dec2Fmt.format(n)}회`;
}

export function fmtRaw(val) {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  return rawFmt.format(Number(val));
}

export function tierBadge(tier, label = '') {
  if (!tier) {
    return `<span class="tier-badge tier-D" title="${esc(label || '등급 미판정')}">—</span>`;
  }
  const letter = String(tier).trim()[0]?.toUpperCase() || 'D';
  const cls = /^[SABCD]$/.test(letter) ? `tier-${letter}` : 'tier-D';
  const aria = label ? ` aria-label="${esc(label)} ${esc(tier)}등급"` : '';
  return `<span class="tier-badge ${cls}"${aria}>${esc(tier)}</span>`;
}

export function aspectTag(aspectId) {
  const label = ASPECT_LABELS[aspectId] || aspectId || '—';
  return `<span class="aspect-tag" data-aspect="${esc(aspectId)}"><span class="aspect-dot" style="background:currentColor" aria-hidden="true"></span>${esc(label)}</span>`;
}

export function rolePill(roleId) {
  const label = ROLE_LABELS[roleId] || roleId;
  return `<span class="role-pill role-${esc(roleId)}">${esc(label)}</span>`;
}

export function avatarHtml(hero, size = '') {
  const cls = size ? `avatar ${size}` : 'avatar';
  const initial = hero?.name ? hero.name[0] : '?';
  const aspect = hero?.aspect ? ` data-aspect="${esc(hero.aspect)}"` : '';
  const img = hero?.portrait
    ? `<img src="${esc(hero.portrait)}" alt="" loading="lazy" onerror="this.remove()">`
    : '';
  return `<span class="${cls}"${aspect} aria-hidden="true">${esc(initial)}${img}</span>`;
}

export function skillIconHtml(skillId, label = '', size = '', iconMap = null) {
  const cls = size ? `skill-icon ${size}` : 'skill-icon';
  const url = iconMap?.[skillId];
  if (url) {
    return `<img class="${cls}" src="${esc(url)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'${cls}',textContent:'${esc((label || skillId || 'S').slice(0, 2))}'}))">`;
  }
  const mono = (label || skillId || 'SK').replace(/[^가-힣A-Za-z0-9]/g, '').slice(0, 2) || 'SK';
  return `<span class="${cls}" aria-hidden="true">${esc(mono)}</span>`;
}

export function coaxialBarHtml(pct, rightText, tone = '') {
  const safe = Number.isFinite(Number(pct)) ? Math.max(0, Math.min(100, Number(pct))) : 0;
  const fillCls = tone ? `coaxial-fill ${tone}` : 'coaxial-fill';
  return `
    <div class="coaxial-bar">
      <div class="coaxial-track" role="progressbar" aria-valuenow="${safe.toFixed(1)}" aria-valuemin="0" aria-valuemax="100">
        <div class="${fillCls}" style="width:${safe.toFixed(1)}%"></div>
      </div>
      <span class="metric-val">${esc(rightText)}</span>
    </div>`;
}

export function shortBuildId(id) {
  if (!id) return '—';
  const s = String(id);
  return s.length > 10 ? s.slice(0, 8) : s;
}

export function formatBranchCode(branch, skillObj = null) {
  if (!branch || branch === '0' || branch === 'none') return '무분기';
  const vars = skillObj?.variants || skillObj?.branchOptions || [];
  if (Array.isArray(branch)) {
    return branch.length ? branch.join(' + ') : '무분기';
  }
  const code = String(branch).toUpperCase();
  if (code === 'A' && vars[0]?.name) return `A · ${vars[0].name}`;
  if (code === 'B' && vars[1]?.name) return `B · ${vars[1].name}`;
  if (code === 'AB' && vars[0]?.name && vars[1]?.name) return `AB · ${vars[0].name} + ${vars[1].name}`;
  return String(branch);
}

export function compareNumbers(a, b, dir = 'desc') {
  const aValid = a != null && Number.isFinite(Number(a));
  const bValid = b != null && Number.isFinite(Number(b));
  if (!aValid && !bValid) return 0;
  if (!aValid) return 1;
  if (!bValid) return -1;
  const diff = Number(a) - Number(b);
  return dir === 'asc' ? diff : -diff;
}

export function engravingModeLabel(mode, compact = false) {
  if (mode === 1) return compact ? '각인 1개 (본체)' : '각인 1개 (본체 단독)';
  return compact ? '각인 3개' : '각인 3개';
}

export function engravingModePillHtml(mode) {
  const is1 = mode === 1;
  return `<span class="meta-pill engraving-pill ${is1 ? 'mode-1' : 'mode-3'}" data-engraving-badge="${is1 ? '1' : '3'}">${is1 ? '각인 1개 (본체 단독)' : '각인 3개'}</span>`;
}

export function engravingSwitcherHtml(mode) {
  const is1 = mode === 1;
  return `
    <div class="toolbar-group engraving-switch" role="group" aria-label="각인 기준 전환">
      <button type="button" class="seg-btn eng-btn" data-engraving-mode="3" aria-pressed="${!is1}">각인 3개 <span class="eng-sub">(풀세팅)</span></button>
      <button type="button" class="seg-btn eng-btn" data-engraving-mode="1" aria-pressed="${is1}">각인 1개 <span class="eng-sub">(본체)</span></button>
    </div>`;
}
