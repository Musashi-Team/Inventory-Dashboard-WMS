import { getSapDemoData } from './api.js?v=warehouse-maintenance-1';

const CARD_DETAILS = {
  records: {
    title: 'Inventory Records',
    columns: [
      ['Material', record => record.materialCode],
      ['Material Description', record => record.materialName],
      ['Plant', record => record.plantCode],
      ['Storage Location', record => record.warehouseCode],
      ['Material Group', record => rawValue(record, ['materialGroup', 'materialCategory'])],
      ['Available Stock', record => quantity(record.currentStock)],
      ['Base Unit of Measure', record => rawValue(record, ['baseUnitOfMeasure', 'BaseUnitOfMeasure'])],
      ['Stock Status', record => statusBadge(record.status)]
    ]
  },
  critical: {
    title: 'Critical Stock',
    filter: record => record.status === 'Critical',
    columns: [
      ['Material', record => record.materialCode],
      ['Material Description', record => record.materialName],
      ['Plant', record => record.plantCode],
      ['Storage Location', record => record.warehouseCode],
      ['Available Stock', record => quantity(record.currentStock)],
      ['Minimum Stock', (record, thresholds) => optionalQuantity(thresholds.minStock)],
      ['Reorder Level', (record, thresholds) => optionalQuantity(thresholds.reorderLevel)],
      ['Stock Shortage', (record, thresholds) =>
        optionalQuantity(thresholds.reorderLevel === null || thresholds.currentStock === null
          ? null
          : Math.max(0, thresholds.reorderLevel - thresholds.currentStock))]
    ]
  },
  low: {
    title: 'Low Items',
    filter: record => record.status === 'Low',
    columns: [
      ['Material', record => record.materialCode],
      ['Material Description', record => record.materialName],
      ['Plant', record => record.plantCode],
      ['Storage Location', record => record.warehouseCode],
      ['Available Stock', record => quantity(record.currentStock)],
      ['Minimum Stock', (record, thresholds) => optionalQuantity(thresholds.minStock)],
      ['Reorder Level', (record, thresholds) => optionalQuantity(thresholds.reorderLevel)],
      ['Stock Status', record => statusBadge(record.status)]
    ]
  },
  normal: {
    title: 'Normal Stock',
    filter: record => record.status === 'Normal',
    columns: [
      ['Material', record => record.materialCode],
      ['Material Description', record => record.materialName],
      ['Plant', record => record.plantCode],
      ['Storage Location', record => record.warehouseCode],
      ['Available Stock', record => quantity(record.currentStock)],
      ['Minimum Stock', (record, thresholds) => optionalQuantity(thresholds.minStock)],
      ['Maximum Stock', (record, thresholds) => optionalQuantity(thresholds.maxStock)],
      ['Stock Status', record => statusBadge(record.status)]
    ]
  },
  'reorder-level': {
    title: 'Reorder Level',
    filter: (record, thresholds) => thresholds.reorderLevel !== null,
    columns: [
      ['Material', record => record.materialCode],
      ['Material Description', record => record.materialName],
      ['Plant', record => record.plantCode],
      ['Storage Location', record => record.warehouseCode],
      ['Available Stock', record => quantity(record.currentStock)],
      ['Minimum Stock', (record, thresholds) => optionalQuantity(thresholds.minStock)],
      ['Reorder Level', (record, thresholds) => optionalQuantity(thresholds.reorderLevel)],
      ['Reorder Status', (record, thresholds) =>
        thresholds.currentStock <= thresholds.reorderLevel
          ? statusBadge('At / Below Reorder Level', 'critical')
          : statusBadge('Above Reorder Level', 'normal')]
    ]
  },
  'reorder-quantity': {
    title: 'Reorder Quantity',
    columns: [
      ['Material', record => record.materialCode],
      ['Material Description', record => record.materialName],
      ['Plant', record => record.plantCode],
      ['Storage Location', record => record.warehouseCode],
      ['Available Stock', record => quantity(record.currentStock)],
      ['Maximum Stock', (record, thresholds) => optionalQuantity(thresholds.maxStock)],
      ['Reorder Quantity', record => optionalQuantity(record.reorderQuantity)],
      ['Base Unit of Measure', record => rawValue(record, ['baseUnitOfMeasure', 'BaseUnitOfMeasure'])]
    ]
  },
  'lead-time': {
    title: 'Lead Time',
    columns: [
      ['Material', record => record.materialCode],
      ['Material Description', record => record.materialName],
      ['Plant', record => record.plantCode],
      ['Supplier', (record, thresholds, leadTime) => leadTime.supplier],
      ['Employee PR Date', (record, thresholds, leadTime) => leadTime.purchaseOrderDate],
      ['Goods Receipt Date', (record, thresholds, leadTime) => leadTime.goodsReceiptDate],
      ['Actual Lead Time (Days)', (record, thresholds, leadTime) => leadTime.actualLeadTime]
    ]
  }
};

const element = id => document.getElementById(id);
const escapeHtml = value => String(value ?? 'N/A')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

function rawValue(record, candidates) {
  const raw = record._raw || {};
  const normalize = value => String(value).replace(/[^a-z0-9]/gi, '').toLowerCase();
  for (const candidate of candidates) {
    const key = Object.keys(raw).find(item => normalize(item.split('.').pop()) === normalize(candidate));
    if (key && raw[key] !== null && raw[key] !== undefined && String(raw[key]).trim() !== '') {
      return raw[key];
    }
    if (record[candidate] !== null && record[candidate] !== undefined && String(record[candidate]).trim() !== '') {
      return record[candidate];
    }
  }
  return 'N/A';
}

function quantity(value) {
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toLocaleString(undefined, { maximumFractionDigits: 2 })
    : 'N/A';
}

function optionalQuantity(value) {
  return value === null || value === undefined || value === '' ? 'N/A' : quantity(value);
}

function statusBadge(status, kind = status) {
  const styles = {
    Critical: 'bg-[#D62828] text-white',
    critical: 'bg-[#D62828] text-white',
    Low: 'bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B]',
    low: 'bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B]',
    Normal: 'bg-[#DCFCE7] text-[#166534] border border-[#22C55E]',
    normal: 'bg-[#DCFCE7] text-[#166534] border border-[#22C55E]',
    'Out of Stock': 'bg-[#DBEAFE] text-[#1D4ED8] border border-[#93C5FD]',
    Unclassified: 'bg-[#F3F4F6] text-[#6B7280] border border-[#D1D5DB]'
  };
  return `<span class="inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${styles[kind] || styles.Unclassified}">${escapeHtml(status || 'Unclassified')}</span>`;
}

function storageKey(record) {
  return [
    record.materialCode || record.material || '',
    record.plantCode || record.plantCodeInternal || record.plant || '',
    record.warehouseCode || record.storageLocation || ''
  ].join('|');
}

function dateDifferenceDays(start, end) {
  if (!start || !end) return 'N/A';
  const startDate = new Date(`${start}T00:00:00Z`);
  const endDate = new Date(`${end}T00:00:00Z`);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return 'N/A';
  return String(Math.round((endDate.getTime() - startDate.getTime()) / 86400000));
}

function buildLeadTimeLookup(data) {
  const receiptsByOrder = new Map();
  (data.goodsReceipts || [])
    .filter(receipt => receipt.movementType === '101' && !receipt.isReversal && !receipt.reversedBy)
    .forEach(receipt => {
      const current = receiptsByOrder.get(receipt.purchaseOrder) || [];
      current.push(receipt);
      receiptsByOrder.set(receipt.purchaseOrder, current);
    });

  const ordersByInventoryKey = new Map();
  (data.purchasingOrders || []).forEach(order => {
    const key = storageKey(order);
    const current = ordersByInventoryKey.get(key) || [];
    current.push(order);
    ordersByInventoryKey.set(key, current);
  });

  return record => {
    const orders = (ordersByInventoryKey.get(storageKey(record)) || [])
      .slice()
      .sort((a, b) => String(b.orderDate || '').localeCompare(String(a.orderDate || '')));
    const completed = orders.flatMap(order =>
      (receiptsByOrder.get(order.purchaseOrder) || [])
        .map(receipt => ({ order, receipt }))
    ).sort((a, b) =>
      String(b.receipt.postingDate || '').localeCompare(String(a.receipt.postingDate || ''))
    );
    const latest = completed[0];
    const latestOrder = latest?.order || orders[0];
    const employeePurchaseRequisitionDate = latestOrder?.employeePurchaseRequisitionDate ||
      latestOrder?.purchaseRequisitionDate || 'N/A';
    let accumulated = 0;
    let goodsReceiptDate = 'N/A';
    if (latestOrder) {
      const validReceipts = (receiptsByOrder.get(latestOrder.purchaseOrder) || [])
        .filter(receipt => receipt.movementType === '101' && !receipt.isReversal &&
          !receipt.reversedBy && !receipt.reversalOf)
        .sort((a, b) => String(a.postingDate || '').localeCompare(String(b.postingDate || '')));
      for (const receipt of validReceipts) {
        accumulated += Math.abs(Number(receipt.qtyInUnit || receipt.quantity || 0));
        if (Number(latestOrder.orderedQuantity || 0) > 0 &&
          accumulated >= Number(latestOrder.orderedQuantity)) {
          goodsReceiptDate = receipt.postingDate || 'N/A';
          break;
        }
      }
    }
    const actualLeadTime = employeePurchaseRequisitionDate !== 'N/A'
      ? dateDifferenceDays(employeePurchaseRequisitionDate, goodsReceiptDate)
      : 'N/A';
    return {
      supplier: latestOrder?.supplier || latest?.receipt?.supplier || 'N/A',
      purchaseOrderDate,
      goodsReceiptDate,
      actualLeadTime
    };
  };
}

export function initializeInventorySummaryModal({
  getScopedRecords,
  getAllRecords,
  getEffectiveThresholds,
  getPlantLabel,
  getStorageLabel
}) {
  const modal = element('inventorySummaryModal');
  const state = {
    type: '',
    search: '',
    plant: 'ALL',
    storage: 'ALL',
    page: 1,
    pageSize: 10,
    loading: false,
    error: '',
    leadTimeForRecord: null,
    returnFocus: null,
    openRequestId: 0,
    scrollLock: null
  };

  function lockPageScroll() {
    if (state.scrollLock) return;
    const body = document.body;
    const root = document.documentElement;
    state.scrollLock = {
      scrollY: window.scrollY,
      bodyOverflow: body.style.overflow,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyLeft: body.style.left,
      bodyRight: body.style.right,
      bodyWidth: body.style.width,
      rootOverflow: root.style.overflow
    };
    root.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    body.style.position = 'fixed';
    body.style.top = `-${state.scrollLock.scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
  }

  function unlockPageScroll() {
    if (!state.scrollLock) return;
    const body = document.body;
    const root = document.documentElement;
    const previous = state.scrollLock;
    body.style.overflow = previous.bodyOverflow;
    body.style.position = previous.bodyPosition;
    body.style.top = previous.bodyTop;
    body.style.left = previous.bodyLeft;
    body.style.right = previous.bodyRight;
    body.style.width = previous.bodyWidth;
    root.style.overflow = previous.rootOverflow;
    state.scrollLock = null;
    window.scrollTo(0, previous.scrollY);
  }

  function populateOptions(select, values, allLabel, getLabel) {
    const selected = select.value || 'ALL';
    select.innerHTML = `<option value="ALL">${escapeHtml(allLabel)}</option>` +
      values.map(value =>
        `<option value="${escapeHtml(value)}">${escapeHtml(getLabel(value) || value)}</option>`
      ).join('');
    select.value = values.includes(selected) ? selected : 'ALL';
  }

  function populateFilters() {
    const records = getAllRecords();
    const plants = [...new Set(records.map(record => record.plantCode).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b));
    const storageLocations = [...new Set(records.map(record => record.warehouseCode).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b));
    populateOptions(element('inventorySummaryPlantFilter'), plants, 'All Plants', getPlantLabel);
    state.plant = element('inventorySummaryPlantFilter').value;
  }

  function filteredRecords() {
    const detail = CARD_DETAILS[state.type];
    const query = state.search.trim().toLocaleLowerCase();
    return getScopedRecords().filter(record => {
      const thresholds = getEffectiveThresholds(record);
      if (detail.filter && !detail.filter(record, thresholds)) return false;
      if (state.plant !== 'ALL' && record.plantCode !== state.plant) return false;
      if (state.storage !== 'ALL' && record.warehouseCode !== state.storage) return false;
      return !query ||
        String(record.materialCode).toLocaleLowerCase().includes(query) ||
        String(record.materialName).toLocaleLowerCase().includes(query);
    });
  }

  function render() {
    if (!state.type) return;
    const detail = CARD_DETAILS[state.type];
    modal.setAttribute('aria-busy', String(state.loading));
    element('inventorySummaryTitle').textContent = detail.title;
    const message = element('inventorySummaryMessage');
    message.classList.toggle('inventory-summary-loading', state.loading);
    const tableWrap = element('inventorySummaryTableWrap');
    const rows = filteredRecords();
    const totalPages = Math.max(1, Math.ceil(rows.length / state.pageSize));
    state.page = Math.min(state.page, totalPages);

    element('inventorySummaryCount').textContent =
      `${rows.length.toLocaleString()} ${rows.length === 1 ? 'record' : 'records'} match this view`;
    element('inventorySummaryPageInfo').textContent =
      `Page ${state.page} of ${totalPages}`;
    element('inventorySummaryPrevPage').disabled = state.page <= 1;
    element('inventorySummaryNextPage').disabled = state.page >= totalPages;

    if (state.loading || state.error || rows.length === 0) {
      tableWrap.classList.add('hidden');
      message.classList.remove('hidden');
      message.textContent = state.loading
        ? 'Loading inventory details...'
        : state.error || 'No materials match the current search and filters.';
      return;
    }

    message.classList.add('hidden');
    tableWrap.classList.remove('hidden');
    element('inventorySummaryTableHead').innerHTML =
      `<tr>${detail.columns.map(([label]) =>
        `<th scope="col" class="whitespace-nowrap px-3 py-3 font-bold">${escapeHtml(label)}</th>`
      ).join('')}</tr>`;

    const start = (state.page - 1) * state.pageSize;
    const pageRows = rows.slice(start, start + state.pageSize);
    element('inventorySummaryTableBody').innerHTML = pageRows.map(record => {
      const thresholds = getEffectiveThresholds(record);
      const leadTime = state.type === 'lead-time'
        ? state.leadTimeForRecord(record)
        : null;
      return `<tr class="inventory-summary-row hover:bg-[#F8F9FA]">${detail.columns.map(([, value]) => {
        const cell = value(record, thresholds, leadTime);
        const html = typeof cell === 'string' && cell.startsWith('<span ')
          ? cell
          : escapeHtml(cell);
        return `<td class="whitespace-nowrap px-3 py-3 text-[#374151]">${html}</td>`;
      }).join('')}</tr>`;
    }).join('');
  }

  async function open(type, card) {
    if (!CARD_DETAILS[type]) return;
    const requestId = ++state.openRequestId;
    state.type = type;
    state.search = '';
    state.page = 1;
    state.plant = 'ALL';
    state.storage = 'ALL';
    state.error = '';
    state.loading = true;
    state.leadTimeForRecord = null;
    state.returnFocus = card;
    element('inventorySummarySearch').value = '';
    element('inventorySummaryPlantFilter').value = 'ALL';
    populateFilters();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    lockPageScroll();
    render();
    window.lucide?.createIcons();

    await new Promise(resolve => requestAnimationFrame(resolve));
    if (requestId !== state.openRequestId) return;
    try {
      if (type === 'lead-time') {
        const data = await getSapDemoData();
        if (requestId !== state.openRequestId) return;
        state.leadTimeForRecord = buildLeadTimeLookup(data);
      }
      state.loading = false;
      render();
    } catch (error) {
      console.error(`Unable to load ${CARD_DETAILS[type].title} details.`, error);
      state.error = 'Unable to load inventory details. Please try again.';
      state.loading = false;
      render();
    }
    element('closeInventorySummaryModalBtn').focus();
  }

  function close() {
    state.openRequestId += 1;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    unlockPageScroll();
    state.type = '';
    state.returnFocus?.focus();
  }

  document.querySelectorAll('[data-summary-card]').forEach(card => {
    card.addEventListener('click', () => open(card.dataset.summaryCard, card));
    card.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open(card.dataset.summaryCard, card);
      }
    });
  });
  element('closeInventorySummaryModalBtn').addEventListener('click', close);
  modal.addEventListener('click', event => {
    if (event.target === modal) close();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !modal.classList.contains('hidden')) close();
  });
  element('inventorySummarySearch').addEventListener('input', event => {
    state.search = event.target.value;
    state.page = 1;
    render();
  });
  element('inventorySummaryPlantFilter').addEventListener('change', event => {
    state.plant = event.target.value;
    state.page = 1;
    render();
  });
  
  element('inventorySummaryPageSize').addEventListener('change', event => {
    state.pageSize = Number(event.target.value);
    state.page = 1;
    render();
  });
  element('inventorySummaryPrevPage').addEventListener('click', () => {
    if (state.page > 1) state.page -= 1;
    render();
  });
  element('inventorySummaryNextPage').addEventListener('click', () => {
    state.page += 1;
    render();
  });
  window.addEventListener('dashboard-scope-change', () => {
    if (!modal.classList.contains('hidden')) render();
  });
}
