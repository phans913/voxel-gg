/**
 * Voxel.GG v2 — Gear Options (43), Common/Exclusive Unique Options (260), Sets (3) & World Boss Seals (5)
 */

import { SLOT_LABELS, esc, fmtRaw } from '../format.js';

export function renderGearView(main, ctx, route, nav) {
  const slot = SLOT_LABELS[route.id] ? route.id : 'weapon';
  const q = route.params;
  const gearList = ctx.catalog.gear?.[slot] || [];
  const levelKeys = gearList[0]?.ranges ? Object.keys(gearList[0].ranges) : ['99'];
  let selectedLevel = levelKeys.includes(q.get('레벨')) ? q.get('레벨') : (levelKeys.includes('99') ? '99' : levelKeys[levelKeys.length - 1]);
  let search = q.get('검색') || '';
  let commonGrade = '7';

  const commonOptions = (ctx.catalog.commonOptions || []).filter(o => o.intrinsicSlot === slot);
  const sealNames = ctx.catalog.entry?.worldBoss?.steps?.NAMES || {};

  main.innerHTML = `
    <section class="telemetry-strip">
      <div class="telemetry-head">
        <h1 tabindex="-1">장비 옵션 · 고유 효과</h1>
        <span class="meta-pill">6부위 · 일반 옵션 <strong>43종</strong> · 고유 효과 <strong>260종</strong></span>
      </div>
      <div class="telemetry-meta">
        <a class="btn-xs" href="./conversion/index.html#character">장비 교체 스펙 환산 →</a>
      </div>
    </section>

    <div class="view-body">
      <div class="toolbar">
        <div class="toolbar-group" role="group" aria-label="장비 부위">
          ${Object.entries(SLOT_LABELS).map(([id, label]) => `
            <a class="seg-btn" href="${esc(nav.href('장비', id))}" ${id === slot ? 'aria-current="page"' : ''}>${esc(label)}</a>
          `).join('')}
        </div>

        <input type="search" id="gear-search" class="filter-input" value="${esc(search)}" placeholder="옵션명 또는 ID 검색..." aria-label="장비 옵션 검색" style="flex:1 1 160px;max-width:260px">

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
            <h2>${esc(SLOT_LABELS[slot])} · 공용 고유 효과 (${commonOptions.length}종)</h2>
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
          <div class="panel-head"><h2>무기 소켓 규칙 · 캐릭터별 전용 고유 옵션 (240종)</h2></div>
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
        <div class="panel-head"><h2>장비 세트 (3종)</h2></div>
        <div class="table-scroll">
          <table class="data-grid responsive-cards">
            <thead><tr><th>세트</th><th>획득처</th><th>2세트 효과</th><th>4세트 효과</th></tr></thead>
            <tbody>
              ${Object.values(ctx.catalog.sets || {}).map(s => `
                <tr>
                  <td data-label="세트"><strong>${esc(s.name)}</strong></td>
                  <td data-label="획득처">${esc(s.src)}</td>
                  <td data-label="2세트">${esc(s.p2)}</td>
                  <td data-label="4세트">${esc(s.p4)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </section>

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
    </div>`;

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
    host.innerHTML = `
      <table class="data-grid responsive-cards">
        <thead><tr><th>고유 효과</th><th>연결 베이스</th><th>효과 (${esc(ctx.catalog.grades?.[commonGrade] || commonGrade)})</th></tr></thead>
        <tbody>
          ${commonOptions.map(o => `
            <tr>
              <td data-label="고유 효과"><strong>${esc(o.name)}</strong><br><span class="code-id">${esc(o.id)}</span></td>
              <td data-label="연결 베이스">${esc(ctx.catalog.bases?.[o.nativeBases?.[0]] || o.nativeBases?.[0] || '공용')}</td>
              <td class="card-span-2" data-label="효과">${esc(o.intrinsicTextByGrade?.[commonGrade] || '수치 미확인')}</td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }

  main.querySelector('#gear-search')?.addEventListener('input', e => {
    search = e.target.value;
    history.replaceState(history.state, '', nav.href('장비', slot, { '검색': search || null, '레벨': selectedLevel }));
    paintRows();
  });

  main.querySelector('#gear-level')?.addEventListener('change', e => {
    selectedLevel = e.target.value;
    history.replaceState(history.state, '', nav.href('장비', slot, { '검색': search || null, '레벨': selectedLevel }));
    paintRows();
  });

  main.querySelectorAll('[data-common-grade]').forEach(btn => {
    btn.addEventListener('click', () => {
      commonGrade = btn.dataset.commonGrade;
      main.querySelectorAll('[data-common-grade]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.commonGrade === commonGrade)));
      paintCommon();
    });
  });

  paintRows();
  paintCommon();
}
