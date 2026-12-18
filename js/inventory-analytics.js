import { getSapDemoData } from './api.js?v=warehouse-maintenance-1';
import {
  buildInventoryAging,
  buildInventoryMovementTrend,
  getInventoryAnalyticsOptions
} from './sap-data.js?v=warehouse-maintenance-1';

const state = {
  data: null,
  globalPlant: 'ALL',
  globalWarehouse: 'ALL',
  agingPlant: 'ALL',
  agingWarehouse: 'ALL',
  movementPlant: 'ALL',
  movementWarehouse: 'ALL',
  material: 'ALL',
  period: 'monthly'
};

let agingChart;
let movementClassChart;
let movementTrendChart;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function setSelectOptions(select, options, allLabel) {
  select.innerHTML = `<option value="ALL">${escapeHtml(allLabel)}</option>` +
    options.map(option =>
      `<option value="${escapeHtml(option.code)}">${escapeHtml(option.name)}</option>`
    ).join('');
}

function getThemeColors() {
  const dark = document.body.classList.contains('dark-mode');
  return {
    text: dark ? '#F9FAFB' : '#374151',
    muted: dark ? '#CBD5E1' : '#6B7280',
    grid: dark ? '#374151' : '#F3F4F6'
  };
}

function chartLabel(value) {
  if (document.documentElement.lang !== 'id') return value;
  const translations = {
    'Materials with remaining receipt quantity': 'Material dengan sisa kuantitas penerimaan',
    'Materials': 'Material',
    'Slow moving': 'Pergerakan lambat',
    'Non-moving': 'Tidak bergerak',
    '0–30 days': '0–30 hari',
    '31–90 days': '31–90 hari',
    '91–180 days (3–6 months)': '91–180 hari (3–6 bulan)',
    '6–12 months': '6–12 bulan',
    '12–24 months': '12–24 bulan',
    'Above 24 months': 'Lebih dari 24 bulan'
  };
  return translations[value] || value;
}

function formatQuantity(quantity) {
  return Number(quantity).toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function formatUnitTotals(entries, field) {
  const totals = entries
    .map(entry => ({ unit: entry.unit, quantity: entry[field] }))
    .filter(entry => entry.quantity !== 0);
  return totals.length
    ? totals.map(entry => `${formatQuantity(entry.quantity)} ${entry.unit}`).join(' · ')
    : '0';
}

function setChartVisibility(canvasId, visible) {
  document.getElementById(canvasId).classList.toggle('hidden', !visible);
}

function updateAgingStatus(result) {
  const status = document.getElementById('agingChartStatus');
  if (!result.recordCount) {
    status.textContent = 'No inventory receipt or movement records match these filters.';
    return;
  }
  if (!result.dataComplete) {
    status.textContent = 'Receipt history or opening/current stock is incomplete or does not reconcile; reliable aging is unavailable.';
    return;
  }
  const unknown = result.unknownOpeningByUnit.length
    ? ` Opening stock with no receipt-lot history is excluded from aging: ${formatUnitTotals(result.unknownOpeningByUnit, 'quantity')}.`
    : '';
  status.textContent =
    ``;
}

function renderAging() {
  if (!state.data) return;
  const plant = state.agingPlant === 'ALL' ? state.globalPlant : state.agingPlant;
  const storageLocation = state.agingWarehouse === 'ALL' ? state.globalWarehouse : state.agingWarehouse;
  const result = buildInventoryAging({ data: state.data, plant, storageLocation });
  updateAgingStatus(result);
  if (agingChart) agingChart.destroy();
  if (movementClassChart) movementClassChart.destroy();
  const canRender = result.recordCount > 0 && result.dataComplete;
  setChartVisibility('inventoryAgingChart', canRender);
  setChartVisibility('inventoryMovementClassChart', canRender);
  if (!canRender) {
    agingChart = null;
    movementClassChart = null;
    return;
  }

  const colors = getThemeColors();
  const ageQuantityDescriptions = result.buckets.map(bucket =>
    bucket.quantityByUnit.map(item => `${formatQuantity(item.quantity)} ${item.unit}`).join(' · ') || '0'
  );
  const isIndonesian = document.documentElement.lang === 'id';
  agingChart = new Chart(document.getElementById('inventoryAgingChart').getContext('2d'), {
    type: 'bar',
    data: {
      labels: result.buckets.map(bucket => chartLabel(bucket.label)),
      datasets: [{
        label: chartLabel('Materials with remaining receipt quantity'),
        data: result.buckets.map(bucket => bucket.materialCount),
        backgroundColor: ['#D62828', '#EF4444', '#F87171', '#6B7280', '#4B5563', '#374151'],
        borderRadius: 5,
        maxBarThickness: 26
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      scales: {
        x: {
          beginAtZero: true,
          ticks: { color: colors.muted, precision: 0 },
          grid: { color: colors.grid }
        },
        y: {
          grid: { display: false },
          ticks: { color: colors.text, font: { family: 'Inter', size: 10, weight: '600' } }
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: context =>
              `${context.parsed.x} ${isIndonesian ? 'material' : 'materials'} · ${isIndonesian ? 'sisa kuantitas penerimaan' : 'remaining receipt qty'}: ${ageQuantityDescriptions[context.dataIndex]}`
          }
        }
      }
    }
  });
  movementClassChart = new Chart(document.getElementById('inventoryMovementClassChart').getContext('2d'), {
    type: 'bar',
    data: {
      labels: result.movementClassifications.map(item => chartLabel(item.label)),
      datasets: [{
        label: chartLabel('Materials'),
        data: result.movementClassifications.map(item => item.count),
        backgroundColor: ['#D62828', '#6B7280', '#9CA3AF'],
        borderRadius: 5,
        maxBarThickness: 34
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      scales: {
        x: { grid: { display: false }, ticks: { color: colors.text, font: { family: 'Inter', size: 10, weight: '600' } } },
        y: { beginAtZero: true, ticks: { color: colors.muted, precision: 0 }, grid: { color: colors.grid } }
      },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: context => `${context.parsed.y} ${isIndonesian ? 'material' : 'materials'}` } }
      }
    }
  });
}

function renderMovementTrend() {
  if (!state.data) return;
  const result = buildInventoryMovementTrend({
    data: state.data,
    plant: state.movementPlant === 'ALL' ? state.globalPlant : state.movementPlant,
    storageLocation: state.movementWarehouse === 'ALL' ? state.globalWarehouse : state.movementWarehouse,
    material: state.material,
    period: state.period
  });
  const status = document.getElementById('movementTrendStatus');
  if (result.recordCount === 0 || !result.dataComplete || !result.transactionCount || result.units.length === 0) {
    if (result.recordCount > 0 && !result.dataComplete) {
      status.textContent = 'Movement history or opening/current stock is incomplete or does not reconcile; historical balances are unavailable.';
    } else {
      status.textContent = 'No movement history matches these filters; historical stock cannot be calculated.';
    }
    ['movementKpiGoodsReceipt', 'movementKpiGoodsIssue', 'movementKpiNet', 'movementKpiCurrentStock']
      .forEach(id => { document.getElementById(id).textContent = '-'; });
    setChartVisibility('inventoryMovementTrendChart', false);
    if (movementTrendChart) movementTrendChart.destroy();
    movementTrendChart = null;
    return;
  }
  const isIndonesian = document.documentElement.lang === 'id';
  status.textContent = isIndonesian
    ? `Snapshot DEMO ${state.data.asOfDate}. Kuantitas pembatalan mengimbangi pergerakan asal; saldo stok menggunakan stok awal ditambah seluruh riwayat pergerakan sebelumnya.`
    : `DEMO snapshot ${state.data.asOfDate}. Reversal quantities are signed against their original movement; stock balance uses opening stock plus all preceding movement history.`;
  document.getElementById('movementKpiGoodsReceipt').textContent =
    formatUnitTotals(result.units, 'periodGoodsReceipt');
  document.getElementById('movementKpiGoodsIssue').textContent =
    formatUnitTotals(result.units, 'periodGoodsIssue');
  document.getElementById('movementKpiNet').textContent =
    formatUnitTotals(result.units, 'periodNetMovement');
  document.getElementById('movementKpiCurrentStock').textContent =
    formatUnitTotals(result.units, 'currentStock');

  const colors = getThemeColors();
  const palettes = [
    { receipt: '#D62828', issue: '#6B7280', balance: '#991B1B' },
    { receipt: '#EF4444', issue: '#9CA3AF', balance: '#B91C1C' },
    { receipt: '#F87171', issue: '#D1D5DB', balance: '#7F1D1D' }
  ];
  const datasets = [];
  result.units.forEach((unit, index) => {
    const palette = palettes[index % palettes.length];
    datasets.push({
      type: 'bar',
      label: `GR (${unit.unit})`,
      data: unit.periods.map(row => row.goodsReceipt),
      backgroundColor: palette.receipt,
      borderRadius: 3,
      maxBarThickness: 22
    });
    datasets.push({
      type: 'bar',
      label: `GI (${unit.unit})`,
      data: unit.periods.map(row => row.goodsIssue),
      backgroundColor: palette.issue,
      borderRadius: 3,
      maxBarThickness: 22
    });
    datasets.push({
      type: 'line',
      label: `${isIndonesian ? 'Saldo stok' : 'Stock balance'} (${unit.unit})`,
      data: unit.periods.map(row => row.stockBalance),
      borderColor: palette.balance,
      backgroundColor: 'transparent',
      borderWidth: 2,
      tension: 0.2,
      pointRadius: 2,
      pointHoverRadius: 5
    });
  });
  setChartVisibility('inventoryMovementTrendChart', true);
  if (movementTrendChart) movementTrendChart.destroy();
  movementTrendChart = new Chart(document.getElementById('inventoryMovementTrendChart').getContext('2d'), {
    type: 'bar',
    data: { labels: result.labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { grid: { display: false }, ticks: { color: colors.muted, maxRotation: 0, autoSkip: true } },
        y: { beginAtZero: false, ticks: { color: colors.muted }, grid: { color: colors.grid } }
      },
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: colors.text, usePointStyle: true, font: { family: 'Inter', size: 10 } }
        },
        tooltip: {
          callbacks: {
            title: items => `${isIndonesian ? 'Periode' : 'Period'}: ${items[0]?.label || ''}`,
            label: context => `${context.dataset.label}: ${formatQuantity(context.parsed.y)}`
          }
        }
      }
    }
  });
}

function renderAll() {
  renderAging();
  renderMovementTrend();
}

export async function initializeInventoryAnalytics(dataPromise = getSapDemoData()) {
  document.getElementById('agingPlantFilter').addEventListener('change', event => {
    state.agingPlant = event.target.value;
    renderAging();
  });
  document.getElementById('movementTrendPlantFilter').addEventListener('change', event => {
    state.movementPlant = event.target.value;
    renderMovementTrend();
  });
  document.getElementById('movementTrendMaterialFilter').addEventListener('change', event => {
    state.material = event.target.value;
    renderMovementTrend();
  });
  document.getElementById('movementTrendPeriodFilter').addEventListener('change', event => {
    state.period = event.target.value;
    renderMovementTrend();
  });
  window.addEventListener('dashboard-scope-change', event => {
    state.globalPlant = event.detail.plant || 'ALL';
    state.globalWarehouse = event.detail.warehouse || 'ALL';
    renderAll();
  });
  window.addEventListener('themechange', renderAll);
  document.getElementById('themeToggleBtn').addEventListener('click', () => requestAnimationFrame(renderAll));
  document.getElementById('languageToggleBtn').addEventListener('click', () => requestAnimationFrame(renderAll));

  try {
    state.data = await dataPromise;
    const options = getInventoryAnalyticsOptions(state.data);
    setSelectOptions(document.getElementById('agingPlantFilter'), options.plants, 'All Plants');
    setSelectOptions(document.getElementById('movementTrendPlantFilter'), options.plants, 'All Plants');
    document.getElementById('movementTrendMaterialFilter').innerHTML =
      '<option value="ALL">All Materials</option>' +
      options.materials.map(material =>
        `<option value="${escapeHtml(material.code)}">${escapeHtml(material.code)} - ${escapeHtml(material.name)}</option>`
      ).join('');
    renderAll();
  } catch (error) {
    console.error('Unable to load inventory aging and movement analytics.', error);
    document.getElementById('agingChartStatus').textContent = 'Unable to load receipt and movement history.';
    document.getElementById('movementTrendStatus').textContent = 'Unable to load inventory movement history.';
  }
}
