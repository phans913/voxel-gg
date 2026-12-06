/**
 * Voxel.GG v2 — Main Entrypoint & Legacy-Compatible Hash Router
 * Preserves 100% URL/hash compatibility and global engraving mode (?각인=1 | ?각인=3):
 * - #캐릭터, #캐릭터/{id}, #캐릭터/{id}?탭=스킬%20투자|전용%20고유%20옵션|...
 * - #캐릭터?역할=파티, #조합, /party-rankings.html -> Support >= 1 Party Explorer
 * - 기준=이전|균열 -> Rift, 기준=150|보스 -> World Boss
 * - 각인=1 -> Single-Body Engraving (각인 1개 · 본체 단독), 각인=3 or omitted -> Full 3 Engravings
 * - #장비/{slot}, #상성, /conversion/index.html#rift|#boss|#character
 * - 패치=r110|r108 / buildId / 탭=150단 빌드 -> history/v14/ archive redirect & back-button preservation
 */

import { loadBootstrapData, switchSimMode, loadPartiesIndex, loadHeroDetailSim } from './data-adapter.js';
import { store } from './state.js';
import { saveStore } from './save-store.js';
import { renderTiersView } from './views/tiers.js';
import { renderPartiesView } from './views/parties.js';
import { renderAlloutView } from './views/allout.js';
import { renderPartyConversionView } from './views/party-conversion.js';
import { renderHeroDetailView } from './views/hero-detail.js';
import { renderGearView } from './views/gear.js';
import { renderMatchupsView } from './views/matchups.js';
import { renderInspector } from './views/inspector.js';
import { openCommandPalette } from './overlays/command-palette.js';
import { openComparator } from './overlays/comparator.js';
import { openSaveModal } from './overlays/save-modal.js';

let appCtx = null;
let cleanupCurrentView = null;
let routeRenderSeq = 0;

const SECTION_ALIASES = {
  '조합': '파티',
  characters: '캐릭터',
  parties: '파티',
  allout: '총력전',
  account: '내계정',
  '계정': '내계정',
  '파티환산': '파티환산',
  'party-conversion': '파티환산',
  partyconv: '파티환산',
  slots: '장비',
  matchups: '상성',
};

function parseEngravingMode(params) {
  return params?.get('각인') === '1' ? 1 : 3;
}

function readRoute() {
  const hash = location.hash.slice(1);
  const cut = hash.indexOf('?');
  const pathPart = cut < 0 ? hash : hash.slice(0, cut);
  const queryPart = cut < 0 ? '' : hash.slice(cut + 1);
  const [rawSection = '', rawId = ''] = pathPart.split('/').map(seg => {
    try { return decodeURIComponent(seg); } catch { return seg; }
  });
  const section = SECTION_ALIASES[rawSection] || rawSection || '캐릭터';
  const params = new URLSearchParams(queryPart);
  return {
    rawSection: rawSection || '캐릭터',
    section,
    id: rawId,
    params,
    engravingMode: parseEngravingMode(params),
  };
}

function buildHref(section, id = '', changes = {}) {
  const params = new URLSearchParams(readRoute().params);
  for (const [k, v] of Object.entries(changes)) {
    if (v === null || v === undefined || v === '') params.delete(k);
    else params.set(k, String(v));
  }
  if (params.get('각인') === '3') params.delete('각인');
  const base = '#' + encodeURIComponent(section) + (id ? '/' + encodeURIComponent(id) : '');
  return params.size ? `${base}?${params.toString()}` : base;
}

function buildLink(section, id = '', query = {}) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== null && v !== undefined && v !== '') params.set(k, String(v));
  }
  const mode = store.engravingMode;
  if (!('각인' in query)) {
    if (mode === 1) params.set('각인', '1');
  } else if (params.get('각인') === '3') {
    params.delete('각인');
  }
  const base = '#' + encodeURIComponent(section) + (id ? '/' + encodeURIComponent(id) : '');
  return params.size ? `${base}?${params.toString()}` : base;
}

function withEngraving(rawHash) {
  if (!rawHash || !rawHash.startsWith('#')) return rawHash;
  if (store.engravingMode !== 1) return rawHash;
  const cut = rawHash.indexOf('?');
  const base = cut < 0 ? rawHash : rawHash.slice(0, cut);
  const params = new URLSearchParams(cut < 0 ? '' : rawHash.slice(cut + 1));
  if (!params.has('각인')) params.set('각인', '1');
  return `${base}?${params.toString()}`;
}

export const navApi = {
  readRoute,
  href: buildHref,
  link: buildLink,
  withEngraving,
};

function switchEngravingMode(nextMode) {
  const target = (nextMode === 1 || String(nextMode) === '1') ? 1 : 3;
  const r = readRoute();
  const sectionOut = r.rawSection || (r.section === '파티' ? '조합' : r.section);
  const nextHash = buildHref(sectionOut, r.id, { '각인': target === 1 ? '1' : null });
  if (location.hash === nextHash) {
    renderCurrentRoute();
  } else {
    location.hash = nextHash;
  }
}

function syncGlobalNavLinks(engravingMode) {
  const suffix = engravingMode === 1 ? '?각인=1' : '';
  const staticTargets = [
    ['.rail-brand', '#캐릭터'],
    ['.topbar-brand-mobile', '#캐릭터'],
    ['.topbar-title', '#캐릭터'],
    ['a[data-menu="characters"]', '#캐릭터'],
    ['a[data-menu="parties"]', '#조합'],
    ['a[data-menu="party-conversion"]', '#파티환산'],
    ['a[data-menu="slots"]', '#장비'],
    ['a[data-menu="matchups"]', '#상성'],
  ];
  for (const [sel, base] of staticTargets) {
    document.querySelectorAll(sel).forEach(a => {
      a.setAttribute('href', `${base}${suffix}`);
    });
  }
  document.body.dataset.activeEngraving = String(engravingMode);
}

function syncShellState() {
  const ws = document.getElementById('workspace');
  ws?.classList.toggle('inspector-closed', !store.inspectorOpen);
  document.getElementById('topbar-inspector-btn')?.setAttribute('aria-pressed', String(store.inspectorOpen));
  document.getElementById('rail-inspector-btn')?.setAttribute('aria-pressed', String(store.inspectorOpen));

  const cnt = store.compareIds.length;
  const railBadge = document.getElementById('compare-count');
  const topCount = document.getElementById('topbar-compare-count');
  if (railBadge) {
    railBadge.textContent = String(cnt);
    railBadge.hidden = cnt === 0;
  }
  if (topCount) topCount.textContent = String(cnt);
}

function syncSaveDockChrome() {
  const dock = document.getElementById('topbar-save-dock');
  const label = document.getElementById('topbar-save-label');
  const refreshBtn = document.getElementById('topbar-save-refresh');
  const railDot = document.getElementById('rail-save-dot');
  const linked = saveStore.isLinked;

  dock?.classList.toggle('is-linked', linked);
  if (railDot) railDot.hidden = !linked;
  if (refreshBtn) refreshBtn.hidden = !linked;

  if (label) {
    if (linked) {
      const cnt = saveStore.parsed?.ownedHeroIds?.length ?? 0;
      const tot = appCtx?.heroes?.length || 30;
      label.textContent = `내 계정 · ${cnt}/${tot}`;
    } else {
      label.textContent = '세이브본 수집';
    }
  }
}

function syncActiveNav(section, params) {
  const isParty = section === '파티' || (section === '캐릭터' && params.get('역할') === '파티');
  const activeMenu = isParty
    ? 'parties'
    : ({ '총력전': 'characters', '파티환산': 'party-conversion', '장비': 'slots', '상성': 'matchups' }[section] || 'characters');

  document.querySelectorAll('[data-menu]').forEach(a => {
    if (a.dataset.menu === activeMenu) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

async function resyncInspectorAfterModeChange(ctx) {
  const target = store.inspectorTarget;
  if (!target) {
    renderInspector(ctx);
    return;
  }

  if (target.type === 'hero') {
    renderInspector(ctx);
    return;
  }

  if (target.type === 'party') {
    const idxData = await loadPartiesIndex(ctx.engravingMode);
    const updatedRow = idxData?.rows?.find(row => row.id === target.id) || null;
    if (updatedRow) {
      store.inspectorTarget = { ...target, data: updatedRow };
    } else if (idxData?.rows?.[0]) {
      store.inspectorTarget = { type: 'party', id: idxData.rows[0].id, data: idxData.rows[0] };
    }
    renderInspector(ctx);
    return;
  }

  if (target.type === 'combo') {
    const heroId = target.data?.hero?.id;
    const newHero = heroId ? ctx.heroesById.get(heroId) : null;
    if (newHero && ctx.hasSimData) {
      const detail = await loadHeroDetailSim(newHero.id, ctx.engravingMode);
      const matched = detail?.skillCombos?.find(c => c.comboId === target.id) || detail?.skillCombos?.[0] || null;
      if (matched) {
        store.inspectorTarget = { type: 'combo', id: matched.comboId, data: { hero: newHero, combo: matched } };
        renderInspector(ctx);
        return;
      }
    }
    if (newHero) {
      store.inspectorTarget = { type: 'hero', id: newHero.id, mode: 'rift' };
    }
    renderInspector(ctx);
    return;
  }

  if (target.type === 'build') {
    const heroId = target.data?.hero?.id;
    const newHero = heroId ? ctx.heroesById.get(heroId) : null;
    if (newHero) {
      store.inspectorTarget = { type: 'hero', id: newHero.id, mode: 'rift' };
    }
    renderInspector(ctx);
  }
}

async function renderCurrentRoute() {
  if (!appCtx) return;
  const seq = ++routeRenderSeq;
  const r = readRoute();

  // Preserve v14 r110/r108 archive deep links
  if (
    ['r108', 'r110'].includes(r.params.get('패치')) ||
    r.params.has('buildId') ||
    r.params.get('탭') === '150단 빌드' ||
    (r.section === '파티' && r.id.includes('+'))
  ) {
    location.replace('./history/v14/index.html' + location.hash);
    return;
  }

  if (r.section === '본문') {
    document.getElementById('본문')?.focus();
    return;
  }

  const targetMode = r.engravingMode;
  const modeChanged = appCtx.engravingMode !== targetMode;
  store.engravingMode = targetMode;
  syncGlobalNavLinks(targetMode);

  if (modeChanged) {
    await switchSimMode(appCtx, targetMode);
    if (seq !== routeRenderSeq) return;
  }

  if (typeof cleanupCurrentView === 'function') {
    cleanupCurrentView();
    cleanupCurrentView = null;
  }

  const main = document.getElementById('본문');
  const isParty = r.section === '파티' || (r.section === '캐릭터' && r.params.get('역할') === '파티');
  syncActiveNav(r.section, r.params);

  const isAlloutTier = r.section === '총력전'
    || (r.section === '캐릭터' && !r.id && (r.params.get('기준') === '총력전' || r.params.get('기준') === 'allout'));

  if (r.section === '내계정') {
    const destHash = r.id ? `#account/${encodeURIComponent(r.id)}` : '#account';
    location.replace(`./conversion/index.html${destHash}`);
    return;
  }

  if (isParty) {
    cleanupCurrentView = await renderPartiesView(main, appCtx, r, navApi);
  } else if (isAlloutTier) {
    cleanupCurrentView = await renderAlloutView(main, appCtx, r, navApi);
  } else if (r.section === '파티환산') {
    cleanupCurrentView = await renderPartyConversionView(main, appCtx, r, navApi);
  } else if (r.section === '장비') {
    renderGearView(main, appCtx, r, navApi);
  } else if (r.section === '상성') {
    renderMatchupsView(main, appCtx, r, navApi);
  } else if (r.section === '캐릭터' && r.id) {
    await renderHeroDetailView(main, appCtx, r, navApi);
  } else {
    cleanupCurrentView = renderTiersView(main, appCtx, r, navApi);
  }

  if (seq !== routeRenderSeq) return;

  if (modeChanged) {
    await resyncInspectorAfterModeChange(appCtx);
    if (seq !== routeRenderSeq) return;
    if (store.comparatorOpen) {
      openComparator(appCtx, navApi);
    }
  }

  const h1 = main.querySelector('h1')?.textContent || '복셀.GG';
  const modeSuffix = targetMode === 1 ? ' (각인 1개)' : '';
  document.title = `${h1}${modeSuffix} · OBT r101 | 복셀.GG`;
  const live = document.getElementById('알림');
  if (live) live.textContent = document.title;
}

function bindGlobalChrome() {
  // Global Engraving Mode Switcher delegation (works across all views & modals)
  document.addEventListener('click', e => {
    const btn = e.target.closest('button[data-engraving-mode]');
    if (!btn) return;
    e.preventDefault();
    const nextMode = Number(btn.dataset.engravingMode);
    switchEngravingMode(nextMode);
  });

  // Command Palette trigger & shortcuts (⌘K / Ctrl+K / /)
  document.getElementById('cmd-open-btn')?.addEventListener('click', () => openCommandPalette(appCtx, navApi));
  window.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (!store.paletteOpen && appCtx) openCommandPalette(appCtx, navApi);
    } else if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
      e.preventDefault();
      if (!store.paletteOpen && appCtx) openCommandPalette(appCtx, navApi);
    } else if (e.key === 'Escape' && store.inspectorOpen && window.innerWidth <= 1180 && !store.paletteOpen && !store.comparatorOpen) {
      store.setInspectorOpen(false);
    }
  });

  // Inspector toggles
  const toggleInspector = () => store.setInspectorOpen(!store.inspectorOpen);
  document.getElementById('topbar-inspector-btn')?.addEventListener('click', toggleInspector);
  document.getElementById('rail-inspector-btn')?.addEventListener('click', toggleInspector);
  document.getElementById('inspector-close-btn')?.addEventListener('click', () => store.setInspectorOpen(false));
  document.getElementById('inspector-backdrop')?.addEventListener('click', () => store.setInspectorOpen(false));

  // Comparator modal triggers
  const openComp = () => appCtx && openComparator(appCtx, navApi);
  document.getElementById('topbar-compare-btn')?.addEventListener('click', openComp);
  document.getElementById('rail-compare-btn')?.addEventListener('click', openComp);

  // Topbar Save.json Sync Dock — 1-click automatic collection from %APPDATA%\Voxelpia
  document.getElementById('topbar-save-btn')?.addEventListener('click', async () => {
    if (saveStore.isLinked) {
      location.assign('./conversion/index.html#account');
      return;
    }
    const label = document.getElementById('topbar-save-label');
    if (label) label.textContent = '수집 중...';
    const res = await saveStore.collectDefaultSave();
    syncSaveDockChrome();
    if (!res?.ok && res?.code !== 'ABORTED') {
      openSaveModal({
        reason: res?.message || '%APPDATA%\\Voxelpia 경로에서 세이브를 자동 수집하지 못했습니다. 아래에서 직접 선택해 주세요.',
        onSynced: () => syncSaveDockChrome(),
      });
    }
  });
  document.getElementById('topbar-save-refresh')?.addEventListener('click', async () => {
    const res = await saveStore.refreshSavedSource();
    if (res?.ok) return;
    if (res?.code === 'PICK_FILE_DIRECT') {
      saveStore.openQuickFilePicker(r => {
        if (!r?.ok) openSaveModal({ reason: r?.message || '세이브 다시 불러오기에 실패했습니다.' });
      });
      return;
    }
    openSaveModal({ reason: res?.message || '세이브 다시 불러오기에 실패했습니다.' });
  });
  saveStore.subscribe(() => syncSaveDockChrome());

  // Patch Archive Switcher (preserves browser back button to OBT)
  const archiveSelect = document.getElementById('patch-archive-select');
  archiveSelect?.addEventListener('change', () => {
    const val = archiveSelect.value;
    if (val === 'obt-r101') return;
    const dest = new URL('./history/v14/index.html', location.href);
    const params = new URLSearchParams(readRoute().params);
    params.delete('각인');
    params.set('패치', val);
    dest.hash = '캐릭터?' + params.toString();
    archiveSelect.value = 'obt-r101';
    location.assign(dest);
  });

  store.subscribe(ev => {
    syncShellState();
    if (ev === 'inspector' && appCtx) renderInspector(appCtx);
  });

  // Auto-close inspector when viewport shrinks from desktop (>1180px) to mobile (<=780px)
  let wasDesktop = window.innerWidth > 1180;
  window.addEventListener('resize', () => {
    const isMobile = window.innerWidth <= 780;
    if (wasDesktop && isMobile && store.inspectorOpen) {
      store.setInspectorOpen(false);
    }
    wasDesktop = window.innerWidth > 1180;
  });

  syncShellState();
}

async function boot() {
  bindGlobalChrome();
  try {
    const initialRoute = readRoute();
    store.engravingMode = initialRoute.engravingMode;
    syncGlobalNavLinks(initialRoute.engravingMode);
    await saveStore.init();
    appCtx = await loadBootstrapData(initialRoute.engravingMode);
    syncSaveDockChrome();
    await renderCurrentRoute();
    renderInspector(appCtx);
  } catch (err) {
    const main = document.getElementById('본문');
    if (main) {
      main.innerHTML = `
        <div class="view-body">
          <div class="notice-banner">
            <div>
              <strong>데이터 로딩 오류</strong>
              <p style="margin-top:4px">${String(err?.message || err)}</p>
            </div>
          </div>
        </div>`;
    }
  }
}

window.addEventListener('hashchange', () => {
  renderCurrentRoute();
});

boot();
