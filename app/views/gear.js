/**
 * Voxel.GG v2 — Gear Options (43), v1.16.0 10 Armor Set Families (2/3/5) & 50 Armor Uniques,
 * Common/Exclusive Unique Options & World Boss / Rift Seals
 */

import { SLOT_LABELS, esc, fmtRaw } from '../format.js';

const ARMOR_SLOTS = ['helmet', 'armor', 'gloves', 'boots', 'accessory'];
const ARMOR_FAMILY_ORDER = [
  'set_dawn', 'set_rapid', 'set_legion', 'set_dune', 'set_scale',
  'set_elder', 'set_raider', 'set_ember', 'set_beacon', 'set_weave',
];
const FAMILY_ROLE_META = {
  set_dawn: { tag: '스킬 주력', short: '스킬 피해' },
  set_rapid: { tag: '평타 주력', short: '평타 연사' },
  set_legion: { tag: '소환수', short: '소환·본체' },
  set_dune: { tag: '회피·궁극기', short: '기동·쿨감' },
  set_scale: { tag: '근접 ≤4m', short: '근접·반격' },
  set_elder: { tag: '치유·보호막', short: '보조·치유' },
  set_raider: { tag: '파밍·드메', short: '골드·처치' },
  set_ember: { tag: '지속 피해', short: 'DoT 특화' },
  set_beacon: { tag: '파티 지원', short: '파티 피해↑' },
  set_weave: { tag: '평타+스킬', short: '교차 시전' },
};

function formatGradeScaleStrip(opt) {
  const v = opt?.valuesByIntrinsicGrade || {};
  const g4 = v['4'] || v['5'];
  const g6 = v['6'];
  const g7 = v['7'] || v['8'];
  if (!g4 && !g6 && !g7) return '';
  const fmtEntry = entry => {
    if (!entry || typeof entry !== 'object') return '—';
    const keys = Object.keys(entry).filter(k => entry[k] != null);
    if (!keys.length) return '—';
    return keys.map(k => fmtRaw(entry[k])).join(' / ');
  };
  const s4 = fmtEntry(g4);
  const s6 = fmtEntry(g6);
  const s7 = fmtEntry(g7);
  if (s4 === '—' && s6 === '—' && s7 === '—') return '';
  return `전설 ${s4} · 초월 ${s6} · 신화 ${s7}`;
}

export function renderGearView(main, ctx, route, nav) {
  const slot = SLOT_LABELS[route.id] ? route.id : 'weapon';
  const q = route.params;
  const gearList = ctx.catalog.gear?.[slot] || [];
  const levelKeys = gearList[0]?.ranges ? Object.keys(gearList[0].ranges) : ['99'];
  let selectedLevel = levelKeys.includes(q.get('레벨')) ? q.get('레벨') : (levelKeys.includes('99') ? '99' : levelKeys[levelKeys.length - 1]);
  let search = q.get('검색') || '';
  let commonGrade = '7';
  let armorGrade = ['4', '6', '7'].includes(q.get('등급')) ? q.get('등급') : '7';
  let selectedFamily = q.get('계열') && ctx.catalog.sets?.[q.get('계열')] ? q.get('계열') : 'all';
  let armorViewMode = 'full'; // 'full' | 'compact'

  const allCommonOptions = ctx.catalog.commonOptions || [];
  const commonById = new Map(allCommonOptions.map(o => [o.id, o]));
  const commonOptions = allCommonOptions.filter(o => o.intrinsicSlot === slot);
  const armorUniqueCount = allCommonOptions.filter(o => ARMOR_SLOTS.includes(o.intrinsicSlot)).length;
  const sealNames = ctx.catalog.entry?.worldBoss?.steps?.NAMES || {};
  const exclusiveOptCount = ctx.heroes.reduce((s, h) => s + (h.exclusiveOptions?.length || 0), 0);
  const totalUniqueCount = exclusiveOptCount + allCommonOptions.length;
  const riftSeals = ctx.catalog.riftSeals || [];
  const setsMap = ctx.catalog.sets || {};
  const orderedSets = [
    ...ARMOR_FAMILY_ORDER.map(id => setsMap[id]).filter(Boolean),
    ...Object.values(setsMap).filter(s => !ARMOR_FAMILY_ORDER.includes(s.id)),
  ];
  const scrollPrice = ctx.catalog.armorScrollPrice ?? 50;
  const verLabel = `OBT ${ctx.catalog?.release?.gameVersion || '1.16.0'} · r${ctx.catalog?.release?.releaseId || '111'}`;

  main.innerHTML = `
    <style id="gear-v116-styles">
      .gear-family-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
        padding: 12px;
      }
      .gear-family-grid.is-single {
        grid-template-columns: minmax(0, 1fr);
      }
      .gear-family-card {
        background: var(--bg-rail);
        border: 1px solid var(--border-hairline);
        border-radius: var(--radius-md);
        display: flex;
        flex-direction: column;
        min-width: 0;
        overflow: hidden;
      }
      .gear-family-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px;
        padding: 10px 12px;
        background: var(--bg-surface);
        border-bottom: 1px solid var(--border-subtle);
      }
      .gear-family-title {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .gear-family-title strong {
        font-size: 14px;
        color: var(--ink-primary);
      }
      .gear-step-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 10px 12px;
        border-bottom: 1px solid var(--border-subtle);
      }
      .gear-step-row {
        display: grid;
        grid-template-columns: 46px minmax(0, 1fr);
        gap: 8px;
        align-items: baseline;
        font-size: 12px;
        line-height: 1.48;
        color: var(--ink-secondary);
      }
      .gear-step-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 1px 6px;
        border-radius: 4px;
        font-family: var(--font-mono);
        font-size: 11px;
        font-weight: 700;
        border: 1px solid var(--border-strong);
        background: var(--bg-canvas);
        color: var(--ink-primary);
        white-space: nowrap;
      }
      .gear-step-badge.is-p3 {
        border-color: var(--accent-crystal-border);
        color: var(--accent-crystal);
      }
      .gear-step-badge.is-p5 {
        border-color: rgba(52, 211, 153, 0.4);
        color: var(--accent-positive);
      }
      .gear-slot-list {
        display: flex;
        flex-direction: column;
      }
      .gear-slot-item {
        padding: 8px 12px;
        border-bottom: 1px solid var(--border-subtle);
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .gear-slot-item:last-child {
        border-bottom: none;
      }
      .gear-slot-item.is-active-slot {
        background: var(--accent-crystal-dim);
      }
      .gear-slot-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 4px 8px;
      }
      .gear-slot-name {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        font-size: 12.5px;
      }
      .gear-slot-scale {
        font-family: var(--font-mono);
        font-size: 10.5px;
        color: var(--ink-muted);
      }
      .gear-slot-desc {
        font-size: 11.8px;
        line-height: 1.45;
        color: var(--ink-secondary);
        word-break: keep-all;
      }
      .gear-family-pills {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        padding: 10px 12px;
        border-bottom: 1px solid var(--border-subtle);
        background: var(--bg-rail);
      }
      .gear-fam-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 9px;
        border-radius: var(--radius-xs);
        border: 1px solid var(--border-hairline);
        background: var(--bg-canvas);
        color: var(--ink-secondary);
        font-size: 12px;
        font-weight: 600;
        transition: border-color var(--dur-fast) var(--ease-ui), color var(--dur-fast) var(--ease-ui), background var(--dur-fast) var(--ease-ui);
      }
      .gear-fam-btn:hover {
        border-color: var(--border-strong);
        color: var(--ink-primary);
      }
      .gear-fam-btn[aria-pressed="true"] {
        border-color: var(--accent-crystal);
        background: var(--accent-crystal-dim);
        color: var(--ink-primary);
      }
      .gear-fam-btn small {
        font-size: 10.5px;
        color: var(--ink-muted);
        font-weight: 500;
      }
      @media (max-width: 960px) {
        .gear-family-grid {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    </style>

    <section class="telemetry-strip">
      <div class="telemetry-head">
        <h1 tabindex="-1">장비 옵션 · 10개 방어구 세트 · 고유 효과</h1>
        <span class="meta-pill"><strong>${esc(verLabel)}</strong></span>
        <span class="meta-pill">방어구 <strong>${orderedSets.length}계열</strong> · <strong>${armorUniqueCount}고유</strong> · 전체 고유 <strong>${totalUniqueCount}종</strong></span>
      </div>
      <div class="telemetry-meta">
        <a class="btn-xs" href="./conversion/index.html#account" style="border-color:var(--accent-crystal-border);color:var(--accent-crystal)">방어구 마법부여 최적화 →</a>
        <a class="btn-xs" href="./conversion/index.html#character">장비 교체 A↔B →</a>
      </div>
    </section>

    <div class="view-body">
      <!-- v1.16.0 10 Armor Set Families (2/3/5) & 50 Armor Uniques Explorer -->
      <section class="panel" id="gear-armor-sets-panel" aria-label="방어구 10개 세트 계열 및 50종 고유 효과">
        <div class="panel-head" style="flex-wrap:wrap;gap:8px">
          <h2>
            <span>방어구 10개 세트 계열 (2/3/5부위) · 부위별 고유 효과 (${armorUniqueCount}종)</span>
            <span class="count-pill" id="armor-set-count">${orderedSets.length}계열</span>
          </h2>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <div class="toolbar-group" role="group" aria-label="방어구 고유 효과 등급 수치">
              <button type="button" class="seg-btn" data-armor-grade="4" aria-pressed="${armorGrade === '4'}">전설·불멸</button>
              <button type="button" class="seg-btn" data-armor-grade="6" aria-pressed="${armorGrade === '6'}">초월</button>
              <button type="button" class="seg-btn" data-armor-grade="7" aria-pressed="${armorGrade === '7'}">신화·改</button>
            </div>
            <div class="toolbar-group" role="group" aria-label="방어구 카드 표시 범위">
              <button type="button" class="seg-btn" data-armor-view="full" aria-pressed="${armorViewMode === 'full'}">세트 + 5부위 고유</button>
              <button type="button" class="seg-btn" data-armor-view="compact" aria-pressed="${armorViewMode === 'compact'}">2/3/5 세트만</button>
            </div>
          </div>
        </div>
        <div class="panel-note">
          <span>전설(4등급) 이상 방어구·장신구는 고유 효과의 계열에 따라 <strong>2 / 3 / 5부위 세트</strong>가 자동 적용됩니다. 마법부여 스크롤은 계열당 <strong>토벌 증표 ${esc(scrollPrice)}개</strong>로 구매하며, 구버전 세이브 방어구는 최초 1회 무료 재선택이 가능합니다.</span>
        </div>
        <div class="gear-family-pills" role="group" aria-label="방어구 세트 계열 필터">
          <button type="button" class="gear-fam-btn" data-armor-fam="all" aria-pressed="${selectedFamily === 'all'}">
            <span>전체 10계열</span>
          </button>
          ${orderedSets.map(s => {
            const meta = FAMILY_ROLE_META[s.id];
            return `
              <button type="button" class="gear-fam-btn" data-armor-fam="${esc(s.id)}" aria-pressed="${selectedFamily === s.id}">
                <span>${esc(s.name)}</span>
                ${meta ? `<small>${esc(meta.short)}</small>` : ''}
              </button>`;
          }).join('')}
        </div>
        <div id="armor-sets-host"></div>
      </section>

      <!-- Slot-Specific General Affixes & Common Uniques -->
      <div class="toolbar">
        <div class="toolbar-group" role="group" aria-label="장비 부위">
          ${Object.entries(SLOT_LABELS).map(([id, label]) => `
            <a class="seg-btn" href="${esc(nav.href('장비', id))}" ${id === slot ? 'aria-current="page"' : ''}>${esc(label)}</a>
          `).join('')}
        </div>

        <input type="search" id="gear-search" class="filter-input" value="${esc(search)}" placeholder="옵션명 · 고유 효과 · 계열 검색..." aria-label="장비 옵션 검색" style="flex:1 1 160px;max-width:280px">

        <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--ink-secondary)">
          장착 레벨
          <select id="gear-level" class="filter-select" aria-label="장착 레벨 선택">
            ${levelKeys.map(lv => `<option value="${esc(lv)}" ${lv === selectedLevel ? 'selected' : ''}>Lv.${esc(lv)}</option>`).join('')}
          </select>
        </label>
      </div>

      <section class="panel">
        <div class="panel-head">
          <h2>${esc(SLOT_LABELS[slot])} · 일반 옵션 범위 (+0 기본)</h2>
          <span class="count-pill" id="gear-count">${gearList.length}종</span>
        </div>
        <div class="table-scroll" id="gear-rows-host"></div>
      </section>

      ${commonOptions.length ? `
        <section class="panel">
          <div class="panel-head">
            <h2>${esc(SLOT_LABELS[slot])} · ${ARMOR_SLOTS.includes(slot) ? '방어구 계열 고유 효과' : '공용 고유 효과'} (${commonOptions.length}종)</h2>
            <div class="toolbar-group" role="group" aria-label="공용 고유 효과 등급">
              ${['4', '5', '6', '7', '8'].map(g => `
                <button type="button" class="seg-btn" data-common-grade="${g}" aria-pressed="${g === commonGrade}">${esc(ctx.catalog.grades?.[g] || `${g}등급`)}</button>
              `).join('')}
            </div>
          </div>
          <div class="table-scroll" id="common-opt-host"></div>
        </section>` : ''}

      ${slot === 'weapon' ? `
        <section class="panel">
          <div class="panel-head"><h2>무기 소켓 규칙 · 캐릭터별 전용 고유 옵션 (${exclusiveOptCount}종)</h2></div>
          <div style="padding:12px 14px;display:flex;flex-direction:column;gap:10px">
            <p style="font-size:12.5px;color:var(--ink-secondary)">${esc(ctx.catalog.loadout?.commonWeapon || '')} 본체 고유 효과와 다른 소켓에 같은 각인을 중복 장착할 수 없습니다.</p>
            <div class="stats-grid">
              ${Object.entries(ctx.catalog.loadout?.socketsByWeaponGrade || {}).map(([g, cnt]) => `
                <div class="stat-tile"><span>${esc(ctx.catalog.grades?.[g] || g)} 본체</span><strong>추가 소켓 ${esc(cnt)}칸</strong></div>
              `).join('')}
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:4px">
              ${[...ctx.heroes].sort((a, b) => a.name.localeCompare(b.name, 'ko')).map(h => `
                <a class="btn-xs" href="${esc(nav.link('캐릭터', h.id, { '탭': '전용 고유 옵션' }))}">${esc(h.name)}</a>
              `).join('')}
            </div>
          </div>
        </section>` : ''}

      <section class="panel">
        <div class="panel-head"><h2>월드 보스 인장 (5종 · 1단계 기준)</h2></div>
        <div class="table-scroll">
          <table class="data-grid responsive-cards">
            <thead><tr><th>인장</th><th>2부위 · 1단계</th><th>4부위 · 1단계</th></tr></thead>
            <tbody>
              ${Object.entries(ctx.catalog.seals || {}).map(([id, s]) => {
                const fill = (tpl, entry) => {
                  const vals = typeof entry === 'number' ? { v: entry } : (entry || {});
                  return String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => String(vals[k] ?? ''));
                };
                return `
                  <tr>
                    <td data-label="인장"><strong>${esc(sealNames[id] || id)}</strong></td>
                    <td data-label="2부위">${esc(fill(s.p2, s.v2?.[0]))}</td>
                    <td class="card-span-2" data-label="4부위">${esc(fill(s.p4, s.v4?.[0]))}</td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </section>

      ${riftSeals.length ? `
        <section class="panel">
          <div class="panel-head"><h2>대균열 방어구 인장 (${riftSeals.length}종)</h2></div>
          <div class="table-scroll">
            <table class="data-grid responsive-cards">
              <thead><tr><th>인장</th><th>부위</th><th>효과 (단계별)</th><th>ID</th></tr></thead>
              <tbody>
                ${riftSeals.map(rs => {
                  const vals = Array.isArray(rs.values) && rs.values.length
                    ? rs.values.map(v => typeof v === 'number' ? (Math.abs(v) <= 1 ? `${(v * 100).toFixed(1)}%` : String(v)) : JSON.stringify(v)).join(' / ')
                    : '';
                  return `
                    <tr>
                      <td data-label="인장"><strong>${esc(rs.name || rs.id)}</strong></td>
                      <td data-label="부위">${esc(SLOT_LABELS[rs.slot] || rs.slot || '방어구')}</td>
                      <td class="card-span-2" data-label="효과">${esc(rs.text || rs.stat || '')}${vals ? ` (${esc(vals)})` : ''}</td>
                      <td data-label="ID"><span class="code-id">${esc(rs.id)}</span></td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </section>` : ''}
    </div>`;

  function paintArmorSets() {
    const host = main.querySelector('#armor-sets-host');
    if (!host) return;
    const term = search.trim().toLowerCase();
    const visibleSets = orderedSets.filter(s => {
      if (selectedFamily !== 'all' && s.id !== selectedFamily) return false;
      if (!term) return true;
      const slotOpts = (s.ids || []).map(id => commonById.get(id)).filter(Boolean);
      const hay = [
        s.id, s.name, s.prefix || '', s.p2 || '', s.p3 || '', s.p5 || '',
        FAMILY_ROLE_META[s.id]?.tag || '',
        ...slotOpts.map(o => `${o.id} ${o.name} ${o.fullName || ''} ${o.intrinsicTextByGrade?.[armorGrade] || ''}`),
      ].join(' ').toLowerCase();
      return hay.includes(term);
    });

    const cntEl = main.querySelector('#armor-set-count');
    if (cntEl) cntEl.textContent = `${visibleSets.length}계열 · ${visibleSets.reduce((a, s) => a + (s.ids?.length || 0), 0)}고유`;

    if (!visibleSets.length) {
      host.innerHTML = '<div class="empty-box" style="padding:20px"><p>검색어와 일치하는 방어구 세트 계열 또는 고유 효과가 없습니다.</p></div>';
      return;
    }

    const gradeNameKo = armorGrade === '4' ? '전설·불멸' : (armorGrade === '6' ? '초월' : '신화·신화(改)');
    const isSingle = visibleSets.length === 1;

    host.innerHTML = `
      <div class="gear-family-grid ${isSingle ? 'is-single' : ''}">
        ${visibleSets.map(s => {
          const meta = FAMILY_ROLE_META[s.id] || null;
          const slotItems = (s.ids || [])
            .map(id => commonById.get(id))
            .filter(Boolean)
            .sort((a, b) => ARMOR_SLOTS.indexOf(a.intrinsicSlot) - ARMOR_SLOTS.indexOf(b.intrinsicSlot));
          return `
            <article class="gear-family-card" data-armor-family-card="${esc(s.id)}">
              <div class="gear-family-head">
                <div class="gear-family-title">
                  <strong>${esc(s.name)}</strong>
                  ${s.prefix ? `<span class="code-id">${esc(s.prefix)}</span>` : ''}
                  ${meta ? `<span class="role-pill">${esc(meta.tag)}</span>` : ''}
                </div>
                <span class="code-id">${esc(s.id)}</span>
              </div>

              <div class="gear-step-list">
                <div class="gear-step-row">
                  <span class="gear-step-badge">2부위</span>
                  <span>${esc(s.p2 || '—')}</span>
                </div>
                <div class="gear-step-row">
                  <span class="gear-step-badge is-p3">3부위</span>
                  <span>${esc(s.p3 || '—')}</span>
                </div>
                <div class="gear-step-row">
                  <span class="gear-step-badge is-p5">5부위</span>
                  <span>${esc(s.p5 || '—')}</span>
                </div>
              </div>

              ${armorViewMode === 'full' ? `
                <div class="gear-slot-list" aria-label="${esc(s.name)} 5부위 고유 효과 (${esc(gradeNameKo)})">
                  ${slotItems.map(opt => {
                    const isSlotMatch = opt.intrinsicSlot === slot;
                    const scaleStr = formatGradeScaleStrip(opt);
                    const desc = opt.intrinsicTextByGrade?.[armorGrade] || opt.intrinsicTextByGrade?.['7'] || '수치 미확인';
                    return `
                      <div class="gear-slot-item ${isSlotMatch ? 'is-active-slot' : ''}">
                        <div class="gear-slot-top">
                          <span class="gear-slot-name">
                            <span class="code-id">${esc(SLOT_LABELS[opt.intrinsicSlot] || opt.intrinsicSlot)}</span>
                            <strong>${esc(opt.fullName || opt.name)}</strong>
                            <span class="code-id" style="opacity:0.75">${esc(opt.id)}</span>
                          </span>
                          ${scaleStr ? `<span class="gear-slot-scale" title="전설(4~5) / 초월(6) / 신화(7~8) 기준 수치">${esc(scaleStr)}</span>` : ''}
                        </div>
                        <div class="gear-slot-desc">${esc(desc)}</div>
                      </div>`;
                  }).join('')}
                </div>` : ''}
            </article>`;
        }).join('')}
      </div>`;
  }

  function paintRows() {
    const term = search.trim().toLowerCase();
    const filtered = gearList.filter(x => `${x.name} ${x.id} ${SLOT_LABELS[slot]}`.toLowerCase().includes(term));
    main.querySelector('#gear-count').textContent = `${filtered.length}종`;
    const host = main.querySelector('#gear-rows-host');
    if (!filtered.length) {
      host.innerHTML = '<div class="empty-box"><p>일치하는 일반 옵션이 없습니다.</p></div>';
      return;
    }
    host.innerHTML = `
      <table class="data-grid responsive-cards">
        <thead><tr><th>옵션</th><th class="num-col">Lv.${esc(selectedLevel)} 기본 한 줄 범위</th><th>ID</th></tr></thead>
        <tbody>
          ${filtered.map(x => {
            const range = x.ranges?.[selectedLevel];
            const suffix = x.fmt === 'pct' ? '%' : '';
            const rangeTxt = Array.isArray(range) ? `${fmtRaw(range[0])}${suffix} ~ ${fmtRaw(range[1])}${suffix}` : '미확인';
            return `
              <tr>
                <td data-label="옵션"><strong>${esc(x.name)}</strong></td>
                <td class="num-col num" data-label="기본 범위">${esc(rangeTxt)}</td>
                <td data-label="ID"><span class="code-id">${esc(x.id)}</span></td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>`;
  }

  function paintCommon() {
    const host = main.querySelector('#common-opt-host');
    if (!host) return;
    const isArmorSlot = ARMOR_SLOTS.includes(slot);
    host.innerHTML = `
      <table class="data-grid responsive-cards">
        <thead><tr><th>고유 효과</th><th>${isArmorSlot ? '세트 계열' : '연결 베이스'}</th><th>효과 (${esc(ctx.catalog.grades?.[commonGrade] || commonGrade)})</th></tr></thead>
        <tbody>
          ${commonOptions.map(o => {
            const fam = o.family ? setsMap[o.family] : null;
            const scaleStr = isArmorSlot ? formatGradeScaleStrip(o) : '';
            return `
              <tr>
                <td data-label="고유 효과"><strong>${esc(o.fullName || o.name)}</strong><br><span class="code-id">${esc(o.id)}</span></td>
                <td data-label="${isArmorSlot ? '세트 계열' : '연결 베이스'}">${fam ? `<span class="role-pill">${esc(fam.name)}</span>` : esc(ctx.catalog.bases?.[o.nativeBases?.[0]] || o.nativeBases?.[0] || '공용')}</td>
                <td class="card-span-2" data-label="효과">
                  <div>${esc(o.intrinsicTextByGrade?.[commonGrade] || '수치 미확인')}</div>
                  ${scaleStr ? `<div class="gear-slot-scale" style="margin-top:2px">${esc(scaleStr)}</div>` : ''}
                </td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>`;
  }

  main.querySelector('#gear-search')?.addEventListener('input', e => {
    search = e.target.value;
    history.replaceState(history.state, '', nav.href('장비', slot, { '검색': search || null, '레벨': selectedLevel }));
    paintRows();
    paintArmorSets();
  });

  main.querySelector('#gear-level')?.addEventListener('change', e => {
    selectedLevel = e.target.value;
    history.replaceState(history.state, '', nav.href('장비', slot, { '검색': search || null, '레벨': selectedLevel }));
    paintRows();
  });

  main.querySelectorAll('[data-armor-fam]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedFamily = btn.dataset.armorFam || 'all';
      main.querySelectorAll('[data-armor-fam]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.armorFam === selectedFamily)));
      paintArmorSets();
    });
  });

  main.querySelectorAll('[data-armor-grade]').forEach(btn => {
    btn.addEventListener('click', () => {
      armorGrade = btn.dataset.armorGrade || '7';
      main.querySelectorAll('[data-armor-grade]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.armorGrade === armorGrade)));
      paintArmorSets();
    });
  });

  main.querySelectorAll('[data-armor-view]').forEach(btn => {
    btn.addEventListener('click', () => {
      armorViewMode = btn.dataset.armorView === 'compact' ? 'compact' : 'full';
      main.querySelectorAll('[data-armor-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.armorView === armorViewMode)));
      paintArmorSets();
    });
  });

  main.querySelectorAll('[data-common-grade]').forEach(btn => {
    btn.addEventListener('click', () => {
      commonGrade = btn.dataset.commonGrade;
      main.querySelectorAll('[data-common-grade]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.commonGrade === commonGrade)));
      paintCommon();
    });
  });

  paintArmorSets();
  paintRows();
  paintCommon();
}
