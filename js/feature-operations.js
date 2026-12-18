const PR_KEY = 'inventory_demo_purchase_requisitions_v1';
const PLAN_KEY = 'inventory_demo_maintenance_plans_v1';
const EMPLOYEE_KEY = 'inventory_demo_maintenance_employees_v1';
const REMINDER_KEY = 'inventory_demo_reminder_history_v1';
const ISSUED_KEY = 'inventory_demo_material_issued_v1';

let demoData = null;
let reservationEditId = '';
let calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let selectedCalendarDate = '';
let selectedCalendarPlanId = '';

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; }
}
function save(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function isoToday() { return localDateKey(new Date()); }
function localDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function shiftDate(date, days) {
  const value = new Date(`${date}T12:00:00`);
  value.setDate(value.getDate() + Number(days));
  return value.toISOString().slice(0, 10);
}
function toast(message) {
  const banner = document.getElementById('toastBanner');
  document.getElementById('toastMessage').textContent = message;
  banner.classList.remove('hidden');
  clearTimeout(window.__featureToastTimer);
  window.__featureToastTimer = setTimeout(() => banner.classList.add('hidden'), 3500);
}
function openModal(id) { const el = document.getElementById(id); el.classList.remove('hidden'); el.classList.add('flex'); window.lucide?.createIcons(); }
function closeModal(id) { const el = document.getElementById(id); el.classList.add('hidden'); el.classList.remove('flex'); }

function getEmployees() {
  return load(EMPLOYEE_KEY, [
    { id: 'EMP-001', code: 'EMP-001', name: 'Ahmad Fauzi', email: 'ahmad.fauzi@musashi.co.id', department: 'Maintenance', role: 'Maintenance Technician', status: 'Active' },
    { id: 'EMP-002', code: 'EMP-002', name: 'Budi Santoso', email: 'budi.santoso@musashi.co.id', department: 'Maintenance', role: 'Maintenance Supervisor', status: 'Active' },
    { id: 'EMP-003', code: 'EMP-003', name: 'Siti Rahma', email: 'siti.rahma@musashi.co.id', department: 'Production', role: 'Operator', status: 'Active' }
  ]);
}
function getPlans() { return load(PLAN_KEY, []); }
function getPrs() { return load(PR_KEY, []); }

function getVisibleCalendarPlans() {
  return getPlans().filter(plan => plan.status !== 'Cancelled');
}

function renderCalendarDetails(plans) {
  const list = document.getElementById('maintenanceCalendarSchedules');
  const detail = document.getElementById('maintenanceCalendarDetail');
  const locale = document.documentElement.lang === 'id' ? 'id-ID' : 'en-US';
  document.getElementById('maintenanceCalendarSelectedDate').textContent =
    new Date(`${selectedCalendarDate}T12:00:00`).toLocaleDateString(locale, {
      weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
    });
  list.innerHTML = '';
  detail.innerHTML = '';
  const dayPlans = plans.filter(plan => plan.maintenanceDate === selectedCalendarDate);
  if (!dayPlans.length) {
    list.innerHTML = '<p class="p-3 text-xs text-[#6B7280]">No maintenance scheduled on this date.</p>';
    return;
  }
  if (!dayPlans.some(plan => plan.id === selectedCalendarPlanId)) selectedCalendarPlanId = dayPlans[0].id;
  list.innerHTML = dayPlans.map(plan => {
    const urgentOrToday = plan.status === 'Urgent' ||
      (plan.maintenanceDate === localDateKey(new Date()) && plan.status !== 'Completed');
    return `<button type="button" data-calendar-plan="${escapeHtml(plan.id)}" class="calendar-schedule-option ${selectedCalendarPlanId === plan.id ? 'is-selected' : ''}">
      <span class="flex items-center gap-2">${urgentOrToday ? '<span class="calendar-urgent-dot" aria-label="Urgent or scheduled today"></span>' : ''}<strong>${escapeHtml(plan.machineNumber)} - ${escapeHtml(plan.title)}</strong></span>
      <span class="calendar-schedule-meta">${escapeHtml(plan.machineName)} · ${escapeHtml(plan.assigneeName)} · ${escapeHtml(plan.status)}</span>
    </button>`;
  }).join('');
  const plan = dayPlans.find(item => item.id === selectedCalendarPlanId);
  if (!plan) return;
  detail.innerHTML = `<article class="calendar-detail-card">
    <h4 class="text-sm font-bold text-[#1F2937]">${escapeHtml(plan.title)}</h4>
    <div class="calendar-detail-grid">
      <div><strong>Maintenance Date</strong><span>${escapeHtml(plan.maintenanceDate)}</span></div>
      <div><strong>Machine Number</strong><span>${escapeHtml(plan.machineNumber)}</span></div>
      <div><strong>Machine Name</strong><span>${escapeHtml(plan.machineName)}</span></div>
      <div><strong>Factory</strong><span>${escapeHtml(plan.factory)}</span></div>
      <div><strong>Technician</strong><span>${escapeHtml(plan.assigneeName)}</span></div>
      <div><strong>Status</strong><span>${escapeHtml(plan.status)}</span></div>
      <div><strong>Priority</strong><span>${plan.status === 'Urgent' || plan.machineStatus === 'Urgent' ? 'Urgent' : 'Normal'}</span></div>
      <div class="calendar-detail-description"><strong>Description</strong><span>${escapeHtml(plan.description || '-')}</span></div>
      <div class="calendar-detail-description"><strong>Required Materials</strong><span>${plan.materials?.length ? plan.materials.map(item => `${escapeHtml(item.material)} - ${escapeHtml(item.description)} (${escapeHtml(item.quantity)} ${escapeHtml(item.uom)})`).join('<br>') : 'No materials listed'}</span></div>
    </div>
  </article>`;
}

function renderMaintenanceCalendar() {
  const monthLabel = document.getElementById('maintenanceCalendarMonth');
  const grid = document.getElementById('maintenanceCalendarGrid');
  if (!monthLabel || !grid) return;
  const plans = getVisibleCalendarPlans();
  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  const isIndonesian = document.documentElement.lang === 'id';
  const locale = isIndonesian ? 'id-ID' : 'en-US';
  monthLabel.textContent = calendarMonth.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  const firstDay = new Date(year, month, 1);
  const gridStart = new Date(year, month, 1 - firstDay.getDay());
  const plansByDate = new Map();
  plans.forEach(plan => {
    const dayPlans = plansByDate.get(plan.maintenanceDate) || [];
    dayPlans.push(plan);
    plansByDate.set(plan.maintenanceDate, dayPlans);
  });
  grid.innerHTML = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    const dateKey = localDateKey(date);
    const dayPlans = plansByDate.get(dateKey) || [];
    const inMonth = date.getMonth() === month;
    const today = dateKey === localDateKey(new Date());
    const planIndicators = dayPlans.slice(0, 2).map(plan => {
      const urgentOrToday = plan.status === 'Urgent' || (today && plan.status !== 'Completed');
      return `<span class="calendar-day-plan">${urgentOrToday ? '<span class="calendar-urgent-dot"></span>' : ''}${escapeHtml(plan.machineNumber)} · ${escapeHtml(plan.title)}</span>`;
    }).join('');
    const scheduleCount = dayPlans.length
      ? `, ${dayPlans.length} ${isIndonesian ? 'jadwal maintenance' : `maintenance schedule${dayPlans.length === 1 ? '' : 's'}`}`
      : '';
    const more = dayPlans.length > 2
      ? `<span class="calendar-day-more">+${dayPlans.length - 2} ${isIndonesian ? 'lainnya' : 'more'}</span>`
      : '';
    return `<button type="button" data-calendar-date="${dateKey}" class="calendar-day ${inMonth ? '' : 'is-outside-month'} ${today ? 'is-today' : ''} ${selectedCalendarDate === dateKey ? 'is-selected' : ''}" aria-label="${date.toLocaleDateString(locale)}${scheduleCount}">
      <span class="calendar-day-number">${date.getDate()}</span>
      ${dayPlans.length ? `<span class="calendar-day-count">${dayPlans.length} ${isIndonesian ? 'jadwal' : `schedule${dayPlans.length === 1 ? '' : 's'}`}</span>${planIndicators}${more}` : ''}
    </button>`;
  }).join('');
}

function switchMaintenanceSubView(view) {
  const showCalendar = view === 'calendar';
  const showReliability = view === 'reliability';
  const plansTab = document.getElementById('maintenancePlansTab');
  const calendarTab = document.getElementById('maintenanceCalendarTab');
  const reliabilityTab = document.getElementById('machineReliabilityTab');
  plansTab.classList.toggle('is-active', view === 'plans');
  calendarTab.classList.toggle('is-active', showCalendar);
  reliabilityTab.classList.toggle('is-active', showReliability);
  plansTab.setAttribute('aria-selected', String(view === 'plans'));
  calendarTab.setAttribute('aria-selected', String(showCalendar));
  reliabilityTab.setAttribute('aria-selected', String(showReliability));
  document.getElementById('maintenancePlansPanel').classList.toggle('hidden', view !== 'plans');
  document.getElementById('maintenanceCalendarPanel').classList.toggle('hidden', !showCalendar);
  document.getElementById('machineReliabilityPanel').classList.toggle('hidden', !showReliability);
  document.getElementById('maintenancePlanActions').classList.toggle('hidden', view !== 'plans');
  if (showCalendar) renderMaintenanceCalendar();
  if (showReliability) window.dispatchEvent(new Event('machine-reliability-view-shown'));
}

function materialStock(materialCode, plantCode = '', storage = '') {
  const rows = demoData.mb52Snapshot.filter(row =>
    row.Material === materialCode &&
    (!plantCode || row.Plant === plantCode) &&
    (!storage || row.StorageLocation === storage));
  if (!rows.length) return 0;
  const row = rows[0];
  const reserved = getPlans()
    .filter(plan => plan.id !== reservationEditId && ['Scheduled', 'Urgent'].includes(plan.status) && plan.preparationStatus !== 'Insufficient Stock')
    .flatMap(plan => plan.materials)
    .filter(item => item.material === materialCode &&
      (!plantCode || item.plant === plantCode) &&
      (!storage || item.storage === storage))
    .reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const issuedMap = load(ISSUED_KEY, {});
  const key = `${row.Plant}|${row.StorageLocation}|${materialCode}`;
  return Math.max(0, Number(row.Unrestricted || 0) - reserved - Number(issuedMap[key] || 0));
}
function stockRow(materialCode, plantCode = '', storage = '') {
  return demoData.mb52Snapshot.find(row =>
    row.Material === materialCode &&
    (!plantCode || row.Plant === plantCode) &&
    (!storage || row.StorageLocation === storage));
}

function populatePrMaterials() {
  const options = [...new Set(demoData.mb52Snapshot.map(row => `${row.Material}|${row.MaterialDescription}`))]
    .sort((a, b) => a.localeCompare(b));
  document.getElementById('prMaterialOptions').innerHTML = options.map(value => {
    const [code, description] = value.split('|');
    return `<option value="${escapeHtml(code)}">${escapeHtml(description)} (${escapeHtml(code)})</option>`;
  }).join('');
  document.getElementById('prStorage').innerHTML = '<option value="">Select Storage Location</option>' +
    [...new Map(demoData.mb52Snapshot.map(row => [row.StorageLocation, `${row.StorageLocation} - ${row.StorageLocationName}`])).entries()]
      .map(([code, label]) => `<option value="${escapeHtml(code)}">${escapeHtml(label)}</option>`).join('');
}
function nextPrNumber() {
  const count = getPrs().length + 1;
  return `PR-${new Date().getFullYear()}-${String(count).padStart(5, '0')}`;
}
function updatePrStock() {
  const code = document.getElementById('prMaterial').value.trim();
  const plant = document.getElementById('prPlant').value;
  const storage = document.getElementById('prStorage').value;
  const quantity = Number(document.getElementById('prQuantity').value || 0);
  const row = stockRow(code, plant, storage) || demoData.mb52Snapshot.find(item => item.Material === code);
  const box = document.getElementById('prStockInfo');
  if (!row) { box.classList.add('hidden'); return; }
  document.getElementById('prDescription').value = row.MaterialDescription || '';
  document.getElementById('prUom').value = row.BaseUnitOfMeasure || 'EA';
  const available = materialStock(code, row.Plant, row.StorageLocation);
  const shortage = Math.max(0, quantity - available);
  box.classList.remove('hidden');
  box.innerHTML = `<strong>Available stock:</strong> ${available.toLocaleString()} ${escapeHtml(row.BaseUnitOfMeasure)}`
    + (quantity ? `<br><strong>${shortage > 0 ? `Shortage: ${shortage.toLocaleString()} ${escapeHtml(row.BaseUnitOfMeasure)}` : 'Stock is sufficient for this request.'}</strong>` : '');
}
function activeEmployees() {
  return getEmployees().filter(employee => employee.status === 'Active' && employee.department === 'Maintenance');
}
function populateEmployees() {
  const employees = activeEmployees();
  document.getElementById('planEmployee').innerHTML = '<option value="">Select employee</option>' +
    employees.map(employee => `<option value="${escapeHtml(employee.id)}">${escapeHtml(employee.name)} - ${escapeHtml(employee.email)}</option>`).join('');
  document.getElementById('planEmployeeFilter').innerHTML = '<option value="ALL">All Employees</option>' +
    employees.map(employee => `<option value="${escapeHtml(employee.id)}">${escapeHtml(employee.name)}</option>`).join('');
  updateAssigneeEmail();
}
function updateAssigneeEmail() {
  const employee = getEmployees().find(item => item.id === document.getElementById('planEmployee').value);
  document.getElementById('planAssigneeEmail').value = employee?.email || '';
}
function addPlanMaterialRow(material = null) {
  const container = document.getElementById('planMaterialsContainer');
  const row = document.createElement('div');
  row.className = 'plan-material-row grid grid-cols-1 sm:grid-cols-7 gap-2 p-3 rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]';
  const options = demoData.mb52Snapshot.map(item =>
    `<option value="${escapeHtml(item.Material)}">${escapeHtml(item.Material)} - ${escapeHtml(item.MaterialDescription)}</option>`).join('');
  row.innerHTML = `<select class="plan-material-code rounded-lg border border-[#E5E7EB] px-2 py-2 text-xs" required><option value="">Material</option>${options}</select>
    <input class="plan-material-description rounded-lg border border-[#E5E7EB] bg-[#F3F4F6] px-2 py-2 text-xs" readonly placeholder="Description">
    <input class="plan-material-quantity rounded-lg border border-[#E5E7EB] px-2 py-2 text-xs" type="number" min="0.01" step="0.01" required placeholder="Qty">
    <input class="plan-material-uom rounded-lg border border-[#E5E7EB] bg-[#F3F4F6] px-2 py-2 text-xs" readonly placeholder="UOM">
    <select class="plan-material-plant rounded-lg border border-[#E5E7EB] px-2 py-2 text-xs" required><option value="">Plant</option><option value="6410">6410 Cikarang</option><option value="6420">6420 Karawang</option></select>
    <select class="plan-material-storage rounded-lg border border-[#E5E7EB] px-2 py-2 text-xs" required><option value="">Storage</option>${[...new Map(demoData.mb52Snapshot.map(item => [item.StorageLocation, item.StorageLocationName])).entries()].map(([code, name]) => `<option value="${escapeHtml(code)}">${escapeHtml(code)} - ${escapeHtml(name)}</option>`).join('')}</select>
    <button type="button" class="remove-plan-material rounded-lg border border-[#E5E7EB] px-2 py-2 text-xs text-[#D62828]">Remove</button>`;
  container.appendChild(row);
  if (material) {
    row.querySelector('.plan-material-code').value = material.material;
    row.querySelector('.plan-material-quantity').value = material.quantity;
    row.querySelector('.plan-material-plant').value = material.plant;
    row.querySelector('.plan-material-storage').value = material.storage;
  }
  const codeSelect = row.querySelector('.plan-material-code');
  codeSelect.addEventListener('change', () => updatePlanMaterialRow(row));
  row.querySelector('.plan-material-plant').addEventListener('change', () => updatePlanMaterialRow(row));
  row.querySelector('.plan-material-storage').addEventListener('change', () => updatePlanMaterialRow(row));
  row.querySelector('.plan-material-quantity').addEventListener('input', updatePlanPreparationSummary);
  row.querySelector('.remove-plan-material').addEventListener('click', () => { row.remove(); updatePlanPreparationSummary(); });
  updatePlanMaterialRow(row);
}
function updatePlanMaterialRow(row) {
  const code = row.querySelector('.plan-material-code').value;
  const plant = row.querySelector('.plan-material-plant').value;
  const storage = row.querySelector('.plan-material-storage').value;
  const stockRowMatch = stockRow(code, plant, storage) || demoData.mb52Snapshot.find(item => item.Material === code);
  row.querySelector('.plan-material-description').value = stockRowMatch?.MaterialDescription || '';
  row.querySelector('.plan-material-uom').value = stockRowMatch?.BaseUnitOfMeasure || '';
  updatePlanPreparationSummary();
}
function collectPlanMaterials() {
  return [...document.querySelectorAll('.plan-material-row')].map(row => {
    const code = row.querySelector('.plan-material-code').value;
    const plant = row.querySelector('.plan-material-plant').value;
    const storage = row.querySelector('.plan-material-storage').value;
    const quantity = Number(row.querySelector('.plan-material-quantity').value || 0);
    const stockRowMatch = stockRow(code, plant, storage) || demoData.mb52Snapshot.find(item => item.Material === code);
    const available = materialStock(code, plant, storage);
    return { material: code, description: stockRowMatch?.MaterialDescription || '', quantity, uom: stockRowMatch?.BaseUnitOfMeasure || '', plant, storage, available, shortage: Math.max(0, quantity - available), status: quantity <= available ? 'Reserved' : 'Insufficient Stock' };
  });
}
function updatePlanPreparationSummary() {
  const materials = collectPlanMaterials();
  const summary = document.getElementById('planPreparationSummary');
  if (!materials.length) { summary.textContent = 'Add at least one material.'; summary.className = 'mt-3 text-xs text-[#6B7280]'; return; }
  const insufficient = materials.filter(item => item.shortage > 0);
  if (insufficient.length) {
    summary.className = 'mt-3 text-xs font-semibold text-[#991B1B]';
    summary.textContent = `Insufficient Stock: ${insufficient.reduce((sum, item) => sum + item.shortage, 0).toLocaleString()} unit(s) short across ${insufficient.length} material(s).`;
  } else {
    summary.className = 'mt-3 text-xs font-semibold text-[#166534]';
    summary.textContent = `Ready: all materials can be reserved.`;
  }
}

function reminderDays() {
  const type = document.getElementById('planReminder').value;
  return type === 'custom' ? Number(document.getElementById('planCustomReminder').value || 0) : Number(type);
}
function processReminder(plan) {
  if (plan.status === 'Cancelled' || plan.status === 'Completed') return;
  const reminderDate = shiftDate(plan.maintenanceDate, -plan.reminderDays);
  if (isoToday() < reminderDate) return;
  const history = load(REMINDER_KEY, []);
  if (history.some(item => item.planId === plan.id && item.reminderDate === reminderDate)) return;
  const notifications = demoData.notifications || [];
  const entry = {
    planId: plan.id,
    reminderDate,
    sentAt: new Date().toISOString(),
    status: 'Sent',
    mode: 'Frontend simulation',
    recipient: plan.assigneeEmail
  };
  history.push(entry);
  save(REMINDER_KEY, history);
  notifications.unshift({
    id: `maintenance-reminder:${plan.id}:${reminderDate}`,
    category: 'Maintenance',
    title: `Maintenance reminder: ${plan.title}`,
    message: `${plan.machineName} (${plan.machineNumber}) - ${plan.maintenanceDate}. Material status: ${plan.preparationStatus}.`,
    occurredAt: entry.sentAt,
    targetNav: 'maintenance'
  });
  demoData.notifications = notifications;
}

function badgePlanPreparation(status) {
  const styles = status === 'Ready'
    ? 'bg-[#DCFCE7] text-[#166534] border-[#22C55E]'
    : status === 'Insufficient Stock'
      ? 'bg-[#FEE2E2] text-[#991B1B] border-[#EF4444]'
      : 'bg-[#FEF3C7] text-[#92400E] border-[#F59E0B]';
  return `<span class="inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${styles}">${escapeHtml(status)}</span>`;
}

function badgePlanStatus(status) {
  const styles = status === 'Completed'
    ? 'bg-[#DCFCE7] text-[#166534] border-[#22C55E]'
    : status === 'Cancelled'
      ? 'bg-[#E5E7EB] text-[#374151] border-[#9CA3AF]'
      : status === 'Urgent'
        ? 'bg-[#FEE2E2] text-[#991B1B] border-[#EF4444]'
        : 'bg-[#F3F4F6] text-[#374151] border-[#D1D5DB]';
  return `<span class="inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${styles}">${escapeHtml(status)}</span>`;
}

function renderPlans() {
  const factory = document.getElementById('planFactoryFilter').value;
  const status = document.getElementById('planStatusFilter').value;
  const date = document.getElementById('planDateFilter').value;
  const employee = document.getElementById('planEmployeeFilter').value;
  const preparation = document.getElementById('planPreparationFilter').value;
  const availability = document.getElementById('maintenanceStatusFilter').value;
  const query = document.getElementById('maintenanceSearchInput').value.trim().toLocaleLowerCase();
  const history = load(REMINDER_KEY, []);
  const rows = getPlans().filter(plan =>
    (factory === 'ALL' || plan.factory === factory) &&
    (status === 'ALL' || plan.status === status) &&
    (!date || plan.maintenanceDate === date) &&
    (employee === 'ALL' || plan.assigneeId === employee) &&
    (preparation === 'ALL' || plan.preparationStatus === preparation) &&
    (availability === 'ALL' ||
      (availability === 'Available' && plan.preparationStatus === 'Ready') ||
      (availability === 'Insufficient Stock' && plan.preparationStatus === 'Insufficient Stock' &&
        !plan.materials.some(item => Number(item.available) <= 0)) ||
      (availability === 'Out of Stock' && plan.materials.some(item => Number(item.available) <= 0))) &&
    (!query || [plan.machineNumber, plan.machineName, plan.factory, plan.title, plan.description, plan.assigneeName,
      ...plan.materials.flatMap(item => [item.material, item.description])]
      .join(' ').toLocaleLowerCase().includes(query)));
  document.getElementById('maintenancePlanTableBody').innerHTML = rows.length ? rows.map(plan => {
    const reminder = history.find(item => item.planId === plan.id);
    const reminderLabel = reminder ? `${reminder.status}${reminder.sentAt ? ` • ${reminder.sentAt.slice(0, 16).replace('T', ' ')}` : ''}` : 'Pending';
    const isCompleted = plan.status === 'Completed';
    const isCancelled = plan.status === 'Cancelled';
    return `<tr class="border-b border-[#E5E7EB]">
      <td class="px-3 py-2"><strong>${escapeHtml(plan.machineNumber)}</strong><br><span class="text-[#6B7280]">${escapeHtml(plan.machineName)}</span></td>
      <td class="px-3 py-2">${escapeHtml(plan.factory)}</td>
      <td class="px-3 py-2">${escapeHtml(plan.title)}</td>
      <td class="px-3 py-2 whitespace-nowrap">${escapeHtml(plan.maintenanceDate)}</td>
      <td class="px-3 py-2">${escapeHtml(plan.assigneeName)}</td>
      <td class="px-3 py-2">${badgePlanPreparation(plan.preparationStatus)}</td>
      <td class="px-3 py-2">${escapeHtml(plan.reminderLabel)}<br><span class="text-[10px] text-[#6B7280]">${escapeHtml(reminderLabel)}</span></td>
      <td class="px-3 py-2">${badgePlanStatus(plan.status)}</td>
      <td class="px-3 py-2">
        <div class="maintenance-actions-grid" aria-label="Maintenance plan actions">
          <button type="button" data-plan-action="detail" data-id="${escapeHtml(plan.id)}" class="maintenance-action maintenance-action-view" title="View detail">View</button>
          <button type="button" data-plan-action="edit" data-id="${escapeHtml(plan.id)}" class="maintenance-action maintenance-action-edit" title="Edit plan" ${isCompleted ? 'disabled' : ''}>Edit</button>
          <button type="button" data-plan-action="complete" data-id="${escapeHtml(plan.id)}" class="maintenance-action maintenance-action-complete" title="Mark as completed" ${isCompleted || isCancelled ? 'disabled' : ''}>Complete</button>
          <button type="button" data-plan-action="cancel" data-id="${escapeHtml(plan.id)}" class="maintenance-action maintenance-action-cancel" title="Cancel plan" ${isCompleted || isCancelled ? 'disabled' : ''}>Cancel</button>
          <button type="button" data-plan-action="delete" data-id="${escapeHtml(plan.id)}" class="maintenance-action maintenance-action-delete" title="Delete plan">Delete</button>
        </div>
      </td>
    </tr>`;
  }).join('') : '<tr><td colspan="9" class="px-4 py-8 text-center text-[#6B7280]">No maintenance plans match the filters.</td></tr>';
  renderMaintenanceCalendar();
}

function openPlanModal(plan = null) {
  reservationEditId = plan?.id || '';
  populateEmployees();
  document.getElementById('addPlanForm').reset();
  document.getElementById('planEditId').value = plan?.id || '';
  document.getElementById('planModalTitle').textContent = plan ? 'Edit Maintenance Plan' : 'Add Maintenance Plan';
  document.getElementById('planMaterialsContainer').innerHTML = '';
  if (plan) {
    document.getElementById('planMachineNumber').value = plan.machineNumber;
    document.getElementById('planMachineName').value = plan.machineName;
    document.getElementById('planFactory').value = plan.factory;
    document.getElementById('planMachineStatus').value = plan.machineStatus;
    document.getElementById('planTitle').value = plan.title;
    document.getElementById('planDescription').value = plan.description;
    document.getElementById('planDate').value = plan.maintenanceDate;
    document.getElementById('planEmployee').value = plan.assigneeId;
    document.getElementById('planReminder').value = plan.reminderDays === 1 || plan.reminderDays === 3 || plan.reminderDays === 7 ? String(plan.reminderDays) : 'custom';
    if (document.getElementById('planReminder').value === 'custom') document.getElementById('planCustomReminder').value = plan.reminderDays;
    plan.materials.forEach(material => addPlanMaterialRow(material));
  } else {
    document.getElementById('planDate').value = shiftDate(isoToday(), 7);
    addPlanMaterialRow();
  }
  document.getElementById('planCustomReminderWrap').classList.toggle('hidden', document.getElementById('planReminder').value !== 'custom');
  updateAssigneeEmail();
  updatePlanPreparationSummary();
  openModal('addPlanModal');
}

function renderEmployees() {
  const query = document.getElementById('employeeSearchInput').value.trim().toLowerCase();
  const rows = getEmployees().filter(employee => !query || Object.values(employee).join(' ').toLowerCase().includes(query));
  document.getElementById('employeeTableBody').innerHTML = rows.length ? rows.map(employee =>
    `<tr><td class="px-3 py-2 font-mono">${escapeHtml(employee.code)}</td><td class="px-3 py-2">${escapeHtml(employee.name)}</td><td class="px-3 py-2">${escapeHtml(employee.email)}</td><td class="px-3 py-2">${escapeHtml(employee.department)}</td><td class="px-3 py-2">${escapeHtml(employee.status)}</td><td class="px-3 py-2 whitespace-nowrap"><button data-employee-action="edit" data-id="${escapeHtml(employee.id)}" class="text-[#374151] underline mr-2">Edit</button><button data-employee-action="toggle" data-id="${escapeHtml(employee.id)}" class="text-[#991B1B] underline">${employee.status === 'Active' ? 'Deactivate' : 'Activate'}</button></td></tr>`
  ).join('') : '<tr><td colspan="6" class="px-4 py-8 text-center text-[#6B7280]">No employees found.</td></tr>';
}

export async function initializeFeatureOperations(dataPromise) {
  demoData = await dataPromise;
  document.getElementById('languageToggleBtn').addEventListener('click', renderMaintenanceCalendar);
  populatePrMaterials();
  populateEmployees();
  renderPlans();
  getPlans().forEach(processReminder);

  document.querySelectorAll('[data-close-modal]').forEach(button => button.addEventListener('click', () => {
    closeModal(button.dataset.closeModal);
    reservationEditId = '';
  }));
  ['addPrModal', 'addPlanModal', 'planDetailModal', 'employeeModal', 'maintenanceCalendarDetailModal'].forEach(modalId => {
    const modal = document.getElementById(modalId);
    modal?.addEventListener('click', event => {
      if (event.target === modal) {
        closeModal(modalId);
        reservationEditId = '';
      }
    });
  });
  document.getElementById('openAddPrBtn').addEventListener('click', () => {
    document.getElementById('addPrForm').reset();
    document.getElementById('prNumber').value = nextPrNumber();
    document.getElementById('prRequestDate').value = isoToday();
    document.getElementById('prRequiredDate').value = isoToday();
    document.getElementById('prStockInfo').classList.add('hidden');
    openModal('addPrModal');
  });
  window.addEventListener('lead-time-open-add-pr', event => {
    const detail = event.detail || {};
    document.getElementById('addPrForm').reset();
    document.getElementById('prNumber').value = nextPrNumber();
    document.getElementById('prRequestDate').value = isoToday();
    document.getElementById('prRequiredDate').value = isoToday();
    document.getElementById('prMaterial').value = detail.material || '';
    if (detail.plant) document.getElementById('prPlant').value = detail.plant;
    if (detail.quantity) document.getElementById('prQuantity').value = detail.quantity;
    document.getElementById('prReason').value = detail.recommendation
      ? 'Lead Time replenishment recommendation'
      : '';
    updatePrStock();
    openModal('addPrModal');
  });
  ['prMaterial', 'prPlant', 'prStorage', 'prQuantity'].forEach(id => document.getElementById(id).addEventListener('input', updatePrStock));
  document.getElementById('prPlant').addEventListener('change', updatePrStock);
  document.getElementById('prStorage').addEventListener('change', updatePrStock);
  document.getElementById('addPrForm').addEventListener('submit', event => {
    event.preventDefault();
    const code = document.getElementById('prMaterial').value.trim();
    const row = stockRow(code, document.getElementById('prPlant').value, document.getElementById('prStorage').value) ||
      demoData.mb52Snapshot.find(item => item.Material === code);
    if (!row) { toast('Select a valid material from inventory master data.'); return; }
    const quantity = Number(document.getElementById('prQuantity').value);
    if (!quantity || quantity <= 0) { toast('Quantity must be greater than zero.'); return; }
    const requiredDate = document.getElementById('prRequiredDate').value;
    const requestDate = document.getElementById('prRequestDate').value;
    if (requiredDate < requestDate) { toast('Required Date cannot be earlier than Request Date.'); return; }
    const prs = getPrs();
    prs.push({
      id: crypto.randomUUID(),
      number: document.getElementById('prNumber').value,
      material: code,
      description: row.MaterialDescription || '',
      plant: document.getElementById('prPlant').value,
      storage: document.getElementById('prStorage').value,
      quantity,
      uom: document.getElementById('prUom').value,
      requestDate,
      requiredDate,
      requester: document.getElementById('prRequester').value.trim(),
      reason: document.getElementById('prReason').value.trim(),
      status: document.getElementById('prStatus').value,
      createdAt: new Date().toISOString()
    });
    save(PR_KEY, prs);
    window.dispatchEvent(new Event('purchase-requisitions-updated'));
    closeModal('addPrModal');
    toast('Purchase Requisition created.');
  });

  document.getElementById('openAddPlanBtn').addEventListener('click', () => openPlanModal());
  document.getElementById('maintenancePlansTab').addEventListener('click', () => switchMaintenanceSubView('plans'));
  document.getElementById('maintenanceCalendarTab').addEventListener('click', () => {
    if (!selectedCalendarDate) selectedCalendarDate = localDateKey(new Date());
    switchMaintenanceSubView('calendar');
  });
  document.getElementById('machineReliabilityTab').addEventListener('click', () => switchMaintenanceSubView('reliability'));
  document.getElementById('maintenanceCalendarPrevious').addEventListener('click', () => {
    calendarMonth.setMonth(calendarMonth.getMonth() - 1);
    renderMaintenanceCalendar();
  });
  document.getElementById('maintenanceCalendarNext').addEventListener('click', () => {
    calendarMonth.setMonth(calendarMonth.getMonth() + 1);
    renderMaintenanceCalendar();
  });
  document.getElementById('maintenanceCalendarGrid').addEventListener('click', event => {
    const dateButton = event.target.closest('[data-calendar-date]');
    if (!dateButton) return;
    selectedCalendarDate = dateButton.dataset.calendarDate;
    const [year, month] = selectedCalendarDate.split('-').map(Number);
    calendarMonth = new Date(year, month - 1, 1);
    selectedCalendarPlanId = '';
    renderMaintenanceCalendar();
    renderCalendarDetails(getVisibleCalendarPlans());
    openModal('maintenanceCalendarDetailModal');
  });
  document.getElementById('maintenanceCalendarSchedules').addEventListener('click', event => {
    const planButton = event.target.closest('[data-calendar-plan]');
    if (!planButton) return;
    selectedCalendarPlanId = planButton.dataset.calendarPlan;
    renderCalendarDetails(getVisibleCalendarPlans());
  });
  document.getElementById('addPlanMaterialBtn').addEventListener('click', () => addPlanMaterialRow());
  document.getElementById('planEmployee').addEventListener('change', updateAssigneeEmail);
  document.getElementById('planReminder').addEventListener('change', event => {
    document.getElementById('planCustomReminderWrap').classList.toggle('hidden', event.target.value !== 'custom');
  });

  document.getElementById('addPlanForm').addEventListener('submit', event => {
    event.preventDefault();
    const employee = getEmployees().find(item => item.id === document.getElementById('planEmployee').value);
    if (!employee) { toast('Select an active Maintenance employee.'); return; }
    const materials = collectPlanMaterials();
    if (!materials.length || materials.some(item => !item.material || !item.plant || !item.storage || item.quantity <= 0)) {
      toast('Complete every material row.'); return;
    }
    const planDate = document.getElementById('planDate').value;
    if (planDate < isoToday()) { toast('Maintenance Date cannot be in the past.'); return; }
    const preparationStatus = materials.every(item => item.shortage === 0) ? 'Ready' : 'Insufficient Stock';
    const plans = getPlans();
    const editId = document.getElementById('planEditId').value;
    const existing = plans.find(item => item.id === editId);
    const plan = {
      id: editId || crypto.randomUUID(),
      machineNumber: document.getElementById('planMachineNumber').value.trim(),
      machineName: document.getElementById('planMachineName').value.trim(),
      factory: document.getElementById('planFactory').value,
      machineStatus: document.getElementById('planMachineStatus').value,
      title: document.getElementById('planTitle').value.trim(),
      description: document.getElementById('planDescription').value.trim(),
      maintenanceDate: planDate,
      assigneeId: employee.id,
      assigneeName: employee.name,
      assigneeEmail: employee.email,
      reminderDays: reminderDays(),
      reminderLabel: reminderDays() === 1 ? '1 Day Before' : reminderDays() === 3 ? '3 Days Before' : reminderDays() === 7 ? '7 Days Before' : `${reminderDays()} Days Before`,
      materials,
      preparationStatus,
      status: existing?.status === 'Completed' ? 'Completed' : existing?.status === 'Cancelled' ? 'Scheduled' : (document.getElementById('planMachineStatus').value === 'Urgent' ? 'Urgent' : 'Scheduled'),
      createdAt: existing?.createdAt || new Date().toISOString()
    };
    if (editId) Object.assign(existing, plan); else plans.push(plan);
    save(PLAN_KEY, plans);
    processReminder(plan);
    renderPlans();
    reservationEditId = '';
    closeModal('addPlanModal');
    toast(`Maintenance Plan saved (${preparationStatus}).`);
  });

  ['planFactoryFilter', 'planStatusFilter', 'planDateFilter', 'planEmployeeFilter', 'planPreparationFilter'].forEach(id =>
    document.getElementById(id).addEventListener('change', renderPlans));
  document.getElementById('maintenanceStatusFilter').addEventListener('change', renderPlans);
  document.getElementById('maintenanceSearchInput').addEventListener('input', renderPlans);

  document.getElementById('maintenancePlanTableBody').addEventListener('click', event => {
    const button = event.target.closest('[data-plan-action]');
    if (!button) return;
    const plans = getPlans();
    const plan = plans.find(item => item.id === button.dataset.id);
    if (!plan) return;
    const action = button.dataset.planAction;
    if (action === 'detail') {
      document.getElementById('planDetailContent').innerHTML =
        `<div class="grid grid-cols-1 sm:grid-cols-2 gap-3"><div><strong>Machine</strong><br>${escapeHtml(plan.machineNumber)} - ${escapeHtml(plan.machineName)}</div><div><strong>Factory</strong><br>${escapeHtml(plan.factory)}</div><div><strong>Maintenance</strong><br>${escapeHtml(plan.title)}</div><div><strong>Date</strong><br>${escapeHtml(plan.maintenanceDate)}</div><div><strong>Assignee</strong><br>${escapeHtml(plan.assigneeName)} (${escapeHtml(plan.assigneeEmail)})</div><div><strong>Preparation</strong><br>${escapeHtml(plan.preparationStatus)}</div><div><strong>Reminder</strong><br>${escapeHtml(plan.reminderLabel)}</div><div><strong>Status</strong><br>${escapeHtml(plan.status)}</div><div class="sm:col-span-2"><strong>Description</strong><br>${escapeHtml(plan.description)}</div></div><h4 class="mt-4 mb-2 text-xs font-bold uppercase">Materials</h4><div class="border border-[#E5E7EB] rounded-xl divide-y">${plan.materials.map(item => `<div class="p-3 flex justify-between gap-3"><span><strong>${escapeHtml(item.material)}</strong> - ${escapeHtml(item.description)}<br>${escapeHtml(item.plant)} / ${escapeHtml(item.storage)}</span><span class="text-right">${escapeHtml(item.quantity)} ${escapeHtml(item.uom)}<br>${escapeHtml(item.status)}</span></div>`).join('')}</div>`;
      openModal('planDetailModal');
    } else if (action === 'edit') {
      openPlanModal(plan);
    } else if (action === 'cancel') {
      if (!confirm('Cancel this maintenance plan and release any reserved material?')) return;
      plan.status = 'Cancelled';
      plan.materials.forEach(item => item.status = 'Released');
      save(PLAN_KEY, plans);
      renderPlans();
      toast('Plan cancelled and reservations released.');
    } else if (action === 'complete') {
      if (plan.preparationStatus !== 'Ready') { toast('Plan cannot be completed while material preparation is insufficient.'); return; }
      if (plan.status === 'Cancelled') { toast('Cancelled plans cannot be completed.'); return; }
      plan.status = 'Completed';
      const issued = load(ISSUED_KEY, {});
      plan.materials.forEach(item => {
        const key = `${item.plant}|${item.storage}|${item.material}`;
        issued[key] = Number(issued[key] || 0) + Number(item.quantity);
        item.status = 'Used';
      });
      save(ISSUED_KEY, issued);
      save(PLAN_KEY, plans);
      renderPlans();
      toast('Plan completed; material usage recorded in frontend demo inventory.');
    } else if (action === 'delete') {
      if (!confirm('Delete this maintenance plan?')) return;
      save(PLAN_KEY, plans.filter(item => item.id !== plan.id));
      renderPlans();
      toast('Maintenance Plan deleted.');
    }
  });

  document.getElementById('openEmployeeMasterBtn').addEventListener('click', () => { renderEmployees(); openModal('employeeModal'); });
  document.getElementById('employeeSearchInput').addEventListener('input', renderEmployees);
  document.getElementById('employeeForm').addEventListener('submit', event => {
    event.preventDefault();
    const email = document.getElementById('employeeEmailInput').value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('Enter a valid employee email address.'); return; }
    const employees = getEmployees();
    const editId = document.getElementById('employeeIdInput').value;
    const employee = {
      id: editId || crypto.randomUUID(),
      code: document.getElementById('employeeCodeInput').value.trim(),
      name: document.getElementById('employeeNameInput').value.trim(),
      email,
      department: document.getElementById('employeeDepartmentInput').value.trim(),
      role: document.getElementById('employeeRoleInput').value.trim(),
      status: document.getElementById('employeeStatusInput').value
    };
    if (editId) Object.assign(employees.find(item => item.id === editId), employee);
    else employees.push(employee);
    save(EMPLOYEE_KEY, employees);
    event.target.reset();
    document.getElementById('employeeRoleInput').value = 'Maintenance Technician';
    document.getElementById('employeeIdInput').value = '';
    renderEmployees();
    populateEmployees();
    toast('Employee data saved.');
  });
  document.getElementById('employeeTableBody').addEventListener('click', event => {
    const button = event.target.closest('[data-employee-action]');
    if (!button) return;
    const employees = getEmployees();
    const employee = employees.find(item => item.id === button.dataset.id);
    if (!employee) return;
    if (button.dataset.employeeAction === 'edit') {
      document.getElementById('employeeIdInput').value = employee.id;
      document.getElementById('employeeCodeInput').value = employee.code;
      document.getElementById('employeeNameInput').value = employee.name;
      document.getElementById('employeeEmailInput').value = employee.email;
      document.getElementById('employeeDepartmentInput').value = employee.department;
      document.getElementById('employeeRoleInput').value = employee.role || '';
      document.getElementById('employeeStatusInput').value = employee.status;
    } else {
      employee.status = employee.status === 'Active' ? 'Inactive' : 'Active';
      save(EMPLOYEE_KEY, employees);
      renderEmployees();
      populateEmployees();
    }
  });
}
