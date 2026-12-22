const WORKBOOK_URL = new URL('../Data_dashboard.xlsx', import.meta.url);
const MONTHLY_ROWS_START = 4;
const MASTER_ROWS_START = 4;
const WORST_ROWS_START = 4;
const PROD_COLORS = ['#D62828', '#374151', '#2563EB', '#059669', '#D97706'];
const BREAKDOWN_THRESHOLDS = Object.freeze({
  timeMinutes: { high: null, low: null },
  frequency: { high: null, low: null }
});

const state = {
  data: null,
  charts: new Map(),
  reliabilityPage: {
    summary: { page: 1, pageSize: 10, sortKey: 'machineId', direction: 'asc' },
    worst: { page: 1, pageSize: 10, sortKey: 'downTime', direction: 'desc' }
  }
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function numeric(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function clean(value) {
  return String(value ?? '').trim();
}

function excelDateToMonth(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86400000).toISOString().slice(0, 7);
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 7);
}

function readWorkbookRows(sheet, startIndex) {
  return window.XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    raw: true,
    defval: null,
    blankrows: false
  }).slice(startIndex);
}

export async function fetchMachineReliabilityData() {
  if (!window.XLSX) throw new Error('Excel reader is unavailable. Reload the page and try again.');
  const response = await fetch(WORKBOOK_URL, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Unable to load ${WORKBOOK_URL.pathname} (HTTP ${response.status}).`);

  const workbook = window.XLSX.read(await response.arrayBuffer(), { type: 'array', cellDates: false });
  const sheet = workbook.Sheets.Callsystem_Reliability;
  if (!sheet) throw new Error('The workbook does not contain a Callsystem_Reliability sheet.');

  const monthly = readWorkbookRows(sheet, MONTHLY_ROWS_START)
    .filter(row => row[1] !== null && row[1] !== undefined && row[2])
    .map(row => ({
      month: excelDateToMonth(row[1]),
      prod: clean(row[2]),
      loadingTimeMinutes: numeric(row[3]),
      breakdownTimeMinutes: numeric(row[4]),
      frequency: numeric(row[5])
    }))
    .filter(row => row.month && row.prod);

  const machines = readWorkbookRows(sheet, MASTER_ROWS_START)
    .filter(row => row[11] !== null && row[11] !== undefined && clean(row[11]))
    .map(row => ({
      machineId: clean(row[11]),
      machineName: clean(row[12]),
      location: clean(row[13]),
      line: clean(row[14]),
      maker: clean(row[15]) === '0' ? '' : clean(row[15])
    }));

  const worstApril = readWorkbookRows(sheet, WORST_ROWS_START)
    .filter(row => row[22] !== null && row[22] !== undefined && clean(row[22]))
    .map(row => ({
      prod: clean(row[22]),
      section: clean(row[23]),
      line: clean(row[24]),
      machineId: clean(row[25]),
      downTime: numeric(row[26]),
      frequency: numeric(row[27]),
      machineType: clean(row[28]),
      maker: clean(row[29]) === '0' ? '' : clean(row[29])
    }));

  return { monthly, machines, worstApril };
}

function selectedValue(id) {
  return document.getElementById(id)?.value || 'ALL';
}

function fillSelect(id, values, allLabel) {
  const select = document.getElementById(id);
  const previous = select.value;
  const unique = [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
  select.innerHTML = `<option value="ALL">${escapeHtml(allLabel)}</option>` +
    unique.map(value => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join('');
  select.value = unique.includes(previous) ? previous : 'ALL';
}

function populateFilters() {
  const months = [...new Set(state.data.monthly.map(row => row.month))].sort();
  const minMonth = months[0] || '';
  const maxMonth = months[months.length - 1] || '';
  const minYear = minMonth.slice(0, 4);
  const maxYear = maxMonth.slice(0, 4);

  ['reliabilityFromMonth', 'reliabilityToMonth'].forEach(id => {
    const input = document.getElementById(id);
    input.min = minMonth;
    input.max = maxMonth;
  });
  if (!document.getElementById('reliabilityFromMonth').value) document.getElementById('reliabilityFromMonth').value = minMonth;
  if (!document.getElementById('reliabilityToMonth').value) document.getElementById('reliabilityToMonth').value = maxMonth;

  fillSelect('reliabilityProdFilter', state.data.monthly.map(row => row.prod), 'All PROD');
  fillSelect('reliabilitySectionFilter', state.data.worstApril.map(row => row.section), 'All Sections');
  fillSelect('reliabilityLocationFilter', state.data.machines.map(row => row.location), 'All Locations');
  fillSelect('reliabilityMakerFilter', [
    ...state.data.machines.map(row => row.maker),
    ...state.data.worstApril.map(row => row.maker)
  ], 'All Makers');

  ['Summary', 'Worst', 'Loading'].forEach(prefix => {
    const month = document.getElementById(`reliability${prefix}Month`);
    const year = document.getElementById(`reliability${prefix}Year`);
    const from = document.getElementById(`reliability${prefix}From`);
    const to = document.getElementById(`reliability${prefix}To`);
    [month, from, to].forEach(input => {
      input.min = minMonth;
      input.max = maxMonth;
    });
    if (!month.value) month.value = maxMonth;
    if (!year.value) year.value = maxYear;
    if (!from.value) from.value = minMonth;
    if (!to.value) to.value = maxMonth;
    if (year.min !== minYear) year.min = minYear || '2000';
    if (year.max !== maxYear) year.max = maxYear || '2100';
  });
  updateReliabilityDataNotice(minMonth, maxMonth);
}

function updateReliabilityDataNotice(minMonth, maxMonth) {
  const notice = document.getElementById('reliabilityDataNotice');
  if (!state.data || !notice) return;
  notice.textContent =
    `Source: Data_dashboard.xlsx · Callsystem_Reliability. Monthly aggregate coverage: ${minMonth || '-'} to ${maxMonth || '-'}. ` +
    `${state.data.monthly.length} monthly PROD records, ${state.data.machines.length} machine identity records, ` +
    `${state.data.worstApril.length} April summary rows. The April source has no year/date field.`;
}

function monthlyRows() {
  const from = document.getElementById('reliabilityFromMonth').value;
  const to = document.getElementById('reliabilityToMonth').value;
  const prod = selectedValue('reliabilityProdFilter');
  return state.data.monthly.filter(row =>
    (!from || row.month >= from) &&
    (!to || row.month <= to) &&
    (prod === 'ALL' || row.prod === prod)
  );
}

function tableScope() {
  return {
    prod: selectedValue('reliabilityProdFilter'),
    section: selectedValue('reliabilitySectionFilter'),
    location: selectedValue('reliabilityLocationFilter'),
    maker: selectedValue('reliabilityMakerFilter')
  };
}

function machineById() {
  return new Map(state.data.machines.map(machine => [machine.machineId, machine]));
}

function filteredWorstRows(rows, search = '') {
  const filters = tableScope();
  const machines = machineById();
  const query = search.trim().toLocaleLowerCase();
  return rows.filter(row => {
    const master = machines.get(row.machineId);
    const maker = master?.maker || row.maker;
    const location = master?.location || '';
    const searchable = `${row.machineId} ${master?.machineName || ''} ${row.machineType}`.toLocaleLowerCase();
    return (filters.prod === 'ALL' || row.prod === filters.prod) &&
      (filters.section === 'ALL' || row.section === filters.section) &&
      (filters.location === 'ALL' || location === filters.location) &&
      (filters.maker === 'ALL' || maker === filters.maker) &&
      (!query || searchable.includes(query));
  });
}

function periodRows(prefix, rows, supportsDate) {
  const period = selectedValue(`reliability${prefix}Period`);
  if (period === 'ALL') return rows;
  if (!supportsDate || period === 'DAILY' || period === 'WEEKLY') return [];
  if (period === 'MONTHLY') {
    const month = document.getElementById(`reliability${prefix}Month`).value;
    return month ? rows.filter(row => row.month === month) : [];
  }
  if (period === 'YEARLY') {
    const year = document.getElementById(`reliability${prefix}Year`).value;
    return year ? rows.filter(row => row.month.startsWith(year)) : [];
  }
  if (period === 'CUSTOM') {
    const from = document.getElementById(`reliability${prefix}From`).value;
    const to = document.getElementById(`reliability${prefix}To`).value;
    return rows.filter(row => (!from || row.month >= from) && (!to || row.month <= to));
  }
  return [];
}

function periodDetail(prefix, supportsDate) {
  const period = selectedValue(`reliability${prefix}Period`);
  if (period === 'ALL') {
    return supportsDate
      ? 'All available monthly aggregate data.'
      : 'All available source period: April summary (year unavailable).';
  }
  if (period === 'DAILY' || period === 'WEEKLY') {
    return 'Unavailable: the current source provides monthly aggregates only.';
  }
  if (!supportsDate) {
    return 'Unavailable: the April summary source has no year/date field.';
  }
  if (period === 'MONTHLY') return `Monthly: ${document.getElementById(`reliability${prefix}Month`).value || '-'}`;
  if (period === 'YEARLY') return `Yearly accumulation: ${document.getElementById(`reliability${prefix}Year`).value || '-'}`;
  if (period === 'CUSTOM') {
    const from = document.getElementById(`reliability${prefix}From`).value;
    const to = document.getElementById(`reliability${prefix}To`).value;
    return `Custom range: ${from || '-'} to ${to || '-'}`;
  }
  return '';
}

function updatePeriodControls(prefix) {
  const period = selectedValue(`reliability${prefix}Period`);
  document.getElementById(`reliability${prefix}Month`).classList.toggle('hidden', period !== 'MONTHLY');
  document.getElementById(`reliability${prefix}Year`).classList.toggle('hidden', period !== 'YEARLY');
  document.getElementById(`reliability${prefix}From`).classList.toggle('hidden', period !== 'CUSTOM');
  document.getElementById(`reliability${prefix}To`).classList.toggle('hidden', period !== 'CUSTOM');
}

function formatNumber(value, maximumFractionDigits = 0) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits }).format(value);
}

function formatDuration(minutes) {
  return `${formatNumber(minutes / 60, 1)} h (${formatNumber(minutes)} min)`;
}

function sum(rows, key) {
  return rows.reduce((total, row) => total + numeric(row[key]), 0);
}

function renderKpis(rows) {
  const available = rows.length > 0;
  document.getElementById('reliabilityKpiBreakdowns').textContent = available ? formatNumber(sum(rows, 'frequency')) : '-';
  document.getElementById('reliabilityKpiDowntime').textContent = available ? formatDuration(sum(rows, 'breakdownTimeMinutes')) : '-';
  document.getElementById('reliabilityKpiDowntimeDetail').textContent = available
    ? 'Source: Breakdown_Time_min'
    : 'No monthly data for the current filters.';
  document.getElementById('reliabilityKpiOperating').textContent = available ? formatDuration(sum(rows, 'loadingTimeMinutes')) : '-';
  document.getElementById('reliabilityKpiOperatingDetail').textContent = available
    ? 'Source: Loading_Time_min'
    : 'No monthly data for the current filters.';
}

function disposeCharts() {
  state.charts.forEach(chart => chart.destroy());
  state.charts.clear();
}

function chartTheme() {
  const dark = document.body.classList.contains('dark-mode');
  return {
    text: dark ? '#E5E7EB' : '#374151',
    grid: dark ? '#374151' : '#E5E7EB'
  };
}

function chartBaseOptions() {
  const theme = chartTheme();
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { intersect: false, mode: 'index' },
    plugins: {
      legend: { labels: { color: theme.text, usePointStyle: true, boxWidth: 8 } },
      tooltip: { enabled: true }
    },
    scales: {
      x: { ticks: { color: theme.text }, grid: { color: theme.grid } },
      y: { beginAtZero: true, ticks: { color: theme.text }, grid: { color: theme.grid } }
    }
  };
}

function showChartEmpty(canvasId, emptyId, empty) {
  const canvas = document.getElementById(canvasId);
  const emptyElement = document.getElementById(emptyId);
  if (canvas) canvas.classList.toggle('hidden', empty);
  if (emptyElement) emptyElement.classList.toggle('hidden', !empty);
}

function renderGauge(rows) {
  const loading = sum(rows, 'loadingTimeMinutes');
  const breakdown = sum(rows, 'breakdownTimeMinutes');
  const valid = rows.length > 0 && loading + breakdown > 0;
  showChartEmpty('reliabilityGaugeChart', 'reliabilityGaugeEmpty', !valid);
  if (!valid) return;
  const share = loading / (loading + breakdown) * 100;
  const dark = document.body.classList.contains('dark-mode');
  const centerLabel = {
    id: 'reliabilityGaugeCenterLabel',
    afterDraw(chart) {
      const { ctx, chartArea } = chart;
      if (!chartArea) return;
      const arc = chart.getDatasetMeta(0)?.data?.[0];
      const centerX = arc ? arc.x : (chartArea.left + chartArea.right) / 2;
      const centerY = arc ? arc.y : (chartArea.top + chartArea.bottom) / 2;
      ctx.save();
      ctx.fillStyle = chartTheme().text;
      ctx.font = '700 24px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${formatNumber(share, 1)}%`, centerX, centerY);
      ctx.restore();
    }
  };
  const chart = new Chart(document.getElementById('reliabilityGaugeChart').getContext('2d'), {
    type: 'doughnut',
    data: {
      labels: ['Loading Time Share', 'Breakdown Time Share'],
      datasets: [{
        data: [share, Math.max(0, 100 - share)],
        backgroundColor: ['#D62828', dark ? '#374151' : '#E5E7EB'],
        borderWidth: 0,
        hoverOffset: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      rotation: 225,
      circumference: 270,
      cutout: '76%',
      plugins: {
        legend: { position: 'bottom', labels: { color: chartTheme().text, usePointStyle: true, boxWidth: 8 } },
        tooltip: { callbacks: { label: item => `${item.label}: ${formatNumber(item.raw, 1)}%` } }
      }
    },
    plugins: [centerLabel]
  });
  state.charts.set('reliabilityGaugeChart', chart);
}

function renderTimeChart(rows) {
  const valid = rows.length > 0 && (sum(rows, 'loadingTimeMinutes') + sum(rows, 'breakdownTimeMinutes')) > 0;
  showChartEmpty('reliabilityTimeChart', 'reliabilityTimeEmpty', !valid);
  if (!valid) return;
  const period = selectedValue('reliabilityLoadingPeriod');
  const label = period === 'ALL'
    ? 'All available period'
    : period === 'MONTHLY'
      ? document.getElementById('reliabilityLoadingMonth').value
      : period === 'YEARLY'
        ? document.getElementById('reliabilityLoadingYear').value
        : period === 'CUSTOM'
          ? `${document.getElementById('reliabilityLoadingFrom').value} – ${document.getElementById('reliabilityLoadingTo').value}`
          : period;
  const chart = new Chart(document.getElementById('reliabilityTimeChart').getContext('2d'), {
    type: 'bar',
    data: {
      labels: [label],
      datasets: [
        { label: 'Loading Time (min)', data: [sum(rows, 'loadingTimeMinutes')], backgroundColor: '#374151', borderRadius: 3 },
        { label: 'Breakdown Time (min)', data: [sum(rows, 'breakdownTimeMinutes')], backgroundColor: '#D62828', borderRadius: 3 }
      ]
    },
    options: chartBaseOptions()
  });
  state.charts.set('reliabilityTimeChart', chart);
}

function renderReliabilityCharts(rows, loadingRows) {
  disposeCharts();
  renderGauge(loadingRows);
  renderTimeChart(loadingRows);

  const empty = rows.length === 0;
  ['reliabilityTrendChart', 'reliabilityDowntimeChart', 'reliabilityFrequencyChart'].forEach(id => {
    showChartEmpty(id, `${id.replace('Chart', 'Empty')}`, empty);
  });
  if (empty) return;

  const monthKeys = [...new Set(rows.map(row => row.month))].sort();
  const locale = document.documentElement.lang === 'id' ? 'id-ID' : 'en-US';
  const monthLabels = monthKeys.map(month => {
    const [year, value] = month.split('-');
    return new Date(Number(year), Number(value) - 1, 1).toLocaleDateString(locale, { month: 'short', year: '2-digit' });
  });
  const prods = [...new Set(rows.map(row => row.prod))].sort();
  const selectedProd = selectedValue('reliabilityProdFilter');
  const trendProds = selectedProd === 'ALL' ? prods : [selectedProd];
  const prodColor = prod => PROD_COLORS[Number(String(prod).replace(/\D/g, '')) - 1] || '#D62828';
  const options = chartBaseOptions();
  const trend = new Chart(document.getElementById('reliabilityTrendChart').getContext('2d'), {
    type: 'line',
    data: {
      labels: monthLabels,
      datasets: trendProds.map(prod => ({
        label: prod,
        data: monthKeys.map(month => sum(rows.filter(row => row.month === month && row.prod === prod), 'frequency')),
        borderColor: prodColor(prod),
        backgroundColor: prodColor(prod),
        tension: 0.25,
        pointRadius: 3
      }))
    },
    options
  });
  state.charts.set('reliabilityTrendChart', trend);

  const prodTotals = prods.map(prod => ({
    prod,
    downtime: sum(rows.filter(row => row.prod === prod), 'breakdownTimeMinutes'),
    frequency: sum(rows.filter(row => row.prod === prod), 'frequency')
  }));
  const prodBarColors = prodTotals.map(row => prodColor(row.prod));
  const downtimeOptions = chartBaseOptions();
  downtimeOptions.indexAxis = 'y';
  downtimeOptions.plugins.legend = { display: false };
  downtimeOptions.plugins.tooltip.callbacks = { label: item => `${formatNumber(item.raw)} min` };
  state.charts.set('reliabilityDowntimeChart', new Chart(document.getElementById('reliabilityDowntimeChart').getContext('2d'), {
    type: 'bar',
    data: {
      labels: prodTotals.map(row => row.prod),
      datasets: [{ label: 'Breakdown Time (min)', data: prodTotals.map(row => row.downtime), backgroundColor: prodBarColors, borderRadius: 4 }]
    },
    options: downtimeOptions
  }));

  const frequencyOptions = chartBaseOptions();
  frequencyOptions.plugins.legend = { display: false };
  state.charts.set('reliabilityFrequencyChart', new Chart(document.getElementById('reliabilityFrequencyChart').getContext('2d'), {
    type: 'bar',
    data: {
      labels: prodTotals.map(row => row.prod),
      datasets: [{ label: 'Frequency Breakdown', data: prodTotals.map(row => row.frequency), backgroundColor: prodBarColors, borderRadius: 4 }]
    },
    options: frequencyOptions
  }));
}

function compareValues(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });
}

function renderTable(rootId, tableKey, rows, columns, renderRow, emptyText) {
  const root = document.getElementById(rootId);
  const pageState = state.reliabilityPage[tableKey];
  const sorted = [...rows].sort((a, b) => {
    const result = compareValues(a[pageState.sortKey], b[pageState.sortKey]);
    return result * (pageState.direction === 'asc' ? 1 : -1);
  });
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageState.pageSize));
  pageState.page = Math.min(pageState.page, totalPages);
  const start = (pageState.page - 1) * pageState.pageSize;
  const pageRows = sorted.slice(start, start + pageState.pageSize);
  const headers = columns.map(column => {
    const direction = pageState.sortKey === column.key ? pageState.direction : '';
    const icon = direction === 'asc' ? ' ↑' : direction === 'desc' ? ' ↓' : '';
    return `<th class="whitespace-nowrap px-3 py-2.5 text-left"><button type="button" data-sort-field="${escapeHtml(column.key)}" class="font-bold hover:text-[#D62828]">${escapeHtml(column.label)}${icon}</button></th>`;
  }).join('');
  const body = pageRows.length
    ? pageRows.map(renderRow).join('')
    : `<tr><td colspan="${columns.length}" class="px-4 py-8 text-center text-xs text-[#6B7280]">${escapeHtml(emptyText)}</td></tr>`;
  const from = sorted.length ? start + 1 : 0;
  const to = Math.min(start + pageRows.length, sorted.length);
  root.innerHTML = `<div class="table-scroll-wrapper max-h-[34rem]"><table class="w-full text-left text-xs"><thead><tr class="bg-[#F8F9FA] border-b border-[#E5E7EB] text-[10px] uppercase tracking-wider text-[#6B7280]">${headers}</tr></thead><tbody class="divide-y divide-[#E5E7EB] bg-white">${body}</tbody></table></div>
    <div class="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B7280]"><span>Showing ${formatNumber(from)} to ${formatNumber(to)} of ${formatNumber(sorted.length)} records</span>
      <div class="flex items-center gap-2"><label>Rows <select data-page-size class="rounded-lg border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] text-[#1F2937]"><option value="10" ${pageState.pageSize === 10 ? 'selected' : ''}>10</option><option value="20" ${pageState.pageSize === 20 ? 'selected' : ''}>20</option><option value="50" ${pageState.pageSize === 50 ? 'selected' : ''}>50</option></select></label>
      <button type="button" data-page-step="-1" class="rounded-lg border border-[#E5E7EB] bg-white px-2 py-1 font-semibold disabled:opacity-40" ${pageState.page <= 1 ? 'disabled' : ''}>Previous</button><span>Page ${pageState.page} of ${totalPages}</span><button type="button" data-page-step="1" class="rounded-lg border border-[#E5E7EB] bg-white px-2 py-1 font-semibold disabled:opacity-40" ${pageState.page >= totalPages ? 'disabled' : ''}>Next</button></div>
    </div>`;
}

function bindTable(rootId, tableKey, render) {
  const root = document.getElementById(rootId);
  root.addEventListener('click', event => {
    const sortButton = event.target.closest('[data-sort-field]');
    if (sortButton) {
      const pageState = state.reliabilityPage[tableKey];
      const field = sortButton.dataset.sortField;
      pageState.direction = pageState.sortKey === field && pageState.direction === 'asc' ? 'desc' : 'asc';
      pageState.sortKey = field;
      pageState.page = 1;
      render();
      return;
    }
    const pageButton = event.target.closest('[data-page-step]');
    if (pageButton) {
      state.reliabilityPage[tableKey].page += Number(pageButton.dataset.pageStep);
      render();
    }
  });
  root.addEventListener('change', event => {
    if (!event.target.matches('[data-page-size]')) return;
    const pageState = state.reliabilityPage[tableKey];
    pageState.pageSize = Number(event.target.value);
    pageState.page = 1;
    render();
  });
}

function breakdownStatus(value, threshold) {
  if (!threshold || threshold.high === null || threshold.low === null) return '';
  if (value >= threshold.high) return '<span class="ml-1 inline-flex rounded-full border border-[#FECACA] bg-[#FEF2F2] px-1.5 py-0.5 text-[9px] font-bold text-[#991B1B]">High</span>';
  if (value <= threshold.low) return '<span class="ml-1 inline-flex rounded-full border border-[#BBF7D0] bg-[#F0FDF4] px-1.5 py-0.5 text-[9px] font-bold text-[#166534]">Low</span>';
  return '';
}

function machineSummaryRows(prefix, search = '') {
  const rows = periodRows(prefix, state.data.worstApril, false);
  return filteredWorstRows(rows, search).map(row => {
    const master = machineById().get(row.machineId);
    return {
      ...row,
      machineName: master?.machineName || ''
    };
  });
}

function renderSummaryTable() {
  const rows = machineSummaryRows('Summary', document.getElementById('breakdownSummarySearch').value);
  renderTable('breakdownSummaryTableRoot', 'summary', rows, [
    { key: 'machineId', label: 'Machine Name / Machine ID' },
    { key: 'machineType', label: 'Machine Type' },
    { key: 'section', label: 'Section' },
    { key: 'downTime', label: 'Breakdown Time (source unit)' },
    { key: 'frequency', label: 'Breakdown Frequency' }
  ], row => `<tr class="border-b border-[#E5E7EB] hover:bg-[#F8F9FA]"><td class="px-3 py-2"><span class="font-bold">${escapeHtml(row.machineName || '-')}</span><span class="block font-mono text-[10px] text-[#6B7280]">${escapeHtml(row.machineId)}</span></td><td class="px-3 py-2">${escapeHtml(row.machineType || '-')}</td><td class="px-3 py-2">${escapeHtml(row.section || '-')}</td><td class="px-3 py-2">${formatNumber(row.downTime, 3)}${breakdownStatus(row.downTime, BREAKDOWN_THRESHOLDS.timeMinutes)}</td><td class="px-3 py-2">${formatNumber(row.frequency)}${breakdownStatus(row.frequency, BREAKDOWN_THRESHOLDS.frequency)}</td></tr>`,
  'No breakdown summary records match the selected period and filters.');
}

function renderWorstTable() {
  const rows = machineSummaryRows('Worst', document.getElementById('worstMachineSearch').value);
  renderTable('worstMachineTableRoot', 'worst', rows, [
    { key: 'machineId', label: 'Machine Name / Machine ID' },
    { key: 'machineType', label: 'Machine Type' },
    { key: 'section', label: 'Section' },
    { key: 'downTime', label: 'Breakdown Time (source unit)' },
    { key: 'frequency', label: 'Breakdown Frequency' }
  ], row => `<tr class="border-b border-[#E5E7EB] hover:bg-[#F8F9FA]"><td class="px-3 py-2"><span class="font-bold">${escapeHtml(row.machineName || '-')}</span><span class="block font-mono text-[10px] text-[#6B7280]">${escapeHtml(row.machineId)}</span></td><td class="px-3 py-2">${escapeHtml(row.machineType || '-')}</td><td class="px-3 py-2">${escapeHtml(row.section || '-')}</td><td class="px-3 py-2">${formatNumber(row.downTime, 3)}${breakdownStatus(row.downTime, BREAKDOWN_THRESHOLDS.timeMinutes)}</td><td class="px-3 py-2">${formatNumber(row.frequency)}${breakdownStatus(row.frequency, BREAKDOWN_THRESHOLDS.frequency)}</td></tr>`,
  'No worst-machine records match the selected period and filters.');
}

function renderMonthlyCard() {
  const uniqueMachines = new Set(
    state.data.worstApril
      .filter(row => row.frequency > 0)
      .map(row => row.machineId)
      .filter(Boolean)
  );
  document.getElementById('monthlyAffectedMachineCount').textContent = formatNumber(uniqueMachines.size);
  document.getElementById('monthlyAffectedPeriod').textContent = 'April (year unavailable)';
  document.getElementById('monthlyAffectedDetail').textContent =
    `Counted ${formatNumber(uniqueMachines.size)} unique Machine ID values with frequency > 0. Previous-month comparison is unavailable from the current source.`;
}

function renderReliability() {
  if (!state.data) return;
  const rows = monthlyRows();
  const loadingRows = periodRows('Loading', state.data.monthly.filter(row =>
    selectedValue('reliabilityProdFilter') === 'ALL' || row.prod === selectedValue('reliabilityProdFilter')
  ), true);
  renderKpis(rows);
  renderReliabilityCharts(rows, loadingRows);
  renderSummaryTable();
  renderWorstTable();
  renderMonthlyCard();
  document.getElementById('reliabilitySummaryPeriodDetail').textContent =
    `${periodDetail('Summary', false)} High/Low classification is unavailable because validated thresholds are not in the source.`;
  document.getElementById('reliabilityWorstPeriodDetail').textContent =
    `${periodDetail('Worst', false)} Ranking uses source breakdown time; frequency is supporting information.`;
  document.getElementById('reliabilityLoadingPeriodDetail').textContent =
    `${periodDetail('Loading', true)} Ratio uses accumulated totals: Loading Time / (Loading Time + Breakdown Time) × 100%.`;
}

function resetFilters() {
  document.getElementById('reliabilityFromMonth').value = '';
  document.getElementById('reliabilityToMonth').value = '';
  ['ProdFilter', 'SectionFilter', 'LocationFilter', 'MakerFilter'].forEach(suffix => {
    document.getElementById(`reliability${suffix}`).value = 'ALL';
  });
  ['Summary', 'Worst', 'Loading'].forEach(prefix => {
    document.getElementById(`reliability${prefix}Period`).value = 'ALL';
    updatePeriodControls(prefix);
  });
  document.getElementById('breakdownSummarySearch').value = '';
  document.getElementById('worstMachineSearch').value = '';
  state.reliabilityPage.summary.page = 1;
  state.reliabilityPage.worst.page = 1;
  renderReliability();
}

function setLoading(loading) {
  document.getElementById('reliabilityLoadingState').classList.toggle('hidden', !loading);
  document.getElementById('reliabilityContent').classList.toggle('hidden', loading);
  const error = document.getElementById('reliabilityErrorState');
  error.classList.add('hidden');
  error.textContent = '';
}

async function reloadData() {
  setLoading(true);
  try {
    state.data = await fetchMachineReliabilityData();
    populateFilters();
    setLoading(false);
    renderReliability();
  } catch (error) {
    console.error('Unable to load machine reliability data.', error);
    document.getElementById('reliabilityLoadingState').classList.add('hidden');
    document.getElementById('reliabilityContent').classList.add('hidden');
    const message = document.getElementById('reliabilityErrorState');
    message.textContent = `${error.message} Check the workbook and network, then select Reload data.`;
    message.classList.remove('hidden');
  }
}

function bindFilters() {
  ['reliabilityFromMonth', 'reliabilityToMonth', 'reliabilityProdFilter', 'reliabilitySectionFilter', 'reliabilityLocationFilter', 'reliabilityMakerFilter']
    .forEach(id => {
      document.getElementById(id).addEventListener('input', renderReliability);
      document.getElementById(id).addEventListener('change', renderReliability);
    });
  ['Summary', 'Worst', 'Loading'].forEach(prefix => {
    const period = document.getElementById(`reliability${prefix}Period`);
    period.addEventListener('change', () => {
      updatePeriodControls(prefix);
      renderReliability();
    });
    [`reliability${prefix}Month`, `reliability${prefix}Year`, `reliability${prefix}From`, `reliability${prefix}To`].forEach(id => {
      document.getElementById(id).addEventListener('change', renderReliability);
    });
  });
}

export function initializeMachineReliability() {
  bindTable('breakdownSummaryTableRoot', 'summary', renderSummaryTable);
  bindTable('worstMachineTableRoot', 'worst', renderWorstTable);
  bindFilters();
  document.getElementById('breakdownSummarySearch').addEventListener('input', () => {
    state.reliabilityPage.summary.page = 1;
    renderSummaryTable();
  });
  document.getElementById('worstMachineSearch').addEventListener('input', () => {
    state.reliabilityPage.worst.page = 1;
    renderWorstTable();
  });
  document.getElementById('resetReliabilityFiltersBtn').addEventListener('click', resetFilters);
  document.getElementById('reloadReliabilityDataBtn').addEventListener('click', reloadData);
  document.getElementById('languageToggleBtn').addEventListener('click', () => {
    updateReliabilityDataNotice(
      state.data?.monthly.map(row => row.month).sort()[0] || '',
      state.data?.monthly.map(row => row.month).sort().at(-1) || ''
    );
    requestAnimationFrame(renderReliability);
  });
  window.addEventListener('machine-reliability-view-shown', renderReliability);
  window.addEventListener('themechange', renderReliability);
  reloadData();
}
