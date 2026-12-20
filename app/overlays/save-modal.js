/**
 * Voxel.GG v2 — Save.json Local Sync Modal Overlay
 * Supports:
 * 1. Local preview server: 1-click automatic sync via GET /api/local-save & folder scan fallback
 * 2. Static web (voxelgg.p-e.kr): Folder picker (showDirectoryPicker / webkitdirectory),
 *    File picker (showOpenFilePicker / input[type=file]), and Drag & Drop (file or folder)
 * 3. Install-folder rescue UX: 1-click copy "%APPDATA%\\Voxelpia" + retry folder selection
 */

import { esc } from '../format.js';
import { saveStore, APPDATA_HINT_PATH } from '../save-store.js';

export function openSaveModal({ onSynced = null, reason = '' } = {}) {
  const root = document.getElementById('overlay-root');
  if (!root) return;

  let feedback = null; // { kind: 'info'|'error'|'rescue', message, hintPath }
  let busy = false;

  function close() {
    root.innerHTML = '';
    document.getElementById('topbar-save-btn')?.focus();
  }

  async function handleResult(res) {
    busy = false;
    if (!res) { render(); return; }
    if (res.code === 'ABORTED') { render(); return; }
    if (res.ok) {
      close();
      if (typeof onSynced === 'function') onSynced(res);
      return;
    }
    if (res.code === 'SAVE_NOT_FOUND_IN_DIR' || res.code === 'NOT_FOUND') {
      feedback = {
        kind: 'rescue',
        message: res.message || '선택한 폴더에서 save.json을 찾지 못했습니다.',
        hintPath: res.hintPath || APPDATA_HINT_PATH,
      };
    } else {
      feedback = {
        kind: 'error',
        message: res.message || '세이브 연동에 실패했습니다.',
      };
    }
    render();
  }

  function render() {
    const lp = saveStore.localPreview;
    const linked = saveStore.isLinked;
    const meta = saveStore.meta;
    const ownedCount = saveStore.parsed?.ownedHeroIds?.length ?? 0;

    root.innerHTML = `
      <div class="overlay-backdrop palette-layer" id="save-modal-backdrop" role="dialog" aria-modal="true" aria-label="로컬 save.json 계정 연동">
        <div class="modal-card palette-card" style="max-width:600px">
          <div class="panel-head" style="background:var(--bg-surface)">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <h2 style="font-size:15px">내 복셀피아 세이브 연동</h2>
              <span class="trust-badge">로컬 전용 · 서버 전송 없음</span>
            </div>
            <button type="button" class="btn-xs" id="save-modal-close">닫기</button>
          </div>

          <div style="padding:16px;display:flex;flex-direction:column;gap:12px;overflow-y:auto">
            ${reason ? `<div class="notice-banner"><span>${esc(reason)}</span></div>` : ''}

            ${linked ? `
              <div style="padding:10px 12px;background:rgba(52,211,153,0.1);border:1px solid rgba(52,211,153,0.38);border-radius:6px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:12.5px">
                <div>
                  <strong style="color:#a7f3d0">연동됨 · 보유 캐릭터 ${ownedCount}명</strong>
                  <div style="font-size:11.5px;color:var(--ink-secondary);margin-top:2px">
                    ${esc(meta?.path || meta?.fileName || 'save.json')}${meta?.fallbackUsed ? ' (AppData 자동 폴백)' : ''}
                  </div>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap">
                  <button type="button" class="btn-xs" id="save-modal-refresh" ${busy ? 'disabled' : ''}>↻ 다시 불러오기</button>
                  <a class="btn-xs" href="./conversion/index.html#account" id="save-modal-goto">내 계정 · 6대 스탯</a>
                  <button type="button" class="btn-xs" id="save-modal-clear" style="color:var(--accent-negative)">연동 해제</button>
                </div>
              </div>` : ''}

            ${lp.available ? `
              <div style="padding:12px 14px;background:var(--accent-crystal-dim);border:1px solid var(--accent-crystal-border);border-radius:8px;display:flex;flex-direction:column;gap:8px">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
                  <div>
                  <strong style="font-size:13.5px;color:var(--ink-primary)">${lp.isBridge ? '로컬 자동연동 브릿지 감지됨' : '로컬 검수 실행기 감지됨'}</strong>
                  <p style="font-size:12px;color:var(--ink-secondary);margin-top:2px">게임을 껐다가 켜도 경로 재지정 없이 1클릭으로 <code>${esc(APPDATA_HINT_PATH)}</code>의 최신 <code>save.json</code>을 자동 수집합니다.</p>
                  </div>
                  <button type="button" class="btn-primary" id="save-modal-local-auto" ${busy ? 'disabled' : ''}>
                    ${busy ? '수집 중...' : '세이브본 수집 (%APPDATA%\\Voxelpia)'}
                  </button>
                </div>
                <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
                  <input type="text" id="save-modal-folder-path" class="filter-input" style="flex:1 1 200px;height:30px;font-size:12px" placeholder="선택: 복셀피아 폴더 경로 입력 (미발견 시 AppData 자동 폴백)">
                  <button type="button" class="btn-xs" id="save-modal-local-scan" ${busy ? 'disabled' : ''}>경로 탐색</button>
                </div>
              </div>` : ''}

            ${!lp.available ? `
              <div style="padding:12px 14px;background:var(--accent-crystal-dim);border:1px solid var(--accent-crystal-border);border-radius:8px;display:flex;flex-direction:column;gap:8px;font-size:12px">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
                  <strong style="font-size:13px;color:var(--ink-primary)">복셀피아 세이브 파일 열기 안내 (시스템 폴더 차단 회피 적용)</strong>
                  <button type="button" class="btn-xs" id="guide-copy-btn">경로 복사</button>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                  <code class="path-code" style="flex:1 1 200px">${esc(APPDATA_HINT_PATH)}</code>
                </div>
                <ol style="margin:0;padding-left:18px;color:var(--ink-secondary);line-height:1.55">
                  <li>아래 <strong>save.json 파일 선택 (추천)</strong> 버튼을 누릅니다.</li>
                  <li>열린 창 상단 <strong>주소창 클릭(또는 Alt+D) → Ctrl+V → Enter</strong>를 누릅니다.</li>
                  <li><code>save.json</code>을 선택하면 브라우저에 영구 저장됩니다. (게임을 껐다 켜도 1클릭 자동 갱신하려면 PC에서 <code>세이브_자동연동_브릿지.cmd</code>를 실행해 두세요.)</li>
                </ol>
              </div>` : ''}

            <div class="save-dropzone" id="save-modal-dropzone">
              <strong style="font-size:14px"><code>save.json</code> 파일 또는 세이브 폴더를 선택·드롭하세요</strong>
              <p style="font-size:12px;color:var(--ink-secondary);max-width:46ch">
                <code>Win + R</code> → <code>${esc(APPDATA_HINT_PATH)}</code>에서 <code>save.json</code>을 이 창에 끌어다 놓으셔도 바로 연동됩니다.
                서명(<code>sig</code>)과 로그인 인증 정보는 즉시 제외됩니다.
              </p>
              <div class="save-actions-row">
                <button type="button" class="btn-primary" id="save-modal-pick-file" ${busy ? 'disabled' : ''}>save.json 파일 선택 (추천)</button>
                <button type="button" class="btn-ghost" id="save-modal-pick-dir" ${busy ? 'disabled' : ''}>폴더 선택 (자동 탐색)</button>
              </div>
              <input type="file" id="save-modal-dir-fallback" webkitdirectory directory multiple hidden>
              <input type="file" id="save-modal-file-fallback" accept=".json,.bak,application/json" hidden>
            </div>

            ${feedback?.kind === 'rescue' ? `
              <div class="path-rescue-box">
                <strong>save.json이 이 폴더에 없습니다</strong>
                <p style="color:var(--ink-secondary);margin:0">
                  복셀피아 설치 폴더(<code>Voxelpia_OBT_*</code>)에는 세이브가 저장되지 않습니다.
                  실제 세이브는 아래 Windows 경로에 있습니다. 경로를 복사해 폴더 선택 창 주소창에 붙여넣어 주세요.
                </p>
                <div class="path-copy-row">
                  <code class="path-code" id="rescue-path-text">${esc(feedback.hintPath || APPDATA_HINT_PATH)}</code>
                  <button type="button" class="btn-xs" id="rescue-copy-btn">경로 복사</button>
                  <button type="button" class="btn-primary" style="min-height:28px;font-size:12px;padding:0 10px" id="rescue-retry-dir">다시 폴더 선택</button>
                </div>
              </div>` : ''}

            ${feedback?.kind === 'error' ? `
              <div class="notice-banner" style="border-color:rgba(251,113,133,0.45);background:var(--accent-negative-bg)">
                <span>${esc(feedback.message)}</span>
              </div>` : ''}

            <div style="font-size:11.5px;color:var(--ink-muted);display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;padding-top:4px;border-top:1px solid var(--border-subtle)">
              <span>기본 폴더: <code>${esc(APPDATA_HINT_PATH)}</code> (<code>save.json</code>)</span>
              <span>원본 파일 수정 없음 · 읽기 전용 분석</span>
            </div>
          </div>
        </div>
      </div>`;

    const backdrop = root.querySelector('#save-modal-backdrop');
    backdrop?.addEventListener('click', e => { if (e.target === backdrop) close(); });
    root.querySelector('#save-modal-close')?.addEventListener('click', close);
    root.querySelector('#save-modal-goto')?.addEventListener('click', close);

    const onEsc = e => {
      if (e.key === 'Escape') {
        window.removeEventListener('keydown', onEsc);
        close();
      }
    };
    window.addEventListener('keydown', onEsc);

    root.querySelector('#save-modal-local-auto')?.addEventListener('click', async () => {
      busy = true; render();
      await handleResult(await saveStore.syncFromLocalPreview());
    });

    root.querySelector('#save-modal-local-scan')?.addEventListener('click', async () => {
      const p = root.querySelector('#save-modal-folder-path')?.value?.trim() || '';
      busy = true; render();
      await handleResult(await saveStore.syncFromLocalPreview(p));
    });

    const triggerDirPick = () => {
      const inp = root.querySelector('#save-modal-dir-fallback');
      if (inp) {
        inp.value = '';
        inp.click();
      }
    };

    root.querySelector('#save-modal-pick-dir')?.addEventListener('click', triggerDirPick);
    root.querySelector('#rescue-retry-dir')?.addEventListener('click', triggerDirPick);

    root.querySelector('#save-modal-pick-file')?.addEventListener('click', () => {
      const inp = root.querySelector('#save-modal-file-fallback');
      if (inp) {
        inp.value = '';
        inp.click();
      }
    });

    root.querySelector('#save-modal-dir-fallback')?.addEventListener('change', async e => {
      if (!e.target.files?.length) return;
      busy = true; render();
      await handleResult(await saveStore.importDirectoryFileList(e.target.files));
    });

    root.querySelector('#save-modal-file-fallback')?.addEventListener('change', async e => {
      const f = e.target.files?.[0];
      if (!f) return;
      busy = true; render();
      await handleResult(await saveStore.importFile(f));
    });

    root.querySelector('#save-modal-refresh')?.addEventListener('click', async () => {
      busy = true; render();
      const res = await saveStore.refreshSavedSource();
      if (res?.code === 'PICK_FILE_DIRECT') {
        busy = false; render();
        const inp = root.querySelector('#save-modal-file-fallback');
        if (inp) { inp.value = ''; inp.click(); }
        return;
      }
      await handleResult(res);
    });

    root.querySelector('#save-modal-clear')?.addEventListener('click', async () => {
      await saveStore.clearSave();
      feedback = null;
      render();
    });

    const copyHintPath = async (btn, txt) => {
      try {
        await navigator.clipboard.writeText(txt);
        btn.textContent = '복사됨 ✓';
      } catch {
        btn.textContent = '직접 선택해 복사';
      }
    };
    root.querySelector('#guide-copy-btn')?.addEventListener('click', e => copyHintPath(e.currentTarget, APPDATA_HINT_PATH));
    root.querySelector('#rescue-copy-btn')?.addEventListener('click', e => copyHintPath(e.currentTarget, feedback?.hintPath || APPDATA_HINT_PATH));

    const dz = root.querySelector('#save-modal-dropzone');
    dz?.addEventListener('dragover', e => {
      e.preventDefault();
      dz.classList.add('is-dragover');
    });
    dz?.addEventListener('dragleave', () => dz.classList.remove('is-dragover'));
    dz?.addEventListener('drop', async e => {
      e.preventDefault();
      dz.classList.remove('is-dragover');
      busy = true; render();
      await handleResult(await saveStore.importFromDrop(e.dataTransfer));
    });
  }

  render();
}
