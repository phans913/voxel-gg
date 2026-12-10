(() => {
  'use strict';

  const sections = {
    matchups: { path: '상성', title: '균열 보스 상성', unit: '종' },
    characters: { path: '캐릭터', title: '캐릭터 순위', unit: '명', group: '역할', hint: '캐릭터 이름, 스킬, 장비 검색', intro: '딜러는 본인 실전 DPS로, 보조는 파티 생존율 또는 본인 실전 DPS로 비교하세요.' },
    parties: { path: '파티', title: '무작위 대균열 조합', unit: '개', group: '멤버', hint: '조합 이름, 멤버, 지표 검색', intro: '보스를 만나기 전에 고정할 4인 편성을 찾고 두 조합의 근거를 비교하세요.' },
    slots: { path: '장비', title: '장비 옵션', unit: '개', group: '부위', hint: '장비 부위, 옵션 이름 검색', intro: '장비 부위마다 등장하는 옵션과 적용 조건을 찾아보세요.' }
  };
  const tabs = {
    characters: ['장비', '전용 고유 옵션', '스킬 투자', '스킬·노드 옵션'],
    parties: ['전투 지표', '조합 빌드', '근거'],
    slots: ['가능 옵션', '근거']
  };
  const rankOrder = ['S', 'A', 'B', 'C', 'D'];
  const main = document.getElementById('본문');
  const siteTitle = document.title;
  const live = document.getElementById('알림');
  const fieldNames = {
    condition: '조건', conditions: '조건', content: '콘텐츠', unit: '단위', sample: '표본', samples: '표본',
    sampleSize: '표본 수', sampleCount: '표본 수', n: '표본 수', count: '수량', rank: '랭크', level: '레벨',
    stage: '단계', step: '단계', order: '순서', slot: '슬롯', slots: '슬롯', branch: '분기', skill: '스킬',
    skills: '스킬', reason: '근거', evidence: '근거', status: '측정 상태', scope: '적용 범위', score: '점수',
    tier: '티어', tierNote: '티어 판정', tierPatch: '티어 근거 패치', tierSource: '티어 출처', tierScope: '티어 적용 범위',
    source: '출처', sources: '출처', patch: '패치', patches: '패치', name: '이름', role: '역할', aspect: '특성', summary: '요약',
    note: '비고', notes: '비고', label: '항목', value: '값', runs: '측정 판수', metrics: '측정 지표',
    weapon: '전용 무기', legendaries: '전설 고유 옵션', skillTree: '스킬 투자', skillBar: '장착 슬롯',
    build: '빌드', options: '가능 옵션'
  };
  const knownFields = ['id', 'name', 'tier', 'role', 'patch', 'summary', 'source', 'portrait', 'members',
    'weapon', 'legendaries', 'skillTree', 'skillBar', 'metrics', 'build', 'options'];
  const missing = '기록 없음';
  const array = value => Array.isArray(value) ? value : [];
  const data = {
    matchups: window.SOS_MATCHUPS?.bosses?.map(boss => ({ ...boss, id: boss.name, patch: window.SOS_MATCHUPS.patch })),
    characters: window.SOS_ROSTER?.characters,
    // 최종 추천 결과가 확정되면 이곳에 연결한다. 과거 편성 자료는 검색·상세용 색인에서도 제외한다.
    parties: null,
    slots: window.SOS_GEAR?.slots
  };
  const records = key => array(data[key]);
  const indexed = Object.fromEntries(Object.keys(data).map(key =>
    [key, new Map(records(key).map(record => [String(record.id), record]))]));
  const batty = {portrait:'tiers/r110/portraits/batty.webp'};
  const optionCharacters = new Map((window.VoxelR110Characters || []).map(c => [c.id, c]));
  for (const c of optionCharacters.values()) {
    if (!indexed.characters.has(c.id)) indexed.characters.set(c.id, { ...c, ...(c.id === 'batty' ? batty : {}), optionsOnly: true });
  }

  function node(tag, cls = '', text) {
    const element = document.createElement(tag);
    if (cls) element.className = cls;
    if (text !== undefined) element.textContent = text;
    return element;
  }
  function box(cls, ...children) {
    const element = node('div', cls);
    element.append(...children.filter(Boolean));
    return element;
  }
  function link(cls, label, url) {
    const element = node('a', cls, label);
    element.href = url;
    return element;
  }
  function button(cls, label, action) {
    const element = node('button', cls, label);
    element.type = 'button';
    element.addEventListener('click', action);
    return element;
  }
  function icon(key) {
    const element = node('i', 'ico ico-' + key);
    element.setAttribute('aria-hidden', 'true');
    return element;
  }
  function fillNavigation() {
    document.querySelectorAll('[data-menu]').forEach(menu => {
      const key = menu.dataset.menu;
      if (!Array.isArray(data[key])) return;
      const total = key === 'characters' ? indexed.characters.size : records(key).length;
      const count = node('span', 'menu-count', total);
      count.setAttribute('aria-label', '수록 ' + total + sections[key].unit);
      menu.append(count);
    });
  }
  function showEdition(items) {
    const patches = [...new Set(items.map(item => str(item.patch)).filter(Boolean))];
    document.getElementById('수록패치').textContent = patches.join(' / ');
    document.querySelector('.edition-line').hidden = !patches.length;
  }
  function isCurrent(item) {
    const patches = str(item.patch).match(/\br\d+\b/gi) || [];
    return patches.length > 0 && patches.every(patch => patch.toLowerCase() === 'r108');
  }
  function str(value) {
    if (value === undefined || value === null) return '';
    if (Array.isArray(value)) return value.map(str).filter(Boolean).join(' / ');
    if (typeof value === 'object') return Object.entries(value).filter(([key]) => key !== 'id')
      .map(([key, val]) => [fieldNames[key] || key, str(val)].filter(Boolean).join(' ')).join(' · ');
    return String(value);
  }
  function readRoute() {
    const homeKey = 'characters';
    const hash = location.hash.slice(1);
    const split = hash.indexOf('?');
    const path = split < 0 ? hash : hash.slice(0, split);
    const parts = path.split('/').map(part => {
      try { return decodeURIComponent(part); } catch { return part; }
    });
    const key = path ? Object.keys(sections).find(k => sections[k].path === parts[0] || k === parts[0] || (k==='parties' && parts[0]==='조합')) : homeKey;
    if (!key) {
      const home = url(homeKey);
      try { history.replaceState(history.state, '', home); } catch { location.replace(home); }
      return { key: homeKey, id: '', query: new URLSearchParams() };
    }
    if (key === 'parties' && !window.VoxelR110Directory && !records(key).length) {
      if (parts[1] || split >= 0) {
        const home = url(key);
        try { history.replaceState(history.state, '', home); } catch { location.replace(home); }
      }
      return { key, id: '', query: new URLSearchParams() };
    }
    if(key==='parties' && (!parts[1] || (parts[0]!=='파티' && !parts[1].includes('+'))) && window.VoxelR110Directory){
      const query=new URLSearchParams(split<0?'':hash.slice(split+1));query.set('역할','파티');
      history.replaceState(history.state,'',url('characters','',query));
      return {key:'characters',id:'',query};
    }
    return { key, id: key === 'matchups' ? '' : parts[1] || '',
      query: new URLSearchParams(split < 0 ? '' : hash.slice(split + 1)) };
  }
  let route = readRoute();
  let listPosition = null;
  let archiveOpen = false;
  function url(key, id = '', params = new URLSearchParams()) {
    const query = params.toString();
    return '#' + sections[key].path + (id ? '/' + encodeURIComponent(id) : '') + (query ? '?' + query : '');
  }
  function listParams() {
    const params = new URLSearchParams(route.query);
    params.delete('탭');
    params.delete('보기');
    params.delete('buildId');
    params.delete('세부검색');
    params.delete('세부분류');
    return params;
  }
  function detailUrl(key, id) {
    return url(key, id, key === route.key ? listParams() : new URLSearchParams());
  }
  function replaceList(params) {
    const target = url(route.key, '', params);
    try { history.replaceState(history.state, '', target); } catch { location.replace(target); }
    route = { key: route.key, id: '', query: params };
  }
  function tier(record) { return str(record.tier).trim() || '미판정'; }
  function rankClass(rank) {
    return /^[SABCD][+−-]?$/.test(rank) ? 'rank-' + rank[0] : 'rank-other';
  }
  function rankList(items) {
    const recorded = new Set([...rankOrder, ...items.map(tier)]);
    const ordered = rankOrder.flatMap(rank => [rank + '+', rank, rank + '-', rank + '−']);
    return [...ordered.filter(rank => recorded.has(rank)), ...[...recorded].filter(rank => !ordered.includes(rank))];
  }
  function badge(value) { return node('span', 'patch', str(value) || '패치 미기재'); }
  function sourceText(item) { return str(item.source) || '출처 미기재'; }
  function memberName(id) { return indexed.characters.get(String(id))?.name || String(id); }
  function partiesSelected() {
    return [...new Set(route.query.getAll('비교'))].filter(id => indexed.parties.has(id)).slice(0, 2);
  }
  function avatar(record, small = false) {
    const tile = node('span', 'avatar' + (small ? ' small' : ''));
    tile.setAttribute('aria-hidden', 'true');
    const name = str(record.name);
    tile.dataset.shade = String(Array.from(name).reduce((n, c) => n + c.codePointAt(0), 0) % 5);
    const monogram = node('span', 'monogram', Array.from(name)[0] || '?');
    tile.append(monogram);
    const path = str(record.portrait).replaceAll('\\', '/');
    if (path && !/^(?:[a-z][a-z\d+.-]*:|\/)/i.test(path) && !path.split('/').includes('..')) {
      const image = node('img');
      image.alt = '';
      image.loading = 'lazy';
      image.addEventListener('load', () => monogram.remove(), { once: true });
      image.addEventListener('error', () => image.remove(), { once: true });
      image.src = './' + path;
      tile.append(image);
    }
    return tile;
  }
  function banner(title, summary, detail = false) {
    const hero = node('header', 'hero' + (detail ? ' hero-detail' : ''));
    const inner = box('wrap hero-inner');
    const copy = box('hero-copy');
    if (detail) {
      const params = listParams();
      if (route.key === 'characters' && !params.has('역할') && indexed.characters.get(route.id)?.role === '보조') params.set('역할', '보조');
      copy.append(link('back-link', sections[route.key].title + ' 목록', url(route.key, '', params)));
    }
    else if (Array.isArray(data[route.key])) {
      const items = records(route.key);
      const versions = [...new Set(items.map(item => str(item.patch)).filter(Boolean))];
      const meta = box('hero-meta');
      if (versions.length) meta.append(node('span', 'hero-patch', '수록 패치 ' + versions.join(' / ')));
      meta.append(node('span', 'hero-inventory', '수록 ' + items.length + sections[route.key].unit));
      copy.append(meta);
    }
    const heading = node('h1', '', title);
    heading.tabIndex = -1;
    copy.append(heading);
    if (summary) copy.append(node('p', '', summary));
    inner.append(copy);
    hero.append(inner);
    return hero;
  }
  function empty(title, description, action) {
    const result = box('empty-state', node('strong', '', title), node('p', '', description));
    if (action) result.append(action);
    return result;
  }
  function searchFold(value) { return String(value).normalize('NFKC').toLocaleLowerCase('ko').replace(/\s+/g, ''); }
  const searchIndex = new WeakMap();
  function searchable(record) {
    if (!searchIndex.has(record)) {
      const terms = indexed.characters.get(String(record.id)) === record
        ? [record.name, roleName(record.role), record.aspect, str(record.guide),
          ...array(record.weapon).filter(entry => str(entry.label).startsWith('전용 효과 · ')).map(entry => str(entry.value))]
        : Object.entries(record).filter(([key]) => !['id', 'portrait', 'members'].includes(key)).map(([,v]) => str(v));
      terms.push(...array(record.members).map(memberName));
      searchIndex.set(record, searchFold(terms.join(' ')));
    }
    return searchIndex.get(record);
  }
  function groupValues(record) {
    if (route.key === 'parties') return array(record.members).map(memberName);
    if (route.key === 'slots') return [str(record.name)];
    return [];
  }
  function filterBar(items) {
    const controls = box('controls');
    const searchLabel = node('label', 'search-box');
    searchLabel.append(icon('search'), node('span', 'sr-only', sections[route.key].hint));
    const search = node('input');
    search.type = 'search';
    search.placeholder = sections[route.key].hint;
    search.value = route.query.get('검색') || '';
    search.autocomplete = 'off';
    searchLabel.append(search);
    controls.append(searchLabel);
    function change(key, value) {
      const params = listParams();
      if (value) params.set(key, value); else params.delete(key);
      replaceList(params);
      refreshList();
    }
    search.addEventListener('input', () => change('검색', search.value));
    function addSelect(label, values) {
      if (!label) return;
      const options = [...new Set(values.filter(Boolean))];
      const selected = route.query.get(label) || '';
      if (!options.length && !selected) return;
      if (selected && !options.includes(selected)) options.push(selected);
      const wrap = node('label', 'select-box');
      wrap.append(node('span', 'sr-only', label + ' 필터'));
      const select = node('select');
      select.append(new Option(label + ' 전체', ''));
      options.forEach(value => select.append(new Option(value, value)));
      select.value = selected;
      select.addEventListener('change', () => change(label, select.value));
      wrap.append(select);
      controls.append(wrap);
    }
    addSelect(sections[route.key].group, items.flatMap(groupValues));
    if (route.key === 'parties' && items.some(isCurrent)) {
      const grades = new Set(items.map(tier));
      addSelect('등급', rankList(items).filter(rank => grades.has(rank)));
    }
    addSelect('패치', items.map(i => str(i.patch)));
    return controls;
  }
  function filtered(items) {
    const terms = (route.query.get('검색') || '').trim().split(/\s+/).filter(Boolean).map(searchFold);
    const patch = route.query.get('패치');
    const group = route.query.get(sections[route.key].group);
    const grade = route.key === 'parties' && route.query.get('등급');
    return items.filter(item => terms.every(term => searchable(item).includes(term))
      && (!patch || str(item.patch) === patch) && (!group || groupValues(item).includes(group)) && (!grade || tier(item) === grade));
  }
  function partyMembers(item, interactive) {
    const list = node('ol', interactive ? 'members member-links' : 'members compact');
    list.setAttribute('aria-label', '파티 슬롯 순서');
    for (const id of array(item.members)) {
      const character = indexed.characters.get(String(id));
      const person = character || {name: memberName(id)};
      const slot = node('li');
      const card = interactive && character ? link('person', '', detailUrl('characters', id)) : node('span', 'person');
      card.append(avatar(person, true), node('span', '', person.name));
      slot.append(card);
      list.append(slot);
    }
    return list;
  }
  function compareButton(item) {
    const id = String(item.id), selected = partiesSelected(), chosen = selected.includes(id);
    const control = button('compare-toggle', chosen ? '비교 선택됨' : '비교 선택', () => {
      const params = listParams();
      params.delete('비교');
      const next = chosen ? selected.filter(key => key !== id) : [...selected, id];
      next.slice(0, 2).forEach(key => params.append('비교', key));
      replaceList(params);
      refreshList();
      document.getElementById('비교-' + id)?.focus({ preventScroll: true });
      live.textContent = item.name + (chosen ? ' 비교 해제' : ' 비교 선택') + ', ' + next.length + '개 선택';
    });
    control.id = '비교-' + id;
    control.disabled = !chosen && selected.length >= 2;
    control.setAttribute('aria-pressed', String(chosen));
    control.setAttribute('aria-label', item.name + ' ' + control.textContent);
    return control;
  }
  function tierMark(item) {
    const rank = tier(item);
    return node('span', 'tier-chip ' + rankClass(rank), rank);
  }
  const metricNames = { dealer: '5단 개인 DPS', support:'지정 딜증 세팅', sustain:'지정 유지 세팅', practicalDps: '본인 실전 DPS', partyUptime: '파티 생존율' };
  const sortNames = { dealer: '개인 DPS순', support:'동행 딜러 딜증률순', sustain:'4인 생존율순', practicalDps: '본인 실전 DPS순', partyUptime: '파티 생존율순' };
  const roleName = role => role === '공격' ? '딜러' : role;
  const numberText = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 6 });
  const dpsText = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
  const rateText = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
  function formatDps(value) {
    return Number.isFinite(value) ? dpsText.format(value) : '자료 없음';
  }
  function percentOf(count, total) {
    return Number(total) > 0 ? rateText.format(100 * Number(count) / Number(total)) + '%' : '미측정';
  }
  // 과거 조합 기록은 수치와 설명이 한 문자열에 들어 있어 표시할 때만 표본 수를 걷어낸다.
  function measurementText(value) {
    return str(value)
      .replace(/(-?\d[\d,]*(?:\.\d+)?)\s*피해\/(?:전투)?초/g, (_, amount) => formatDps(Number(amount.replaceAll(',', ''))))
      .replace(/(-?\d[\d,]*(?:\.\d+)?)(?=\s+DPS\b)/gi, (_, amount) => formatDps(Number(amount.replaceAll(',', ''))))
      .replace(/\d+\/\d+판\s*\(([\d.]+%)\)/g, '$1')
      .replace(/(\d+)\/(\d+)(?:판|회)/g, (_, count, total) => percentOf(count, total))
      .replace(/\s*·\s*본 측정 [\d,]+판/g, '')
      .replace(/실전 표본 0판/g, '실전 미측정')
      .replace(/(?:\s*·\s*)?(?:유효\s+|실전\s+)?표본\s*[\d,]+\s*(?:판|건)[.]?/g, '')
      .replace(/성공·실패 포함 \d+판(?:의)?/g, '성공·실패 포함')
      .replace(/성공 \d+판의 실제 클리어 시간/g, '성공 시 실제 클리어 시간')
      .replace(/같은 보스·시드 (\d+)쌍 중 현재 조합만 성공 (\d+)판, 교체 조합만 성공 (\d+)판/g,
        (_, total, current, other) => '같은 보스·시드에서 단독 성공 비율은 현재 조합 ' + percentOf(current, total) + ', 교체 조합 ' + percentOf(other, total))
      .trim();
  }
  function metricReading(item, key) {
    if (item.r110 && item.r110[key]) return item.r110[key];
    const reading = item.performance?.[key];
    if (!reading || !Number.isFinite(reading.value)) {
      return { reason: '이 패치의 실측값 없음' };
    }
    if (!reading.patch || reading.patch !== item.patch) return { reason: '같은 패치의 기록 없음' };
    if (!Number.isInteger(reading.samples) || reading.samples < 1) return { reason: '유효한 측정 기록 없음' };
    if (!reading.unit || !reading.basis) return { reason: '단위 또는 측정 근거 미기재' };
    if (/추정치|추정값|모의 전투|이론값/.test(str(reading.label) + ' ' + str(reading.basis))) return { reason: '실측 근거 미확인' };
    return reading;
  }
  function rankCharacters(cohort, key) {
    const rows = cohort.map(item => ({ item, reading: metricReading(item, key), rank: null, tied: false }));
    rows.sort((a, b) => a.item.name.localeCompare(b.item.name, 'ko'));
    const supplied = rows.filter(row => Number.isFinite(row.reading.value));
    if (!supplied.length) return { rows, reason: '이 역할에 비교할 측정값이 없습니다.' };
    const series = new Set(supplied.map(({ reading }) => JSON.stringify([reading.patch, reading.unit, reading.protocol, reading.basis])));
    if (series.size > 1) return { rows, reason: '측정 조건 또는 단위가 서로 달라 순위를 매길 수 없습니다.' };
    rows.sort((a, b) => {
      if (!Number.isFinite(a.reading.value)) return Number.isFinite(b.reading.value) ? 1 : 0;
      if (!Number.isFinite(b.reading.value)) return -1;
      return b.reading.value - a.reading.value;
    });
    rows.forEach((row, index) => {
      if (!Number.isFinite(row.reading.value)) return;
      const previous = rows[index - 1];
      if (previous && row.reading.value === previous.reading.value) {
        row.rank = previous.rank;
        row.tied = previous.tied = true;
      } else row.rank = index + 1;
    });
    return { rows, reason: '' };
  }
  function performanceCell(item, key) {
    const reading = metricReading(item, key);
    const cell = box('performance-stat');
    cell.append(node('span', 'stat-label', metricNames[key]));
    if (!Number.isFinite(reading.value)) {
      cell.classList.add('no-reading');
      cell.append(node('span', 'stat-number', '미측정'));
      const reason = node('small', 'stat-basis', reading.reason);
      cell.append(reason);
    } else {
      const value = ['partyUptime','support','sustain'].includes(key) ? (key==='support' && reading.value>0 ? '+' : '') + rateText.format(reading.value) + '%' : formatDps(reading.value);
      cell.append(node('strong', 'stat-number', value));
      if(item.r110 && key!=='dealer') cell.append(node('span','tier-chip rank-'+reading.grade,reading.grade));
    }
    return cell;
  }
  function characterBrowser(search, searchLabel) {
  const panel = node('aside', 'character-browser');
  panel.setAttribute('aria-label', '캐릭터 찾기');
  const filters = box('browser-filters');
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', '초상화 목록 역할');
  const grid = node('nav', 'portrait-grid');
  grid.setAttribute('aria-label', '캐릭터 상세');
  const count = node('span', 'browser-count');
  count.setAttribute('role', 'status');
  const heading = box('browser-title', node('h2', '', '캐릭터 찾기'), count);
  const choices = ['전체', '공격', '보조'];
  let selected = choices.includes(route.query.get('목록역할')) ? route.query.get('목록역할') : '전체';
  function refresh(results) {
    const matches = results.filter(c => selected === '전체' || selected === c.role);
    matches.sort((a,b) => a.name.localeCompare(b.name,'ko'));
    count.textContent = matches.length + '명';
    grid.replaceChildren();
    for (const c of matches) {
      const open = link('portrait-choice', '', detailUrl('characters', c.id));
      open.dataset.recordId = c.id;
      open.dataset.origin = 'portrait-grid';
      open.append(avatar(c), node('span', '', c.name));
      grid.append(open);
    }
    if (!matches.length) grid.append(node('p', 'portrait-empty', '검색 결과가 없습니다.'));
    for (const choice of filters.children) choice.setAttribute('aria-pressed', String(choice.value === selected));
  }
  for (const value of choices) {
    const choice = node('button', '', value === '전체' ? value : roleName(value));
    choice.type = 'button';
    choice.value = value;
    choice.addEventListener('click', () => {
      selected = value;
      const params = listParams();
      if (value === '전체') params.delete('목록역할'); else params.set('목록역할', value);
      replaceList(params);
      // Update links in both panes so returning from a detail preserves this filter.
      search.dispatchEvent(new Event('input'));
    });
    filters.append(choice);
  }
  panel.append(heading, searchLabel, filters, grid);
  return { panel, refresh };
}
  function compareRankRows(a, b, metric, ascending, secondary) {
  function compareValue(left, right, up) {
    const hasLeft = Number.isFinite(left), hasRight = Number.isFinite(right);
    if (hasLeft !== hasRight) return hasLeft ? -1 : 1;
    if (!hasLeft || left === right) return 0;
    return (left < right ? -1 : 1) * (up ? 1 : -1);
  }
  function exactScore(left,right) {
    const [ln,ld=1n]=left.split('/').map(BigInt), [rn,rd=1n]=right.split('/').map(BigInt);
    const diff=ln*rd-rn*ld;
    return diff>0n?1:diff<0n?-1:0;
  }
  function byKey(key,up){
    if(key==='score' && a.scoreExact && b.scoreExact)return exactScore(a.scoreExact,b.scoreExact)*(up?1:-1);
    const value=row=>key==='dps' && Number.isFinite(row.values.dps)?Math.round(row.values.dps*1e6):row.values[key];
    return compareValue(value(a),value(b),up);
  }
  const primary = byKey(metric,ascending);
  if (primary) return primary;
  for (const rule of secondary) {
    if (rule.key === metric) continue;
    const comparison = byKey(rule.key,rule.ascending);
    if (comparison) return comparison;
  }
  const aid=a.caseId||a.id,bid=b.caseId||b.id;
  return aid < bid ? -1 : aid > bid ? 1 : 0;
}
function partyMemberLinks(members, href, roster, origin) {
  const list = link('rank-party-members','',href);
  list.dataset.recordId=members.slice().sort().join('+');
  list.dataset.origin=origin;
  list.setAttribute('aria-label',members.map(id=>roster.get(id).name).join(', ')+' 파티 상세');
  for (const id of members) {
    const hero = roster.get(id);
    const anchor = node('span','rank-party-member');
    anchor.append(avatar(hero,true),node('span','',hero.name));
    list.append(anchor);
  }
  return list;
}
function rankingDirectory(bundle, heroes, parties = false) {
  const roster = new Map(heroes.map(hero => [hero.id, hero]));
  const params = listParams();
  const requestedRole = params.get('역할');
  const role = parties ? '파티' : ({'공격':'딜러','딜러':'딜러','보조':'보조'})[requestedRole] || '전체';
  const floor=window.VoxelFloor150;
  const previousSort=params.get('정렬');
  const oldKeys=['dealer','support','practicalDps','개인DPS','실전딜순',...bundle.characterMetrics.flatMap(m=>[m.key,m.label])];
  const archived=params.get('기준')==='이전'||(!params.has('기준') && oldKeys.includes(previousSort));
  const currentFloor=Boolean(floor && !parties && !archived);
  if(floor && archived)params.set('기준','이전');
  const memoryKey=name=>name==='파티'?'파티':(currentFloor?'150/':'이전/')+name;
  bundle.sortMemory??={};
  const pathFor = (patch = {}) => {
    const next = new URLSearchParams(params);
    for (const [key,value] of Object.entries(patch)) {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    }
    return url('characters','',next);
  };
  const content = box('wrap content character-layout');
  const search = node('input');
  search.type='search';
  search.value=params.get('검색') || '';
  search.placeholder='캐릭터 이름, 스킬, 장비 검색';
  const label = node('label','search-box');
  label.append(icon('search'),node('span','sr-only',search.placeholder),search);
  const explorer=characterBrowser(search,label);
  const portraitCount=explorer.panel.querySelector('.browser-count');
  portraitCount.removeAttribute('role');
  if(parties)portraitCount.remove();
  const right=box('character-ranks');
  const tabs=node('nav','role-filters rank-tabs');
  tabs.setAttribute('aria-label','순위 목록');
  const heading=banner('캐릭터 순위','');
  const patchBadge=heading.querySelector('.hero-patch') || node('span','hero-patch');
  patchBadge.textContent='수록 패치 r110';
  if(!patchBadge.parentNode)heading.querySelector('.hero-meta').prepend(patchBadge);
  heading.querySelector('.hero-inventory').textContent='수록 '+heroes.length+'명';
  showEdition(heroes);
  main.append(heading,content);
  const tabLinks = [];
  for (const name of ['전체','딜러','보조','파티']) {
    const nextRole = name==='전체' ? null : name==='딜러' ? '공격' : name;
    const query = {'역할':nextRole,'페이지':null};
    if (name!==role) Object.assign(query,bundle.sortMemory[memoryKey(name)]||{'정렬':null,'방향':null});
    const tab=link('role-choice',name,pathFor(query));
    if (name===role) tab.setAttribute('aria-current','page');
    tabLinks.push([tab,query]);
    tabs.append(tab);
  }
  const patch=node('select');
  patch.setAttribute('aria-label','수록 패치');
  patch.add(new Option('r110','r110')); patch.add(new Option('r108','r108'));
  patch.addEventListener('change',()=>{
    const archivedRole=parties?'파티':role==='보조'?'보조':'공격';
    location.hash=pathFor({'패치':patch.value,'역할':archivedRole,'정렬':null,'방향':null,'페이지':null});
  });
  const patchLabel=node('label','select-box ranked-select');
  patchLabel.append(node('span','','패치'),patch);
  const filters=box('controls performance-controls directory-filters',tabs,patchLabel);
  if(floor && !parties){
    const periods=node('nav','detail-tabs');periods.setAttribute('aria-label','측정 조건');
    for(const [period,label] of [['150','150단 3인'],['이전','이전 5·100단']]){
      const a=link('detail-tab',label,pathFor({'기준':period,'정렬':null,'방향':null,'페이지':null}));
      if((period==='150')===currentFloor)a.setAttribute('aria-current','page');
      periods.append(a);
      tabLinks.push([a,{'기준':period,'정렬':null,'방향':null,'페이지':null}]);
    }
    filters.append(periods);
  }
  const results=node('section','results rank-results');
  const metrics=currentFloor?Object.entries(floor.labels).map(([key,label])=>({key,label,decimals:key==='sustain120Pct'?2:0,unit:key==='sustain120Pct'?'%':''})):
    parties ? bundle.partyMetrics : bundle.characterMetrics;
  const available=metrics.filter(m=>!(m.supportOnly && role==='딜러'));
  const aliases={dealer:'dps',support:'amp',practicalDps:'dps','개인DPS':'dps','실전딜순':'dps'};
  const requested=params.get('정렬');
  const active=available.find(m=>m.key===(aliases[requested]||requested)||m.label===requested) || available[0];
  const lowFirst=m=>['time','remaining'].includes(m.key);
  const rawDirection=params.get('방향');
  const ascending=rawDirection?['오름차순','오름'].includes(rawDirection):lowFirst(active);
  bundle.sortMemory[memoryKey(role)]={'정렬':active.key,'방향':ascending?'오름차순':'내림차순'};
  if(requested && !available.some(m=>m.key===requested||m.label===requested)){
    params.set('정렬',active.key);replaceList(params);
  }
  const metricTabs=node('div','rank-metric-tabs');
  metricTabs.setAttribute('role','group');
  metricTabs.setAttribute('aria-label','정렬 기준');
  const direction=node('select');direction.setAttribute('aria-label','정렬 기준과 방향');
  function setOrder(key,up,focus){
    params.set('정렬',key);params.set('방향',up?'오름차순':'내림차순');params.delete('페이지');
    replaceList(params);render();main.querySelector(focus)?.focus({preventScroll:true});
  }
  for(const item of metrics){
    const up=item===active?!ascending:lowFirst(item);
    const toggle=button('detail-tab',item.label+(item===active?(ascending?' ↑':' ↓'):''),()=>setOrder(item.key,up,'[data-metric="'+item.key+'"]'));
    toggle.dataset.metric=item.key;toggle.setAttribute('aria-pressed',String(item===active));
    toggle.disabled=!available.includes(item);
    if(toggle.disabled)toggle.title='보조 세팅에서 제공';
    metricTabs.append(toggle);
    for(const directionUp of [lowFirst(item),!lowFirst(item)]){
      const label=item.key==='performance'?(directionUp?'낮은 성과부터':'좋은 성과부터'):(directionUp?'오름차순':'내림차순');
      const option=new Option(item.label+' '+label,item.key+':'+Number(directionUp),false,item===active && directionUp===ascending);
      option.disabled=toggle.disabled;direction.add(option);
    }
  }
  direction.addEventListener('change',()=>{
    const [key,up]=direction.value.split(':');setOrder(key,up==='1','.rank-direction select');
  });
  const chooser=node('label','select-box ranked-select rank-direction');
  chooser.append(node('span','','정렬'),direction);
  const basis=node('details','measurement-conditions rank-basis');
  basis.append(node('summary','','비교 기준'),node('p','',parties?'100단 중립 보스 · 300초. 클리어를 우선하고, 성공은 짧은 시간, 실패는 낮은 잔여 체력, 이어 높은 생존율과 파티 DPS 순입니다. 제한시간에 가까운 편성은 클리어 판정이 달라질 수 있습니다.':
    '상위 100편성 출전과 역할별 지표를 합산합니다. 딜러는 출전 65점·5단 단독 DPS 35점, 보조는 출전 50점·지정 딜증 30점·지정 유지력 20점입니다. 유지력은 120초간 네 명의 사망을 포함한 잔존 체력 비율을 36개 조건에서 평균한 값입니다.'));
  right.append(results,currentFloor?floor.scope():basis);
  const portraitGrid=explorer.panel.querySelector('.portrait-grid');
  const drawer=button('clear-link portrait-toggle','',()=>{
    explorer.panel.classList.toggle('portraits-folded');
    history.replaceState({...history.state,voxelPortraitsFolded:explorer.panel.classList.contains('portraits-folded')},'');
    updateDrawer();
  });
  function updateDrawer(){
    const open=!explorer.panel.classList.contains('portraits-folded');
    drawer.textContent=open?'초상화 접기':'초상화 '+portraitGrid.querySelectorAll('a').length+'명 보기';
    drawer.setAttribute('aria-expanded',String(open));
  }
  results.tabIndex=-1;
  const skip=button('clear-link portrait-skip','결과로 이동',()=>{results.focus();results.scrollIntoView({block:'start'});});
  explorer.panel.classList.toggle('portraits-folded',history.state?.voxelPortraitsFolded??parties);
  explorer.panel.insertBefore(box('portrait-actions',drawer,skip),portraitGrid);
  content.classList.add('directory-layout');
  content.append(filters,explorer.panel,right);
  const number = (v,precision=0) => v.toLocaleString('ko-KR',{maximumFractionDigits:precision});
  function display(row,m) {
    const v=row.values[m.key];
    if (!Number.isFinite(v)) return currentFloor?(row.fixed?'고정 동료':'보류'):'—';
    if(m.key==='score')return row.scoreDisplay+'점';
    if(m.key==='performance')return {clear:'클리어',timeout:'시간초과',wipe:'전멸'}[row.outcome];
    return (m.signed && v>0?'+':'')+number(v,m.decimals || 0)+(m.unit || '');
  }
  function update() {
    const terms=search.value.trim().split(/\s+/).filter(Boolean).map(searchFold);
    const match=text=>terms.every(term=>text.includes(term));
    const termsById=new Map(heroes.map(hero=>[hero.id,searchable(hero)+' '+searchFold(indexed.characters.get(hero.id)?.name||'')+' '+searchFold(bundle.characters.find(r=>r.id===hero.id).details.map(o=>o.name).join(' '))]));
    const found=heroes.filter(hero=>match(termsById.get(hero.id)));
    const portraits=parties && terms.length
      ? heroes.filter(hero=>terms.some(term=>termsById.get(hero.id).includes(term)))
      : found;
    explorer.refresh(portraits);
    updateDrawer();
    const ids=new Set(found.map(hero=>hero.id));
    const source=parties?bundle.parties:bundle.characters;
    let rows=source.filter(row=>{
      if (parties) return terms.every(term=>row.members.some(id=>termsById.get(id).includes(term)));
      return ids.has(row.id) && (role==='전체' || role===roleName(roster.get(row.id).role));
    });
    if(currentFloor)rows=rows.map(row=>{
      const hero=floor.roster[row.id],buildId=hero.representatives?.[active.key]||hero.first;
      return {id:row.id,buildId,fixed:hero.fixed,values:hero.builds?.[buildId]||{}};
    });
    rows.sort((a,b)=>compareRankRows(a,b,active.key,ascending,active.secondary || []));
    const unit=parties?'편성':'명';
    const head=box('results-head',box('results-title',node('h2','',parties?'100단 파티':(currentFloor?'150단 3인 · ':floor?'이전 5·100단 · ':'')+role+' 캐릭터'),node('span','result-count',rows.length.toLocaleString('ko-KR')+unit)),chooser);
    results.replaceChildren(head,metricTabs);
    if(currentFloor)results.append(node('p','scope-note','중간 스펙 보스 · 계산기 추정 · '+active.label+' 기준 대표 빌드 · 12시드 평균. 피나·루나는 고정 동료입니다.'));
    if(!rows.length){
      results.append(node('p','missing-entry','검색 결과가 없습니다.'),button('clear-link','검색 지우기',()=>{search.value='';search.dispatchEvent(new Event('input'));search.focus();}));
      live.textContent='검색 결과가 없습니다.';
      return;
    }
    const pageSize=50, pageCount=Math.ceil(rows.length/pageSize);
    const rawPage=Number(params.get('페이지'));
    const page=Number.isSafeInteger(rawPage)?Math.min(Math.max(1,rawPage),pageCount):1;
    const table=node('table','performance-table rank-directory-table');
    const displayMetrics=available.filter(m=>m.visible!==false || m===active);
    const first=table.createTHead().insertRow();
    for(const title of [parties?'참여 캐릭터':'캐릭터',...displayMetrics.map(m=>m.label)]){
      const th=node('th','',title);th.scope='col';
      if(title===active.label)th.setAttribute('aria-sort',ascending?'ascending':'descending');
      first.append(th);
    }
    const tbody=table.createTBody();
    for(const row of rows.slice((page-1)*pageSize,page*pageSize)){
      const tr=tbody.insertRow();
      const th=node('th');th.scope='row';
      if(parties){
        th.append(partyMemberLinks(row.members,url('parties',row.id,params),roster,'party-'+row.id));
      }else{
        const hero=roster.get(row.id),go=link('character-link','',detailUrl('characters',row.id));
        if(currentFloor){
          const query=new URLSearchParams(params);query.set('탭','150단 빌드');
          if(row.buildId)query.set('buildId',row.buildId);
          go.href=url('characters',row.id,query);
        }else if(floor && archived){
          const query=new URLSearchParams(params);query.set('탭','장비');
          go.href=url('characters',row.id,query);
        }
        go.dataset.recordId=row.id;go.dataset.origin='ranking-table';
        go.append(avatar(hero,true),box('hero-result-name',node('strong','',hero.name),node('small','',roleName(hero.role))));th.append(go);
      }
      tr.append(th);
      for(const m of displayMetrics){
        const cell=tr.insertCell();
        const stat=box('performance-stat',node('span','stat-label',m.label),node('strong','stat-number',display(row,m)));
        const grade=row.grades?.[m.key];
        if(!Number.isFinite(row.values[m.key]))stat.title=currentFloor?(row.fixed?'중복 편성 제한':'일부 효과 미반영'):m.key==='time'?'미클리어':m.supportOnly?'보조 세팅에서 제공':'자료 없음';
        if(grade)stat.append(node('span','tier-chip '+rankClass(grade),grade));
        cell.append(stat);
        if(m.key==='sustain' && row.grades?.legacySustain)cell.append(node('small','stat-basis','지정 유지 세팅 '+row.grades.legacySustain+' · 기존 4인 생존율 '+number(row.values.legacySurvival,2)+'%'));
      }
    }
    results.append(table);
    if(pageCount>1){
      const nav=node('nav','patch-links rank-pagination');nav.setAttribute('aria-label','목록 페이지');
      if(page>1) nav.append(link('clear-link','이전',pathFor({'페이지':page-1})));
      nav.append(node('span','',number(page)+' / '+number(pageCount)));
      if(page<pageCount)nav.append(link('clear-link','다음',pathFor({'페이지':page+1})));
      results.append(nav);
    }
    live.textContent=rows.length.toLocaleString('ko-KR')+unit+' · '+active.label+' '+(ascending?'오름차순':'내림차순');
  }
  search.addEventListener('input',()=>{
    const current=listParams();
    for(const key of ['검색','목록역할']){
      const value=key==='검색'?search.value:current.get(key);
      if(value)params.set(key,value);else params.delete(key);
    }
    params.delete('페이지');replaceList(params);
    for(const [el,query] of tabLinks)el.href=pathFor(query);
    update();
  });
  update();
}
function r110OptionSkill(o) {
  const label=node('span','option-skill');
  if(o.skillId && /^[a-z0-9_]+$/.test(o.skillId)){
    const image=node('span','r110-art art-'+o.skillId);
    image.setAttribute('aria-hidden','true');
    label.append(image);
  }
  label.append(node('span','',o.skillName?'대상 스킬 · '+o.skillName:''));
  return label;
}
function r110HeroOptions(row,weaponOnly=false) {
  const section=node('section','entry-section');
  const rank=o=>o.recommendationRank??o.dpsOnlyRank??Infinity;
  const options=row.details.filter(o=>o.kind==='additional').sort((a,b)=>rank(a)-rank(b)||a.sourceOrder-b.sourceOrder);
  const whole=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:0});
  const change=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:0,signDisplay:'exceptZero'});
  const pct=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2});
  const signedPct=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2,signDisplay:'exceptZero'});
  function optionRow(o,counts) {
    const card=node('article','rank-option');
    const title=node('h3','',o.name);
    if(counts){
      const grade=o.grade??o.dpsOnlyGrade;
      if(grade){
        const group=o.dpsOnlyGrade?'DPS 참고':'추천';
        if(o.dpsOnlyGrade)title.append(node('small','scope-note',' DPS 참고 '));
        const badge=node('span','tier-chip '+rankClass(grade),grade);
        badge.setAttribute('aria-label',group+' 등급 '+grade);title.append(badge);
      }else title.append(node('small','scope-note',' 무등급'));
    }
    card.append(title);
    if(counts){
      card.dataset.engraving=o.id;
      const sample=row.values.appearances?'사용 '+o.uses+'회 / 출전 '+row.values.appearances+'회 · '+pct.format(o.frequency*100)+'%':'출전 표본 없음';
      card.append(node('p','scope-note',sample+' · 전체 100파티 중 '+pct.format(o.top100PartyRate*100)+'%'));
      if(row.role==='보조'){
        const pctGain=o.allyDpsComparison.gainPct;
        if(Number.isFinite(pctGain))card.append(node('strong','stat-number','동료 3인 딜증 '+signedPct.format(pctGain)+'%'));
        else card.append(node('p','scope-note','딜증 보류'+(o.gradeBasis==='usageAlone'?' · 사용률로 등급 확정':'')));
      }else{
        const d=o.dpsComparison;
        if(Number.isFinite(d.gainDps))card.append(node('strong','stat-number','개인 DPS '+change.format(d.gainDps)+(d.gainPct===null?' · 변화율 계산 불가':' ('+signedPct.format(d.gainPct)+'%)')));
        else card.append(node('p','scope-note','개인 DPS 미산출'));
      }
    }
    const description=node('details','measurement-conditions');
    description.append(node('summary','','장착 전후 DPS · 효과와 근거 편성'),r110OptionSkill(o),node('p','',o.description));
    if(counts){
      const d=o.dpsComparison,amount=n=>Number.isFinite(n)?whole.format(n):'미산출';
      if(o.allyDpsComparison){
        const ally=o.allyDpsComparison;
        if(Number.isFinite(ally.gainDps))description.append(node('p','','동료 3인 DPS 증감 '+change.format(ally.gainDps)));
        if(ally.effectNote)description.append(node('p','',ally.effectNote));
        if(ally.pairs.length){
          const table=node('table','comparison');
          const header=table.createTHead().insertRow();
          for(const label of ['시드','무각인 동료 DPS','장착 동료 DPS']){
            const th=node('th','',label);th.scope='col';header.append(th);
          }
          const body=table.createTBody();
          for(const [seed,before,after] of ally.pairs){
            const tr=body.insertRow();
            for(const value of [String(seed),amount(before),amount(after)])tr.insertCell().textContent=value;
          }
          description.append(table);
        }
      }else description.append(node('p','','무각인 개인 DPS '+amount(d.withoutDps)+' → 장착 개인 DPS '+amount(d.withDps)));
    }
    if(o.evidence?.length){
      const list=node('ul');
      const roster=new Map(window.VoxelPatchRankings.map(c=>[c.id,c.name]));
      for(const id of o.evidence){
        const li=node('li');
        const a=link('clear-link',id.split('+').map(h=>roster.get(h)).join(' · '),url('parties',id));
        a.dataset.origin='engraving-'+o.id;a.dataset.recordId=id;li.append(a);
        list.append(li);
      }
      description.append(list);
    }
    if(counts)card.append(description);
    else card.append(r110OptionSkill(o),node('p','',o.description));
    if(!counts && o.coverage==='partial')card.append(node('small','scope-note','일부 효과만 반영'));
    return card;
  }
  section.append(node('h2','','무기 고유 옵션'),node('p','scope-note',row.weapon+' · 5등급'));
  for(const o of row.details.filter(o=>o.kind==='fixedBody'))section.append(optionRow(o,false));
  if(weaponOnly){
    const params=new URLSearchParams(route.query);params.set('탭','전용 고유 옵션');
    section.append(link('clear-link','추가 각인 비교',url('characters',row.id,params)));
    if(records('characters').some(c=>c.id===row.id && c.patch==='r108')){
      params.set('패치','r108');params.set('탭','장비');
      section.append(link('clear-link','이전 r108 장비 자료',url('characters',row.id,params)));
    }
    return section;
  }
  section.append(node('h2','','R110 각인 티어표'),node('p','scope-note','100단 상위 100편성 · '+row.values.appearances+'회 출전 · 추가 각인 미장착 '+row.unequipped+'회'));
  const method=node('details','measurement-conditions');
  method.append(node('summary','','등급과 DPS 비교 기준'),
    node('p','','상위 100편성에서 캐릭터의 출전 대비 각인 사용률, '+(row.role==='보조'?'동료 3인 딜증률':'개인 DPS 증가량')+', 최고 편성 성적, 각인 ID 순으로 비교합니다. 미출전 캐릭터의 등급에는 DPS 참고를 표시합니다.'),
    node('p','',row.role==='보조'?'같은 4인 파티에서 보조의 각인만 바꿉니다. 모용설·노아·유하늘의 합산 DPS로 시드별 장착 전후 변화율을 구하고, 12쌍의 중앙값을 표시합니다.':'개인 DPS는 99레벨 고정 단일 표적에서 120초 동안 본인과 소환수가 준 피해 기준입니다. 같은 네 스킬·갈림·무기 본체에서 각인만 바꿉니다.'));
  section.append(method);
  for(const o of options)section.append(optionRow(o,true));
  return section;
}
function r110PartyPage(row,bundle,heroes,settings) {
  const roster=new Map(heroes.map(h=>[h.id,h]));
  const selection=route.query.get('세팅')||row.caseId;
  const variant=settings.find(s=>s[0]===selection)||settings.find(s=>s[0]===row.caseId);
  if(!variant)throw Error('대표 세팅이 없습니다');
  const [caseId,buildIndices,grade,status,dps,survival,time,remaining,observation]=variant;
  row={...row,buildIndices,grade,outcome:status,values:{partyDps:dps,survival:100*survival,time,remaining:100*remaining}};
  const title=row.members.map(id=>roster.get(id).name).join(' · ');
  const head=banner(title,'R110 · 대균열 100단 계산 · 99레벨 · 중립 보스 · 제한시간 300초',true);
  const params=listParams();params.delete('세팅');params.set('역할','파티');
  const back=head.querySelector('.back-link');
  back.href=url('characters','',params);back.textContent='파티 목록';
  const outcome={clear:'클리어',timeout:'시간초과',wipe:'전멸'}[row.outcome]||row.outcome;
  const n=(v,d=0)=>v.toLocaleString('ko-KR',{maximumFractionDigits:d});
  const info=node('section','entry-section party-performance');
  info.append(node('h2','','100단 성적'),node('span','tier-chip '+rankClass(row.grade),row.grade),
    node('p','',outcome+(row.values.time===null?'':' · '+n(row.values.time,2)+'초')+' · 파티 DPS '+n(row.values.partyDps)+
      ' · 4인 생존율 '+n(row.values.survival,2)+'% · 보스 잔여 체력 '+n(row.values.remaining,2)+'%'));
  const section=box('wrap content detail-content',info);
  if(selection!==caseId)info.append(node('p','scope-note','이 편성에 없는 세팅이어서 대표 세팅을 표시합니다.'));
  const choices=node('nav','patch-links');choices.setAttribute('aria-label','편성 세팅');
  for(const s of settings){
    const query=new URLSearchParams(route.query);query.set('세팅',s[0]);
    const modes={amp:'딜증',sustain:'유지',best:'대표'};
    const modesText=s[1].map(i=>bundle.builds[i]).filter(b=>b.mode!=='best').map(b=>roster.get(b.hero).name+' '+modes[b.mode]).join(' · ');
    const a=link('detail-tab',(s[0]===row.caseId?'대표 세팅 ':'')+modesText||'장착 구성',url('parties',row.id,query));
    if(s[0]===caseId)a.setAttribute('aria-current','true');
    choices.append(a);
  }
  info.append(choices);
  if(observation){
    const sample=node('details','measurement-conditions');
    sample.append(node('summary','','같은 세팅 게임 기록'),node('p','',n(observation.seconds,2)+'초 · 파티 DPS '+n(observation.dps)+' · 생존율 '+n(observation.survival*100,2)+'%'));
    info.append(sample);
  }
  row.buildIndices.forEach((index,i)=>{
    const build=bundle.builds[index],hero=roster.get(build.hero),character=bundle.characters.find(h=>h.id===hero.id);
    const card=node('section','entry-section party-build-card'),label=node('h2');
    const go=link('character-link','',url('characters',hero.id,new URLSearchParams({'탭':'전용 고유 옵션'})));
    go.dataset.recordId=hero.id;go.dataset.origin='party-detail';
    go.append(avatar(hero,true),node('span','',(i+1)+'번 · '+hero.name+(i===0?' · 리더':'')));
    label.append(go);
    card.append(label);
    const skillList=node('ol','investment-loadout');
    for(const s of build.slots){
      const li=node('li'),image=node('span','r110-art art-'+s.skillId);
      image.setAttribute('aria-hidden','true');
      const branch=s.branch==='0'?'갈림 미선택':'갈림 '+[...s.branch].join('+');
      li.append(image,box('',node('small','',s.slot+'번 슬롯'+(s.slot===4?' · 궁극기':'')),node('strong','',s.skillName),node('span','',branch)));
      skillList.append(li);
    }
    card.append(skillList);
    for(const [key,id] of [['고유 옵션',build.body],['추가 각인',build.seal]]){
      const o=character.details.find(o=>o.id===id);
      const body=node('details','measurement-conditions');
      body.append(node('summary','',key+' · '+(o?.name||(build.state==='unequipped'?'미장착':'자료 없음'))));
      if(o)body.append(r110OptionSkill(o),node('p','',o.description));
      card.append(body);
    }
    section.append(card);
  });
  main.append(head,section);
  showEdition(heroes);
  live.textContent=title+' 파티 상세';
}
function r110DirectoryRoute(bundle,heroes,parties) {
  if(!parties){rankingDirectory(bundle,heroes);return;}
  function paint(){
    if(!route.id){rankingDirectory(bundle,heroes,true);return;}
    const row=bundle.partyById.get(route.id);
    if(row){
      const file=bundle.caseFiles[parseInt(row.caseId.slice(0,2),16)%bundle.caseFiles.length];
      const view=location.hash,ticket=banner('파티 상세','장착 자료를 불러오는 중입니다.');
      main.append(ticket);
      bundle.settingCache??=new Map();
      if(!bundle.settingCache.has(file))bundle.settingCache.set(file,fetch('./tiers/r110/'+file).then(r=>{
        if(!r.ok)throw Error('파티 세팅 응답 오류');return r.json();
      }).catch(err=>{bundle.settingCache.delete(file);throw err;}));
      bundle.settingCache.get(file).then(chunk=>{
        if(view!==location.hash||!ticket.isConnected)return;
        main.replaceChildren();r110PartyPage(row,bundle,heroes,chunk[row.id]);document.title=main.querySelector('h1').textContent+' | '+siteTitle;
        const previous=history.state?.voxelPosition;
        if(previous?.url===url(route.key,route.id,route.query) && previous.origin==='party-detail'){
          const open=[...main.querySelectorAll('[data-origin="party-detail"]')].find(el=>el.dataset.recordId===previous.id);
          open?.focus({preventScroll:true});window.scrollTo(0,previous.y);
        }else main.querySelector('h1')?.focus({preventScroll:true});
      }).catch(()=>{
        if(view!==location.hash)return;
        main.replaceChildren(banner('장착 자료를 불러오지 못했습니다',''),button('clear-link','다시 시도',()=>render()));
      });
    }
    else main.append(banner('편성을 찾을 수 없습니다','',true),box('wrap content',link('clear-link','파티 목록으로',url('characters','',new URLSearchParams({'역할':'파티'})))));
  }
  if(bundle.partyById){paint();return;}
  const before=location.hash;
  const pending=banner('파티','100단 편성 자료를 불러오는 중입니다.');
  pending.setAttribute('aria-busy','true');
  main.append(pending);
  if(!bundle.loading){
    bundle.loading=fetch('./tiers/r110/'+bundle.partyFile).then(r=>{
      if(!r.ok)throw Error('파티 자료 응답 오류');return r.json();
    }).then(rows=>{
      if(rows.length!==bundle.partyCount)throw Error('파티 자료 누락');
      bundle.parties=rows.map(([id,buildIndices,grade,outcome,partyDps,survival,time,remaining,performance,caseId])=>({
        id,caseId,buildIndices,grade,outcome,members:buildIndices.map(i=>bundle.builds[i].hero),grades:{performance:grade},
        values:{performance,partyDps,survival:100*survival,time,remaining:100*remaining}}));
      bundle.partyById=new Map(bundle.parties.map(r=>[r.id,r]));
    }).catch(err=>{bundle.loading=null;throw err;});
  }
  bundle.loading.then(()=>{
    if(before===location.hash && pending.isConnected){main.replaceChildren();paint();document.title=main.querySelector('h1').textContent+' | '+siteTitle;}
  }).catch(()=>{
    if(!pending.isConnected)return;
    main.replaceChildren(banner('파티 자료를 불러오지 못했습니다',''));
    main.append(button('clear-link','다시 불러오기',()=>render()));
  });
}
function r110ScoreDetails(row,bundle) {
  const details=node('details','measurement-conditions score-breakdown');
  details.append(node('summary','','복셀점수 '+row.scoreDisplay+'점 · 구성 보기'));
  const max=bundle.normalizers,support=row.role==='보조';
  const terms=[
    ['appearances','상위 파티 출전',row.values.appearances,support?max.supportAppearanceMax:max.dealerAppearanceMax,'회'],
    ...(support?[
      ['amplification','지정 딜증',row.values.amp,100*max.supportMaxAmplification,'%'],
      ['sustain','지정 유지력',row.values.sustain,max.sustainMaxPct,'%']
    ]:[['soloDps','개인 DPS',row.values.dps,max.dealerMaxSoloDps,' DPS']])
  ];
  const fmt=(v,p)=>v.toLocaleString('ko-KR',{maximumFractionDigits:p});
  for(const [key,label,value,denominator,unit] of terms){
    const precision=unit==='%'?6:0;
    details.append(node('p','',label+' '+fmt(value,precision)+unit+' / '+fmt(denominator,precision)+unit+
      ' × '+bundle.weights[row.role][key]+'점 = '+fmt(row.components[key],2)+'점'));
  }
  return details;
}
  function renderCharacters() {
    const historical = records('characters');
    const latest = (window.VoxelPatchRankings || []).map(c => ({...c, portrait:indexed.characters.get(c.id)?.portrait}));
    const all = [...latest, ...historical];
    const content = box('wrap content');
    const patches = [...new Set(all.map(item => str(item.patch)))];
    const requestedPatch = route.query.get('패치');
    const patch = patches.includes(requestedPatch) ? requestedPatch : patches[0];
    const current = patch === 'r110';
    if (requestedPatch !== null && requestedPatch !== patch) {
      const params = listParams();
      params.delete('패치');
      replaceList(params);
    }
    if(current && window.VoxelR110Directory){
      r110DirectoryRoute(window.VoxelR110Directory,latest,route.query.get('역할')==='파티');
      return;
    }
    if(!current && route.query.get('역할')==='파티'){
      main.append(banner('파티',patch+'의 파티 자료가 없습니다.'),box('wrap content',link('clear-link','R110 파티 목록',url('characters','',new URLSearchParams({'역할':'파티'})))));return;
    }
    const hero = banner(sections.characters.title, current ? '딜러는 5단 개인 DPS로, 보조는 100단 지정 세팅의 딜증률과 4인 생존율로 비교하세요.' : sections.characters.intro);
    if(current){
      hero.querySelector('.hero-patch').textContent = '수록 패치 r110';
      hero.querySelector('.hero-inventory').textContent = '수록 ' + latest.length + '명';
      showEdition(latest);
    }
    main.append(hero, content);
    if (!all.length) {
      content.append(empty('캐릭터 자료가 없습니다', 'data/roster.js의 캐릭터 목록을 확인해 주세요.'));
      return;
    }
    // Patch selection is resolved before rendering the banner and table.
    const role = route.query.get('역할') === '보조' ? '보조' : '공격';
    const allRoles = current && !['공격','보조'].includes(route.query.get('역할')) && !route.query.has('정렬');
    const cohort = all.filter(item => item.role === role && str(item.patch) === patch);
    const keys = current ? (role === '보조' ? ['support','sustain'] : ['dealer']) :
      role === '보조' ? ['partyUptime', 'practicalDps'] : ['practicalDps'];
    const rankings = new Map(keys.map(key => [key, rankCharacters(cohort, key)]));
    const requested = route.query.get('정렬');
    const selected = requested === '실전딜순' && keys.includes('practicalDps') ? 'practicalDps' : keys.find(key => sortNames[key] === requested) || keys[0];
    if (requested !== null && requested !== sortNames[selected]) {
      const params = listParams();
      if (selected === keys[0]) params.delete('정렬'); else params.set('정렬', sortNames[selected]);
      replaceList(params);
    }
    const controls = box('controls performance-controls');
    const roleGroup = box('role-filters');
    roleGroup.setAttribute('role', 'group');
    roleGroup.setAttribute('aria-label', '캐릭터 역할');
    function roleUrl(value) {
      const params = listParams();
      if(value === '전체') params.delete('역할'); else params.set('역할', value);
      if (value === '전체' || value !== role) params.delete('정렬');
      return url('characters', '', params);
    }
    for (const value of (current ? ['전체','공격','보조'] : ['공격','보조'])) {
      const choice = link('role-choice', value === '전체' ? value : roleName(value), roleUrl(value));
      choice.dataset.role = value === '전체' ? value : roleName(value);
      choice.dataset.value = value;
      if ((allRoles ? '전체' : role) === value) choice.setAttribute('aria-current', 'true');
      roleGroup.append(choice);
    }
    controls.append(roleGroup);
    const searchLabel = node('label', 'search-box');
    const hint = sections.characters.hint;
    const search = node('input');
    search.type = 'search';
    search.placeholder = hint;
    search.value = route.query.get('검색') || '';
    searchLabel.append(icon('search'), node('span', 'sr-only', hint), search);
    controls.append(searchLabel);
    function selector(label, choices, current) {
      const wrap = node('label', 'select-box ranked-select');
      const select = node('select');
      choices.forEach(option => {
        const entry = new Option(option.text, option.value);
        entry.disabled = Boolean(option.disabled);
        select.append(entry);
      });
      select.value = current;
      select.addEventListener('change', () => {
        const params = listParams();
        params.set(label, select.value);
        replaceList(params);
        render();
        main.querySelector('[data-filter="' + label + '"]')?.focus({ preventScroll: true });
      });
      select.dataset.filter = label;
      wrap.append(node('span', '', label), select);
      controls.append(wrap);
    }
    if (patches.length > 1) selector('패치', patches.map(value => ({ value, text: value || '미기재' })), patch);
    if (keys.length > 1) {
      selector('정렬', keys.map(key => ({ value: sortNames[key], text: metricNames[key], disabled: Boolean(rankings.get(key).reason) })), sortNames[selected]);
    }
    const output = node('section', 'results');
    const notices = box('ranking-notes');
    if(current) {
      const more = node('div','patch-links');
      more.append(link('clear-link','r110 전체 티어표','./tiers/r110/index.html'),link('clear-link','스킬 투자','./tiers/r110/investment.html'),link('clear-link','스킬·노드 옵션','./tiers/r110/options.html'),link('clear-link','스펙 환산','./conversion/index.html'));
      notices.append(more);
    }
    const blocked = keys.filter(key => rankings.get(key).reason);
    if (blocked.length) {
      const reasons = [...new Set(blocked.map(key => rankings.get(key).reason))];
      for (const reason of reasons) {
        const labels = blocked.filter(key => rankings.get(key).reason === reason).map(key => metricNames[key]);
        notices.append(node('p', '', labels.join(' · ') + ' 정렬 불가 — ' + reason));
      }
    }
    const conditions = node('details', 'measurement-conditions');
    const notes = new Set();
    for (const key of keys) {
      for (const item of cohort) {
        const reading = item.performance?.[key];
        if (reading?.basis) notes.add([reading.patch, reading.label || metricNames[key], measurementText(reading.basis)].filter(Boolean).join(' · '));
      }
    }
    if (notes.size) {
      conditions.append(node('summary', '', '실측 조건 보기'));
      for (const note of notes) conditions.append(node('p', '', note));
      notices.append(conditions);
    }
    const roster = all.filter(item => str(item.patch) === patch);
    const explorer = characterBrowser(search, searchLabel);
    const right = box('character-ranks', controls, output);
    content.classList.add('character-layout');
    content.append(explorer.panel, right);
    function paintRole(role, keys, rankings, selected, matching) {
      const ranked = rankings.get(selected);
      const orderLabel = ranked.reason ? '순위 없음' : metricNames[selected] + ' 내림차순';
      const rows = ranked.rows.filter(({ item }) => matching.has(item));
      const header = box('results-head', box('results-title', node('h2', '', roleName(role) + ' 순위'), node('span', 'result-count', rows.length + '명')),
        node('span', 'ranking-mode', [patch, orderLabel].filter(Boolean).join(' · ')));
      output.append(header);
      if (!rows.length) {
        output.append(empty('표시할 캐릭터가 없습니다', search.value ? '검색어를 바꿔 보세요.' : '이 역할의 자료가 없습니다.'));
      } else {
        const table = node('table', 'performance-table');
        table.append(node('caption', 'sr-only', roleName(role) + ' 역할 내 순위와 장비 요약'));
        const head = table.createTHead().insertRow();
        for (const title of ['순위', '캐릭터', ...keys.map(key => metricNames[key]), '고유효과', '각인']) {
          const th = node('th', '', title);
          th.scope = 'col';
          if (!ranked.reason && title === metricNames[selected]) th.setAttribute('aria-sort', 'descending');
          head.append(th);
        }
        const body = table.createTBody();
        for (const { item, rank, tied } of rows) {
          const row = body.insertRow();
          const standing = row.insertCell();
          standing.append(node('span', 'standing', rank === null ? '—' : (tied ? '공동 ' : '') + rank + '위'));
          if(current && role==='공격') standing.append(node('span','tier-chip rank-'+item.r110.dealer.grade,item.r110.dealer.grade));
          const identity = node('th');
          identity.scope = 'row';
          const open = link('character-link', '', detailUrl('characters', item.id));
          open.dataset.recordId = item.id;
          open.dataset.origin = 'ranking-table';
          open.append(avatar(item, true), node('strong', '', item.name));
          identity.append(open);
          row.append(identity);
          for (const key of keys) row.insertCell().append(performanceCell(item, key));
          const gear = item.guide;
          for (const [label, value] of [['고유효과', gear?.required?.name], ['각인', array(gear?.seals).map(seal => seal.name).join(' 또는 ')]]) {
            const cell = row.insertCell();
            cell.className = 'equipment-summary';
            cell.append(node('span', 'stat-label', label), node('span', '', value || '자료 없음'));
          }
        }
        output.append(table);
      }
      return roleName(role) + ' ' + rows.length + '명 · ' + orderLabel;
    }
    function paint() {
      const terms = search.value.trim().split(/\s+/).filter(Boolean).map(searchFold);
      const results = roster.filter(item => {
        const text = searchable(item) + ' ' + searchFold(indexed.characters.get(item.id)?.name || '');
        return terms.every(term => text.includes(term));
      });
      const matching = new Set(results);
      explorer.refresh(results);
      output.replaceChildren(notices);
      const messages = [paintRole(role, keys, rankings, selected, matching)];
      if (allRoles) {
        const supports = latest.filter(item => item.role === '보조');
        const both = ['support','sustain'];
        const byMetric = new Map(both.map(key => [key, rankCharacters(supports, key)]));
        messages.push(paintRole('보조', both, byMetric, 'support', matching));
      }
      live.textContent = messages.join(' · ');
    }
    search.addEventListener('input', () => {
      const params = listParams();
      if (search.value) params.set('검색', search.value); else params.delete('검색');
      replaceList(params);
      for (const choice of roleGroup.children) {
        choice.href = roleUrl(choice.dataset.value);
      }
      paint();
    });
    paint();
  }
  function partyList(items) {
    const current = items.filter(isCurrent);
    const previous = items.filter(item => !isCurrent(item));
    const list = box('party-releases');
    if (current.length) {
      const heading = node('h3', 'release-title', 'r108 고정 4인 조합');
      const model = window.SOS_ROSTER?.randomRift;
      list.append(heading, node('p', 'scope-note', '보스를 만나기 전에 네 명과 빌드를 고정합니다. S~D는 각 보스에 대한 추정 화력을 기준으로 매긴 등급입니다.'));
      const method = node('dl', 'party-method');
      const facts = [['등급 경계와 수록 범위', '등급과 노출 범위'], ['대응 보스 판정', '대응 보스 수'], ['순위와 동률', '전체 추정 순위']];
      for (const [title, label] of facts) {
        const entry = findMetric(current[0], label);
        if (entry?.note) method.append(node('dt', '', title), node('dd', '', measurementText(entry.note)));
      }
      if (model?.scope) method.append(node('dt', '', '계산 조건'), node('dd', '', str(model.scope)));
      if (method.childElementCount) list.append(method);
      const ranks = rankList(current);
      for (const rank of ranks) {
        const group = current.filter(item => tier(item) === rank);
        group.sort((a, b) => partyPosition(a) - partyPosition(b));
        const section = node('section', 'fixed-band');
        const total = model?.tiers?.[rank];
        const label = group.length + '개 표시' + (Number.isInteger(total) ? ' / 전체 ' + total.toLocaleString('ko-KR') + '개' : '');
        const groupTitle = node('h4', '', label);
        groupTitle.setAttribute('aria-label', rank + ' 등급 ' + label);
        section.append(box('fixed-heading', node('span', 'tier-chip ' + rankClass(rank), rank), groupTitle));
        if (group.length) {
          for (const item of group) section.append(fixedPartyCard(item));
        } else {
          section.append(node('p', 'scope-note', '표시할 편성이 없습니다.'));
        }
        list.append(section);
      }
    }
    if (previous.length) {
      const patches = [...new Set(previous.map(item => str(item.patch) || '패치 미기재'))];
      const archive = node('details', 'previous-parties');
      archive.open = !current.length || archiveOpen;
      archive.addEventListener('toggle', () => {
        if (archive.isConnected && current.length) archiveOpen = archive.open;
      });
      archive.append(node('summary', 'release-title', patches.join(' / ') + ' 과거 기록 · ' + previous.length + '개 편성'));
      if (previous[0].tierNote && previous.every(item => item.tierNote === previous[0].tierNote)) {
        archive.append(node('p', 'scope-note', str(previous[0].tierNote)));
      }
      archive.append(previousPartyList(previous));
      list.append(archive);
    }
    return list;
  }
  function findMetric(item, label) {
    return array(item.metrics).find(entry => entry.label === label && (!entry.patch || isCurrent(entry)));
  }
  function partyPosition(item) {
    const value = str(findMetric(item, '전체 추정 순위')?.value).split('/')[0].replaceAll(',', '').trim();
    return /^\d+$/.test(value) ? Number(value) : Number.MAX_SAFE_INTEGER;
  }
  function fixedPartyCard(item) {
    const card = node('article', 'fixed-card');
    const open = link('fixed-open', '', detailUrl('parties', item.id));
    open.dataset.recordId = item.id;
    const identity = box('fixed-identity', node('strong', 'party-name', item.name), badge(item.patch));
    identity.append(partyMembers(item, false));
    const metrics = node('dl', 'fixed-metrics');
    for (const label of ['전체 추정 순위', '대응 보스 수', '하위 3종 평균', '12종 균등 평균']) {
      const entry = findMetric(item, label);
      if (entry) metrics.append(box('fixed-metric', node('dt', '', label), node('dd', '', str(entry.value))));
    }
    if (!metrics.childElementCount && item.summary) open.append(identity, node('span', 'fixed-summary', str(item.summary)));
    else open.append(identity, metrics);
    card.append(open, compareButton(item));
    return card;
  }
  function previousPartyList(items) {
    const board = box('party-board');
    const labels = [...new Set(items.flatMap(item => array(item.metrics).map(entry => entry.label)
      .filter(label => /^\d+단 클리어율$/.test(label))))];
    const head = box('party-columns', node('span', '', '원문 순위'), node('span', '', '파티 편성'),
      box('stage-labels', ...labels.map(label => node('span', '', label))), node('span', '', '비교'));
    head.setAttribute('aria-hidden', 'true');
    board.append(head);
    const targets = [];
    for (const item of items) {
      const card = node('article', 'party-card');
      const open = link('party-open', '', detailUrl('parties', item.id));
      open.dataset.recordId = item.id;
      const name = node('strong', 'party-name', item.name);
      const identity = box('party-identity', name, partyMembers(item, false));
      const marks = box('party-badges', badge(item.patch));
      if (rankClass(tier(item)) !== 'rank-other') marks.append(tierMark(item));
      identity.append(marks);
      const rank = node('span', 'source-rank', item.rank == null ? '—' : item.rank + '위');
      const preview = node('dl', 'metric-preview');
      for (const label of labels) {
        const metric = array(item.metrics).find(entry => entry.label === label);
        preview.append(box('preview-cell', node('dt', '', label), node('dd', '', metric ? measurementText(metric.value) : '—')));
      }
      open.append(rank, identity, preview);
      card.append(open, compareButton(item));
      board.append(card);
      targets.push({ target: open, rank: Number(item.rank) });
    }
    if (targets.length <= 10 || !targets.every((t, i) => Number.isInteger(t.rank) && t.rank > 0 && (!i || t.rank > targets[i - 1].rank))) return board;
    const jumps = [];
    for (let i = 0; i < targets.length; i += 10) {
      const first = targets[i], last = targets[Math.min(i + 9, targets.length - 1)];
      jumps.push({ label: first.rank === last.rank ? first.rank + '위' : first.rank + '–' + last.rank + '위', target: first.target });
    }
    return box('party-layout', boardIndex('순위 바로가기', jumps), board);
  }
  function boardIndex(title, targets) {
    const nav = node('nav', 'board-index');
    nav.setAttribute('aria-label', title);
    nav.append(node('h3', 'index-title', title));
    const list = box('index-items');
    for (const { label, target } of targets) {
      list.append(button('index-jump', label, () => {
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'start' });
      }));
    }
    nav.append(list);
    return nav;
  }
  function catalog(items) {
    const list = box('catalog');
    for (const item of items) {
      const card = link('catalog-card', '', detailUrl(route.key, item.id));
      card.dataset.recordId = item.id;
      const entries = array(item.options);
      const title = box('catalog-title', icon(route.key), node('h3', '', item.name));
      const preview = entries.slice(0, 3).map(e => str(e.label)).join(' · ');
      card.append(title, badge(item.patch));
      if (preview) card.append(node('p', 'catalog-preview', preview));
      card.append(node('span', 'catalog-count', '옵션 기록 ' + entries.length + '건'));
      list.append(card);
    }
    return list;
  }
  function compareTray() {
    const selected = partiesSelected();
    if (!selected.length) return null;
    const params = listParams();
    params.set('보기', '비교');
    const text = selected.map(id => indexed.parties.get(id).name).join(' / ');
    const tray = box('compare-tray', box('tray-copy', node('strong', '', '조합 비교 ' + selected.length + '/2'),
      node('span', '', text)));
    if (selected.length === 2) tray.append(link('primary-button', '비교표 열기', url('parties', '', params)));
    else tray.append(node('span', 'tray-hint', '조합을 하나 더 선택하세요.'));
    return tray;
  }
  function refreshList() {
    const output = document.getElementById('검색결과');
    if (!output) return;
    const key = route.key, all = records(key), items = filtered(all), spec = sections[key];
    const filterKeys = ['검색', '패치', spec.group];
    if (key === 'parties') filterKeys.push('등급');
    const activeFilter = filterKeys.some(k => k && route.query.get(k));
    const heading = node('h2', '', ({characters: '캐릭터별 평가', parties: '4인 편성', slots: '장비 부위'})[key]);
    const count = node('span', 'result-count', items.length + spec.unit);
    const head = box('results-head', box('results-title', heading, count));
    if (activeFilter) {
      const cleared = listParams();
      filterKeys.forEach(k => cleared.delete(k));
      head.append(link('clear-link', '필터 초기화', url(key, '', cleared)));
    }
    output.replaceChildren(head);
    if (items.length && items.every(item => str(item.patch) === 'r107')) {
      output.append(node('p', 'scope-note', '이 목록은 r107 자료입니다. 당시 기록의 패치와 조건을 확인하세요.'));
    }
    if (!Array.isArray(data[key])) {
      count.remove();
      const filename = ['characters', 'parties'].includes(key) ? 'roster.js' : 'equipment.js';
      output.append(empty('자료를 불러올 수 없습니다', '도감 폴더에 data/' + filename + ' 파일이 있는지 확인한 뒤 페이지를 다시 열어 주세요.'));
    } else if (!items.length && activeFilter) {
      output.append(empty('검색 결과가 없습니다', '검색어를 줄이거나 필터를 초기화해 주세요.'));
    } else if (items.length && key === 'parties') {
      output.append(partyList(items));
    } else if (items.length) output.append(catalog(items));
    else output.append(empty('등록된 항목이 없습니다', '이 자료에 수록된 항목이 생기면 여기에 표시됩니다.'));
    const trayHost = document.getElementById('비교선택');
    if (trayHost) {
      const tray = compareTray();
      trayHost.replaceChildren(...(tray ? [tray] : []));
    }
    live.textContent = spec.title + ' 검색 결과 ' + (Array.isArray(data[key]) ? items.length + spec.unit : '자료 미연결');
  }
  function renderList() {
    const key = route.key, spec = sections[key], all = records(key);
    const content = box('wrap content');
    if (key==='slots') content.append(link('clear-link','스펙 환산','./conversion/index.html'));
    const output = node('section', 'results');
    output.id = '검색결과';
    content.append(filterBar(all));
    content.append(output);
    main.append(banner(spec.title, spec.intro), content);
    if (key === 'parties') {
      const tray = box('tray-host');
      tray.id = '비교선택';
      main.append(tray);
    }
    refreshList();
  }

  function extraFields(item, omit) {
    const fields = Object.entries(item).filter(([key, value]) => !omit.includes(key)
      && !['sample', 'samples', 'sampleSize', 'sampleCount', 'n', 'runs'].includes(key) && str(value) !== '');
    if (!fields.length) return null;
    const list = node('dl', 'extra-fields');
    for (const [key, value] of fields) {
      const label = key === 'rank' && Array.isArray(item.members) ? '원문 순위' : fieldNames[key] || key;
      list.append(node('dt', '', label), node('dd', '', str(value)));
    }
    return list;
  }
  function provenance(entry, parent) {
    const evidence = box('entry-evidence', badge(entry.patch || parent.patch),
      node('span', '', '출처 ' + sourceText(entry.source ? entry : parent)));
    return evidence;
  }
  function entryBody(entry, parent) {
    const party = Array.isArray(parent.members);
    const isDps = party && /\bDPS\b/i.test(str(entry.label));
    let value = party ? measurementText(entry.value) : str(entry.value);
    if (isDps) {
      // 옛 파티 기록의 단수별 DPS는 한 항목 안에 슬래시로 구분되어 있다.
      value = value.replace(/(-?\d[\d,]*(?:\.\d+)?)(?=\s*(?:\/|$))/g,
        (_, amount) => formatDps(Number(amount.replaceAll(',', ''))));
    }
    const body = box('entry-body', node('strong', 'entry-value', value || '값 미기재'));
    if (entry.note) body.append(node('p', 'entry-note', party ? measurementText(entry.note) : str(entry.note)));
    const omit = ['label', 'value', 'note', 'patch', 'source', 'id'];
    if (isDps) omit.push('unit');
    const extra = extraFields(entry, omit);
    if (extra) body.append(extra);
    body.append(provenance(entry, parent));
    return body;
  }
  function entrySection(title, entries, parent, mode = '') {
    const section = node('section', 'entry-section');
    section.append(node('h2', '', title));
    if (!array(entries).length) {
      section.append(node('p', 'missing-entry', '이 자료에 ' + title + ' 기록이 없습니다.'));
      return section;
    }
    const list = node(mode === 'ordered' ? 'ol' : 'ul', 'entry-list ' + mode);
    for (const entry of entries) {
      const row = node('li', 'entry-row');
      row.append(node('h3', 'entry-label', str(entry.label) || '항목'), entryBody(entry, parent));
      list.append(row);
    }
    if (mode === 'options') {
      section.append(optionFilters(entries, list, parent));
    }
    section.append(list);
    return section;
  }
  function optionFilters(entries, list, parent) {
    const controls = box('entry-filter');
    const searchLabel = node('label', 'search-box');
    const hint = '이 부위의 옵션 검색';
    searchLabel.append(icon('search'), node('span', 'sr-only', hint));
    const search = node('input');
    search.type = 'search';
    search.placeholder = hint;
    search.value = route.query.get('세부검색') || '';
    searchLabel.append(search);
    controls.append(searchLabel);
    const rawTerms = route.query.get('검색') || '';
    const values = entries.map(entry => searchFold([entry.label, entry.value, entry.note, entry.patch, entry.source].map(str).join(' ')));
    const tokens = text => text.trim().split(/\s+/).filter(Boolean).map(searchFold);
    if (!route.query.has('세부검색') && rawTerms && !searchFold(parent.name).includes(searchFold(rawTerms)) &&
      values.some(value => tokens(rawTerms).every(term => value.includes(term)))) search.value = rawTerms;
    const groups = entries.map(entry => str(entry.label).includes(' · ') ? str(entry.label).split(' · ')[0] : '');
    const groupNames = [...new Set(groups.filter(Boolean))];
    let select;
    if (groupNames.length > 1) {
      const label = node('label', 'select-box');
      label.append(node('span', 'sr-only', '옵션 분류'));
      select = node('select');
      select.append(new Option('분류 전체', ''));
      groupNames.forEach(name => select.append(new Option(name, name)));
      select.value = route.query.get('세부분류') || '';
      label.append(select);
      controls.append(label);
    }
    const count = node('span', 'entry-count');
    const reset = button('entry-reset', '전체 보기', () => {
      search.value = '';
      if (select) select.value = '';
      update(true);
      search.focus();
    });
    controls.append(count, reset);
    function update(save) {
      const terms = tokens(search.value);
      let matches = 0;
      Array.from(list.children).forEach((row, index) => {
        row.hidden = !terms.every(term => values[index].includes(term)) || Boolean(select?.value && groups[index] !== select.value);
        if (!row.hidden) matches++;
      });
      count.textContent = matches + ' / ' + entries.length + '건';
      reset.hidden = !search.value && !select?.value;
      if (!save) return;
      const params = new URLSearchParams(route.query);
      params.set('세부검색', search.value);
      if (select?.value) params.set('세부분류', select.value); else params.delete('세부분류');
      const target = url(route.key, route.id, params);
      try { history.replaceState(history.state, '', target); } catch { location.replace(target); }
      route.query = params;
      live.textContent = hint + ' 결과 ' + matches + '건';
    }
    search.addEventListener('input', () => update(true));
    select?.addEventListener('change', () => update(true));
    update(false);
    return controls;
  }
  function evidenceSection(item) {
    const section = node('section', 'entry-section');
    section.append(node('h2', '', '자료 출처'), provenance(item, item));
    const extra = extraFields(item, knownFields);
    if (extra) section.append(extra);
    return section;
  }
  const optionGrades = ['전설', '불멸', '초월', '신화'];
  function characterUniques(character) {
    const prefix = '전용 효과 · ';
    const skills = new Map(array(character.weapon)
      .filter(entry => entry.patch === character.patch && str(entry.label).startsWith(prefix))
      .map(entry => [entry.value, entry.label.slice(prefix.length)]));
    const options = new Map();
    for (const slot of records('slots')) {
      if (slot.patch !== character.patch) continue;
      for (const entry of array(slot.options)) {
        if (entry.patch !== character.patch || !str(entry.id).startsWith('u_')) continue;
        const [group, name] = str(entry.label).split(' · ');
        const weapon = slot.id === 'weapon';
        if (!name || (weapon && !group.startsWith(character.name + ' 전용 '))) continue;
        options.set(entry.id, { ...entry, name, weapon: weapon ? group : '', skill: weapon ? skills.get(name) : '' });
      }
    }
    return options;
  }
  function effectAtGrade(entry, grade) {
    if (!entry?.value) return '효과 자료 없음';
    const index = optionGrades.indexOf(grade);
    return entry.value.replace(/〔([^〕]+)〕/g, (original, sequence) => {
      const values = sequence.split('/').map(value => value.trim());
      return values.length === optionGrades.length && values[index] ? values[index] : original;
    });
  }
  const equipmentChoices = new Map();
  function equipmentGuide(item) {
    const guide = item.guide;
    const effects = characterUniques(item);
    const container = box('loadout-guide');
    function section(title) {
      const block = node('section', 'entry-section guide-section');
      block.append(node('h2', '', title));
      container.append(block);
      return block;
    }
    function optionList(options, grade, choice = '', buildId = '') {
      if (!options.length) return node('p', 'missing-entry', '이 패치의 추천 자료가 없습니다.');
      const list = node(choice ? 'fieldset' : 'ul', 'guide-options');
      const group = JSON.stringify([item.id, choice]);
      if (choice) list.append(node('legend', 'guide-slot', choice + ' 한 칸에 하나 선택'));
      for (const option of options) {
        const row = node(choice ? 'label' : 'li', 'guide-option');
        if (choice) {
          const radio = node('input');
          radio.type = 'radio';
          radio.name = group;
          radio.value = option.id;
          radio.checked = (equipmentChoices.get(group) ?? buildId) === option.id;
          radio.addEventListener('change', () => equipmentChoices.set(group, option.id));
          row.append(radio);
        }
        const effect = effects.get(option.id);
        const caption = [grade, option.slot, effect?.skill, option.id === buildId && '기본 각인'].filter(Boolean).join(' · ');
        row.append(box('guide-copy', node('span', 'guide-slot', caption), node('strong', '', effect?.name || option.name),
          node('p', '', effectAtGrade(effect, grade))));
        list.append(row);
      }
      return list;
    }
    const seals = array(guide?.seals);
    section('필수 고유효과').append(optionList(guide?.required ? [guide.required] : [], '불멸'));
    section('각인 후보').append(optionList(seals, '불멸', '불멸 무기 각인', seals[0]?.id));
    const others = section('다른 부위의 유효 고유 옵션');
    const bySlot = new Map();
    for (const option of array(guide?.otherUniques)) {
      if (!bySlot.has(option.slot)) bySlot.set(option.slot, []);
      bySlot.get(option.slot).push(option);
    }
    if (!bySlot.size) others.append(optionList([], '전설'));
    for (const [slot, options] of bySlot) {
      others.append(optionList(options, '전설', options.length > 1 ? slot : ''));
    }
    return container;
  }
  function comboNumber(value, unit) {
    return Number.isFinite(value) ? numberText.format(value) + unit : '자료 없음';
  }
  function comboSkills(combo) {
    const list = node('ol', 'combo-skills');
    list.setAttribute('aria-label', '스킬 장착 순서');
    array(combo.skills).forEach((skill, i) => {
      const li = node('li', i === 3 ? 'combo-ultimate' : '');
      li.append(node('span', i === 3 ? 'skill-type' : 'sr-only', i === 3 ? '궁극기 ' : '일반기 ' + (i + 1) + ' '),
        document.createTextNode(skill.name));
      list.append(li);
    });
    return list;
  }
  function damageShares(combo) {
    const details = node('details', 'combo-shares');
    details.append(node('summary', '', '본인 피해 지분'));
    const shares = array(combo.shares);
    if (!shares.length) {
      details.append(node('p', 'combo-note', '이 조합의 피해 지분 자료가 없습니다.'));
      return details;
    }
    const kinds = { skill: '스킬', basic: '기본공격', summon: '소환', other: '기타' };
    const list = node('dl', 'share-list');
    for (const share of shares) {
      const kind = kinds[share.kind] || '';
      const name = share.name || kind;
      const label = share.kind !== 'skill' && kind && name !== kind ? kind + ' · ' + name : name;
      const pct = Number.isFinite(share.pct) ? comboNumber(share.pct, '%') : '지분 산출 불가';
      list.append(box('share-row', node('dt', '', label),
        node('dd', 'share-damage', comboNumber(share.damage, ' 피해')), node('dd', 'share-pct', pct)));
    }
    details.append(node('p', 'combo-note', '유효판 전체에서 이 캐릭터에게 귀속된 누적 피해 기준입니다.'), list);
    const attributed = new Set(shares.filter(share => share.kind === 'skill').map(share => share.id));
    const unlisted = array(combo.skills).filter(skill => !attributed.has(skill.id));
    if (unlisted.length) {
      details.append(node('p', 'combo-note', '개별 스킬 피해 집계 없음 · ' + unlisted.map(skill => skill.name).join(', ')));
    }
    return details;
  }
  function comboTable(top, scope) {
    const table = node('table', 'combo-table');
    table.append(node('caption', 'sr-only', '모든 속성 ×1.0 스킬 조합 · ' + scope));
    const header = table.createTHead().insertRow();
    for (const title of ['순위', '스킬 장착 순서', '본인 DPS']) {
      const th = node('th', '', title);
      th.scope = 'col';
      header.append(th);
    }
    const rankCounts = new Map();
    for (const combo of top) rankCounts.set(combo.rank, (rankCounts.get(combo.rank) || 0) + 1);
    for (const combo of top) {
      const group = table.createTBody();
      const row = group.insertRow();
      row.className = 'combo-summary';
      const rank = node('th', 'combo-rank', (rankCounts.get(combo.rank) > 1 ? '공동 ' : '') + combo.rank + '위');
      rank.scope = 'row';
      row.append(rank);
      row.insertCell().append(comboSkills(combo));
      row.insertCell().append(node('span', 'combo-mobile-label', '본인 DPS '), node('strong', '', formatDps(combo.dps)));
      const breakdown = group.insertRow().insertCell();
      breakdown.colSpan = header.cells.length;
      breakdown.append(damageShares(combo));
    }
    return table;
  }
  function omittedSkills(top, omitted) {
    const details = node('details', 'combo-omitted');
    details.append(node('summary', '', '1위 미채용 스킬의 후보 내 비교'));
    const winners = top.filter(combo => combo.rank === 1);
    const finalists = new Map(top.map(combo => [combo.comboId, combo]));
    for (const winner of winners) {
      const rows = omitted.filter(row => row.referenceComboId === winner.comboId);
      if (!rows.length) continue;
      const group = node('section', 'omitted-group');
      group.append(node('h3', '', (winners.length > 1 ? '공동 1위' : '1위') + ' 기준 조합'), comboSkills(winner));
      for (const row of rows) {
        const best = array(row.best).map(candidate => finalists.get(candidate.comboId))
          .filter(candidate => candidate && array(candidate.skills).some(skill => skill.id === row.skillId));
        if (!best.length || !Number.isFinite(row.deltaDps)) continue;
        const entry = node('section', 'omitted-skill');
        entry.append(node('h4', '', row.skillName),
          node('p', 'omitted-gap', '본인 DPS 차이(1위 − 최선 채용) ' + formatDps(row.deltaDps)));
        for (const candidate of best) {
          entry.append(box('omitted-best', node('strong', '', best.length > 1 ? '공동 최선 채용' : '최선 채용'),
            comboSkills(candidate), node('span', '', '본인 DPS ' + formatDps(candidate.dps))));
        }
        const reason = measurementText(row.reason).split(/(?<=[.!?])\s+/)
          .map(sentence => sentence.replace(/^[\d,]+쌍의 출처별/, '출처별'))
          .filter(sentence => !/[\d,]+\s*(?:판|쌍)/.test(sentence))
          .join(' ');
        if (reason) entry.append(node('p', 'combo-note', reason));
        group.append(entry);
      }
      if (group.querySelector('.omitted-skill')) details.append(group);
    }
    details.hidden = details.children.length === 1;
    return details;
  }
  function neutralSkillCombos(item, record) {
    const panel = node('section', 'entry-section combo-panel');
    panel.append(node('h2', '', '모든 속성 ×1.0 스킬 조합'));
    const candidateCount = record?.comboCount;
    const finalistCount = record?.confirmCount;
    if (record?.studyMode !== 'shortlist-8x5-v1' || record.patch !== item.patch || record.patch !== 'r108' || record.aspectMultiplier !== 1
        || !Number.isInteger(candidateCount) || candidateCount <= 0
        || !Number.isInteger(finalistCount) || finalistCount < 1 || finalistCount > candidateCount
        || record.expectedRuns !== candidateCount + finalistCount) {
      panel.append(node('p', 'combo-notice', '측정 대기 · 단기 후보 비교 결과를 기다리고 있습니다.'));
      return panel;
    }
    const scope = '후보 ' + candidateCount + '개 중 상위 ' + finalistCount + '개';
    const top = [...array(record.top)].sort((a, b) => a.rank - b.rank);
    const complete = record.status === 'complete' && record.stage1Completed === candidateCount
      && record.stage2Completed === finalistCount && record.completedCombos === finalistCount
      && record.completedRuns === record.expectedRuns && record.samplesPerCombo === 2
      && top.length === finalistCount && top[0]?.rank === 1 && new Set(top.map(combo => combo.comboId)).size === top.length
      && top.every(combo => combo.comboId && Number.isInteger(combo.rank) && combo.rank >= 1 && combo.rank <= finalistCount
        && array(combo.skills).length === 4 && Number.isFinite(combo.dps) && combo.samples === record.samplesPerCombo);
    const status = complete ? '측정 완료' : record.status === 'complete' ? '집계 확인 중'
      : record.status !== 'collecting' ? '측정 대기' : record.stage1Completed === candidateCount ? '2차 확인 중' : '1차 비교 중';
    panel.append(box('combo-meta', badge(record.patch), node('strong', 'combo-status', status), node('span', '', scope)));
    const facts = node('dl', 'combo-facts');
    if (array(record.party).length) {
      const slot = Number.isInteger(record.slot) ? ' · ' + record.slot + '번 자리 교체' : '';
      facts.append(box('', node('dt', '', '파티'), node('dd', '', record.party.map(memberName).join(' · ') + slot)));
    }
    if (facts.children.length) panel.append(facts);
    if (record.source) panel.append(node('p', 'combo-note', '출처 · ' + record.source));
    panel.append(node('p', complete ? 'combo-note' : 'combo-notice', complete
      ? '첫 조건에서 선발한 조합을 두 번째 조건에서도 확인했습니다. 순위는 두 조건의 본인 DPS를 기준으로 합니다.'
      : '첫 조건에서 후보를 선발하고 두 번째 조건까지 확인한 뒤 순위를 표시합니다.'));
    if (complete) panel.append(comboTable(top, scope), omittedSkills(top, array(record.omitted)));
    return panel;
  }
  function activeSkills(item) {
    const view = document.createDocumentFragment();
    const block = node('details', 'entry-section combo-build');
    const panel = neutralSkillCombos(item, window.VOXEL_SKILL_COMBOS?.[item.id]);
    block.open = !panel.querySelector('.combo-table');
    block.append(node('summary', '', '기존 빌드의 스킬 장착 순서'));
    view.append(panel, block);
    const skills = array(item.guide?.actives);
    if (!skills.length) {
      block.append(node('p', 'missing-entry', '이 패치의 사용 스킬 자료가 없습니다.'));
      return view;
    }
    const list = node('ol', 'guide-options skill-options');
    for (const [index, skill] of skills.entries()) {
      const row = node('li', 'guide-option');
      row.append(node('span', 'guide-slot', (index + 1) + ' · ' + skill.type),
        box('guide-copy', node('strong', '', skill.name), skill.brief && node('p', '', skill.brief)));
      list.append(row);
    }
    block.append(list);
    return view;
  }
  function exclusiveOptions(character) {
    const entries = [...characterUniques(character).values()].filter(entry => entry.weapon);
    const title = entries.length ? entries[0].weapon + ' 고유 옵션 ' + entries.length + '종' : character.name + ' 전용 고유 옵션';
    const section = node('section', 'entry-section');
    section.append(node('h2', '', title));
    const switcher = node('label', 'unique-switcher');
    switcher.append(node('span', '', '캐릭터 선택'));
    const select = node('select');
    for (const record of [...records('characters')].sort((a, b) => a.name.localeCompare(b.name, 'ko'))) {
      select.append(new Option(record.name, record.id));
    }
    select.value = character.id;
    select.addEventListener('change', () => {
      const params = listParams();
      params.set('탭', '전용 고유 옵션');
      location.hash = url('characters', select.value, params);
    });
    switcher.append(select);
    section.append(switcher);
    if (!entries.length) {
      section.append(node('p', 'missing-entry', '이 패치의 전용 고유 옵션 자료가 없습니다.'));
      return section;
    }
    section.append(node('p', 'entry-note', '〔 〕 안 수치는 ' + optionGrades.join(' / ') + ' 순서입니다. 신화(改)는 신화와 같습니다.'));
    const list = node('ul', 'entry-list unique-options');
    for (const entry of entries) {
      const row = node('li', 'entry-row');
      row.dataset.optionId = entry.id;
      row.append(box('entry-body', node('h3', 'entry-label', entry.name),
        entry.skill && node('p', 'guide-slot', '대응 스킬 · ' + entry.skill)),
        node('p', 'entry-value', entry.value));
      list.append(row);
    }
    section.append(list, provenance(entries[0], character));
    return section;
  }
  function bossMatch(entry) {
    return entry.label === '최저점 보스' || /^약점\s+.+?\s*·\s*강점\s+/.test(str(entry.note));
  }
  function renderPanel(panel, item, tab) {
    if(route.key==='characters' && item.patch==='r110' && window.VoxelFloor150){
      const floor=window.VoxelFloor150;
      if(tab==='150단 빌드'||(tab==='스킬 투자' && route.query.get('기준')!=='이전')){
        const href=buildId=>{
          const params=new URLSearchParams(route.query);params.set('탭',tab);params.set('buildId',buildId);
          return url('characters',item.id,params);
        };
        const body=box('investment-body');panel.append(body);
        floor.mount(body,item.id,route.query.get('buildId'),href);
        if(tab==='스킬 투자')panel.append(link('clear-link','이전 5단 스킬 투자','./tiers/r110/investment-5-'+item.id+'.html'));
        return;
      }
      if(['전용 고유 옵션','장비','스킬·노드 옵션'].includes(tab)){
        const params=new URLSearchParams(route.query);params.set('탭','150단 빌드');
        panel.append(link('detail-tab','150단 장착 · 각인 딜증',url('characters',item.id,params)));
        if(tab==='전용 고유 옵션')panel.append(node('p','scope-note','아래 각인 등급은 이전 100단 상위 편성 기준입니다.'));
      }
    }
    if(['전용 고유 옵션','장비'].includes(tab) && route.key==='characters' && item.patch==='r110' && window.VoxelR110Directory){
      const row=window.VoxelR110Directory.characters.find(r=>r.id===item.id);
      if(row)panel.append(r110HeroOptions(row,tab==='장비'));
      return;
    }
    if (tab === '스킬 투자' && route.key === 'characters') {
      const patch = route.query.get('패치') || 'r110';
      const archive = records('characters').find(c => c.id === item.id && c.patch === 'r108');
      const links = box('patch-links');
      const params = listParams();
      params.set('탭', '스킬 투자');
      if (patch === 'r110') {
        const latest = optionCharacters.get(item.id);
        const page = './tiers/r110/investment-' + (window.VoxelFloor150 && route.query.get('기준')==='이전'?'5-':'') + encodeURIComponent(item.id) + '.html?v=' + latest.investmentVersion;
        const body = box('investment-body');
        body.setAttribute('aria-busy', 'true');
        body.append(link('clear-link', '스킬 투자 자료 열기', page));
        links.append(link('clear-link','스킬 구성 40개','./tiers/r110/builds-' + encodeURIComponent(item.id) + '.html'));
        params.set('탭','스킬·노드 옵션');
        links.append(link('clear-link','스킬·노드 옵션',url('characters',item.id,params)));
        if (archive) {
          params.set('패치','r108');
          params.set('탭','스킬 투자');
          links.append(link('clear-link','이전 r108 투자 자료',url('characters',item.id,params)));
        }
        panel.append(body,links);
        fetch(page).then(response => {
          if (!response.ok) throw Error('투자 자료 응답 오류');
          return response.text();
        }).then(html => {
          const doc = new DOMParser().parseFromString(html,'text/html');
          const source = doc.querySelector('[data-investment][data-patch="r110"]');
          if (source?.dataset.investment !== item.id) throw Error('캐릭터 투자 자료 불일치');
          body.replaceChildren(document.importNode(source,true));
        }).catch(() => {
          body.prepend(node('p','missing-entry','스킬 투자 자료를 불러오지 못했습니다.'));
        }).finally(() => body.removeAttribute('aria-busy'));
      } else {
        if (patch === 'r108' && archive) panel.append(activeSkills(archive));
        else panel.append(node('p','missing-entry',patch + '의 스킬 투자 자료가 없습니다.'));
        params.set('패치','r110');
        links.append(link('clear-link','현행 r110 투자 자료',url('characters',item.id,params)));
        panel.append(links);
      }
      return;
    }
    if (tab === '스킬·노드 옵션') {
      if (!window.VoxelCharacterOptions) {
        panel.append(node('p', '', '스킬·노드 화면을 불러오지 못했습니다. 페이지를 새로고침해 주세요.'));
        return;
      }
      panel.append(window.VoxelCharacterOptions.render(item.id, {
        onCharacterChange(id) {
          const params = listParams();
          params.set('탭', '스킬·노드 옵션');
          location.hash = url('characters', id, params);
        }
      }));
      return;
    }
    if (tab === '근거') { panel.append(evidenceSection(item)); return; }
    switch (tab) {
      case '장비': panel.append(equipmentGuide(item)); break;
      case '전용 고유 옵션': panel.append(exclusiveOptions(item)); break;
      case '스킬 투자': panel.append(activeSkills(item)); break;
      case '전투 지표':
        panel.append(isCurrent(item)
          ? entrySection('고정 편성 추정 지표', array(item.metrics).filter(entry => !bossMatch(entry)), item)
          : entrySection('전투 지표', item.metrics, item));
        break;
      case '보스 상성': panel.append(entrySection('보스별 추정 점수와 상성', array(item.metrics).filter(bossMatch), item)); break;
      case '조합 빌드': panel.append(entrySection('조합 빌드와 운용 조건', item.build, item)); break;
      case '가능 옵션': panel.append(entrySection('가능한 옵션과 적용 조건', item.options, item, 'options')); break;
    }
  }
  function renderDetail(item) {
    const key = route.key;
    const hero = banner(item.name, '', true);
    const heroCopy = hero.querySelector('.hero-copy');
    const tags = box('detail-tags');
    if (key === 'parties') {
      const prefix = isCurrent(item) ? '추정 티어 ' : '티어 ';
      const gradeClass = 'tier-chip ' + rankClass(tier(item));
      const caption = rankClass(tier(item)) === 'rank-other' ? tier(item) : prefix + tier(item);
      tags.append(node('span', gradeClass, caption));
    }
    if (item.role) tags.append(node('span', 'detail-role', roleName(str(item.role))));
    if (key === 'parties') tags.append(node('span', 'detail-role', array(item.members).length + '인 편성'));
    tags.append(badge(item.patch));
    heroCopy.append(tags);
    if (key === 'characters') hero.querySelector('.hero-inner').prepend(avatar(item));
    const content = box('wrap content detail-content');
    if (key !== 'characters' && item.summary) content.append(node('p', 'detail-summary', key === 'parties' ? measurementText(item.summary) : str(item.summary)));
    if (key === 'parties') content.append(partyMembers(item, true));
    const tabNames = item.optionsOnly ? ['스킬·노드 옵션', '스킬 투자'] : key === 'parties' && isCurrent(item) && array(item.metrics).some(bossMatch)
      ? ['전투 지표', '보스 상성', '조합 빌드', '근거'] : [...tabs[key]];
    const requested = route.query.get('탭');
    if(key==='characters' && window.VoxelR110Directory){
      if(item.patch==='r110'){
        tabNames.splice(0,tabNames.length,'장비','전용 고유 옵션','스킬 투자','스킬·노드 옵션');
        if(window.VoxelFloor150)tabNames.unshift('150단 빌드');
        const row=window.VoxelR110Directory.characters.find(c=>c.id===item.id);
        if(row){
          const scores=r110ScoreDetails(row,window.VoxelR110Directory);
          if(window.VoxelFloor150)scores.querySelector('summary').append(' · 이전 5·100단 기준');
          content.append(scores);
        }
      }else if(tabNames.includes('스킬·노드 옵션'))tabNames.splice(tabNames.indexOf('스킬·노드 옵션'),1);
    }
    const current = key === 'characters' && requested === '장착 슬롯' ? '스킬 투자' : requested;
    const active = tabNames.includes(current) ? current : tabNames[0];
    if (requested && requested !== active) {
      const params = new URLSearchParams(route.query);
      params.set('탭', active);
      try { history.replaceState(history.state, '', url(key, item.id, params)); } catch { /* 로컬 문서도 표시할 수 있다. */ }
      route.query = params;
    }
    const nav = node('div', 'detail-tabs');
    nav.setAttribute('role', 'tablist');
    nav.setAttribute('aria-label', item.name + ' 상세 항목');
    tabNames.forEach((name, index) => {
      const params = listParams();
      params.set('탭', name);
      let caption = name;
      if (name === '전투 지표' && isCurrent(item)) caption = '추정 지표';
      const tab = link('detail-tab', caption, url(key, item.id, params));
      tab.id = '상세탭-' + index;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(name === active));
      tab.setAttribute('aria-controls', '상세내용');
      tab.tabIndex = name === active ? 0 : -1;
      nav.append(tab);
    });
    nav.addEventListener('keydown', event => {
      const controls = [...nav.children];
      const index = controls.indexOf(document.activeElement);
      const indices = { ArrowRight: (index + 1) % controls.length, ArrowLeft: (index + controls.length - 1) % controls.length,
        Home: 0, End: controls.length - 1 };
      if (!(event.key in indices)) return;
      event.preventDefault();
      const next = controls[indices[event.key]];
      next.focus();
      next.click();
    });
    const panel = node('div', 'detail-panel');
    panel.id = '상세내용';
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', '상세탭-' + tabNames.indexOf(active));
    panel.tabIndex = 0;
    renderPanel(panel, item, active);
    if (key === 'characters' && active === '스킬·노드 옵션') panel.prepend(link('detail-tab', '스킬·각인·세팅 등급', './tiers/r110/grades-' + encodeURIComponent(item.id) + '.html'));
    content.append(nav, panel);
    main.append(hero, content);
  }

  function comparisonTable(parties) {
    const table = node('table', 'comparison');
    table.append(node('caption', 'sr-only', '두 조합의 편성, 평가 지표와 근거 패치'));
    const head = table.createTHead().insertRow();
    head.append(node('th', '', '비교 항목'));
    parties.forEach(p => {
      const cell = node('th');
      cell.scope = 'col';
      cell.append(link('', p.name, detailUrl('parties', p.id)));
      head.append(cell);
    });
    const body = table.createTBody();
    function addRow(label, cells) {
      const row = body.insertRow();
      const th = node('th', '', label);
      th.scope = 'row';
      row.append(th);
      for (const value of cells) {
        const td = row.insertCell();
        if (value instanceof Node) td.append(value); else td.textContent = value;
      }
    }
    addRow('등급', parties.map(p => node('span', 'tier-chip ' + rankClass(tier(p)),
      isCurrent(p) && rankClass(tier(p)) !== 'rank-other' ? '추정 ' + tier(p) : tier(p))));
    addRow('패치', parties.map(p => badge(p.patch)));
    addRow('인원', parties.map(p => array(p.members).length + '인'));
    addRow('파티 슬롯', parties.map(p => partyMembers(p, true)));
    function compareEntries(field, title) {
      const group = body.insertRow();
      const heading = node('th', 'compare-group', title);
      heading.colSpan = 3;
      group.append(heading);
      // 반복되는 같은 명칭도 원래 순서대로 한 줄씩 비교한다.
      const labels = new Map();
      const entries = parties.map(p => {
        const occurrences = new Map(), rows = new Map();
        for (const e of array(p[field])) {
          if (field === 'metrics' && isCurrent(p) && bossMatch(e)) continue;
          const label = str(e.label) || '항목';
          const series = JSON.stringify([str(e.patch || p.patch), label]);
          const index = occurrences.get(series) || 0;
          occurrences.set(series, index + 1);
          const id = JSON.stringify([series, index]);
          labels.set(id, label);
          rows.set(id, e);
        }
        return rows;
      });
      labels.forEach((label, id) => addRow(label, parties.map((p, i) =>
        entries[i].has(id) ? entryBody(entries[i].get(id), p) : missing)));
      if (!labels.size) addRow(title + ' 기록', parties.map(() => missing));
    }
    compareEntries('metrics', '평가 지표');
    compareEntries('build', '조합 빌드');
    addRow('출처', parties.map(sourceText));
    return table;
  }
  function renderComparison() {
    const parties = partiesSelected().map(id => indexed.parties.get(id));
    const content = box('wrap content');
    if (parties.length === 2) {
      const region = box('comparison-scroll', comparisonTable(parties));
      region.setAttribute('role', 'region');
      region.setAttribute('aria-label', '조합 비교표');
      region.tabIndex = 0;
      content.append(region);
    } else content.append(empty('비교할 조합이 부족합니다', '조합 목록에서 두 편성을 선택해 주세요.'));
    main.append(banner('조합 비교', '각 값의 패치와 평가 조건을 함께 확인하세요.', true), content);
  }
  function renderMatchups() {
    const bosses = records('matchups');
    const content = box('wrap content matchup-content');
    main.append(content);
    const intro = node('header', 'matchup-lead');
    const title = node('h1', '', sections.matchups.title);
    title.tabIndex = -1;
    const copy = box('matchup-copy');
    const patch = window.SOS_MATCHUPS?.patch;
    if (patch) copy.append(badge(patch));
    copy.append(title);
    const rules = window.SOS_MATCHUPS?.legend;
    if (rules?.description) copy.append(node('p', '', rules.description));
    const modifiers = node('dl', 'damage-modifiers');
    for (const key of ['weak', 'strong', 'neutral']) {
      const rule = rules?.[key];
      if (rule) modifiers.append(box('modifier ' + key, node('dt', '', rule.label), node('dd', '', rule.change)));
    }
    if (modifiers.childElementCount) copy.append(modifiers);
    const figure = node('figure', 'matchup-figure');
    const art = node('img');
    art.src = './assets/상성도.png';
    art.alt = '자연·원소·신성·이능·투쟁 다섯 특성의 보스별 상성 예시. 화살표는 각 보스의 약점에서 강점을 가리킵니다.';
    const enlarge = link('diagram-open', '', art.src);
    enlarge.append(art, node('span', 'diagram-zoom', '크게 보기 ↗'));
    figure.append(enlarge, node('figcaption', '', '보스별 예시 · 화살표는 약점 → 강점. 전체 보스의 상성은 아래 표에서 확인하세요.'));
    intro.append(copy, figure);
    content.append(intro);
    if (!bosses.length) {
      content.append(empty('보스 상성 자료가 없습니다', 'data/matchups.js의 보스 목록을 확인해 주세요.'));
      return;
    }
    const panel = node('section', 'results matchup-panel');
    const heading = node('h2', '', '보스별 약점과 강점');
    heading.id = '보스별상성';
    const traitSymbols = { 원소: '♨', 투쟁: '✊︎', 자연: '❧', 신성: '✦', 이능: '◉' };
    function traitChip(name) {
      const glyph = node('span', 'trait-symbol', traitSymbols[name] || '◇');
      glyph.setAttribute('aria-hidden', 'true');
      const chip = node('span', 'trait-chip');
      chip.dataset.trait = name;
      chip.append(glyph, document.createTextNode(name));
      return chip;
    }
    const legend = box('trait-legend');
    const traits = array(window.SOS_MATCHUPS?.traits);
    if (traits.length) {
      legend.setAttribute('aria-label', '특성 기호');
      for (const trait of traits) legend.append(traitChip(trait));
    }
    panel.append(box('results-head', heading, legend));
    const table = node('table', 'matchup-table');
    table.setAttribute('aria-labelledby', heading.id);
    const head = table.createTHead().insertRow();
    for (const title of ['보스', '약점', '강점']) {
      const th = node('th', '', title);
      th.scope = 'col';
      head.append(th);
    }
    const body = table.createTBody();
    for (const boss of bosses) {
      const row = body.insertRow();
      const name = node('th', '', boss.name);
      name.scope = 'row';
      row.append(name);
      for (const traits of [boss.weak, boss.strong]) {
        const group = box('boss-traits');
        for (const trait of array(traits)) group.append(traitChip(trait));
        if (!group.childElementCount) group.append(node('span', 'stat-basis', '기록 없음'));
        row.insertCell().append(group);
      }
    }
    panel.append(table);
    const sources = array(window.SOS_MATCHUPS?.sources);
    if (sources.length) {
      const details = node('details', 'matchup-sources');
      details.append(node('summary', '', '상성 자료 출처'));
      for (const source of sources) details.append(node('p', '', [source.title, source.scope].filter(Boolean).join(' · ')));
      panel.append(details);
    }
    content.append(panel);
    live.textContent = '보스 상성 ' + bosses.length + '종';
  }
  function render(focus = false, sameItem = false) {
    main.replaceChildren();
    const key = route.key, original = indexed[key].get(route.id);
    const investmentPatch = route.query.get('패치') || 'r110';
    const currentOption = key === 'characters' && investmentPatch === 'r110'
      ? optionCharacters.get(route.id) : null;
    const item = currentOption ? {...currentOption,portrait:original?.portrait} : key==='characters' && original?.patch!==investmentPatch ? null : original;
    const comparing = key === 'parties' && !route.id && route.query.get('보기') === '비교';
    const screenItems = route.id ? (item ? [item] : []) : (comparing ? partiesSelected().map(id => indexed.parties.get(id)) : records(key));
    showEdition(screenItems);
    document.querySelectorAll('[data-menu]').forEach(a => {
      if (a.dataset.menu === (key==='parties'?'characters':key)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if (key === 'parties' && !window.VoxelR110Directory && !records(key).length) {
      const title = '조합 추천 준비 중';
      main.append(banner(title, '최종 결과가 확정되면 추천 편성을 공개합니다.'),box('wrap content',link('back-link','r110 100단 파티 순위','./tiers/r110/party.html')));
      live.textContent = title;
    } else if (key==='parties' && window.VoxelR110Directory) {
      const heroes=window.VoxelPatchRankings.map(h=>({...h,portrait:indexed.characters.get(h.id)?.portrait}));
      r110DirectoryRoute(window.VoxelR110Directory,heroes,true);
    } else if (key === 'matchups') renderMatchups();
    else if (route.id && !item) {
      main.append(banner('항목을 찾을 수 없습니다', '주소나 해당 패치의 자료 수록 여부를 확인해 주세요.', true));
    } else if (route.id) renderDetail(item);
    else if (comparing) renderComparison();
    else if (key === 'characters') renderCharacters();
    else renderList();
    document.title = location.hash ? main.querySelector('h1').textContent + ' | ' + siteTitle : siteTitle;
    if (focus) {
      if (sameItem) main.querySelector('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
      else {
        main.querySelector('h1').focus({ preventScroll: true });
        window.scrollTo(0, 0);
      }
    }
  }
  window.addEventListener('hashchange', () => {
    const last = route;
    route = readRoute();
    listPosition=history.state?.voxelPosition || listPosition;
    const returning=listPosition && last.id && listPosition.url===url(route.key,route.id,route.query);
    render(!returning, Boolean(last.id && route.key === last.key && route.id === last.id));
    if (returning) {
      const card = [...main.querySelectorAll('[data-record-id]')].find(el =>
        el.dataset.recordId === listPosition.id && (el.dataset.origin || '') === listPosition.origin);
      const directory = card?.closest('details');
      if (directory) directory.open = true;
      card?.focus({ preventScroll: true });
      window.scrollTo(0, listPosition.y);
      listPosition = null;
    }
  });
  main.addEventListener('click', event => {
    const card = event.target.closest('[data-record-id]');
    if (card && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      listPosition={url:url(route.key,route.id,route.query),id:card.dataset.recordId,origin:card.dataset.origin||'',y:window.scrollY};
      history.replaceState({...history.state,voxelPosition:listPosition},'');
    }
  });
  document.querySelector('.skip-link').addEventListener('click', event => {
    event.preventDefault();
    main.focus();
  });
  fillNavigation();
  render();
})();
