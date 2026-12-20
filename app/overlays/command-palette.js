/**
 * Voxel.GG v2 — Global Command Palette (⌘K / Ctrl+K / /)
 * Instant jump to characters (30), skills (301), branches (480), exclusive/common options (260), bosses, and views.
 */

import { esc, avatarHtml } from '../format.js';
import { store } from '../state.js';

export function openCommandPalette(ctx, nav = null) {
  const root = document.getElementById('overlay-root');
  store.paletteOpen = true;

  let query = '';
  let activeIdx = 0;

  root.innerHTML = `
    <div class="overlay-backdrop palette-layer" id="palette-backdrop" role="dialog" aria-modal="true" aria-label="통합 검색 및 점프">
      <div class="modal-card palette-card">
        <div class="palette-input-row">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
          <input type="search" id="palette-input" placeholder="캐릭터, 스킬, 분기, 고유 옵션, 보스, 메뉴 검색..." autocomplete="off" aria-label="통합 검색어 입력">
          <span class="kbd-chip">ESC</span>
        </div>
        <div class="palette-results" id="palette-results" role="listbox"></div>
      </div>
    </div>`;

  const backdrop = root.querySelector('#palette-backdrop');
  const input = root.querySelector('#palette-input');
  const listEl = root.querySelector('#palette-results');

  let currentMatches = [];

  function close() {
    store.paletteOpen = false;
    root.innerHTML = '';
    document.getElementById('cmd-open-btn')?.focus();
  }

  function selectItem(item) {
    if (!item) return;
    close();
    if (item.href.startsWith('#')) {
      location.hash = nav?.withEngraving ? nav.withEngraving(item.href) : item.href;
    } else {
      location.assign(item.href);
    }
  }

  function renderList() {
    const q = query.trim().toLowerCase();
    if (!q) {
      // Show quick navigation + top characters
      const navs = ctx.searchIndex.filter(x => x.kind === '메뉴');
      const topHeroes = ctx.heroes.slice(0, 8).map(h => ctx.searchIndex.find(x => x.kind === '캐릭터' && x.id === h.id)).filter(Boolean);
      currentMatches = [...navs, ...topHeroes];
    } else {
      const tokens = q.split(/\s+/).filter(Boolean);
      currentMatches = ctx.searchIndex
        .filter(item => tokens.every(t => item.search.includes(t)))
        .slice(0, 32);
    }

    if (activeIdx >= currentMatches.length) activeIdx = 0;

    if (!currentMatches.length) {
      listEl.innerHTML = `<div class="empty-box"><p>“${esc(query)}”에 일치하는 항목이 없습니다.</p></div>`;
      return;
    }

    listEl.innerHTML = currentMatches.map((item, i) => {
      const hero = item.heroId ? ctx.heroesById.get(item.heroId) : null;
      return `
        <button type="button" class="palette-item" role="option" data-idx="${i}" aria-selected="${i === activeIdx}">
          <span class="palette-item-left">
            ${hero ? avatarHtml(hero, 'sm') : ''}
            <span class="palette-kind">${esc(item.kind)}</span>
            <strong>${esc(item.title)}</strong>
          </span>
          <span class="palette-sub">${esc(item.sub)}</span>
        </button>`;
    }).join('');

    listEl.querySelectorAll('.palette-item').forEach(btn => {
      btn.addEventListener('click', () => selectItem(currentMatches[Number(btn.dataset.idx)]));
      btn.addEventListener('mouseenter', () => {
        activeIdx = Number(btn.dataset.idx);
        listEl.querySelectorAll('.palette-item').forEach((el, idx) => el.setAttribute('aria-selected', String(idx === activeIdx)));
      });
    });
  }

  input.addEventListener('input', () => {
    query = input.value;
    activeIdx = 0;
    renderList();
  });

  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (currentMatches.length) {
        activeIdx = (activeIdx + 1) % currentMatches.length;
        renderList();
        listEl.querySelector(`[data-idx="${activeIdx}"]`)?.scrollIntoView({ block: 'nearest' });
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (currentMatches.length) {
        activeIdx = (activeIdx - 1 + currentMatches.length) % currentMatches.length;
        renderList();
        listEl.querySelector(`[data-idx="${activeIdx}"]`)?.scrollIntoView({ block: 'nearest' });
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      selectItem(currentMatches[activeIdx]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  });

  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) close();
  });

  renderList();
  input.focus();
}
