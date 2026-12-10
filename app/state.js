/**
 * Voxel.GG v2 — Global Reactive Workbench Store
 */

const STORAGE_COMPARE_KEY = 'voxelgg.v2.compare';

function loadSavedCompare() {
  try {
    const raw = sessionStorage.getItem(STORAGE_COMPARE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 3) : [];
  } catch {
    return [];
  }
}

export const store = {
  engravingMode: 3, // 3 (풀세팅) | 1 (본체 단독)
  inspectorOpen: window.innerWidth > 1180,
  inspectorTarget: null, // { type: 'hero'|'party'|'build'|'pair'|'combo', id, mode, data }
  compareIds: loadSavedCompare(), // up to 3 heroIds
  rosterOpen: false,
  paletteOpen: false,
  comparatorOpen: false,

  // Party S1+ Explorer local filter state (synced with URL when applicable)
  partyFilter: {
    support: 'all', // 'all' | '1' | '2' | '3+'
    include: [],    // max 4 heroIds
    exclude: [],    // heroIds
    clearOnly: false,
    ownedOnly: false, // Optional toggle — ALWAYS default OFF
    sort: 'score',  // 'score' | 'clearTimeSec' | 'dps' | 'sustain' | 'top100Weight'
    dir: 'desc',
    page: 1,
    pageSize: 50,
  },

  // All-Out War (총력전) Explorer local filter state
  alloutFilter: {
    subview: 'heroes', // 'heroes' | 'stages'
    stageId: 'a',      // 'a'..'e'
    partyView: 'pairs8', // 'pairs8' | 'party1' | 'party2'
    role: 'all',       // 'all' | 'dps' | 'healer'
    ownedOnly: false,  // Optional toggle — ALWAYS default OFF
    sort: 'alloutScore',
    dir: 'desc',
    search: '',
  },

  // Account Hub (integrated into Conversion #account) local UI state
  accountUi: {
    selectedHeroId: null,
    upgradeSlot: 'all',
  },

  // Party Conversion (#파티환산) local UI state
  partyConvUi: {
    mode: 'rift',        // 'rift' | 'boss'
    riftMembers: [],     // up to 4 heroIds
    bossMembers: [],     // up to 6 heroIds
    riftInitialized: false,
    bossInitialized: false,
    selectedBossId: 'wb_vargon',
    selectedFloor: null,
    targetFloorInput: null,
    rosterOpen: false,
    rosterSearch: '',
    rosterRole: 'all',   // 'all' | 'dps' | 'healer'
    rosterAspect: 'all',
    useStandardSpec: false, // true when unlinked or user toggles 30-hero standard mode
    projectLowLevelOwned: false, // true when comparing underbuilt owned heroes at core Lv/gear parity
    activePresetKey: '',
    presetNotice: null, // { tone, title, detail, showActualFallbackBtn }
    presetLabel: '',
    equipDistMode: 'asIs',           // 'asIs' | 'enhanceReforge'
    equipDistObjective: 'dps',       // 'dps' | 'lootBoth' | 'dropMax' | 'goldMax'
    equipDistIncludeBenched: true,   // include non-party owned heroes' equipped gear
    equipDistPreview: false,         // apply optimized gear preview onto top Rift/WB boards
    equipDistView: 'actions',        // 'actions' | 'matrix'
    equipDistHeroFilter: 'all',      // 'all' | heroId
    equipDistSlotFilter: 'all',      // 'all' | slot
  },

  listeners: new Set(),

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  },

  emit(event = 'change') {
    for (const fn of this.listeners) fn(event, this);
  },

  setEngravingMode(mode) {
    const next = (mode === 1 || String(mode) === '1') ? 1 : 3;
    if (this.engravingMode === next) return;
    this.engravingMode = next;
    this.emit('engraving');
  },

  setInspectorOpen(open) {
    this.inspectorOpen = Boolean(open);
    this.emit('inspector');
  },

  inspect(target) {
    this.inspectorTarget = target;
    this.inspectorOpen = true;
    this.emit('inspector');
  },

  toggleCompare(heroId) {
    const idx = this.compareIds.indexOf(heroId);
    if (idx >= 0) {
      this.compareIds.splice(idx, 1);
    } else if (this.compareIds.length < 3) {
      this.compareIds.push(heroId);
    } else {
      this.compareIds.shift();
      this.compareIds.push(heroId);
    }
    try {
      sessionStorage.setItem(STORAGE_COMPARE_KEY, JSON.stringify(this.compareIds));
    } catch { /* ignore */ }
    this.emit('compare');
  },

  clearCompare() {
    this.compareIds = [];
    try {
      sessionStorage.removeItem(STORAGE_COMPARE_KEY);
    } catch { /* ignore */ }
    this.emit('compare');
  },

  togglePartyPin(heroId, kind = 'include') {
    const f = this.partyFilter;
    const other = kind === 'include' ? 'exclude' : 'include';
    f[other] = f[other].filter(id => id !== heroId);
    if (f[kind].includes(heroId)) {
      f[kind] = f[kind].filter(id => id !== heroId);
    } else {
      if (kind === 'include' && f.include.length >= 4) f.include.shift();
      f[kind].push(heroId);
    }
    f.page = 1;
    this.emit('party');
  },

  resetPartyFilter() {
    this.partyFilter.support = 'all';
    this.partyFilter.include = [];
    this.partyFilter.exclude = [];
    this.partyFilter.clearOnly = false;
    this.partyFilter.ownedOnly = false;
    this.partyFilter.page = 1;
    this.emit('party');
  },
};
