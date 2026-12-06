/**
 * Voxel.GG v2 — Rift Bosses (12), World Bosses (5), Aspect Chart & Entry Conditions
 */

import { ASPECT_LABELS, esc, aspectTag } from '../format.js';

const ASPECT_BY_NAME = Object.fromEntries(Object.entries(ASPECT_LABELS).map(([k, v]) => [v, k]));

function aspectChipsFromText(text) {
  if (!text) return '—';
  return String(text).split(/[·,\s/]+/).filter(Boolean).map(tok => {
    const id = ASPECT_BY_NAME[tok] || tok;
    return ASPECT_LABELS[id] ? aspectTag(id) : `<span class="code-id">${esc(tok)}</span>`;
  }).join(' ');
}

export function renderMatchupsView(main, ctx) {
  const c = ctx.catalog;
  const wb = c.entry?.worldBoss || {};
  const wbNames = wb.steps?.NAMES || {};
  const allout = c.entry?.allout || {};
  const mult = c.mult || { weak: 1.5, strong: 0.7, neutral: 1.0 };

  main.innerHTML = `
    <section class="telemetry-strip">
      <div class="telemetry-head">
        <h1 tabindex="-1">보스 상성 · 입장 조건</h1>
        <span class="meta-pill">균열 보스 <strong>${(c.matchups || []).length}종</strong> · 월드 보스 <strong>${Object.keys(wbNames).length}종</strong></span>
      </div>
      <div class="telemetry-meta">
        <span class="meta-pill status-live">약점 <strong>${esc(mult.weak)}배</strong></span>
        <span class="meta-pill">중립 <strong>${esc(mult.neutral)}배</strong></span>
        <span class="meta-pill status-pending">강점 <strong>${esc(mult.strong)}배</strong></span>
      </div>
    </section>

    <div class="view-body">
      <section class="matchup-banner">
        <div style="display:flex;flex-direction:column;gap:8px">
          <h2 style="font-size:16px">5대 특성 상성 규칙</h2>
          <p style="color:var(--ink-secondary);font-size:13px">
            보스 약점에 일치하면 <strong style="color:var(--accent-positive)">${esc(mult.weak)}배</strong>,
            강점에 일치하면 <strong style="color:var(--accent-negative)">${esc(mult.strong)}배</strong>,
            중립은 <strong>${esc(mult.neutral)}배</strong> 피해가 적용됩니다.
            일부 대균열 입장 조건에서는 고정 상성 외 추가 강점이 지정됩니다.
          </p>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">
            ${Object.keys(ASPECT_LABELS).map(id => aspectTag(id)).join('')}
          </div>
          ${c.entry?.rift?.requiredClear ? `
            <p style="font-size:12px;color:var(--ink-muted)">
              균열 입장 조건: ${esc(c.entry.rift.requiredClear.difficulty)} ${esc(c.entry.rift.requiredClear.stage)}스테이지 클리어
            </p>` : ''}
        </div>
        <figure class="matchup-diagram">
          <a href="./assets/상성도.png" target="_blank" rel="noopener" title="상성도 원본 크게 보기">
            <img src="./assets/상성도.png" alt="5대 특성 상성도 (약점에서 강점으로 향하는 관계)">
          </a>
        </figure>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>균열 보스 고정 상성 (${(c.matchups || []).length}종)</h2></div>
        <div class="table-scroll">
          <table class="data-grid responsive-cards">
            <thead><tr><th>균열 보스</th><th>고정 약점 (${esc(mult.weak)}배)</th><th>고정 강점 (${esc(mult.strong)}배)</th><th>ID</th></tr></thead>
            <tbody>
              ${(c.matchups || []).map(m => `
                <tr>
                  <td data-label="균열 보스"><strong>${esc(m.name)}</strong></td>
                  <td data-label="고정 약점">${aspectChipsFromText(m.weak)}</td>
                  <td data-label="고정 강점">${aspectChipsFromText(m.strong)}</td>
                  <td data-label="ID"><span class="code-id">${esc(m.id)}</span></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>월드 보스 본체 상성 (${Object.keys(wbNames).length}종)</h2></div>
        <div class="panel-note">
          <span>입장: 캐릭터 ${esc(wb.requiredOwned ?? 4)}명 보유 · ${esc(wb.requiredClear?.difficulty || '')} ${esc(wb.requiredClear?.stage || '')}스테이지 클리어 · 제한 ${esc(c.worldBossTimeSeconds ?? 600)}초 (티어 평가는 중립 1.00배 180초)</span>
        </div>
        <div class="table-scroll">
          <table class="data-grid responsive-cards">
            <thead><tr><th>월드 보스</th><th>본체 특성</th><th>본체 약점</th><th>본체 강점</th><th>콘텐츠 ID</th></tr></thead>
            <tbody>
              ${Object.entries(wbNames).map(([id, name]) => {
                const m = c.worldMatchups?.[id] || {};
                return `
                  <tr>
                    <td data-label="월드 보스"><strong>${esc(name)}</strong></td>
                    <td data-label="본체 특성">${aspectTag(m.own)}</td>
                    <td data-label="본체 약점">${(m.weak || []).map(x => aspectTag(x)).join(' ')}</td>
                    <td data-label="본체 강점">${(m.strong || []).map(x => aspectTag(x)).join(' ')}</td>
                    <td data-label="ID"><span class="code-id">${esc(id)}</span></td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </section>

      ${allout.requiredOwned ? `
        <section class="panel">
          <div class="panel-head"><h2>총력전 입장 조건</h2></div>
          <div style="padding:12px 14px;font-size:13px;color:var(--ink-secondary)">
            캐릭터 <strong>${esc(allout.requiredOwned)}명</strong> 보유 · ${esc(allout.requiredClear?.difficulty)} ${esc(allout.requiredClear?.stage)}스테이지 클리어.
            파티 <strong>${esc(allout.parties)}개</strong>를 각 ${esc(allout.partySizeMin)}~${esc(allout.partySizeMax)}명으로 편성(중복 불가) · 일일 클리어 한도 ${esc(allout.dailyClearLimit)}회.
          </div>
        </section>` : ''}
    </div>`;
}
