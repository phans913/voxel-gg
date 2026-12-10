/**
 * Voxel.GG v2 — My Account Hub (#내계정)
 * Local-only save.json sync, owned heroes & 6-slot gear inspection,
 * 5 core stat efficiencies (with crit-cap warning), bag/stash enhance+reforge upgrade TOP list,
 * and 1-click A->B handoff to conversion/index.html#character.
 */

import {
  SLOT_LABELS, esc, avatarHtml, aspectTag, rolePill, coaxialBarHtml,
  fmtDps, fmtPct, fmtSignedPct, fmtInt, fmtRaw,
} from '../format.js';
import { store } from '../state.js';
import { saveStore, APPDATA_HINT_PATH } from '../save-store.js';
import { openSaveModal } from '../overlays/save-modal.js';

const SLOT_ORDER = ['weapon', 'helmet', 'armor', 'gloves', 'boots', 'accessory'];

function itemGradeLabel(item, gradesMap) {
  const g = item?.grade ?? item?.t;
  if (g == null) return '';
  return gradesMap?.[String(g)] || `${g}등급`;
}

function itemEnhLabel(item) {
  const e = Number(item?.enhancement ?? item?.e ?? 0);
  return e > 0 ? `+${e}` : '+0';
}

function itemDisplayName(item, catalog) {
  if (!item) return '미장착';
  if (item.name || item.label) return item.name || item.label;
  const baseId = item.baseId || item.b;
  return catalog?.bases?.[baseId] || baseId || '장비';
}

function normalizeStatMetrics(eff) {
  if (!eff) return [];
  const rawList = Array.isArray(eff.stats)
    ? eff.stats
    : (Array.isArray(eff.metrics) ? eff.metrics : (Array.isArray(eff.efficiencies) ? eff.efficiencies : []));
  return rawList.map(m => ({
    key: m.key || m.id || '',
    label: m.label || m.name || m.key || '스탯',
    currentDisplay: m.currentDisplay || '',
    unitStepLabel: m.unitLabel || m.unitStepLabel || m.stepLabel || '',
    delta120Unit: m.unit?.delta120Pct ?? m.deltaPct120PerUnit ?? m.delta120Pct ?? null,
    delta30Unit: m.unit?.delta30Pct ?? m.deltaPct30PerUnit ?? m.delta30Pct ?? null,
    maxLineLabel: m.maxLine99Enh15?.amountLabel || m.maxLine99Base?.amountLabel || m.maxLine99Label || '99제 +15 1줄',
    delta120Max: m.maxLine99Enh15?.delta120Pct ?? m.maxLine99Base?.delta120Pct ?? m.deltaPct120PerMaxLine ?? null,
    delta30Max: m.maxLine99Enh15?.delta30Pct ?? m.maxLine99Base?.delta30Pct ?? m.deltaPct30PerMaxLine ?? null,
    note: m.warning || m.note || '',
    capped: Boolean(m.capMeta?.capped || m.capped || m.isCapped),
  }));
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
    return {
      uid: c.gid || c.uid || c.id || `cand-${idx}`,
      source: c.source || 'inventory',
      slot: c.slot || c.item?.slot || 'weapon',
      item: c.item || c.candidate || null,
      currentEquipped: c.equippedItem || c.currentEquipped || null,
      asIsDelta120: c.asIs?.delta120Pct ?? c.asIs?.deltaPct120 ?? null,
      asIsDelta30: c.asIs?.delta30Pct ?? c.asIs?.deltaPct30 ?? null,
      upDelta120: c.enhancedAndReforged?.delta120Pct ?? c.upgraded?.deltaPct120 ?? null,
      upDelta30: c.enhancedAndReforged?.delta30Pct ?? c.upgraded?.deltaPct30 ?? null,
      maxDelta120: c.maxPotential?.delta120Pct ?? null,
      targetEnhancement: c.enhancedAndReforged?.targetEnhancement ?? 15,
      recommendedAffixes: recAffixes,
      workSummary: c.workSummary || (Array.isArray(c.workSteps) ? c.workSteps.join(' · ') : ''),
      targetItem: c.enhancedAndReforged?.simulatedItem || c.upgraded?.targetItem || null,
      conversionPayload: c.conversionSwapPayload || c.conversionPayload || null,
      raw: c,
    };
  });
}

export async function renderAccountView(main, ctx, route, nav) {
  let rescueState = null;

  async function render() {
    const linked = saveStore.isLinked;
    const lp = saveStore.localPreview;

    if (!linked) {
      main.innerHTML = `
        <section class="telemetry-strip">
          <div class="telemetry-head">
            <h1 tabindex="-1">내 계정 허브 · 로컬 세이브 연동</h1>
            <span class="trust-badge">로컬 전용 · 서버 전송 없음</span>
          </div>
          <div class="telemetry-meta">
            <span class="meta-pill">원본 파일 읽기 전용 · 서명(sig)/토큰 자동 무시</span>
          </div>
        </section>

        <div class="view-body">
          <section class="panel" style="border-color:var(--accent-crystal-border);background:var(--accent-crystal-dim)">
            <div style="padding:18px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:14px">
              <div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                  <strong style="font-size:16px">복셀피아 세이브본 자동 수집</strong>
                  <span class="meta-pill">기본 경로 <code>${esc(lp.defaultPath || `${APPDATA_HINT_PATH}\\save.json`)}</code></span>
                </div>
                <p style="font-size:12.5px;color:var(--ink-secondary);margin-top:6px;max-width:62ch">
                  <strong>세이브본 수집</strong> 버튼을 누르면 처음부터 <code>%APPDATA%\\Voxelpia</code> 경로의 세이브 파일을 자동으로 읽어 보유 캐릭터, 장착 6부위, 5대 스탯 효율, 가방/창고 업그레이드 TOP, 총력전 5속성 편성 추천을 즉시 구성합니다.
                  ${!lp.available ? ' (정적 웹 환경에서는 기본 경로를 클립보드에 자동 복사한 뒤 폴더 선택 창을 엽니다.)' : ''}
                </p>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
                <button type="button" class="btn-primary" id="acct-local-auto" style="min-height:38px;padding:0 16px;font-size:13.5px">세이브본 수집</button>
              </div>
            </div>
          </section>

          ${rescueState ? `
            <div class="path-rescue-box">
              <strong>${esc(rescueState.title || 'save.json을 찾지 못했습니다')}</strong>
              <p style="margin:0;color:var(--ink-secondary)">
                복셀피아 실제 세이브는 아래 Windows 경로에 저장됩니다. 경로를 복사해 폴더 선택 창 주소창에 붙여넣어 주세요.
              </p>
              <div class="path-copy-row">
                <code class="path-code">${esc(rescueState.hintPath || APPDATA_HINT_PATH)}</code>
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
              <span class="kpi-label">1. 보유 캐릭터 · 장착 6부위</span>
              <span class="kpi-value" style="font-size:14px">실제 육성 스탯 합산</span>
              <span class="kpi-sub">레벨·투자·초월·석상·도감·장비·세트·인장 반영</span>
            </div>
            <div class="kpi-box">
              <span class="kpi-label">2. 5대 스탯 효율 분석</span>
              <span class="kpi-value" style="font-size:14px">공% · 고공 · 치확 · 치뎀 · 보뎀</span>
              <span class="kpi-sub">치명타 확률 100% 상한 초과 경고 포함</span>
            </div>
            <div class="kpi-box">
              <span class="kpi-label">3. 가방·창고 업그레이드 TOP</span>
              <span class="kpi-value" style="font-size:14px">그대로 vs 최대강화+재련</span>
              <span class="kpi-sub">추천 재련 옵션 · 원클릭 A→B 환산 이동</span>
            </div>
            <div class="kpi-box">
              <span class="kpi-label">4. 내 총력전 5속성 추천</span>
              <span class="kpi-value" style="font-size:14px">보유 캐릭터 비중복 8인</span>
              <span class="kpi-sub">환산 워크벤치에서 5전장 추천 → 스탯/장비 직결</span>
            </div>
          </div>
        </div>`;

      bindUnlinkedEvents();
      return;
    }

    // Linked State
    const parsed = saveStore.parsed;
    const meta = saveStore.meta;
    const ownedIds = parsed.ownedHeroIds || [];
    const ownedHeroes = ownedIds
      .map(id => ctx.heroesById.get(id))
      .filter(Boolean)
      .sort((a, b) => {
        const la = Number(parsed.heroes?.[a.id]?.level ?? 0);
        const lb = Number(parsed.heroes?.[b.id]?.level ?? 0);
        if (lb !== la) return lb - la;
        return a.name.localeCompare(b.name, 'ko');
      });

    if (route.id && ownedIds.includes(route.id)) {
      store.accountUi.selectedHeroId = route.id;
    }
    if (!store.accountUi.selectedHeroId || !ownedIds.includes(store.accountUi.selectedHeroId)) {
      store.accountUi.selectedHeroId = ownedHeroes[0]?.id || ownedIds[0] || null;
    }

    const activeHeroId = store.accountUi.selectedHeroId;
    const activeHero = activeHeroId ? ctx.heroesById.get(activeHeroId) : null;
    const activeRec = activeHeroId ? parsed.heroes?.[activeHeroId] : null;

    main.innerHTML = `
      <section class="telemetry-strip">
        <div class="telemetry-head">
          <h1 tabindex="-1">내 계정 허브</h1>
          <span class="trust-badge">로컬 연동됨 · 보유 ${ownedIds.length}/${ctx.heroes.length}명</span>
          <span class="meta-pill">가방 <strong>${fmtInt(parsed.summary?.bagCount ?? parsed.inventory?.length ?? 0)}</strong> · 창고 <strong>${fmtInt(parsed.summary?.stashCount ?? parsed.stash?.length ?? 0)}</strong></span>
        </div>
        <div class="telemetry-meta">
          <button type="button" class="btn-xs" id="acct-refresh-btn">↻ 세이브본 다시 수집</button>
          <button type="button" class="btn-xs" id="acct-change-btn">다른 경로 변경</button>
          <a class="btn-primary" style="min-height:28px;font-size:12px;padding:0 10px" href="./conversion/index.html#allout">내 총력전 5속성 추천 (환산) →</a>
          <button type="button" class="btn-xs" id="acct-clear-btn" style="color:var(--accent-negative)">연동 해제</button>
        </div>
      </section>

      <div class="view-body">
        <section class="roster-drawer" aria-label="내 보유 캐릭터 선택">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;font-size:12px;color:var(--ink-secondary)">
            <strong>내 보유 캐릭터 (${ownedHeroes.length}명) — 클릭하여 스탯 효율 · 가방 업그레이드 분석</strong>
            <span>출처: ${esc(meta?.path || meta?.fileName || 'save.json')}${meta?.fallbackUsed ? ' (AppData 자동 폴백)' : ''}</span>
          </div>
          <div class="roster-grid">
            ${ownedHeroes.map(h => {
              const hr = parsed.heroes?.[h.id];
              const lv = hr?.level ?? 1;
              return `
                <button type="button" class="roster-tile" data-acct-hero="${esc(h.id)}" data-selected="${h.id === activeHeroId}">
                  ${avatarHtml(h, 'md')}
                  <span>${esc(h.name)}</span>
                  <span class="num" style="font-size:10px;color:var(--ink-muted)">Lv.${lv}</span>
                </button>`;
            }).join('')}
          </div>
        </section>

        <div id="acct-hero-workspace">
          <div class="empty-box"><p>${esc(activeHero?.name || '캐릭터')} 실제 스탯 및 가방·창고 업그레이드 후보를 계산하는 중입니다...</p></div>
        </div>
      </div>`;

    bindLinkedChrome();
    if (activeHeroId && activeHero) {
      await renderHeroWorkspace(activeHero, activeRec);
    }
  }

  async function renderHeroWorkspace(hero, heroRec) {
    const host = main.querySelector('#acct-hero-workspace');
    if (!host) return;

    const analysisTarget = store.accountUi.analysisTarget === 'boss' ? 'boss' : 'rift';
    const analysis = await saveStore.getHeroAnalysis(hero.id, { target: analysisTarget });
    const actual = analysis?.actualStats;
    const stats = actual?.stats || actual?.finalStats || null;
    const eff = analysis?.statEfficiencies;
    const effList = normalizeStatMetrics(eff);
    const critStatus = eff?.critStatus || actual?.critStatus || null;
    const critWarnMsg = eff?.critWarning || null;
    const critWarn = (critWarnMsg || critStatus?.capped || critStatus?.overcapped)
      ? {
          capped: Boolean(critStatus?.capped || critWarnMsg),
          overflowPct: critStatus?.wastedCritPct ?? 0,
          currentPct: critStatus?.rawCritPct ?? critStatus?.effectiveCritPct,
          capPct: 100,
          message: critWarnMsg,
        }
      : null;
    const candidates = normalizeUpgradeCandidates(analysis?.bagUpgrades);
    const slotFilter = store.accountUi.upgradeSlot || 'all';
    const visibleCands = slotFilter === 'all' ? candidates : candidates.filter(c => c.slot === slotFilter);
    const equippedMap = actual?.equipped || heroRec?.equipped || {};

    const maxEff120 = Math.max(0.01, ...effList.map(m => Math.abs(Number(m.delta120Max ?? m.delta120Unit ?? 0))));
    const ds = actual?.displayStats || null;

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

    host.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:12px">
        ${!analysis?.engineReady ? `
          <div class="notice-banner">
            <div>
              <strong>상세 스탯·강화/재련 엔진(<code>save-sync-engine.mjs</code>) 로딩 대기 중</strong>
              <p style="margin-top:3px;color:var(--ink-secondary)">현재 세이브의 보유 캐릭터(${saveStore.parsed.ownedHeroIds.length}명)와 장착 장비 구조는 정상 파싱되었습니다. 5대 스탯 효율과 가방/창고 업그레이드 수치는 엔진 합류 즉시 활성화됩니다.</p>
            </div>
          </div>` : ''}

        <div class="account-split">
          <!-- Left: Hero Actual Stats + 6-Slot Equipped Gear -->
          <section class="panel">
            <div class="panel-head">
              <h2>
                ${avatarHtml(hero, 'sm')}
                <span>${esc(hero.name)} · Lv.${esc(heroRec?.level ?? 99)}</span>
                ${rolePill(hero.partyRole)}
                ${aspectTag(hero.aspect)}
              </h2>
              <button type="button" class="btn-xs" id="acct-send-hero-conv">환산 워크벤치로 열기 →</button>
            </div>
            <div class="equip-6-grid">
              ${SLOT_ORDER.map(slot => {
                const it = equippedMap?.[slot] || null;
                const name = itemDisplayName(it, ctx.catalog);
                const grade = itemGradeLabel(it, ctx.catalog.grades);
                const enh = it ? itemEnhLabel(it) : '';
                const ilv = it?.itemLevel ?? it?.l;
                return `
                  <button type="button" class="equip-slot-card ${it ? '' : 'is-empty'}" data-equip-slot="${slot}">
                    <div class="equip-slot-head">
                      <span style="color:var(--ink-muted);font-weight:700">${esc(SLOT_LABELS[slot])}</span>
                      ${it ? `<span class="code-id">${esc(grade)} ${esc(enh)}</span>` : '<span class="code-id">비어있음</span>'}
                    </div>
                    <div class="equip-slot-name">${esc(name)}</div>
                    <div class="equip-slot-meta">
                      ${ilv ? `<span>Lv.${ilv}</span>` : ''}
                      ${it?.setId || it?.s ? `<span>세트: ${esc(ctx.catalog.sets?.[it.setId || it.s]?.name || it.setId || it.s)}</span>` : ''}
                    </div>
                  </button>`;
              }).join('')}
            </div>
            ${statsKpiHtml}
          </section>

          <!-- Right: 5 Core Stat Efficiencies + Crit Cap Warning -->
          <section class="panel">
            <div class="panel-head">
              <h2>5대 스탯 상승 효율 (기대 DPS 증감)</h2>
              <span class="count-pill">120초 / 30초</span>
            </div>
            ${effList.length ? `
              <div class="stat-eff-list">
                ${effList.map(m => {
                  const mainDelta = m.delta120Max ?? m.delta120Unit ?? 0;
                  const pctBar = Math.min(100, (Math.abs(Number(mainDelta)) / maxEff120) * 100);
                  const tone = m.capped ? '' : (mainDelta > 0 ? 'positive' : '');
                  return `
                    <div class="stat-eff-row">
                      <div class="stat-eff-head">
                        <strong>${esc(m.label)} ${m.unitStepLabel ? `<span style="font-weight:500;color:var(--ink-muted)">(${esc(m.unitStepLabel)})</span>` : ''}</strong>
                        <span class="num" style="color:${m.capped ? 'var(--accent-warning)' : 'var(--accent-positive)'}">
                          ${m.delta120Max != null ? `99제 1줄 ${fmtSignedPct(m.delta120Max, 2)}` : (m.delta120Unit != null ? fmtSignedPct(m.delta120Unit, 2) : '—')}
                        </span>
                      </div>
                      <div class="stat-eff-bars">
                        ${coaxialBarHtml(pctBar, m.delta120Unit != null ? `단위 ${fmtSignedPct(m.delta120Unit, 2)}` : '—', tone)}
                        <span class="metric-sub">${m.delta30Max != null ? `30초 ${fmtSignedPct(m.delta30Max, 2)}` : (m.delta30Unit != null ? `30초 ${fmtSignedPct(m.delta30Unit, 2)}` : '')}</span>
                      </div>
                      ${m.note ? `<span style="font-size:11px;color:var(--accent-warning)">${esc(m.note)}</span>` : ''}
                    </div>`;
                }).join('')}
              </div>` : `
              <div class="empty-box" style="padding:20px">
                <p style="font-size:12.5px">5대 스탯(공% · 고정 공격력 · 치확 · 치뎀 · 보뎀) 효율 계산 대기 중입니다.</p>
              </div>`}

            ${critWarn && (critWarn.capped || critWarn.isCapped || Number(critWarn.overflowPct) > 0) ? `
              <div class="crit-cap-alert ${Number(critWarn.overflowPct) > 0 ? 'is-overflow' : ''}">
                <strong>치명타 확률 상한 경고</strong> ·
                ${esc(critWarn.message || `현재 치명타 확률 ${fmtPct(critWarn.currentPct, 1)} (상한 ${fmtPct(critWarn.capPct ?? 100, 0)}${Number(critWarn.overflowPct) > 0 ? `, +${fmtPct(critWarn.overflowPct, 1)} 초과` : ' 도달'}). 추가 치확 옵션 대신 치뎀·공%·보뎀 재련을 권장합니다.`)}
              </div>` : ''}

            ${analysis?.statAllocation && !analysis.statAllocation.error ? (() => {
              const sa = analysis.statAllocation;
              const g = Number(sa.dpsGainPct ?? 0);
              return `
                <div style="padding:0 14px 14px">
                  <div class="stat-alloc-box" aria-label="99렙 기준 최적 스탯 포인트 배치">
                    <div class="stat-alloc-head">
                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                        <strong style="font-size:12.5px">99렙 최적 스탯 포인트 배치 (${analysisTarget === 'rift' ? '대균열' : '단일 보스'})</strong>
                        <span class="code-id">99렙 ${sa.budget}pt · 상한 200pt</span>
                        <span class="wu-pill is-dps">${sa.isAlreadyOptimal ? '이미 최적' : `DPS ${fmtSignedPct(g, 2)}`}</span>
                      </div>
                    </div>
                    <div class="stat-alloc-grid">
                      ${sa.orderedStats.map(s => {
                        const d = Number(s.diff ?? 0);
                        const dCls = d > 0 ? 'is-up' : (d < 0 ? 'is-down' : '');
                        return `
                          <div class="stat-alloc-cell ${s.optimal > 0 ? 'is-active' : ''}">
                            <span class="stat-alloc-cell-lbl">${esc(s.label)}</span>
                            <span class="stat-alloc-cell-val">${fmtInt(s.optimal)}<span style="font-size:10px;font-weight:500;color:var(--ink-muted)">pt</span></span>
                            <span class="stat-alloc-cell-diff ${dCls}">현재 ${fmtInt(s.current)} (${d > 0 ? `+${d}` : (d < 0 ? `${d}` : '유지')})</span>
                          </div>`;
                      }).join('')}
                    </div>
                    <div class="stat-alloc-notes">
                      <span>쿨감 <strong class="num">${sa.currentStats.cdrPct}% → ${sa.optimalStats.cdrPct}%</strong></span>
                      <span>치확 <strong class="num">${sa.currentStats.critChancePct}% → ${sa.optimalStats.critChancePct}%</strong></span>
                      <span>공속 <strong class="num">${sa.currentStats.atkSpeed} → ${sa.optimalStats.atkSpeed}회/초</strong></span>
                    </div>
                  </div>
                </div>`;
            })() : ''}
          </section>
        </div>

        <!-- Bag & Stash Enhance / Reforge Upgrade Candidates TOP List -->
        <section class="panel">
          <div class="panel-head">
            <h2>
              <span>가방 · 창고 강화/재련 업그레이드 후보 TOP</span>
              <span class="count-pill">${visibleCands.length}건</span>
            </h2>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <div class="toolbar-group" role="group" aria-label="업그레이드 평가 기준">
                <button type="button" class="seg-btn" data-acct-target="rift" aria-pressed="${analysisTarget === 'rift'}">대균열 기준</button>
                <button type="button" class="seg-btn" data-acct-target="boss" aria-pressed="${analysisTarget === 'boss'}">단일 보스 기준</button>
              </div>
              <div class="toolbar-group" role="group" aria-label="업그레이드 부위 필터">
                ${[['all', '전체'], ...SLOT_ORDER.map(s => [s, SLOT_LABELS[s]])].map(([val, label]) => `
                  <button type="button" class="seg-btn" data-upg-slot="${val}" aria-pressed="${slotFilter === val}">${label}</button>
                `).join('')}
              </div>
            </div>
          </div>
          <div class="panel-note">
            <span>현재 장착 장비 대비 기대 DPS 상승 후보만 선별 · <strong>[A→B 환산]</strong> 클릭 시 내 스탯·장착 A·후보 B를 스펙 환산 워크벤치에 자동 주입</span>
          </div>

          <div class="table-scroll">
            ${visibleCands.length ? `
              <table class="data-grid responsive-cards" aria-label="가방 창고 업그레이드 후보">
                <thead>
                  <tr>
                    <th scope="col">부위 · 출처</th>
                    <th scope="col">후보 장비</th>
                    <th scope="col" class="num-col">그대로 교체 Δ</th>
                    <th scope="col" class="num-col">최대강화+재련 후 Δ</th>
                    <th scope="col">추천 재련 옵션 · 작업</th>
                    <th scope="col" class="num-col">환산 비교</th>
                  </tr>
                </thead>
                <tbody>
                  ${visibleCands.slice(0, 25).map(c => {
                    const name = itemDisplayName(c.item, ctx.catalog);
                    const grade = itemGradeLabel(c.item, ctx.catalog.grades);
                    const enh = itemEnhLabel(c.item);
                    const asIsCls = Number(c.asIsDelta120) > 0 ? 'positive' : Number(c.asIsDelta120) < 0 ? 'negative' : 'muted';
                    const upCls = Number(c.upDelta120) > 0 ? 'positive' : 'muted';
                    return `
                      <tr class="selectable" data-upg-uid="${esc(c.uid)}">
                        <td data-label="부위 · 출처">
                          <div style="display:flex;align-items:center;gap:5px">
                            <span class="code-id">${esc(SLOT_LABELS[c.slot] || c.slot)}</span>
                            <span class="role-pill">${c.source === 'stash' ? '창고' : '가방'}</span>
                          </div>
                        </td>
                        <td class="card-span-2" data-label="후보 장비">
                          <div style="font-weight:700">${esc(name)}</div>
                          <div style="font-size:11px;color:var(--ink-muted)">${esc(grade)} ${esc(enh)} · Lv.${esc(c.item?.itemLevel ?? c.item?.l ?? 99)}</div>
                        </td>
                        <td class="num-col" data-label="그대로 교체">
                          <div class="metric-stack">
                            <span class="metric-val ${asIsCls}">${c.asIsDelta120 != null ? fmtSignedPct(c.asIsDelta120, 2) : '—'}</span>
                            <span class="metric-sub">${c.asIsDelta30 != null ? `30초 ${fmtSignedPct(c.asIsDelta30, 2)}` : ''}</span>
                          </div>
                        </td>
                        <td class="num-col" data-label="강화·재련 후">
                          <div class="metric-stack">
                            <span class="metric-val ${upCls}">${c.upDelta120 != null ? fmtSignedPct(c.upDelta120, 2) : '—'}</span>
                            <span class="metric-sub">${c.upDelta30 != null ? `30초 ${fmtSignedPct(c.upDelta30, 2)}` : ''}</span>
                          </div>
                        </td>
                        <td class="card-span-2" data-label="추천 재련 · 작업">
                          <div class="affix-chip-list">
                            ${(c.recommendedAffixes || []).map(a => `<span class="affix-chip is-recommended">${esc(typeof a === 'string' ? a : (a.name || a.label || a.affixId))}</span>`).join('')}
                          </div>
                          ${c.workSummary ? `<div style="font-size:11px;color:var(--ink-muted);margin-top:3px">${esc(c.workSummary)}</div>` : ''}
                        </td>
                        <td class="num-col no-label" data-label="환산">
                          <div style="display:flex;gap:4px;justify-content:flex-end;flex-wrap:wrap">
                            <button type="button" class="btn-xs" data-send-conv="${esc(c.uid)}" data-send-mode="upgraded" style="border-color:var(--accent-crystal-border);color:var(--accent-crystal)">A→B 환산</button>
                          </div>
                        </td>
                      </tr>`;
                  }).join('')}
                </tbody>
              </table>` : `
              <div class="empty-box" style="padding:24px">
                <strong>${analysis?.engineReady ? '현재 장착 장비보다 높은 가방·창고 업그레이드 후보가 없습니다' : '가방·창고 업그레이드 분석 준비 중입니다'}</strong>
                <p style="font-size:12px">다른 캐릭터를 선택하거나 부위 필터를 '전체'로 확인해 보세요.</p>
              </div>`}
          </div>
        </section>
      </div>`;

    // Bind workspace events
    host.querySelectorAll('[data-upg-slot]').forEach(btn => {
      btn.addEventListener('click', () => {
        store.accountUi.upgradeSlot = btn.dataset.upgSlot;
        renderHeroWorkspace(hero, heroRec);
      });
    });
    host.querySelectorAll('[data-acct-target]').forEach(btn => {
      btn.addEventListener('click', () => {
        store.accountUi.analysisTarget = btn.dataset.acctTarget === 'boss' ? 'boss' : 'rift';
        renderHeroWorkspace(hero, heroRec);
      });
    });

    host.querySelectorAll('[data-equip-slot]').forEach(btn => {
      btn.addEventListener('click', () => {
        const slot = btn.dataset.equipSlot;
        store.inspect({
          type: 'account-item',
          id: `${hero.id}-${slot}`,
          data: { hero, slot, equipped: equippedMap?.[slot] || null, candidate: null, analysis },
        });
      });
    });

    host.querySelector('#acct-send-hero-conv')?.addEventListener('click', () => {
      saveStore.setConversionHandoff({
        heroId: hero.id,
        level: heroRec?.level ?? 99,
        slot: 'weapon',
        equippedItem: actual?.conversionInput?.equipped?.weapon || equippedMap?.weapon?.conversionItem || equippedMap?.weapon || null,
        candidateItem: actual?.conversionInput?.equipped?.weapon || equippedMap?.weapon?.conversionItem || equippedMap?.weapon || null,
        allEquipped: actual?.conversionInput?.equipped || null,
        allocated: actual?.conversionInput?.allocated || heroRec?.alloc || null,
        otherModifiers: actual?.conversionInput?.otherModifiers || [],
        actualStats: actual?.displayStats || null,
        sourceLabel: `내 계정 · ${hero.name} 현재 장착`,
      });
      location.assign('./conversion/index.html#character');
    });

    host.querySelectorAll('[data-send-conv]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const cand = visibleCands.find(x => x.uid === btn.dataset.sendConv);
        if (!cand) return;
        const cp = cand.conversionPayload || {};
        const eqConv = actual?.conversionInput?.equipped?.[cand.slot]
          || cand.currentEquipped?.conversionItem
          || equippedMap?.[cand.slot]?.conversionItem
          || cand.currentEquipped
          || null;
        const candConv = cp.reforgedCandidate
          || cp.maxPotentialCandidate
          || cand.targetItem?.conversionItem
          || cp.asIsCandidate
          || cand.item?.conversionItem
          || cand.item
          || null;
        saveStore.setConversionHandoff({
          heroId: hero.id,
          level: cp.level ?? heroRec?.level ?? 99,
          slot: cp.slot || cand.slot,
          equippedItem: eqConv,
          candidateItem: candConv,
          allEquipped: actual?.conversionInput?.equipped || null,
          allocated: actual?.conversionInput?.allocated || heroRec?.alloc || null,
          otherModifiers: actual?.conversionInput?.otherModifiers || [],
          actualStats: actual?.displayStats || null,
          sourceLabel: `내 계정 · ${hero.name} ${SLOT_LABELS[cand.slot] || cand.slot} 업그레이드 후보`,
        });
        location.assign('./conversion/index.html#character');
      });
    });

    host.querySelectorAll('tr[data-upg-uid]').forEach(tr => {
      tr.addEventListener('click', () => {
        const cand = visibleCands.find(x => x.uid === tr.dataset.upgUid);
        if (!cand) return;
        store.inspect({
          type: 'account-item',
          id: cand.uid,
          data: { hero, slot: cand.slot, equipped: cand.currentEquipped || equippedMap?.[cand.slot] || null, candidate: cand, analysis },
        });
      });
    });
  }

  function handleSyncFeedback(res) {
    if (!res || res.code === 'ABORTED') return;
    if (res.ok) {
      rescueState = null;
      render();
      return;
    }
    if (res.code === 'SAVE_NOT_FOUND_IN_DIR' || res.code === 'NOT_FOUND') {
      rescueState = { title: res.message, hintPath: res.hintPath || APPDATA_HINT_PATH };
      render();
    } else {
      rescueState = { title: res.message || '연동 오류', hintPath: APPDATA_HINT_PATH };
      render();
    }
  }

  function bindUnlinkedEvents() {
    main.querySelector('#acct-local-auto')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = '세이브본 수집 중...';
      const res = await saveStore.collectDefaultSave();
      if (res?.code === 'USE_FALLBACK_INPUT') {
        btn.disabled = false;
        btn.textContent = '세이브본 수집';
        main.querySelector('#acct-dir-input')?.click();
        return;
      }
      if (!res?.ok) {
        btn.disabled = false;
        btn.textContent = '세이브본 수집';
      }
      handleSyncFeedback(res);
    });

    const triggerDir = async () => {
      const res = await saveStore.pickSaveDirectory();
      if (res.code === 'USE_FALLBACK_INPUT') {
        main.querySelector('#acct-dir-input')?.click();
        return;
      }
      handleSyncFeedback(res);
    };

    main.querySelector('#acct-pick-dir')?.addEventListener('click', triggerDir);
    main.querySelector('#acct-retry-dir')?.addEventListener('click', triggerDir);

    main.querySelector('#acct-pick-file')?.addEventListener('click', async () => {
      const res = await saveStore.pickSaveFile();
      if (res.code === 'USE_FALLBACK_INPUT') {
        main.querySelector('#acct-file-input')?.click();
        return;
      }
      handleSyncFeedback(res);
    });

    main.querySelector('#acct-refresh-handle')?.addEventListener('click', async () => {
      handleSyncFeedback(await saveStore.refreshSavedSource());
    });

    main.querySelector('#acct-dir-input')?.addEventListener('change', async e => {
      if (!e.target.files?.length) return;
      handleSyncFeedback(await saveStore.importDirectoryFileList(e.target.files));
    });

    main.querySelector('#acct-file-input')?.addEventListener('change', async e => {
      const f = e.target.files?.[0];
      if (!f) return;
      handleSyncFeedback(await saveStore.importFile(f));
    });

    main.querySelector('#acct-copy-path')?.addEventListener('click', async e => {
      try {
        await navigator.clipboard.writeText(rescueState?.hintPath || APPDATA_HINT_PATH);
        e.currentTarget.textContent = '복사됨 ✓';
      } catch {
        e.currentTarget.textContent = '직접 복사';
      }
    });

    const dz = main.querySelector('#acct-dropzone');
    dz?.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('is-dragover'); });
    dz?.addEventListener('dragleave', () => dz.classList.remove('is-dragover'));
    dz?.addEventListener('drop', async e => {
      e.preventDefault();
      dz.classList.remove('is-dragover');
      handleSyncFeedback(await saveStore.importFromDrop(e.dataTransfer));
    });
  }

  function bindLinkedChrome() {
    main.querySelector('#acct-refresh-btn')?.addEventListener('click', async () => {
      await saveStore.refreshSavedSource();
    });
    main.querySelector('#acct-change-btn')?.addEventListener('click', () => {
      openSaveModal({ onSynced: () => render() });
    });
    main.querySelector('#acct-clear-btn')?.addEventListener('click', async () => {
      await saveStore.clearSave();
    });
    main.querySelectorAll('[data-acct-hero]').forEach(btn => {
      btn.addEventListener('click', () => {
        store.accountUi.selectedHeroId = btn.dataset.acctHero;
        render();
      });
    });
  }

  await render();
  const unsub = saveStore.subscribe(() => render());
  return () => unsub();
}
