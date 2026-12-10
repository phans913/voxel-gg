/**
 * Voxel.GG v2 — All-Out War (총력전) Integrated Tier & 5-Stage 1P/2P Explorer
 * Proposal A:
 * - Subview 1: Integrated Character Tier Table (weighted top-party appearances prioritized +
 *   amp + DPS + inline 5x2 aspect coverage heatmap matrix)
 * - Subview 2: 5-Stage (a~e) Disjoint 8-Hero Optimal Formations + 1P / 2P Top Tables
 *   with clear time, DPS, simplicity/stability indicator, optimal skills/engravings/seals
 * - Optional "내 보유 캐릭터만" filter toggle (ALWAYS default OFF)
 */

import {
  esc, avatarHtml, aspectTag, rolePill, tierBadge, coaxialBarHtml,
  fmtDps, fmtPct, fmtSignedPct, fmtCount, fmtSec, fmtScore, fmtInt, compareNumbers,
} from '../format.js';
import { store } from '../state.js';
import { loadAlloutBundle } from '../data-adapter.js';
import { saveStore } from '../save-store.js';
import { openSaveModal } from '../overlays/save-modal.js';

function getSlotEntry(slotsObj, stageId, roundNum) {
  if (!slotsObj) return null;
  return slotsObj[`${stageId}_${roundNum}`] || slotsObj[`${stageId}_r${roundNum}`] || null;
}

function renderHeatmapMatrix(slotsObj, stagesMeta) {
  return `
    <div class="allout-heatmap" aria-label="5속성 1·2파티 커버리지 히트맵">
      ${stagesMeta.map(st => {
        const s1 = getSlotEntry(slotsObj, st.id, 1);
        const s2 = getSlotEntry(slotsObj, st.id, 2);
        const cell = (s, round) => {
          const tier = s?.tier || '';
          const matchCls = s?.matchup === 'weak' ? 'is-weak-match' : s?.matchup === 'strong' ? 'is-strong-match' : '';
          const title = `${st.name} ${round}파티 · ${tier ? `${tier}등급` : '미출전'}${s?.appearances != null ? ` (${s.appearances}회)` : ''}${s?.bestTimeSec != null ? ` · ${fmtSec(s.bestTimeSec)}` : ''}`;
          return `<span class="hm-cell ${tier ? `tier-${tier[0]}` : ''} ${matchCls}" title="${esc(title)}">${tier ? esc(tier[0]) : '·'}</span>`;
        };
        return `<span class="hm-stage-group" title="${esc(st.name)} (${esc(st.weekday)})">${cell(s1, 1)}${cell(s2, 2)}</span>`;
      }).join('')}
    </div>`;
}

function simplicityPill(score, noDeathRatePct, label) {
  const txt = label
    || (noDeathRatePct != null && noDeathRatePct >= 99 ? '무사망 안정'
      : score != null && score >= 85 ? '자동 간편'
      : score != null && score >= 65 ? '안정'
      : score != null ? '컨트롤 권장' : '—');
  const cls = (noDeathRatePct >= 99 || score >= 85) ? 'status-live' : (score >= 65 ? '' : 'status-pending');
  return `<span class="meta-pill ${cls}">${esc(txt)}${score != null ? ` <strong>${Math.round(score)}</strong>` : ''}</span>`;
}

export async function renderAlloutView(main, ctx, route, nav) {
  if (route.id && ['a', 'b', 'c', 'd', 'e'].includes(route.id)) {
    store.alloutFilter.subview = 'stages';
    store.alloutFilter.stageId = route.id;
  }

  main.innerHTML = `
    <section class="telemetry-strip" aria-label="총력전 평가 기준">
      <div class="telemetry-head">
        <h1 tabindex="-1">총력전 티어표 · 5속성 조합</h1>
        <span class="meta-pill"><strong>왜곡 / 불가능 · 100단</strong></span>
        <span class="meta-pill status-live">약점 <strong>1.5×</strong></span>
        <span class="meta-pill status-pending">강점 <strong>0.5×</strong></span>
      </div>
      <div class="telemetry-meta" id="allout-telemetry-meta">
        <span class="meta-pill">1·2파티 비중복 <strong>8인</strong> · 라운드당 300초</span>
      </div>
    </section>

    <div class="view-body" id="allout-view-body">
      <div class="empty-box"><p>총력전 데이터를 불러오는 중입니다...</p></div>
    </div>`;

  const bundle = await loadAlloutBundle('./data/allout');
  const host = main.querySelector('#allout-view-body');
  const metaBar = main.querySelector('#allout-telemetry-meta');
  const m = bundle.manifest;

  if (m && metaBar) {
    metaBar.innerHTML = `
      <span class="meta-pill status-live">실측 완료 · <strong>${fmtInt(m.totalSimRuns)}</strong>판</span>
      <span class="meta-pill">1·2파티 비중복 <strong>8인</strong></span>
      <span class="meta-pill">평가 난이도 <strong>${esc(m.difficultyLabel || '왜곡 / 불가능 (100단)')}</strong></span>`;
  }

  function paint() {
    const f = store.alloutFilter;
    const stagesMeta = bundle.stagesMeta || [];
    const ownedSet = saveStore.ownedSet;
    const ownedActive = Boolean(f.ownedOnly && saveStore.isLinked);

    const toolbarHtml = `
      <div class="toolbar" role="region" aria-label="티어표 콘텐츠 모드 및 총력전 필터">
        <div class="toolbar-group" role="group" aria-label="콘텐츠 모드">
          <a class="seg-btn" href="${esc(nav.href('캐릭터', '', { '기준': '균열', '정렬': null, '특성': null }))}">균열 티어</a>
          <a class="seg-btn" href="${esc(nav.href('캐릭터', '', { '기준': '보스', '정렬': null }))}">월드 보스 180초</a>
          <a class="seg-btn" href="${esc(nav.href('캐릭터', '', { '기준': '총력전', '정렬': null, '특성': null }))}" aria-current="page">총력전</a>
          <a class="seg-btn" href="${esc(nav.link('조합'))}">4인 조합 (보조 1+)</a>
        </div>

        <div class="toolbar-group" role="group" aria-label="총력전 하위 탭">
          <button type="button" class="seg-btn" data-allout-sub="heroes" aria-pressed="${f.subview === 'heroes'}">통합 캐릭터 티어표</button>
          <button type="button" class="seg-btn" data-allout-sub="stages" aria-pressed="${f.subview === 'stages'}">5속성 1·2파티 & 8인 편성</button>
        </div>

        ${f.subview === 'heroes' ? `
          <div class="toolbar-group" role="group" aria-label="역할 필터">
            ${[['all', '전체'], ['dps', '딜러'], ['healer', '보조']].map(([val, label]) => `
              <button type="button" class="seg-btn" data-allout-role="${val}" aria-pressed="${f.role === val}">${label}</button>
            `).join('')}
          </div>
          <input type="search" id="allout-search" class="filter-input" value="${esc(f.search)}" placeholder="캐릭터 · 특성 검색..." aria-label="총력전 캐릭터 검색" style="flex:1 1 150px;max-width:220px">` : ''}

        <label class="owned-toggle ${ownedActive ? 'is-active' : ''}" title="${saveStore.isLinked ? `보유 캐릭터 ${ownedSet.size}명만 필터링` : 'save.json 연동 후 내 보유 캐릭터만 보기'}">
          <input type="checkbox" id="allout-owned-only" ${ownedActive ? 'checked' : ''}>
          <span>내 보유 캐릭터만${saveStore.isLinked ? ` (${ownedSet.size})` : ''}</span>
        </label>

        <span class="toolbar-spacer"></span>
        ${saveStore.isLinked
          ? `<a class="btn-xs" href="./conversion/index.html#allout" style="border-color:var(--accent-crystal-border);color:var(--accent-crystal)">내 5속성 추천 (환산) →</a>`
          : ''}
      </div>`;

    if (!bundle.hasData) {
      host.innerHTML = `
        ${toolbarHtml}
        <div class="notice-banner">
          <div>
            <strong>총력전 10개 전장(5속성 × 1·2파티) 고속 전수 시뮬레이션 집계 중</strong>
            <p style="margin-top:4px;color:var(--ink-secondary)">
              PCK 원문 규칙(<code>allout-spec.json</code>: 약점 1.5× / 강점 0.5× / 왜곡·불가능 100단 / 비중복 8인)은 이미 확정되었으며, 전수 시뮬 Export 완료 시 이 화면에 통합 티어표·5×2 히트맵·비중복 8인 편성이 즉시 채워집니다.
            </p>
          </div>
          <a class="btn-ghost" href="${esc(nav.link('캐릭터'))}">균열 티어표로</a>
        </div>
        ${renderStageSelectorCards(stagesMeta, f.stageId)}`;
      bindCommonEvents(host);
      return;
    }

    if (f.subview === 'heroes') {
      renderHeroTierSection(host, toolbarHtml, bundle, ctx, nav, ownedSet, ownedActive);
    } else {
      renderStagesSection(host, toolbarHtml, bundle, ctx, nav, ownedSet, ownedActive);
    }
    bindCommonEvents(host);
  }

  function renderStageSelectorCards(stagesMeta, activeId) {
    return `
      <div class="stage-selector-grid" role="group" aria-label="총력전 5개 전장 선택">
        ${stagesMeta.map(st => `
          <button type="button" class="stage-chip-card" data-stage-id="${esc(st.id)}" aria-pressed="${st.id === activeId}">
            <div class="stage-chip-head">
              <span>${esc(st.name)}</span>
              <span class="code-id">${esc(st.weekday || st.id.toUpperCase())}</span>
            </div>
            <div class="stage-chip-rounds">
              <div class="stage-round-line">
                <span>1파티 약점</span>
                <span>${aspectTag(st.slot1?.weak)} <span style="opacity:.6">강 ${esc(st.slot1?.strongName || '')}</span></span>
              </div>
              <div class="stage-round-line">
                <span>2파티 약점</span>
                <span>${aspectTag(st.slot2?.weak)} <span style="opacity:.6">강 ${esc(st.slot2?.strongName || '')}</span></span>
              </div>
            </div>
          </button>`).join('')}
      </div>`;
  }

  function renderHeroTierSection(container, toolbarHtml, b, appCtx, navApi, ownedSet, ownedActive) {
    const f = store.alloutFilter;
    const term = f.search.trim().toLowerCase();
    const rows = (b.heroesSummary?.characters || [])
      .map(s => ({ summary: s, hero: appCtx.heroesById.get(s.id) || { id: s.id, name: s.name || s.id, partyRole: s.role || 'dps', aspect: s.aspectId || 'strife' } }))
      .filter(({ hero, summary }) => {
        if (f.role !== 'all' && hero.partyRole !== f.role) return false;
        if (ownedActive && !ownedSet.has(hero.id)) return false;
        if (term) {
          const hay = `${hero.name} ${hero.id} ${summary.aspectName || ''} ${hero.roleText || ''}`.toLowerCase();
          if (!hay.includes(term)) return false;
        }
        return true;
      });

    const metric = (item, key) => {
      const s = item.summary;
      if (key === 'alloutScore') return s.alloutScore;
      if (key === 'weightedAppearances') return s.weightedAppearances ?? s.topAppearances;
      if (key === 'coveredSlots') return s.coveredSlots;
      if (key === 'bestDps') return s.bestDps ?? s.avgDps;
      if (key === 'avgAmpPct') return s.avgAmpPct;
      return null;
    };

    rows.sort((a, c) => {
      if (f.sort === 'name') {
        const cmp = a.hero.name.localeCompare(c.hero.name, 'ko');
        return f.dir === 'asc' ? cmp : -cmp;
      }
      const p = compareNumbers(metric(a, f.sort), metric(c, f.sort), f.dir);
      if (p !== 0) return p;
      return compareNumbers(a.summary.alloutScore, c.summary.alloutScore, 'desc');
    });

    const maxWeighted = Math.max(1, ...rows.map(r => Number(r.summary.weightedAppearances ?? r.summary.topAppearances ?? 0)));

    const thSort = (label, key, num = true) => {
      const active = f.sort === key;
      const arrow = active ? (f.dir === 'desc' ? '↓' : '↑') : '';
      return `<th scope="col" class="${num ? 'num-col' : ''}"${active ? ` aria-sort="${f.dir === 'desc' ? 'descending' : 'ascending'}"` : ''}><button type="button" class="sort-th" data-ao-sort="${key}">${esc(label)}${arrow ? ` <span>${arrow}</span>` : ''}</button></th>`;
    };

    container.innerHTML = `
      ${toolbarHtml}
      <section class="panel">
        <div class="panel-head">
          <h2>
            <span>총력전 통합 캐릭터 티어표 (5속성 × 1·2파티 종합)</span>
            <span class="count-pill">${rows.length}명</span>
          </h2>
          <span style="font-size:11.5px;color:var(--ink-secondary)">상위 파티 출전 최우선 가중 · 5×2 커버리지 · 딜증 · DPS 종합</span>
        </div>
        <div class="panel-note">
          <span>히트맵 순서: [피의 사냥터 1·2] [불타는 성소 1·2] [속삭이는 숲 1·2] [무너진 대성당 1·2] [별이 지는 바다 1·2] · 행 클릭 시 우측 인스펙터에서 10슬롯 상세 확인</span>
        </div>
        <div class="table-scroll">
          ${rows.length ? `
            <table class="data-grid responsive-cards" aria-label="총력전 통합 캐릭터 티어표">
              <thead>
                <tr>
                  ${thSort('캐릭터', 'name', false)}
                  ${thSort('티어 · 총력전 점수', 'alloutScore', false)}
                  ${thSort('상위 파티 출전 (가중)', 'weightedAppearances', true)}
                  ${thSort('커버리지', 'coveredSlots', true)}
                  ${thSort('최고 DPS / 딜증', 'bestDps', true)}
                  <th scope="col">5×2 속성 커버리지 매트릭스</th>
                </tr>
              </thead>
              <tbody>
                ${rows.map(({ hero, summary }) => {
                  const selected = store.inspectorTarget?.type === 'allout-hero' && store.inspectorTarget?.id === hero.id;
                  const wVal = summary.weightedAppearances ?? summary.topAppearances ?? 0;
                  const wPct = (wVal / maxWeighted) * 100;
                  return `
                    <tr class="selectable ${selected ? 'is-selected' : ''}" data-ao-hero="${esc(hero.id)}" tabindex="0">
                      <td class="card-span-2 no-label" data-label="캐릭터">
                        <div class="hero-cell">
                          <a href="${esc(navApi.link('캐릭터', hero.id))}" aria-label="${esc(hero.name)} 상세">${avatarHtml(hero)}</a>
                          <div class="hero-cell-meta">
                            <a class="hero-link" href="${esc(navApi.link('캐릭터', hero.id))}">${esc(hero.name)}</a>
                            <div class="hero-sub">
                              ${rolePill(hero.partyRole)}
                              ${aspectTag(hero.aspect)}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td data-label="티어 · 점수">
                        <div style="display:flex;align-items:center;gap:6px">
                          ${tierBadge(summary.tier, '총력전')}
                          <span class="metric-val">${fmtScore(summary.alloutScore)}</span>
                        </div>
                      </td>
                      <td class="num-col" data-label="상위 파티 출전">
                        <div class="metric-stack">
                          ${coaxialBarHtml(wPct, fmtCount(wVal), summary.tier === 'S' ? 'tier-S' : summary.tier === 'A' ? 'tier-A' : '')}
                          <span class="metric-sub">총 ${fmtInt(summary.topAppearances ?? wVal)}회 출전</span>
                        </div>
                      </td>
                      <td class="num-col" data-label="전장 커버리지">
                        <div class="metric-stack">
                          <span class="metric-val">${fmtInt(summary.coveredSlots ?? 0)} / 10</span>
                          <span class="metric-sub">${fmtInt(summary.coveredStages ?? 0)} / 5 전장</span>
                        </div>
                      </td>
                      <td class="num-col" data-label="DPS · 딜증">
                        <div class="metric-stack">
                          <span class="metric-val">${summary.bestDps != null ? fmtDps(summary.bestDps) : '—'}</span>
                          <span class="metric-sub ${Number(summary.avgAmpPct) > 0 ? 'positive' : ''}">
                            ${summary.avgAmpPct != null ? `딜증 ${fmtSignedPct(summary.avgAmpPct, 1)}` : (summary.clearTimeSavingSec != null ? `단축 ${fmtSec(summary.clearTimeSavingSec)}` : '—')}
                          </span>
                        </div>
                      </td>
                      <td class="card-span-2" data-label="5×2 매트릭스">
                        ${renderHeatmapMatrix(summary.slots, b.stagesMeta)}
                      </td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>` : `
            <div class="empty-box">
              <strong>조건에 맞는 캐릭터가 없습니다</strong>
              <p>역할·검색 또는 보유 캐릭터 필터를 조정해 보세요.</p>
            </div>`}
        </div>
      </section>`;

    // Auto-select top row in desktop inspector if none
    if (rows.length && window.innerWidth > 1180 && store.inspectorTarget?.type !== 'allout-hero') {
      store.inspectorTarget = { type: 'allout-hero', id: rows[0].hero.id, data: { hero: rows[0].hero, summary: rows[0].summary, bundle: b } };
      store.emit('inspector');
    }

    container.querySelectorAll('tr[data-ao-hero]').forEach(tr => {
      tr.addEventListener('click', e => {
        if (e.target.closest('a, button')) return;
        const item = rows.find(r => r.hero.id === tr.dataset.aoHero);
        if (!item) return;
        store.inspect({ type: 'allout-hero', id: item.hero.id, data: { hero: item.hero, summary: item.summary, bundle: b } });
        container.querySelectorAll('tbody tr.is-selected').forEach(el => el.classList.remove('is-selected'));
        tr.classList.add('is-selected');
      });
    });

    container.querySelectorAll('button[data-ao-sort]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.aoSort;
        if (store.alloutFilter.sort === key) {
          store.alloutFilter.dir = store.alloutFilter.dir === 'desc' ? 'asc' : 'desc';
        } else {
          store.alloutFilter.sort = key;
          store.alloutFilter.dir = key === 'name' ? 'asc' : 'desc';
        }
        paint();
      });
    });
  }

  function renderStagesSection(container, toolbarHtml, b, appCtx, navApi, ownedSet, ownedActive) {
    const f = store.alloutFilter;
    const stagesMeta = b.stagesMeta;
    const activeMeta = stagesMeta.find(s => s.id === f.stageId) || stagesMeta[0];
    const stData = b.stagesData?.stages?.[activeMeta.id] || {};
    const idxData = b.partiesIndex?.stages?.[activeMeta.id] || {};

    let pairs8 = stData.bestPairs8 || [];
    let party1List = stData.party1Top || [];
    let party2List = stData.party2Top || [];

    if (ownedActive) {
      const hasAll = arr => Array.isArray(arr) && arr.every(id => ownedSet.has(id));
      pairs8 = pairs8.filter(p => hasAll(p.party1?.members) && hasAll(p.party2?.members));
      if (!pairs8.length && b.partiesIndex) {
        const recs = saveStore.recommendMyAlloutParties(b, appCtx.heroesById);
        const match = recs?.find(r => r.stage.id === activeMeta.id);
        if (match?.topPairs?.length) {
          pairs8 = match.topPairs.map((p, idx) => ({
            id: p.id,
            rank: idx + 1,
            tier: 'S',
            totalClearTimeSec: p.estClearTimeSec,
            combinedDps: p.combinedDps,
            simplicityScore: Math.round(((p.party1?.simplicityScore ?? 80) + (p.party2?.simplicityScore ?? 80)) / 2),
            noDeathRatePct: (p.party1?.noDeath && p.party2?.noDeath) ? 100 : null,
            party1: p.party1,
            party2: p.party2,
          }));
        }
      }
      party1List = (idxData.party1 || party1List).filter(p => hasAll(p.members)).slice(0, 60);
      party2List = (idxData.party2 || party2List).filter(p => hasAll(p.members)).slice(0, 60);
    }

    const renderMembersStrip = members => (members || []).map((id, i) => {
      const h = appCtx.heroesById.get(id) || { id, name: id, aspect: 'strife', partyRole: 'dps' };
      return `
        <div class="party-member-mini" title="${esc(h.name)} (${h.partyRole === 'healer' ? '보조' : '딜러'})">
          ${avatarHtml(h, 'sm')}
          <span>${i === 0 ? '★' : ''}${esc(h.name)}</span>
        </div>`;
    }).join('');

    const renderSinglePartyTable = (list, roundNum, metaSlot) => `
      <div class="table-scroll">
        ${list.length ? `
          <table class="data-grid responsive-cards" aria-label="${esc(activeMeta.name)} ${roundNum}파티 조합">
            <thead>
              <tr>
                <th scope="col">순위 · 티어</th>
                <th scope="col">${roundNum}파티 4인 편성 (약점 ${esc(metaSlot?.weakName || '')})</th>
                <th scope="col" class="num-col">클리어 시간</th>
                <th scope="col" class="num-col">파티 DPS</th>
                <th scope="col">간편성 · 안정성</th>
                <th scope="col">추천 세팅 요약</th>
              </tr>
            </thead>
            <tbody>
              ${list.slice(0, 50).map((p, idx) => {
                const selected = store.inspectorTarget?.type === 'allout-party' && store.inspectorTarget?.id === (p.id || `${activeMeta.id}-${roundNum}-${idx}`);
                const pid = p.id || `${activeMeta.id}-${roundNum}-${idx}`;
                const dps = p.partyDps ?? p.dps;
                const summaryTxt = p.bestBuildSummary || (p.memberBuilds?.length ? `전원 4스킬·3각인·인장 확정` : '행 클릭 시 상세');
                return `
                  <tr class="selectable ${selected ? 'is-selected' : ''}" data-ao-party="${esc(pid)}" data-ao-round="${roundNum}" tabindex="0">
                    <td data-label="순위 · 티어">
                      <div style="display:flex;align-items:center;gap:6px">
                        <span class="num" style="color:var(--ink-secondary)">#${fmtInt(p.rank ?? (idx + 1))}</span>
                        ${tierBadge(p.tier || (idx < 3 ? 'S' : idx < 10 ? 'A' : 'B'), '조합')}
                      </div>
                    </td>
                    <td class="card-span-2 no-label" data-label="편성">
                      <div class="party-members-strip">${renderMembersStrip(p.members)}</div>
                    </td>
                    <td class="num-col" data-label="클리어 시간">
                      <div class="metric-stack">
                        <span class="metric-val ${p.clear ? 'positive' : ''}">${p.clear && p.clearTimeSec != null ? fmtSec(p.clearTimeSec) : (p.progressPct != null ? `진행 ${fmtPct(p.progressPct, 1)}` : '미클리어')}</span>
                        ${p.clearRatePct != null ? `<span class="metric-sub">성공률 ${fmtPct(p.clearRatePct, 0)}</span>` : ''}
                      </div>
                    </td>
                    <td class="num-col" data-label="파티 DPS">
                      <span class="metric-val">${fmtDps(dps)}</span>
                    </td>
                    <td data-label="간편성">${simplicityPill(p.simplicityScore, p.noDeathRatePct ?? (p.noDeath ? 100 : null), p.simplicityLabel)}</td>
                    <td data-label="세팅"><span style="font-size:11.5px;color:var(--ink-secondary)">${esc(summaryTxt)}</span></td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>` : `
          <div class="empty-box">
            <strong>표시할 ${roundNum}파티 편성이 없습니다</strong>
            <p>${ownedActive ? '현재 보유 캐릭터 조건에 맞는 편성이 없습니다. 보유 캐릭터 필터를 끄거나 환산 탭에서 추천 구성을 확인하세요.' : '데이터 준비 중입니다.'}</p>
          </div>`}
      </div>`;

    container.innerHTML = `
      ${toolbarHtml}
      ${renderStageSelectorCards(stagesMeta, activeMeta.id)}

      <section class="panel">
        <div class="panel-head">
          <h2>
            <span>${esc(activeMeta.name)} (${esc(activeMeta.weekday)})</span>
            <span class="count-pill">1R 약점 ${esc(activeMeta.slot1?.weakName || '')} · 2R 약점 ${esc(activeMeta.slot2?.weakName || '')}</span>
          </h2>
          <div class="toolbar-group" role="group" aria-label="편성 보기">
            <button type="button" class="seg-btn" data-ao-pview="pairs8" aria-pressed="${f.partyView === 'pairs8'}">비중복 8인 최적 TOP</button>
            <button type="button" class="seg-btn" data-ao-pview="party1" aria-pressed="${f.partyView === 'party1'}">1파티 TOP</button>
            <button type="button" class="seg-btn" data-ao-pview="party2" aria-pressed="${f.partyView === 'party2'}">2파티 TOP</button>
          </div>
        </div>
        <div class="panel-note">
          <span>1파티와 2파티는 같은 캐릭터를 중복 편성할 수 없습니다 · 행/카드 클릭 시 우측 인스펙터에서 전원 4스킬·분기·3각인(1각인 호환)·인장·세트 즉시 확인</span>
        </div>

        ${f.partyView === 'pairs8' ? `
          <div class="pair8-list">
            ${pairs8.length ? pairs8.slice(0, 15).map((pair, idx) => {
              const selected = store.inspectorTarget?.type === 'allout-pair8' && store.inspectorTarget?.id === pair.id;
              return `
                <article class="pair8-card ${selected ? 'is-selected' : ''}" data-ao-pair8="${esc(pair.id || String(idx))}" tabindex="0">
                  <div class="pair8-head">
                    <div style="display:flex;align-items:center;gap:8px">
                      <span class="num" style="font-weight:800;color:var(--accent-crystal)">#${fmtInt(pair.rank ?? (idx + 1))}</span>
                      ${tierBadge(pair.tier || (idx < 3 ? 'S' : 'A'), '8인 편성')}
                      <strong style="font-size:13.5px">1·2파티 비중복 8인</strong>
                    </div>
                    <div class="pair8-metrics">
                      <span class="meta-pill ${pair.bothClear ? 'status-live' : 'status-pending'}">
                        ${pair.bothClear && pair.totalClearTimeSec != null
                          ? `양 라운드 클리어 <strong>${fmtSec(pair.totalClearTimeSec)}</strong>`
                          : `1R·2R 합산 <strong>${pair.totalElapsedSec != null ? fmtSec(pair.totalElapsedSec) : (pair.totalClearTimeSec != null ? fmtSec(pair.totalClearTimeSec) : '부분 클리어')}</strong>`}
                      </span>
                      <span class="meta-pill">합산 DPS <strong class="num">${fmtDps(pair.combinedDps)}</strong></span>
                      ${simplicityPill(pair.simplicityScore, pair.noDeathRatePct, pair.simplicityLabel)}
                    </div>
                  </div>
                  <div class="pair8-parties">
                    <div class="pair8-slot-box">
                      <div class="pair8-slot-head">
                        <span><strong>1파티</strong> · 약점 ${aspectTag(activeMeta.slot1?.weak)}</span>
                        <span class="num">${pair.party1?.clear && pair.party1?.clearTimeSec != null ? fmtSec(pair.party1.clearTimeSec) : (pair.party1?.progressPct != null ? `진행 ${fmtPct(pair.party1.progressPct, 1)}` : '')} · ${fmtDps(pair.party1?.partyDps ?? pair.party1?.dps)}</span>
                      </div>
                      <div class="party-members-strip">${renderMembersStrip(pair.party1?.members)}</div>
                    </div>
                    <div class="pair8-slot-box">
                      <div class="pair8-slot-head">
                        <span><strong>2파티</strong> · 약점 ${aspectTag(activeMeta.slot2?.weak)}</span>
                        <span class="num">${pair.party2?.clear && pair.party2?.clearTimeSec != null ? fmtSec(pair.party2.clearTimeSec) : (pair.party2?.progressPct != null ? `진행 ${fmtPct(pair.party2.progressPct, 1)}` : '')} · ${fmtDps(pair.party2?.partyDps ?? pair.party2?.dps)}</span>
                      </div>
                      <div class="party-members-strip">${renderMembersStrip(pair.party2?.members)}</div>
                    </div>
                  </div>
                </article>`;
            }).join('') : `
              <div class="empty-box">
                <strong>조건에 맞는 8인 비중복 편성이 없습니다</strong>
                <p>${ownedActive ? '보유 캐릭터가 8명 미만이거나 필터 조건이 엄격합니다. 보유 캐릭터 필터를 끄고 전체 추천을 확인해 보세요.' : '편성 데이터가 없습니다.'}</p>
              </div>`}
          </div>`
          : f.partyView === 'party1'
            ? renderSinglePartyTable(party1List, 1, activeMeta.slot1)
            : renderSinglePartyTable(party2List, 2, activeMeta.slot2)}
      </section>`;

    container.querySelectorAll('[data-stage-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        store.alloutFilter.stageId = btn.dataset.stageId;
        paint();
      });
    });

    container.querySelectorAll('[data-ao-pview]').forEach(btn => {
      btn.addEventListener('click', () => {
        store.alloutFilter.partyView = btn.dataset.aoPview;
        paint();
      });
    });

    container.querySelectorAll('[data-ao-pair8]').forEach((card, idx) => {
      card.addEventListener('click', () => {
        const pair = pairs8[idx];
        if (!pair) return;
        store.inspect({ type: 'allout-pair8', id: pair.id || String(idx), data: { stage: activeMeta, pair, bundle: b } });
        container.querySelectorAll('.pair8-card.is-selected').forEach(el => el.classList.remove('is-selected'));
        card.classList.add('is-selected');
      });
    });

    container.querySelectorAll('tr[data-ao-party]').forEach(tr => {
      tr.addEventListener('click', () => {
        const rNum = Number(tr.dataset.aoRound);
        const list = rNum === 1 ? party1List : party2List;
        const pid = tr.dataset.aoParty;
        const party = list.find((p, i) => (p.id || `${activeMeta.id}-${rNum}-${i}`) === pid);
        if (!party) return;
        store.inspect({ type: 'allout-party', id: pid, data: { stage: activeMeta, round: rNum, party, bundle: b } });
        container.querySelectorAll('tbody tr.is-selected').forEach(el => el.classList.remove('is-selected'));
        tr.classList.add('is-selected');
      });
    });
  }

  function bindCommonEvents(container) {
    container.querySelectorAll('[data-allout-sub]').forEach(btn => {
      btn.addEventListener('click', () => {
        store.alloutFilter.subview = btn.dataset.alloutSub;
        paint();
      });
    });
    container.querySelectorAll('[data-allout-role]').forEach(btn => {
      btn.addEventListener('click', () => {
        store.alloutFilter.role = btn.dataset.alloutRole;
        paint();
      });
    });
    container.querySelector('#allout-search')?.addEventListener('input', e => {
      store.alloutFilter.search = e.target.value;
      paint();
    });
    container.querySelector('#allout-owned-only')?.addEventListener('change', e => {
      if (e.target.checked && !saveStore.isLinked) {
        e.target.checked = false;
        openSaveModal({
          reason: '내 보유 캐릭터만 필터를 켜려면 먼저 로컬 save.json을 연동해 주세요.',
          onSynced: () => {
            store.alloutFilter.ownedOnly = true;
            paint();
          },
        });
        return;
      }
      store.alloutFilter.ownedOnly = e.target.checked;
      paint();
    });
  }

  paint();
  const unsub = saveStore.subscribe(() => {
    if (!saveStore.isLinked) store.alloutFilter.ownedOnly = false;
    paint();
  });
  return () => unsub();
}
