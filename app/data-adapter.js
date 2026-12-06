/**
 * Voxel.GG v2 — Unified Dual-Mode Data Adapter & Lazy Loader
 * Supports dual simulation datasets:
 * - engravingMode === 3 -> ./data/sim/      (각인 3개 · 풀세팅)
 * - engravingMode === 1 -> ./data/sim-1eng/ (각인 1개 · 본체 단독)
 */

import { store } from './state.js';

function normalizeMode(mode) {
  return (mode === 1 || String(mode) === '1') ? 1 : 3;
}

export function simBasePathFor(mode) {
  return normalizeMode(mode) === 1 ? './data/sim-1eng' : './data/sim';
}

function createSimCache(mode) {
  return {
    mode,
    basePath: simBasePathFor(mode),
    bootstrap: null,
    heroDetail: new Map(),
    partiesIndex: null,
    partiesTop500: null,
    bossRankings: null,
    golden: null,
    evidenceSummary: null,
  };
}

const sharedCache = {
  siteManifest: null,
  catalog: null,
  allout: null,
};

export const DEFAULT_ALLOUT_STAGES = [
  {
    id: 'a', name: '피의 사냥터', weekday: '월',
    slot1: { slotKey: 'a_1', altKey: 'a_r1', strong: 'strife', weak: 'psionic', strongName: '투쟁', weakName: '이능' },
    slot2: { slotKey: 'a_2', altKey: 'a_r2', strong: 'nature', weak: 'holy', strongName: '자연', weakName: '신성' },
  },
  {
    id: 'b', name: '불타는 성소', weekday: '화',
    slot1: { slotKey: 'b_1', altKey: 'b_r1', strong: 'element', weak: 'strife', strongName: '원소', weakName: '투쟁' },
    slot2: { slotKey: 'b_2', altKey: 'b_r2', strong: 'holy', weak: 'psionic', strongName: '신성', weakName: '이능' },
  },
  {
    id: 'c', name: '속삭이는 숲', weekday: '수',
    slot1: { slotKey: 'c_1', altKey: 'c_r1', strong: 'nature', weak: 'element', strongName: '자연', weakName: '원소' },
    slot2: { slotKey: 'c_2', altKey: 'c_r2', strong: 'psionic', weak: 'strife', strongName: '이능', weakName: '투쟁' },
  },
  {
    id: 'd', name: '무너진 대성당', weekday: '목',
    slot1: { slotKey: 'd_1', altKey: 'd_r1', strong: 'holy', weak: 'nature', strongName: '신성', weakName: '자연' },
    slot2: { slotKey: 'd_2', altKey: 'd_r2', strong: 'strife', weak: 'element', strongName: '투쟁', weakName: '원소' },
  },
  {
    id: 'e', name: '별이 지는 바다', weekday: '금',
    slot1: { slotKey: 'e_1', altKey: 'e_r1', strong: 'psionic', weak: 'holy', strongName: '이능', weakName: '신성' },
    slot2: { slotKey: 'e_2', altKey: 'e_r2', strong: 'element', weak: 'nature', strongName: '원소', weakName: '자연' },
  },
];

const simCaches = {
  3: createSimCache(3),
  1: createSimCache(1),
};

function getCache(mode) {
  return simCaches[normalizeMode(mode ?? store.engravingMode)];
}

async function fetchJson(path) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) return null;
  return res.json();
}

function mergeCatalogWithSim(catalog, heroesSummary, bestDpsBuilds) {
  const summaryMap = new Map();
  if (heroesSummary?.characters) {
    for (const c of heroesSummary.characters) {
      summaryMap.set(c.id, c);
    }
  }

  const heroesById = new Map();
  const heroes = (catalog.heroes || []).map(h => {
    const sim = summaryMap.get(h.id) || null;
    const best = bestDpsBuilds?.[h.id] || null;
    const rift = sim?.rift ? { ...sim.rift, bestDpsBuild: best?.rift || null } : null;
    const worldBoss = sim?.worldBoss ? { ...sim.worldBoss, bestDpsBuild: best?.worldBoss || null } : null;
    const normalized = {
      ...h,
      partyRole: h.partyRole || sim?.role || 'dps',
      aspect: h.aspect || sim?.aspectId || 'strife',
      sim,
      rift,
      worldBoss,
    };
    heroesById.set(normalized.id, normalized);
    return normalized;
  });

  return { heroes, heroesById };
}

async function loadSimBundle(mode, catalog, siteManifest) {
  const m = normalizeMode(mode);
  const c = simCaches[m];
  if (c.bootstrap) return c.bootstrap;

  // Avoid spurious 404 fetch when build manifest explicitly says sim1EngBound === false
  let simManifest = null;
  let heroesSummary = null;
  let bestDpsBuilds = null;
  if (m === 1 && siteManifest && siteManifest.sim1EngBound === false) {
    simManifest = null;
    heroesSummary = null;
    bestDpsBuilds = null;
  } else {
    [simManifest, heroesSummary, bestDpsBuilds] = await Promise.all([
      fetchJson(`${c.basePath}/manifest.json`),
      fetchJson(`${c.basePath}/heroes-summary.json`),
      fetchJson(`${c.basePath}/best-dps-builds.json`),
    ]);
  }

  const { heroes, heroesById } = mergeCatalogWithSim(catalog, heroesSummary, bestDpsBuilds);
  c.bootstrap = {
    engravingMode: m,
    simBasePath: c.basePath,
    simManifest,
    heroesSummary,
    hasSimData: Boolean(simManifest && heroesSummary?.characters?.length),
    heroes,
    heroesById,
  };
  return c.bootstrap;
}

export async function loadBootstrapData(initialMode = 3) {
  const m = normalizeMode(initialMode);
  if (!sharedCache.catalog) {
    const [siteManifest, catalog] = await Promise.all([
      fetchJson('./data/site-manifest.json'),
      fetchJson('./data/catalog.json'),
    ]);
    if (!catalog) {
      throw new Error('도감 데이터(data/catalog.json)를 불러오지 못했습니다. 로컬 실행기(검수판_열기.cmd)로 열어 주세요.');
    }
    sharedCache.siteManifest = siteManifest || { edition: 'OBT 1.11.1 r101', hasSimData: false, sim1EngBound: false };
    sharedCache.catalog = catalog;
  }

  const bundle = await loadSimBundle(m, sharedCache.catalog, sharedCache.siteManifest);
  const searchIndex = buildSearchIndex(sharedCache.catalog, bundle.heroes);

  return {
    siteManifest: sharedCache.siteManifest,
    catalog: sharedCache.catalog,
    iconMap: sharedCache.catalog.skillIcons || {},
    searchIndex,
    sim1EngAvailable: sharedCache.siteManifest?.sim1EngBound !== false,
    ...bundle,
  };
}

export async function switchSimMode(ctx, targetMode) {
  const m = normalizeMode(targetMode);
  if (ctx.engravingMode === m) return ctx;
  const bundle = await loadSimBundle(m, ctx.catalog, ctx.siteManifest);
  Object.assign(ctx, bundle);
  return ctx;
}

function buildSearchIndex(catalog, heroes) {
  const items = [];
  for (const h of heroes) {
    items.push({
      kind: '캐릭터',
      id: h.id,
      title: h.name,
      sub: `${h.partyRole === 'healer' ? '보조' : '딜러'} · ${h.aspectName || h.aspect} · ${h.roleText || ''}`,
      search: `${h.name} ${h.id} ${h.roleText || ''} ${(h.raidRoles || []).join(' ')}`.toLowerCase(),
      href: `#캐릭터/${encodeURIComponent(h.id)}`,
      heroId: h.id,
    });
    for (const s of h.skills || []) {
      items.push({
        kind: '스킬',
        id: s.id,
        title: s.name,
        sub: `${h.name} · ${s.type || '스킬'}`,
        search: `${s.name} ${s.id} ${h.name} ${s.summary || ''}`.toLowerCase(),
        href: `#캐릭터/${encodeURIComponent(h.id)}?탭=${encodeURIComponent('스킬·노드 옵션')}`,
        heroId: h.id,
      });
    }
    for (const inv of h.investment?.skills || []) {
      for (const b of inv.branchOptions || []) {
        items.push({
          kind: '분기',
          id: b.id,
          title: b.name,
          sub: `${h.name} · ${inv.name}`,
          search: `${b.name} ${b.id} ${inv.name} ${h.name} ${b.description || ''}`.toLowerCase(),
          href: `#캐릭터/${encodeURIComponent(h.id)}?탭=${encodeURIComponent('스킬 투자')}`,
          heroId: h.id,
        });
      }
    }
    for (const o of h.exclusiveOptions || []) {
      items.push({
        kind: '전용 옵션',
        id: o.id,
        title: o.name,
        sub: `${h.name} · 고유 옵션`,
        search: `${o.name} ${o.id} ${h.name}`.toLowerCase(),
        href: `#캐릭터/${encodeURIComponent(h.id)}?탭=${encodeURIComponent('전용 고유 옵션')}`,
        heroId: h.id,
      });
    }
  }
  for (const o of catalog.commonOptions || []) {
    items.push({
      kind: '공용 옵션',
      id: o.id,
      title: o.name,
      sub: `장비 · ${o.intrinsicSlot || '무기'}`,
      search: `${o.name} ${o.id}`.toLowerCase(),
      href: `#장비/${encodeURIComponent(o.intrinsicSlot || 'weapon')}`,
    });
  }
  for (const b of catalog.matchups || []) {
    items.push({
      kind: '균열 보스',
      id: b.id,
      title: b.name,
      sub: `약점 ${b.weak} · 강점 ${b.strong}`,
      search: `${b.name} ${b.id} ${b.weak} ${b.strong}`.toLowerCase(),
      href: '#상성',
    });
  }
  const navEntries = [
    ['메뉴', '균열 캐릭터 티어표', '복셀 점수 기본 정렬 · 상위 100 출전 · 4목적 선별 평균', '#캐릭터?기준=균열'],
    ['메뉴', '월드 보스 티어표', '중립 바르곤 7단 180초 · 5대 특성 필터', '#캐릭터?기준=보스'],
    ['메뉴', '총력전 통합 티어표 · 5속성 조합', '상위 출전 가중 · 5×2 매트릭스 · 비중복 8인 최적 편성', '#캐릭터?기준=총력전'],
    ['메뉴', '보조 1+ 4인 조합 탐색기', '18,550편성 핀·제외·보유 캐릭터 필터 토글', '#조합'],
    ['메뉴', '환산 · 내 계정 (6대 스탯 & 업글 · A↔B)', '세이브본 수집·보유 캐릭터·6부위·실전 공속 포함 6대 스탯·장비 교체·총력전 추천', './conversion/index.html#account'],
    ['메뉴', '파티 환산 (대균열 4인 · 월드 보스 6인)', '여유컷(2~3분)·최소컷(4~5분)·추천 사냥 단수 · 월드 보스 6인 환산컷', '#파티환산'],
    ['메뉴', '장비 교체 환산 (A↔B)', 'No-JSON 장비 교체 A↔B · 99제 초월 1줄 비교', './conversion/index.html#character'],
    ['메뉴', '내 총력전 5속성 편성 추천 (환산)', '보유 캐릭터·실제 스펙 기반 1·2파티 추천 및 6대 스탯·A↔B 직결', './conversion/index.html#allout'],
    ['메뉴', '장비 옵션 · 인장 · 세트', '6부위 일반 옵션 43종 · 공용 고유 효과 · 월보 인장 5종', '#장비/weapon'],
    ['메뉴', '상성 · 입장 조건', '균열 보스 12종 · 월드 보스 5종 · 총력전', '#상성'],
  ];
  for (const [kind, title, sub, href] of navEntries) {
    items.push({ kind, id: href, title, sub, search: `${title} ${sub}`.toLowerCase(), href });
  }
  for (const st of DEFAULT_ALLOUT_STAGES) {
    items.push({
      kind: '총력전',
      id: `allout-${st.id}`,
      title: `${st.name} (${st.weekday})`,
      sub: `1R 약점 ${st.slot1.weakName} / 2R 약점 ${st.slot2.weakName}`,
      search: `총력전 ${st.name} ${st.id} ${st.weekday} ${st.slot1.weakName} ${st.slot2.weakName}`.toLowerCase(),
      href: `#총력전/${st.id}`,
    });
  }
  return items;
}

export async function loadHeroDetailSim(heroId, mode = store.engravingMode) {
  const c = getCache(mode);
  if (c.heroDetail.has(heroId)) return c.heroDetail.get(heroId);
  if (c.mode === 1 && sharedCache.siteManifest?.sim1EngBound === false) return null;
  const doc = await fetchJson(`${c.basePath}/hero-detail/${encodeURIComponent(heroId)}.json`);
  c.heroDetail.set(heroId, doc);
  return doc;
}

export async function loadPartiesIndex(mode = store.engravingMode) {
  const c = getCache(mode);
  if (c.partiesIndex !== null) return c.partiesIndex;
  if (c.mode === 1 && sharedCache.siteManifest?.sim1EngBound === false) return null;
  c.partiesIndex = await fetchJson(`${c.basePath}/parties-s1plus-index.json`);
  return c.partiesIndex;
}

export async function loadPartiesTop500(mode = store.engravingMode) {
  const c = getCache(mode);
  if (c.partiesTop500 !== null) return c.partiesTop500;
  if (c.mode === 1 && sharedCache.siteManifest?.sim1EngBound === false) return null;
  c.partiesTop500 = await fetchJson(`${c.basePath}/parties-top500-detail.json`);
  return c.partiesTop500;
}

export async function loadBossRankings(mode = store.engravingMode) {
  const c = getCache(mode);
  if (c.bossRankings !== null) return c.bossRankings;
  if (c.mode === 1 && sharedCache.siteManifest?.sim1EngBound === false) return null;
  c.bossRankings = await fetchJson(`${c.basePath}/boss-rankings.json`);
  return c.bossRankings;
}

export async function loadGoldenCalibration(mode = store.engravingMode) {
  const c = getCache(mode);
  if (c.golden !== null) return c.golden;
  if (c.mode === 1 && sharedCache.siteManifest?.sim1EngBound === false) return null;
  c.golden = await fetchJson(`${c.basePath}/golden-calibration.json`);
  return c.golden;
}

export async function loadEvidenceSummary(mode = store.engravingMode) {
  const c = getCache(mode);
  if (c.evidenceSummary !== null) return c.evidenceSummary;
  if (c.mode === 1 && sharedCache.siteManifest?.sim1EngBound === false) return null;
  c.evidenceSummary = await fetchJson(`${c.basePath}/evidence-ledger/summary.json`);
  return c.evidenceSummary;
}

function normalizeSlotMeta(slot, fallbackKey) {
  if (!slot || typeof slot !== 'object') return { slotKey: fallbackKey };
  const weak = Array.isArray(slot.weak) ? slot.weak[0] : slot.weak;
  const strong = Array.isArray(slot.strong) ? slot.strong[0] : slot.strong;
  return {
    ...slot,
    slotKey: slot.slotKey || fallbackKey,
    weak,
    strong,
    weakList: Array.isArray(slot.weak) ? slot.weak : (weak ? [weak] : []),
    strongList: Array.isArray(slot.strong) ? slot.strong : (strong ? [strong] : []),
  };
}

function normalizeStagesMeta(manifest, spec) {
  if (Array.isArray(manifest?.stages) && manifest.stages.length) {
    return manifest.stages.map(s => ({
      id: s.id,
      name: s.name,
      weekday: s.weekday || '',
      slot1: normalizeSlotMeta(s.slot1 || s.rounds?.[0], `${s.id}_1`),
      slot2: normalizeSlotMeta(s.slot2 || s.rounds?.[1], `${s.id}_2`),
    }));
  }
  if (Array.isArray(spec?.stages) && spec.stages.length) {
    return spec.stages.map(s => ({
      id: s.id,
      name: s.name,
      weekday: s.weekday || '',
      slot1: normalizeSlotMeta(s.rounds?.[0], `${s.id}_1`),
      slot2: normalizeSlotMeta(s.rounds?.[1], `${s.id}_2`),
    }));
  }
  return DEFAULT_ALLOUT_STAGES;
}

export async function loadAlloutBundle(basePath = './data/allout') {
  if (sharedCache.allout && sharedCache.allout.basePath === basePath) {
    return sharedCache.allout;
  }
  const [manifest, heroesSummary, stagesData, partiesIndex, spec] = await Promise.all([
    fetchJson(`${basePath}/allout-manifest.json`),
    fetchJson(`${basePath}/allout-heroes-summary.json`),
    fetchJson(`${basePath}/allout-stages.json`),
    fetchJson(`${basePath}/allout-parties-index.json`),
    fetchJson(`${basePath}/allout-spec.json`),
  ]);

  const stagesMeta = normalizeStagesMeta(manifest, spec);
  const heroMap = new Map();
  for (const ch of heroesSummary?.characters || []) {
    heroMap.set(ch.id, ch);
  }

  const bundle = {
    basePath,
    hasData: Boolean(manifest && heroesSummary?.characters?.length),
    manifest,
    spec,
    stagesMeta,
    heroesSummary,
    heroMap,
    stagesData,
    partiesIndex,
  };
  sharedCache.allout = bundle;
  return bundle;
}
