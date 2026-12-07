import { getSapDemoData } from './api.js';
import { getIsoDateKey } from './sap-data.js';

const READ_NOTIFICATIONS_KEY = 'inventory_demo_read_notifications_v1';
const DELETED_NOTIFICATIONS_KEY = 'inventory_demo_deleted_notifications_v2';
const PAGE_LIMIT = 20;

const state = {
  data: null,
  movementDataset: 'goodsReceipts',
  movementType: 'ALL',
  movementSearch: '',
  purchasingStatus: 'ALL',
  purchasingSearch: '',
  maintenanceStatus: 'ALL',
  maintenanceSearch: '',
  materialLifecycle: 'ALL',
  materialGroup: 'ALL',
  materialSearch: '',
  movementPage: 1,
  movementPageSize: PAGE_LIMIT,
  purchasingPage: 1,
  purchasingPageSize: PAGE_LIMIT,
  maintenancePage: 1,
  maintenancePageSize: PAGE_LIMIT,
  materialPage: 1,
  materialPageSize: PAGE_LIMIT,
  notificationPage: 1,
  notificationPageSize: 10,
  notificationCategory: 'ALL',
  notificationReadStatus: 'ALL',
  selectedMaterial: '',
  readNotificationIds: new Set(),
  deletedNotificationIds: new Set(),
  selectedNotificationIds: new Set(),
  notificationStorageWarning: '',
  stockByMaterial: new Map()
};

const searchCache = new WeakMap();
const searchTimers = new Map();

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString();
}

function getSearchText(record) {
  let value = searchCache.get(record);
  if (!value) {
    value = Object.values(record)
      .filter(item => item !== null && item !== undefined)
      .join(' ')
      .toLocaleLowerCase();
    searchCache.set(record, value);
  }
  return value;
}

function getBadgeClass(status) {
  if (status === 'Critical' || status === 'Insufficient Stock' || status === 'Obsolete') {
    return 'status-badge-danger bg-[#FEE2E2] text-[#991B1B] border-[#EF4444]';
  }
  if (status === 'Out of Stock') {
    return 'status-badge-info stock-status-out-of-stock';
  }
  if (status === 'Low' || status === 'Partially Received' || status === 'Inactive') {
    return 'status-badge-warning bg-[#FEF3C7] text-[#92400E] border-[#F59E0B]';
  }
  if (status === 'Active' || status === 'Available' || status === 'Received' || status === 'Normal') {
    return 'status-badge-success bg-[#DCFCE7] text-[#166534] border-[#22C55E]';
  }
  if (status === 'Unclassified') {
    return 'status-badge-neutral stock-status-unclassified';
  }
  if (status === 'Cancelled') {
    return 'status-badge-neutral bg-[#E5E7EB] text-[#374151] border-[#9CA3AF]';
  }
  return 'status-badge-neutral bg-[#F3F4F6] text-[#374151] border-[#D1D5DB]';
}

function badge(status, extraClass = '') {
  return `<span class="status-badge inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${getBadgeClass(status)} ${extraClass}">${escapeHtml(status)}</span>`;
}

function matchesGlobalScope(record) {
  const plantFilter = document.getElementById('globalPlantFilter')?.value || 'ALL';
  const warehouseFilter = document.getElementById('globalWarehouseFilter')?.value || 'ALL';
  const recordPlant = record.plantCodeInternal || record.plantCode || '';
  return (plantFilter === 'ALL' || recordPlant === plantFilter) &&
    (warehouseFilter === 'ALL' || record.warehouseCode === warehouseFilter);
}

function paginatedTable({
  rows,
  pageKey,
  pageSizeKey,
  headId,
  bodyId,
  summaryId,
  indicatorId,
  previousId,
  nextId,
  columns,
  renderRow,
  emptyText
}) {
  const pageSize = state[pageSizeKey];
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  state[pageKey] = Math.min(Math.max(1, state[pageKey]), totalPages);
  const start = (state[pageKey] - 1) * pageSize;
  const pageRows = rows.slice(start, start + pageSize);
  const head = document.getElementById(headId);
  const body = document.getElementById(bodyId);

  head.innerHTML = `<tr class="bg-[#F8F9FA] border-b border-[#E5E7EB] text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">${
    columns.map(column => `<th class="sticky top-0 whitespace-nowrap px-3 py-2.5">${escapeHtml(column)}</th>`).join('')
  }</tr>`;
  body.innerHTML = pageRows.length
    ? pageRows.map(renderRow).join('')
    : `<tr><td colspan="${columns.length}" class="px-4 py-8 text-center text-xs text-[#6B7280]">${escapeHtml(emptyText)}</td></tr>`;

  const from = rows.length ? start + 1 : 0;
  const to = Math.min(rows.length, start + pageRows.length);
  document.getElementById(summaryId).textContent = `Showing ${from} to ${to} of ${rows.length} records`;
  document.getElementById(indicatorId).textContent = `Page ${state[pageKey]} of ${totalPages}`;
  document.getElementById(previousId).disabled = state[pageKey] <= 1;
  document.getElementById(nextId).disabled = state[pageKey] >= totalPages;
}

function getMovementRows() {
  const source = state.data[state.movementDataset] || [];
  const query = state.movementSearch.trim().toLocaleLowerCase();
  return source
    .filter(record => matchesGlobalScope(record) &&
      (state.movementType === 'ALL' || record.movementType === state.movementType) &&
      (!query || getSearchText(record).includes(query)))
    .reverse();
}

function getMovementColumns() {
  const quantityLabel = state.movementDataset === 'goodsReceipts' ? 'Qty in Unit of Entry' : 'Qty in Unit';
  return [
    'Material', 'Material Description', 'Plant', 'Movement Type', 'Storage Location',
    'Special Stock', 'Reference', 'Material Document', 'Material Doc. Item',
    'Posting Date', 'Supplier', quantityLabel, 'Unit of Entry', 'Purchase Order',
    'Quantity', 'Document Header Text', 'Username', 'Reversal Of'
  ];
}

function renderMovementRow(record) {
  const quantityClass = record.quantity < 0 ? 'text-[#D62828]' : 'text-[#166534]';
  const reversal = record.reversalOf
    ? `<span class="font-mono text-[10px]">${escapeHtml(record.reversalOf)}</span>`
    : '—';
  const qtyField = record.qtyInUnitOfEntry ?? record.qtyInUnit ?? 0;
  return `<tr class="border-b border-[#E5E7EB] hover:bg-[#F8F9FA]">
    <td class="px-3 py-2 font-bold text-[#1F2937] whitespace-nowrap">${escapeHtml(record.material)}</td>
    <td class="px-3 py-2 text-[#374151]">${escapeHtml(record.materialDescription)}</td>
    <td class="px-3 py-2 whitespace-nowrap">${escapeHtml(record.plant)} — ${escapeHtml(record.plantName)}</td>
    <td class="px-3 py-2">${badge(record.movementType)}</td>
    <td class="px-3 py-2 whitespace-nowrap">${escapeHtml(record.storageLocation)} — ${escapeHtml(record.storageLocationName)}</td>
    <td class="px-3 py-2">${record.specialStock ? escapeHtml(record.specialStock) : '—'}</td>
    <td class="px-3 py-2 font-mono whitespace-nowrap">${escapeHtml(record.reference)}</td>
    <td class="px-3 py-2 font-mono font-semibold whitespace-nowrap">${escapeHtml(record.materialDocument)}</td>
    <td class="px-3 py-2 tabular-nums">${escapeHtml(record.materialDocItem)}</td>
    <td class="px-3 py-2 whitespace-nowrap">${escapeHtml(record.postingDate)}</td>
    <td class="px-3 py-2">${record.supplier ? escapeHtml(record.supplier) : '—'}</td>
    <td class="px-3 py-2 text-right tabular-nums">${formatNumber(qtyField)}</td>
    <td class="px-3 py-2">${escapeHtml(record.unitOfEntry)}</td>
    <td class="px-3 py-2 font-mono">${record.purchaseOrder ? escapeHtml(record.purchaseOrder) : '—'}</td>
    <td class="px-3 py-2 text-right font-bold tabular-nums ${quantityClass}">${record.quantity > 0 ? '+' : ''}${formatNumber(record.quantity)}</td>
    <td class="px-3 py-2 whitespace-nowrap">${escapeHtml(record.documentHeaderText)}</td>
    <td class="px-3 py-2">${escapeHtml(record.username)}</td>
    <td class="px-3 py-2">${reversal}</td>
  </tr>`;
}

function renderMovements() {
  if (!state.data) return;
  const source = state.data[state.movementDataset] || [];
  const typeSelect = document.getElementById('movementTypeFilter');
  const types = [...new Set(source.map(record => record.movementType))].sort();
  if (!types.includes(state.movementType)) state.movementType = 'ALL';
  typeSelect.innerHTML = '<option value="ALL">All Movement Types</option>' +
    types.map(type => `<option value="${escapeHtml(type)}">${escapeHtml(type)}</option>`).join('');
  typeSelect.value = state.movementType;
  const rows = getMovementRows();
  document.getElementById('movementTotalCount').textContent = `${formatNumber(rows.length)} records`;
  paginatedTable({
    rows,
    pageKey: 'movementPage',
    pageSizeKey: 'movementPageSize',
    headId: 'movementTableHead',
    bodyId: 'movementTableBody',
    summaryId: 'movementPaginationSummary',
    indicatorId: 'movementPageIndicator',
    previousId: 'movementPrevPageBtn',
    nextId: 'movementNextPageBtn',
    columns: getMovementColumns(),
    renderRow: renderMovementRow,
    emptyText: 'No matching goods movement records.'
  });
}

function isOrderOverdue(order) {
  return order.purchasingStatus !== 'Cancelled' &&
    order.outstandingQuantity > 0 &&
    order.expectedDeliveryDate < getIsoDateKey();
}

function getScopedPurchasingOrders() {
  return state.data.purchasingOrders.filter(matchesGlobalScope);
}

function renderPurchasingRow(order) {
  const overdue = isOrderOverdue(order);
  return `<tr class="border-b border-[#E5E7EB] hover:bg-[#F8F9FA] ${overdue ? 'border-l-4 border-l-[#D62828]' : ''}">
    <td class="px-3 py-2 font-mono font-bold text-[#1F2937] whitespace-nowrap">${escapeHtml(order.purchaseOrder)}</td>
    <td class="px-3 py-2 font-bold whitespace-nowrap">${escapeHtml(order.material)}</td>
    <td class="px-3 py-2">${escapeHtml(order.materialDescription)}</td>
    <td class="px-3 py-2">${escapeHtml(order.supplier)}</td>
    <td class="px-3 py-2 whitespace-nowrap">${escapeHtml(order.plant)} — ${escapeHtml(order.plantName)}</td>
    <td class="px-3 py-2 whitespace-nowrap">${escapeHtml(order.storageLocation)} — ${escapeHtml(order.storageLocationName)}</td>
    <td class="px-3 py-2 whitespace-nowrap">${escapeHtml(order.orderDate)}</td>
    <td class="px-3 py-2 whitespace-nowrap">${escapeHtml(order.expectedDeliveryDate)}${overdue ? `<span class="ml-1">${badge('Overdue')}</span>` : ''}</td>
    <td class="px-3 py-2 text-right tabular-nums">${formatNumber(order.orderedQuantity)} ${escapeHtml(order.unitOfMeasure)}</td>
    <td class="px-3 py-2 text-right tabular-nums">${formatNumber(order.receivedQuantity)} ${escapeHtml(order.unitOfMeasure)}</td>
    <td class="px-3 py-2 text-right font-bold tabular-nums ${order.outstandingQuantity ? 'text-[#D62828]' : 'text-[#166534]'}">${formatNumber(order.outstandingQuantity)} ${escapeHtml(order.unitOfMeasure)}</td>
    <td class="px-3 py-2">${badge(order.purchasingStatus)}</td>
  </tr>`;
}

function renderPurchasing() {
  if (!state.data) return;
  const scoped = getScopedPurchasingOrders();
  const query = state.purchasingSearch.trim().toLocaleLowerCase();
  const rows = scoped
    .filter(order => (state.purchasingStatus === 'ALL' || order.purchasingStatus === state.purchasingStatus) &&
      (!query || getSearchText(order).includes(query)))
    .sort((a, b) => b.orderDate.localeCompare(a.orderDate) || a.purchaseOrder.localeCompare(b.purchaseOrder));
  document.getElementById('poOpenCount').textContent = formatNumber(scoped.filter(order =>
    order.outstandingQuantity > 0 && order.purchasingStatus !== 'Cancelled'
  ).length);
  document.getElementById('poOverdueCount').textContent = formatNumber(scoped.filter(isOrderOverdue).length);
  document.getElementById('poPartialCount').textContent = formatNumber(scoped.filter(order =>
    order.purchasingStatus === 'Partially Received'
  ).length);
  document.getElementById('poReceivedCount').textContent = formatNumber(scoped.filter(order =>
    order.purchasingStatus === 'Received'
  ).length);
  paginatedTable({
    rows,
    pageKey: 'purchasingPage',
    pageSizeKey: 'purchasingPageSize',
    headId: 'purchasingTableHead',
    bodyId: 'purchasingTableBody',
    summaryId: 'purchasingPaginationSummary',
    indicatorId: 'purchasingPageIndicator',
    previousId: 'purchasingPrevPageBtn',
    nextId: 'purchasingNextPageBtn',
    columns: ['Purchase Order', 'Material', 'Material Description', 'Supplier', 'Plant', 'Storage Location', 'Order Date', 'Expected Delivery', 'Ordered Qty', 'Received Qty', 'Outstanding Qty', 'Purchasing Status'],
    renderRow: renderPurchasingRow,
    emptyText: 'No purchase orders match the current filters.'
  });
}

function renderMaintenanceRow(request) {
  const remainingLabel = request.shortageQuantity > 0
    ? `${formatNumber(request.remainingStock)} ${request.unitOfMeasure} (${formatNumber(request.shortageQuantity)} short)`
    : `${formatNumber(request.remainingStock)} ${request.unitOfMeasure}`;
  return `<tr class="border-b border-[#E5E7EB] hover:bg-[#F8F9FA]">
    <td class="px-3 py-2 font-mono font-bold whitespace-nowrap">${escapeHtml(request.requestId)}</td>
    <td class="px-3 py-2 font-bold whitespace-nowrap">${escapeHtml(request.material)}</td>
    <td class="px-3 py-2">${escapeHtml(request.materialDescription)}</td>
    <td class="px-3 py-2 whitespace-nowrap">${escapeHtml(request.requiredDate)}</td>
    <td class="px-3 py-2 text-right tabular-nums">${formatNumber(request.requiredQuantity)} ${escapeHtml(request.unitOfMeasure)}</td>
    <td class="px-3 py-2 text-right tabular-nums">${formatNumber(request.availableStock)} ${escapeHtml(request.unitOfMeasure)}</td>
    <td class="px-3 py-2 text-right font-semibold tabular-nums">${remainingLabel}</td>
    <td class="px-3 py-2 whitespace-nowrap">${escapeHtml(request.plant)} — ${escapeHtml(request.plantName)}</td>
    <td class="px-3 py-2 whitespace-nowrap">${escapeHtml(request.storageLocation)} — ${escapeHtml(request.warehouseName)}</td>
    <td class="px-3 py-2">${badge(request.requestStatus)}</td>
    <td class="px-3 py-2">${escapeHtml(request.requester)}</td>
  </tr>`;
}

function renderMaintenance() {
  if (!state.data) return;
  const todayRows = state.data.maintenanceRequests.filter(request =>
    request.requiredDate === getIsoDateKey() && matchesGlobalScope(request)
  );
  const query = state.maintenanceSearch.trim().toLocaleLowerCase();
  const rows = todayRows.filter(request =>
    (state.maintenanceStatus === 'ALL' || request.requestStatus === state.maintenanceStatus) &&
    (!query || getSearchText(request).includes(query))
  );
  const insufficient = todayRows.filter(request => request.requestStatus === 'Insufficient Stock').length;
  const unavailable = todayRows.filter(request => request.requestStatus === 'Out of Stock').length;
  document.getElementById('maintenanceSummary').textContent =
    `${todayRows.length} requests today • ${insufficient} insufficient stock • ${unavailable} out of stock. Remaining quantity is projected; it does not change MB52 stock.`;
  paginatedTable({
    rows,
    pageKey: 'maintenancePage',
    pageSizeKey: 'maintenancePageSize',
    headId: 'maintenanceTableHead',
    bodyId: 'maintenanceTableBody',
    summaryId: 'maintenancePaginationSummary',
    indicatorId: 'maintenancePageIndicator',
    previousId: 'maintenancePrevPageBtn',
    nextId: 'maintenanceNextPageBtn',
    columns: ['Request ID', 'Material', 'Material Description', 'Required Date', 'Required Qty', 'Available Stock', 'Projected Remaining', 'Plant', 'Storage Location', 'Request Status', 'Requester'],
    renderRow: renderMaintenanceRow,
    emptyText: 'No maintenance requests match the current filters.'
  });
}

function getScopedMaterialCodes() {
  return new Set(state.data.mb52Snapshot
    .filter(matchesGlobalScope)
    .map(row => row.Material));
}

function getStockTotals(materialCode) {
  const totals = new Map();
  (state.stockByMaterial.get(materialCode) || []).forEach(record => {
    const key = record.BaseUnitOfMeasure;
    totals.set(key, (totals.get(key) || 0) + record.Unrestricted);
  });
  return [...totals.entries()].map(([unit, quantity]) => `${formatNumber(quantity)} ${unit}`).join(' + ') || '0';
}

function renderMaterialRow(material) {
  const groupButton = material.materialGroup
    ? `<button type="button" data-open-material="${escapeHtml(material.material)}" class="font-semibold text-[#D62828] hover:text-[#991B1B] underline">${escapeHtml(material.materialGroup)}</button>`
    : `<button type="button" data-open-material="${escapeHtml(material.material)}" class="font-semibold text-[#6B7280] hover:text-[#374151] underline">Unclassified</button>`;
  const rowClass = material.lifecycleStatus === 'Unclassified' ? 'bg-[#F3F4F6]' : '';
  const inactiveDuration = material.daysSinceLastUsage === null
    ? 'No usage history'
    : `${formatNumber(material.daysSinceLastUsage)} days`;
  return `<tr class="border-b border-[#E5E7EB] hover:bg-[#F8F9FA] ${rowClass}">
    <td class="px-3 py-2 font-bold whitespace-nowrap">${escapeHtml(material.material)}</td>
    <td class="px-3 py-2">${escapeHtml(material.materialDescription)}</td>
    <td class="px-3 py-2">${groupButton}</td>
    <td class="px-3 py-2 font-mono">${material.mainMaterial ? escapeHtml(material.mainMaterial) : '—'}</td>
    <td class="px-3 py-2">${material.subPart ? 'Yes' : 'No'}</td>
    <td class="px-3 py-2">${badge(material.classificationStatus)}</td>
    <td class="px-3 py-2">${badge(material.lifecycleStatus)}</td>
    <td class="px-3 py-2 whitespace-nowrap">${material.lastUsageDate ? escapeHtml(material.lastUsageDate) : '—'}</td>
    <td class="px-3 py-2 whitespace-nowrap">${inactiveDuration}</td>
    <td class="px-3 py-2 text-right font-semibold tabular-nums">${getStockTotals(material.material)}</td>
  </tr>`;
}

function renderMaterialGroupDetails(material) {
  const groupMembers = material.materialGroup
    ? state.data.materialMaster.filter(item => item.materialGroup === material.materialGroup)
    : [material];
  const groupLabel = material.materialGroup || 'No assigned material group';
  document.getElementById('materialGroupDetailsTitle').textContent =
    material.materialGroup ? `${material.materialGroup} — Main: ${material.mainMaterial}` : `${material.material} — ${groupLabel}`;
  const locationRows = groupMembers.flatMap(member =>
    (state.stockByMaterial.get(member.material) || [])
      .filter(matchesGlobalScope)
      .map(stock => `
        <tr class="border-b border-[#E5E7EB]">
          <td class="px-3 py-2 font-mono font-semibold">${escapeHtml(member.material)}</td>
          <td class="px-3 py-2">${escapeHtml(member.materialDescription)}</td>
          <td class="px-3 py-2">${member.material === material.mainMaterial ? 'Main Material' : member.materialGroup ? 'Sub-Part' : 'Unclassified'}</td>
          <td class="px-3 py-2">${escapeHtml(stock.Plant)} — ${escapeHtml(stock.PlantName)}</td>
          <td class="px-3 py-2">${escapeHtml(stock.StorageLocation)} — ${escapeHtml(stock.StorageLocationName)}</td>
          <td class="px-3 py-2 text-right font-semibold tabular-nums">${formatNumber(stock.Unrestricted)} ${escapeHtml(stock.BaseUnitOfMeasure)}</td>
        </tr>
      `)
  );
  document.getElementById('materialGroupDetailsBody').innerHTML = locationRows.length
    ? `<div class="table-scroll-wrapper max-h-56"><table class="w-full text-left text-xs">
        <thead><tr class="bg-white text-[10px] font-bold uppercase text-[#6B7280]">
          <th class="px-3 py-2">Material</th><th class="px-3 py-2">Description</th><th class="px-3 py-2">Role</th>
          <th class="px-3 py-2">Plant</th><th class="px-3 py-2">Storage Location</th><th class="px-3 py-2 text-right">Stock</th>
        </tr></thead><tbody>${locationRows.join('')}</tbody></table></div>`
    : '<p class="text-xs text-[#6B7280]">No stock locations match the current plant/warehouse scope.</p>';
  document.getElementById('materialGroupDetails').classList.remove('hidden');
}

function renderMaterials() {
  if (!state.data) return;
  const scopedCodes = getScopedMaterialCodes();
  const query = state.materialSearch.trim().toLocaleLowerCase();
  const rows = state.data.materialMaster.filter(material =>
    scopedCodes.has(material.material) &&
    (state.materialLifecycle === 'ALL' || material.lifecycleStatus === state.materialLifecycle) &&
    (state.materialGroup === 'ALL' || material.materialGroup === state.materialGroup) &&
    (!query || getSearchText(material).includes(query))
  );
  paginatedTable({
    rows,
    pageKey: 'materialPage',
    pageSizeKey: 'materialPageSize',
    headId: 'materialTableHead',
    bodyId: 'materialTableBody',
    summaryId: 'materialPaginationSummary',
    indicatorId: 'materialPageIndicator',
    previousId: 'materialPrevPageBtn',
    nextId: 'materialNextPageBtn',
    columns: ['Material', 'Material Description', 'Material Group', 'Main Material', 'Sub-Part', 'Classification', 'Lifecycle Status', 'Last Usage Date', 'Time Since Use', 'Stock by Unit'],
    renderRow: renderMaterialRow,
    emptyText: 'No materials match the current filters.'
  });
}

function loadReadNotificationIds() {
  try {
    const raw = localStorage.getItem(READ_NOTIFICATIONS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new TypeError('Stored notification state must be an array.');
    return new Set(parsed.filter(id => typeof id === 'string'));
  } catch (error) {
    state.notificationStorageWarning = 'Read status could not be loaded from browser storage.';
    console.warn(state.notificationStorageWarning, error);
    return new Set();
  }
}

function saveReadNotificationIds() {
  try {
    localStorage.setItem(READ_NOTIFICATIONS_KEY, JSON.stringify([...state.readNotificationIds]));
    state.notificationStorageWarning = '';
  } catch (error) {
    state.notificationStorageWarning = 'Read status could not be saved to browser storage.';
    console.error(state.notificationStorageWarning, error);
  }
}

function loadDeletedNotificationIds() {
  try {
    const parsed = JSON.parse(localStorage.getItem(DELETED_NOTIFICATIONS_KEY) || '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter(id => typeof id === 'string') : []);
  } catch (error) {
    state.notificationStorageWarning = 'Deleted notifications could not be loaded from browser storage.';
    console.warn(state.notificationStorageWarning, error);
    return new Set();
  }
}

function saveDeletedNotificationIds() {
  try {
    localStorage.setItem(DELETED_NOTIFICATIONS_KEY, JSON.stringify([...state.deletedNotificationIds]));
  } catch (error) {
    state.notificationStorageWarning = 'Deleted notifications could not be saved to browser storage.';
    console.error(state.notificationStorageWarning, error);
  }
}

function getFilteredNotifications() {
  const category = state.notificationCategory;
  const readStatus = state.notificationReadStatus;
  return state.data.notifications.filter(notification => {
    if (state.deletedNotificationIds.has(notification.id)) return false;
    const isRead = state.readNotificationIds.has(notification.id);
    return (category === 'ALL' || notification.category === category) &&
      (readStatus === 'ALL' || (readStatus === 'READ' ? isRead : !isRead));
  });
}

function formatNotificationDate(dateText) {
  const date = new Date(`${dateText}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? dateText
    : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function renderNotifications() {
  if (!state.data) return;
  const notifications = state.data.notifications.filter(notification => !state.deletedNotificationIds.has(notification.id));
  const unread = notifications.filter(notification => !state.readNotificationIds.has(notification.id)).length;
  const count = document.getElementById('notificationUnreadCount');
  count.classList.toggle('hidden', unread === 0);
  document.getElementById('notificationSummary').textContent =
    `${formatNumber(unread)} unread • ${formatNumber(notifications.length)} total`;
  const readCount = notifications.length - unread;
  document.getElementById('markAllNotificationsReadBtn').disabled = unread === 0;
  document.getElementById('markAllNotificationsReadBtn').classList.toggle('opacity-45', unread === 0);
  const markAllUnreadBtn = document.getElementById('markAllNotificationsUnreadBtn');
  if (markAllUnreadBtn) {
    markAllUnreadBtn.disabled = readCount === 0;
    markAllUnreadBtn.classList.toggle('opacity-45', readCount === 0);
  }
  document.getElementById('deleteAllNotificationsBtn').disabled = notifications.length === 0;
  document.getElementById('deleteAllNotificationsBtn').classList.toggle('opacity-45', notifications.length === 0);

  const filtered = getFilteredNotifications();
  const totalPages = Math.max(1, Math.ceil(filtered.length / state.notificationPageSize));
  state.notificationPage = Math.min(state.notificationPage, totalPages);
  const start = (state.notificationPage - 1) * state.notificationPageSize;
  const pageRows = filtered.slice(start, start + state.notificationPageSize);
  document.getElementById('notificationPaginationSummary').textContent =
    `${filtered.length ? start + 1 : 0}–${Math.min(filtered.length, start + pageRows.length)} of ${filtered.length}`;
  document.getElementById('notificationPageIndicator').textContent =
    `${state.notificationPage} / ${totalPages}`;
  document.getElementById('notificationPrevPageBtn').disabled = state.notificationPage <= 1;
  document.getElementById('notificationNextPageBtn').disabled = state.notificationPage >= totalPages;

  const list = document.getElementById('notificationList');
  if (pageRows.length === 0) {
    list.innerHTML = notifications.length === 0
      ? `<div class="px-4 py-8 text-center space-y-2.5">
          <p class="text-xs text-[#6B7280]">No notifications in this view.</p>
          <button type="button" data-restore-notifications="true"
            class="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] px-3 py-1.5 text-[11px] font-semibold text-[#374151] hover:bg-[#F3F4F6]">
            Restore notifications
          </button>
        </div>`
      : '<p class="px-4 py-8 text-center text-xs text-[#6B7280]">No notifications in this view.</p>';
  } else {
    list.innerHTML = pageRows.map(notification => {
      const read = state.readNotificationIds.has(notification.id);
      const selected = state.selectedNotificationIds.has(notification.id);
      const dotClass = notification.severity === 'critical' ? 'bg-[#D62828]' : notification.severity === 'warning' ? 'bg-[#F59E0B]' : 'bg-[#6B7280]';
      return `<div class="flex items-start gap-2 px-4 py-3 hover:bg-[#F8F9FA] ${read ? 'opacity-70' : 'bg-[#FEF2F2]/60'}">
        <input type="checkbox" data-notification-select="${escapeHtml(notification.id)}" ${selected ? 'checked' : ''}
          aria-label="Select notification" class="mt-1 h-3.5 w-3.5 shrink-0 accent-[#D62828]">
        <button type="button" data-notification-id="${escapeHtml(notification.id)}" class="min-w-0 flex-1 text-left">
          <span class="flex items-start gap-2.5">
            <span class="mt-1.5 h-2 w-2 shrink-0 rounded-full ${dotClass}"></span>
            <span class="min-w-0 flex-1">
              <span class="flex items-center justify-between gap-2">
                <span class="text-xs font-bold text-[#1F2937]">${escapeHtml(notification.title)}</span>
                <span class="text-[9px] font-bold uppercase text-[#6B7280]">${read ? 'Read' : 'Unread'}</span>
              </span>
              <span class="mt-0.5 block text-[11px] text-[#4B5563]">${escapeHtml(notification.message)}</span>
              <span class="mt-1 flex items-center gap-2 text-[10px] text-[#6B7280]">
                <span>${escapeHtml(notification.category)}</span><span>•</span><span>${escapeHtml(formatNotificationDate(notification.occurredAt))}</span>
              </span>
            </span>
          </span>
        </button>
        <div class="flex items-center gap-1 shrink-0">
          <button type="button" data-toggle-read-notification="${escapeHtml(notification.id)}"
            aria-label="${read ? 'Mark as unread' : 'Mark as read'}"
            title="${read ? 'Mark as unread' : 'Mark as read'}"
            class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] text-[#374151] hover:bg-[#F3F4F6]">
            ${read
              ? '<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>'
              : '<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 19V9a2 2 0 011-1.732l7-4a2 2 0 012 0l7 4A2 2 0 0121 9v10a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><path stroke-linecap="round" stroke-linejoin="round" d="M3 9l9 6 9-6"/></svg>'}
          </button>
          <button type="button" data-delete-notification="${escapeHtml(notification.id)}" aria-label="Delete notification"
            class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#FECACA] text-[#991B1B] hover:bg-[#FEE2E2]" title="Delete notification">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2M10 11v6M14 11v6"/></svg>
          </button>
        </div>
      </div>`;
    }).join('');
  }
  const visibleIds = pageRows.map(notification => notification.id);
  const visibleSelected = visibleIds.length > 0 && visibleIds.every(id => state.selectedNotificationIds.has(id));
  document.getElementById('notificationSelectAllCheckbox').checked = visibleSelected;
  document.getElementById('notificationSelectAllCheckbox').disabled = visibleIds.length === 0;
  document.getElementById('deleteSelectedNotificationsBtn').disabled = state.selectedNotificationIds.size === 0;
  if (state.notificationStorageWarning) {
    const warning = document.createElement('p');
    warning.className = 'border-t border-[#F59E0B] bg-[#FEF3C7] px-4 py-2 text-[10px] text-[#92400E]';
    warning.textContent = state.notificationStorageWarning;
    list.prepend(warning);
  }
}

function populateMaterialGroupOptions() {
  const select = document.getElementById('materialGroupFilter');
  const groups = [...new Set(state.data.materialMaster.map(material => material.materialGroup).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  select.innerHTML = '<option value="ALL">All Material Groups</option>' +
    groups.map(group => `<option value="${escapeHtml(group)}">${escapeHtml(group)}</option>`).join('');
}

function renderAllOperations() {
  if (!state.data) return;
  renderMovements();
  renderPurchasing();
  renderMaintenance();
  renderMaterials();
  renderNotifications();
}

function bindInput(id, stateKey, render, pageKey) {
  document.getElementById(id).addEventListener('input', event => {
    state[stateKey] = event.target.value;
    if (pageKey) state[pageKey] = 1;
    clearTimeout(searchTimers.get(id));
    searchTimers.set(id, setTimeout(render, 150));
  });
}

function bindPagination(prefix, pageKey, pageSizeKey, render) {
  document.getElementById(`${prefix}PrevPageBtn`).addEventListener('click', () => {
    state[pageKey] = Math.max(1, state[pageKey] - 1);
    render();
  });
  document.getElementById(`${prefix}NextPageBtn`).addEventListener('click', () => {
    state[pageKey] += 1;
    render();
  });
  document.getElementById(`${prefix}PageSizeSelect`).addEventListener('change', event => {
    state[pageSizeKey] = Number(event.target.value);
    state[pageKey] = 1;
    render();
  });
}

function initializeEventListeners() {
  document.getElementById('movementDatasetFilter').addEventListener('change', event => {
    state.movementDataset = event.target.value;
    state.movementType = 'ALL';
    state.movementPage = 1;
    renderMovements();
  });
  document.getElementById('movementTypeFilter').addEventListener('change', event => {
    state.movementType = event.target.value;
    state.movementPage = 1;
    renderMovements();
  });
  bindInput('movementSearchInput', 'movementSearch', renderMovements, 'movementPage');
  bindPagination('movement', 'movementPage', 'movementPageSize', renderMovements);

  document.getElementById('purchasingStatusFilter').addEventListener('change', event => {
    state.purchasingStatus = event.target.value;
    state.purchasingPage = 1;
    renderPurchasing();
  });
  bindInput('purchasingSearchInput', 'purchasingSearch', renderPurchasing, 'purchasingPage');
  bindPagination('purchasing', 'purchasingPage', 'purchasingPageSize', renderPurchasing);

  document.getElementById('maintenanceStatusFilter').addEventListener('change', event => {
    state.maintenanceStatus = event.target.value;
    state.maintenancePage = 1;
    renderMaintenance();
  });
  bindInput('maintenanceSearchInput', 'maintenanceSearch', renderMaintenance, 'maintenancePage');
  bindPagination('maintenance', 'maintenancePage', 'maintenancePageSize', renderMaintenance);

  document.getElementById('materialLifecycleFilter').addEventListener('change', event => {
    state.materialLifecycle = event.target.value;
    state.materialPage = 1;
    renderMaterials();
  });
  document.getElementById('materialGroupFilter').addEventListener('change', event => {
    state.materialGroup = event.target.value;
    state.materialPage = 1;
    renderMaterials();
  });
  bindInput('materialSearchInput', 'materialSearch', renderMaterials, 'materialPage');
  bindPagination('material', 'materialPage', 'materialPageSize', renderMaterials);

  document.getElementById('materialTableBody').addEventListener('click', event => {
    const button = event.target.closest('[data-open-material]');
    if (!button || !state.data) return;
    const material = state.data.materialMaster.find(item => item.material === button.dataset.openMaterial);
    if (!material) return;
    state.selectedMaterial = material.material;
    renderMaterialGroupDetails(material);
  });
  document.getElementById('closeMaterialGroupDetailsBtn').addEventListener('click', () => {
    document.getElementById('materialGroupDetails').classList.add('hidden');
    state.selectedMaterial = '';
  });

  const positionNotificationsPanel = () => {
    const trigger = document.getElementById('openNotificationsBtn');
    const panel = document.getElementById('notificationsPanel');
    if (panel.classList.contains('hidden')) return;
    const triggerRect = trigger.getBoundingClientRect();
    panel.style.setProperty('--notification-panel-top', `${Math.max(12, triggerRect.bottom + 8)}px`);
    const panelWidth = Math.min(420, window.innerWidth - 24);
    const right = Math.min(
      Math.max(12, window.innerWidth - triggerRect.right),
      window.innerWidth - panelWidth - 12
    );
    panel.style.setProperty('--notification-panel-right', `${right}px`);
  };

  document.getElementById('openNotificationsBtn').addEventListener('click', () => {
    const panel = document.getElementById('notificationsPanel');
    const opening = panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !opening);
    document.getElementById('openNotificationsBtn').setAttribute('aria-expanded', String(opening));
    if (opening) {
      positionNotificationsPanel();
      renderNotifications();
    }
  });
  window.addEventListener('resize', positionNotificationsPanel);
  window.addEventListener('scroll', positionNotificationsPanel, true);
  document.getElementById('notificationCategoryFilter').addEventListener('change', event => {
    state.notificationCategory = event.target.value;
    state.notificationPage = 1;
    renderNotifications();
  });
  document.getElementById('notificationStatusFilter').addEventListener('change', event => {
    state.notificationReadStatus = event.target.value;
    state.notificationPage = 1;
    renderNotifications();
  });
  document.getElementById('notificationPrevPageBtn').addEventListener('click', () => {
    state.notificationPage = Math.max(1, state.notificationPage - 1);
    renderNotifications();
  });
  document.getElementById('notificationNextPageBtn').addEventListener('click', () => {
    state.notificationPage += 1;
    renderNotifications();
  });
  document.getElementById('markAllNotificationsReadBtn').addEventListener('click', () => {
    state.data.notifications.forEach(notification => state.readNotificationIds.add(notification.id));
    saveReadNotificationIds();
    renderNotifications();
  });
  document.getElementById('markAllNotificationsUnreadBtn')?.addEventListener('click', () => {
    state.readNotificationIds.clear();
    saveReadNotificationIds();
    renderNotifications();
  });
  document.getElementById('deleteAllNotificationsBtn').addEventListener('click', () => {
    const notifications = state.data.notifications.filter(notification => !state.deletedNotificationIds.has(notification.id));
    if (!notifications.length) return;
    if (!confirm(`Delete all ${notifications.length} notification(s)?`)) return;
    notifications.forEach(notification => state.deletedNotificationIds.add(notification.id));
    state.selectedNotificationIds.clear();
    saveDeletedNotificationIds();
    renderNotifications();
  });
  document.getElementById('notificationSelectAllCheckbox').addEventListener('change', event => {
    const filtered = getFilteredNotifications();
    const start = (state.notificationPage - 1) * state.notificationPageSize;
    const visibleIds = filtered.slice(start, start + state.notificationPageSize).map(notification => notification.id);
    visibleIds.forEach(id => event.target.checked
      ? state.selectedNotificationIds.add(id)
      : state.selectedNotificationIds.delete(id));
    renderNotifications();
  });
  document.getElementById('deleteSelectedNotificationsBtn').addEventListener('click', () => {
    const count = state.selectedNotificationIds.size;
    if (!count) return;
    if (!confirm(`Delete ${count} selected notification(s)?`)) return;
    state.selectedNotificationIds.forEach(id => state.deletedNotificationIds.add(id));
    state.selectedNotificationIds.clear();
    saveDeletedNotificationIds();
    renderNotifications();
  });
  document.getElementById('notificationList').addEventListener('change', event => {
    const checkbox = event.target.closest('[data-notification-select]');
    if (!checkbox) return;
    if (checkbox.checked) state.selectedNotificationIds.add(checkbox.dataset.notificationSelect);
    else state.selectedNotificationIds.delete(checkbox.dataset.notificationSelect);
    renderNotifications();
  });
  document.getElementById('notificationList').addEventListener('click', event => {
    const restoreButton = event.target.closest('[data-restore-notifications]');
    if (restoreButton) {
      state.deletedNotificationIds.clear();
      saveDeletedNotificationIds();
      renderNotifications();
      return;
    }
    const toggleReadButton = event.target.closest('[data-toggle-read-notification]');
    if (toggleReadButton) {
      const id = toggleReadButton.dataset.toggleReadNotification;
      if (state.readNotificationIds.has(id)) state.readNotificationIds.delete(id);
      else state.readNotificationIds.add(id);
      saveReadNotificationIds();
      renderNotifications();
      return;
    }
    const deleteButton = event.target.closest('[data-delete-notification]');
    if (deleteButton) {
      if (!confirm('Delete this notification?')) return;
      state.deletedNotificationIds.add(deleteButton.dataset.deleteNotification);
      state.selectedNotificationIds.delete(deleteButton.dataset.deleteNotification);
      saveDeletedNotificationIds();
      renderNotifications();
      return;
    }
    const button = event.target.closest('[data-notification-id]');
    if (!button) return;
    const notification = state.data.notifications.find(item => item.id === button.dataset.notificationId);
    if (!notification) return;
    state.readNotificationIds.add(notification.id);
    saveReadNotificationIds();
    renderNotifications();
    document.getElementById('notificationsPanel').classList.add('hidden');
    document.getElementById('openNotificationsBtn').setAttribute('aria-expanded', 'false');
    document.querySelectorAll('.nav-item').forEach(navButton => {
      if (navButton.getAttribute('data-nav') === notification.targetNav) navButton.click();
    });
  });
  document.getElementById('notificationsPanel').addEventListener('click', event => {
    event.stopPropagation();
  });
  document.addEventListener('click', event => {
    const panel = document.getElementById('notificationsPanel');
    if (!panel.contains(event.target) && !document.getElementById('openNotificationsBtn').contains(event.target)) {
      panel.classList.add('hidden');
      document.getElementById('openNotificationsBtn').setAttribute('aria-expanded', 'false');
    }
  });

  ['globalPlantFilter', 'globalWarehouseFilter'].forEach(id => {
    document.getElementById(id).addEventListener('change', renderAllOperations);
  });
}

export async function initializeOperations(dataPromise = getSapDemoData()) {
  initializeEventListeners();
  state.readNotificationIds = loadReadNotificationIds();
  state.deletedNotificationIds = loadDeletedNotificationIds();
  try {
    state.data = await dataPromise;
    const seen = new Set();
    state.data.notifications = state.data.notifications.filter(notification => {
      if (seen.has(notification.id)) return false;
      seen.add(notification.id);
      return true;
    });
    state.data.mb52Snapshot.forEach(record => {
      const rows = state.stockByMaterial.get(record.Material) || [];
      rows.push(record);
      state.stockByMaterial.set(record.Material, rows);
    });
    populateMaterialGroupOptions();
    renderAllOperations();
    window.lucide?.createIcons();
  } catch (error) {
    console.error('Unable to load SAP demo operations data.', error);
    ['movementTableBody', 'purchasingTableBody', 'maintenanceTableBody', 'materialTableBody']
      .forEach(id => {
        document.getElementById(id).innerHTML =
          '<tr><td class="px-4 py-8 text-center text-xs text-[#D62828]">Unable to load demo records. See the browser console for details.</td></tr>';
      });
    document.getElementById('notificationList').textContent = 'Notifications could not be loaded.';
  }
}
