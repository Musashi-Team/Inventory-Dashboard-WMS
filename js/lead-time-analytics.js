import { getSapDemoData } from './api.js?v=warehouse-maintenance-1';

const state = {
  data: null,
  chartType: 'candlestick',
  timeframe: '1M',
  zoom: 1,
  runningSearch: '',
  candles: [],
  runningRows: [],
  matrixChart: null,
  leadChart: null
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function dateOnly(value) {
  if (!value) return null;
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function diffDays(start, end) {
  const a = dateOnly(start);
  const b = dateOnly(end);
  if (!a || !b) return 0;
  return Math.max(0, Math.round((b - a) / 86400000));
}

function validReceiptRows(data) {
  return (data.goodsReceipts || []).filter(receipt =>
    Number(receipt.movementType) === 101 &&
    !receipt.isReversal &&
    !receipt.reversedBy
  );
}

function calculateProcurement(data) {
  const asOf = data.asOfDate || new Date().toISOString().slice(0, 10);
  const actual = [];
  const running = [];
  const receiptsByPo = new Map();

  validReceiptRows(data).forEach(receipt => {
    if (!receipt.purchaseOrder) return;
    const list = receiptsByPo.get(receipt.purchaseOrder) || [];
    list.push(receipt);
    receiptsByPo.set(receipt.purchaseOrder, list);
  });

  (data.purchasingOrders || []).forEach(order => {
    const receipts = receiptsByPo.get(order.purchaseOrder) || [];
    const validReceived = receipts.reduce((sum, receipt) => sum + Math.abs(Number(receipt.qtyInUnit || receipt.quantity || 0)), 0);
    const ordered = Number(order.orderedQuantity || 0);
    const outstanding = Math.max(0, ordered - validReceived);

    if (outstanding <= 0 && ordered > 0 && validReceived >= ordered) {
      const finalReceipt = receipts
        .map(receipt => receipt.postingDate)
        .filter(Boolean)
        .sort()
        .at(-1);
      if (finalReceipt) {
        actual.push({
          ...order,
          poItem: '0001',
          finalReceiptDate: finalReceipt,
          leadTime: diffDays(order.orderDate, finalReceipt),
          validReceived
        });
      }
      return;
    }

    if (order.purchasingStatus === 'Cancelled') {
      running.push({
        ...order,
        poItem: '0001',
        outstandingQuantity: outstanding,
        receivedQuantity: validReceived,
        runningLeadTime: diffDays(order.orderDate, asOf),
        status: 'Cancelled / Closed'
      });
    } else if (outstanding > 0) {
      const days = diffDays(order.orderDate, asOf);
      const due = dateOnly(order.expectedDeliveryDate);
      const today = dateOnly(asOf);
      let status = 'On Track';
      if (due && today) {
        const remaining = Math.round((due - today) / 86400000);
        if (remaining < 0) status = 'Overdue';
        else if (remaining <= 7) status = 'Approaching Due';
      }
      if (validReceived > 0) status = status === 'Overdue' ? 'Overdue' : 'Partially Received';
      running.push({
        ...order,
        poItem: '0001',
        outstandingQuantity: outstanding,
        receivedQuantity: validReceived,
        runningLeadTime: days,
        status
      });
    }
  });

  return { actual, running, asOf };
}

function getFilteredProcurement(data, actual, running) {
  const plant = document.getElementById('leadTimePlantFilter')?.value || 'ALL';
  const material = document.getElementById('leadTimeMaterialFilter')?.value || 'ALL';
  const supplier = document.getElementById('leadTimeSupplierFilter')?.value || 'ALL';
  const startDate = document.getElementById('leadTimeStartDate')?.value || '';
  const endDate = document.getElementById('leadTimeEndDate')?.value || '';

  const matches = record => {
    if (plant !== 'ALL' && String(record.plant) !== plant) return false;
    if (material !== 'ALL' && record.material !== material) return false;
    if (supplier !== 'ALL' && record.supplier !== supplier) return false;
    return true;
  };

  const actualFiltered = actual.filter(record => {
    if (!matches(record)) return false;
    if (startDate && record.finalReceiptDate < startDate) return false;
    if (endDate && record.finalReceiptDate > endDate) return false;
    return true;
  });
  const runningFiltered = running.filter(matches);
  return { actual: actualFiltered, running: runningFiltered };
}

function calculateUsageClassification(data) {
  const asOf = dateOnly(data.asOfDate) || new Date();
  const evaluationStart = new Date(asOf);
  evaluationStart.setMonth(evaluationStart.getMonth() - 6);
  const startText = evaluationStart.toISOString().slice(0, 10);
  const map = new Map();

  (data.materialMaster || []).forEach(material => {
    map.set(material.material, { usageDates: [], quantity: 0 });
  });

  (data.goodsIssues || []).forEach(issue => {
    if (issue.postingDate < startText) return;
    if (issue.isReversal || Number(issue.movementType) !== 201 || issue.reversedBy) return;
    const entry = map.get(issue.material) || { usageDates: [], quantity: 0 };
    entry.usageDates.push(issue.postingDate);
    entry.quantity += Math.abs(Number(issue.qtyInUnit || issue.quantity || 0));
    map.set(issue.material, entry);
  });

  const classifications = new Map();
  map.forEach((entry, material) => {
    const dates = [...new Set(entry.usageDates)].sort();
    const intervals = dates.slice(1).map((date, index) => diffDays(dates[index], date));
    const avgInterval = intervals.length
      ? intervals.reduce((sum, value) => sum + value, 0) / intervals.length
      : 180;
    const frequency = dates.length;
    const consistency = intervals.length
      ? 1 - Math.min(1, (Math.sqrt(intervals.reduce((sum, value) => sum + ((value - avgInterval) ** 2), 0) / intervals.length) / Math.max(avgInterval, 1)))
      : 0;
    const standard = frequency >= 6 && avgInterval <= 45 && consistency >= 0.35;
    classifications.set(material, {
      classification: standard ? 'Standard' : 'Special',
      frequency,
      quantity: entry.quantity,
      avgInterval,
      consistency
    });
  });
  return classifications;
}

function getTimeframeRange(timeframe, asOf) {
  const end = dateOnly(asOf) || new Date();
  const start = new Date(end);
  if (timeframe === '1D') start.setDate(start.getDate() - 1);
  if (timeframe === '1W') start.setDate(start.getDate() - 7);
  if (timeframe === '1M') start.setMonth(start.getMonth() - 1);
  if (timeframe === '3M') start.setMonth(start.getMonth() - 3);
  if (timeframe === '1Y') start.setFullYear(start.getFullYear() - 1);
  if (timeframe === 'ALL') return null;
  return start.toISOString().slice(0, 10);
}

function bucketKey(date, timeframe) {
  if (!date) return '';
  if (timeframe === '1D') return date;
  if (timeframe === '1W') {
    const d = dateOnly(date);
    d.setDate(d.getDate() - d.getDay());
    return d.toISOString().slice(0, 10);
  }
  return timeframe === '1Y' || timeframe === 'ALL'
    ? date.slice(0, 4)
    : date.slice(0, 7);
}

function buildCandles(actual) {
  const timeframe = state.timeframe;
  const rangeStart = getTimeframeRange(timeframe, state.data.asOfDate);
  const rows = actual.filter(row => !rangeStart || row.finalReceiptDate >= rangeStart);
  const buckets = new Map();
  rows.forEach(row => {
    const key = bucketKey(row.finalReceiptDate, timeframe);
    const values = buckets.get(key) || [];
    values.push(row);
    buckets.set(key, values);
  });
  const candles = [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, values]) => {
      values.sort((a, b) => a.finalReceiptDate.localeCompare(b.finalReceiptDate));
      const leadTimes = values.map(value => value.leadTime);
      return {
        period: key,
        open: leadTimes[0],
        high: Math.max(...leadTimes),
        low: Math.min(...leadTimes),
        close: leadTimes.at(-1),
        volume: values.length,
        rows: values
      };
    });
  if (state.zoom === 1 || candles.length <= 2) return candles;
  const visibleCount = Math.max(2, Math.ceil(candles.length / state.zoom));
  return candles.slice(-visibleCount);
}

function getThemeColors() {
  const dark = document.body.classList.contains('dark-mode');
  return {
    text: dark ? '#F9FAFB' : '#374151',
    muted: dark ? '#CBD5E1' : '#6B7280',
    grid: dark ? '#374151' : '#E5E7EB'
  };
}

function drawCandlestick() {
  const canvas = document.getElementById('leadTimeChart');
  const empty = document.getElementById('leadTimeChartEmpty');
  if (!canvas) return;
  const candles = state.candles;
  empty.classList.toggle('hidden', candles.length > 0);
  if (!candles.length) return;

  const rect = canvas.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(rect.width * ratio));
  canvas.height = Math.max(1, Math.round(rect.height * ratio));
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const width = rect.width;
  const height = rect.height;
  ctx.clearRect(0, 0, width, height);

  const padding = { left: 48, right: 18, top: 18, bottom: 42 };
  const chartWidth = width - padding.left - padding.right;
  const chartHeight = height - padding.top - padding.bottom;
  const allValues = candles.flatMap(candle => [candle.low, candle.high]);
  const min = Math.max(0, Math.min(...allValues) - 2);
  const max = Math.max(...allValues) + 2;
  const scale = chartHeight / Math.max(1, max - min);
  const colors = getThemeColors();

  ctx.strokeStyle = colors.grid;
  ctx.lineWidth = 1;
  ctx.fillStyle = colors.muted;
  ctx.font = '10px Inter';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const y = padding.top + (chartHeight * i / 4);
    const value = Math.round(max - ((max - min) * i / 4));
    ctx.beginPath();
    ctx.moveTo(padding.left, y);
    ctx.lineTo(width - padding.right, y);
    ctx.stroke();
    ctx.fillText(`${value}d`, padding.left - 7, y + 3);
  }

  const slot = chartWidth / Math.max(candles.length, 1);
  const bodyWidth = Math.max(4, Math.min(18, slot * 0.45));
  state.candleRects = [];
  candles.forEach((candle, index) => {
    const center = padding.left + slot * (index + 0.5);
    const openY = padding.top + (max - candle.open) * scale;
    const closeY = padding.top + (max - candle.close) * scale;
    const highY = padding.top + (max - candle.high) * scale;
    const lowY = padding.top + (max - candle.low) * scale;
    const rising = candle.close >= candle.open;
    ctx.strokeStyle = rising ? '#166534' : '#D62828';
    ctx.fillStyle = rising ? '#DCFCE7' : '#FEE2E2';
    ctx.beginPath();
    ctx.moveTo(center, highY);
    ctx.lineTo(center, lowY);
    ctx.stroke();
    ctx.fillRect(center - bodyWidth / 2, Math.min(openY, closeY), bodyWidth, Math.max(2, Math.abs(closeY - openY)));
    ctx.strokeRect(center - bodyWidth / 2, Math.min(openY, closeY), bodyWidth, Math.max(2, Math.abs(closeY - openY)));
    state.candleRects.push({ x: center - slot / 2, y: padding.top, width: slot, height: chartHeight, candle });
    ctx.fillStyle = colors.muted;
    ctx.textAlign = 'center';
    ctx.fillText(candle.period, center, height - 17);
  });
}

function renderLeadLineChart(actual, running) {
  const canvas = document.getElementById('leadTimeChart');
  const empty = document.getElementById('leadTimeChartEmpty');
  const candles = state.candles;
  empty.classList.toggle('hidden', candles.length > 0);
  if (!candles.length) {
    if (state.leadChart) state.leadChart.destroy();
    state.leadChart = null;
    return;
  }
  const colors = getThemeColors();
  const area = state.chartType === 'area';
  const runningAverage = running.length
    ? running.reduce((sum, row) => sum + row.runningLeadTime, 0) / running.length
    : 0;
  const config = {
    type: 'line',
    data: {
      labels: candles.map(candle => candle.period),
      datasets: [
        {
          label: 'Actual Lead Time',
          data: candles.map(candle => candle.close),
          borderColor: '#D62828',
          backgroundColor: area ? 'rgba(214,40,40,0.12)' : 'transparent',
          fill: area,
          tension: 0.25,
          pointRadius: 3
        },
        {
          label: 'Running Lead Time',
          data: candles.map(() => Math.round(runningAverage)),
          borderColor: '#6B7280',
          backgroundColor: 'transparent',
          borderDash: [5, 4],
          tension: 0.25,
          pointRadius: 2
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { grid: { display: false }, ticks: { color: colors.muted } },
        y: { beginAtZero: true, ticks: { color: colors.muted }, grid: { color: colors.grid } }
      },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { afterBody: items => `Volume: ${candles[items[0]?.dataIndex]?.volume || 0}` } }
      }
    }
  };
  if (state.leadChart) state.leadChart.destroy();
  state.leadChart = new Chart(canvas.getContext('2d'), config);
}

function renderChart(filtered) {
  state.candles = buildCandles(filtered.actual);
  if (state.chartType === 'candlestick') {
    if (state.leadChart) {
      state.leadChart.destroy();
      state.leadChart = null;
    }
    requestAnimationFrame(drawCandlestick);
  } else {
    renderLeadLineChart(filtered.actual, filtered.running);
  }
}

function renderRunningRows(running) {
  const query = state.runningSearch.toLowerCase();
  const rows = running
    .filter(row => !query || `${row.purchaseOrder} ${row.material} ${row.materialDescription} ${row.supplier}`.toLowerCase().includes(query))
    .slice(0, 30);
  document.getElementById('leadTimeRunningBody').innerHTML = rows.length
    ? rows.map(row => {
        const statusClass = row.status === 'Overdue'
          ? 'bg-[#FEE2E2] text-[#991B1B]'
          : row.status === 'Approaching Due'
            ? 'bg-[#FEF3C7] text-[#92400E]'
            : 'bg-[#F3F4F6] text-[#374151]';
        return `<tr class="hover:bg-[#F8F9FA]">
          <td class="px-3 py-2 font-mono font-bold text-[#1F2937]">${escapeHtml(row.purchaseOrder)}<span class="block font-normal text-[#6B7280]">${escapeHtml(row.poItem)}</span></td>
          <td class="px-3 py-2"><span class="font-bold">${escapeHtml(row.material)}</span><span class="block text-[#6B7280]">${escapeHtml(row.materialDescription)}</span></td>
          <td class="px-3 py-2">${escapeHtml(row.supplier)}</td>
          <td class="px-3 py-2 text-right font-bold tabular-nums">${Number(row.outstandingQuantity).toLocaleString()}</td>
          <td class="px-3 py-2 text-right tabular-nums">${row.runningLeadTime}</td>
          <td class="px-3 py-2"><span class="inline-flex rounded-full px-2 py-1 text-[10px] font-bold ${statusClass}">${escapeHtml(row.status)}</span></td>
        </tr>`;
      }).join('')
    : '<tr><td colspan="6" class="px-3 py-8 text-center text-[#6B7280]">No outstanding purchase requests match the filters.</td></tr>';
}

function renderMatrix(classifications, actual, running) {
  const leadByMaterial = new Map();
  actual.forEach(row => {
    const values = leadByMaterial.get(row.material) || [];
    values.push(row.leadTime);
    leadByMaterial.set(row.material, values);
  });
  const allActualLeadTimes = actual.map(row => row.leadTime);
  const globalAverage = allActualLeadTimes.length
    ? allActualLeadTimes.reduce((sum, value) => sum + value, 0) / allActualLeadTimes.length
    : 30;
  const globalStd = allActualLeadTimes.length > 1
    ? Math.sqrt(allActualLeadTimes.reduce((sum, value) => sum + ((value - globalAverage) ** 2), 0) / allActualLeadTimes.length)
    : 0;
  const dynamicThreshold = globalStd > 0
    ? globalAverage + (0.75 * globalStd)
    : 30;
  const groups = new Map([
    ['Standard / Short', 0],
    ['Standard / Long', 0],
    ['Special / Short', 0],
    ['Special / Long', 0]
  ]);
  const materials = new Map();

  classifications.forEach((entry, material) => {
    const leadValues = leadByMaterial.get(material) || [];
    const average = leadValues.length
      ? leadValues.reduce((sum, value) => sum + value, 0) / leadValues.length
      : null;
    let procurement = leadValues.length < 2
      ? (average !== null && average > 30 ? 'Long' : 'Short')
      : (average > dynamicThreshold ? 'Long' : 'Short');
    const key = `${entry.classification} / ${procurement}`;
    groups.set(key, (groups.get(key) || 0) + 1);
    const list = materials.get(key) || [];
    list.push(material);
    materials.set(key, list);
  });

  document.getElementById('leadTimeStandardCount').textContent =
    [...classifications.values()].filter(entry => entry.classification === 'Standard').length.toLocaleString();
  document.getElementById('leadTimeSpecialCount').textContent =
    [...classifications.values()].filter(entry => entry.classification === 'Special').length.toLocaleString();

  const canvas = document.getElementById('leadTimeMatrixChart');
  if (state.matrixChart) state.matrixChart.destroy();
  state.matrixChart = new Chart(canvas.getContext('2d'), {
    type: 'doughnut',
    data: {
      labels: [...groups.keys()],
      datasets: [{
        data: [...groups.values()],
        backgroundColor: ['#166534', '#D62828', '#9CA3AF', '#F59E0B'],
        borderWidth: 2,
        borderColor: document.body.classList.contains('dark-mode') ? '#111827' : '#FFFFFF'
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      cutout: '58%',
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } } },
      onClick: (_, elements) => {
        if (!elements.length) return;
        const key = [...groups.keys()][elements[0].index];
        const list = materials.get(key) || [];
        document.getElementById('leadTimeMatrixDetail').innerHTML =
          `<strong>${escapeHtml(key)}</strong>: ${list.length} material(s)${list.length ? ` — ${list.slice(0, 6).map(escapeHtml).join(', ')}` : ''}`;
      }
    }
  });
}

function renderKpis(actual, running) {
  const avgActual = actual.length
    ? actual.reduce((sum, row) => sum + row.leadTime, 0) / actual.length
    : 0;
  const avgRunning = running.length
    ? running.reduce((sum, row) => sum + row.runningLeadTime, 0) / running.length
    : 0;
  const delayed = running.filter(row => row.status === 'Overdue').length;
  const allLeadTimes = actual.map(row => row.leadTime);
  const mean = allLeadTimes.length
    ? allLeadTimes.reduce((sum, value) => sum + value, 0) / allLeadTimes.length
    : 0;
  const longMaterials = new Set(actual
    .filter(row => allLeadTimes.length >= 2 && row.leadTime > mean * 1.25)
    .map(row => row.material)).size;

  const kpis = [
    ['Average Actual', `${avgActual.toFixed(1)} days`, 'actual'],
    ['Average Running', `${avgRunning.toFixed(1)} days`, 'running'],
    ['Completed PR', actual.length.toLocaleString(), 'completed'],
    ['Outstanding PR', running.length.toLocaleString(), 'outstanding'],
    ['Long Lead Materials', longMaterials.toLocaleString(), 'long'],
    ['Delayed PR', delayed.toLocaleString(), 'delayed']
  ];
  document.getElementById('leadTimeKpis').innerHTML = kpis.map(([label, value, key]) =>
    `<button type="button" data-lead-kpi="${escapeHtml(key)}" class="rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-3 text-left hover:border-[#FECACA] transition-colors">
      <span class="block text-[10px] font-bold uppercase text-[#6B7280]">${escapeHtml(label)}</span>
      <span class="mt-1 block text-xl font-extrabold text-[#1F2937] tabular-nums">${escapeHtml(value)}</span>
    </button>`
  ).join('');

  document.querySelectorAll('[data-lead-kpi]').forEach(button => {
    button.addEventListener('click', () => {
      document.getElementById('leadTimeChartDetail').textContent =
        `${button.querySelector('span:first-child').textContent}: ${button.querySelector('span:last-child').textContent}`;
      if (button.dataset.leadKpi === 'running' || button.dataset.leadKpi === 'delayed' || button.dataset.leadKpi === 'outstanding') {
        document.querySelector('#lead-time-trend .table-scroll-wrapper')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
  });
}

function populateFilters(data) {
  const materialSelect = document.getElementById('leadTimeMaterialFilter');
  materialSelect.innerHTML = '<option value="ALL">All Materials</option>' +
    (data.materialMaster || []).map(material =>
      `<option value="${escapeHtml(material.material)}">${escapeHtml(material.material)} — ${escapeHtml(material.materialDescription)}</option>`
    ).join('');
  const supplierSelect = document.getElementById('leadTimeSupplierFilter');
  const suppliers = [...new Set((data.purchasingOrders || []).map(order => order.supplier).filter(Boolean))].sort();
  supplierSelect.innerHTML = '<option value="ALL">All Suppliers</option>' +
    suppliers.map(supplier => `<option value="${escapeHtml(supplier)}">${escapeHtml(supplier)}</option>`).join('');
}

function renderAll() {
  if (!state.data) return;
  const procurement = calculateProcurement(state.data);
  const classifications = calculateUsageClassification(state.data);
  const classificationFilter = document.getElementById('leadTimeClassificationFilter')?.value || 'ALL';
  let actual = procurement.actual;
  let running = procurement.running;
  if (classificationFilter !== 'ALL') {
    actual = actual.filter(row => classifications.get(row.material)?.classification === classificationFilter);
    running = running.filter(row => classifications.get(row.material)?.classification === classificationFilter);
  }
  const filtered = getFilteredProcurement(state.data, actual, running);

  renderKpis(filtered.actual, filtered.running);
  renderChart(filtered);
  renderRunningRows(filtered.running);
  renderMatrix(classifications, filtered.actual, filtered.running);
  document.getElementById('leadTimeLastUpdated').textContent =
    `Last updated: ${new Date().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`;
}

export async function initializeLeadTimeAnalytics(dataPromise = getSapDemoData()) {
  try {
    state.data = await dataPromise;
    populateFilters(state.data);

    ['leadTimePlantFilter', 'leadTimeMaterialFilter', 'leadTimeClassificationFilter', 'leadTimeSupplierFilter', 'leadTimeStartDate', 'leadTimeEndDate']
      .forEach(id => document.getElementById(id).addEventListener('change', renderAll));

    document.querySelectorAll('.lead-chart-type').forEach(button => {
      button.addEventListener('click', () => {
        state.chartType = button.dataset.chartType;
        document.querySelectorAll('.lead-chart-type').forEach(item => {
          item.className = 'lead-chart-type rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-[11px] font-semibold text-[#374151]';
        });
        button.className = 'lead-chart-type rounded-lg border border-[#D62828] bg-[#FEF2F2] px-2.5 py-1.5 text-[11px] font-bold text-[#991B1B]';
        renderAll();
      });
    });

    document.querySelectorAll('.lead-timeframe').forEach(button => {
      button.addEventListener('click', () => {
        state.timeframe = button.dataset.timeframe;
        document.querySelectorAll('.lead-timeframe').forEach(item => {
          item.className = 'lead-timeframe rounded-lg border border-[#E5E7EB] px-2 py-1 text-[11px] font-semibold';
        });
        button.className = 'lead-timeframe rounded-lg border border-[#D62828] bg-[#FEF2F2] px-2 py-1 text-[11px] font-bold text-[#991B1B]';
        renderAll();
      });
    });

    document.getElementById('leadTimeRunningSearch').addEventListener('input', event => {
      state.runningSearch = event.target.value;
      const procurement = calculateProcurement(state.data);
      const filtered = getFilteredProcurement(state.data, procurement.actual, procurement.running);
      renderRunningRows(filtered.running);
    });

    document.getElementById('leadChartZoomIn').addEventListener('click', () => {
      state.zoom = Math.min(3, state.zoom * 1.25);
      renderAll();
    });
    document.getElementById('leadChartZoomOut').addEventListener('click', () => {
      state.zoom = Math.max(0.5, state.zoom / 1.25);
      renderAll();
    });
    document.getElementById('leadChartResetZoom').addEventListener('click', () => {
      state.zoom = 1;
      renderAll();
    });
    document.getElementById('leadTimeRefreshBtn').addEventListener('click', renderAll);

    document.getElementById('leadTimeChart').addEventListener('mousemove', event => {
      if (state.chartType !== 'candlestick' || !state.candleRects) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const hit = state.candleRects.find(item => x >= item.x && x <= item.x + item.width);
      if (!hit) return;
      const candle = hit.candle;
      document.getElementById('leadTimeChartDetail').textContent =
        `${candle.period} — O ${candle.open}d / H ${candle.high}d / L ${candle.low}d / C ${candle.close}d / Volume ${candle.volume}`;
    });
    document.getElementById('leadTimeChart').addEventListener('click', event => {
      if (state.chartType !== 'candlestick' || !state.candleRects) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const hit = state.candleRects.find(item => x >= item.x && x <= item.x + item.width);
      if (!hit) return;
      const rowNumbers = hit.candle.rows.map(row => row.purchaseOrder).join(', ');
      document.getElementById('leadTimeChartDetail').textContent =
        `PR items: ${rowNumbers || 'None'} — Volume ${hit.candle.volume}`;
    });

    window.addEventListener('themechange', renderAll);
    document.getElementById('themeToggleBtn').addEventListener('click', () => requestAnimationFrame(renderAll));
    document.getElementById('languageToggleBtn').addEventListener('click', () => requestAnimationFrame(renderAll));

    const chartCanvas = document.getElementById('leadTimeChart');
    if (chartCanvas && typeof ResizeObserver !== 'undefined') {
      let lastWidth = 0;
      let lastHeight = 0;
      const observer = new ResizeObserver(entries => {
        const entry = entries[0];
        if (!entry) return;
        const { width, height } = entry.contentRect;
        if (width < 10 || height < 10) return;
        if (Math.abs(width - lastWidth) < 2 && Math.abs(height - lastHeight) < 2) return;
        lastWidth = width;
        lastHeight = height;
        if (state.chartType === 'candlestick') {
          requestAnimationFrame(drawCandlestick);
        }
      });
      observer.observe(chartCanvas.parentElement || chartCanvas);
    }

    renderAll();
    window.setInterval(renderAll, 15 * 60 * 1000);
  } catch (error) {
    console.error('Unable to initialize Lead Time Analytics.', error);
    document.getElementById('leadTimeChartEmpty')?.classList.remove('hidden');
  }
}
