import { getSapDemoData } from './api.js?v=warehouse-maintenance-1';
import { buildUsageTrend, getSapPlantAndLocationOptions } from './sap-data.js?v=inventory-analytics-1';

const state = {
  period: 'monthly',
  material: 'ALL',
  plant: 'ALL',
  storageLocation: 'ALL',
  data: null
};

let chart;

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
    options.map(option => `<option value="${escapeHtml(option.code)}">${escapeHtml(option.name)}</option>`).join('');
}

function getThemeColors() {
  const dark = document.body.classList.contains('dark-mode');
  return {
    text: dark ? '#F9FAFB' : '#374151',
    muted: dark ? '#CBD5E1' : '#6B7280',
    grid: dark ? '#374151' : '#F3F4F6'
  };
}

function renderTrend() {
  if (!state.data) return;
  const result = buildUsageTrend({
    period: state.period,
    material: state.material,
    plant: state.plant,
    storageLocation: state.storageLocation
  });
  const currentTotal = result.currentTotal;
  const previousTotal = result.previousTotal;
  const difference = currentTotal - previousTotal;
  const percentage = previousTotal === 0
    ? (currentTotal === 0 ? 0 : null)
    : (difference / previousTotal) * 100;
  document.getElementById('trendTotalUsage').textContent = currentTotal.toLocaleString();
  document.getElementById('trendPreviousUsage').textContent = previousTotal.toLocaleString();
  document.getElementById('trendWindowLabel').textContent = result.periodLabel;

  const comparison = document.getElementById('trendComparison');
  const percentageText = percentage === null ? 'new usage' : `${percentage > 0 ? '+' : ''}${percentage.toFixed(1)}%`;
  comparison.textContent = `${difference > 0 ? '+' : ''}${difference.toLocaleString()} (${percentageText}) vs previous period`;
  comparison.classList.toggle('text-[#D62828]', difference > 0);
  comparison.classList.toggle('text-[#166534]', difference < 0);
  comparison.classList.toggle('text-[#374151]', difference === 0);

  const canvas = document.getElementById('trendUsageChart');
  if (typeof Chart === 'undefined') {
    throw new Error('Chart.js is not available for the usage trend.');
  }
  const colors = getThemeColors();
  const yearly = state.period === 'yearly';
  const isIndonesian = document.documentElement.lang === 'id';
  const config = {
    type: yearly ? 'bar' : 'line',
    data: {
      labels: result.labels,
      datasets: yearly
        ? [{
            label: isIndonesian ? 'Penggunaan bersih Goods Issue' : 'Net goods issue usage',
            data: result.current,
            backgroundColor: ['#9CA3AF', '#6B7280', '#D62828'],
            borderRadius: 4
          }]
        : [
            {
              label: isIndonesian ? 'Periode terpilih' : 'Selected period',
              data: result.current,
              borderColor: '#D62828',
              backgroundColor: 'rgba(214, 40, 40, 0.12)',
              fill: true,
              tension: 0.25,
              borderWidth: 2.5,
              pointRadius: 2.5
            },
            {
              label: isIndonesian ? 'Periode sebelumnya' : 'Previous period',
              data: result.previous,
              borderColor: '#6B7280',
              backgroundColor: 'transparent',
              borderDash: [5, 4],
              tension: 0.25,
              borderWidth: 2,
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
        x: {
          grid: { display: false },
          ticks: { color: colors.muted, maxRotation: 0, autoSkip: true }
        },
        y: {
          beginAtZero: true,
          ticks: { color: colors.muted },
          grid: { color: colors.grid }
        }
      },
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: colors.text, usePointStyle: true, font: { family: 'Inter', size: 11 } }
        },
        tooltip: { mode: 'index', intersect: false }
      }
    }
  };

  if (chart && chart.config.type === config.type) {
    chart.data = config.data;
    chart.options = config.options;
    chart.update('none');
  } else {
    if (chart) chart.destroy();
    chart = new Chart(canvas.getContext('2d'), config);
  }
}

export async function initializeUsageTrends(dataPromise = getSapDemoData()) {
  window.addEventListener('themechange', renderTrend);
  document.getElementById('trendPeriodFilter').addEventListener('change', event => {
    state.period = event.target.value;
    renderTrend();
  });
  document.getElementById('trendMaterialFilter').addEventListener('change', event => {
    state.material = event.target.value;
    renderTrend();
  });
  document.getElementById('trendPlantFilter').addEventListener('change', event => {
    state.plant = event.target.value;
    renderTrend();
  });
  // document.getElementById('trendWarehouseFilter').addEventListener('change', event => {
  //   state.storageLocation = event.target.value;
  //   renderTrend();
  // });
  document.getElementById('themeToggleBtn').addEventListener('click', () => {
    requestAnimationFrame(renderTrend);
  });
  document.getElementById('languageToggleBtn').addEventListener('click', () => requestAnimationFrame(renderTrend));

  try {
    state.data = await dataPromise;
    const materialSelect = document.getElementById('trendMaterialFilter');
    materialSelect.innerHTML = '<option value="ALL">All Materials</option>' +
      state.data.materialMaster
        .map(material => `<option value="${escapeHtml(material.material)}">${escapeHtml(material.material)} — ${escapeHtml(material.materialDescription)}</option>`)
        .join('');
    const options = getSapPlantAndLocationOptions();
    setSelectOptions(document.getElementById('trendPlantFilter'), options.plants, 'All Plants');
    // setSelectOptions(document.getElementById('trendWarehouseFilter'), options.storageLocations, 'All Warehouses');
    renderTrend();
  } catch (error) {0
    console.error('Unable to initialize usage trend filters.', error);
    document.getElementById('trendWindowLabel').textContent = 'Trend data unavailable';
    document.getElementById('trendComparison').textContent = 'Could not load usage history.';
  }
}
