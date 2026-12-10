/**
 * Voxel.GG v2 — Right 400px Slide-Over Simulation Evidence & Build Inspector
 * Displays representative 4 skills + branches + 3 engravings, top-25% denominators,
 * seed/runId/pairId, golden Godot calibration summary, and raw JSON ledger downloads
 * without leaving the active table or detail screen.
 */

import {
  SLOT_LABELS, esc, avatarHtml, aspectTag, rolePill, tierBadge, skillIconHtml,
  fmtDps, fmtPct, fmtSignedPct, fmtCount, fmtSec, fmtScore, fmtInt,
  shortBuildId, formatBranchCode, fmtEngravingSlot, engravingModePillHtml,
} from '../format.js';
import { store } from '../state.js';
import { loadHeroDetailSim, loadPartiesTop500, loadGoldenCalibration } from '../data-adapter.js';
import { saveStore } from '../save-store.js';

let renderSeq = 0;

function withEngHash(rawHash, engravingMode) {
  if (!rawHash || !rawHash.startsWith('#') || engravingMode !== 1) return rawHash;
  const cut = rawHash.indexOf('?');
  const base = cut < 0 ? rawHash : rawHash.slice(0, cut);
  const params = new URLSearchParams(cut < 0 ? '' : rawHash.slice(cut + 1));
  params.set('각인', '1');
  return `${base}?${params.toString()}`;
}

export async function renderInspector(ctx) {
  const seq = ++renderSeq;
  const heading = document.getElementById('inspector-heading');
  const body = document.getElementById('inspector-body');
  const target = store.inspectorTarget;

  if (!target) {
    heading.textContent = '시뮬 근거 인스펙터';
    body.innerHTML = renderGlobalTelemetry(ctx);
    return;
  }

  if (target.type === 'hero') {
    const hero = ctx.heroesById.get(target.id);
    if (!hero) return;
    const sortMode = target.sortMode || 'rep';
    heading.textContent = `${hero.name} · ${sortMode === 'dps' ? '최고 DPS 빌드' : '시뮬 근거'}`;
    body.innerHTML = renderHeroQuickSkeleton(ctx, hero, target.mode || 'rift', null, null, sortMode);
    bindInspectorActions(body, ctx);

    const [detailSim, golden] = await Promise.all([
      ctx.hasSimData ? loadHeroDetailSim(hero.id, ctx.engravingMode) : Promise.resolve(null),
      ctx.hasSimData ? loadGoldenCalibration(ctx.engravingMode) : Promise.resolve(null),
    ]);
    if (seq !== renderSeq) return;
    body.innerHTML = renderHeroQuickSkeleton(ctx, hero, target.mode || 'rift', detailSim, golden, sortMode);
    bindInspectorActions(body, ctx);
    return;
  }

  if (target.type === 'party') {
    const party = target.data;
    heading.textContent = `편성 근거 · #${party.rank ?? '—'}`;
    body.innerHTML = renderPartyInspector(ctx, party, null);
    bindInspectorActions(body, ctx);

    const top500 = await loadPartiesTop500(ctx.engravingMode);
    if (seq !== renderSeq) return;
    const detail = top500?.[party.id] || null;
    body.innerHTML = renderPartyInspector(ctx, party, detail);
    bindInspectorActions(body, ctx);
    return;
  }

  if (target.type === 'build') {
    const { hero, objectiveLabel, build } = target.data;
    heading.textContent = `${hero.name} · ${objectiveLabel}`;
    body.innerHTML = renderBuildInspector(ctx, hero, objectiveLabel, build);
    bindInspectorActions(body, ctx);
    return;
  }

  if (target.type === 'combo') {
    const { hero, combo } = target.data;
    heading.textContent = `${hero.name} · 스킬 조합 #${combo.rank ?? '—'}`;
    body.innerHTML = renderComboInspector(ctx, hero, combo);
    bindInspectorActions(body, ctx);
    return;
  }

  if (target.type === 'allout-hero') {
    const { hero, summary, bundle } = target.data;
    heading.textContent = `${hero.name} · 총력전 10슬롯`;
    body.innerHTML = renderAlloutHeroInspector(ctx, hero, summary, bundle);
    bindInspectorActions(body, ctx);
    return;
  }

  if (target.type === 'allout-pair8') {
    const { stage, pair } = target.data;
    heading.textContent = `${stage.name} · 8인 비중복 #${pair.rank ?? '—'}`;
    body.innerHTML = renderAlloutPair8Inspector(ctx, stage, pair);
    bindInspectorActions(body, ctx);
    return;
  }

  if (target.type === 'allout-party') {
    const { stage, round, party } = target.data;
    heading.textContent = `${stage.name} · ${round}파티 #${party.rank ?? '—'}`;
    body.innerHTML = renderAlloutPartyInspector(ctx, stage, round, party);
    bindInspectorActions(body, ctx);
    return;
  }

  if (target.type === 'account-item') {
    const { hero, slot, equipped, candidate, analysis } = target.data;
    heading.textContent = `${hero.name} · ${SLOT_LABELS[slot] || slot}`;
    body.innerHTML = renderAccountItemInspector(ctx, hero, slot, equipped, candidate, analysis);
    bindInspectorActions(body, ctx);
    return;
  }

  if (target.type === 'party-conv-floor') {
    const { row, evaluation, members } = target.data;
    heading.textContent = `대균열 ${row.floor}단 · 4인 분석`;
    body.innerHTML = renderPartyConvFloorInspector(ctx, row, evaluation, members);
    bindInspectorActions(body, ctx);
    return;
  }

  if (target.type === 'party-conv-boss') {
    const { bossEval, members } = target.data;
    heading.textContent = `${bossEval.bossName || bossEval.name || bossEval.bossId} · 6인 분석`;
    body.innerHTML = renderPartyConvBossInspector(ctx, bossEval, members);
    bindInspectorActions(body, ctx);
    return;
  }
}

function renderGlobalTelemetry(ctx) {
  const m = ctx.simManifest;
  const is1Eng = ctx.engravingMode === 1;
  const basePath = ctx.simBasePath || './data/sim';
  if (!m) {
    return `
      <div class="inspector-empty">
        <strong>행·편성·빌드를 선택하세요</strong>
        <p>티어표나 조합 목록의 행을 클릭하면 페이지 이동 없이 대표 4스킬·분기·${is1Eng ? '단독 각인' : '3각인'}·시뮬 분모 근거를 바로 확인합니다.</p>
        <p style="font-size:11.5px;margin-top:6px">키보드 <span class="kbd-chip">↑</span> <span class="kbd-chip">↓</span> 고속 탐색 · <span class="kbd-chip">⌘K</span> 통합 점프</p>
      </div>`;
  }
  return `
    <div class="insp-section">
      <h3>시뮬레이션 원장 요약 <span class="code-id">${esc(m.scenario || 'B')}</span></h3>
      <dl class="kv-list">
        <dt>버전</dt><dd>${esc(m.edition)}</dd>
        <dt>각인 기준</dt><dd>${is1Eng ? '각인 1개 (본체 단독)' : '각인 3개 (풀세팅)'}</dd>
        <dt>공통 시드</dt><dd>${esc(m.seed)}</dd>
        <dt>경계 시드</dt><dd>${esc(m.boundarySeed || '11010001')}</dd>
        <dt>총 시뮬 판수</dt><dd>${fmtInt(m.counts?.totalSimRuns)}판</dd>
        <dt>중단(Halt) 판수</dt><dd>${fmtInt(m.counts?.haltedRuns ?? 0)}판</dd>
        <dt>보조 1+ 편성</dt><dd>${fmtInt(m.policy?.eligibleSupportGe1)}개</dd>
        <dt>처리량</dt><dd>${m.throughput?.runsPerSecond ? `${fmtInt(m.throughput.runsPerSecond)}/초` : '—'}</dd>
      </dl>
    </div>
    ${m.goldenSummary ? `
    <div class="insp-section">
      <h3>실게임 골든 교차검증</h3>
      <dl class="kv-list">
        <dt>검산 판수</dt><dd>${fmtInt(m.goldenSummary.totalCases ?? m.goldenSummary.totalPairs)}판</dd>
        <dt>전체 DPS 중앙 오차</dt><dd>${fmtPct(m.goldenSummary.medianDpsErrPct, 2)}</dd>
        <dt>유지력 중앙 오차</dt><dd>${fmtPct(m.goldenSummary.medianSustainErrPp ?? m.goldenSummary.medianSustainErrPct, 2)}</dd>
        <dt>종결 일치율</dt><dd>${fmtPct(m.goldenSummary.outcomeMatchRatePct ?? m.goldenSummary.outcomeMatchRate, 1)}</dd>
      </dl>
    </div>` : ''}
    <div class="insp-section">
      <h3>원장 JSON 다운로드</h3>
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        <a class="btn-xs" href="${esc(basePath)}/manifest.json" target="_blank" rel="noopener">manifest.json</a>
        <a class="btn-xs" href="${esc(basePath)}/golden-calibration.json" target="_blank" rel="noopener">golden-calibration.json</a>
        <a class="btn-xs" href="${esc(basePath)}/evidence-ledger/summary.json" target="_blank" rel="noopener">evidence-summary.json</a>
      </div>
    </div>`;
}

function renderHeroQuickSkeleton(ctx, hero, mode, detailSim, golden, sortMode = 'rep') {
  const isBoss = mode === 'boss';
  const is1Eng = ctx.engravingMode === 1;
  const basePath = ctx.simBasePath || './data/sim';
  const r = hero.rift;
  const w = hero.worldBoss;
  const active = isBoss ? w : r;
  const bestDpsBuild = sortMode === 'dps' ? (active?.bestDpsBuild || null) : null;
  const usingBestDps = Boolean(bestDpsBuild && bestDpsBuild.skills?.length);
  const skillsMap = new Map((hero.skills || []).map(s => [s.id, s]));
  const branchMap = new Map();
  for (const inv of hero.investment?.skills || []) {
    for (const b of inv.branchOptions || []) branchMap.set(b.id, b.name);
  }

  const repSkills = usingBestDps ? bestDpsBuild.skills : (active?.repSkills || []);
  const repBranches = usingBestDps ? bestDpsBuild.branches : (active?.repBranches || []);
  const repEngravings = usingBestDps ? bestDpsBuild.engravings : (active?.repEngravings || []);
  const activeBuildId = usingBestDps ? (bestDpsBuild.memberBuildId || active?.repBuildId) : active?.repBuildId;
  const inCompare = store.compareIds.includes(hero.id);

  const denom = detailSim?.denominators;
  const heroGolden = (golden?.cases || golden?.rows || []).filter(
    c => Array.isArray(c.members) && c.members.includes(hero.id)
  );

  const onSameHeroDetail = decodeURIComponent(location.hash).startsWith(`#캐릭터/${hero.id}`);
  const detailHref = withEngHash(`#캐릭터/${encodeURIComponent(hero.id)}`, ctx.engravingMode);
  const investHref = withEngHash(`#캐릭터/${encodeURIComponent(hero.id)}?탭=${encodeURIComponent('스킬 투자')}`, ctx.engravingMode);
  const partyHref = withEngHash('#조합', ctx.engravingMode);

  return `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
      <div style="display:flex;align-items:center;gap:10px;min-width:0">
        ${avatarHtml(hero, 'md')}
        <div style="min-width:0">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <strong style="font-size:15px">${esc(hero.name)}</strong>
            ${tierBadge(active?.tier, isBoss ? '월드 보스' : '균열')}
            ${engravingModePillHtml(ctx.engravingMode)}
          </div>
          <div style="display:flex;align-items:center;gap:5px;margin-top:3px;flex-wrap:wrap">
            ${rolePill(hero.partyRole)}
            ${aspectTag(hero.aspect)}
          </div>
        </div>
      </div>
    </div>

    <div style="display:flex;gap:6px;flex-wrap:wrap">
      ${onSameHeroDetail
        ? `<a class="btn-primary" style="flex:1" href="${esc(investHref)}">스킬 조합 · 투자</a>`
        : `<a class="btn-primary" style="flex:1" href="${esc(detailHref)}">전체 상세 열기</a>`}
      <button type="button" class="btn-ghost" data-toggle-compare="${esc(hero.id)}" aria-pressed="${inCompare}">
        ${inCompare ? '비교함 담김' : '+ 비교함'}
      </button>
      <a class="btn-ghost" href="${esc(partyHref)}" data-pin-hero="${esc(hero.id)}">포함 조합</a>
    </div>

    <div class="insp-section">
      <h3>${isBoss ? (usingBestDps ? '월드 보스 최고 DPS 빌드 성적' : '월드 보스 180초 중립 성적') : (usingBestDps ? '균열 최고 DPS 빌드 성적' : '균열 선별 평균 성적')} <span class="code-id">${esc(activeBuildId || '미측정')}</span></h3>
      ${isBoss ? `
        <dl class="kv-list">
          <dt>복셀 점수</dt><dd>${fmtScore(w?.voxelScore)}</dd>
          <dt>단독 최고 DPS</dt><dd>${fmtDps(w?.bestSoloDps)}</dd>
          ${hero.partyRole === 'healer' ? `
            <dt>총 기여 상승률</dt><dd>${w?.avgTotalContribPct != null ? fmtSignedPct(w.avgTotalContribPct) : '—'}</dd>
            <dt>순수 동료 딜증</dt><dd>${w?.avgAmpPct != null ? fmtSignedPct(w.avgAmpPct) : '—'}</dd>
            <dt>동행 평균 본인 DPS</dt><dd>${w?.avgDuoSelfDps != null ? fmtDps(w.avgDuoSelfDps) : '—'}</dd>
            <dt>공통 비교 딜러</dt><dd>${w?.commonDealersCount != null ? `${w.commonDealersCount}명` : '—'}</dd>
          ` : `
            <dt>보조 평균 딜증</dt><dd>—</dd>
          `}
          <dt>대표 대조 짝</dt><dd>${esc(w?.bestPairId || '—')}</dd>
        </dl>` : `
        <dl class="kv-list">
          ${r?.bestDpsBuild?.score != null ? `<dt>최고 빌드 DPS</dt><dd><strong>${fmtDps(r.bestDpsBuild.score)}</strong>${r.bestDpsBuild.settingName ? ` <span style="font-size:11px;color:var(--ink-muted)">(${esc(r.bestDpsBuild.settingName)})</span>` : ''}</dd>` : ''}
          <dt>상위100 출전</dt><dd>${r ? `${fmtCount(r.top100Count)} / 100 (${fmtPct(r.top100RatePct)})` : '—'}</dd>
          <dt>본인 DPS (상위25%)</dt><dd>${fmtDps(r?.dps?.value)} ${tierBadge(r?.dps?.tier)}</dd>
          <dt>동료 딜증</dt><dd>${r?.amp?.value != null ? fmtSignedPct(r.amp.value) : esc(r?.amp?.reason || '—')} ${r?.amp?.tier ? tierBadge(r.amp.tier) : ''}</dd>
          <dt>파티 유지력</dt><dd>${fmtPct(r?.sustain?.value, 2)} ${tierBadge(r?.sustain?.tier)}</dd>
          <dt>평균 클리어율</dt><dd>${fmtPct(r?.partyScore?.clearRatePct, 1)}</dd>
        </dl>`}
    </div>

    <div class="insp-section">
      <h3>${usingBestDps ? '최고 DPS 장착 4스킬 · 분기' : '대표 장착 4스킬 · 분기'}</h3>
      ${repSkills.length ? `
        <div style="display:flex;flex-direction:column;gap:6px">
          ${repSkills.map((sid, i) => {
            const sk = skillsMap.get(sid);
            const brNames = formatBranchCode(repBranches[i], sk);
            return `
              <div style="display:flex;align-items:center;gap:8px;padding:6px 8px;background:var(--bg-canvas);border:1px solid var(--border-subtle);border-radius:5px">
                ${skillIconHtml(sid, sk?.name, 'sm', ctx.iconMap)}
                <div style="min-width:0;flex:1">
                  <div style="font-size:12.5px;font-weight:700"><span class="slot-num">${i + 1}</span> ${esc(sk?.name || sid)}</div>
                  <div style="font-size:11px;color:var(--ink-muted)">${esc(brNames)}</div>
                </div>
              </div>`;
          }).join('')}
        </div>` : `<p style="font-size:12px;color:var(--ink-muted)">시뮬레이션 대표 빌드 인계 대기 중입니다.</p>`}
    </div>

    <div class="insp-section" id="inspector-engravings-section">
      <h3>${usingBestDps ? (is1Eng ? '최고 DPS 단독 각인 (본체 1개)' : '최고 DPS 3각인 (본체 + 추가 2소켓)') : (is1Eng ? '대표 단독 각인 (본체 1개 · 추가 각인 없음)' : '대표 3각인 (본체 + 추가 2소켓)')}</h3>
      ${repEngravings.length ? `
        <div style="display:flex;flex-direction:column;gap:5px">
          ${repEngravings.map(e => `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;padding:5px 8px;background:var(--bg-canvas);border:1px solid var(--border-subtle);border-radius:4px">
              <span><strong>${esc(e.name || e.id)}</strong></span>
              <span class="code-id">${esc(fmtEngravingSlot(e.slot))} · ${esc(ctx.catalog.grades?.[e.grade] || (e.grade ? `${e.grade}등급` : ''))}</span>
            </div>`).join('')}
        </div>` : `<p style="font-size:12px;color:var(--ink-muted)">${is1Eng ? '대표 단독 각인 데이터가 아직 없습니다.' : '대표 3각인 데이터가 아직 없습니다.'}</p>`}
    </div>

    ${isBoss ? `
    <div class="insp-section">
      <h3>월드 보스 평가 분모 · 조건</h3>
      <dl class="kv-list">
        <dt>보스 프리셋</dt><dd>바르곤 7단 · 중립 1.00배${ctx.simManifest?.policy?.worldBossInvincible ? ' · 무적' : ''}</dd>
        <dt>관측창</dt><dd>${esc(ctx.simManifest?.policy?.worldBossWindowSec || 180)}초 (소환 적 0)</dd>
        ${ctx.simManifest?.policy?.entrySymmetry ? '<dt>입장 기준</dt><dd>물리·마법 주력공 22,303 대칭</dd>' : ''}
        <dt>비교 방식</dt><dd>${hero.partyRole === 'healer' ? `공통 딜러 ${w?.commonDealersCount ?? 23}명 (딜증 + 본인 DPS 합산)` : '32후보 중 최고 본체 DPS'}</dd>
        <dt>공통 시드</dt><dd>${esc(ctx.simManifest?.seed || 11010000)}</dd>
      </dl>
    </div>` : (denom ? `
    <div class="insp-section">
      <h3>선별 평균 분모 · 검증 근거</h3>
      <dl class="kv-list">
        <dt>적격 편성(보조1+)</dt><dd>${fmtInt(denom.totalEligibleFormations)}개</dd>
        <dt>유효 편성</dt><dd>${fmtInt(denom.validFormations)}개</dd>
        <dt>상위25% 채택 행</dt><dd>${fmtInt(denom.top25AdoptedRows)}행</dd>
        <dt>저성적 제외 행</dt><dd>${fmtInt(denom.lowScoreExcludedRows)}행</dd>
        <dt>표본 부족 편성</dt><dd>${fmtInt(denom.insufficientSampleFormations)}개</dd>
        <dt>중단(Halt) 행</dt><dd>${fmtInt(denom.haltedRows ?? 0)}행</dd>
        <dt>공통 시드</dt><dd>${esc(ctx.simManifest?.seed || 11010000)}</dd>
      </dl>
    </div>` : '')}

    ${heroGolden.length ? `
    <div class="insp-section" id="inspector-golden-section">
      <h3>실게임 골든 대조 (${heroGolden.length}건)</h3>
      ${heroGolden.slice(0, 4).map(c => {
        const gDps = c.godot?.primaryDps ?? c.godot?.dps;
        const sDps = c.sim?.primaryDps ?? c.sim?.dps;
        const errDps = c.err?.dpsPct ?? c.errPct?.dps;
        const matched = c.err?.outcomeMatch;
        return `
        <div style="font-size:11.5px;padding:6px 8px;background:var(--bg-canvas);border:1px solid var(--border-subtle);border-radius:4px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
            <strong>${esc(c.caseId)}</strong>
            <span class="num" style="color:${Math.abs(errDps ?? 0) <= 25 ? 'var(--accent-positive)' : 'var(--accent-warning)'}">${errDps != null ? `DPS ${fmtSignedPct(errDps, 1)}` : '—'}</span>
          </div>
          <div style="color:var(--ink-muted);margin-top:2px;display:flex;justify-content:space-between;gap:6px">
            <span>실게임 ${fmtDps(gDps)} vs 시뮬 ${fmtDps(sDps)}</span>
            <span>${matched === true ? '종결 일치' : matched === false ? '종결 차이' : ''}</span>
          </div>
        </div>`;
      }).join('')}
    </div>` : ''}

    <div class="insp-section">
      <h3>원장 JSON</h3>
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        ${ctx.hasSimData ? `<a class="btn-xs" href="${esc(basePath)}/hero-detail/${esc(hero.id)}.json" target="_blank" rel="noopener">${esc(hero.id)}.json</a>` : ''}
        <a class="btn-xs" href="${esc(basePath)}/manifest.json" target="_blank" rel="noopener">manifest.json</a>
        <a class="btn-xs" href="${esc(basePath)}/golden-calibration.json" target="_blank" rel="noopener">golden-calibration.json</a>
      </div>
    </div>`;
}

function renderPartyInspector(ctx, party, detail) {
  const is1Eng = ctx.engravingMode === 1;
  const members = (party.members || []).map(id => ctx.heroesById.get(id) || { id, name: id, aspect: 'strife', partyRole: 'dps' });
  return `
    <div class="insp-section">
      <h3><span>4인 편성 · 보조 ${esc(party.supportCount)}명 ${tierBadge(party.tier)}</span>${engravingModePillHtml(ctx.engravingMode)}</h3>
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px">
        ${members.map((h, i) => `
          <a href="${esc(withEngHash(`#캐릭터/${encodeURIComponent(h.id)}`, ctx.engravingMode))}" style="display:flex;align-items:center;gap:6px;padding:6px;background:var(--bg-canvas);border:1px solid var(--border-subtle);border-radius:5px">
            ${avatarHtml(h, 'sm')}
            <div style="min-width:0">
              <div style="font-size:12px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${i === 0 ? '★ ' : ''}${esc(h.name)}</div>
              <div style="font-size:10.5px;color:var(--ink-muted)">${h.partyRole === 'healer' ? '보조' : '딜러'}</div>
            </div>
          </a>`).join('')}
      </div>
    </div>

    <div class="insp-section">
      <h3>균열 성과 · 분모</h3>
      <dl class="kv-list">
        <dt>편성 순위</dt><dd>#${fmtInt(party.rank)}</dd>
        <dt>클리어 여부</dt><dd>${party.clear ? '클리어' : `미클리어 (${fmtPct(party.progressPct, 1)})`}</dd>
        <dt>클리어 시간</dt><dd>${party.clear ? fmtSec(party.clearTimeSec) : '—'}</dd>
        <dt>파티 DPS</dt><dd>${fmtDps(party.dps)}</dd>
        <dt>파티 유지력</dt><dd>${fmtPct(party.sustain, 2)}</dd>
        <dt>상위100 가중치</dt><dd>${party.top100Weight ? fmtRawOrPct(party.top100Weight) : '0'}</dd>
        <dt>채택 / 유효 / 시도</dt><dd>${fmtInt(party.adoptedBuilds)} / ${fmtInt(party.validBuilds)} / ${fmtInt(party.triedBuilds)}</dd>
        <dt>대표 빌드 ID</dt><dd>${esc(party.repBuildId || '—')}</dd>
      </dl>
    </div>

    ${detail ? `
    <div class="insp-section">
      <h3>멤버별 대표 장착 · 기여도 <span class="code-id">시드 ${esc(detail.seed)}</span></h3>
      ${(detail.members || []).map(m => {
        const h = ctx.heroesById.get(m.heroId);
        const skMap = new Map((h?.skills || []).map(s => [s.id, s]));
        const skNames = (m.skills || []).map(s => {
          if (typeof s === 'string') return skMap.get(s)?.name || s;
          const br = s.branch && s.branch !== '0' ? `(${s.branch})` : '';
          return `${s.name || skMap.get(s.id)?.name || s.id}${br}`;
        }).join(' · ');
        const engNames = (m.engravings || []).map(e => e.name || e.id).join(' · ');
        return `
          <div style="padding:7px 8px;background:var(--bg-canvas);border:1px solid var(--border-subtle);border-radius:5px;font-size:11.5px;display:flex;flex-direction:column;gap:3px">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <strong>${m.slot}번 · ${esc(m.heroName || h?.name || m.heroId)}</strong>
              <span class="num">${fmtDps(m.dps)} (${fmtPct(m.sharePct, 1)})</span>
            </div>
            <div style="color:var(--ink-secondary)">스킬: ${esc(skNames)}</div>
            ${engNames ? `<div class="party-member-eng" data-eng-count="${(m.engravings || []).length}" style="color:var(--ink-muted)">각인: ${esc(engNames)}${is1Eng ? ' <span style="opacity:.75">(본체 단독)</span>' : ''}</div>` : ''}
            <div style="color:var(--ink-muted)">사망 ${m.deaths ?? 0}회 · 부활 ${m.revives ?? 0}회 · <span class="code-id">#${esc(shortBuildId(m.memberBuildId))}</span></div>
          </div>`;
      }).join('')}
      ${detail.cutoff25 ? `
        <dl class="kv-list" style="margin-top:4px;padding-top:6px;border-top:1px solid var(--border-subtle)">
          <dt>상위 25% 컷</dt><dd>${fmtInt(detail.cutoff25.adoptedCount)} / ${fmtInt(detail.cutoff25.validCount)} 채택</dd>
          <dt>실행 runId</dt><dd>${esc(detail.runId || '—')}</dd>
        </dl>` : ''}
    </div>` : `
    <div class="insp-section">
      <h3>전원 장착 상세</h3>
      <p style="font-size:12px;color:var(--ink-muted)">상위 500편성 외 편성은 경량 인덱스 요약을 표시합니다.</p>
    </div>`}
  `;
}

function fmtRawOrPct(w) {
  return Number(w).toFixed(2).replace(/\.00$/, '');
}

function renderBuildInspector(ctx, hero, objectiveLabel, build) {
  const is1Eng = ctx.engravingMode === 1;
  const skMap = new Map((hero.skills || []).map(s => [s.id, s]));
  return `
    <div class="insp-section">
      <h3>${esc(objectiveLabel)} · #${esc(build.rank ?? '—')} ${tierBadge(build.tier)}</h3>
      <dl class="kv-list">
        <dt>빌드 ID</dt><dd>${esc(build.memberBuildId || '—')}</dd>
        <dt>세팅명</dt><dd>${esc(build.settingName || '—')}</dd>
        <dt>목적 점수</dt><dd>${build.unit === 'dps' ? fmtDps(build.score) : build.unit === 'pct' ? fmtPct(build.score, 2) : build.unit === 'ampPct' ? fmtSignedPct(build.score, 2) : fmtCount(build.score)}</dd>
        <dt>SP 사용</dt><dd>${esc(build.spUsed ?? '—')} / ${esc(build.spMax ?? 98)}</dd>
        <dt>채택 / 시도 편성</dt><dd>${fmtInt(build.adoptedFormations)} / ${fmtInt(build.triedFormations)}</dd>
        ${build.reason ? `<dt>판정 사유</dt><dd>${esc(build.reason)}</dd>` : ''}
      </dl>
    </div>

    <div class="insp-section">
      <h3>장착 4스킬 · 분기</h3>
      ${(build.skills || []).map(s => `
        <div style="display:flex;align-items:center;gap:8px;padding:6px 8px;background:var(--bg-canvas);border:1px solid var(--border-subtle);border-radius:4px">
          ${skillIconHtml(s.id, s.name, 'sm', ctx.iconMap)}
          <div style="min-width:0;flex:1">
            <div style="font-size:12px;font-weight:700"><span class="slot-num">${s.slot}</span> ${esc(s.name || s.id)} <span style="color:var(--ink-muted)">Lv.${esc(s.rank ?? 10)}</span></div>
            <div style="font-size:11px;color:var(--ink-muted)">${esc(formatBranchCode(s.branch, skMap.get(s.id)))}</div>
          </div>
        </div>`).join('')}
    </div>

    <div class="insp-section">
      <h3>${is1Eng ? '패시브 · 단독 각인 (본체 1개)' : '패시브 · 3각인'}</h3>
      <p style="font-size:12px;color:var(--ink-secondary)"><strong>패시브:</strong> ${esc((build.passives || []).map(p => `${p.name || p.id}(${p.rank ?? 10})`).join(' · ') || '—')}</p>
      <div style="display:flex;flex-direction:column;gap:4px">
        ${(build.engravings || []).map(e => `
          <div style="display:flex;justify-content:space-between;font-size:12px;padding:4px 7px;background:var(--bg-canvas);border-radius:4px">
            <span>${esc(e.name || e.id)}</span>
            <span class="code-id">${esc(fmtEngravingSlot(e.slot))} · ${esc(ctx.catalog.grades?.[e.grade] || e.grade || '')}</span>
          </div>`).join('')}
      </div>
    </div>

    ${(build.sampleRunIds?.length || build.samplePartyIds?.length) ? `
    <div class="insp-section">
      <h3>근거 편성 · 원판 ID</h3>
      ${build.samplePartyIds?.length ? `<p style="font-size:11.5px;color:var(--ink-secondary)"><strong>근거 편성:</strong> ${build.samplePartyIds.slice(0, 6).map(id => `<span class="code-id">${esc(id)}</span>`).join(' ')}</p>` : ''}
      ${build.sampleRunIds?.length ? `<p style="font-size:11.5px;color:var(--ink-muted)"><strong>runId:</strong> ${build.sampleRunIds.slice(0, 4).map(id => `<span class="code-id">${esc(id)}</span>`).join(' ')}</p>` : ''}
    </div>` : ''}
  `;
}

function renderComboInspector(ctx, hero, combo) {
  const is1Eng = ctx.engravingMode === 1;
  const skMap = new Map((hero.skills || []).map(s => [s.id, s]));
  const engs = combo.bestEngravings || combo.engravings || [];
  return `
    <div class="insp-section">
      <h3>스킬 조합 #${esc(combo.rank ?? '—')} ${tierBadge(combo.tier, '스킬 조합')} <span class="code-id">${esc(combo.comboId || '')}</span></h3>
      <dl class="kv-list">
        <dt>균열 DPS</dt><dd>${fmtDps(combo.riftDps)}</dd>
        <dt>균열 유지력</dt><dd>${fmtPct(combo.riftSustain, 2)}</dd>
        <dt>균열 동료 딜증</dt><dd>${combo.riftAmpPct != null ? fmtSignedPct(combo.riftAmpPct, 2) : '—'}</dd>
        <dt>월보 180초 DPS</dt><dd>${fmtDps(combo.wbDps)}</dd>
        <dt>월보 보조 딜증</dt><dd>${combo.wbAmpPct != null ? fmtSignedPct(combo.wbAmpPct, 2) : '—'}</dd>
        <dt>사용 SP</dt><dd>${esc(combo.spUsed ?? '—')} / 98</dd>
      </dl>
    </div>

    <div class="insp-section">
      <h3>장착 4스킬 · 추천 분기</h3>
      ${(combo.skills || []).map(s => `
        <div style="display:flex;align-items:center;gap:8px;padding:6px 8px;background:var(--bg-canvas);border:1px solid var(--border-subtle);border-radius:4px">
          ${skillIconHtml(s.id, s.name || skMap.get(s.id)?.name, 'sm', ctx.iconMap)}
          <div style="min-width:0;flex:1">
            <div style="font-size:12px;font-weight:700"><span class="slot-num">${s.slot}</span> ${esc(s.name || skMap.get(s.id)?.name || s.id)} <span style="color:var(--ink-muted)">Lv.${esc(s.rank ?? 10)}</span></div>
            <div style="font-size:11px;color:var(--ink-muted)">${esc(formatBranchCode(s.branch, skMap.get(s.id)))}</div>
          </div>
        </div>`).join('')}
    </div>

    <div class="insp-section">
      <h3>${is1Eng ? '최적 단독 각인 (본체 1개) · 패시브' : '최적 3각인 · 패시브'}</h3>
      <div style="display:flex;flex-direction:column;gap:4px">
        ${engs.map(e => `
          <div style="display:flex;justify-content:space-between;font-size:12px;padding:4px 7px;background:var(--bg-canvas);border-radius:4px">
            <span>${esc(e.name || e.id || e)}</span>
            <span class="code-id">${esc(fmtEngravingSlot(e.slot))}${e.grade ? ` · ${esc(ctx.catalog.grades?.[e.grade] || e.grade)}` : ''}</span>
          </div>`).join('') || '<p style="font-size:12px;color:var(--ink-muted)">각인 정보 없음</p>'}
      </div>
      ${combo.passives?.length ? `<p style="font-size:11.5px;color:var(--ink-secondary);margin-top:4px"><strong>패시브:</strong> ${esc(combo.passives.map(p => typeof p === 'string' ? p : `${p.name || p.id}(${p.rank ?? 10})`).join(' · '))}</p>` : ''}
    </div>

    ${combo.sampleRunIds?.length ? `
    <div class="insp-section">
      <h3>시뮬레이션 원판 ID</h3>
      <p style="font-size:11.5px;color:var(--ink-muted)">${combo.sampleRunIds.slice(0, 6).map(id => `<span class="code-id">${esc(id)}</span>`).join(' ')}</p>
    </div>` : ''}
  `;
}

function renderAlloutHeroInspector(ctx, hero, summary, bundle) {
  const stages = bundle?.stagesMeta || [];
  const getSlot = (sid, r) => summary?.slots?.[`${sid}_${r}`] || summary?.slots?.[`${sid}_r${r}`] || null;
  const rep = summary?.repBuild || null;
  const rep1 = summary?.repBuild1Eng || null;
  const gear = summary?.recommendedGear || null;
  const gearText = [
    gear?.sealName || summary?.recommendedSeal,
    gear?.setName || summary?.recommendedSet,
  ].filter(Boolean).join(' · ') || '—';
  return `
    <div style="display:flex;align-items:center;gap:10px">
      ${avatarHtml(hero, 'md')}
      <div style="min-width:0">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <strong style="font-size:15px">${esc(hero.name)}</strong>
          ${tierBadge(summary?.tier, '총력전')}
          <span class="code-id">점수 ${fmtScore(summary?.alloutScore)}</span>
        </div>
        <div style="display:flex;gap:5px;margin-top:3px;flex-wrap:wrap">
          ${rolePill(hero.partyRole)} ${aspectTag(hero.aspect)}
        </div>
      </div>
    </div>

    <div class="insp-section">
      <h3>총력전 종합 성과</h3>
      <dl class="kv-list">
        <dt>상위 출전 (가중)</dt><dd>${fmtCount(summary?.weightedAppearances ?? summary?.topAppearances)} (원횟수 ${fmtInt(summary?.topAppearances)})</dd>
        ${summary?.pair8Appearances != null ? `<dt>8인 최적 출전</dt><dd>${fmtInt(summary.pair8Appearances)}회</dd>` : ''}
        <dt>커버리지</dt><dd>${fmtInt(summary?.coveredSlots ?? 0)} / 10 슬롯 (${fmtInt(summary?.coveredStages ?? 0)}/5 전장)</dd>
        <dt>최고 / 평균 DPS</dt><dd>${fmtDps(summary?.bestDps)} / ${fmtDps(summary?.avgDps)}</dd>
        <dt>평균 딜증</dt><dd>${summary?.avgAmpPct != null ? fmtSignedPct(summary.avgAmpPct, 2) : '—'}</dd>
        <dt>추천 인장 · 세트</dt><dd>${esc(gearText)}</dd>
      </dl>
      ${gear?.sealReason || gear?.setReason ? `
        <div style="font-size:11px;color:var(--ink-muted);margin-top:2px">
          ${gear.sealReason ? `<div>• ${esc(gear.sealReason)}</div>` : ''}
          ${gear.setReason ? `<div>• ${esc(gear.setReason)}</div>` : ''}
        </div>` : ''}
    </div>

    <div class="insp-section">
      <h3>5×2 전장별 출전 상세</h3>
      <div style="display:flex;flex-direction:column;gap:5px">
        ${stages.map(st => [1, 2].map(r => {
          const sl = getSlot(st.id, r);
          const matchLabel = sl?.matchup === 'weak' ? '약점 1.5×' : sl?.matchup === 'strong' ? '강점 0.5×' : '중립 1.0×';
          const matchColor = sl?.matchup === 'weak' ? 'var(--accent-positive)' : sl?.matchup === 'strong' ? 'var(--accent-negative)' : 'var(--ink-muted)';
          return `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:5px 8px;background:var(--bg-canvas);border:1px solid var(--border-subtle);border-radius:4px;font-size:11.5px">
              <div>
                <strong>${esc(st.name)} ${r}R</strong>
                <span style="color:${matchColor};margin-left:4px">${matchLabel}</span>
              </div>
              <div style="display:flex;align-items:center;gap:6px">
                ${tierBadge(sl?.tier)}
                <span class="num" style="color:var(--ink-secondary)">${sl?.bestTimeSec != null ? fmtSec(sl.bestTimeSec) : '—'}</span>
              </div>
            </div>`;
        }).join('')).join('')}
      </div>
    </div>

    ${rep ? `
    <div class="insp-section">
      <h3>추천 스킬 · 장비 (3각인${rep1 ? ' / 1각인 호환' : ''})</h3>
      <div style="font-size:12px;color:var(--ink-secondary)">
        ${rep.skills ? `<div><strong>스킬:</strong> ${esc(rep.skills.map(s => typeof s === 'string' ? s : `${s.name || s.id}${s.branch && s.branch !== '0' ? `(${s.branch})` : ''}`).join(' · '))}</div>` : ''}
        ${rep.engravings ? `<div style="margin-top:4px"><strong>3각인:</strong> ${esc(rep.engravings.map(e => typeof e === 'string' ? e : (e.name || e.id)).join(' · '))}</div>` : ''}
        ${rep1 ? `<div style="margin-top:4px;color:var(--ink-muted)"><strong>1각인 호환:</strong> ${esc(rep1.engravingName || rep1.settingName || (rep1.engravings || []).map(e => typeof e === 'string' ? e : (e.name || e.id)).join(' · '))}</div>` : ''}
      </div>
    </div>` : ''}

    <div style="display:flex;gap:6px">
      <a class="btn-primary" style="flex:1" href="${esc(withEngHash(`#캐릭터/${encodeURIComponent(hero.id)}`, ctx.engravingMode))}">캐릭터 전체 상세</a>
    </div>`;
}

function renderAlloutPartyMemberCards(ctx, party) {
  const builds = party?.memberBuilds || [];
  if (!builds.length) {
    return (party?.members || []).map((id, i) => {
      const h = ctx.heroesById.get(id) || { id, name: id, aspect: 'strife', partyRole: 'dps' };
      return `
        <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 8px;background:var(--bg-canvas);border:1px solid var(--border-subtle);border-radius:4px;font-size:12px">
          <span>${i === 0 ? '★ ' : ''}${esc(h.name)}</span>
          <span style="color:var(--ink-muted)">${h.partyRole === 'healer' ? '보조' : '딜러'}</span>
        </div>`;
    }).join('');
  }
  return builds.map((mb, idx) => {
    const h = ctx.heroesById.get(mb.heroId) || { id: mb.heroId, name: mb.heroName || mb.heroId };
    const skTxt = (mb.skills || []).map(s => typeof s === 'string' ? s : `${s.name || s.id}${s.branch && s.branch !== '0' ? `(${s.branch})` : ''}`).join(' · ');
    const engTxt = (mb.engravings || []).map(e => typeof e === 'string' ? e : (e.name || e.id)).join(' · ');
    const gearMeta = [
      mb.recommendedGear?.sealName || mb.sealName || mb.seal,
      mb.recommendedGear?.setName || mb.setName || mb.setId,
    ].filter(Boolean).join(' · ');
    return `
      <div style="padding:7px 8px;background:var(--bg-canvas);border:1px solid var(--border-subtle);border-radius:5px;font-size:11.5px;display:flex;flex-direction:column;gap:3px">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <strong>${idx + 1}번 · ${esc(h.name)}</strong>
          ${mb.dps != null ? `<span class="num">${fmtDps(mb.dps)}${mb.sharePct != null ? ` (${fmtPct(mb.sharePct, 1)})` : ''}</span>` : ''}
        </div>
        ${skTxt ? `<div style="color:var(--ink-secondary)">스킬: ${esc(skTxt)}</div>` : ''}
        ${engTxt ? `<div style="color:var(--ink-muted)">각인: ${esc(engTxt)}</div>` : ''}
        ${gearMeta ? `<div style="color:var(--accent-crystal)">장비: ${esc(gearMeta)}</div>` : ''}
      </div>`;
  }).join('');
}

function renderAlloutPair8Inspector(ctx, stage, pair) {
  return `
    <div class="insp-section">
      <h3>${esc(stage.name)} · 비중복 8인 최적 ${tierBadge(pair.tier)}</h3>
      <dl class="kv-list">
        <dt>합산 클리어 시간</dt><dd>${pair.totalClearTimeSec != null ? fmtSec(pair.totalClearTimeSec) : '—'}</dd>
        <dt>합산 DPS</dt><dd>${fmtDps(pair.combinedDps)}</dd>
        <dt>간편성 점수</dt><dd>${pair.simplicityScore != null ? `${Math.round(pair.simplicityScore)}점` : '—'}</dd>
        <dt>무사망 클리어율</dt><dd>${pair.noDeathRatePct != null ? fmtPct(pair.noDeathRatePct, 1) : '—'}</dd>
      </dl>
    </div>
    <div class="insp-section">
      <h3>1파티 (약점 ${esc(stage.slot1?.weakName || '')}) · ${pair.party1?.clearTimeSec != null ? fmtSec(pair.party1.clearTimeSec) : '—'}</h3>
      ${renderAlloutPartyMemberCards(ctx, pair.party1)}
    </div>
    <div class="insp-section">
      <h3>2파티 (약점 ${esc(stage.slot2?.weakName || '')}) · ${pair.party2?.clearTimeSec != null ? fmtSec(pair.party2.clearTimeSec) : '—'}</h3>
      ${renderAlloutPartyMemberCards(ctx, pair.party2)}
    </div>`;
}

function renderAlloutPartyInspector(ctx, stage, round, party) {
  const slotMeta = round === 1 ? stage.slot1 : stage.slot2;
  return `
    <div class="insp-section">
      <h3>${esc(stage.name)} ${round}파티 · 약점 ${esc(slotMeta?.weakName || '')}</h3>
      <dl class="kv-list">
        <dt>클리어 / 진행</dt><dd>${party.clear && party.clearTimeSec != null ? fmtSec(party.clearTimeSec) : (party.progressPct != null ? `진행 ${fmtPct(party.progressPct, 1)}` : '—')}</dd>
        <dt>파티 DPS</dt><dd>${fmtDps(party.partyDps ?? party.dps)}</dd>
        <dt>유지력</dt><dd>${party.sustainPct != null ? fmtPct(party.sustainPct, 1) : '—'}</dd>
        <dt>간편성 점수</dt><dd>${party.simplicityScore != null ? `${Math.round(party.simplicityScore)}점 (${esc(party.simplicityLabel || '')})` : '—'}</dd>
        <dt>사망 / 부활</dt><dd>${fmtInt(party.totalDeaths ?? party.deaths ?? 0)} / ${fmtInt(party.totalRevives ?? party.revives ?? 0)}</dd>
        ${party.compat1Eng ? `<dt>1각인 호환</dt><dd>${party.compat1Eng.clear ? `클리어 ${fmtSec(party.compat1Eng.clearTimeSec)}` : `진행 ${fmtPct(party.compat1Eng.progressPct, 1)}`}</dd>` : ''}
      </dl>
    </div>
    <div class="insp-section">
      <h3>전원 스킬 · 각인 · 인장 세팅</h3>
      ${renderAlloutPartyMemberCards(ctx, party)}
    </div>`;
}

function renderWeaponUniqueDetailChipsHtml(details) {
  if (!Array.isArray(details) || !details.length) return '';
  return `<div class="wu-pill-row" style="margin-top:4px">${details.map(d => {
    const src = d.source === 'engraving' ? '각인' : '본체';
    const titleText = `${d.name} (${src})${d.note ? ` — ${d.note}` : ''}`;
    if (!d.active) {
      const reason = d.inactiveReason === '연결 스킬 미장착' ? '연결 스킬 미장착 (0%)' : `${d.inactiveReason || '미발동'} (0%)`;
      return `<span class="wu-pill is-warn" title="${esc(titleText)}">${esc(d.name)} · ${esc(reason)}</span>`;
    }
    const d120 = Number(d.delta120Pct ?? 0);
    const pAmp = Number(d.partyAmp120Pct ?? 0);
    if (d.category === 'amp') {
      return `<span class="wu-pill is-amp" title="${esc(titleText)}">${esc(src)} · ${esc(d.name)} 파티 딜증 +${pAmp.toFixed(1)}%</span>`;
    }
    if (d.category === 'sustain' || d.category === 'utility') {
      const cls = d.category === 'sustain' ? 'is-sustain' : 'is-util';
      const lbl = d.category === 'sustain' ? '생존' : '유틸';
      return `<span class="wu-pill ${cls}" title="${esc(titleText)}">${esc(src)} · ${esc(d.name)} (${lbl})</span>`;
    }
    const cls = d120 > 0.05 ? 'is-dps' : (d120 < -0.05 ? 'is-neg' : '');
    return `<span class="wu-pill ${cls}" title="${esc(titleText)}">${esc(src)} · ${esc(d.name)} ${fmtSignedPct(d120, 1)}</span>`;
  }).join('')}</div>`;
}

function renderPartyMemberUniqueSummaryHtml(m) {
  if (!m) return '';
  const multPct = Number(m.weaponUniqueMultPct ?? 0);
  const ampPct = Number(m.weaponUniqueAmpPct ?? 0);
  const uniques = Array.isArray(m.weaponUniques) ? m.weaponUniques : [];
  const pills = [];
  if (Math.abs(multPct) >= 0.05) {
    pills.push(`<span class="wu-pill ${multPct > 0 ? 'is-dps' : 'is-neg'}">무기 고유 ${fmtSignedPct(multPct, 1)}</span>`);
  }
  if (ampPct >= 0.05) {
    pills.push(`<span class="wu-pill is-amp">파티 딜증 +${ampPct.toFixed(1)}%</span>`);
  }
  if (!pills.length && uniques.length > 0) {
    const inactive = uniques.find(u => !u.active);
    if (inactive) {
      const lbl = inactive.inactiveReason === '연결 스킬 미장착' ? '연결 스킬 미장착 (0%)' : '고유 미발동 (0%)';
      pills.push(`<span class="wu-pill is-warn">${esc(lbl)}</span>`);
    } else {
      const hasSustain = uniques.some(u => u.category === 'sustain');
      const hasUtil = uniques.some(u => u.category === 'utility');
      if (hasSustain || hasUtil) {
        pills.push(`<span class="wu-pill ${hasSustain ? 'is-sustain' : 'is-util'}">무기 고유 · ${hasSustain ? '생존' : '유틸'}</span>`);
      }
    }
  }
  if (!pills.length && !uniques.length) return '';
  return `
    ${pills.length ? `<div class="wu-pill-row">${pills.join('')}</div>` : ''}
    ${uniques.length ? renderWeaponUniqueDetailChipsHtml(uniques) : ''}`;
}

function renderAccountItemInspector(ctx, hero, slot, equipped, candidate, analysis) {
  const fmtLines = item => {
    const lines = item?.lines || item?.affixes || item?.a || [];
    if (!Array.isArray(lines) || !lines.length) return '<span style="color:var(--ink-muted)">옵션 정보 없음</span>';
    return lines.map(l => {
      if (typeof l === 'string') return `<span class="affix-chip">${esc(l)}</span>`;
      if (Array.isArray(l)) return `<span class="affix-chip">${esc(l[0])} ${esc(l[1] ?? '')}</span>`;
      const rawVal = l.displayEffective ?? l.displayRaw ?? l.amount ?? l.effectiveValue ?? l.rawValue;
      let valStr = '';
      if (rawVal != null && Number.isFinite(Number(rawVal))) {
        const n = Number(rawVal);
        const unit = l.fmt === 'pct' ? '%' : '';
        valStr = `+${Number.isInteger(n) ? fmtInt(n) : Number(n.toFixed(2))}${unit}`;
      } else if (rawVal != null) {
        valStr = String(rawVal);
      }
      return `<span class="affix-chip">${esc(l.name || l.affixId || l.id || '')}${valStr ? ` <strong class="num" style="margin-left:3px;color:var(--ink-primary)">${esc(valStr)}</strong>` : ''}</span>`;
    }).join('');
  };

  const eqUniqueDetails = slot === 'weapon'
    ? (analysis?.actualStats?.uniqueImpact?.details || analysis?.actualStats?.dpsModel?.uniqueImpact?.details || [])
    : [];
  const candUniqueImpact = candidate?.uniqueImpact || candidate?.raw?.uniqueImpact || candidate?.raw?.enhancedAndReforged?.uniqueImpact || null;
  const candUniqueDelta = candUniqueImpact ? Number(candUniqueImpact.deltaUnique120Pct ?? 0) : null;
  const candUniqueDetails = Array.isArray(candUniqueImpact?.afterDetails) ? candUniqueImpact.afterDetails : [];

  return `
    <div class="insp-section">
      <h3>현재 장착 (${esc(SLOT_LABELS[slot] || slot)})</h3>
      ${equipped ? `
        <dl class="kv-list">
          <dt>장비</dt><dd>${esc(equipped.name || ctx.catalog?.bases?.[equipped.baseId || equipped.b] || equipped.baseId || equipped.b || '—')}</dd>
          <dt>등급 · 강화</dt><dd>${esc(ctx.catalog?.grades?.[String(equipped.grade ?? equipped.t)] || equipped.grade || equipped.t || '')} +${esc(equipped.enhancement ?? equipped.e ?? 0)}</dd>
          <dt>레벨</dt><dd>Lv.${esc(equipped.itemLevel ?? equipped.l ?? 99)}</dd>
        </dl>
        <div class="affix-chip-list">${fmtLines(equipped)}</div>
        ${eqUniqueDetails.length ? `
          <div style="margin-top:6px;font-size:11px;color:var(--ink-secondary)">장착 무기 고유 옵션 (본체·각인 실측 기여)</div>
          ${renderWeaponUniqueDetailChipsHtml(eqUniqueDetails)}` : ''}` : '<p style="font-size:12px;color:var(--ink-muted)">미장착 슬롯입니다.</p>'}
    </div>

    ${candidate ? `
    <div class="insp-section" style="border-color:var(--accent-crystal-border)">
      <h3>업그레이드 후보 (${candidate.source === 'stash' ? '창고' : '가방'})</h3>
      <dl class="kv-list">
        <dt>그대로 교체 (120초)</dt><dd>${candidate.asIsDelta120 != null ? fmtSignedPct(candidate.asIsDelta120, 2) : '—'}</dd>
        <dt>최대강화+재련 (120초)</dt><dd style="color:var(--accent-positive)">${candidate.upDelta120 != null ? fmtSignedPct(candidate.upDelta120, 2) : '—'}</dd>
        ${candUniqueDelta != null && (slot === 'weapon' || Math.abs(candUniqueDelta) >= 0.05) ? `<dt>무기 고유 옵션 기여</dt><dd style="color:${candUniqueDelta > 0 ? 'var(--accent-positive)' : (candUniqueDelta < 0 ? 'var(--accent-negative)' : 'var(--ink-secondary)')}">${fmtSignedPct(candUniqueDelta, 2)}</dd>` : ''}
        <dt>필요 작업</dt><dd>${esc(candidate.workSummary || '—')}</dd>
      </dl>
      ${slot === 'weapon' && candUniqueDetails.length ? `
        <div style="font-size:11.5px;color:var(--ink-secondary)">후보 무기 고유 옵션</div>
        ${renderWeaponUniqueDetailChipsHtml(candUniqueDetails)}` : ''}
      ${candidate.recommendedAffixes?.length ? `
        <div style="font-size:11.5px;color:var(--ink-secondary)">추천 목표 재련 옵션</div>
        <div class="affix-chip-list">
          ${candidate.recommendedAffixes.map(a => `<span class="affix-chip is-recommended">${esc(typeof a === 'string' ? a : (a.name || a.affixId))}</span>`).join('')}
        </div>` : ''}
      <button type="button" class="btn-primary" id="insp-send-ab" style="margin-top:6px">A→B 스펙 환산으로 열기 →</button>
    </div>` : ''}
  `;
}

function renderPartyConvFloorInspector(ctx, row, evaluation, members = []) {
  const memberList = Array.isArray(evaluation?.memberBreakdown)
    ? evaluation.memberBreakdown
    : (Array.isArray(evaluation?.members) ? evaluation.members : []);
  const cutMap = {
    recommended: ['추천 사냥', 'cut-recommended'],
    comfort: ['여유컷', 'cut-comfort'],
    normal: ['적정', 'cut-normal'],
    minimum: ['최소컷', 'cut-minimum'],
    impossible: ['불가', 'cut-impossible'],
  };
  const [cutLabel, cutCls] = cutMap[row.cutKey] || [row.cutLabel || '—', 'cut-normal'];
  return `
    <div class="insp-section">
      <h3>대균열 ${esc(row.floor)}단 판정 <span class="pc-cut-badge ${cutCls}">${esc(cutLabel)}</span></h3>
      <dl class="kv-list">
        <dt>예상 클리어 시간</dt><dd>${row.clearTimeSec != null ? fmtSec(row.clearTimeSec) : '제한 초과'}</dd>
        <dt>몹 HP 배수</dt><dd>${row.mobHpMult != null ? `${Number(row.mobHpMult).toFixed(2)}×` : '—'}</dd>
        <dt>몹 공격력 배수</dt><dd>${row.mobAtkMult != null ? `${Number(row.mobAtkMult).toFixed(2)}×` : '—'}</dd>
        <dt>초월·신화 확률 배수</dt><dd style="color:var(--accent-crystal)">${row.legendaryMult != null ? `${Number(row.legendaryMult).toFixed(2)}×${row.isGradeMultCapped ? ' (100단 캡)' : ''}` : '—'}</dd>
        <dt>시간당 초월+ 기대</dt><dd style="color:var(--accent-positive)">${row.transcendentPlusPerHour != null ? `${Number(row.transcendentPlusPerHour).toFixed(2)}개/시간` : '—'}</dd>
        <dt>시간당 신화+ 기대</dt><dd style="color:var(--accent-crystal)">${row.mythicPlusPerHour != null ? `${Number(row.mythicPlusPerHour).toFixed(2)}개/시간${Number(row.mythicPlusPerHour) > 0 ? ` (약 ${(1 / Number(row.mythicPlusPerHour)).toFixed(1)}h/1개)` : ''}` : '—'}</dd>
        ${row.trXpPerHour != null ? `<dt>시간당 초월 XP</dt><dd style="color:#c4b5fd">${fmtInt(row.trXpPerHour)} XP/시${evaluation?.hasTrEligible && row.trLevelsPerHour ? ` (+${Number(row.trLevelsPerHour).toFixed(2)}렙/시)` : ''}</dd>` : ''}
        ${row.farmingIndexScore != null ? `<dt>균형 파밍 지수</dt><dd>${Number(row.farmingIndexScore).toFixed(1)}점${row.itemEfficiencyPct != null && evaluation?.hasTrEligible ? ` (장비 ${Number(row.itemEfficiencyPct).toFixed(0)}% · 초월XP ${Number(row.trXpEfficiencyPct ?? 0).toFixed(0)}%)` : ''}</dd>` : ''}
        ${row.expectedTranscendentPlusPerRun != null && row.expectedMythicPlusPerRun != null ? `<dt>판당 초월+ / 신화+</dt><dd>${Number(row.expectedTranscendentPlusPerRun).toFixed(3)}개 / ${Number(row.expectedMythicPlusPerRun).toFixed(4)}개</dd>` : ''}
        <dt>파티 예상 DPS</dt><dd>${fmtDps(evaluation?.partyDps)}</dd>
        ${evaluation?.supportAmpPct != null ? `<dt>보조 딜증 합계</dt><dd>${fmtSignedPct(evaluation.supportAmpPct, 1)}</dd>` : ''}
        ${evaluation?.sustainGrade ? `<dt>생존 유지 등급</dt><dd>${esc(evaluation.sustainGrade)}${row.wipeRisk ? ' (전멸 위험)' : ''}</dd>` : ''}
      </dl>
    </div>

    <div class="insp-section">
      <h3>4인 개별 기여도 · 스펙 보강</h3>
      <div style="display:flex;flex-direction:column;gap:6px">
        ${(memberList.length ? memberList : members.map(id => ({ heroId: id }))).map(m => {
          const hid = m.heroId || m.id;
          const h = ctx.heroesById.get(hid) || { id: hid, name: m.heroName || m.name || hid, aspect: 'strife', partyRole: 'dps' };
          return `
            <div style="padding:7px 8px;background:var(--bg-canvas);border:1px solid var(--border-subtle);border-radius:5px;font-size:11.5px;display:flex;flex-direction:column;gap:4px">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                <span style="display:flex;align-items:center;gap:6px;min-width:0">
                  ${avatarHtml(h, 'sm')}
                  <strong>${esc(h.name)}</strong>
                  ${rolePill(h.partyRole)}
                </span>
                <span class="num">${m.dps != null ? fmtDps(m.dps) : '—'}${m.sharePct != null ? ` (${fmtPct(m.sharePct, 1)})` : ''}</span>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;color:var(--ink-muted)">
                <span>${m.ampPct ? `동료 딜증 ${fmtSignedPct(m.ampPct, 1)}` : (m.specSource === 'save' ? '내 세이브 실스펙' : '표준 스펙')}</span>
                <a class="btn-xs" href="./conversion/index.html#account/${encodeURIComponent(h.id)}">6대 스탯 · 업글 →</a>
              </div>
              ${renderPartyMemberUniqueSummaryHtml(m)}
            </div>`;
        }).join('')}
      </div>
    </div>`;
}

function renderPartyConvBossInspector(ctx, bossEval, members = []) {
  const memberList = Array.isArray(bossEval?.memberBreakdown)
    ? bossEval.memberBreakdown
    : (Array.isArray(bossEval?.members) ? bossEval.members : []);
  return `
    <div class="insp-section">
      <h3>${esc(bossEval.bossName || bossEval.name || bossEval.bossId)} · 6인 요약</h3>
      <dl class="kv-list">
        <dt>여유컷 단계</dt><dd style="color:var(--accent-positive)">${esc(bossEval.comfortStepLabel ?? '미달')}</dd>
        <dt>최소컷 단계</dt><dd style="color:var(--accent-warning)">${esc(bossEval.minimumStepLabel ?? '미달')}</dd>
        <dt>상성 반영 파티 DPS</dt><dd>${fmtDps(bossEval.partyDps)}</dd>
        ${bossEval.bestClearTimeSec != null ? `<dt>최고 돌파 예상 시간</dt><dd>${fmtSec(bossEval.bestClearTimeSec)}</dd>` : ''}
        ${bossEval.dpsRatioPct != null ? `<dt>목표 대비 DPS</dt><dd>${fmtPct(bossEval.dpsRatioPct, 1)}</dd>` : ''}
      </dl>
    </div>

    <div class="insp-section">
      <h3>6인 상성 · 개별 기여 분해</h3>
      <div style="display:flex;flex-direction:column;gap:6px">
        ${(memberList.length ? memberList : members.map(id => ({ heroId: id }))).map(m => {
          const hid = m.heroId || m.id;
          const h = ctx.heroesById.get(hid) || { id: hid, name: m.heroName || m.name || hid, aspect: 'strife', partyRole: 'dps' };
          const mult = Number(m.aspectMult ?? m.matchupMult ?? 1);
          const mCls = mult > 1.05 ? 'is-weak' : mult < 0.95 ? 'is-strong' : 'is-neutral';
          const mLbl = mult > 1.05 ? `유리 ${mult.toFixed(1)}×` : mult < 0.95 ? `불리 ${mult.toFixed(1)}×` : '중립 1.0×';
          return `
            <div style="padding:7px 8px;background:var(--bg-canvas);border:1px solid var(--border-subtle);border-radius:5px;font-size:11.5px;display:flex;flex-direction:column;gap:4px">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                <span style="display:flex;align-items:center;gap:6px;min-width:0">
                  ${avatarHtml(h, 'sm')}
                  <strong>${esc(h.name)}</strong>
                  <span class="pc-matchup-pill ${mCls}">${mLbl}</span>
                </span>
                <span class="num">${m.dps != null ? fmtDps(m.dps) : '—'}${m.sharePct != null ? ` (${fmtPct(m.sharePct, 1)})` : ''}</span>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;color:var(--ink-muted)">
                <span>${m.ampPct ? `보조 딜증 ${fmtSignedPct(m.ampPct, 1)}` : (h.partyRole === 'healer' ? '보조' : '딜러')}</span>
                <a class="btn-xs" href="./conversion/index.html#account/${encodeURIComponent(h.id)}">스탯 · 장비 보강 →</a>
              </div>
              ${renderPartyMemberUniqueSummaryHtml(m)}
            </div>`;
        }).join('')}
      </div>
    </div>`;
}

function bindInspectorActions(container, ctx) {
  container.querySelectorAll('[data-toggle-compare]').forEach(btn => {
    btn.addEventListener('click', () => {
      store.toggleCompare(btn.dataset.toggleCompare);
      renderInspector(ctx);
    });
  });
  container.querySelectorAll('[data-pin-hero]').forEach(a => {
    a.addEventListener('click', () => {
      store.partyFilter.include = [a.dataset.pinHero];
      store.partyFilter.page = 1;
    });
  });
  container.querySelector('#insp-send-ab')?.addEventListener('click', () => {
    const t = store.inspectorTarget;
    if (t?.type !== 'account-item' || !t.data?.candidate) return;
    const { hero, slot, equipped, candidate, analysis } = t.data;
    const cp = candidate.conversionPayload || {};
    const eqConv = analysis?.actualStats?.conversionInput?.equipped?.[slot]
      || equipped?.conversionItem
      || equipped;
    const candConv = cp.reforgedCandidate
      || cp.maxPotentialCandidate
      || candidate.targetItem?.conversionItem
      || cp.asIsCandidate
      || candidate.item?.conversionItem
      || candidate.item;
    saveStore.setConversionHandoff({
      heroId: hero.id,
      level: cp.level ?? analysis?.heroRecord?.level ?? 99,
      trLevel: analysis?.actualStats?.conversionInput?.trLevel ?? analysis?.heroRecord?.trLevel ?? 0,
      trAlloc: analysis?.actualStats?.conversionInput?.trAlloc ?? analysis?.heroRecord?.trAlloc ?? {},
      slot: cp.slot || slot,
      equippedItem: eqConv,
      candidateItem: candConv,
      allEquipped: analysis?.actualStats?.conversionInput?.equipped || null,
      allocated: analysis?.actualStats?.conversionInput?.allocated || null,
      otherModifiers: analysis?.actualStats?.conversionInput?.otherModifiers || [],
      nonTrOtherModifiers: analysis?.actualStats?.conversionInput?.nonTrOtherModifiers || null,
      actualStats: analysis?.actualStats?.displayStats || null,
      activeLoadout: cp.activeLoadout ?? saveStore.parsed?.progress?.[hero.id]?.activeLoadout ?? null,
      sourceLabel: `내 계정 · ${hero.name} ${SLOT_LABELS[slot] || slot} 업그레이드 후보`,
    });
    location.assign('./conversion/index.html#character');
  });
}
