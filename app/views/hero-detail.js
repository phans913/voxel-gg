/**
 * Voxel.GG v2 — Character Detail View
 * Preserves all legacy tab hashes: 빌드 | 스킬 투자 | 전용 고유 옵션 | 스킬·노드 옵션 | 장비
 * Adds:
 * - 4-Objective TOP10 (본인 DPS · 파티 유지력 · 동료 딜증 · 상위 파티) with S(1-3)/A(4-10) & coaxial bars
 * - Zero-reload Exclusive Option Matrix (본체 4-8 / 각인 5-7 × 0-5각 + 0→5각 full growth comparison)
 * - Full 35-key base stats & raid roles + 480 branch descriptions + 4-slot SP loadout cards
 */

import {
  STAT_LABELS, esc, avatarHtml, aspectTag, rolePill, tierBadge, skillIconHtml,
  coaxialBarHtml, fmtDps, fmtPct, fmtSignedPct, fmtCount, fmtScore, fmtInt, fmtRaw, compareNumbers,
  shortBuildId, formatBranchCode, fmtEngravingSlot, engravingModePillHtml, engravingSwitcherHtml,
} from '../format.js';
import { store } from '../state.js';
import { loadHeroDetailSim } from '../data-adapter.js';

const TABS = ['빌드', '스킬 투자', '전용 고유 옵션', '스킬·노드 옵션', '장비'];

export async function renderHeroDetailView(main, ctx, route, nav) {
  const hero = ctx.heroesById.get(route.id);
  if (!hero) {
    main.innerHTML = `
      <section class="telemetry-strip"><div class="telemetry-head"><h1 tabindex="-1">캐릭터 상세</h1></div></section>
      <div class="view-body">
        <div class="empty-box">
          <strong>OBT 명단에서 캐릭터를 찾을 수 없습니다 (${esc(route.id)})</strong>
          <a class="btn-primary" href="${esc(nav.link('캐릭터'))}">캐릭터 티어표로 돌아가기</a>
        </div>
      </div>`;
    return;
  }

  const reqTab = route.params.get('탭');
  const activeTab = TABS.includes(reqTab) ? reqTab : (reqTab === '장착 슬롯' ? '스킬 투자' : '빌드');
  const engMode = ctx.engravingMode;

  // Sync inspector to this hero on desktop
  store.inspectorTarget = { type: 'hero', id: hero.id, mode: 'rift' };
  store.emit('inspector');

  const r = hero.rift;
  const w = hero.worldBoss;
  const inCompare = store.compareIds.includes(hero.id);

  main.innerHTML = `
    <section class="telemetry-strip">
      <div class="telemetry-head">
        <a class="btn-xs" href="${esc(nav.link('캐릭터'))}">← 티어표</a>
        <h1 tabindex="-1">${esc(hero.name)}</h1>
        ${rolePill(hero.partyRole)}
        ${aspectTag(hero.aspect)}
        ${engravingModePillHtml(engMode)}
      </div>
      <div class="telemetry-meta">
        <button type="button" class="btn-xs" id="detail-compare-btn" aria-pressed="${inCompare}">${inCompare ? '비교함 담김 ✓' : '+ 비교함'}</button>
        <a class="btn-xs" href="${esc(nav.link('조합'))}" id="detail-party-pin">포함 조합 찾기</a>
        <a class="btn-xs" href="./conversion/index.html#character">스펙 환산</a>
      </div>
    </section>

    <div class="view-body">
      <section class="detail-hero">
        <div class="detail-hero-left">
          ${avatarHtml(hero, 'lg')}
          <div class="detail-hero-info">
            <h2>
              <span>${esc(hero.name)}</span>
              ${tierBadge(r?.tier, '균열')}
              ${w?.tier ? `<span style="font-size:12px;color:var(--ink-muted)">월보</span> ${tierBadge(w.tier, '월보')}` : ''}
            </h2>
            <p>${esc(hero.roleText || '')}${hero.traitText ? ` · ${esc(hero.traitText)}` : ''}</p>
            <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:6px">
              ${(hero.raidRoles || []).map(rr => rolePill(rr)).join('')}
              ${hero.race ? `<span class="code-id">${esc(hero.race)}</span>` : ''}
              ${hero.attackType ? `<span class="code-id">${esc(hero.attackType)}</span>` : ''}
            </div>
          </div>
        </div>
        <div class="detail-hero-actions">
          ${engravingSwitcherHtml(engMode)}
        </div>
      </section>

      <div class="detail-kpi-strip">
        <div class="kpi-box">
          <span class="kpi-label">균열 상위 100 출전</span>
          <span class="kpi-value">${r ? fmtCount(r.top100Count) : '—'}</span>
          <span class="kpi-sub">${r ? `출전률 ${fmtPct(r.top100RatePct)} · #${r.top100Rank ?? '—'}` : '본측정 대기'}</span>
        </div>
        <div class="kpi-box">
          <span class="kpi-label">균열 본인 DPS (상위25%)</span>
          <span class="kpi-value">${fmtDps(r?.dps?.value)}</span>
          <span class="kpi-sub">${r?.dps?.tier ? `${r.dps.tier}등급 · ${r.dps.validFormations ?? 0}편성` : '미측정'}</span>
        </div>
        <div class="kpi-box">
          <span class="kpi-label">균열 동료 딜증 · 유지력</span>
          <span class="kpi-value" style="font-size:15px">${r?.amp?.value != null ? fmtSignedPct(r.amp.value) : '—'} / ${fmtPct(r?.sustain?.value, 1)}</span>
          <span class="kpi-sub">${esc(r?.amp?.settingName || r?.amp?.reason || '선별 평균')}</span>
        </div>
        <div class="kpi-box">
          <span class="kpi-label">월드 보스 180초 중립</span>
          <span class="kpi-value">${hero.partyRole === 'healer' ? fmtSignedPct(w?.avgTotalContribPct ?? w?.avgAmpPct) : fmtDps(w?.bestSoloDps)}</span>
          <span class="kpi-sub">${hero.partyRole === 'healer' && w ? `순수 딜증 ${fmtSignedPct(w.avgAmpPct)} · 단독 ${fmtDps(w.bestSoloDps)}` : (w ? `점수 ${fmtScore(w.voxelScore)} · 특성 #${w.aspectRank ?? '—'}` : '미측정')}</span>
        </div>
      </div>

      <section class="panel">
        <nav class="tab-bar" aria-label="캐릭터 상세 탭">
          ${TABS.map(tab => `
            <a class="tab-link" href="${esc(nav.href('캐릭터', hero.id, { '탭': tab }))}" ${tab === activeTab ? 'aria-current="page"' : ''}>${esc(tab)}</a>
          `).join('')}
        </nav>
        <div id="detail-tab-body" style="padding:14px">
          <div class="empty-box"><p>상세 데이터를 불러오는 중입니다...</p></div>
        </div>
      </section>
    </div>`;

  main.querySelector('#detail-compare-btn')?.addEventListener('click', e => {
    store.toggleCompare(hero.id);
    const active = store.compareIds.includes(hero.id);
    e.currentTarget.setAttribute('aria-pressed', String(active));
    e.currentTarget.textContent = active ? '비교함 담김 ✓' : '+ 비교함';
  });

  main.querySelector('#detail-party-pin')?.addEventListener('click', () => {
    store.partyFilter.include = [hero.id];
    store.partyFilter.page = 1;
  });

  const detailSim = ctx.hasSimData ? await loadHeroDetailSim(hero.id, engMode) : null;
  const body = main.querySelector('#detail-tab-body');
  if (!body) return;

  if (activeTab === '빌드') {
    renderBuildsTab(body, ctx, hero, detailSim);
  } else if (activeTab === '스킬 투자') {
    renderInvestmentTab(body, ctx, hero, detailSim);
  } else if (activeTab === '전용 고유 옵션') {
    renderExclusiveOptionsTab(body, ctx, hero, detailSim);
  } else if (activeTab === '스킬·노드 옵션') {
    renderSkillsNodesTab(body, ctx, hero);
  } else if (activeTab === '장비') {
    renderGearStatsTab(body, ctx, hero, nav);
  }
}

function renderBuildsTab(host, ctx, hero, detailSim) {
  const is1Eng = ctx.engravingMode === 1;
  if (!detailSim || !detailSim.objectives) {
    host.innerHTML = `
      <div class="notice-banner">
        <div>
          <strong>${is1Eng ? '각인 1개 (본체 단독) · 목적별 TOP10 시뮬레이션 대기 중' : '목적별 TOP10 · 최적 빌드 시뮬레이션 대기 중'}</strong>
          <p style="margin-top:4px;color:var(--ink-secondary)">시나리오 B 본측정 산출물이 연결되면 본인 DPS · 파티 유지력 · 동료 딜증 · 상위 파티 출전 네 목적별 TOP10(S 1~3위 / A 4~10위)과 동축 출전 막대, 실제 4스킬·${is1Eng ? '단독 각인' : '3각인'}·근거 편성 링크가 표시됩니다.</p>
        </div>
      </div>`;
    return;
  }

  const objectives = [
    ['topParty', '상위 파티 출전 TOP10', 'count'],
    ['dps', '본인 DPS TOP10', 'dps'],
    ['amp', '동료 딜증 TOP10', 'ampPct'],
    ['sustain', '파티 유지력 TOP10', 'pct'],
  ];
  let currentObj = 'topParty';

  function paintObjectives() {
    const [, label, unit] = objectives.find(([k]) => k === currentObj);
    const list = detailSim.objectives[currentObj] || [];
    const maxVal = Math.max(1e-9, ...list.map(x => Math.abs(Number(x.score) || 0)));

    host.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:14px">
        <div class="toolbar" style="background:var(--bg-canvas)">
          <div class="toolbar-group" role="group" aria-label="목적별 TOP10 선택">
            ${objectives.map(([key, title]) => `
              <button type="button" class="seg-btn" data-obj-key="${key}" aria-pressed="${key === currentObj}">${title.replace(' TOP10', '')}</button>
            `).join('')}
          </div>
          <span class="toolbar-spacer"></span>
          <span style="font-size:11.5px;color:var(--ink-muted)">S: 1~3위 · A: 4~10위 (공동 경쟁 순위 · 행 클릭 시 우측 인스펙터에서 근거 확인)</span>
        </div>

        ${list.length ? `
          <div class="table-scroll">
            <table class="data-grid responsive-cards" aria-label="${esc(label)}">
              <thead>
                <tr>
                  <th scope="col">순위 · 등급</th>
                  <th scope="col">${is1Eng ? '세팅 · 장착 4스킬 · 단독 각인' : '세팅 · 장착 4스킬 · 3각인'}</th>
                  <th scope="col" class="num-col">목적 점수 (동축)</th>
                  <th scope="col" class="num-col">채택 / 시도 편성</th>
                  <th scope="col" class="num-col">SP</th>
                </tr>
              </thead>
              <tbody>
                ${list.map((b, idx) => {
                  const pct = unit === 'count'
                    ? Math.min(100, Number(b.top100Weight ?? b.score ?? 0))
                    : unit === 'pct'
                      ? Math.min(100, Number(b.score ?? 0))
                      : Math.min(100, (Math.abs(Number(b.score) || 0) / maxVal) * 100);
                  const valText = unit === 'dps'
                    ? fmtDps(b.score)
                    : unit === 'ampPct'
                      ? fmtSignedPct(b.score, 2)
                      : unit === 'pct'
                        ? fmtPct(b.score, 2)
                        : `${fmtCount(b.score)} / 100`;
                  return `
                    <tr class="selectable" data-build-idx="${idx}" tabindex="0">
                      <td data-label="순위 · 등급">
                        <div style="display:flex;align-items:center;gap:6px">
                          <span class="num">#${esc(b.rank ?? idx + 1)}</span>
                          ${tierBadge(b.tier, label)}
                          ${b.tieCount > 1 ? `<span class="code-id">동률 ${b.tieCount}</span>` : ''}
                        </div>
                      </td>
                      <td class="card-span-2" data-label="세팅 · 장착">
                        <div style="display:flex;flex-direction:column;gap:4px">
                          <div style="font-weight:700">${esc(b.settingName || shortBuildId(b.memberBuildId))} <span class="code-id" title="${esc(b.memberBuildId)}">#${esc(shortBuildId(b.memberBuildId))}</span></div>
                          <div style="font-size:11.5px;color:var(--ink-secondary)">
                            ${(b.skills || []).map(s => `${s.slot}.${esc(s.name || s.id)}${s.branch && s.branch !== '0' ? `(${esc(formatBranchCode(s.branch))})` : ''}`).join(' · ')}
                          </div>
                          <div style="font-size:11px;color:var(--ink-muted)">
                            ${is1Eng ? '단독 각인' : '각인'}: ${(b.engravings || []).map(e => `${esc(e.name || e.id)}[${esc(fmtEngravingSlot(e.slot))}]`).join(' · ') || '—'}
                          </div>
                        </div>
                      </td>
                      <td class="num-col" data-label="목적 점수">
                        ${b.score != null ? coaxialBarHtml(pct, valText, b.tier === 'S' ? 'tier-S' : b.tier === 'A' ? 'tier-A' : '') : `<span class="metric-val muted">${esc(b.reason || '보류')}</span>`}
                      </td>
                      <td class="num-col" data-label="채택 / 시도 편성">
                        <span class="num">${fmtInt(b.adoptedFormations)} / ${fmtInt(b.triedFormations)}</span>
                      </td>
                      <td class="num-col" data-label="SP">
                        <span class="num">${esc(b.spUsed ?? '—')}/${esc(b.spMax ?? 98)}</span>
                      </td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>` : `
          <div class="empty-box"><p>이 목적에 적격한 TOP10 빌드가 없습니다 (표본 부족 또는 0 이하 보류).</p></div>`}

        ${detailSim.worldBoss?.soloTop10?.length || detailSim.worldBoss?.duoPairs?.length ? `
          <div class="insp-section" id="wb-detail-section">
            <h3>월드 보스 180초 중립 상세 기록</h3>
            ${detailSim.worldBoss.soloTop10?.length ? (() => {
              const isHealer = hero.partyRole === 'healer';
              return `
              <div class="table-scroll">
                <table class="data-grid" aria-label="월드 보스 180초 상위 빌드">
                  <thead>
                    <tr>
                      <th>순위</th>
                      <th>빌드 ID · 세팅</th>
                      <th class="num-col">${isHealer ? '총 기여 (%)' : '180초 본체 DPS'}</th>
                      <th class="num-col">${isHealer ? '순수 딜증 · 본인 DPS' : '생존 / 종료'}</th>
                      <th class="num-col">SP</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${detailSim.worldBoss.soloTop10.slice(0, 5).map((b, i) => {
                      const totVal = b.avgTotalContribPct ?? b.avgAmpPct;
                      const mainMetric = isHealer
                        ? (totVal != null ? `<span class="metric-val ${totVal > 0 ? 'positive' : totVal < 0 ? 'negative' : ''}">${fmtSignedPct(totVal, 2)}</span>` : '—')
                        : `<span class="metric-val">${fmtDps(b.dps ?? b.score)}</span>`;
                      const subMetric = isHealer
                        ? `${b.avgAmpPct != null ? fmtSignedPct(b.avgAmpPct, 2) : '—'} / ${b.avgDuoSelfDps != null ? fmtDps(b.avgDuoSelfDps) : `${b.commonDealersCount ?? 23}명`}`
                        : (b.outcome === 'wipe' && b.wipeSec != null ? `전멸 ${Number(b.wipeSec).toFixed(1)}초` : '180초 완주');
                      return `
                      <tr>
                        <td class="num">#${esc(b.rank ?? i + 1)} ${tierBadge(b.tier)}</td>
                        <td><strong>${esc(b.settingName || shortBuildId(b.memberBuildId))}</strong> <span class="code-id" title="${esc(b.memberBuildId)}">#${esc(shortBuildId(b.memberBuildId))}</span></td>
                        <td class="num-col num">${mainMetric}</td>
                        <td class="num-col num" style="color:var(--ink-secondary)">${esc(subMetric)}</td>
                        <td class="num-col num">${esc(b.spUsed ?? '—')}/${esc(b.spMax ?? 98)}</td>
                      </tr>`;
                    }).join('')}
                  </tbody>
                </table>
              </div>
              ${isHealer && detailSim.worldBoss.pureSoloTop5?.length ? `
              <h4 style="margin:12px 0 6px;font-size:12.5px;color:var(--ink-secondary)">보조 단독 180초 본인 DPS TOP5</h4>
              <div class="table-scroll">
                <table class="data-grid" aria-label="보조 단독 180초 본인 DPS TOP5">
                  <thead>
                    <tr><th>순위</th><th>빌드 ID · 세팅</th><th class="num-col">단독 180초 DPS</th><th class="num-col">생존 / 종료</th><th class="num-col">SP</th></tr>
                  </thead>
                  <tbody>
                    ${detailSim.worldBoss.pureSoloTop5.map((b, i) => `
                      <tr>
                        <td class="num">#${esc(b.rank ?? i + 1)} ${tierBadge(b.tier)}</td>
                        <td><strong>${esc(b.settingName || shortBuildId(b.memberBuildId))}</strong> <span class="code-id" title="${esc(b.memberBuildId)}">#${esc(shortBuildId(b.memberBuildId))}</span></td>
                        <td class="num-col num"><span class="metric-val">${fmtDps(b.dps)}</span></td>
                        <td class="num-col num" style="color:var(--ink-secondary)">180초 완주</td>
                        <td class="num-col num">${esc(b.spUsed ?? '—')}/${esc(b.spMax ?? 98)}</td>
                      </tr>`).join('')}
                  </tbody>
                </table>
              </div>` : ''}`;
            })() : ''}
            ${detailSim.worldBoss.duoPairs?.length ? `
              <div class="table-scroll" style="margin-top:8px">
                <table class="data-grid">
                  <thead><tr><th>대조 짝</th><th>딜러 · 보조</th><th class="num-col">단독 DPS</th><th class="num-col">동행 딜러 DPS</th><th class="num-col">보조 본인 DPS</th><th class="num-col">총 기여 (순수 딜증)</th></tr></thead>
                  <tbody>
                    ${detailSim.worldBoss.duoPairs.slice(0, 8).map(p => {
                      const tot = p.totalContribPct ?? p.ampPct;
                      return `
                      <tr>
                        <td><span class="code-id">${esc(p.pairId)}</span></td>
                        <td>${esc(ctx.heroesById.get(p.dealerId)?.name || p.dealerId)} + ${esc(ctx.heroesById.get(p.supportId)?.name || p.supportId)}</td>
                        <td class="num-col num">${fmtDps(p.soloDps)}</td>
                        <td class="num-col num">${fmtDps(p.duoDps)}</td>
                        <td class="num-col num">${p.supportOwnDps != null ? fmtDps(p.supportOwnDps) : '—'}</td>
                        <td class="num-col"><div class="metric-stack"><span class="metric-val ${tot > 0 ? 'positive' : 'negative'}">${fmtSignedPct(tot, 2)}</span>${p.totalContribPct != null ? `<span class="metric-sub">순수 ${fmtSignedPct(p.ampPct, 2)}</span>` : ''}</div></td>
                      </tr>`;
                    }).join('')}
                  </tbody>
                </table>
              </div>` : ''}
          </div>` : ''}
      </div>`;

    host.querySelectorAll('[data-obj-key]').forEach(btn => {
      btn.addEventListener('click', () => {
        currentObj = btn.dataset.objKey;
        paintObjectives();
      });
    });

    host.querySelectorAll('tbody tr[data-build-idx]').forEach(tr => {
      tr.addEventListener('click', () => {
        const b = list[Number(tr.dataset.buildIdx)];
        if (b) store.inspect({ type: 'build', id: b.memberBuildId, data: { hero, objectiveLabel: label, build: b } });
      });
    });
  }

  paintObjectives();
}

function renderInvestmentTab(host, ctx, hero, detailSim) {
  const is1Eng = ctx.engravingMode === 1;
  const inv = hero.investment;
  const skMap = new Map((hero.skills || []).map(s => [s.id, s]));
  const repBuild = detailSim?.objectives?.topParty?.[0] || detailSim?.objectives?.dps?.[0] || null;
  const skillCombos = Array.isArray(detailSim?.skillCombos) ? detailSim.skillCombos : [];

  let comboSort = hero.partyRole === 'healer' ? 'riftAmpPct' : 'riftDps';
  let comboDir = 'desc';

  function renderCombosSection() {
    if (!skillCombos.length) {
      return `
        <div class="notice-banner">
          <div>
            <strong>전수 합법 스킬 조합 시뮬레이션 대기 중 (${fmtInt(inv?.compatibleSkillSets?.length)}개 후보)</strong>
            <p style="margin-top:4px;color:var(--ink-secondary)">99레벨 장착·발동 조건을 충족하는 모든 합법 스킬 조합(전체 1,190개)의 균열 DPS·유지력·딜증·월보 DPS·추천 분기·${is1Eng ? '최적 단독 각인' : '최적 3각인'} 비교표가 본측정 완료 시 표시됩니다.</p>
          </div>
        </div>`;
    }

    const sorted = [...skillCombos].sort((a, b) => {
      if (comboSort === 'rank') return compareNumbers(a.rank, b.rank, comboDir === 'desc' ? 'asc' : 'desc');
      return compareNumbers(a[comboSort], b[comboSort], comboDir);
    });

    return `
      <section class="panel" style="background:var(--bg-rail)">
        <div class="panel-head">
          <h2>합법 스킬 조합 전수 순위표 ${engravingModePillHtml(ctx.engravingMode)} <span class="count-pill">${sorted.length}개 전수 실측</span></h2>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--ink-secondary)">
              정렬
              <select id="combo-sort-select" class="filter-select" style="height:30px">
                <option value="rank" ${comboSort === 'rank' ? 'selected' : ''}>종합 순위</option>
                <option value="riftDps" ${comboSort === 'riftDps' ? 'selected' : ''}>균열 DPS</option>
                <option value="riftAmpPct" ${comboSort === 'riftAmpPct' ? 'selected' : ''}>균열 딜증 (%)</option>
                <option value="riftSustain" ${comboSort === 'riftSustain' ? 'selected' : ''}>균열 유지력 (%)</option>
                <option value="wbDps" ${comboSort === 'wbDps' ? 'selected' : ''}>월드 보스 DPS</option>
                <option value="wbAmpPct" ${comboSort === 'wbAmpPct' ? 'selected' : ''}>월드 보스 딜증 (%)</option>
              </select>
            </label>
          </div>
        </div>
        <div class="panel-note">
          <span>행 클릭 시 우측 근거 인스펙터에서 4스킬·추천 분기·${is1Eng ? '최적 단독 각인(본체 1개)' : '최적 3각인'}·패시브·원판 runId를 확인합니다.</span>
        </div>
        <div class="table-scroll">
          <table class="data-grid responsive-cards" aria-label="합법 스킬 조합 전수 순위표">
            <thead>
              <tr>
                <th scope="col">순위 · 티어</th>
                <th scope="col">${is1Eng ? '4스킬 조합 · 추천 분기 · 최적 단독 각인' : '4스킬 조합 · 추천 분기 · 최적 3각인'}</th>
                <th scope="col" class="num-col">균열 DPS</th>
                <th scope="col" class="num-col">유지력</th>
                <th scope="col" class="num-col">균열 딜증</th>
                <th scope="col" class="num-col">월보 DPS / 딜증</th>
                <th scope="col" class="num-col">SP</th>
              </tr>
            </thead>
            <tbody>
              ${sorted.map((c, idx) => {
                const engs = (c.bestEngravings || []).map(e => e.name || e.id || e).join(' · ');
                return `
                  <tr class="selectable" data-combo-idx="${idx}" tabindex="0">
                    <td data-label="순위 · 티어">
                      <div style="display:flex;align-items:center;gap:6px">
                        <span class="num">#${esc(c.rank ?? idx + 1)}</span>
                        ${tierBadge(c.tier, '스킬 조합')}
                      </div>
                    </td>
                    <td class="card-span-2" data-label="4스킬 · 분기 · 각인">
                      <div style="display:flex;flex-direction:column;gap:4px">
                        <div style="display:flex;flex-wrap:wrap;gap:5px;align-items:center">
                          ${(c.skills || []).map(s => `
                            <span style="display:inline-flex;align-items:center;gap:4px;padding:2px 6px;background:var(--bg-canvas);border:1px solid var(--border-subtle);border-radius:4px;font-size:11.5px">
                              ${skillIconHtml(s.id, s.name || skMap.get(s.id)?.name, 'sm', ctx.iconMap)}
                              <strong>${esc(s.name || skMap.get(s.id)?.name || s.id)}</strong>
                              ${s.branch && s.branch !== '0' ? `<span style="color:var(--accent-crystal);font-size:10.5px">(${esc(formatBranchCode(s.branch, skMap.get(s.id)))})</span>` : ''}
                            </span>`).join('')}
                        </div>
                        ${engs ? `<div class="combo-engraving-line" data-eng-count="${(c.bestEngravings || []).length}" style="font-size:11px;color:var(--ink-muted)">${is1Eng ? '최적 단독 각인' : '최적 3각인'}: ${esc(engs)}</div>` : ''}
                      </div>
                    </td>
                    <td class="num-col num" data-label="균열 DPS">${fmtDps(c.riftDps)}</td>
                    <td class="num-col num" data-label="균열 유지력">${fmtPct(c.riftSustain, 1)}</td>
                    <td class="num-col" data-label="균열 딜증">
                      <span class="metric-val ${c.riftAmpPct > 0 ? 'positive' : ''}">${c.riftAmpPct != null ? fmtSignedPct(c.riftAmpPct, 2) : '—'}</span>
                    </td>
                    <td class="num-col" data-label="월보 성적">
                      <div class="metric-stack">
                        <span class="metric-val">${c.wbDps != null ? fmtDps(c.wbDps) : (c.wbAmpPct != null ? fmtSignedPct(c.wbAmpPct, 2) : '—')}</span>
                        ${c.wbDps != null && c.wbAmpPct != null ? `<span class="metric-sub">딜증 ${fmtSignedPct(c.wbAmpPct, 1)}</span>` : ''}
                      </div>
                    </td>
                    <td class="num-col num" data-label="SP">${esc(c.spUsed ?? '—')}</td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </section>`;
  }

  function paint() {
    host.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:14px">
        ${repBuild ? `
          <div class="insp-section">
            <h3>대표 장착 4슬롯 · 99레벨 (${esc(repBuild.spUsed ?? '—')} / ${esc(repBuild.spMax ?? 98)} SP) <span class="code-id">${esc(repBuild.memberBuildId)}</span></h3>
            <div class="loadout-grid">
              ${(repBuild.skills || []).map(s => `
                <div class="loadout-slot">
                  <div class="slot-head">
                    ${skillIconHtml(s.id, s.name, '', ctx.iconMap)}
                    <div>
                      <div class="slot-num">슬롯 ${s.slot}${s.slot === 4 ? ' · 궁극기' : ''}</div>
                      <div class="slot-name">${esc(s.name || skMap.get(s.id)?.name || s.id)}</div>
                    </div>
                  </div>
                  <div class="branch-list">
                    <span>랭크: <strong class="num">${esc(s.rank ?? 10)}</strong></span>
                    <span>갈림: ${esc(formatBranchCode(s.branch, skMap.get(s.id)))}</span>
                  </div>
                </div>`).join('')}
            </div>
          </div>` : ''}

        ${renderCombosSection()}

        <div style="font-size:12.5px;color:var(--ink-secondary)">
          ${esc(hero.name)} · ${inv?.level ?? 99}레벨 · 획득 <strong>${inv?.earnedSP ?? 98} SP</strong> · 장착·발동 조건 충족 조합 <strong>${fmtInt(inv?.compatibleSkillSets?.length)}개</strong> (슬롯 순서 구별 ${fmtInt(inv?.orderedActiveLoadouts)}개)
        </div>

        <div class="table-scroll">
          <table class="data-grid responsive-cards" aria-label="스킬별 분기 및 최대 랭크">
            <thead>
              <tr>
                <th scope="col">스킬</th>
                <th scope="col" class="num-col">최대 랭크</th>
                <th scope="col" class="num-col">첫/양쪽 분기</th>
                <th scope="col">분기 선택지 및 효과 (480분기 원문)</th>
              </tr>
            </thead>
            <tbody>
              ${(inv?.skills || []).map(s => `
                <tr>
                  <td data-label="스킬">
                    <div style="display:flex;align-items:center;gap:8px">
                      ${skillIconHtml(s.id, s.name, 'sm', ctx.iconMap)}
                      <div><strong>${esc(s.name)}</strong><br><span class="code-id">${esc(s.id)}</span></div>
                    </div>
                  </td>
                  <td class="num-col num" data-label="최대 랭크">${esc(s.maxRank)}</td>
                  <td class="num-col num" data-label="분기 해금">${esc(s.oneBranchRank)} / ${esc(s.bothBranchesRank)}</td>
                  <td class="card-span-2" data-label="분기 선택지">
                    <div style="display:flex;flex-direction:column;gap:5px">
                      ${(s.branchOptions || []).map(b => `
                        <div style="display:flex;align-items:flex-start;gap:6px;font-size:12px">
                          ${b.icon ? `<img class="skill-icon sm" src="${esc(b.icon)}" alt="" loading="lazy" onerror="this.remove()">` : ''}
                          <div>
                            <strong style="color:var(--accent-crystal)">${esc(b.name)}</strong>
                            ${b.description ? `<span style="color:var(--ink-secondary)"> — ${esc(b.description)}</span>` : ''}
                          </div>
                        </div>`).join('')}
                    </div>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>

        ${inv?.compatibleSkillSets?.length ? `
          <details class="insp-section">
            <summary style="cursor:pointer;font-weight:700;font-size:12.5px">장착 가능한 합법 스킬 조합 원장 ${inv.compatibleSkillSets.length}개 보기</summary>
            <div class="table-scroll" style="margin-top:8px">
              <table class="data-grid">
                <thead><tr><th>일반 3개 + 궁극기 1개</th><th class="num-col">분기 제외 SP</th><th class="num-col">전체 분기 SP</th></tr></thead>
                <tbody>
                  ${inv.compatibleSkillSets.map(s => `
                    <tr>
                      <td>${s.actives.map(id => esc(skMap.get(id)?.name || id)).join(' · ')}</td>
                      <td class="num-col num">${esc(s.spWithoutBranches)}</td>
                      <td class="num-col num">${esc(s.spAllBranches)}</td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>
          </details>` : ''}
      </div>`;

    host.querySelector('#combo-sort-select')?.addEventListener('change', e => {
      comboSort = e.target.value;
      paint();
    });

    if (skillCombos.length) {
      const sorted = [...skillCombos].sort((a, b) => {
        if (comboSort === 'rank') return compareNumbers(a.rank, b.rank, comboDir === 'desc' ? 'asc' : 'desc');
        return compareNumbers(a[comboSort], b[comboSort], comboDir);
      });
      host.querySelectorAll('tbody tr[data-combo-idx]').forEach(tr => {
        tr.addEventListener('click', () => {
          const combo = sorted[Number(tr.dataset.comboIdx)];
          if (combo) store.inspect({ type: 'combo', id: combo.comboId, data: { hero, combo } });
        });
      });
    }
  }

  paint();
}

function renderExclusiveOptionsTab(host, ctx, hero, detailSim) {
  const is1Eng = ctx.engravingMode === 1;
  const options = hero.exclusiveOptions || [];
  const skMap = new Map((hero.skills || []).map(s => [s.id, s.name]));
  const engStatMap = new Map((detailSim?.engravingStats || []).map(e => [e.id, e]));

  let mode = is1Eng ? 'intrinsic' : 'engraving'; // 'intrinsic' | 'engraving'
  let grade = is1Eng ? '8' : '7';
  let awaken = 5;
  let compareAllAwaken = false;

  function paint() {
    const validGrades = mode === 'engraving' ? ['5', '6', '7'] : ['4', '5', '6', '7', '8'];
    if (!validGrades.includes(grade)) grade = validGrades[validGrades.length - 1];

    host.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:12px">
        <div class="toolbar" style="background:var(--bg-canvas)">
          <div class="toolbar-group" role="group" aria-label="적용 위치">
            <button type="button" class="seg-btn" data-opt-mode="intrinsic" aria-pressed="${mode === 'intrinsic'}">무기 본체 (4~8등급)</button>
            <button type="button" class="seg-btn" data-opt-mode="engraving" aria-pressed="${mode === 'engraving'}">추가 각인 (5~7등급 · 0~5각)</button>
          </div>

          <div class="toolbar-group" role="group" aria-label="등급 선택">
            ${validGrades.map(g => `
              <button type="button" class="seg-btn" data-opt-grade="${g}" aria-pressed="${grade === g}">${esc(ctx.catalog.grades?.[g] || `${g}등급`)}</button>
            `).join('')}
          </div>

          ${mode === 'engraving' ? `
            <div class="toolbar-group" role="group" aria-label="각성 단계">
              ${[0, 1, 2, 3, 4, 5].map(a => `
                <button type="button" class="seg-btn" data-opt-aw="${a}" aria-pressed="${awaken === a && !compareAllAwaken}">${a}각</button>
              `).join('')}
            </div>
            <button type="button" class="btn-xs" id="toggle-all-aw" aria-pressed="${compareAllAwaken}">0→5각 성장 비교</button>
          ` : ''}

          <span class="toolbar-spacer"></span>
          <span class="meta-pill engraving-pill ${is1Eng ? 'mode-1' : 'mode-3'}" id="opt-engraving-badge">
            ${is1Eng ? '각인 1개 (본체 단독) 채택률 · DPS Δ 반영' : '각인 3개 (풀세팅) 채택률 · DPS Δ 반영'}
          </span>
        </div>

        <div class="panel" style="background:var(--bg-rail)">
          ${options.map(o => {
            const st = engStatMap.get(o.id);
            const targetSkill = skMap.get(o.skillId) || ctx.catalog.bases?.[o.nativeBases?.[0]] || o.skillId || '전용 무기';
            const text = mode === 'engraving'
              ? o.engravingTextByGradeAndAwakening?.[grade]?.[awaken]
              : o.intrinsicTextByGrade?.[grade];

            return `
              <div class="matrix-card">
                <div class="matrix-head">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                    ${skillIconHtml(o.skillId, targetSkill, 'sm', ctx.iconMap)}
                    <strong style="font-size:14px">${esc(o.name)}</strong>
                    <span class="code-id">${esc(o.id)}</span>
                    <span class="role-pill">${esc(targetSkill)}</span>
                  </div>
                  ${st ? `
                    <div style="display:flex;align-items:center;gap:10px;font-size:12px;flex-wrap:wrap">
                      <span>상위100 채택 <strong class="num" style="color:var(--accent-crystal)">${fmtPct(st.top100AdoptionPct, 1)}</strong></span>
                      ${st.avgDpsDeltaPct != null ? (() => {
                        const dv = Number(st.avgDpsDeltaPct);
                        const dCls = dv > 0 ? 'positive' : dv < 0 ? 'negative' : 'muted';
                        return `<span>평균 DPS Δ <strong class="metric-val ${dCls}">${fmtSignedPct(dv, 2)}</strong></span>`;
                      })() : ''}
                    </div>` : ''}
                </div>

                ${mode === 'engraving' && compareAllAwaken ? `
                  <div class="awaken-grid">
                    ${[0, 1, 2, 3, 4, 5].map(a => `
                      <div class="awaken-cell ${a === awaken ? 'active' : ''}">
                        <strong>${esc(ctx.catalog.grades?.[grade] || grade)} · ${a}각</strong>
                        <div>${esc(o.engravingTextByGradeAndAwakening?.[grade]?.[a] || '수치 미확인')}</div>
                      </div>`).join('')}
                  </div>` : `
                  <p class="matrix-effect">${esc(text || '수치 미확인')}</p>`}
              </div>`;
          }).join('') || '<div class="empty-box"><p>전용 고유 옵션이 없습니다.</p></div>'}
        </div>
      </div>`;

    host.querySelectorAll('[data-opt-mode]').forEach(b => b.addEventListener('click', () => { mode = b.dataset.optMode; paint(); }));
    host.querySelectorAll('[data-opt-grade]').forEach(b => b.addEventListener('click', () => { grade = b.dataset.optGrade; paint(); }));
    host.querySelectorAll('[data-opt-aw]').forEach(b => b.addEventListener('click', () => { awaken = Number(b.dataset.optAw); compareAllAwaken = false; paint(); }));
    host.querySelector('#toggle-all-aw')?.addEventListener('click', () => { compareAllAwaken = !compareAllAwaken; paint(); });
  }

  paint();
}

function renderSkillsNodesTab(host, ctx, hero) {
  const scaling = hero.levelScaling;
  const branchCases = ctx.catalog.branchCases || {};
  const pendingSkills = ctx.catalog.pendingSkills || {};
  const conditionalName = ctx.catalog.conditionalName;

  host.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:14px">
      ${scaling ? `
        <div class="insp-section">
          <h3>P101 레벨별 피해 계수 보정 (1 → ${esc(scaling.fullPowerLevel)}레벨 선형 증가)</h3>
          <div class="table-scroll">
            <table class="data-grid">
              <thead><tr><th>스킬</th><th class="num-col">기본 팩 100 · 1레벨</th><th class="num-col">P101 · 1레벨</th><th class="num-col">P101 · ${esc(scaling.fullPowerLevel)}레벨+</th></tr></thead>
              <tbody>
                ${scaling.skills.map(s => `
                  <tr>
                    <td><strong>${esc(s.name)}</strong></td>
                    <td class="num-col num">${fmtRaw(s.before)}배</td>
                    <td class="num-col num">${fmtRaw(s.after)}배</td>
                    <td class="num-col num">1배</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>` : ''}

      <div class="table-scroll">
        <table class="data-grid responsive-cards" aria-label="캐릭터 스킬 목록">
          <thead>
            <tr>
              <th scope="col" style="min-width:92px">구분</th>
              <th scope="col" style="min-width:170px">스킬</th>
              <th scope="col" class="num-col" style="min-width:66px">해금</th>
              <th scope="col" class="num-col" style="min-width:74px">재사용</th>
              <th scope="col">설명 · 세부 효과</th>
            </tr>
          </thead>
          <tbody>
            ${(hero.skills || []).map(s => {
              const condAlt = conditionalName && s.id === conditionalName.skill
                ? `<div style="font-size:11px;color:var(--accent-crystal);margin-top:2px">${esc(ctx.catalog.bases?.[conditionalName.weapon])} · ${esc(ctx.catalog.grades?.[conditionalName.weaponGrade])} 장착 시 ‘${esc(conditionalName.conditionalName)}’</div>`
                : '';
              const cases = branchCases[s.id]?.conditions;
              const pending = pendingSkills[s.id]
                ? `<p style="color:var(--accent-warning);font-size:12px;margin-top:4px">${esc(typeof pendingSkills[s.id] === 'string' ? pendingSkills[s.id] : '0.15초 간격 판정 10회 (1.35초)')}</p>`
                : '';
              return `
                <tr>
                  <td data-label="구분"><span class="role-pill">${esc(s.type || '스킬')}</span></td>
                  <td data-label="스킬">
                    <div style="display:flex;align-items:center;gap:8px">
                      ${skillIconHtml(s.id, s.name, 'sm', ctx.iconMap)}
                      <div><strong>${esc(s.name)}</strong><br><span class="code-id">${esc(s.id)}</span>${condAlt}</div>
                    </div>
                  </td>
                  <td class="num-col num" data-label="해금 레벨">Lv.${esc(s.level ?? '—')}</td>
                  <td class="num-col num" data-label="기본 재사용">${s.cooldown != null ? `${esc(s.cooldown)}초` : '—'}</td>
                  <td class="card-span-2" data-label="설명 · 효과">
                    <div style="line-height:1.55">${esc(s.summary || '설명 미확인')}</div>
                    ${pending}
                    ${s.effects?.length ? `
                      <details style="margin-top:5px">
                        <summary style="cursor:pointer;font-size:12px;color:var(--accent-crystal)">${esc(s.condition || '세부 효과')} (${s.effects.length})</summary>
                        <ul style="margin-top:4px;padding-left:16px;list-style:disc;font-size:12px;color:var(--ink-secondary)">
                          ${s.effects.map(line => `<li>${esc(line)}</li>`).join('')}
                        </ul>
                      </details>` : ''}
                    ${cases?.length ? `
                      <details style="margin-top:5px">
                        <summary style="cursor:pointer;font-size:12px;color:var(--ink-secondary)">랭크·분기별 원값 조건 (${cases.length}건)</summary>
                        <div class="table-scroll" style="margin-top:4px">
                          <table class="data-grid">
                            <thead><tr><th>랭크</th><th>분기</th><th>수치</th></tr></thead>
                            <tbody>
                              ${cases.map(c => `
                                <tr>
                                  <td class="num">${esc(c.rank)}</td>
                                  <td>${esc((c.branchIds || []).join(' + ') || '무분기')}</td>
                                  <td class="num" style="font-size:11.5px">${Object.entries(c.values || {}).filter(([, v]) => v !== null).map(([k, v]) => `${esc(k)} ${fmtRaw(v)}`).join(' · ')}</td>
                                </tr>`).join('')}
                            </tbody>
                          </table>
                        </div>
                      </details>` : ''}
                  </td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>

      <div class="insp-section">
        <h3>캐릭터 패시브 (${(hero.passives || []).length}개)</h3>
        <div class="table-scroll">
          <table class="data-grid responsive-cards">
            <thead><tr><th>패시브</th><th class="num-col">최대 랭크</th><th>효과</th></tr></thead>
            <tbody>
              ${(hero.passives || []).map(p => `
                <tr>
                  <td data-label="패시브"><strong>${esc(p.name)}</strong></td>
                  <td class="num-col num" data-label="최대 랭크">${esc(p.maxRank ?? '—')}</td>
                  <td class="card-span-2" data-label="효과">${esc(p.text)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>

      ${ctx.catalog.nodes?.length ? `
        <details class="insp-section">
          <summary style="cursor:pointer;font-weight:700;font-size:12.5px">공통 조각상 노드 (${ctx.catalog.nodes.length}개)</summary>
          <div class="table-scroll" style="margin-top:8px">
            <table class="data-grid">
              <thead><tr><th>계열</th><th>이름</th><th>효과</th><th class="num-col">최대 랭크</th></tr></thead>
              <tbody>
                ${ctx.catalog.nodes.map(n => `
                  <tr>
                    <td>${esc(ctx.catalog.nodeBranches?.[n.branch] || n.branch)}</td>
                    <td><strong>${esc(n.name)}</strong></td>
                    <td>${esc(ctx.catalog.nodeTypes?.[n.effect]?.[0] || n.effect)}</td>
                    <td class="num-col num">${esc(n.maxRank)}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </details>` : ''}
    </div>`;
}

function renderGearStatsTab(host, ctx, hero, nav) {
  const stats = hero.baseStats || {};
  const entries = Object.entries(stats).filter(([, v]) => v !== null && v !== undefined);

  host.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:14px">
      <div class="insp-section">
        <h3>전용 무기 · 각인 규칙</h3>
        <p style="font-size:13px;color:var(--ink-secondary)">
          전용 무기 베이스 ID <span class="code-id">${esc(hero.baseWeapon)}</span> (${esc(ctx.catalog.bases?.[hero.baseWeapon] || hero.baseWeapon)}).
          ${esc(ctx.catalog.loadout?.exclusiveWeapon || '')} ${esc(ctx.catalog.loadout?.commonWeapon || '')}
        </p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <a class="btn-ghost" href="${esc(nav.link('캐릭터', hero.id, { '탭': '전용 고유 옵션' }))}">전용 고유 옵션 ${(hero.exclusiveOptions || []).length}개 보기</a>
          <a class="btn-ghost" href="./conversion/index.html#character">이 캐릭터 장비 교체 환산</a>
        </div>
      </div>

      <div class="insp-section">
        <h3>기초 능력치 원값 (${entries.length}개 필드)</h3>
        <div class="stats-grid">
          ${entries.map(([key, val]) => {
            const meta = STAT_LABELS[key];
            const label = meta ? meta[0] : key;
            let formatted;
            if (meta?.[1] === 'bool' || typeof val === 'boolean') {
              formatted = val ? '예' : '아니오';
            } else if (meta?.[2]) {
              formatted = fmtRaw(Number(val) * meta[2]) + meta[1];
            } else {
              formatted = fmtRaw(val) + (meta?.[1] || '');
            }
            return `<div class="stat-tile"><span>${esc(label)}</span><strong>${esc(formatted)}</strong></div>`;
          }).join('')}
        </div>
      </div>
    </div>`;
}
