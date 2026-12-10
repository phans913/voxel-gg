const numbers = new Intl.NumberFormat('ko-KR', { maximumSignificantDigits: 10 });
const displayDps = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const signedDps = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0, signDisplay:'exceptZero' });
const signed = new Intl.NumberFormat('ko-KR', { maximumSignificantDigits: 10, signDisplay: 'exceptZero' });

function valueCell(row, dps, damage) {
  const cell = row.insertCell();
  if (!Number.isFinite(dps)) { cell.textContent = '미산출'; return; }
  cell.textContent = displayDps.format(dps);
  if (Number.isFinite(damage)) {
    const total = document.createElement('small');
    total.textContent = '누적 ' + numbers.format(damage);
    cell.append(total);
  }
}

// Each candidate contains only the two windows from its own matched comparison.
export function windowTable(title, candidates, ranked = false) {
  const container = document.createElement('div');
  container.className = 'dps-scroll comparison-scroll';
  container.setAttribute('role', 'region');
  container.setAttribute('aria-label', title);
  container.tabIndex = 0;
  const table = document.createElement('table');
  table.className = 'comparison';
  table.createCaption().textContent = title;
  const head = table.createTHead().insertRow();
  for (const label of [ranked ? '순위 · 옵션' : '콘텐츠', '시간', '기준 A DPS', '후보 B DPS', 'DPS 차이', '증감률']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = label;
    head.append(th);
  }
  for (const candidate of candidates) {
    const body = table.createTBody();
    for (const seconds of [30, 120]) {
      const row = body.insertRow();
      if (seconds === 30) {
        const label = document.createElement('th');
        label.scope = 'rowgroup';
        label.rowSpan = 2;
        label.textContent = (ranked ? (Number.isInteger(candidate.rank) ? candidate.rank + '위' : '순위 미산출') + ' · ' : '') + candidate.label;
        if (candidate.amount) {
          const amount = document.createElement('small');
          amount.textContent = candidate.amount;
          label.append(amount);
        }
        row.append(label);
        row.className = 'candidate';
      }
      const duration = document.createElement('th');
      duration.scope = 'row';
      duration.textContent = seconds + '초';
      row.append(duration);
      const metric = candidate.windows?.[seconds];
      valueCell(row, metric?.beforeDps, metric?.beforeDamage);
      valueCell(row, metric?.afterDps, metric?.afterDamage);
      row.insertCell().textContent = Number.isFinite(metric?.deltaDps) ? signedDps.format(metric.deltaDps) : '미산출';
      const percent = row.insertCell();
      if (metric?.rateStatus === 'zeroBaseline') percent.textContent = '정의되지 않음 · 기준 피해 0';
      else if (!Number.isFinite(metric?.changePct)) percent.textContent = '미산출';
      else {
        const direction = metric.deltaDps > 0 ? '증가' : metric.deltaDps < 0 ? '감소' : '변화 없음';
        percent.textContent = signed.format(metric.changePct) + '% · ' + direction;
      }
    }
  }
  container.append(table);
  return container;
}
