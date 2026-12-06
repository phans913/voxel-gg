(() => {
  'use strict';

  // Embed in the character detail tab named 스킬·노드 옵션.
  // index.html registers ./character-options.css and the deferred ./character-options.js.
  // <link rel="voxel-character-options" href="./data/character-options-r110.js">
  // lets the existing release packager discover the lazy data asset.
  // For #캐릭터/{id}?탭=스킬·노드 옵션, register this tab in tabs.characters.
  // In renderPanel(panel, item, tab), append VoxelCharacterOptions.render(item.id, {
  //   onCharacterChange(id) {
  //     const params = listParams();
  //     params.set('탭', '스킬·노드 옵션');
  //     location.hash = url('characters', id, params);
  //   }
  // }).
  // The host's route resolves indexed.characters before rendering any tab. Include batty (배티).
  // Three roster names changed without changing IDs: ruri=천루리, narang=묘나랑, yuri=천유리.
  const asset = new URL('./data/character-options-r110.js', document.currentScript.src);
  const groups = ['스킬', '스킬 갈림', '패시브', '공용 성장 노드'];
  let pending;

  function catalog() {
    if (window.VoxelCharacterOptionsR110?.patch === 'r110') {
      return Promise.resolve(window.VoxelCharacterOptionsR110);
    }
    if (!pending) {
      pending = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        const fail = () => reject(new Error('r110 스킬·노드 자료를 불러오지 못했습니다.'));
        script.src = asset.href;
        script.onload = () => window.VoxelCharacterOptionsR110?.patch === 'r110'
          ? resolve(window.VoxelCharacterOptionsR110) : fail();
        script.onerror = fail;
        document.head.append(script);
      }).catch(error => { pending = undefined; throw error; });
    }
    return pending;
  }

  function el(tag, text, cls) {
    const item = document.createElement(tag);
    if (text !== undefined) item.textContent = text;
    if (cls) item.className = cls;
    return item;
  }
  function makeButton(text, click) {
    const item = el('button', text);
    item.type = 'button'; item.className = 'detail-tab';
    item.addEventListener('click', click);
    return item;
  }
  function field(caption, input) {
    const label = el('label', undefined, input.type === 'search' ? 'vco-field search-box' : 'vco-field select-box ranked-select');
    label.append(el('span', caption), input);
    return label;
  }
  function detailsList(parent, lines) {
    if (!lines.length) return;
    const list = el('ul', undefined, 'vco-effects');
    for (const line of lines) list.append(el('li', line));
    parent.append(list);
  }
  function selectedRank(min, max) {
    const select = el('select');
    for (let i = min; i <= max; i++) select.add(new Option(i + '랭크', i));
    return select;
  }
  function valuesAt(skill, rank, branch) {
    const [s, e, m] = skill.ranks[rank - 1][branch];
    return { summary: skill.summaries[s], effects: skill.effects[e], metrics: skill.metrics[m] };
  }
  function metricTable(container, leftLabel, left, rightLabel, right) {
    if (!left.length && !right?.length) return;
    const table = el('table', undefined, 'vco-table comparison');
    const caption = table.createCaption();
    caption.textContent = '효과 수치';
    const header = table.createTHead().insertRow();
    for (const title of right ? ['항목', leftLabel, rightLabel] : ['항목', leftLabel]) {
      const th = el('th', title);
      th.scope = 'col';
      header.append(th);
    }
    // Some skills repeat a metric label for successive hits. Pair equal occurrences in game order.
    function keyed(rows) {
      const seen = new Map();
      return new Map(rows.map(([label, value]) => {
        const occurrence = seen.get(label) || 0;
        seen.set(label, occurrence + 1);
        return [JSON.stringify([label, occurrence]), { label, value }];
      }));
    }
    const a = keyed(left), b = keyed(right || []);
    const tbody = table.createTBody();
    for (const key of new Set([...a.keys(), ...b.keys()])) {
      const first = a.get(key), second = b.get(key);
      const row = tbody.insertRow();
      const title = el('th', (first || second).label);
      title.scope = 'row';
      row.append(title);
      row.insertCell().textContent = first?.value ?? '—';
      if (right) {
        row.insertCell().textContent = second?.value ?? '—';
        if (first?.value !== second?.value) row.className = 'vco-changed';
      }
    }
    container.append(table);
  }

  function skillDetail(parent, skill, fixedBranch, cost) {
    const maximum = skill.ranks.length;
    const rank = selectedRank(fixedBranch ? skill.single : 1, maximum); rank.value = String(maximum);
    const branch = el('select'), compare = el('select');
    let chosen = fixedBranch || 'base';
    let comparison = fixedBranch ? 'base' : 'next';
    const labels = { base: '미선택' };
    skill.variants.forEach((v, i) => { labels['AB'[i]] = 'AB'[i] + ' · ' + v.name; });
    labels.AB = 'A+B · 둘 다 적용';
    const meta = [skill.kind, ...skill.tags];
    
    parent.append(el('p', meta.join(' · '), 'vco-meta scope-note'),
      el('h3', fixedBranch ? skill.variants[fixedBranch === 'A' ? 0 : 1].name : skill.name));
    if (fixedBranch) parent.append(el('p', skill.name + ' · 갈림 ' + fixedBranch, 'vco-sub'));

    const controls = el('div', undefined, 'vco-controls');
    if (maximum > 1) controls.append(field('스킬 랭크', rank));
    if (skill.variants.length && !fixedBranch) controls.append(field('적용할 갈림', branch));
    const comparisonField = field('비교 대상', compare);
    controls.append(comparisonField);
    if (maximum > 1) parent.append(controls);
    const body = el('div');
    parent.append(body);

    function paint() {
      const r = Number(rank.value);
      const modes = skill.ranks[r - 1];
      if (!(chosen in modes)) chosen = 'base';
      branch.replaceChildren();
      for (const key of ['base', 'A', 'B', 'AB']) {
        if (key in modes) branch.add(new Option(labels[key], key));
      }
      branch.value = chosen;
      branch.disabled = branch.length === 1;
      compare.replaceChildren();
      if (r < maximum) compare.add(new Option('다음 랭크', 'next'));
      if (chosen !== 'base') compare.add(new Option('같은 랭크 · 갈림 미선택', 'base'));
      comparisonField.hidden = compare.length < 2;
      const activeComparison = [...compare.options].some(o => o.value === comparison) ? comparison : compare.value;
      compare.value = activeComparison;
      const current = valuesAt(skill, r, chosen);
      const other = activeComparison === 'base' ? valuesAt(skill, r, 'base')
        : activeComparison === 'next' ? valuesAt(skill, r + 1, chosen) : null;
      const currentLabel = maximum === 1 ? '기본 수치' : r + '랭크' + (chosen === 'base' ? '' : ' · ' + chosen);
      const otherLabel = activeComparison === 'base' ? r + '랭크 · 미선택' : (r + 1) + '랭크';
      body.replaceChildren(el('p', current.summary, 'vco-summary'));
      detailsList(body, current.effects);
      if (skill.variants.length && r >= skill.single) {
        const list = el('dl', undefined, 'vco-branches');
        const showRank = Math.max(skill.single, r);
        skill.variants.forEach((v, i) => {
          const key = 'AB'[i];
          if (fixedBranch && key !== fixedBranch) return;
          const line = el('div');
          const dt = el('dt', labels[key]);
          if (chosen.includes(key) && chosen !== 'base') dt.append(el('small', '적용 중'));
          line.append(dt, el('dd', v.gist[showRank - skill.single]));
          list.append(line);
        });
        
        body.append(list);
      }
      metricTable(body, currentLabel, current.metrics, otherLabel, other?.metrics);
      if (other && (other.summary !== current.summary ||
          JSON.stringify(other.effects) !== JSON.stringify(current.effects))) {
        const diff = el('details', undefined, 'vco-diff');
        diff.append(el('summary', otherLabel + ' 효과 원문'), el('p', other.summary));
        detailsList(diff, other.effects);
        body.append(diff);
      }
    }
    rank.addEventListener('change', paint);
    branch.addEventListener('change', () => { chosen = branch.value; paint(); });
    compare.addEventListener('change', () => { comparison = compare.value; paint(); });
    paint();
  }

  function nodeDetail(parent, item, model, shared) {
    const max = item.ranks.length - 1;
    if (shared) {
      const group = model.branches.find(([id]) => id === item.branch)[1];
      const ring = model.rings[item.ring] + ' 고리';
      parent.append(el('p', '공용 성장 노드 · ' + group + ' · ' + ring, 'vco-meta scope-note'), el('h3', item.name));
      const conditions = [];
      if (item.ring > 0) conditions.push('모든 가지의 안쪽 고리에 별 ' + model.innerTotal + '개 투자');
      if (item.need > 0) conditions.push(group + ' 가지 ' + ring + '에 별 ' + item.need + '개 투자');
      parent.append(el('p', (conditions.length ? conditions.join(' 후 ') + ' 시 해금' : '처음부터 열림') +
        ' · 랭크당 별 ' + item.cost + '개', 'vco-rule'));
    } else {
      parent.append(el('p', '캐릭터 패시브 · ' + item.condition, 'vco-meta scope-note'), el('h3', item.name));
    }
    parent.append(el('p', item.summary, 'vco-summary'));
    if (!shared && item.description && item.description !== item.summary) {
      parent.append(el('p', item.description, 'vco-sub'));
    }
    const rank = selectedRank(0, max);
    rank.value = String(Math.min(1, max));
    const output = el('div');
    const controls = el('div', undefined, 'vco-controls');
    controls.append(field('투자 랭크', rank));
    parent.append(controls, output);
    function rows(r) {
      if (!shared) return item.ranks[r];
      if (item.kind === 'once') return [['효과', r === 0 ? '미습득' : '습득']];
      return [['누적 효과', item.ranks[r]]];
    }
    function paint() {
      const r = Number(rank.value);
      output.replaceChildren();
      metricTable(output, r + '랭크', rows(r), (r + 1) + '랭크', r < max ? rows(r + 1) : null);
    }
    rank.addEventListener('change', paint);
    paint();
  }

  const normalize = text => text.normalize('NFKC').toLocaleLowerCase('ko').replace(/\s+/g, '');
  function entries(hero, model) {
    const searchable = (key, name, context, terms, draw) => ({
      key, name, context, query: normalize([name, context, ...terms].join(' ')), draw
    });
    const skills = hero.skills.map(s => searchable(s.id, s.name, s.kind,
      [...s.tags, ...s.summaries, ...s.effects.flat(), ...s.metrics.flat(2), ...s.variants.map(v => v.name)],
      pane => skillDetail(pane, s, '', hero.variantCost)));
    const branches = hero.skills.flatMap(s => s.variants.map((v, i) => {
      const letter = 'AB'[i];
      return searchable(s.id + '/' + letter, v.name, s.name + ' · ' + letter, v.gist,
        pane => skillDetail(pane, s, letter, hero.variantCost));
    }));
    const passives = hero.passives.map(p => searchable(p.id, p.name, p.condition,
      [p.summary, p.description, ...p.ranks.flat(2)], pane => nodeDetail(pane, p, model, false)));
    const nodes = model.nodes.map(n => {
      const group = model.branches.find(([id]) => id === n.branch)[1];
      return searchable(n.id, n.name, group + ' · ' + model.rings[n.ring] + ' 고리',
        [n.summary, ...n.ranks], pane => nodeDetail(pane, n, model, true));
    });
    return [skills, branches, passives, nodes];
  }

  function addOptionIcon(parent,key) {
    const span = el('span',undefined,'r110-art art-'+key.replace(/\/([AB])$/, (_,branch)=>branch.toLowerCase()));
    span.setAttribute('aria-hidden','true');
    parent.prepend(span);
  }
  function mount(root, model, initialId, onCharacterChange) {
    let hero = model.heroes.find(item => item.id === initialId);
    let items = hero ? entries(hero, model) : [];
    let category = 0, selected = '';
    const header = el('header', undefined, 'vco-head results-title');
    header.append(el('h2', '스킬·노드 옵션'), el('span', model.patch + ' · v' + model.version));
    const pickHero = el('select');
    if (!hero) pickHero.add(new Option('캐릭터 선택', ''));
    for (const h of [...model.heroes].sort((a, b) => a.name.localeCompare(b.name, 'ko'))) {
      pickHero.add(new Option(h.name, h.id));
    }
    pickHero.value = hero?.id || '';
    const search = el('input');
    search.type = 'search';
    search.placeholder = '이름이나 효과 입력';
    const filters = el('div', undefined, 'vco-filters');
    filters.append(field('캐릭터', pickHero), field('선택한 분류에서 검색', search));
    const nav = el('div', undefined, 'vco-groups detail-tabs');
    nav.setAttribute('role', 'group');
    nav.setAttribute('aria-label', '옵션 분류');
    const status = el('p', undefined, 'vco-status');
    status.setAttribute('role', 'status');
    const choices = el('div', undefined, 'vco-choices');
    choices.setAttribute('role', 'group');
    choices.setAttribute('aria-label', '옵션 목록');
    const mobile = el('select'), mobileField = field('옵션 선택', mobile);
    mobileField.classList.add('vco-mobile');
    const article = el('article', undefined, 'vco-reading entry-section');
    const layout = el('div', undefined, 'vco-layout');
    layout.append(choices, mobileField, article);
    const source = el('p', '출처 · 복셀피아 v' + model.version +
      ' 게임 내 스킬 상세와 성장 노드. 스킬 수치는 장비 보정 전 기준입니다.', 'vco-source scope-note');
    root.replaceChildren(header, filters, nav, status, layout, source);

    function paintDetail(rows) {
      const item = rows.find(row => row.key === selected);
      article.replaceChildren();
      if (item) {
        item.draw(article);
        if (category < 3) addOptionIcon(article.querySelector('h3'),item.key);
      }
      article.hidden = !item;
      for (const btn of choices.children) btn.setAttribute('aria-pressed', String(btn.dataset.key === selected));
      mobile.value = selected;
    }
    function filter() {
      nav.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === category)));
      const query = normalize(search.value.trim());
      const rows = (items[category] || []).filter(row => row.query.includes(query));
      if (!rows.some(row => row.key === selected)) selected = rows[0]?.key || '';
      status.textContent = !hero ? '이 캐릭터의 r110 원본 자료가 없습니다. 캐릭터를 선택하세요.'
        : !rows.length ? '일치하는 옵션이 없습니다. 다른 이름이나 효과로 검색하세요.'
        : [category === 3 ? '전 캐릭터 공용' : hero.name, groups[category], rows.length + '개'].join(' · ');
      choices.replaceChildren();
      mobile.replaceChildren();
      for (const item of rows) {
        const btn = makeButton('', () => { selected = item.key; paintDetail(rows); });
        btn.dataset.key = item.key;
        btn.append(el('span', item.name), el('small', item.context));
        if (category < 3) addOptionIcon(btn,item.key);
        choices.append(btn);
        mobile.add(new Option(item.name + ' · ' + item.context, item.key));
      }
      mobile.onchange = () => { selected = mobile.value; paintDetail(rows); };
      layout.hidden = !rows.length;
      paintDetail(rows);
    }
    groups.forEach((title, i) => nav.append(makeButton(title, () => {
      if (category === i) return;
      category = i;
      search.value = '';
      selected = '';
      filter();
    })));
    search.addEventListener('input', filter);
    pickHero.addEventListener('change', () => {
      if (!pickHero.value) return;
      if (onCharacterChange) { onCharacterChange(pickHero.value); return; }
      hero = model.heroes.find(person => person.id === pickHero.value);
      items = entries(hero, model);
      selected = search.value = '';
      filter();
    });
    filter();
  }

  function render(characterId, { onCharacterChange } = {}) {
    const root = el('section', undefined, 'vco-panel entry-section');
    root.setAttribute('aria-label', 'r110 스킬·노드 옵션');
    function load() {
      root.setAttribute('aria-busy', 'true');
      root.replaceChildren(el('p', 'r110 스킬·노드 자료를 불러오는 중입니다.'));
      catalog().then(model => mount(root, model, characterId, onCharacterChange))
        .catch(error => root.replaceChildren(el('p', error.message), makeButton('다시 불러오기', load)))
        .finally(() => root.removeAttribute('aria-busy'));
    }
    load();
    return root;
  }
  window.VoxelCharacterOptions = Object.freeze({ render });
})();
