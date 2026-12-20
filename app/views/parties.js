/**
 * Voxel.GG v2 — Support >= 1 (18,550 Formations) Smart Party Explorer
 * Supports instant filtering by support count (All 1+ / 1 / 2 / 3+),
 * pin required heroes (up to 4), exclude heroes, clear-only toggle,
 * multi-metric sorting, 50-row pagination, and top-500 full build inspection.
 */

import {
  esc, avatarHtml, tierBadge, fmtDps, fmtPct, fmtSec, fmtInt, compareNumbers,
  engravingModePillHtml, engravingSwitcherHtml,
} from '../format.js';
import { store } from '../state.js';
import { loadPartiesIndex } from '../data-adapter.js';
import { saveStore } from '../save-store.js';
import { openSaveModal } from '../overlays/save-modal.js';

export async function renderPartiesView(main, ctx, route, nav) {
  const m = ctx.simManifest;
  const engMode = ctx.engravingMode;
  const is1Eng = engMode === 1;
  main.innerHTML = `
    <section class="telemetry-strip" aria-label="조합 탐색 상태">
      <div class="telemetry-head">
        <h1 tabindex="-1">4인 조합 탐색기 (보조 1+ · 몹 몰이 1+)</h1>
        ${engravingModePillHtml(engMode)}
        <span class="meta-pill"><strong>support ≥ 1 · pull ≥ 1</strong></span>
        <span class="meta-pill">유효 편성 <strong>${fmtInt(m?.policy?.eligibleSupportGe1 ?? 54325)}</strong> / 전체 ${fmtInt(m?.policy?.totalUniqueFormations ?? 91390)}</span>
        <span class="meta-pill">생흡 <strong>${m?.policy?.lifestealPct ?? 10}%</strong></span>
      </div>
      <div class="telemetry-meta" id="party-support-meta">
        <span class="meta-pill">1보조 <strong>38,822</strong></span>
        <span class="meta-pill">2보조 <strong>13,654</strong></span>
        <span class="meta-pill">3보조 <strong>1,779</strong></span>
        <span class="meta-pill">4보조 <strong>70</strong></span>
      </div>
    </section>

    <div class="view-body" id="party-view-body">
      <div class="empty-box"><p>${fmtInt(m?.policy?.eligibleSupportGe1 ?? 54325)}개 조합 인덱스를 불러오는 중입니다...</p></div>
    </div>`;

  const indexData = await loadPartiesIndex(engMode);
  const host = main.querySelector('#party-view-body');

  if (!indexData || !Array.isArray(indexData.rows) || !indexData.rows.length) {
    host.innerHTML = `
      <div class="toolbar" role="region" aria-label="조합 필터">
        ${engravingSwitcherHtml(engMode)}
      </div>
      <div class="notice-banner">
        <div>
          <strong>전무 1옵션 (본체 단독) · 보조 1+ · 몹 몰이 1+ (${fmtInt(m?.policy?.eligibleSupportGe1 ?? 54325)}편성) 시뮬레이션 집계 대기 중</strong>
          <p style="margin-top:4px;color:var(--ink-secondary)">
            전무 1옵션 본측정이 완료되면 이 화면에서 보조 1명/2명/3+명별 필터, 보유 캐릭터 핀(최대 4명), 제외 캐릭터, 클리어 시간·DPS·유지력 정렬이 즉시 활성화됩니다.
          </p>
        </div>
        <a class="btn-ghost" href="${esc(nav ? nav.link('캐릭터') : '#캐릭터')}">캐릭터 티어표로</a>
      </div>`;
    return;
  }

  const allRows = indexData.rows;
  const sc = indexData.supportCounts || { '1': 38822, '2': 13654, '3': 1779, '4': 70 };
  const supMetaEl = main.querySelector('#party-support-meta');
  if (supMetaEl) {
    supMetaEl.innerHTML = `
      <span class="meta-pill">1보조 <strong>${fmtInt(sc['1'] ?? 0)}</strong></span>
      <span class="meta-pill">2보조 <strong>${fmtInt(sc['2'] ?? 0)}</strong></span>
      <span class="meta-pill">3보조 <strong>${fmtInt(sc['3'] ?? 0)}</strong></span>
      <span class="meta-pill">4보조 <strong>${fmtInt(sc['4'] ?? 0)}</strong></span>`;
  }
  const sortedHeroes = [...ctx.heroes].sort((a, b) => a.name.localeCompare(b.name, 'ko'));

  // If direct partyId route was opened (#파티/{id}), pre-inspect it
  if (route.id) {
    const direct = allRows.find(r => r.id === route.id);
    if (direct) store.inspect({ type: 'party', id: direct.id, data: direct });
  }

  function renderExplorer() {
    const f = store.partyFilter;

    // Filter rows
    const ownedSet = saveStore.ownedSet;
    const ownedActive = Boolean(f.ownedOnly && saveStore.isLinked);
    const filtered = allRows.filter(row => {
      if (f.support === '1' && row.supportCount !== 1) return false;
      if (f.support === '2' && row.supportCount !== 2) return false;
      if (f.support === '3+' && row.supportCount < 3) return false;
      if (f.clearOnly && !row.clear) return false;
      if (ownedActive && !row.members.every(id => ownedSet.has(id))) return false;
      if (f.include.length && !f.include.every(id => row.members.includes(id))) return false;
      if (f.exclude.length && f.exclude.some(id => row.members.includes(id))) return false;
      return true;
    });

    // Sort rows (raw precision)
    filtered.sort((a, b) => {
      if (f.sort === 'score') {
        if (a.rank != null && b.rank != null) {
          return f.dir === 'desc' ? a.rank - b.rank : b.rank - a.rank;
        }
        return compareNumbers(a.score, b.score, f.dir);
      }
      if (f.sort === 'clearTimeSec') {
        return compareNumbers(a.clear ? a.clearTimeSec : null, b.clear ? b.clearTimeSec : null, f.dir === 'desc' ? 'asc' : 'desc');
      }
      return compareNumbers(a[f.sort], b[f.sort], f.dir);
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / f.pageSize));
    if (f.page > totalPages) f.page = totalPages;
    const start = (f.page - 1) * f.pageSize;
    const pageRows = filtered.slice(start, start + f.pageSize);

    const heroOptions = sortedHeroes.map(h =>
      `<option value="${esc(h.id)}">${esc(h.name)} (${h.partyRole === 'healer' ? '보조' : '딜러'})</option>`
    ).join('');

    host.innerHTML = `
      <div class="toolbar" role="region" aria-label="조합 필터">
        <div class="toolbar-group" role="group" aria-label="보조 캐릭터 수">
          ${[
            ['all', `전체 1+ (${fmtInt(allRows.length)})`],
            ['1', `1보조 · 3딜1보 (${fmtInt(sc['1'])})`],
            ['2', `2보조 · 2딜2보 (${fmtInt(sc['2'])})`],
            ['3+', `3+보조 (${fmtInt((sc['3'] || 0) + (sc['4'] || 0))})`],
          ].map(([val, label]) => `
            <button type="button" class="seg-btn" data-sup="${val}" aria-pressed="${f.support === val}">${label}</button>
          `).join('')}
        </div>

        ${engravingSwitcherHtml(engMode)}

        <label style="display:inline-flex;align-items:center;gap:5px;font-size:12.5px;color:var(--ink-secondary);cursor:pointer">
          <input type="checkbox" id="party-clear-only" ${f.clearOnly ? 'checked' : ''}> 클리어 편성만
        </label>

        <label class="owned-toggle ${ownedActive ? 'is-active' : ''}" title="${saveStore.isLinked ? `보유 캐릭터 ${ownedSet.size}명으로 구성 가능한 조합만 보기` : 'save.json 연동 후 내 보유 캐릭터만으로 조합 필터링'}">
          <input type="checkbox" id="party-owned-only" ${ownedActive ? 'checked' : ''}>
          <span>내 보유 캐릭터만${saveStore.isLinked ? ` (${ownedSet.size})` : ''}</span>
        </label>

        <span class="toolbar-spacer"></span>

        <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--ink-secondary)">
          정렬
          <select id="party-sort-select" class="filter-select" aria-label="파티 정렬 기준">
            <option value="score" ${f.sort === 'score' ? 'selected' : ''}>균열 종합 성과순</option>
            <option value="clearTimeSec" ${f.sort === 'clearTimeSec' ? 'selected' : ''}>클리어 시간 빠른순</option>
            <option value="dps" ${f.sort === 'dps' ? 'selected' : ''}>파티 DPS 높은순</option>
            <option value="sustain" ${f.sort === 'sustain' ? 'selected' : ''}>파티 유지력 높은순</option>
            <option value="top100Weight" ${f.sort === 'top100Weight' ? 'selected' : ''}>상위 100 가중치순</option>
          </select>
        </label>
      </div>

      <section class="panel">
        <!-- Pin / Exclude Interactive Bar -->
        <div class="pin-bar">
          <select id="party-pin-include" class="filter-select" aria-label="필수 포함 캐릭터 추가" style="height:30px">
            <option value="">+ 필수 포함 (최대 4)</option>
            ${heroOptions}
          </select>
          <select id="party-pin-exclude" class="filter-select" aria-label="제외 캐릭터 추가" style="height:30px">
            <option value="">− 제외 캐릭터</option>
            ${heroOptions}
          </select>

          ${f.include.map(id => {
            const h = ctx.heroesById.get(id);
            return `<span class="pin-chip">${h ? avatarHtml(h, 'sm') : ''}<span>포함: ${esc(h?.name || id)}</span><button type="button" data-unpin="${esc(id)}" aria-label="${esc(h?.name || id)} 포함 해제">×</button></span>`;
          }).join('')}

          ${f.exclude.map(id => {
            const h = ctx.heroesById.get(id);
            return `<span class="pin-chip exclude"><span>제외: ${esc(h?.name || id)}</span><button type="button" data-unpin="${esc(id)}" aria-label="${esc(h?.name || id)} 제외 해제">×</button></span>`;
          }).join('')}

          ${(f.include.length || f.exclude.length || f.support !== 'all' || f.clearOnly || f.ownedOnly)
            ? `<button type="button" class="btn-xs" id="party-reset">초기화</button>` : ''}

          <span class="toolbar-spacer"></span>
          <span class="count-pill">${fmtInt(filtered.length)}편성</span>
        </div>

        <div class="table-scroll">
          ${pageRows.length ? `
            <table class="data-grid responsive-cards" aria-label="균열 4인 조합 목록">
              <thead>
                <tr>
                  <th scope="col">순위 · 티어</th>
                  <th scope="col">4인 편성 (리더 ★)</th>
                  <th scope="col">보조 수</th>
                  <th scope="col" class="num-col">클리어 / 진행도</th>
                  <th scope="col" class="num-col">파티 DPS</th>
                  <th scope="col" class="num-col">4인 유지력</th>
                  <th scope="col" class="num-col">채택/유효</th>
                </tr>
              </thead>
              <tbody>
                ${pageRows.map(row => {
                  const selected = store.inspectorTarget?.type === 'party' && store.inspectorTarget?.id === row.id;
                  const members = row.members.map(id => ctx.heroesById.get(id) || { id, name: id, aspect: 'strife', partyRole: 'dps' });
                  return `
                    <tr class="selectable ${selected ? 'is-selected' : ''}" data-party-id="${esc(row.id)}" tabindex="0">
                      <td data-label="순위 · 티어">
                        <div style="display:flex;align-items:center;gap:6px">
                          <span class="num" style="color:var(--ink-secondary)">#${fmtInt(row.rank)}</span>
                          ${tierBadge(row.tier, '편성')}
                        </div>
                      </td>
                      <td class="card-span-2 no-label" data-label="편성">
                        <div class="party-members-strip">
                          ${members.map((h, i) => `
                            <div class="party-member-mini" title="${esc(h.name)} (${h.partyRole === 'healer' ? '보조' : '딜러'})">
                              ${avatarHtml(h, 'sm')}
                              <span>${i === 0 ? '★' : ''}${esc(h.name)}</span>
                            </div>`).join('')}
                        </div>
                      </td>
                      <td data-label="구성">
                        <span class="role-pill ${row.supportCount === 1 ? 'role-dps' : 'role-healer'}">${4 - row.supportCount}딜 ${row.supportCount}보</span>
                      </td>
                      <td class="num-col" data-label="결과 · 시간">
                        <div class="metric-stack">
                          <span class="metric-val ${row.clear ? 'positive' : ''}">${row.clear ? `클리어 ${fmtSec(row.clearTimeSec)}` : `진행 ${fmtPct(row.progressPct, 1)}`}</span>
                          <span class="metric-sub">성공률 ${fmtPct(row.clearRatePct, 0)}</span>
                        </div>
                      </td>
                      <td class="num-col" data-label="파티 DPS">
                        <span class="metric-val">${fmtDps(row.dps)}</span>
                      </td>
                      <td class="num-col" data-label="파티 유지력">
                        <span class="metric-val">${fmtPct(row.sustain, 2)}</span>
                      </td>
                      <td class="num-col" data-label="상위25% 분모">
                        <span class="num" style="color:var(--ink-secondary)">${fmtInt(row.adoptedBuilds)}/${fmtInt(row.validBuilds)}</span>
                      </td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>` : `
            <div class="empty-box">
              <strong>조건에 맞는 4인 편성이 없습니다</strong>
              <p>필수 포함/제외 캐릭터 또는 보조 수 조건을 완화해 보세요.</p>
              <button type="button" class="btn-ghost" id="party-empty-reset">조건 초기화</button>
            </div>`}
        </div>

        <div class="pagination">
          <span>${fmtInt(filtered.length)}편성 중 ${filtered.length ? `${fmtInt(start + 1)}–${fmtInt(Math.min(start + f.pageSize, filtered.length))}` : '0'} 표시 · 행 클릭 시 우측 인스펙터에서 전원 ${is1Eng ? '스킬·단독 각인' : '장착'} 확인</span>
          <div class="page-buttons">
            <button type="button" class="btn-xs" id="page-prev" ${f.page <= 1 ? 'disabled' : ''}>이전</button>
            <span class="num" style="padding:0 6px">${f.page} / ${totalPages}</span>
            <button type="button" class="btn-xs" id="page-next" ${f.page >= totalPages ? 'disabled' : ''}>다음</button>
          </div>
        </div>
      </section>`;

    // Bind events
    host.querySelectorAll('button[data-sup]').forEach(btn => {
      btn.addEventListener('click', () => {
        store.partyFilter.support = btn.dataset.sup;
        store.partyFilter.page = 1;
        renderExplorer();
      });
    });

    host.querySelector('#party-clear-only')?.addEventListener('change', e => {
      store.partyFilter.clearOnly = e.target.checked;
      store.partyFilter.page = 1;
      renderExplorer();
    });

    host.querySelector('#party-owned-only')?.addEventListener('change', e => {
      if (e.target.checked && !saveStore.isLinked) {
        e.target.checked = false;
        openSaveModal({
          reason: '내 보유 캐릭터만 필터를 켜려면 로컬 save.json을 먼저 연동해 주세요.',
          onSynced: () => {
            store.partyFilter.ownedOnly = true;
            store.partyFilter.page = 1;
            renderExplorer();
          },
        });
        return;
      }
      store.partyFilter.ownedOnly = e.target.checked;
      store.partyFilter.page = 1;
      renderExplorer();
    });

    host.querySelector('#party-sort-select')?.addEventListener('change', e => {
      store.partyFilter.sort = e.target.value;
      store.partyFilter.page = 1;
      renderExplorer();
    });

    host.querySelector('#party-pin-include')?.addEventListener('change', e => {
      if (e.target.value) {
        store.togglePartyPin(e.target.value, 'include');
        renderExplorer();
      }
    });

    host.querySelector('#party-pin-exclude')?.addEventListener('change', e => {
      if (e.target.value) {
        store.togglePartyPin(e.target.value, 'exclude');
        renderExplorer();
      }
    });

    host.querySelectorAll('[data-unpin]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.unpin;
        store.partyFilter.include = store.partyFilter.include.filter(x => x !== id);
        store.partyFilter.exclude = store.partyFilter.exclude.filter(x => x !== id);
        store.partyFilter.page = 1;
        renderExplorer();
      });
    });

    host.querySelector('#party-reset')?.addEventListener('click', () => { store.resetPartyFilter(); renderExplorer(); });
    host.querySelector('#party-empty-reset')?.addEventListener('click', () => { store.resetPartyFilter(); renderExplorer(); });

    host.querySelector('#page-prev')?.addEventListener('click', () => {
      if (store.partyFilter.page > 1) { store.partyFilter.page -= 1; renderExplorer(); window.scrollTo({ top: 0 }); }
    });
    host.querySelector('#page-next')?.addEventListener('click', () => {
      if (store.partyFilter.page < totalPages) { store.partyFilter.page += 1; renderExplorer(); window.scrollTo({ top: 0 }); }
    });

    host.querySelectorAll('tbody tr[data-party-id]').forEach(tr => {
      tr.addEventListener('click', () => {
        const row = pageRows.find(r => r.id === tr.dataset.partyId);
        if (!row) return;
        store.inspect({ type: 'party', id: row.id, data: row });
        host.querySelectorAll('tbody tr.is-selected').forEach(el => el.classList.remove('is-selected'));
        tr.classList.add('is-selected');
      });
    });
  }

  renderExplorer();
  const unsub = saveStore.subscribe(() => {
    if (!saveStore.isLinked) store.partyFilter.ownedOnly = false;
    renderExplorer();
  });
  return () => unsub();
}
