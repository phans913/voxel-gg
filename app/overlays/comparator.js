/**
 * Voxel.GG v2 — Side-by-Side Hero & Build Comparator Modal (Up to 3 targets)
 */

import {
  esc, avatarHtml, aspectTag, rolePill, tierBadge,
  fmtDps, fmtPct, fmtSignedPct, fmtCount, fmtScore,
  engravingModePillHtml, engravingSwitcherHtml,
} from '../format.js';
import { store } from '../state.js';

export function openComparator(ctx, nav = null) {
  const root = document.getElementById('overlay-root');
  store.comparatorOpen = true;

  function close() {
    store.comparatorOpen = false;
    root.innerHTML = '';
  }

  function render() {
    const is1Eng = ctx.engravingMode === 1;
    const selected = store.compareIds
      .map(id => ctx.heroesById.get(id))
      .filter(Boolean);

    const baseHero = selected[0] || null;
    const baseRiftDps = baseHero?.rift?.dps?.value ?? null;
    const baseBossDps = baseHero?.worldBoss?.bestSoloDps ?? null;

    function deltaTag(val, base) {
      if (val == null || base == null || base === 0 || val === base) return '';
      const pct = ((val - base) / Math.abs(base)) * 100;
      const cls = pct > 0 ? 'positive' : 'negative';
      return ` <span class="metric-val ${cls}" style="font-size:11px">(${fmtSignedPct(pct, 1)})</span>`;
    }

    const addOptions = ctx.heroes
      .filter(h => !store.compareIds.includes(h.id))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
      .map(h => `<option value="${esc(h.id)}">${esc(h.name)} (${h.partyRole === 'healer' ? '보조' : '딜러'})</option>`)
      .join('');

    root.innerHTML = `
      <div class="overlay-backdrop" id="compare-backdrop" role="dialog" aria-modal="true" aria-label="캐릭터·빌드 비교기">
        <div class="modal-card">
          <div class="inspector-header" style="flex-wrap:wrap">
            <span class="inspector-title">원클릭 비교기 ${engravingModePillHtml(ctx.engravingMode)} <span class="count-pill">${selected.length} / 3</span></span>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              ${engravingSwitcherHtml(ctx.engravingMode)}
              ${selected.length < 3 ? `<select id="compare-add-select" class="filter-select" aria-label="비교 대상 추가"><option value="">+ 캐릭터 추가</option>${addOptions}</select>` : ''}
              ${selected.length ? `<button type="button" class="btn-xs" id="compare-clear">전체 비우기</button>` : ''}
              <button type="button" class="btn-xs" id="compare-close">닫기</button>
            </div>
          </div>

          ${selected.length ? `
            <div class="compare-grid">
              ${selected.map((h, idx) => {
                const r = h.rift;
                const w = h.worldBoss;
                const s = h.baseStats || {};
                const skillsMap = new Map((h.skills || []).map(x => [x.id, x.name]));
                const repSkills = (r?.repSkills || []).map(id => skillsMap.get(id) || id);
                const repEngravings = (r?.repEngravings || []).map(e => e.name || e.id);
                return `
                  <div class="compare-col">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                      <a class="hero-link" href="${esc(nav ? nav.link('캐릭터', h.id) : `#캐릭터/${h.id}`)}" data-close-modal="1">
                        ${avatarHtml(h, 'md')}
                        <span>
                          <strong>${esc(h.name)}</strong><br>
                          <span style="display:inline-flex;gap:4px;margin-top:2px">${rolePill(h.partyRole)}${aspectTag(h.aspect)}</span>
                        </span>
                      </a>
                      <button type="button" class="btn-xs" data-remove-compare="${esc(h.id)}" aria-label="${esc(h.name)} 제거">제거</button>
                    </div>

                    <div class="insp-section">
                      <h3>균열 성적 ${idx === 0 ? '<span class="code-id">기준</span>' : ''}</h3>
                      <dl class="kv-list">
                        <dt>등급 · 점수</dt><dd>${tierBadge(r?.tier)} ${fmtScore(r?.voxelScore)}</dd>
                        <dt>상위100 출전</dt><dd>${r ? `${fmtCount(r.top100Count)} (${fmtPct(r.top100RatePct)})` : '—'}</dd>
                        <dt>본인 DPS</dt><dd>${fmtDps(r?.dps?.value)}${idx > 0 ? deltaTag(r?.dps?.value, baseRiftDps) : ''}</dd>
                        <dt>동료 딜증</dt><dd>${r?.amp?.value != null ? fmtSignedPct(r.amp.value) : esc(r?.amp?.reason || '—')}</dd>
                        <dt>파티 유지력</dt><dd>${fmtPct(r?.sustain?.value, 2)}</dd>
                      </dl>
                    </div>

                    <div class="insp-section">
                      <h3>월드 보스 (180초 중립)</h3>
                      <dl class="kv-list">
                        <dt>등급 · 점수</dt><dd>${tierBadge(w?.tier)} ${fmtScore(w?.voxelScore)}</dd>
                        <dt>딜러 최고 DPS</dt><dd>${fmtDps(w?.bestSoloDps)}${idx > 0 ? deltaTag(w?.bestSoloDps, baseBossDps) : ''}</dd>
                        <dt>보조 평균 딜증</dt><dd>${w?.avgAmpPct != null ? fmtSignedPct(w.avgAmpPct) : '—'}</dd>
                      </dl>
                    </div>

                    <div class="insp-section">
                      <h3>기초 능력치</h3>
                      <dl class="kv-list">
                        <dt>HP / MP</dt><dd>${fmtDps(s.base_hp)} / ${fmtDps(s.base_mp)}</dd>
                        <dt>물공 / 마공</dt><dd>${fmtDps(s.base_phys_atk)} / ${fmtDps(s.base_mag_atk)}</dd>
                        <dt>방어 / 마저</dt><dd>${fmtDps(s.base_defense)} / ${fmtDps(s.base_mres)}</dd>
                      </dl>
                    </div>

                    <div class="insp-section">
                      <h3>대표 세팅</h3>
                      <p style="font-size:12px;color:var(--ink-secondary)"><strong>4스킬:</strong> ${repSkills.length ? esc(repSkills.join(' · ')) : '시뮬 대기'}</p>
                      <p style="font-size:12px;color:var(--ink-secondary)"><strong>${is1Eng ? '단독 각인:' : '3각인:'}</strong> ${repEngravings.length ? esc(repEngravings.join(' · ')) : '시뮬 대기'}</p>
                    </div>
                  </div>`;
              }).join('')}
            </div>` : `
            <div class="empty-box">
              <strong>비교함에 담긴 캐릭터가 없습니다</strong>
              <p>티어표 행의 [+비교] 버튼이나 위 드롭다운에서 최대 3명을 선택해 스탯·스킬·각인·지표 Δ를 대조하세요.</p>
            </div>`}
        </div>
      </div>`;

    const backdrop = root.querySelector('#compare-backdrop');
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    root.querySelector('#compare-close')?.addEventListener('click', close);
    root.querySelector('#compare-clear')?.addEventListener('click', () => { store.clearCompare(); render(); });
    root.querySelector('#compare-add-select')?.addEventListener('change', e => {
      if (e.target.value) {
        store.toggleCompare(e.target.value);
        render();
      }
    });
    root.querySelectorAll('[data-remove-compare]').forEach(btn => {
      btn.addEventListener('click', () => {
        store.toggleCompare(btn.dataset.removeCompare);
        render();
      });
    });
    root.querySelectorAll('[data-close-modal]').forEach(a => {
      a.addEventListener('click', close);
    });
  }

  render();
}
