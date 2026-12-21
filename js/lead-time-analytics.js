import { getSapDemoData } from './api.js?v=warehouse-maintenance-1';

const PR_KEY = 'inventory_demo_purchase_requisitions_v1';
const PR_TARGET_KEY = 'inventory_demo_lead_time_targets_v1';

const state = {
  data: null,
  chartType: 'line',
  timeframe: '1M',
  zoom: 1,
  runningSearch: '',
  leadChart: null,
  matrixChart: null,
  distributionChart: null,
  yoyChart: null,
  distributionSelection: null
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

function average(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function validReceiptRows(data) {
  return (data.goodsReceipts || []).filter(receipt =>
    Number(receipt.movementType) === 101 &&
    !receipt.isReversal &&
    !receipt.reversedBy &&
    !receipt.reversalOf
  );
}

function getStoredPurchaseRequisitions() {
  try {
    const records = JSON.parse(localStorage.getItem(PR_KEY) || '[]');
    return Array.isArray(records) ? records : [];
  } catch (error) {
    console.error('Unable to load locally stored purchase requisitions.', error);
    return [];
  }
}

function getTargetOverrides() {
  try {
    const value = JSON.parse(localStorage.getItem(PR_TARGET_KEY) || '{}');
    return value && typeof value === 'object' ? value : {};
  } catch (error) {
    console.error('Unable to load lead-time targets.', error);
    return {};
  }
}

function getTargetLeadTime(material, data) {
  const overrides = getTargetOverrides();
  const overridden = Number(overrides[material]);
  if (Number.isFinite(overridden) && overridden > 0) return overridden;
  const history = (calculateProcurementFromActualCache || data.__procurementActualCache || [])
    .filter(row => row.material === material)
    .map(row => row.leadTime)
    .filter(value => Number.isFinite(value));
  return history.length ? Math.round(median(history)) : null;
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
    const receipts = (receiptsByPo.get(order.purchaseOrder) || [])
      .sort((a, b) => a.postingDate.localeCompare(b.postingDate));
    let accumulated = 0;
    let finalReceiptDate = '';
    const ordered = Number(order.orderedQuantity || 0);
    for (const receipt of receipts) {
      accumulated += Math.abs(Number(receipt.qtyInUnit || receipt.quantity || 0));
      if (ordered > 0 && accumulated >= ordered) {
        finalReceiptDate = receipt.postingDate;
        break;
      }
    }

    if (finalReceiptDate && ordered > 0) {
      const procurementStartDate = order.employeePurchaseRequisitionDate ||
        order.purchaseRequisitionDate || '';
      if (!procurementStartDate) {
        // A complete GR cannot establish Lead Time until the employee PR date is available.
        return;
      }
      actual.push({
        ...order,
        poItem: '0001',
        prNumber: order.employeePurchaseRequisition || order.purchaseRequisition || '',
        prItem: order.purchaseRequisitionItem || '',
        portalPrNumber: order.portalPurchaseRequisition || '',
        portalPrDate: order.portalPurchaseRequisitionDate || '',
        lpsNumber: order.lpsNumber || '',
        lpsDate: order.lpsDate || '',
        lpsStatus: order.lpsStatus || '',
        ringiNumber: order.ringiNumber || '',
        ringiDate: order.ringiDate || '',
        ringiStatus: order.ringiStatus || '',
        procurementStartDate,
        startDateSource: procurementStartDate ? 'Employee PR Date (SAP)' : 'Not available',
        finalReceiptDate,
        leadTime: procurementStartDate ? diffDays(procurementStartDate, finalReceiptDate) : null,
        validReceived: accumulated,
        firstReceiptDate: receipts[0]?.postingDate || '',
        grStatus: accumulated >= ordered ? 'Complete' : 'Partial',
        requisitionerPath: order.requisitionerPath === true
      });
      return;
    }

    if (order.purchasingStatus === 'Cancelled') return;
    const outstanding = Math.max(0, ordered - accumulated);
    if (outstanding <= 0) return;

    const due = dateOnly(order.expectedDeliveryDate);
    const today = dateOnly(asOf);
    let status = 'On Track';
    if (due && today) {
      const remaining = Math.round((due - today) / 86400000);
      if (remaining < 0) status = 'Overdue';
      else if (remaining <= 7) status = 'Approaching Due';
    }
    if (accumulated > 0) status = status === 'Overdue' ? 'Overdue' : 'Partially Received';
    const procurementStartDate = order.employeePurchaseRequisitionDate ||
      order.purchaseRequisitionDate || '';
    running.push({
      ...order,
      poItem: '0001',
      prNumber: order.employeePurchaseRequisition || order.purchaseRequisition || '',
      prItem: order.purchaseRequisitionItem || '',
      portalPrNumber: order.portalPurchaseRequisition || '',
      portalPrDate: order.portalPurchaseRequisitionDate || '',
      procurementStartDate,
      startDateSource: procurementStartDate ? 'Employee PR Date (SAP)' : 'Not available',
      outstandingQuantity: outstanding,
      receivedQuantity: accumulated,
      runningLeadTime: procurementStartDate ? diffDays(procurementStartDate, asOf) : null,
      estimatedLeadTime: getEstimatedLeadTime(order.material, data),
      targetLeadTime: getTargetLeadTime(order.material, data),
      status,
      documentType: 'PO'
    });
  });

  getStoredPurchaseRequisitions()
    .filter(pr => !['Cancelled', 'Closed', 'Completed', 'Received'].includes(pr.status))
    .forEach(pr => {
      const target = getTargetLeadTime(pr.material, data);
      const runningLeadTime = diffDays(pr.requestDate, asOf);
      running.push({
        purchaseOrder: pr.number,
        poItem: '0001',
        prNumber: pr.number,
        prItem: '0001',
        procurementStartDate: pr.requestDate,
        startDateSource: 'Purchase Requisition',
        material: pr.material,
        materialDescription: pr.description,
        supplier: 'Not assigned',
        plant: pr.plant,
        storageLocation: pr.storage,
        outstandingQuantity: Number(pr.quantity || 0),
        receivedQuantity: 0,
        runningLeadTime,
        estimatedLeadTime: getEstimatedLeadTime(pr.material, data),
        targetLeadTime: target,
        status: pr.status === 'Urgent' ? 'Overdue' : pr.status || 'Waiting Approval',
        documentType: 'PR'
      });
    });

  return { actual, running, asOf };
}

function getEstimatedLeadTime(material, data) {
  const rows = (calculateProcurementFromActualCache?.length
    ? calculateProcurementFromActualCache
    : (data.__procurementActualCache || []))
    .filter(row => row.material === material)
    .map(row => row.leadTime)
    .filter(value => Number.isFinite(value));
  if (!rows.length) return null;
  const recent = rows.slice(-5);
  return Math.round(median(recent));
}

let calculateProcurementFromActualCache = null;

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
    if (issue.isReversal || Number(issue.movementType) !== 201 || issue.reversedBy || issue.reversalOf) return;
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
      ? average(intervals)
      : 180;
    const frequency = dates.length;
    const consistency = intervals.length
      ? 1 - Math.min(1, average(intervals.map(value => Math.abs(value - avgInterval))) / Math.max(avgInterval, 1))
      : 0;
    const standard = frequency >= 6 && avgInterval <= 45 && consistency >= 0.35;
    classifications.set(material, {
      classification: standard ? 'Standard' : 'Special',
      frequency,
      quantity: entry.quantity,
      avgInterval,
      consistency,
      dates
    });
  });
  return classifications;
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
  return {
    actual: actual.filter(record => matches(record) &&
      (!startDate || record.finalReceiptDate >= startDate) &&
      (!endDate || record.finalReceiptDate <= endDate)),
    running: running.filter(matches)
  };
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

function bucketKey(date) {
  const timeframe = state.timeframe;
  if (!date) return '';
  if (timeframe === '1D' || timeframe === '1W') {
    if (timeframe === '1D') return date;
    const d = dateOnly(date);
    d.setDate(d.getDate() - d.getDay());
    return d.toISOString().slice(0, 10);
  }
  return timeframe === '1Y' || timeframe === 'ALL' ? date.slice(0, 4) : date.slice(0, 7);
}

function buildTrend(actual) {
  const rangeStart = getTimeframeRange(state.timeframe, state.data.asOfDate);
  const rows = actual.filter(row => !rangeStart || row.finalReceiptDate >= rangeStart);
  const buckets = new Map();
  rows.forEach(row => {
    const key = bucketKey(row.finalReceiptDate);
    const values = buckets.get(key) || [];
    values.push(row);
    buckets.set(key, values);
  });
  return [...buckets.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([period, values]) => {
    const actualLead = average(values.map(row => row.leadTime));
    const estimatedValues = values.map(row => getEstimatedLeadTime(row.material, state.data)).filter(value => Number.isFinite(value));
    const targetValues = values.map(row => getTargetLeadTime(row.material, state.data)).filter(value => Number.isFinite(value));
    const estimatedLead = estimatedValues.length ? average(estimatedValues) : null;
    const targetLead = targetValues.length ? average(targetValues) : null;
    return { period, actualLead, estimatedLead, targetLead, count: values.length };
  });
}

function getThemeColors() {
  const dark = document.body.classList.contains('dark-mode');
  return { text: dark ? '#F9FAFB' : '#374151', muted: dark ? '#CBD5E1' : '#6B7280', grid: dark ? '#374151' : '#E5E7EB' };
}

function renderChart(filtered) {
  const canvas = document.getElementById('leadTimeChart');
  const empty = document.getElementById('leadTimeChartEmpty');
  const trend = buildTrend(filtered.actual);
  empty.classList.toggle('hidden', trend.length > 0);
  if (!trend.length) {
    if (state.leadChart) state.leadChart.destroy();
    state.leadChart = null;
    return;
  }
  const colors = getThemeColors();
  const area = state.chartType === 'area';
  const isIndonesian = document.documentElement.lang === 'id';
  const config = {
    type: 'line',
    data: {
      labels: trend.map(row => row.period),
      datasets: [
        { label: isIndonesian ? 'Lead Time Aktual' : 'Actual Lead Time', data: trend.map(row => Number(row.actualLead.toFixed(1))), borderColor: '#D62828', backgroundColor: area ? 'rgba(214,40,40,0.12)' : 'transparent', fill: area, tension: 0.25, pointRadius: 3 },
        { label: isIndonesian ? 'Lead Time Perkiraan' : 'Estimated Lead Time', data: trend.map(row => row.estimatedLead === null ? null : Number(row.estimatedLead.toFixed(1))), borderColor: '#2563EB', backgroundColor: 'transparent', borderDash: [5, 4], tension: 0.25, pointRadius: 2 },
        { label: 'Historical Median Target', data: trend.map(row => row.targetLead === null ? null : Number(row.targetLead.toFixed(1))), borderColor: '#166534', backgroundColor: 'transparent', borderDash: [2, 3], tension: 0, pointRadius: 2 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      scales: { x: { grid: { display: false }, ticks: { color: colors.muted } }, y: { beginAtZero: true, ticks: { callback: value => `${value}${isIndonesian ? ' hari' : 'd'}`, color: colors.muted }, grid: { color: colors.grid } } },
      plugins: { legend: { display: false }, tooltip: { callbacks: { afterBody: items => `${isIndonesian ? 'PR Selesai' : 'Completed PR'}: ${trend[items[0]?.dataIndex]?.count || 0}` } } }
    }
  };
  if (state.leadChart) state.leadChart.destroy();
  state.leadChart = new Chart(canvas.getContext('2d'), config);
}

function renderDistribution(actual) {
  const map = new Map();
  actual.forEach(row => {
    const days = Number(row.leadTime);
    if (!Number.isFinite(days)) return;
    const list = map.get(days) || [];
    list.push(row);
    map.set(days, list);
  });
  const entries = [...map.entries()].sort(([a], [b]) => a - b);
  const canvas = document.getElementById('leadTimeDistributionChart');
  if (state.distributionChart) state.distributionChart.destroy();
  if (!entries.length) {
    document.getElementById('leadTimeDistributionDetail').textContent = 'No completed material transactions in the current filters.';
    return;
  }
  const colors = getThemeColors();
  state.distributionChart = new Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: {
      labels: entries.map(([days]) => `${days}d`),
      datasets: [{
        label: 'Completed material transactions',
        data: entries.map(([, rows]) => rows.length),
        backgroundColor: '#D62828',
        borderRadius: 3,
        maxBarThickness: 28
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      scales: {
        x: { ticks: { color: colors.muted }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { precision: 0, color: colors.muted }, grid: { color: colors.grid } }
      },
      plugins: { legend: { display: false } },
      onClick: (_event, elements) => {
        if (!elements.length) return;
        const [days, rows] = entries[elements[0].index];
        state.distributionSelection = days;
        document.getElementById('leadTimeDistributionDetail').textContent =
          `${rows.length} material transaction${rows.length === 1 ? '' : 's'} with an actual lead time of ${days} days.`;
        document.getElementById('leadTimeDistributionDetailBody').innerHTML = rows.map(row => `
          <tr class="hover:bg-[#F8F9FA]">
            <td class="px-3 py-2 font-bold tabular-nums">${days}d</td>
            <td class="px-3 py-2 font-mono font-bold">${escapeHtml(row.material)}<span class="block font-normal text-[#6B7280]">${escapeHtml(row.materialDescription || 'Not available')}</span></td>
            <td class="px-3 py-2">${escapeHtml(row.prNumber || 'Not available')}<span class="block text-[10px] text-[#6B7280]">${escapeHtml(row.procurementStartDate || 'Date not available')}</span></td>
            <td class="px-3 py-2">${escapeHtml(row.portalPrNumber || 'Not available')}<span class="block text-[10px] text-[#6B7280]">${escapeHtml(row.portalPrDate || 'Date not available')}</span></td>
            <td class="px-3 py-2">${escapeHtml(row.purchaseOrder || 'Not available')}<span class="block text-[10px] text-[#6B7280]">${escapeHtml(row.supplier || 'Supplier not available')}</span></td>
            <td class="px-3 py-2">${escapeHtml(row.plant || 'Not available')}</td>
            <td class="px-3 py-2 text-right tabular-nums">${escapeHtml(row.validReceived ?? 'Not available')}</td>
            <td class="px-3 py-2">${escapeHtml(row.firstReceiptDate || 'Not available')}<span class="block text-[10px] text-[#6B7280]">${escapeHtml(row.grStatus || 'Status not available')}</span></td>
          </tr>`).join('');
      }
    }
  });
}

function renderYoY(actual) {
  const asOf = dateOnly(state.data.asOfDate) || new Date();
  const currentYear = asOf.getFullYear();
  const priorYear = currentYear - 1;
  const currentCutoffMonth = asOf.getMonth();
  const currentRows = actual.filter(row => {
    const date = dateOnly(row.finalReceiptDate);
    return date && date.getFullYear() === currentYear && date.getMonth() <= currentCutoffMonth;
  });
  const priorRows = actual.filter(row => {
    const date = dateOnly(row.finalReceiptDate);
    return date && date.getFullYear() === priorYear && date.getMonth() <= currentCutoffMonth;
  });
  const currentValues = currentRows.map(row => row.leadTime).filter(Number.isFinite);
  const priorValues = priorRows.map(row => row.leadTime).filter(Number.isFinite);
  const currentAvg = currentValues.length ? average(currentValues) : null;
  const priorAvg = priorValues.length ? average(priorValues) : null;
  const change = currentAvg !== null && priorAvg !== null ? currentAvg - priorAvg : null;
  const changeLabel = change === null ? 'No equal-period comparison'
    : change < 0 ? `Faster by ${Math.abs(change).toFixed(1)} days`
      : change > 0 ? `Slower by ${change.toFixed(1)} days`
        : 'No average change';

  document.getElementById('leadTimeYoYSummary').innerHTML = [
    [`${priorYear} average`, priorAvg === null ? 'N/A' : `${priorAvg.toFixed(1)}d`],
    [`${currentYear} average`, currentAvg === null ? 'N/A' : `${currentAvg.toFixed(1)}d`],
    [`${priorYear} median`, priorValues.length ? `${median(priorValues).toFixed(1)}d` : 'N/A'],
    [`${currentYear} median`, currentValues.length ? `${median(currentValues).toFixed(1)}d` : 'N/A'],
    [`${priorYear} completed`, priorRows.length.toLocaleString()],
    ['Change', changeLabel]
  ].map(([label, value]) => `<div class="rounded-lg bg-[#F8F9FA] p-2"><div class="text-[9px] uppercase font-bold text-[#6B7280]">${escapeHtml(label)}</div><div class="mt-1 text-sm font-extrabold text-[#1F2937]">${escapeHtml(value)}</div></div>`).join('');

  const canvas = document.getElementById('leadTimeYoYChart');
  if (state.yoyChart) state.yoyChart.destroy();
  state.yoyChart = new Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: {
      labels: [`${priorYear}`, `${currentYear}`],
      datasets: [{
        label: 'Average Lead Time',
        data: [priorAvg, currentAvg],
        backgroundColor: ['#9CA3AF', '#D62828'],
        borderRadius: 3,
        maxBarThickness: 44
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      scales: { y: { beginAtZero: true, ticks: { callback: value => `${value}d` } }, x: { grid: { display: false } } },
      plugins: { legend: { display: false } }
    }
  });
}

function renderRunningRows(running) {
  const query = state.runningSearch.toLowerCase();
  const rows = running
    .filter(row => !query || `${row.purchaseOrder} ${row.prNumber} ${row.material} ${row.materialDescription} ${row.supplier}`.toLowerCase().includes(query))
    .slice(0, 50);
  document.getElementById('leadTimeRunningBody').innerHTML = rows.length
    ? rows.map(row => {
        const statusClass = row.status === 'Overdue'
          ? 'bg-[#FEE2E2] text-[#991B1B]'
          : row.status === 'Approaching Due' || row.status === 'Partially Received'
            ? 'bg-[#FEF3C7] text-[#92400E]'
            : 'bg-[#F3F4F6] text-[#374151]';
        const estimatedDate = dateOnly(row.procurementStartDate);
        const estimate = Number(row.estimatedLeadTime);
        if (estimatedDate && Number.isFinite(estimate) && estimate > 0) {
          estimatedDate.setDate(estimatedDate.getDate() + estimate);
        }
        const estimatedText = estimatedDate && Number.isFinite(estimate) && estimate > 0
          ? estimatedDate.toISOString().slice(0, 10)
          : 'Not available';
        return `<tr class="hover:bg-[#F8F9FA]">
          <td class="px-3 py-2 font-mono font-bold">${escapeHtml(row.prNumber || '-')}<span class="block font-normal text-[#6B7280]">${escapeHtml(row.prItem || '')}</span></td>
          <td class="px-3 py-2"><span class="font-bold">${escapeHtml(row.material)}</span><span class="block text-[#6B7280]">${escapeHtml(row.materialDescription)}</span></td>
          <td class="px-3 py-2 whitespace-nowrap">${escapeHtml(row.procurementStartDate)}<span class="block text-[10px] text-[#6B7280]">${escapeHtml(row.startDateSource)}</span></td>
          <td class="px-3 py-2 text-right font-bold tabular-nums">${row.runningLeadTime ?? 'N/A'}</td>
          <td class="px-3 py-2 text-right tabular-nums">${row.estimatedLeadTime ?? 'N/A'}</td>
          <td class="px-3 py-2 whitespace-nowrap">${escapeHtml(estimatedText)}</td>
          <td class="px-3 py-2"><span class="inline-flex rounded-full px-2 py-1 text-[10px] font-bold ${statusClass}">${escapeHtml(row.status)}</span></td>
        </tr>`;
      }).join('')
    : '<tr><td colspan="7" class="px-3 py-8 text-center text-[#6B7280]">No outstanding purchase requests match the filters.</td></tr>';
}

function buildMaterialAnalysis(actual, classifications) {
  const byMaterial = new Map();
  actual.forEach(row => {
    const values = byMaterial.get(row.material) || [];
    values.push(row.leadTime);
    byMaterial.set(row.material, values);
  });
  const rows = [];
  (state.data.materialMaster || []).forEach(material => {
    const leadValues = byMaterial.get(material.material) || [];
    const classification = classifications.get(material.material);
    const target = getTargetLeadTime(material.material, state.data);
    const estimated = leadValues.length ? Math.round(median(leadValues.slice(-5))) : target;
    const actualAverage = leadValues.length ? average(leadValues) : null;
    rows.push({
      material: material.material,
      description: material.materialDescription,
      classification: classification?.classification || 'Special',
      completed: leadValues.length,
      average: actualAverage,
      median: leadValues.length ? median(leadValues) : null,
      estimated,
      target,
      longLead: target !== null && actualAverage !== null ? actualAverage > target : false,
      limited: leadValues.length < 3
    });
  });
  return rows;
}

function renderMaterialAnalysis(actual, classifications) {
  const rows = buildMaterialAnalysis(actual, classifications)
    .filter(row => {
      const material = document.getElementById('leadTimeMaterialFilter')?.value || 'ALL';
      const classification = document.getElementById('leadTimeClassificationFilter')?.value || 'ALL';
      return (material === 'ALL' || row.material === material) &&
        (classification === 'ALL' || row.classification === classification);
    })
    .sort((a, b) => b.completed - a.completed)
    .slice(0, 30);
  document.getElementById('leadTimeMaterialBody').innerHTML = rows.length
    ? rows.map(row => `<tr class="hover:bg-[#F8F9FA]">
        <td class="px-3 py-2 font-mono font-bold">${escapeHtml(row.material)}</td>
        <td class="px-3 py-2">${escapeHtml(row.description)}</td>
        <td class="px-3 py-2">${escapeHtml(row.classification)}</td>
        <td class="px-3 py-2 text-right tabular-nums">${row.completed}</td>
        <td class="px-3 py-2 text-right tabular-nums">${row.average === null ? '-' : `${row.average.toFixed(1)}d`}</td>
        <td class="px-3 py-2 text-right tabular-nums">${row.median === null ? '-' : `${row.median.toFixed(1)}d`}</td>
        <td class="px-3 py-2 text-right tabular-nums">${row.estimated}d</td>
        <td class="px-3 py-2 text-right tabular-nums">${row.target === null ? 'Not available' : `${row.target}d`}</td>
        <td class="px-3 py-2">${row.longLead ? '<span class="text-[#D62828] font-bold">Long Lead</span>' : '<span class="text-[#166534] font-bold">Normal</span>'}</td>
        <td class="px-3 py-2 whitespace-nowrap">${row.limited ? 'Limited history' : 'Historical data'}${row.target === null ? '' : `<button type="button" data-target-material="${escapeHtml(row.material)}" data-target-value="${row.target}" class="ml-2 rounded border border-[#D1D5DB] px-1.5 py-0.5 text-[10px]">Set target</button>`}</td>
      </tr>`).join('')
    : '<tr><td colspan="10" class="px-3 py-8 text-center text-[#6B7280]">No material analysis data matches the filters.</td></tr>';
  document.querySelectorAll('[data-target-material]').forEach(button => {
    button.addEventListener('click', () => {
      const next = window.prompt(
        document.documentElement.lang === 'id'
          ? `Target Lead Time untuk ${button.dataset.targetMaterial} (hari)`
          : `Target Lead Time for ${button.dataset.targetMaterial} (days)`,
        button.dataset.targetValue
      );
      const days = Number(next);
      if (!Number.isFinite(days) || days <= 0) return;
      const overrides = getTargetOverrides();
      overrides[button.dataset.targetMaterial] = days;
      localStorage.setItem(PR_TARGET_KEY, JSON.stringify(overrides));
      renderAll();
    });
  });
}

function renderRareUsage(classifications) {
  const asOf = dateOnly(state.data.asOfDate) || new Date();
  const rows = [...classifications.entries()].map(([material, entry]) => {
    const master = (state.data.materialMaster || []).find(item => item.material === material);
    const lastIssue = entry.dates.length ? entry.dates.at(-1) : null;
    const daysSince = lastIssue ? diffDays(lastIssue, state.data.asOfDate) : 365;
    return { material, description: master?.materialDescription || '', entry, lastIssue, daysSince };
  }).filter(row => row.entry.classification === 'Special')
    .sort((a, b) => b.daysSince - a.daysSince)
    .slice(0, 20);
  document.getElementById('leadTimeRareBody').innerHTML = rows.length
    ? rows.map(row => `<tr>
        <td class="px-3 py-2 font-mono font-bold">${escapeHtml(row.material)}</td>
        <td class="px-3 py-2">${escapeHtml(row.description)}</td>
        <td class="px-3 py-2 text-right tabular-nums">${row.entry.frequency}</td>
        <td class="px-3 py-2 whitespace-nowrap">${escapeHtml(row.lastIssue || 'No GI recorded')}</td>
        <td class="px-3 py-2 text-right tabular-nums">${row.daysSince}</td>
        <td class="px-3 py-2 text-[#92400E]">Limited prediction confidence</td>
      </tr>`).join('')
    : '<tr><td colspan="6" class="px-3 py-8 text-center text-[#6B7280]">No rare-usage material identified.</td></tr>';
}

function renderSuddenUsageAndReplenishment() {
  const asOf = state.data.asOfDate;
  const issueRows = (state.data.goodsIssues || []).filter(issue =>
    !issue.isReversal && !issue.reversedBy && !issue.reversalOf &&
    Number(issue.movementType) === 201);
  const alerts = [];
  const replenish = [];

  (state.data.mb52Snapshot || []).forEach(stock => {
    if (!['ALL', stock.Plant].includes(document.getElementById('leadTimePlantFilter')?.value || 'ALL')) return;
    const materialFilter = document.getElementById('leadTimeMaterialFilter')?.value || 'ALL';
    if (materialFilter !== 'ALL' && stock.Material !== materialFilter) return;
    const issues = issueRows.filter(issue => issue.material === stock.Material && issue.plant === stock.Plant);
    const quantities = issues.map(issue => Math.abs(Number(issue.qtyInUnit || issue.quantity || 0)));
    const mean = average(quantities);
    const latest = issues.slice().sort((a, b) => b.postingDate.localeCompare(a.postingDate))[0];
    const latestQty = latest ? Math.abs(Number(latest.qtyInUnit || latest.quantity || 0)) : 0;
    const spikeThreshold = Math.max(2, mean * 2);
    const stockQty = Number(stock.Unrestricted || 0);
    const reorderLevel = Number(stock.reorderLevel || 0);
    const minimumStock = Number(stock.minimumStock || 0);
    const maximumStock = Number(stock.maximumStock || 0);
    const isSpike = quantities.length >= 3 && latestQty >= spikeThreshold;
    if (isSpike || stockQty <= reorderLevel || stockQty < minimumStock) {
      alerts.push({
        material: stock.Material,
        description: stock.MaterialDescription,
        plant: stock.Plant,
        stockQty,
        reorderLevel,
        isSpike,
        latestDate: latest?.postingDate || '-',
        latestQty,
        threshold: spikeThreshold,
        severity: stockQty <= 0 || stockQty <= reorderLevel ? 'critical' : 'warning'
      });
    }

    if (stockQty <= reorderLevel) {
      const outstanding = (state.data.purchasingOrders || [])
        .filter(order => order.material === stock.Material && order.plant === stock.Plant &&
          order.purchasingStatus !== 'Cancelled')
        .reduce((sum, order) => sum + Math.max(0, Number(order.outstandingQuantity || 0)), 0);
      const inventoryPosition = stockQty + outstanding;
      const target = getTargetLeadTime(stock.Material, state.data);
      const estimated = getEstimatedLeadTime(stock.Material, state.data);
      const recommended = Math.max(0, maximumStock - inventoryPosition);
      replenish.push({
        material: stock.Material,
        description: stock.MaterialDescription,
        plant: stock.Plant,
        stockQty,
        inventoryPosition,
        minimumStock,
        reorderLevel,
        maximumStock,
        estimated,
        target,
        safetyStock: minimumStock,
        recommended,
        reason: `Stock is at/below reorder level (${reorderLevel}); outstanding PO is ${outstanding}.`
      });
    }
  });

  document.getElementById('leadTimeAlertBody').innerHTML = alerts.length
    ? alerts.slice(0, 30).map(row => `<tr>
        <td class="px-3 py-2 font-mono font-bold">${escapeHtml(row.material)}</td>
        <td class="px-3 py-2">${escapeHtml(row.description)}</td>
        <td class="px-3 py-2">${escapeHtml(row.plant)}</td>
        <td class="px-3 py-2 text-right tabular-nums">${row.stockQty}</td>
        <td class="px-3 py-2 text-right tabular-nums">${row.reorderLevel}</td>
        <td class="px-3 py-2">${row.isSpike ? `Spike: ${row.latestQty} on ${escapeHtml(row.latestDate)} (threshold ${row.threshold.toFixed(1)})` : 'Stock risk'}</td>
        <td class="px-3 py-2"><span class="${row.severity === 'critical' ? 'text-[#991B1B]' : 'text-[#92400E]'} font-bold">${row.severity === 'critical' ? 'Critical' : 'Warning'}</span></td>
      </tr>`).join('')
    : '<tr><td colspan="7" class="px-3 py-8 text-center text-[#6B7280]">No sudden usage or stock-risk alerts.</td></tr>';

  document.getElementById('leadTimeReplenishmentBody').innerHTML = replenish.length
    ? replenish.slice(0, 30).map(row => `<tr>
        <td class="px-3 py-2 font-mono font-bold">${escapeHtml(row.material)}</td>
        <td class="px-3 py-2">${escapeHtml(row.description)}</td>
        <td class="px-3 py-2 text-right tabular-nums">${row.stockQty}</td>
        <td class="px-3 py-2 text-right tabular-nums">${row.inventoryPosition}</td>
        <td class="px-3 py-2 text-right tabular-nums">${row.reorderLevel}</td>
        <td class="px-3 py-2 text-right tabular-nums">${row.maximumStock}</td>
        <td class="px-3 py-2 text-right tabular-nums">${row.estimated == null ? 'N/A' : `${row.estimated}d`} / ${row.target == null ? 'N/A' : `${row.target}d`}</td>
        <td class="px-3 py-2 text-right font-bold tabular-nums">${row.recommended}</td>
        <td class="px-3 py-2">${escapeHtml(row.reason)}</td>
        <td class="px-3 py-2"><button type="button" data-add-pr-material="${escapeHtml(row.material)}" data-add-pr-plant="${escapeHtml(row.plant)}" data-add-pr-quantity="${row.recommended}" class="rounded-lg border border-[#D62828] px-2 py-1 text-[10px] font-bold text-[#991B1B]">Open Add PR</button></td>
      </tr>`).join('')
    : '<tr><td colspan="10" class="px-3 py-8 text-center text-[#6B7280]">No replenishment recommendations at this time.</td></tr>';

  document.querySelectorAll('[data-add-pr-material]').forEach(button => {
    button.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('lead-time-open-add-pr', {
        detail: {
          material: button.dataset.addPrMaterial,
          plant: button.dataset.addPrPlant,
          quantity: Number(button.dataset.addPrQuantity || 0),
          recommendation: true
        }
      }));
    });
  });
}

function renderMatrix(classifications) {
  const groups = new Map([
    ['Standard', 0],
    ['Special', 0]
  ]);
  classifications.forEach(entry => groups.set(entry.classification, (groups.get(entry.classification) || 0) + 1));
  const canvas = document.getElementById('leadTimeMatrixChart');
  if (state.matrixChart) state.matrixChart.destroy();
  const isIndonesian = document.documentElement.lang === 'id';
  state.matrixChart = new Chart(canvas.getContext('2d'), {
    type: 'doughnut',
    data: { labels: [...groups.keys()].map(label => isIndonesian ? ({ Standard: 'Standar', Special: 'Khusus' }[label] || label) : label), datasets: [{ data: [...groups.values()], backgroundColor: ['#166534', '#D62828'], borderWidth: 2, borderColor: document.body.classList.contains('dark-mode') ? '#111827' : '#FFFFFF' }] },
    options: { responsive: true, maintainAspectRatio: false, animation: false, cutout: '58%', plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } } } }
  });
  document.getElementById('leadTimeStandardCount').textContent = String(groups.get('Standard') || 0);
  document.getElementById('leadTimeSpecialCount').textContent = String(groups.get('Special') || 0);
}

function renderKpis(actual, running) {
  const estimatedValues = running.map(row => row.estimatedLeadTime).filter(value => Number.isFinite(value));
  const estimated = estimatedValues.length ? average(estimatedValues) : 0;
  const targetEligible = actual.filter(row => getTargetLeadTime(row.material, state.data) !== null);
  const achieved = targetEligible.filter(row =>
    row.leadTime <= getTargetLeadTime(row.material, state.data)).length;
  const achievement = targetEligible.length ? (achieved / targetEligible.length) * 100 : 0;
  const averageActual = actual.length ? average(actual.map(row => row.leadTime)) : 0;
  const kpis = [
    ['Average Actual', `${averageActual.toFixed(1)} days`],
    ['Average Estimated', estimatedValues.length ? `${estimated.toFixed(1)} days` : 'Not available'],
    ['Completed Items', actual.length.toLocaleString()],
    ['Running PR', running.length.toLocaleString()],
    ['Target Achievement', `${achievement.toFixed(1)}%`],
    ['Historical Long Lead', String(new Set(actual.filter(row => {
      const target = getTargetLeadTime(row.material, state.data);
      return target !== null && row.leadTime > target;
    }).map(row => row.material)).size)]
  ];
  document.getElementById('leadTimeKpis').innerHTML = kpis.map(([label, value]) =>
    `<div class="rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-3">
      <span class="block text-[10px] font-bold uppercase text-[#6B7280]">${escapeHtml(label)}</span>
      <span class="mt-1 block text-xl font-extrabold text-[#1F2937] tabular-nums">${escapeHtml(value)}</span>
    </div>`).join('');
  document.getElementById('leadTimeTargetAchievement').textContent =
    targetEligible.length
      ? `${achieved}/${targetEligible.length} completed procurement cycles met historical median targets`
      : 'No historical median target is available in the current filters';
}

function populateFilters(data) {
  document.getElementById('leadTimeMaterialFilter').innerHTML =
    '<option value="ALL">All Materials</option>' +
    (data.materialMaster || []).map(material =>
      `<option value="${escapeHtml(material.material)}">${escapeHtml(material.material)} - ${escapeHtml(material.materialDescription)}</option>`).join('');
  const suppliers = [...new Set((data.purchasingOrders || []).map(order => order.supplier).filter(Boolean))].sort();
  document.getElementById('leadTimeSupplierFilter').innerHTML =
    '<option value="ALL">All Suppliers</option>' +
    suppliers.map(supplier => `<option value="${escapeHtml(supplier)}">${escapeHtml(supplier)}</option>`).join('');
}

function renderAll() {
  if (!state.data) return;
  let procurement = calculateProcurement(state.data);
  calculateProcurementFromActualCache = procurement.actual;
  state.data.__procurementActualCache = procurement.actual;
  procurement = calculateProcurement(state.data);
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
  renderDistribution(filtered.actual);
  renderYoY(filtered.actual);
  renderRunningRows(filtered.running);
  renderMatrix(classifications);
  renderMaterialAnalysis(filtered.actual, classifications);
  renderRareUsage(classifications);
  renderSuddenUsageAndReplenishment();
  document.getElementById('leadTimeLastUpdated').textContent =
    `Last updated: ${new Date().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} · DEMO`;
}

export async function initializeLeadTimeAnalytics(dataPromise = getSapDemoData()) {
  try {
    state.data = await dataPromise;
    populateFilters(state.data);
    ['leadTimePlantFilter', 'leadTimeMaterialFilter', 'leadTimeClassificationFilter', 'leadTimeSupplierFilter', 'leadTimeStartDate', 'leadTimeEndDate']
      .forEach(id => document.getElementById(id)?.addEventListener('change', renderAll));
    document.querySelectorAll('.lead-chart-type').forEach(button => {
      button.addEventListener('click', () => {
        state.chartType = button.dataset.chartType;
        document.querySelectorAll('.lead-chart-type').forEach(item => item.className = 'lead-chart-type rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-[11px] font-semibold text-[#374151]');
        button.className = 'lead-chart-type rounded-lg border border-[#D62828] bg-[#FEF2F2] px-2.5 py-1.5 text-[11px] font-bold text-[#991B1B]';
        renderAll();
      });
    });
    document.querySelectorAll('.lead-timeframe').forEach(button => {
      button.addEventListener('click', () => {
        state.timeframe = button.dataset.timeframe;
        document.querySelectorAll('.lead-timeframe').forEach(item => item.className = 'lead-timeframe rounded-lg border border-[#E5E7EB] px-2 py-1 text-[11px] font-semibold');
        button.className = 'lead-timeframe rounded-lg border border-[#D62828] bg-[#FEF2F2] px-2 py-1 text-[11px] font-bold text-[#991B1B]';
        renderAll();
      });
    });
    document.getElementById('leadTimeRunningSearch')?.addEventListener('input', event => {
      state.runningSearch = event.target.value;
      const procurement = calculateProcurement(state.data);
      const filtered = getFilteredProcurement(state.data, procurement.actual, procurement.running);
      renderRunningRows(filtered.running);
    });
    document.getElementById('leadTimeRefreshBtn')?.addEventListener('click', renderAll);
    document.getElementById('leadChartZoomOut')?.addEventListener('click', () => { state.zoom = Math.max(0.5, state.zoom / 1.25); renderAll(); });
    document.getElementById('leadChartZoomIn')?.addEventListener('click', () => { state.zoom = Math.min(3, state.zoom * 1.25); renderAll(); });
    document.getElementById('leadChartResetZoom')?.addEventListener('click', () => { state.zoom = 1; renderAll(); });
    window.addEventListener('themechange', renderAll);
    window.addEventListener('purchase-requisitions-updated', renderAll);
    document.getElementById('themeToggleBtn')?.addEventListener('click', () => requestAnimationFrame(renderAll));
    document.getElementById('languageToggleBtn')?.addEventListener('click', () => requestAnimationFrame(renderAll));
    const chartCanvas = document.getElementById('leadTimeChart');
    if (chartCanvas && typeof ResizeObserver !== 'undefined') {
      let lastWidth = 0;
      const observer = new ResizeObserver(entries => {
        const width = entries[0]?.contentRect.width || 0;
        if (width < 10 || Math.abs(width - lastWidth) < 2) return;
        lastWidth = width;
        requestAnimationFrame(renderAll);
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
