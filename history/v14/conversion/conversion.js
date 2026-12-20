import {
  affixes, families, getScreen, heroes, release, riftBosses, screens,
  statFields, worldBosses, worldBossSteps
} from './spec-conversion.mjs';
import { baseItems, exclusiveWeapons, itemAffixes, sets, uniqueEffects } from './r110-equipment.mjs';
import { windowTable } from './window-table.js';

const form = document.querySelector('#conversion-form');
const fields = form.elements;
const modeLinks = [...document.querySelectorAll('.conversion-tabs a')];
const screenIds = { rift: 'riftCut', boss: 'bossCut', character: 'character' };
const statUnits = { points: '', percent: '%', perSecond: '회/초' };
const slotNames = { weapon: '무기', helmet: '투구', armor: '갑옷', gloves: '장갑', boots: '신발', accessory: '장신구' };
const decisionNames = {
  comparisonAmount: '비교할 옵션의 크기', damageScope: '피해 집계 범위',
  referenceUnit: '환산 기준 단위', riftCutMethod: '균열 컷 산정 방식', bossCutMethod: '보스 컷 산정 방식'
};
const evidenceNames = {
  matchedDamage: '같은 캐릭터·전투 조건에서 두 옵션의 피해를 비교한 자료',
  matchedReference: '같은 조건에서 기준 옵션과 피해를 비교한 자료',
  compatibleClearEvidence: '같은 편성·대상·난이도와 환산 방식으로 수집한 클리어 기록'
};
const issues = {
  unknownChoice: '선택 항목을 확인해 주세요.', invalidNumber: '입력 범위를 확인해 주세요.',
  ineligibleSlot: '이 부위에 붙을 수 있는 옵션을 선택해 주세요.',
  aboveSpeedCap: '공격 속도가 입력한 상한을 초과합니다.', expectedArray: '장비 옵션 목록을 확인해 주세요.'
};
const recordIssues = {
  unmatchedRecord: '캐릭터·장비 상태·대상·구간과 일치하는 기록이 필요합니다.',
  unsupportedEffects: '이 장비의 조건부 효과가 직접 타격 계산 범위를 벗어납니다.',
  missingHitRecord: '해당 구간의 적중 기록이 필요합니다.',
  missingHitTerms: '타격별 피해 계수 또는 표적 정보가 부족합니다.',
  missingHitCount: '타격별 적중 수가 필요합니다.',
  missingEffectCondition: '조건부 장비 효과의 발동 기록이 필요합니다.'
};
let mode = 'rift';
let context = null;

function el(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function addChoices(select, entries) {
  for (const [key, name] of entries) select.add(new Option(name, key));
}
function field(label, control) {
  const node = el('label', label);
  node.append(control);
  return node;
}
function select(name, blank) {
  const node = el('select');
  node.name = name;
  node.add(new Option(blank, ''));
  return node;
}

addChoices(fields.character, [...heroes].sort((a, b) => a.name.localeCompare(b.name, 'ko')).map(h => [h.id, h.name]));
addChoices(fields.boss, worldBosses.map(b => [b.id, b.name]));
addChoices(fields.step, worldBossSteps.map((s, i) => [String(i), s]));
addChoices(fields.riftBoss, riftBosses.map(b => [b.id, b.name]));
addChoices(fields.gearSlot, Object.entries(slotNames));
addChoices(fields.enhancement, Array.from({ length: 16 }, (_, n) => [String(n), '+' + n]));

for (const [id, stat] of Object.entries(statFields)) {
  const input = el('input');
  input.type = 'number';
  input.step = 'any';
  input.inputMode = 'decimal';
  input.name = 'stat-' + id;
  if (stat.max !== undefined) input.max = String(stat.max);
  if (['points','perSecond'].includes(stat.unit) || id === 'critChancePct') input.min = '0';
  const unit = statUnits[stat.unit];
  document.querySelector('#current-stats').append(field(stat.label + (unit ? ' (' + unit + ')' : ''), input));
}

const units = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 8 });
const itemControls = {};
const gradeChoices = Array.from({ length: 8 }, (_, n) => [String(n + 1), n + 1 === 6 ? '6 · 초월' : String(n + 1)]);
const itemLevels = [1,10,20,30,40,50,60,70,80,90,99].map(n => [String(n), String(n)]);
const enhancements = Array.from({ length: 16 }, (_, n) => [String(n), '+' + n]);
function replaceChoices(control, choices) {
  const saved = control.value;
  const first = control.options[0];
  control.replaceChildren(first);
  addChoices(control, choices);
  if ([...control.options].some(o => o.value === saved)) control.value = saved;
}
function refreshItem(role) {
  const controls = itemControls[role], slot = fields.gearSlot.value;
  const allowedBases = Object.entries(baseItems).filter(([id, base]) => base.slot === slot &&
    (slot !== 'weapon' || id.startsWith('common_') || exclusiveWeapons[fields.character.value] === id));
  replaceChoices(controls.baseId, allowedBases.map(([key, b]) => [key, b.label]));
  replaceChoices(controls.setId, slot && slot !== 'weapon' ? Object.entries(sets).map(([id, s]) => [id, s.name]) : []);
  const selectedBase = controls.baseId.value;
  const unique = Object.entries(uniqueEffects).filter(([, u]) => selectedBase &&
    (u.base === selectedBase || u.slot === slot || (u.common && selectedBase.startsWith('common_'))));
  replaceChoices(controls.uniqueId, unique.map(([id, u]) => [id, u.name]));
}
function itemEditor(role) {
  const controls = {}, host = document.getElementById(role + '-item');
  for (const [key, label, choices] of [
    ['baseId','장비 종류',[]], ['itemLevel','장착 레벨',itemLevels], ['grade','장비 등급',gradeChoices],
    ['enhancement','강화 단계',enhancements], ['setId','세트',[]], ['uniqueId','고유 효과',[]]
  ]) {
    const control = select(role + '-' + key, '선택');
    addChoices(control, choices);
    controls[key] = control;
    host.append(field(label, control));
  }
  itemControls[role] = controls;
  const extra = el('details');
  extra.append(el('summary','각인·인장 세부값'));
  for (const [key, label] of [['engravings','각인 목록'], ['seals','인장 목록']]) {
    const input = el('textarea');
    input.rows = 2;
    input.placeholder = '없으면 빈칸 · 기록이 있으면 JSON 배열';
    controls[key] = input;
    extra.append(field(label, input));
  }
  host.append(extra);
  controls.baseId.addEventListener('change', () => refreshItem(role));
  refreshItem(role);
}
function orderedOptions(select, slot) {
  const previous = select.value;
  select.replaceChildren(new Option('옵션 선택', ''));
  for (const [family, name] of Object.entries(families)) {
    const group = el('optgroup');
    group.label = name;
    for (const [id, affix] of Object.entries(affixes)) {
      if (affix.family === family && affix.slots.includes(slot)) group.append(new Option(affix.name, id));
    }
    if (group.children.length) select.append(group);
  }
  const other = el('optgroup');
  other.label = '기타 장비 옵션';
  for (const [id, option] of Object.entries(itemAffixes)) {
    if (!Object.hasOwn(affixes, id) && option.slots.includes(slot)) other.append(new Option(option.name, id));
  }
  if (other.children.length) select.append(other);
  if ([...select.options].some(o => o.value === previous)) select.value = previous;
}
function readLines(role) {
  return [...document.getElementById(role + '-lines').children].map(row => ({
    role, slot: fields.gearSlot.value, affixId: row.querySelector('[name="affixId"]').value,
    amount: row.querySelector('input').value, amountKind: row.querySelector('[name="amountKind"]').value
  }));
}
function addLine(role, source) {
  const row = el('div');
  row.className = 'option-line conversion-fields';
  const option = select('affixId', '옵션 선택');
  orderedOptions(option, fields.gearSlot.value);
  option.value = source?.affixId || '';
  const amount = el('input');
  amount.type = 'number';
  amount.step = 'any';
  amount.min = '0';
  amount.inputMode = 'decimal';
  amount.value = source?.amount ?? '';
  const kind = el('select');
  kind.name = 'amountKind';
  addChoices(kind, [['effective','강화 반영 툴팁'],['roll','강화 전 수치']]);
  kind.value = source?.amountKind || 'effective';
  const label = el('label'), unit = el('span');
  function setUnit() {
    unit.textContent = itemAffixes[option.value]?.fmt === 'pct' ? '옵션 수치 (%)' : '옵션 수치';
  }
  option.addEventListener('change', setUnit);
  setUnit();
  label.append(unit, amount);
  const remove = el('button', '이 줄 삭제');
  remove.type = 'button';
  remove.className = 'secondary';
  remove.addEventListener('click', () => { row.remove(); render(); });
  row.append(field('장비 옵션', option), field('입력 기준', kind), label, remove);
  document.getElementById(role + '-lines').append(row);
}
for (const role of ['equipped','candidate']) {
  itemEditor(role);
  addLine(role);
  document.getElementById('add-' + role).addEventListener('click', () => addLine(role));
}
document.querySelector('#copy-gear').addEventListener('click', () => {
  for (const [key, input] of Object.entries(itemControls.equipped)) {
    itemControls.candidate[key].value = input.value;
    if (key === 'baseId') refreshItem('candidate');
  }
  document.querySelector('#candidate-lines').replaceChildren();
  readLines('equipped').forEach(line => addLine('candidate', line));
  render();
});
fields.gearSlot.addEventListener('change', () => {
  for (const role of ['equipped', 'candidate']) refreshItem(role);
  for (const row of document.querySelectorAll('.option-line')) {
    const option = row.querySelector('select'), previous = option.value;
    orderedOptions(option, fields.gearSlot.value);
    if (previous !== option.value) row.querySelector('input').value = '';
    option.dispatchEvent(new Event('change'));
  }
  render();
});
fields.character.addEventListener('change', () => {
  for (const role of ['equipped', 'candidate']) refreshItem(role);
});
function toggle(id, show) {
  const group = document.getElementById(id);
  group.hidden = !show;
  for (const control of group.querySelectorAll('input, select, button, textarea')) control.disabled = !show;
}

function showInputs() {
  const character = mode === 'character';
  for (const id of ['hero-input','hero-level','spec-input','comparison-options']) toggle(id, character);
  for (const id of ['rift-target','rift-boss']) toggle(id, mode !== 'boss');
  for (const id of ['boss-target','boss-step']) toggle(id, mode !== 'rift');
  fields.floor.required = mode === 'rift';
  fields.boss.required = fields.step.required = mode === 'boss';
  toggle('maximum', character && fields.comparisonType.value === 'maximum');
  toggle('replacement', character && fields.comparisonType.value === 'replacement');
  const item = context?.swap?.equipped?.[fields.gearSlot.value];
  const canSelectLine = character && fields.comparisonType.value === 'maximum' &&
    item?.itemLevel === 99 && item.grade === 6 && item.enhancement === numeric(fields.enhancement.value);
  toggle('line-index-label', canSelectLine);
  if (!canSelectLine) fields.lineIndex.value = '';
  else replaceChoices(fields.lineIndex, item.lines.map((line, i) => [String(i), (i + 1) + ' · ' + (itemAffixes[line.affixId]?.name ?? line.affixId)]));
}
function draft(content, compareRecord) {
  const optionLines = fields.comparisonType.value === 'replacement'
    ? [...readLines('equipped'), ...readLines('candidate')].filter(row => Object.hasOwn(affixes, row.affixId) && row.amountKind === 'effective') : [];
  const slot = fields.gearSlot.value;
  const record = context?.swap;
  const data = {
    heroId: fields.character.value, level: fields.level.value, content,
    floor: fields.floor.value, step: fields.step.value,
    bossId: content === 'worldBoss' ? fields.boss.value : fields.riftBoss.value,
    stats: Object.fromEntries(Object.keys(statFields).map(key => [key, fields.namedItem('stat-' + key).value])),
    optionLines,
    maxLineSlot: slot, maxLineEnhancement: fields.enhancement.value === '' ? null : Number(fields.enhancement.value),
    swap: { slot }
  };
  const sameHero = context?.heroId === data.heroId && context?.level === numeric(data.level);
  const group = sameHero ? context.effectiveDamage?.[content] : null;
  const captured = group?.context, target = captured?.encounter;
  const stageMatches = content === 'rift' ? target?.floor === numeric(data.floor) : target?.step === numeric(data.step);
  if (target?.content === content && target.bossId === (data.bossId || null) && stageMatches &&
      captured.heroId === data.heroId && captured.level === numeric(data.level) && captured.release === release) {
    data.effectiveDamage = { [content]: group };
  }
  const common = sameHero && record ? record : {};
  if (fields.comparisonType.value === 'replacement') {
    data.swap = { base: common.base, allocated: common.allocated, otherModifiers: common.otherModifiers, slot,
      equipped: { ...common.equipped, [slot]: readItem('equipped') }, candidate: readItem('candidate') };
    if (sameHero && compareRecord) data.hitRecords = { [content]: matchedRecords()[content] };
  } else if (sameHero && slot === context.maxLineSlot && data.maxLineEnhancement === context.maxLineEnhancement) {
    data.maxLineReferenceKey = context.maxLineReferenceKey;
    data.maxLineTerms = context.maxLineTerms;
    const index = numeric(fields.lineIndex.value);
    if (index !== null && common.equipped?.[slot]) {
      data.swap = { ...common, slot };
      data.maxLineIndex = index;
    }
  }
  return data;
}

function numeric(value) { return value === '' || value == null ? null : Number(value); }
function readItem(role) {
  const controls = itemControls[role];
  function extra(key) {
    if (!controls[key].value.trim()) return [];
    try {
      const parsed = JSON.parse(controls[key].value);
      return Array.isArray(parsed) ? parsed : null;
    } catch { return null; }
  }
  return { baseId: controls.baseId.value, itemLevel: numeric(controls.itemLevel.value),
    grade: numeric(controls.grade.value), enhancement: numeric(controls.enhancement.value),
    setId: controls.setId.value || null, uniqueId: controls.uniqueId.value || null,
    engravings: extra('engravings'), seals: extra('seals'), lines: readLines(role)
      .filter(row => row.affixId || row.amount !== '')
      .map(row => ({ affixId: row.affixId, amount: numeric(row.amount), amountKind: row.amountKind })) };
}
function loadSide(role, item) {
  const controls = itemControls[role];
  refreshItem(role);
  controls.baseId.value = item?.baseId ?? '';
  refreshItem(role);
  for (const key of ['grade', 'itemLevel', 'enhancement', 'setId', 'uniqueId']) controls[key].value = item?.[key] ?? '';
  for (const key of ['seals', 'engravings']) controls[key].value = item?.[key]?.length ? JSON.stringify(item[key]) : '';
  const lines = document.getElementById(role + '-lines');
  lines.replaceChildren();
  for (const line of item?.lines || []) addLine(role, line);
  if (!lines.children.length) addLine(role);
}
let importSequence = 0;
document.querySelector('#context-file').addEventListener('change', async event => {
  const file = event.target.files[0], state = document.querySelector('#context-state');
  const request = ++importSequence;
  if (!file) return;
  try {
    const doc = JSON.parse(await file.text());
    if (request !== importSequence) return;
    const raw = doc.swap ?? (doc.equipped ? doc : null);
    const slot = raw?.slot || doc.maxLineSlot;
    const hero = doc.heroId ?? raw?.heroId, level = numeric(doc.level ?? raw?.level);
    const item = raw?.equipped?.[slot];
    if (!heroes.some(h => h.id === hero) || !Number.isInteger(level) || level < 1 || level > 99 ||
        !Object.hasOwn(slotNames, slot) || (item && !Array.isArray(item.lines)) ||
        (raw?.candidate && !Array.isArray(raw.candidate.lines)) || (!item && !doc.effectiveDamage)) throw Error();
    context = { heroId: hero, level, swap: raw, hitRecords: doc.hitRecords, effectiveDamage: doc.effectiveDamage,
      maxLineReferenceKey: doc.maxLineReferenceKey, maxLineTerms: doc.maxLineTerms,
      maxLineSlot: doc.maxLineSlot ?? slot, maxLineEnhancement: numeric(doc.maxLineEnhancement ?? item?.enhancement) };
    fields.character.value = hero;
    fields.level.value = level;
    fields.gearSlot.value = fields.comparisonType.value === 'maximum' ? context.maxLineSlot : slot;
    fields.enhancement.value = context.maxLineEnhancement ?? '';
    for (const key of Object.keys(statFields)) fields.namedItem('stat-' + key).value = doc.stats?.[key] ?? '';
    const rift = doc.effectiveDamage?.rift?.context?.encounter ?? doc.hitRecords?.rift?.encounter;
    const boss = doc.effectiveDamage?.worldBoss?.context?.encounter ?? doc.hitRecords?.worldBoss?.encounter;
    fields.floor.value = rift?.floor ?? '';
    fields.riftBoss.value = rift?.bossId ?? '';
    fields.boss.value = boss?.bossId ?? '';
    fields.step.value = boss?.step ?? '';
    loadSide('equipped', item);
    loadSide('candidate', raw?.candidate);
    showInputs();
    fields.lineIndex.value = Number.isInteger(doc.maxLineIndex) ? String(doc.maxLineIndex) : '';
    state.textContent = '기록을 불러왔습니다. ' + file.name;
  } catch {
    context = null;
    state.textContent = '기록을 읽을 수 없습니다. 캐릭터·레벨·부위와 장비 또는 유효 피해 기록의 형식을 확인하세요.';
  }
  render();
});
function matchedRecords() {
  const { rift, worldBoss } = context?.hitRecords || {};
  const records = {};
  if (rift?.encounter?.floor === numeric(fields.floor.value) && rift?.encounter?.bossId === fields.riftBoss.value) records.rift = rift;
  if (worldBoss?.encounter?.step === numeric(fields.step.value) && worldBoss?.encounter?.bossId === fields.boss.value) records.worldBoss = worldBoss;
  return records;
}
function effectiveDps(result, evidence, views, maximum) {
  result.append(el('p', '전투 시작부터 누적된 본인 유효 피해를 각각 30초와 120초로 나눈 평균 DPS입니다. 증감률은 같은 구간의 기준 A 피해를 사용합니다.'));
  if (maximum) {
    const host = document.querySelector('#maximum-lines');
    host.textContent = views[0].maxLines.status === 'ready' ? '' : '비교할 장비 부위를 선택하세요.';
    if (views[0].maxLines.status !== 'ready') return;
    result.append(el('p', '같은 콘텐츠와 조건에서 120초 평균 DPS 증가율(%)이 높은 순서입니다. 같은 증가율은 공동 순위입니다.'));
  }
  const equipment = [];
  for (const view of views) {
    const content = view.encounter.content, title = content === 'rift' ? '대균열' : '월드보스';
    const comparison = view.comparison.byContent[content], source = context?.effectiveDamage?.[content];
    const refs = new Set();
    function sourcesFor(windows, before, after) {
      const observed = Object.values(windows);
      if (before?.sourceRef && observed.some(w => Number.isFinite(w.beforeDamage))) refs.add(before.sourceRef);
      if (after?.sourceRef && observed.some(w => Number.isFinite(w.afterDamage))) refs.add(after.sourceRef);
    }
    if (maximum) {
      const model = view.maxLines;
      const limits = new Map(model.rows.map(row => [row.affixId, row]));
      // Preserve the ordering and tied ranks returned for this encounter.
      const rows = comparison.maxLines.filter(row => row.eligibility === 'eligible').map(row => {
        const limit = limits.get(row.affixId), unit = limit.unit === 'percent' ? '%' : '';
        let amount = '강화 전 ' + units.format(limit.baseMax) + unit;
        if (Number.isFinite(limit.effectiveMax)) amount += ' · +' + model.enhancement + '강 ' + units.format(limit.effectiveMax) + unit;
        sourcesFor(row.windows, source?.maxLineBefore ?? source?.before, source?.maxLines?.[row.affixId]);
        return { label: row.name, amount, rank: row.rank, windows: row.windows };
      });
      if (rows.length) result.append(windowTable(title + ' 한 줄 최고치 · 평균 DPS', rows, true));
    } else {
      const { windows } = comparison.equipment;
      sourcesFor(windows, source?.before, source?.equipment);
      equipment.push({ label: title, windows });
    }
    if (refs.size) {
      const ctx = comparison.context;
      evidence.append(el('p', [title, ctx.kind === 'observed' ? '관측' : '예측', ctx.targetScope,
        ctx.conditionsId, ...refs].join(' · ')));
    } else evidence.append(el('p', title + ' · 같은 세팅과 표적 조건의 전투 시작 기준 유효 피해 기록이 필요합니다.'));
  }
  if (!maximum) result.append(windowTable('실제 장비 A → B · 평균 DPS', equipment));
}
function table(headers, rows) {
  const view = el('table'), head = view.createTHead().insertRow(), body = view.createTBody();
  headers.forEach(label => {
    const cell = el('th', label);
    cell.scope = 'col';
    head.append(cell);
  });
  for (const values of rows) {
    const row = body.insertRow();
    values.forEach((v, i) => {
      if (i) row.insertCell().textContent = v;
      else { const cell = el('th', v); cell.scope = 'row'; row.append(cell); }
    });
  }
  return view;
}

function changeLabel(pair) {
  const direction = pair.delta > 0 ? '증가' : pair.delta < 0 ? '감소' : '변화 없음';
  if (!Number.isFinite(pair.changePct)) return direction + ' (' + (pair.delta > 0 ? '+' : '') +
    units.format(pair.delta) + ' 피해, 증감률 미산출)';
  const sign = pair.changePct > 0 ? '+' : '';
  return direction + ' (' + sign + units.format(pair.changePct) + '%)';
}

function renderReplacement(result, views, compareRecord, evidence) {
  if (compareRecord) {
    result.append(el('p', '별도 기록 · 본인 직접 타격 기대 피해 (피격 처리 전)'));
    const rows = views.map((view, i) => {
      const title = i === 0 ? '대균열' : '월드보스';
      const metric = view.directHits[i === 0 ? 'rift' : 'worldBoss'];
      const pair = metric.value;
      if (metric.status !== 'ready' || !Number.isFinite(pair?.before) || !Number.isFinite(pair?.after)) {
        const missing = [...new Set((metric.issues || []).map(issue => recordIssues[issue.code]).filter(Boolean))];
        evidence.append(el('p', title + ' · ' + (missing.join(' ') || '같은 조건의 A·B 직접 타격 기록이 필요합니다.')));
        return [title, '근거 대기', '근거 대기', '미산출'];
      }
      const record = context.hitRecords[i === 0 ? 'rift' : 'worldBoss'];
      evidence.append(el('p', [title, metric.window, record.commonConditions, metric.sourceRef].join(' · ')));
      return [title, units.format(pair.before), units.format(pair.after), changeLabel(pair)];
    });
    result.append(table(['콘텐츠', '현재 A 직접 타격', '교체 B 직접 타격', 'A → B 증감률'], rows));
  }
  const swap = views[0].swap;
  if (swap.status === 'ready') {
    const summary = el('details');
    summary.append(el('summary','두 장비의 재합산 능력치'));
    const stats = [
      ['phys_atk','물리 공격력',1,''], ['mag_atk','마법 공격력',1,''],
      ['atk_speed','공격 속도',1,'회/초'], ['crit_chance','치명타 확률',100,'%'],
      ['crit_mult','치명타 피해',100,'%'], ['aspect_out','특성 피해 증가',100,'%'],
      ['boss_dmg','보스 대상 피해',100,'%'], ['elite_dmg','엘리트 대상 피해',100,'%']
    ];
    const values = stats.map(([key, name, factor, unit]) => [name,
      units.format(swap.before.stats[key] * factor) + unit, units.format(swap.after.stats[key] * factor) + unit]);
    summary.append(table(['능력치','현재 A','교체 B'], values));
    result.append(summary);
  }
}

function render(onSubmit = false) {
  const method = fields.method;
  const compareRecord = onSubmit && method.value === 'direct-records';
  const hasRecord = mode === 'character' && fields.comparisonType.value === 'replacement' &&
    context?.heroId === fields.character.value && context?.level === numeric(fields.level.value) &&
    Object.keys(matchedRecords()).length > 0;
  method.replaceChildren(new Option(mode === 'character' ? '평균 DPS · 30초와 120초' : '컷 산정 방식 선택 대기', ''));
  if (hasRecord) method.add(new Option('기록된 직접 타격 구간만 비교', 'direct-records'));
  method.disabled = !hasRecord;
  document.querySelector('#compare').textContent = hasRecord ? '선택한 기록 비교' : '입력 확인';
  const contents = mode === 'character' ? ['rift', 'worldBoss'] : [mode === 'boss' ? 'worldBoss' : 'rift'];
  const views = contents.map(content => getScreen(screenIds[mode], draft(content, compareRecord)));
  const result = document.querySelector('#conversion-result'), evidence = document.querySelector('#evidence-body');
  result.replaceChildren();
  evidence.replaceChildren(el('p', '적용 패치 · r' + release));
  const replacement = mode === 'character' && fields.comparisonType.value === 'replacement';
  if (mode === 'character') effectiveDps(result, evidence, views, !replacement);
  if (replacement) {
    renderReplacement(result, views, compareRecord, evidence);
    if (views[0].swap.status === 'inputRequired') {
      evidence.append(el('p', 'A와 B의 전체 능력치 재구성에 기초 능력치, 나머지 장착 부위와 각 장비의 실제 값이 필요합니다.'));
    }
  }
  const outputs = mode === 'character' ? views.flatMap((view, i) => {
    const content = i === 0 ? '대균열' : '월드보스';
    return [[content + ' 캐릭터 환산값', view.conversion]];
  }) : [[screens[screenIds[mode]], views[0].cut]];
  const reasons = new Set();
  for (const [label, entry] of outputs) {
    if (entry.status !== 'pending' || entry.value !== null) {
      result.append(el('p', label + ' · 결과 단위 확인 중'));
      continue;
    }
    result.append(el('p', label + (mode === 'character' ? ' · 산정 대기' : ' · 검증된 컷 자료 없음')));
    if (entry.pendingDecisions.length) reasons.add('선택 대기 · ' + entry.pendingDecisions.map(id => decisionNames[id]).join(', '));
    entry.evidenceNeeded.forEach(id => reasons.add(evidenceNames[id] || id));
  }
  for (const reason of reasons) evidence.append(el('p', reason));
  if (!onSubmit) return;
  const validation = el('p');
  const allIssues = [...new Map(views.flatMap(view => view.issues).map(issue => [issue.field + '/' + issue.code, issue])).values()];
  if (!allIssues.length) validation.textContent = '입력한 항목의 형식과 범위를 확인했습니다.';
  else validation.textContent = allIssues.map(i => {
    const key = i.field.startsWith('stats.') ? statFields[i.field.slice(6)]?.label : null;
    return (key ? key + ' · ' : '') + (issues[i.code] || '입력을 확인해 주세요.');
  }).join(' ');
  result.prepend(validation);
}
function navigate() {
  const key = location.hash.slice(1);
  if (key === 'conversion-main' && document.querySelector('#mode-heading').dataset.ready) return;
  mode = Object.hasOwn(screenIds, key) ? key : 'rift';
  const title = screens[screenIds[mode]];
  document.title = title + ' | 복셀.GG';
  document.querySelector('#mode-heading').textContent = title;
  document.querySelector('#mode-heading').dataset.ready = 'true';
  for (const link of modeLinks) {
    if (link.hash === '#' + mode) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  fields.method.value = '';
  showInputs();
  render();
}
form.addEventListener('input', event => {
  if (event.target === fields.method || event.target.id === 'context-file') return;
  if (context && (event.target.name?.startsWith('stat-') || [fields.character, fields.level].includes(event.target))) {
    context = null;
    document.querySelector('#context-state').textContent = '현재 스펙이 변경됐습니다. 이 스펙과 일치하는 기록을 다시 불러오세요.';
  }
  showInputs(); render();
});
form.addEventListener('submit', event => { event.preventDefault(); render(true); });
window.addEventListener('hashchange', navigate);
navigate();
