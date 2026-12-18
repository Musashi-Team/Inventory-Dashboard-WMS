const WORKBOOK_URL = new URL('../Data_dashboard.xlsx', import.meta.url);
const MONTHLY_ROWS_START = 4;
const MASTER_ROWS_START = 4;
const WORST_ROWS_START = 4;
const PROD_COLORS = ['#D62828', '#374151', '#2563EB', '#059669', '#D97706'];

const state = {
  data: null,
  charts: new Map(),
  reliabilityPage: {
    master: { page: 1, pageSize: 10, sortKey: 'machineId', direction: 'asc' },
    worst: { page: 1, pageSize: 10, sortKey: 'downTime', direction: 'desc' },
    callSystemMachine: { page: 1, pageSize: 10, sortKey: 'downTime', direction: 'desc' },
    callSystemMonthly: { page: 1, pageSize: 10, sortKey: 'month', direction: 'desc' }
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

function excelDateToMonth(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86400000).toISOString().slice(0, 7);
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 7);
}

function clean(value) {
  return String(value ?? '').trim();
}

function cleanMaker(value) {
  const maker = clean(value);
  return maker === '0' ? '' : maker;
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
      maker: cleanMaker(row[15]),
      operatingHours: numeric(row[16]),
      stopPlanningHours: numeric(row[17]),
      breakdownTimeMinutes: numeric(row[18]),
      frequency: numeric(row[19]),
      consumableCostRp: numeric(row[20])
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
      maker: cleanMaker(row[29])
    }));

  return { monthly, machines, worstApril };
}

function selectedValue(id) {
  return document.getElementById(id)?.value || 'ALL';
}

function inMonthRange(month, from, to) {
  return (!from || month >= from) && (!to || month <= to);
}

function monthlyRows(prefix) {
  const from = document.getElementById(`${prefix}FromMonth`).value;
  const to = document.getElementById(`${prefix}ToMonth`).value;
  const prod = selectedValue(`${prefix}ProdFilter`);
  return state.data.monthly.filter(row =>
    inMonthRange(row.month, from, to) && (prod === 'ALL' || row.prod === prod)
  );
}

function machineById() {
  return new Map(state.data.machines.map(machine => [machine.machineId, machine]));
}

function tableScope(prefix) {
  return {
    prod: selectedValue(`${prefix}ProdFilter`),
    section: selectedValue(`${prefix}SectionFilter`),
    location: selectedValue(`${prefix}LocationFilter`),
    maker: selectedValue(`${prefix}MakerFilter`)
  };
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
  ['reliability', 'callSystem'].forEach(prefix => {
    const from = document.getElementById(`${prefix}FromMonth`);
    const to = document.getElementById(`${prefix}ToMonth`);
    from.min = minMonth;
    from.max = maxMonth;
    to.min = minMonth;
    to.max = maxMonth;
    if (!from.value && minMonth) from.value = minMonth;
    if (!to.value && maxMonth) to.value = maxMonth;
    fillSelect(`${prefix}ProdFilter`, state.data.monthly.map(row => row.prod), 'All PROD');
    fillSelect(`${prefix}SectionFilter`, state.data.worstApril.map(row => row.section), 'All Sections');
    fillSelect(`${prefix}LocationFilter`, state.data.machines.map(row => row.location), 'All Locations');
    fillSelect(`${prefix}MakerFilter`, [
      ...state.data.machines.map(row => row.maker),
      ...state.data.worstApril.map(row => row.maker)
    ], 'All Makers');
  });
  fillSelect('machineMasterLineFilter', state.data.machines.map(row => row.line), 'All Lines');
  updateReliabilityDataNotice(minMonth, maxMonth);
}

function updateReliabilityDataNotice(minMonth, maxMonth) {
  const notice = document.getElementById('reliabilityDataNotice');
  if (!state.data || !notice) return;
  const language = document.documentElement.lang;
  if (language === 'id') {
    notice.textContent =
      `Sumber: Data_dashboard.xlsx · Callsystem_Reliability · Cakupan agregat bulanan: ${minMonth || '-'} sampai ${maxMonth || '-'}. ` +
      `${state.data.monthly.length} catatan PROD bulanan, ${state.data.machines.length} mesin master, ${state.data.worstApril.length} baris ringkasan April.`;
    return;
  }
  notice.textContent =
    `Source: Data_dashboard.xlsx · Callsystem_Reliability · Monthly aggregate coverage: ${minMonth || '-'} to ${maxMonth || '-'}. ` +
    `${state.data.monthly.length} monthly PROD records, ${state.data.machines.length} master machines, ${state.data.worstApril.length} April summary rows.`;
}

function filteredMachines(prefix, search = '', includeLineFilter = prefix === 'reliability') {
  const filters = tableScope(prefix);
  const line = includeLineFilter ? selectedValue('machineMasterLineFilter') : 'ALL';
  const query = search.trim().toLocaleLowerCase();
  return state.data.machines.filter(machine =>
    (filters.location === 'ALL' || machine.location === filters.location) &&
    (filters.maker === 'ALL' || machine.maker === filters.maker) &&
    (line === 'ALL' || machine.line === line) &&
    (!query || `${machine.machineId} ${machine.machineName}`.toLocaleLowerCase().includes(query))
  );
}

function machineMasterMap() {
  return machineById();
}

function filteredWorst(prefix, search = '') {
  const filters = tableScope(prefix);
  const machines = machineMasterMap();
  const query = search.trim().toLocaleLowerCase();
  return state.data.worstApril.filter(row => {
    const master = machines.get(row.machineId);
    const maker = master?.maker || row.maker;
    const location = master?.location || '';
    const searchable = `${row.machineId} ${row.machineType}`.toLocaleLowerCase();
    return (filters.prod === 'ALL' || row.prod === filters.prod) &&
      (filters.section === 'ALL' || row.section === filters.section) &&
      (filters.location === 'ALL' || location === filters.location) &&
      (filters.maker === 'ALL' || maker === filters.maker) &&
      (!query || searchable.includes(query));
  });
}

function filteredMonthlyForCharts() {
  return monthlyRows('reliability');
}

function formatNumber(value, maximumFractionDigits = 0) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits }).format(value);
}

function formatDuration(minutes) {
  const hours = minutes / 60;
  return `${formatNumber(hours, 1)} h (${formatNumber(minutes)} min)`;
}

function formatCurrency(value) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0
  }).format(value);
}

function sum(rows, key) {
  return rows.reduce((total, row) => total + numeric(row[key]), 0);
}

function renderKpis(rows) {
  const monthlyAvailable = rows.length > 0;
  const machineRows = filteredMachines('reliability', '', false);
  const dummyCost = sum(machineRows, 'consumableCostRp');
  const dummyOperatingHours = sum(machineRows, 'operatingHours');
  const setText = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  };

  setText('reliabilityKpiBreakdowns', monthlyAvailable ? formatNumber(sum(rows, 'frequency')) : '-');
  setText('reliabilityKpiDowntime', monthlyAvailable ? formatDuration(sum(rows, 'breakdownTimeMinutes')) : '-');
  setText('reliabilityKpiDowntimeDetail', monthlyAvailable ? 'Source: Breakdown_Time_min' : 'No monthly data for the current filters.');
  setText('reliabilityKpiOperating', monthlyAvailable ? formatDuration(sum(rows, 'loadingTimeMinutes')) : '-');
  setText('reliabilityKpiOperatingDetail', monthlyAvailable
    ? `Monthly Loading_Time_min. Separate master dummy: ${formatNumber(dummyOperatingHours)} h.`
    : `No monthly data. Separate master dummy: ${formatNumber(dummyOperatingHours)} h.`);
  setText('reliabilityKpiCost', formatCurrency(dummyCost));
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

function chartLabel(value) {
  if (document.documentElement.lang !== 'id') return value;
  const translations = {
    'Loading time share': 'Porsi waktu loading',
    'Breakdown time share': 'Porsi waktu breakdown',
    'Breakdown Time (min)': 'Waktu Breakdown (menit)',
    'Loading Time (min)': 'Waktu Loading (menit)',
    'Frequency Breakdown': 'Frekuensi Breakdown'
  };
  return translations[value] || value;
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
  const empty = rows.length === 0;
  showChartEmpty('reliabilityGaugeChart', 'reliabilityGaugeEmpty', empty);
  if (empty) return;
  const loading = sum(rows, 'loadingTimeMinutes');
  const breakdown = sum(rows, 'breakdownTimeMinutes');
  const share = loading + breakdown ? loading / (loading + breakdown) * 100 : 0;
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
      labels: ['Loading time share', 'Breakdown time share'].map(chartLabel),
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

function renderReliabilityCharts(rows) {
  disposeCharts();
  renderGauge(rows);
  const empty = rows.length === 0;
  [
    ['reliabilityTrendChart', 'reliabilityTrendEmpty'],
    ['reliabilityDowntimeChart', 'reliabilityDowntimeEmpty'],
    ['reliabilityTimeChart', 'reliabilityTimeEmpty'],
    ['reliabilityFrequencyChart', 'reliabilityFrequencyEmpty']
  ].forEach(([canvasId, emptyId]) => showChartEmpty(canvasId, emptyId, empty));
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
  downtimeOptions.plugins.tooltip.callbacks = {
    label: item => `${formatNumber(item.raw)} min`
  };
  state.charts.set('reliabilityDowntimeChart', new Chart(document.getElementById('reliabilityDowntimeChart').getContext('2d'), {
    type: 'bar',
    data: {
      labels: prodTotals.map(row => row.prod),
      datasets: [{ label: chartLabel('Breakdown Time (min)'), data: prodTotals.map(row => row.downtime), backgroundColor: prodBarColors, borderRadius: 4 }]
    },
    options: downtimeOptions
  }));

  const monthlyTotals = monthKeys.map(month => {
    const group = rows.filter(row => row.month === month);
    return {
      loading: sum(group, 'loadingTimeMinutes'),
      breakdown: sum(group, 'breakdownTimeMinutes')
    };
  });
  state.charts.set('reliabilityTimeChart', new Chart(document.getElementById('reliabilityTimeChart').getContext('2d'), {
    type: 'bar',
    data: {
      labels: monthLabels,
      datasets: [
        { label: chartLabel('Loading Time (min)'), data: monthlyTotals.map(row => row.loading), backgroundColor: '#374151', borderRadius: 3 },
        { label: chartLabel('Breakdown Time (min)'), data: monthlyTotals.map(row => row.breakdown), backgroundColor: '#D62828', borderRadius: 3 }
      ]
    },
    options: chartBaseOptions()
  }));

  const frequencyOptions = chartBaseOptions();
  frequencyOptions.plugins.legend = { display: false };
  state.charts.set('reliabilityFrequencyChart', new Chart(document.getElementById('reliabilityFrequencyChart').getContext('2d'), {
    type: 'bar',
    data: {
      labels: prodTotals.map(row => row.prod),
      datasets: [{ label: chartLabel('Frequency Breakdown'), data: prodTotals.map(row => row.frequency), backgroundColor: prodBarColors, borderRadius: 4 }]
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

function highThreshold(rows, key) {
  const values = rows.map(row => numeric(row[key])).filter(value => value > 0).sort((a, b) => a - b);
  return values.length ? values[Math.floor((values.length - 1) * 0.9)] : Infinity;
}

function highMarker(value, threshold) {
  return value >= threshold
    ? '<span class="ml-1 inline-flex rounded-full border border-[#FECACA] bg-[#FEF2F2] px-1.5 py-0.5 text-[9px] font-bold text-[#991B1B]">High</span>'
    : '';
}

function renderMasterTable() {
  const rows = filteredMachines('reliability', document.getElementById('machineMasterSearch').value);
  renderTable('machineMasterTableRoot', 'master', rows, [
    { key: 'machineId', label: 'Machine ID' },
    { key: 'machineName', label: 'Machine Name' },
    { key: 'location', label: 'Machine Location' },
    { key: 'line', label: 'Machine Line' },
    { key: 'maker', label: 'Machine Maker' }
  ], row => `<tr class="border-b border-[#E5E7EB] hover:bg-[#F8F9FA]"><td class="px-3 py-2 font-mono font-bold">${escapeHtml(row.machineId)}</td><td class="px-3 py-2">${escapeHtml(row.machineName)}</td><td class="px-3 py-2">${escapeHtml(row.location)}</td><td class="px-3 py-2">${escapeHtml(row.line)}</td><td class="px-3 py-2">${escapeHtml(row.maker)}</td></tr>`,
  'No machine master records match the current filters.');
}

function worstColumns() {
  return [
    { key: 'prod', label: 'PROD' },
    { key: 'section', label: 'Section' },
    { key: 'line', label: 'Line' },
    { key: 'machineId', label: 'Machine No' },
    { key: 'downTime', label: 'Down Time*' },
    { key: 'frequency', label: 'Frequency Trouble' },
    { key: 'machineType', label: 'Type Machine' },
    { key: 'maker', label: 'Maker' }
  ];
}

function renderWorstTable() {
  const rows = filteredWorst('reliability', document.getElementById('worstMachineSearch').value);
  const downtimeThreshold = highThreshold(rows, 'downTime');
  const frequencyThreshold = highThreshold(rows, 'frequency');
  renderTable('worstMachineTableRoot', 'worst', rows, worstColumns(), row =>
    `<tr class="border-b border-[#E5E7EB] hover:bg-[#F8F9FA]"><td class="px-3 py-2">${escapeHtml(row.prod)}</td><td class="px-3 py-2">${escapeHtml(row.section)}</td><td class="px-3 py-2">${escapeHtml(row.line)}</td><td class="px-3 py-2 font-mono font-bold">${escapeHtml(row.machineId)}</td><td class="px-3 py-2">${formatNumber(row.downTime, 3)}${highMarker(row.downTime, downtimeThreshold)}</td><td class="px-3 py-2">${formatNumber(row.frequency)}${highMarker(row.frequency, frequencyThreshold)}</td><td class="px-3 py-2">${escapeHtml(row.machineType)}</td><td class="px-3 py-2">${escapeHtml(row.maker)}</td></tr>`,
    'No April machine summaries match the current filters.');
}

function renderReliability() {
  if (!state.data) return;
  const rows = filteredMonthlyForCharts();
  renderKpis(rows);
  renderReliabilityCharts(rows);
  renderMasterTable();
  renderWorstTable();
}

function callSystemMachineRows(search = '') {
  const worst = filteredWorst('callSystem', search);
  const machines = machineMasterMap();
  const downtimeThreshold = highThreshold(worst, 'downTime');
  const frequencyThreshold = highThreshold(worst, 'frequency');
  return worst.map(row => {
    const master = machines.get(row.machineId);
    return {
      section: row.section,
      machineId: row.machineId,
      machineName: master?.machineName || '',
      machineType: row.machineType,
      location: master?.location || '',
      line: master?.line || row.line,
      maker: master?.maker || row.maker,
      downTime: row.downTime,
      frequency: row.frequency,
      downtimeThreshold,
      frequencyThreshold
    };
  });
}

function renderCallSystem() {
  if (!state.data) return;
  const monthly = monthlyRows('callSystem');
  const worstCount = filteredWorst('callSystem').length;
  const worst = callSystemMachineRows(document.getElementById('callSystemMachineSearch').value);
  document.getElementById('callSystemKpiFrequency').textContent = monthly.length ? formatNumber(sum(monthly, 'frequency')) : '-';
  document.getElementById('callSystemKpiDowntime').textContent = monthly.length ? formatDuration(sum(monthly, 'breakdownTimeMinutes')) : '-';
  document.getElementById('callSystemKpiMachines').textContent = formatNumber(worstCount);
  document.getElementById('callSystemKpiMaster').textContent = formatNumber(filteredMachines('callSystem').length);
  renderTable('callSystemMachineTableRoot', 'callSystemMachine', worst, [
    { key: 'section', label: 'Section' },
    { key: 'machineId', label: 'Machine ID' },
    { key: 'machineName', label: 'Machine Name' },
    { key: 'location', label: 'Machine Location' },
    { key: 'line', label: 'Machine Line' },
    { key: 'maker', label: 'Machine Maker' },
    { key: 'machineType', label: 'Machine Type' },
    { key: 'downTime', label: 'Breakdown Time*' },
    { key: 'frequency', label: 'Frequency Breakdown' }
  ], row => `<tr class="border-b border-[#E5E7EB] hover:bg-[#F8F9FA]"><td class="px-3 py-2">${escapeHtml(row.section)}</td><td class="px-3 py-2 font-mono font-bold">${escapeHtml(row.machineId)}</td><td class="px-3 py-2">${escapeHtml(row.machineName || '-')}</td><td class="px-3 py-2">${escapeHtml(row.location || '-')}</td><td class="px-3 py-2">${escapeHtml(row.line)}</td><td class="px-3 py-2">${escapeHtml(row.maker)}</td><td class="px-3 py-2">${escapeHtml(row.machineType)}</td><td class="px-3 py-2">${formatNumber(row.downTime, 3)}${highMarker(row.downTime, row.downtimeThreshold)}</td><td class="px-3 py-2">${formatNumber(row.frequency)}${highMarker(row.frequency, row.frequencyThreshold)}</td></tr>`,
  'No April machine summaries match the current filters.');
  renderTable('callSystemMonthlyTableRoot', 'callSystemMonthly', monthly, [
    { key: 'month', label: 'Month' },
    { key: 'prod', label: 'PROD' },
    { key: 'loadingTimeMinutes', label: 'Loading Time (min)' },
    { key: 'breakdownTimeMinutes', label: 'Breakdown Time (min)' },
    { key: 'frequency', label: 'Frequency Breakdown' }
  ], row => `<tr class="border-b border-[#E5E7EB] hover:bg-[#F8F9FA]"><td class="px-3 py-2">${escapeHtml(row.month)}</td><td class="px-3 py-2">${escapeHtml(row.prod)}</td><td class="px-3 py-2 text-right">${formatNumber(row.loadingTimeMinutes)}</td><td class="px-3 py-2 text-right">${formatNumber(row.breakdownTimeMinutes)}</td><td class="px-3 py-2 text-right">${formatNumber(row.frequency)}</td></tr>`,
  'No monthly breakdown aggregates match the current filters.');
}

function renderAll() {
  renderReliability();
  renderCallSystem();
}

function updateReliabilityDataNoticeForLanguage() {
  const months = [...new Set(state.data?.monthly.map(row => row.month) || [])].sort();
  updateReliabilityDataNotice(months[0] || '', months[months.length - 1] || '');
}

function resetFilters(prefix) {
  ['FromMonth', 'ToMonth'].forEach(suffix => { document.getElementById(`${prefix}${suffix}`).value = ''; });
  ['ProdFilter', 'SectionFilter', 'LocationFilter', 'MakerFilter'].forEach(suffix => {
    document.getElementById(`${prefix}${suffix}`).value = 'ALL';
  });
  if (prefix === 'reliability') {
    document.getElementById('machineMasterSearch').value = '';
    document.getElementById('machineMasterLineFilter').value = 'ALL';
    document.getElementById('worstMachineSearch').value = '';
  } else document.getElementById('callSystemMachineSearch').value = '';
  state.reliabilityPage.master.page = 1;
  state.reliabilityPage.worst.page = 1;
  state.reliabilityPage.callSystemMachine.page = 1;
  state.reliabilityPage.callSystemMonthly.page = 1;
  renderAll();
}

function setLoading(loading) {
  ['reliability', 'callSystem'].forEach(prefix => {
    document.getElementById(`${prefix === 'reliability' ? 'reliability' : 'callSystem'}LoadingState`).classList.toggle('hidden', !loading);
    document.getElementById(`${prefix === 'reliability' ? 'reliability' : 'callSystem'}Content`).classList.toggle('hidden', loading);
    const error = document.getElementById(`${prefix === 'reliability' ? 'reliability' : 'callSystem'}ErrorState`);
    error.classList.add('hidden');
    error.textContent = '';
  });
}

async function reloadData() {
  setLoading(true);
  try {
    state.data = await fetchMachineReliabilityData();
    populateFilters();
    setLoading(false);
    renderAll();
  } catch (error) {
    console.error('Unable to load machine reliability data.', error);
    ['reliability', 'callSystem'].forEach(prefix => {
      const id = prefix === 'reliability' ? 'reliability' : 'callSystem';
      document.getElementById(`${id}LoadingState`).classList.add('hidden');
      document.getElementById(`${id}Content`).classList.add('hidden');
      const message = document.getElementById(`${id}ErrorState`);
      message.textContent = `${error.message} Check the workbook and network, then select Reload data.`;
      message.classList.remove('hidden');
    });
  }
}

function bindFilters(prefix) {
  ['FromMonth', 'ToMonth', 'ProdFilter', 'SectionFilter', 'LocationFilter', 'MakerFilter'].forEach(suffix => {
    const element = document.getElementById(`${prefix}${suffix}`);
    element.addEventListener('input', renderAll);
    element.addEventListener('change', renderAll);
  });
}

export function initializeMachineReliability() {
  bindTable('machineMasterTableRoot', 'master', renderMasterTable);
  bindTable('worstMachineTableRoot', 'worst', renderWorstTable);
  bindTable('callSystemMachineTableRoot', 'callSystemMachine', renderCallSystem);
  bindTable('callSystemMonthlyTableRoot', 'callSystemMonthly', renderCallSystem);
  bindFilters('reliability');
  bindFilters('callSystem');
  document.getElementById('machineMasterSearch').addEventListener('input', () => {
    state.reliabilityPage.master.page = 1;
    renderMasterTable();
  });
  document.getElementById('machineMasterLineFilter').addEventListener('change', () => {
    state.reliabilityPage.master.page = 1;
    renderMasterTable();
  });
  document.getElementById('worstMachineSearch').addEventListener('input', () => {
    state.reliabilityPage.worst.page = 1;
    renderWorstTable();
  });
  document.getElementById('callSystemMachineSearch').addEventListener('input', () => {
    state.reliabilityPage.callSystemMachine.page = 1;
    renderCallSystem();
  });
  document.getElementById('resetReliabilityFiltersBtn').addEventListener('click', () => resetFilters('reliability'));
  document.getElementById('resetCallSystemFiltersBtn').addEventListener('click', () => resetFilters('callSystem'));
  document.getElementById('reloadReliabilityDataBtn').addEventListener('click', reloadData);
  document.getElementById('reloadCallSystemDataBtn').addEventListener('click', reloadData);
  document.getElementById('languageToggleBtn').addEventListener('click', () => {
    updateReliabilityDataNoticeForLanguage();
    requestAnimationFrame(renderAll);
  });
  window.addEventListener('machine-reliability-view-shown', renderReliability);
  window.addEventListener('themechange', renderReliability);
  reloadData();
}