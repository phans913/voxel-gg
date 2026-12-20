/**
 * Voxel.GG v2 — Rift & World Boss Tier Workbench View
 * - Zero-scroll above-the-fold high-density grid (PC 1365px & Mobile 390px)
 * - Rift: sorted by Top-100 weighted appearances desc (default), coaxial bar 0–100%,
 *   setting name + build ID + signed amp% inline in one row/card
 * - World Boss: neutral 180s Vargon, dealer best solo DPS, support avg amp%, 5-aspect filter
 * - Single unified role filter (eliminates legacy dual-filter confusion)
 * - Arrow Up/Down keyboard navigation updates right inspector live
 */

import {
  ASPECT_LABELS, ROLE_LABELS, esc, avatarHtml, aspectTag, rolePill, tierBadge,
  coaxialBarHtml, fmtDps, fmtPct, fmtSignedPct, fmtCount, fmtScore, fmtInt, compareNumbers, shortBuildId,
  engravingModePillHtml, engravingSwitcherHtml,
} from '../format.js';
import { store } from '../state.js';

export function renderTiersView(main, ctx, route, nav) {
  const q = route.params;
  const rawBasis = q.get('기준');
  const mode = (rawBasis === '150' || rawBasis === '보스') ? 'boss' : 'rift';

  const rawRole = q.get('역할');
  const roleFilter = ({ '공격': 'dps', '딜러': 'dps', '보조': 'healer' })[rawRole] || 'all';
  const aspectFilter = q.get('특성') || 'all';
  const searchTerm = q.get('검색') || '';

  const defaultSort = mode === 'rift' ? 'voxelScore' : (roleFilter === 'healer' ? 'avgTotalContribPct' : 'bestSoloDps');
  const sortAlias = {
    '상위 파티 출전': 'top100Count',
    '본인 DPS': mode === 'rift' ? 'riftDps' : 'bestSoloDps',
    '개인DPS': mode === 'rift' ? 'riftDps' : 'bestSoloDps',
    '동료 딜증': 'riftAmp',
    '4인 유지': 'riftSustain',
    '보조 총 기여': 'avgTotalContribPct',
    '보조 평균 딜증': 'avgAmpPct',
    '복셀점수': 'voxelScore',
  };
  const requestedSort = sortAlias[q.get('정렬')] || q.get('정렬') || defaultSort;
  const sortDir = q.get('방향') === '오름차순' ? 'asc' : 'desc';

  const m = ctx.simManifest;
  const engMode = ctx.engravingMode;
  const is1Eng = engMode === 1;
  const topPoolSize = ctx.heroesSummary?.topPoolSize || m?.policy?.topPoolSize || 100;

  // Telemetry Strip (compact 44px)
  const statusPill = ctx.hasSimData
    ? `<span class="meta-pill status-live">실측 완료 · ${fmtInt(m?.counts?.totalSimRuns)}판 · 중단 ${m?.counts?.haltedRuns ?? 0}</span>`
    : `<span class="meta-pill status-pending">전무 1옵션 본측정 대기 · 도감 원자료 활성</span>`;

  main.innerHTML = `
    <section class="telemetry-strip" aria-label="패치 및 시뮬레이션 상태">
      <div class="telemetry-head">
        <h1 tabindex="-1">${mode === 'rift' ? '균열 캐릭터 티어표' : '월드 보스 티어표'}</h1>
        ${engravingModePillHtml(engMode)}
        <span class="meta-pill"><strong>OBT ${esc(ctx.catalog?.release?.gameVersion || '1.16.0')} · r${esc(ctx.catalog?.release?.releaseId || '111')}</strong></span>
        <span class="meta-pill">수록 <strong>${ctx.heroes.length}명</strong> (딜러 ${ctx.heroes.filter(h => h.partyRole === 'dps').length} · 보조 ${ctx.heroes.filter(h => h.partyRole === 'healer').length})</span>
      </div>
      <div class="telemetry-meta">
        ${statusPill}
        ${m?.policy ? `<span class="meta-pill">보조 ${m.policy.supportMin}+${m.policy.pullMin ? ` · 몹 몰이 ${m.policy.pullMin}+` : ''} · <strong>${fmtInt(m.policy.eligibleSupportGe1)}</strong>편성</span>` : ''}
        ${m?.policy?.entrySymmetry ? `<span class="meta-pill">주력공 <strong>22,303</strong>${m.policy.lifestealPct ? ` · 생흡 <strong>${m.policy.lifestealPct}%</strong>` : ''}</span>` : ''}
        ${m?.goldenSummary ? `<span class="meta-pill">골든 검산 ${m.goldenSummary.totalCases ?? m.goldenSummary.totalPairs}판</span>` : ''}
      </div>
    </section>

    <div class="view-body">
      <!-- Unified Single Toolbar (Zero Redundant Role Controls) -->
      <div class="toolbar" role="region" aria-label="티어표 필터 및 보기 설정">
        <div class="toolbar-group" role="group" aria-label="콘텐츠 모드">
          <a class="seg-btn" href="${esc(nav.href('캐릭터', '', { '기준': '균열', '정렬': null, '특성': null }))}" ${mode === 'rift' ? 'aria-current="page"' : ''}>균열 티어</a>
          <a class="seg-btn" href="${esc(nav.href('캐릭터', '', { '기준': '보스', '정렬': null }))}" ${mode === 'boss' ? 'aria-current="page"' : ''}>월드 보스 180초</a>
          <a class="seg-btn" href="${esc(nav.link('조합'))}">4인 조합 (보조·몰이 1+)</a>
        </div>

        ${engravingSwitcherHtml(engMode)}

        <div class="toolbar-group" role="group" aria-label="역할 필터">
          ${[
            ['all', '전체'],
            ['dps', '딜러'],
            ['healer', '보조'],
          ].map(([val, label]) => `
            <a class="seg-btn" href="${esc(nav.href('캐릭터', '', { '역할': val === 'all' ? null : (val === 'dps' ? '딜러' : '보조') }))}" ${roleFilter === val ? 'aria-current="page"' : ''}>${label}</a>
          `).join('')}
        </div>

        <input type="search" id="tier-search" class="filter-input" value="${esc(searchTerm)}" placeholder="캐릭터 · 스킬 · 각인 필터..." aria-label="캐릭터 빠른 필터" style="flex:1 1 160px;max-width:260px">

        <button type="button" class="btn-ghost" id="toggle-roster-btn" aria-expanded="${store.rosterOpen}">
          ${store.rosterOpen ? '초상화 접기' : `초상화 (${ctx.heroes.length})`}
        </button>
      </div>

      <div class="mobile-ref-strip" aria-label="도감 참고 바로가기">
        <a class="btn-xs" href="${esc(nav.link('장비'))}">장비 옵션 · 인장</a>
        <a class="btn-xs" href="${esc(nav.link('상성'))}">보스 상성표</a>
      </div>

      ${mode === 'boss' ? `
        <div class="chip-row" role="group" aria-label="캐릭터 특성 필터 (중립 1.00배)">
          <span style="font-size:12px;color:var(--ink-muted);margin-right:4px">특성 필터:</span>
          ${[['all', '전체 특성'], ...Object.entries(ASPECT_LABELS)].map(([id, label]) => `
            <button type="button" class="aspect-chip" data-aspect-filter="${esc(id)}" aria-pressed="${aspectFilter === id}">
              ${id !== 'all' ? `<span class="aspect-dot aspect-${esc(id)}" style="background:currentColor"></span>` : ''}
              ${esc(label)}
            </button>
          `).join('')}
        </div>` : ''}

      <!-- Collapsible Quick Portrait Strip (Never blocks above-the-fold) -->
      <section class="roster-drawer" id="roster-drawer" ${store.rosterOpen ? '' : 'hidden'} aria-label="빠른 초상화 탐색">
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--ink-secondary)">
          <strong>초상화 퀵 점프 (클릭: 상세 이동)</strong>
          <span id="roster-match-count"></span>
        </div>
        <div class="roster-grid" id="roster-grid"></div>
      </section>

      <!-- Main High-Density Tier Grid -->
      <section class="panel" id="tier-results-panel">
        <div class="panel-head">
          <h2>
            <span>${mode === 'rift' ? '균열 · 선별 조합 평균 (상위 25%)' : `월드 보스 · 중립 바르곤 7단 180초${m?.policy?.worldBossInvincible ? ' (무적)' : ''}`}</span>
            <span class="count-pill" id="tier-count">0명</span>
          </h2>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--ink-secondary)">
              정렬
              <select id="tier-sort-select" class="filter-select" aria-label="정렬 지표">
                ${mode === 'rift' ? `
                  <option value="voxelScore" ${requestedSort === 'voxelScore' ? 'selected' : ''}>복셀 점수 (기본)</option>
                  <option value="top100Count" ${requestedSort === 'top100Count' ? 'selected' : ''}>상위 파티 출전</option>
                  <option value="riftDps" ${requestedSort === 'riftDps' ? 'selected' : ''}>본인 DPS (최고 빌드)</option>
                  <option value="riftAmp" ${requestedSort === 'riftAmp' ? 'selected' : ''}>동료 딜증 (%)</option>
                  <option value="riftSustain" ${requestedSort === 'riftSustain' ? 'selected' : ''}>파티 유지력 (%)</option>
                  <option value="name" ${requestedSort === 'name' ? 'selected' : ''}>이름순</option>
                ` : `
                  <option value="bestSoloDps" ${requestedSort === 'bestSoloDps' ? 'selected' : ''}>본인 DPS (최고 빌드 · ${ctx.heroes.length}명 전원)</option>
                  <option value="avgTotalContribPct" ${requestedSort === 'avgTotalContribPct' ? 'selected' : ''}>보조 총 기여 (딜증+본인DPS)</option>
                  <option value="avgAmpPct" ${requestedSort === 'avgAmpPct' ? 'selected' : ''}>보조 순수 딜증 (%)</option>
                  <option value="voxelScore" ${requestedSort === 'voxelScore' ? 'selected' : ''}>복셀 점수</option>
                  <option value="name" ${requestedSort === 'name' ? 'selected' : ''}>이름순</option>
                `}
              </select>
            </label>
            <button type="button" class="btn-ghost" id="tier-dir-btn" aria-label="정렬 방향 전환">
              ${sortDir === 'desc' ? '높은순 ↓' : '낮은순 ↑'}
            </button>
          </div>
        </div>

        <div class="panel-note">
          <span>
            ${mode === 'rift'
              ? `복셀 점수 기본 정렬 · 상위 ${topPoolSize} 고유 편성 가중 출전 및 4목적 선별 평균 (주력공 22,303 · 생흡 ${m?.policy?.lifestealPct ?? 10}% · 보조 1+ & 몹 몰이 1+ · 전무 1옵션 본체 단독) · 행 클릭 시 우측 인스펙터 즉시 확인 (↑/↓ 이동)`
              : `중립 상성 1.00배 단일 본체 180초${m?.policy?.worldBossInvincible ? ' · 캐릭터 무적 완주' : ''} · 주력공 22,303 · 생흡 ${m?.policy?.lifestealPct ?? 10}% · 방어 1,440 / 마저 1,080 · 전무 1옵션 본체 단독 · 딜러는 최고 본인 DPS, 보조는 (동료 딜증 + 보조 본인 DPS) 총 기여 상승률로 티어 산정 (${ctx.heroes.length}명 전원 단독 DPS 측정)`}
          </span>
          <span style="color:var(--ink-muted)">표시 DPS: 정수 반올림 · 정렬/등급: 원값</span>
        </div>

        <div class="table-scroll" id="tier-table-host"></div>
      </section>
    </div>`;

  const searchInput = main.querySelector('#tier-search');
  const rosterDrawer = main.querySelector('#roster-drawer');
  const rosterToggle = main.querySelector('#toggle-roster-btn');
  const sortSelect = main.querySelector('#tier-sort-select');
  const dirBtn = main.querySelector('#tier-dir-btn');

  let currentSort = sortSelect.value;
  let currentDir = sortDir;
  let visibleRows = [];

  function isDpsSortMode() {
    return (mode === 'rift' && currentSort === 'riftDps') || (mode === 'boss' && currentSort === 'bestSoloDps');
  }

  function metricOf(hero, key) {
    if (key === 'top100Count') return hero.rift?.top100Count ?? null;
    if (key === 'voxelScore') return mode === 'rift' ? (hero.rift?.voxelScore ?? null) : (hero.worldBoss?.voxelScore ?? null);
    if (key === 'riftDps') return hero.rift?.bestDpsBuild?.score ?? hero.rift?.dps?.value ?? null;
    if (key === 'riftAmp') return hero.rift?.amp?.value ?? null;
    if (key === 'riftSustain') return hero.rift?.sustain?.value ?? null;
    if (key === 'bestSoloDps') return hero.worldBoss?.bestSoloDps ?? hero.worldBoss?.bestDpsBuild?.score ?? null;
    if (key === 'avgTotalContribPct') return hero.worldBoss?.avgTotalContribPct ?? hero.worldBoss?.avgAmpPct ?? null;
    if (key === 'avgAmpPct') return hero.worldBoss?.avgAmpPct ?? null;
    return null;
  }

  function paint() {
    const term = searchInput.value.trim().toLowerCase();

    const matches = ctx.heroes.filter(h => {
      if (roleFilter !== 'all' && h.partyRole !== roleFilter) return false;
      if (mode === 'boss' && aspectFilter !== 'all' && h.aspect !== aspectFilter) return false;
      if (!term) return true;
      const hay = [
        h.name, h.id, h.roleText || '',
        ...(h.skills || []).map(s => s.name),
        ...(h.exclusiveOptions || []).map(o => o.name),
      ].join(' ').toLowerCase();
      return hay.includes(term);
    });

    visibleRows = [...matches].sort((a, b) => {
      if (currentSort === 'name') {
        const cmp = a.name.localeCompare(b.name, 'ko');
        return currentDir === 'asc' ? cmp : -cmp;
      }
      const primary = compareNumbers(metricOf(a, currentSort), metricOf(b, currentSort), currentDir);
      if (primary !== 0) return primary;
      // Tie-break: voxelScore desc, then ASCII id asc (matches spec contract)
      const sec = compareNumbers(metricOf(a, 'voxelScore'), metricOf(b, 'voxelScore'), 'desc');
      if (sec !== 0) return sec;
      return a.id.localeCompare(b.id);
    });

    main.querySelector('#tier-count').textContent = `${visibleRows.length}명`;
    main.querySelector('#roster-match-count').textContent = `${visibleRows.length}명 표시`;

    // Render quick portrait strip
    const rosterGrid = main.querySelector('#roster-grid');
    rosterGrid.innerHTML = visibleRows.map(h => `
      <a class="roster-tile" href="${esc(nav.link('캐릭터', h.id))}" data-hero-tile="${esc(h.id)}" data-selected="${store.inspectorTarget?.id === h.id}">
        ${avatarHtml(h, 'md')}
        <span>${esc(h.name)}</span>
      </a>`).join('') || '<p style="font-size:12px;color:var(--ink-muted)">일치하는 캐릭터가 없습니다.</p>';

    // Sync inspector to current mode, sortMode & top visible hero when empty, mode switched, or DPS sort toggled
    const sortMode = isDpsSortMode() ? 'dps' : 'rep';
    if (visibleRows.length && window.innerWidth > 1180) {
      if (!store.inspectorTarget || store.inspectorTarget.type !== 'hero' || store.inspectorTarget.mode !== mode) {
        store.inspectorTarget = { type: 'hero', id: visibleRows[0].id, mode, sortMode };
        store.emit('inspector');
      } else if (store.inspectorTarget.sortMode !== sortMode) {
        store.inspectorTarget = { ...store.inspectorTarget, sortMode };
        store.emit('inspector');
      }
    }

    const host = main.querySelector('#tier-table-host');
    if (!visibleRows.length) {
      host.innerHTML = `
        <div class="empty-box">
          <strong>일치하는 캐릭터가 없습니다</strong>
          <p>검색어나 역할·특성 필터를 초기화해 보세요.</p>
          <a class="btn-ghost" href="${esc(nav.href('캐릭터', '', { '검색': null, '역할': null, '특성': null }))}">필터 초기화</a>
        </div>`;
      return;
    }

    if (mode === 'rift') {
      host.innerHTML = renderRiftTable(visibleRows, currentSort, currentDir, topPoolSize);
    } else {
      host.innerHTML = renderBossTable(visibleRows, currentSort, currentDir);
    }

    // Bind row selection, sorting headers, compare toggles
    host.querySelectorAll('tbody tr[data-hero-id]').forEach(tr => {
      tr.addEventListener('click', e => {
        if (e.target.closest('a, button')) return;
        const heroId = tr.dataset.heroId;
        store.inspect({ type: 'hero', id: heroId, mode, sortMode: isDpsSortMode() ? 'dps' : 'rep' });
        host.querySelectorAll('tbody tr.is-selected').forEach(el => el.classList.remove('is-selected'));
        tr.classList.add('is-selected');
      });
      tr.addEventListener('dblclick', e => {
        if (e.target.closest('a, button')) return;
        location.hash = nav.link('캐릭터', tr.dataset.heroId);
      });
    });

    host.querySelectorAll('button[data-sort-key]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.sortKey;
        if (currentSort === key) {
          currentDir = currentDir === 'desc' ? 'asc' : 'desc';
        } else {
          currentSort = key;
          currentDir = key === 'name' ? 'asc' : 'desc';
        }
        sortSelect.value = currentSort;
        dirBtn.textContent = currentDir === 'desc' ? '높은순 ↓' : '낮은순 ↑';
        history.replaceState(history.state, '', nav.href('캐릭터', '', {
          '정렬': currentSort,
          '방향': currentDir === 'asc' ? '오름차순' : null,
        }));
        paint();
      });
    });

    host.querySelectorAll('button[data-compare-id]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        store.toggleCompare(btn.dataset.compareId);
        paint();
      });
    });
  }

  function thSortable(label, key, num = true) {
    const active = currentSort === key;
    const arrow = active ? (currentDir === 'desc' ? '↓' : '↑') : '';
    const ariaSort = active ? ` aria-sort="${currentDir === 'desc' ? 'descending' : 'ascending'}"` : '';
    return `<th scope="col" class="${num ? 'num-col' : ''}"${ariaSort}><button type="button" class="sort-th" data-sort-key="${key}">${esc(label)}${arrow ? ` <span>${arrow}</span>` : ''}</button></th>`;
  }

  function renderRiftTable(rows, sortKey, dir, poolK) {
    const byBestDps = sortKey === 'riftDps';
    return `
      <table class="data-grid responsive-cards" aria-label="균열 캐릭터 티어표">
        <thead>
          <tr>
            ${thSortable('캐릭터', 'name', false)}
            ${thSortable('티어 · 복셀 점수', 'voxelScore', false)}
            ${thSortable(`상위 ${poolK} 출전`, 'top100Count', true)}
            ${thSortable(byBestDps ? '최고 빌드 DPS' : '본인 DPS', 'riftDps', true)}
            ${thSortable('동료 딜증 · 세팅', 'riftAmp', true)}
            ${thSortable('4인 유지력', 'riftSustain', true)}
            <th scope="col" class="num-col">비교</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(h => {
            const r = h.rift;
            const bestDps = r?.bestDpsBuild || null;
            const displayBuildId = (byBestDps && bestDps?.memberBuildId) ? bestDps.memberBuildId : r?.repBuildId;
            const selected = store.inspectorTarget?.type === 'hero' && store.inspectorTarget?.id === h.id;
            const inCompare = store.compareIds.includes(h.id);
            const ratePct = r?.top100RatePct ?? 0;
            const ampVal = r?.amp?.value;
            const ampCls = ampVal != null ? (ampVal > 0 ? 'positive' : ampVal < 0 ? 'negative' : '') : 'muted';
            return `
              <tr class="selectable ${selected ? 'is-selected' : ''}" data-hero-id="${esc(h.id)}" tabindex="0">
                <td class="card-span-2 no-label" data-label="캐릭터">
                  <div class="hero-cell">
                    <a href="${esc(nav.link('캐릭터', h.id))}" aria-label="${esc(h.name)} 상세 보기">${avatarHtml(h)}</a>
                    <div class="hero-cell-meta">
                      <a class="hero-link" href="${esc(nav.link('캐릭터', h.id))}">${esc(h.name)}</a>
                      <div class="hero-sub">
                        ${rolePill(h.partyRole)}
                        ${aspectTag(h.aspect)}
                        ${displayBuildId ? `<span class="code-id" title="${esc(byBestDps && bestDps?.settingName ? `최고 DPS 빌드: ${bestDps.settingName} (${displayBuildId})` : displayBuildId)}">#${esc(shortBuildId(displayBuildId))}</span>` : ''}
                      </div>
                    </div>
                  </div>
                </td>
                <td data-label="티어 · 점수">
                  <div style="display:flex;align-items:center;gap:6px">
                    ${tierBadge(r?.tier, '균열')}
                    <span class="metric-val">${fmtScore(r?.voxelScore)}</span>
                  </div>
                </td>
                <td class="num-col" data-label="상위 ${poolK} 출전">
                  ${r?.top100Count != null
                    ? `<div class="metric-stack">
                        ${coaxialBarHtml(ratePct, `${fmtCount(r.top100Count)}`, r.tier === 'S' ? 'tier-S' : r.tier === 'A' ? 'tier-A' : '')}
                        <span class="metric-sub">${fmtPct(ratePct, 1)} / ${poolK}</span>
                      </div>`
                    : '<span class="metric-val muted">미측정</span>'}
                </td>
                <td class="num-col" data-label="${byBestDps ? '최고 빌드 DPS' : '본인 DPS'}">
                  <div class="metric-stack">
                    ${byBestDps && bestDps?.score != null ? `
                      <span class="metric-val">${fmtDps(bestDps.score)}</span>
                      <span class="metric-sub" title="${esc(bestDps.settingName || '')}">${esc(bestDps.settingName || '최고 DPS 빌드')}${r?.dps?.value != null ? ` · 평균 ${fmtDps(r.dps.value)}` : ''}</span>
                    ` : `
                      <span class="metric-val">${r?.dps?.value != null ? fmtDps(r.dps.value) : '—'}</span>
                      <span class="metric-sub">${bestDps?.score != null ? `최고 빌드 ${fmtDps(bestDps.score)}` : (r?.dps?.tier ? `${r.dps.tier} · ${r.dps.validFormations ?? 0}편성` : '상위 25% 대기')}</span>
                    `}
                  </div>
                </td>
                <td class="num-col" data-label="동료 딜증 · 세팅">
                  <div class="metric-stack">
                    <span class="metric-val ${ampCls}">
                      ${ampVal != null ? fmtSignedPct(ampVal, 2) : '—'}
                      ${r?.amp?.tier ? tierBadge(r.amp.tier, '딜증') : ''}
                    </span>
                    <span class="metric-sub">${esc(r?.amp?.settingName || r?.amp?.reason || (h.partyRole === 'healer' ? '딜증 세팅 대기' : '해당 없음'))}</span>
                  </div>
                </td>
                <td class="num-col" data-label="4인 유지력">
                  <div class="metric-stack">
                    <span class="metric-val">${r?.sustain?.value != null ? fmtPct(r.sustain.value, 2) : '—'}</span>
                    <span class="metric-sub">${r?.sustain?.tier ? `${r.sustain.tier}등급` : '미측정'}</span>
                  </div>
                </td>
                <td class="num-col no-label" data-label="비교">
                  <button type="button" class="btn-xs" data-compare-id="${esc(h.id)}" aria-pressed="${inCompare}">${inCompare ? '담김' : '비교'}</button>
                </td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>`;
  }

  function renderBossTable(rows, sortKey) {
    const byBestDps = sortKey === 'bestSoloDps';
    const maxDps = Math.max(1, ...rows.map(h => h.worldBoss?.bestSoloDps || 0));
    return `
      <table class="data-grid responsive-cards" aria-label="월드 보스 180초 티어표">
        <thead>
          <tr>
            ${thSortable('캐릭터', 'name', false)}
            <th scope="col">티어</th>
            ${thSortable('복셀 점수', 'voxelScore', true)}
            ${thSortable('본인 DPS (최고 빌드 · 180초)', 'bestSoloDps', true)}
            ${thSortable('보조 총 기여 · 딜증', 'avgTotalContribPct', true)}
            <th scope="col" class="num-col">비교</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(h => {
            const w = h.worldBoss;
            const displayBuildId = (byBestDps && (w?.bestDpsBuild?.memberBuildId || w?.soloRepBuildId))
              ? (w.bestDpsBuild?.memberBuildId || w.soloRepBuildId)
              : w?.repBuildId;
            const selected = store.inspectorTarget?.type === 'hero' && store.inspectorTarget?.id === h.id;
            const inCompare = store.compareIds.includes(h.id);
            const dpsPct = w?.bestSoloDps ? (w.bestSoloDps / maxDps) * 100 : 0;
            const totVal = w?.avgTotalContribPct ?? w?.avgAmpPct ?? null;
            const ampVal = w?.avgAmpPct;
            const totCls = totVal != null ? (totVal > 0 ? 'positive' : totVal < 0 ? 'negative' : '') : 'muted';
            return `
              <tr class="selectable ${selected ? 'is-selected' : ''}" data-hero-id="${esc(h.id)}" tabindex="0">
                <td class="card-span-2 no-label" data-label="캐릭터">
                  <div class="hero-cell">
                    <a href="${esc(nav.link('캐릭터', h.id))}" aria-label="${esc(h.name)} 상세 보기">${avatarHtml(h)}</a>
                    <div class="hero-cell-meta">
                      <a class="hero-link" href="${esc(nav.link('캐릭터', h.id))}">${esc(h.name)}</a>
                      <div class="hero-sub">
                        ${rolePill(h.partyRole)}
                        ${aspectTag(h.aspect)}
                        ${displayBuildId ? `<span class="code-id" title="${esc(byBestDps && w?.bestDpsBuild?.settingName ? `최고 DPS 빌드: ${w.bestDpsBuild.settingName} (${displayBuildId})` : displayBuildId)}">#${esc(shortBuildId(displayBuildId))}</span>` : ''}
                      </div>
                    </div>
                  </div>
                </td>
                <td data-label="월보 티어">
                  ${tierBadge(w?.tier, '월드 보스')}
                </td>
                <td class="num-col" data-label="복셀 점수">
                  <span class="metric-val">${fmtScore(w?.voxelScore)}</span>
                </td>
                <td class="num-col" data-label="본인 DPS (180초)">
                  ${w?.bestSoloDps != null
                    ? `<div class="metric-stack">
                        ${coaxialBarHtml(dpsPct, fmtDps(w.bestSoloDps), w.tier === 'S' ? 'tier-S' : '')}
                        ${h.partyRole === 'healer' && w.avgDuoSelfDps != null ? `<span class="metric-sub">동행 평균 ${fmtDps(w.avgDuoSelfDps)}</span>` : ''}
                      </div>`
                    : `<span class="metric-val muted">미측정</span>`}
                </td>
                <td class="num-col" data-label="보조 총 기여 · 딜증">
                  <div class="metric-stack">
                    <span class="metric-val ${totCls}">${totVal != null ? fmtSignedPct(totVal, 2) : (h.partyRole === 'dps' ? '해당 없음' : '미측정')}</span>
                    <span class="metric-sub">${h.partyRole === 'healer' && ampVal != null ? `순수 딜증 ${fmtSignedPct(ampVal, 2)} · ${w?.commonDealersCount ?? 23}딜러` : ''}</span>
                  </div>
                </td>
                <td class="num-col no-label" data-label="비교">
                  <button type="button" class="btn-xs" data-compare-id="${esc(h.id)}" aria-pressed="${inCompare}">${inCompare ? '담김' : '비교'}</button>
                </td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>`;
  }

  // Events
  searchInput.addEventListener('input', () => {
    history.replaceState(history.state, '', nav.href('캐릭터', '', { '검색': searchInput.value || null }));
    paint();
  });

  rosterToggle.addEventListener('click', () => {
    store.rosterOpen = !store.rosterOpen;
    rosterDrawer.hidden = !store.rosterOpen;
    rosterToggle.setAttribute('aria-expanded', String(store.rosterOpen));
    rosterToggle.textContent = store.rosterOpen ? '초상화 접기' : `초상화 (${ctx.heroes.length})`;
  });

  sortSelect.addEventListener('change', () => {
    currentSort = sortSelect.value;
    currentDir = currentSort === 'name' ? 'asc' : 'desc';
    dirBtn.textContent = currentDir === 'desc' ? '높은순 ↓' : '낮은순 ↑';
    history.replaceState(history.state, '', nav.href('캐릭터', '', { '정렬': currentSort, '방향': currentDir === 'asc' ? '오름차순' : null }));
    paint();
  });

  dirBtn.addEventListener('click', () => {
    currentDir = currentDir === 'desc' ? 'asc' : 'desc';
    dirBtn.textContent = currentDir === 'desc' ? '높은순 ↓' : '낮은순 ↑';
    history.replaceState(history.state, '', nav.href('캐릭터', '', { '정렬': currentSort, '방향': currentDir === 'asc' ? '오름차순' : null }));
    paint();
  });

  main.querySelectorAll('[data-aspect-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.aspectFilter;
      location.hash = nav.href('캐릭터', '', { '특성': val === 'all' ? null : val });
    });
  });

  // Keyboard ↑/↓ fast row inspection
  const onKeyDown = e => {
    if (store.paletteOpen || store.comparatorOpen) return;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (!visibleRows.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const curIdx = visibleRows.findIndex(h => h.id === store.inspectorTarget?.id);
      const nextIdx = e.key === 'ArrowDown'
        ? (curIdx < 0 ? 0 : Math.min(visibleRows.length - 1, curIdx + 1))
        : (curIdx <= 0 ? 0 : curIdx - 1);
      if (nextIdx !== curIdx) {
        e.preventDefault();
        const nextHero = visibleRows[nextIdx];
        store.inspect({ type: 'hero', id: nextHero.id, mode, sortMode: isDpsSortMode() ? 'dps' : 'rep' });
        const host = main.querySelector('#tier-table-host');
        host?.querySelectorAll('tbody tr.is-selected').forEach(el => el.classList.remove('is-selected'));
        const rowEl = host?.querySelector(`tbody tr[data-hero-id="${CSS.escape(nextHero.id)}"]`);
        rowEl?.classList.add('is-selected');
        rowEl?.scrollIntoView({ block: 'nearest' });
      }
    }
  };
  window.addEventListener('keydown', onKeyDown);

  paint();
  return () => window.removeEventListener('keydown', onKeyDown);
}
