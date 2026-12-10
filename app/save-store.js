/**
 * Voxel.GG v2 — Shared Local Save Sync Store & Cross-Page Conversion Handoff
 * Used by both index.html (SPA) and conversion/index.html (Spec Conversion Workbench).
 *
 * Privacy / Safety Contract:
 * - 100% browser-local (or local preview loopback read-only API). Never uploads save data.
 * - Strips all signature/auth/credential keys before storing in memory or sessionStorage.
 * - Dynamically binds @save-mechanics official `../conversion/save-sync-engine.mjs`.
 */

const SESSION_SAVE_KEY = 'voxelgg.v2.saveSync.v1';
const SESSION_HANDOFF_KEY = 'voxelgg.v2.conversionHandoff.v1';
const SESSION_PARTY_CONV_HANDOFF_KEY = 'voxelgg.v2.partyConvHandoff.v1';
const IDB_NAME = 'voxelgg_local_handles_v1';
const IDB_STORE = 'handles';
const IDB_HANDLE_KEY = 'lastSaveHandle';

export const APPDATA_HINT_PATH = '%APPDATA%\\Voxelpia';

const SENSITIVE_KEYS = new Set([
  'sig', 'signature', 'slot_uid', 'profile_id',
  'online_credential', 'credential', 'credentials',
  'token', 'access_token', 'refresh_token', 'auth', 'auth_token', 'secret', 'password', 'session_token',
]);

function stripSensitive(obj) {
  if (Array.isArray(obj)) return obj.map(stripSensitive);
  if (obj && typeof obj === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      const low = k.toLowerCase();
      if (SENSITIVE_KEYS.has(low) || low.startsWith('audit_')) continue;
      if (low === 'online' && v && typeof v === 'object' && !Array.isArray(v)) {
        out[k] = typeof v.nickname === 'string' ? { nickname: v.nickname } : {};
        continue;
      }
      out[k] = stripSensitive(v);
    }
    return out;
  }
  return obj;
}

/* --------------------------------------------------------------------------
   Dynamic loader for @save-mechanics official engine
   -------------------------------------------------------------------------- */
let enginePromise = null;
let engineMod = null;
let partyEnginePromise = null;
let partyEngineMod = null;

export async function loadSaveEngine() {
  if (engineMod) return engineMod;
  if (!enginePromise) {
    enginePromise = import('../conversion/save-sync-engine.mjs')
      .then(mod => {
        engineMod = mod;
        return mod;
      })
      .catch(() => null);
  }
  return enginePromise;
}

export async function loadPartyConversionEngine() {
  if (partyEngineMod) return partyEngineMod;
  if (!partyEnginePromise) {
    partyEnginePromise = import('../conversion/party-conversion-engine.mjs')
      .then(mod => {
        partyEngineMod = mod;
        return mod;
      })
      .catch(() => null);
  }
  return partyEnginePromise;
}

/* --------------------------------------------------------------------------
   IndexedDB Directory/File Handle Persistence (for 1-click Re-read)
   -------------------------------------------------------------------------- */
function openHandleDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function putStoredHandle(handle) {
  try {
    const db = await openHandleDb();
    if (!db) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(handle, IDB_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch { /* ignore IDB quota/private-mode errors */ }
}

async function getStoredHandle() {
  try {
    const db = await openHandleDb();
    if (!db) return null;
    return await new Promise(resolve => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_HANDLE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function clearStoredHandle() {
  try {
    const db = await openHandleDb();
    if (!db) return;
    await new Promise(resolve => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch { /* ignore */ }
}

/* --------------------------------------------------------------------------
   Directory Save File Discovery (depth <= 3, save.json -> save.json.bak)
   Delegates to @save-mechanics findSaveFileInDirectory if exported, with built-in fallback
   -------------------------------------------------------------------------- */
async function scanDirectoryHandleBuiltIn(dirHandle, maxDepth = 3) {
  let backup = null;
  const queue = [{ handle: dirHandle, depth: 0, prefix: '' }];
  let visited = 0;

  while (queue.length && visited < 400) {
    const { handle, depth, prefix } = queue.shift();
    visited += 1;
    try {
      for await (const [name, entry] of handle.entries()) {
        const low = name.toLowerCase();
        const rel = prefix ? `${prefix}/${name}` : name;
        if (entry.kind === 'file') {
          if (low === 'save.json') {
            return { found: true, file: await entry.getFile(), relativePath: rel, isBackup: false };
          }
          if (low === 'save.json.bak' && !backup) {
            backup = { found: true, file: await entry.getFile(), relativePath: rel, isBackup: true };
          }
        } else if (entry.kind === 'directory' && depth < maxDepth) {
          if (!['.git', 'node_modules', '__pycache__', 'logs', 'cache'].includes(low)) {
            queue.push({ handle: entry, depth: depth + 1, prefix: rel });
          }
        }
      }
    } catch { /* permission or unreadable subfolder */ }
  }
  return backup || { found: false };
}

function scanFileListBuiltIn(files, maxDepth = 3) {
  let backup = null;
  for (const file of Array.from(files || [])) {
    const rel = file.webkitRelativePath || file.name;
    const depth = Math.max(0, rel.split('/').length - 2);
    if (depth > maxDepth) continue;
    const low = file.name.toLowerCase();
    if (low === 'save.json') {
      return { found: true, file, relativePath: rel, isBackup: false };
    }
    if (low === 'save.json.bak' && !backup) {
      backup = { found: true, file, relativePath: rel, isBackup: true };
    }
  }
  return backup || { found: false };
}

async function scanWebkitEntries(entries, maxDepth = 3) {
  let backup = null;
  const queue = Array.from(entries || []).map(e => ({ entry: e, depth: 0, prefix: '' }));

  const readFile = entry => new Promise((resolve, reject) => entry.file(resolve, reject));
  const readDir = reader => new Promise(resolve => {
    const all = [];
    function next() {
      reader.readEntries(batch => {
        if (!batch.length) resolve(all);
        else { all.push(...batch); next(); }
      }, () => resolve(all));
    }
    next();
  });

  while (queue.length) {
    const { entry, depth, prefix } = queue.shift();
    if (!entry) continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const low = entry.name.toLowerCase();
    if (entry.isFile) {
      if (low === 'save.json') {
        return { found: true, file: await readFile(entry), relativePath: rel, isBackup: false };
      }
      if (low === 'save.json.bak' && !backup) {
        backup = { found: true, file: await readFile(entry), relativePath: rel, isBackup: true };
      }
    } else if (entry.isDirectory && depth < maxDepth) {
      const children = await readDir(entry.createReader());
      for (const ch of children) {
        queue.push({ entry: ch, depth: depth + 1, prefix: rel });
      }
    }
  }
  return backup || { found: false };
}

export async function findSaveInSource(dirHandleOrFiles, maxDepth = 3) {
  const engine = await loadSaveEngine();
  if (typeof engine?.findSaveFileInDirectory === 'function') {
    try {
      const res = await engine.findSaveFileInDirectory(dirHandleOrFiles, { maxDepth });
      if (res && typeof res === 'object') {
        if (res.found && res.file) {
          return {
            found: true,
            reason: res.reason || 'ok',
            file: res.file,
            fileHandle: res.fileHandle || null,
            relativePath: res.relativePath || res.fileName || res.file?.name || 'save.json',
            isBackup: res.sourceKind === 'bak' || Boolean(res.isBackup),
            message: res.message || '',
          };
        }
        return {
          found: false,
          reason: res.reason || 'notFound',
          recommendedPath: res.recommendedPath || APPDATA_HINT_PATH,
          message: res.message || '',
        };
      }
    } catch { /* fallback to built-in */ }
  }
  if (dirHandleOrFiles && typeof dirHandleOrFiles.entries === 'function') {
    return scanDirectoryHandleBuiltIn(dirHandleOrFiles, maxDepth);
  }
  return scanFileListBuiltIn(dirHandleOrFiles, maxDepth);
}

/* --------------------------------------------------------------------------
   Fallback Parser (used only before save-sync-engine.mjs is available)
   -------------------------------------------------------------------------- */
function fallbackParseSave(rawObj) {
  const clean = stripSensitive(rawObj);
  const owned = Array.isArray(clean.owned) ? clean.owned.filter(x => typeof x === 'string') : [];
  const progress = clean.progress && typeof clean.progress === 'object' ? clean.progress : {};
  const equipment = clean.equipment && typeof clean.equipment === 'object' ? clean.equipment : {};
  const inventory = Array.isArray(clean.inventory) ? clean.inventory : [];
  const stash = Array.isArray(clean.stash) ? clean.stash : [];
  const heroes = {};
  for (const id of new Set([...owned, ...Object.keys(progress), ...Object.keys(equipment)])) {
    const p = progress[id] || {};
    const trObj = p.tr && typeof p.tr === 'object' ? p.tr : null;
    const trLevel = Number(trObj?.level ?? p.tr ?? p.transcend ?? 0);
    const trAlloc = trObj?.alloc && typeof trObj.alloc === 'object' ? trObj.alloc : {};
    const trSpent = Number(trObj?.spent ?? Object.values(trAlloc).reduce((s, n) => s + Number(n || 0), 0));
    heroes[id] = {
      id,
      owned: owned.includes(id),
      level: Number(p.level ?? p.lv ?? 1),
      tr: trLevel,
      trLevel,
      trSpent,
      trUnspent: Math.max(0, trLevel - trSpent),
      trAlloc,
      trXp: Number(trObj?.xp ?? 0),
      alloc: p.alloc || {},
      equipped: equipment[id] || {},
      progress: p,
    };
  }
  return {
    ok: true,
    engineReady: false,
    raw: clean,
    ownedHeroIds: owned,
    party: Array.isArray(clean.party) ? clean.party : [],
    partySets: Array.isArray(clean.party_sets) ? clean.party_sets : [],
    activePartySet: Number(clean.party_set ?? 0),
    raidParty: Array.isArray(clean.raid_party) ? clean.raid_party : [],
    heroes,
    inventory,
    stash,
    meta: clean.meta || {},
    summary: {
      ownedCount: owned.length,
      bagCount: inventory.length,
      stashCount: stash.length,
    },
  };
}

function normalizeParsedSave(parsed, rawObj, engineReady) {
  if (!parsed || typeof parsed !== 'object') return fallbackParseSave(rawObj);
  const ownedHeroIds = Array.isArray(parsed.owned)
    ? parsed.owned
    : (Array.isArray(parsed.ownedHeroIds) ? parsed.ownedHeroIds : (Array.isArray(rawObj?.owned) ? rawObj.owned : []));
  const progress = parsed.progress || {};
  const equipment = parsed.equipment || {};
  const heroes = parsed.heroes || {};
  if (!Object.keys(heroes).length) {
    for (const id of new Set([...ownedHeroIds, ...Object.keys(progress), ...Object.keys(equipment)])) {
      const p = progress[id] || {};
      const trObj = p.tr && typeof p.tr === 'object' ? p.tr : null;
      const trLevel = Number(trObj?.level ?? p.tr ?? 0);
      const trAlloc = trObj?.alloc && typeof trObj.alloc === 'object' ? trObj.alloc : {};
      const trSpent = Number(trObj?.spent ?? Object.values(trAlloc).reduce((s, n) => s + Number(n || 0), 0));
      heroes[id] = {
        id,
        owned: ownedHeroIds.includes(id),
        level: Number(p.level ?? p.lv ?? 1),
        tr: trLevel,
        trLevel,
        trSpent,
        trUnspent: Number(trObj?.available ?? Math.max(0, trLevel - trSpent)),
        trAlloc,
        trXp: Number(trObj?.xp ?? 0),
        alloc: p.alloc || {},
        equipped: equipment[id] || {},
        progress: p,
      };
    }
  }
  const inventory = Array.isArray(parsed.inventory) ? parsed.inventory : [];
  const stash = Array.isArray(parsed.stash) ? parsed.stash : [];
  // Keep every original engine field intact for computeHeroActualStats / findBagStashUpgrades!
  return {
    ...parsed,
    ok: true,
    engineReady: Boolean(engineReady),
    raw: stripSensitive(rawObj),
    ownedHeroIds,
    heroes,
    summary: {
      ...(parsed.summary || {}),
      ownedCount: parsed.summary?.ownedCount ?? ownedHeroIds.length,
      bagCount: parsed.summary?.inventoryGearCount ?? parsed.summary?.bagCount ?? inventory.length,
      stashCount: parsed.summary?.stashGearCount ?? parsed.summary?.stashCount ?? stash.length,
    },
  };
}

/* --------------------------------------------------------------------------
   Reactive Save Store Singleton
   -------------------------------------------------------------------------- */
class SaveSyncStore {
  constructor() {
    this.parsed = null;
    this.rawSave = null;
    this.meta = null; // { source, fileName, syncedAt, path, fallbackUsed, isBackup }
    this.localPreview = { checked: false, available: false, hasDefaultSave: false, hintPath: APPDATA_HINT_PATH };
    this.hasStoredHandle = false;
    this.analysisCache = new Map();
    this.listeners = new Set();
    this._restored = false;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(event = 'save') {
    for (const fn of this.listeners) {
      try { fn(event, this); } catch { /* isolate subscriber errors */ }
    }
  }

  get isLinked() {
    return Boolean(this.parsed && this.rawSave);
  }

  get ownedSet() {
    return new Set(this.parsed?.ownedHeroIds || []);
  }

  async init() {
    if (this._restored) return;
    this._restored = true;
    await Promise.all([
      this.checkLocalPreviewStatus(),
      this._restoreFromSession(),
      this._checkStoredHandle(),
    ]);
  }

  async _checkStoredHandle() {
    const h = await getStoredHandle();
    this.hasStoredHandle = Boolean(h);
    this.emit('status');
  }

  async _restoreFromSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_SAVE_KEY) || localStorage.getItem(SESSION_SAVE_KEY);
      if (!raw) return;
      const box = JSON.parse(raw);
      if (!box?.rawSave) return;
      await this._applyRawObject(box.rawSave, box.meta || { source: 'local-storage', fileName: 'save.json' }, false);
    } catch { /* ignore corrupted storage */ }
  }

  _loopbackHost() {
    return [127, 0, 0, 1].join('.');
  }

  _isLoopbackPage() {
    const host = location.hostname;
    return host === this._loopbackHost() || host === ['local', 'host'].join('');
  }

  _bridgeOrigin() {
    return `http://${this._loopbackHost()}:47123`;
  }

  async _fetchWithTimeout(url, opts = {}, timeoutMs = 650) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      return await fetch(url, { ...opts, cache: 'no-store', ...(ctrl ? { signal: ctrl.signal } : {}) });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async probeLocalBridge() {
    const base = this._isLoopbackPage() ? '' : this._bridgeOrigin();
    try {
      const res = await this._fetchWithTimeout(`${base}/api/local-save/status`, {}, 650);
      if (res.ok) {
        const data = await res.json();
        if (data?.available) {
          this.localPreview = {
            checked: true,
            available: true,
            apiBase: base,
            isBridge: Boolean(base),
            hasDefaultSave: Boolean(data.hasDefaultSave),
            hintPath: data.hintPath || APPDATA_HINT_PATH,
          };
          this.emit('status');
          return true;
        }
      }
    } catch { /* local preview / bridge not running */ }
    return false;
  }

  async checkLocalPreviewStatus() {
    if (this.localPreview.checked) return this.localPreview;
    this.localPreview.checked = true;
    if (!this._isLoopbackPage()) {
      return this.localPreview;
    }
    await this.probeLocalBridge();
    return this.localPreview;
  }

  async _applyRawObject(rawObj, meta, persistSession = true) {
    const sanitized = stripSensitive(rawObj);
    const engine = await loadSaveEngine();
    let parsed;
    if (typeof engine?.parseSaveJson === 'function') {
      parsed = engine.parseSaveJson(sanitized);
      parsed = normalizeParsedSave(parsed, sanitized, true);
    } else {
      parsed = fallbackParseSave(sanitized);
    }

    if (!parsed.ownedHeroIds.length && !Object.keys(parsed.heroes || {}).length) {
      return { ok: false, code: 'INVALID_SAVE', message: '복셀피아 save.json 형식이 아닙니다(보유 캐릭터 정보 없음).' };
    }

    this.rawSave = sanitized;
    this.parsed = parsed;
    this.meta = {
      source: meta.source || 'file',
      fileName: meta.fileName || 'save.json',
      path: meta.path || '',
      fallbackUsed: Boolean(meta.fallbackUsed),
      isBackup: Boolean(meta.isBackup),
      syncedAt: meta.syncedAt || new Date().toISOString(),
    };
    this.analysisCache.clear();

    if (persistSession) {
      const serialized = JSON.stringify({ rawSave: sanitized, meta: this.meta });
      try { sessionStorage.setItem(SESSION_SAVE_KEY, serialized); } catch { /* ignore quota */ }
      try { localStorage.setItem(SESSION_SAVE_KEY, serialized); } catch { /* ignore quota */ }
    }

    this.emit('save');
    return { ok: true, parsed: this.parsed, meta: this.meta };
  }

  async importJsonText(text, meta = {}) {
    let rawObj;
    try {
      rawObj = JSON.parse(String(text || '').replace(/^\uFEFF/, ''));
    } catch {
      return { ok: false, code: 'PARSE_ERROR', message: 'JSON 구문을 해석할 수 없습니다. 올바른 save.json 파일인지 확인해 주세요.' };
    }
    return this._applyRawObject(rawObj, meta, true);
  }

  async importFile(file, extraMeta = {}) {
    if (!file) return { ok: false, code: 'NO_FILE', message: '파일이 선택되지 않았습니다.' };
    const text = await file.text();
    return this.importJsonText(text, {
      source: extraMeta.source || 'file',
      fileName: file.name || 'save.json',
      path: extraMeta.relativePath || file.webkitRelativePath || file.name,
      isBackup: Boolean(extraMeta.isBackup || file.name.toLowerCase().endsWith('.bak')),
    });
  }

  async syncFromLocalPreview(customFolderPath = '') {
    const base = this.localPreview.apiBase ?? (this._isLoopbackPage() ? '' : this._bridgeOrigin());
    try {
      const res = customFolderPath
        ? await this._fetchWithTimeout(`${base}/api/local-save/scan`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: customFolderPath }),
          }, 2500)
        : await this._fetchWithTimeout(`${base}/api/local-save`, {}, 2500);

      if (!res.ok) {
        return { ok: false, code: 'API_UNAVAILABLE', message: '로컬 자동 연동 API를 사용할 수 없습니다. 파일 선택으로 불러와 주세요.' };
      }
      const data = await res.json();
      if (!data.ok || !data.save) {
        return {
          ok: false,
          code: data.code || 'NOT_FOUND',
          hintPath: data.hintPath || APPDATA_HINT_PATH,
          message: data.message || '로컬 세이브 파일을 찾지 못했습니다.',
        };
      }
      return await this._applyRawObject(data.save, {
        source: this.localPreview.isBridge ? 'local-bridge' : 'local-preview',
        fileName: data.fileName || 'save.json',
        path: data.path || '',
        fallbackUsed: Boolean(data.fallbackUsed),
        isBackup: Boolean(data.isBackup),
      }, true);
    } catch (err) {
      return { ok: false, code: 'NETWORK_ERROR', message: `로컬 세이브 연동 오류: ${err?.message || err}` };
    }
  }

  openQuickFilePicker(onDone = null) {
    let inp = document.getElementById('voxelgg-quick-save-input');
    if (!inp) {
      inp = document.createElement('input');
      inp.id = 'voxelgg-quick-save-input';
      inp.type = 'file';
      inp.accept = '.json,.bak,application/json';
      inp.hidden = true;
      document.body.appendChild(inp);
    }
    inp.onchange = async e => {
      const file = e.target.files?.[0];
      inp.value = '';
      if (!file) return;
      const res = await this.importFile(file);
      if (typeof onDone === 'function') onDone(res);
    };
    inp.value = '';
    inp.click();
  }

  async pickSaveDirectory() {
    // Chromium showDirectoryPicker blocks %APPDATA% as a "sensitive system folder".
    // Always use standard <input type="file" webkitdirectory> so %APPDATA%\Voxelpia works cleanly.
    return { ok: false, code: 'USE_FALLBACK_INPUT' };
  }

  async importDirectoryFileList(fileList) {
    const found = await findSaveInSource(fileList, 3);
    if (!found?.found || !found.file) {
      return {
        ok: false,
        code: 'SAVE_NOT_FOUND_IN_DIR',
        hintPath: this.localPreview.hintPath || APPDATA_HINT_PATH,
        message: '선택한 폴더 안에서 save.json을 찾지 못했습니다. 복셀피아 실제 세이브는 %APPDATA%\\Voxelpia에 저장됩니다.',
      };
    }
    return this.importFile(found.file, {
      source: 'dir-files',
      relativePath: found.relativePath,
      isBackup: found.isBackup,
    });
  }

  async pickSaveFile() {
    // Chromium showOpenFilePicker blocks %APPDATA% as a "sensitive system folder".
    // Always use standard <input type="file"> so %APPDATA%\Voxelpia\save.json is never blocked.
    return { ok: false, code: 'USE_FALLBACK_INPUT' };
  }

  async importFromDrop(dataTransfer) {
    if (!dataTransfer) return { ok: false, code: 'NO_DATA' };
    const items = Array.from(dataTransfer.items || []);
    const entries = items
      .map(it => (typeof it.webkitGetAsEntry === 'function' ? it.webkitGetAsEntry() : null))
      .filter(Boolean);

    if (entries.some(e => e.isDirectory)) {
      const found = await scanWebkitEntries(entries, 3);
      if (!found?.found || !found.file) {
        return {
          ok: false,
          code: 'SAVE_NOT_FOUND_IN_DIR',
          hintPath: this.localPreview.hintPath || APPDATA_HINT_PATH,
          message: '드롭한 폴더 안에서 save.json을 찾지 못했습니다. 복셀피아 실제 세이브는 %APPDATA%\\Voxelpia에 저장됩니다.',
        };
      }
      return this.importFile(found.file, { source: 'drop-dir', relativePath: found.relativePath, isBackup: found.isBackup });
    }

    const files = Array.from(dataTransfer.files || []);
    const exact = files.find(f => f.name.toLowerCase() === 'save.json')
      || files.find(f => f.name.toLowerCase().endsWith('.json') || f.name.toLowerCase().endsWith('.bak'));
    if (!exact) {
      return { ok: false, code: 'NO_JSON', message: 'save.json 파일 또는 세이브 폴더를 드롭해 주세요.' };
    }
    return this.importFile(exact, { source: 'drop-file', relativePath: exact.name });
  }

  async collectDefaultSave() {
    // 1. Local preview server or local auto-sync bridge (port 47123): directly read %APPDATA%\Voxelpia\save.json
    if (this.localPreview.available) {
      const synced = await this.syncFromLocalPreview();
      if (synced?.ok) return synced;
    }
    if (await this.probeLocalBridge()) {
      const synced = await this.syncFromLocalPreview();
      if (synced?.ok) return synced;
    }

    // 2. Static web without bridge: copy %APPDATA%\Voxelpia and show guided standard file picker modal
    let copiedPath = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(APPDATA_HINT_PATH);
        copiedPath = true;
      }
    } catch { /* ignore clipboard permission error */ }
    return {
      ok: false,
      code: 'NEEDS_FIRST_PICK',
      copiedPath,
      hintPath: APPDATA_HINT_PATH,
      message: copiedPath
        ? `${APPDATA_HINT_PATH} 경로를 클립보드에 복사했습니다. 파일 창 상단 주소창에 Ctrl+V → Enter 후 save.json을 선택해 주세요.`
        : `브라우저 보안상 최초 1회는 직접 선택이 필요합니다. 아래에서 ${APPDATA_HINT_PATH} 경로를 복사해 save.json을 선택해 주세요.`,
    };
  }

  async refreshSavedSource() {
    // 1. Always prefer live local preview or local auto-sync bridge (survives game restarts & atomic saves!)
    if (this.localPreview.available || await this.probeLocalBridge()) {
      const synced = await this.syncFromLocalPreview();
      if (synced?.ok) return synced;
    }
    // 2. Static web without local bridge: browser security does not keep live %APPDATA% handles across restarts
    return {
      ok: false,
      code: 'PICK_FILE_DIRECT',
      message: '최신 save.json 파일을 다시 선택해 주세요. (PC에서 세이브_자동연동_브릿지.cmd를 켜두면 1클릭 자동 갱신됩니다.)',
    };
  }

  async clearSave() {
    this.parsed = null;
    this.rawSave = null;
    this.meta = null;
    this.analysisCache.clear();
    try { sessionStorage.removeItem(SESSION_SAVE_KEY); } catch { /* ignore */ }
    try { localStorage.removeItem(SESSION_SAVE_KEY); } catch { /* ignore */ }
    await clearStoredHandle();
    this.hasStoredHandle = false;
    this.emit('save');
  }

  /* ------------------------------------------------------------------------
     Hero Analysis (delegates to @save-mechanics save-sync-engine.mjs)
     ------------------------------------------------------------------------ */
  async getHeroAnalysis(heroId, options = {}) {
    if (!this.parsed || !heroId) return null;
    const rawTarget = String(options?.target || 'boss');
    const target = ['boss', 'rift', 'elite', 'normal'].includes(rawTarget) ? rawTarget : 'boss';
    const cacheKey = `${heroId}:${target}`;
    if (this.analysisCache.has(cacheKey)) return this.analysisCache.get(cacheKey);

    const engine = await loadSaveEngine();
    let actualStats = null;
    let statEfficiencies = null;
    let bagUpgrades = null;
    let statAllocation = null;

    if (engine) {
      try {
        if (typeof engine.computeHeroActualStats === 'function') {
          actualStats = engine.computeHeroActualStats(this.parsed, heroId, { target });
        }
      } catch (err) {
        actualStats = { error: String(err?.message || err) };
      }
      try {
        if (typeof engine.computeStatEfficiencies === 'function') {
          statEfficiencies = engine.computeStatEfficiencies(this.parsed, heroId, { windows: [30, 120], target });
        }
      } catch (err) {
        statEfficiencies = { error: String(err?.message || err) };
      }
      try {
        if (typeof engine.findBagStashUpgrades === 'function') {
          bagUpgrades = engine.findBagStashUpgrades(this.parsed, heroId, { limit: 30, target });
        }
      } catch (err) {
        bagUpgrades = { error: String(err?.message || err) };
      }
      try {
        if (typeof engine.optimizeHeroStatAllocation === 'function') {
          statAllocation = engine.optimizeHeroStatAllocation(this.parsed, heroId, { targetLevel: 99, target });
        }
      } catch (err) {
        statAllocation = { error: String(err?.message || err) };
      }
    }

    const heroRecord = this.parsed.heroes?.[heroId] || null;
    const bundle = {
      heroId,
      target,
      engineReady: Boolean(engine),
      heroRecord,
      actualStats,
      statEfficiencies,
      bagUpgrades,
      statAllocation,
    };
    this.analysisCache.set(cacheKey, bundle);
    return bundle;
  }

  /* ------------------------------------------------------------------------
     Cross-Page Handoff to conversion/index.html#character
     ------------------------------------------------------------------------ */
  setConversionHandoff(payload) {
    try {
      sessionStorage.setItem(SESSION_HANDOFF_KEY, JSON.stringify({
        ...payload,
        createdAt: Date.now(),
      }));
      return true;
    } catch {
      return false;
    }
  }

  consumeConversionHandoff() {
    try {
      const raw = sessionStorage.getItem(SESSION_HANDOFF_KEY);
      if (!raw) return null;
      sessionStorage.removeItem(SESSION_HANDOFF_KEY);
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  /* ------------------------------------------------------------------------
     Cross-Page Handoff to #파티환산 (Party Conversion View)
     ------------------------------------------------------------------------ */
  setPartyConversionHandoff(payload) {
    try {
      sessionStorage.setItem(SESSION_PARTY_CONV_HANDOFF_KEY, JSON.stringify({
        ...payload,
        createdAt: Date.now(),
      }));
      return true;
    } catch {
      return false;
    }
  }

  consumePartyConversionHandoff() {
    try {
      const raw = sessionStorage.getItem(SESSION_PARTY_CONV_HANDOFF_KEY);
      if (!raw) return null;
      sessionStorage.removeItem(SESSION_PARTY_CONV_HANDOFF_KEY);
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  /* ------------------------------------------------------------------------
     Personal 5-Stage All-Out War Disjoint 8-Hero Recommendation Engine
     Uses @save-mechanics official recommendAlloutPartiesForOwned when loaded,
     seamlessly integrating @allout-analyst allout-parties-index.json / allout-stages.json
     or falling back to PCK aspect+power heuristic automatically!
     ------------------------------------------------------------------------ */
  recommendMyAlloutParties(alloutBundle, heroesById) {
    if (!this.isLinked) return null;
    const owned = this.ownedSet;
    const stagesSpec = alloutBundle?.stagesMeta || [];
    const stageDataInput = alloutBundle?.partiesIndex || alloutBundle?.stagesData || null;

    if (typeof engineMod?.recommendAlloutPartiesForOwned === 'function') {
      try {
        const res = engineMod.recommendAlloutPartiesForOwned(this.parsed, stageDataInput, {
          minSupport: 1,
          topN: 3,
          useAccountPower: true,
        });
        if (res?.stageList?.length) {
          const heroPowerMap = new Map();
          for (const id of owned) {
            const h = this.parsed.heroes?.[id] || {};
            heroPowerMap.set(id, { level: Number(h.level ?? 1), tr: Number(h.tr ?? 0) });
          }
          return res.stageList.map(stRec => {
            const meta = stagesSpec.find(s => s.id === stRec.stageId) || {
              id: stRec.stageId,
              name: stRec.stageName,
              weekday: ({ a: '월', b: '화', c: '수', d: '목', e: '금' })[stRec.stageId] || '',
              slot1: stRec.party1Matchup || {},
              slot2: stRec.party2Matchup || {},
            };
            const topPairs = (stRec.recommendations || []).map((rec, idx) => ({
              id: `${stRec.stageId}-my-${idx + 1}`,
              stageId: stRec.stageId,
              rank: rec.rank ?? (idx + 1),
              party1: rec.party1,
              party2: rec.party2,
              combinedScore: rec.combinedScore,
              estClearTimeSec: rec.totalClearTimeSec ?? null,
              combinedDps: Number(rec.party1?.dps ?? rec.party1?.partyDps ?? 0) + Number(rec.party2?.dps ?? rec.party2?.partyDps ?? 0),
            }));
            return {
              stage: meta,
              status: stRec.status,
              matchMode: stRec.matchMode,
              warnings: stRec.warnings || [],
              ownedCount: res.ownedCount ?? owned.size,
              topPairs,
              bestPair: topPairs[0] || null,
              fallbackNote: (stRec.warnings || []).join(' · '),
              heroPowerMap,
            };
          });
        }
      } catch { /* fallback to built-in matcher */ }
    }

    if (!alloutBundle) return null;
    const indexStages = alloutBundle.partiesIndex?.stages || {};
    const detailStages = alloutBundle.stagesData?.stages || {};

    // Hero investment weight based on user's actual save progression (level, transcend, equipped gear)
    const heroPowerMap = new Map();
    for (const id of owned) {
      const h = this.parsed.heroes?.[id] || {};
      const lv = Number(h.level ?? 1);
      const tr = Number(h.tr ?? 0);
      const eq = h.equipped || {};
      let gearScore = 0;
      for (const slot of ['weapon', 'helmet', 'armor', 'gloves', 'boots', 'accessory']) {
        const it = eq[slot];
        if (!it) continue;
        const g = Number(it.grade ?? it.t ?? 1);
        const enh = Number(it.enhancement ?? it.e ?? 0);
        const ilv = Number(it.itemLevel ?? it.l ?? 1);
        gearScore += (g * 12) + (enh * 3) + (ilv * 0.25);
      }
      // Normalized investment multiplier: 0.55 (unbuilt Lv.1) ~ 1.25 (max Lv.99 geared)
      const norm = 0.55 + (Math.min(99, lv) / 99) * 0.35 + Math.min(1, gearScore / 650) * 0.30 + Math.min(5, tr) * 0.01;
      heroPowerMap.set(id, { level: lv, tr, gearScore: Math.round(gearScore), mult: norm });
    }

    const results = [];
    for (const st of stagesSpec) {
      const sid = st.id;
      const idx = indexStages[sid];
      const det = detailStages[sid];
      const rawP1 = idx?.party1 || det?.party1Top || [];
      const rawP2 = idx?.party2 || det?.party2Top || [];

      const filterOwned = list => list
        .filter(p => Array.isArray(p.members) && p.members.length === 4 && p.members.every(m => owned.has(m)))
        .map(p => {
          const avgMult = p.members.reduce((acc, m) => acc + (heroPowerMap.get(m)?.mult ?? 0.7), 0) / 4;
          const baseScore = Number(p.score ?? (p.clear ? (10000 - (p.clearTimeSec || 300) * 10) : (p.partyDps || p.dps || 0) / 1000));
          return {
            ...p,
            personalScore: baseScore * (0.65 + 0.35 * avgMult),
            avgPowerMult: avgMult,
          };
        })
        .sort((a, b) => b.personalScore - a.personalScore);

      const ownP1 = filterOwned(rawP1).slice(0, 120);
      const ownP2 = filterOwned(rawP2).slice(0, 120);

      // Find best disjoint 8-hero pairs (P1 ∩ P2 === ∅)
      const pairs = [];
      const seenKeys = new Set();
      for (let i = 0; i < Math.min(ownP1.length, 60); i++) {
        const p1 = ownP1[i];
        const s1 = new Set(p1.members);
        for (let j = 0; j < Math.min(ownP2.length, 60); j++) {
          const p2 = ownP2[j];
          if (p2.members.some(m => s1.has(m))) continue;
          const key = `${p1.members.join(',')}|${p2.members.join(',')}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          pairs.push({
            id: `${sid}-my-${pairs.length + 1}`,
            stageId: sid,
            party1: p1,
            party2: p2,
            combinedScore: p1.personalScore + p2.personalScore,
            estClearTimeSec: (p1.clear && p2.clear) ? (Number(p1.clearTimeSec || 0) + Number(p2.clearTimeSec || 0)) : null,
            combinedDps: Number(p1.partyDps ?? p1.dps ?? 0) + Number(p2.partyDps ?? p2.dps ?? 0),
          });
          if (pairs.length >= 40) break;
        }
        if (pairs.length >= 40) break;
      }

      pairs.sort((a, b) => b.combinedScore - a.combinedScore);
      const topPairs = pairs.slice(0, 3);

      // Missing-hero / fallback guidance if <8 owned or no disjoint match
      let fallbackNote = '';
      if (owned.size < 8) {
        fallbackNote = `총력전 1·2파티 비중복 편성에는 최소 8명이 필요합니다 (현재 보유 ${owned.size}명).`;
      } else if (!topPairs.length && det?.bestPairs8?.[0]) {
        const ref = det.bestPairs8[0];
        const all8 = [...(ref.party1?.members || []), ...(ref.party2?.members || [])];
        const missing = all8.filter(m => !owned.has(m)).map(m => heroesById?.get(m)?.name || m);
        fallbackNote = missing.length
          ? `보유 캐릭터로 8인 비중복 인덱스 매칭이 부족합니다. 추천 1위 편성 기준 미보유: ${missing.join(', ')}`
          : '보유 캐릭터 기준 편성 데이터를 계산할 수 없습니다.';
      }

      results.push({
        stage: st,
        ownedCount: owned.size,
        topPairs,
        bestPair: topPairs[0] || null,
        bestP1Only: ownP1[0] || null,
        bestP2Only: ownP2[0] || null,
        fallbackNote,
        heroPowerMap,
      });
    }
    return results;
  }
}

export const saveStore = new SaveSyncStore();
