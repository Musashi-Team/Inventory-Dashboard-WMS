import { initializeDashboard } from './dashboard.js?v=warehouse-maintenance-4';
import { getSapDemoData } from './api.js?v=warehouse-maintenance-1';
import { initializeOperations } from './operations.js?v=warehouse-maintenance-2';
import { initializeUsageTrends } from './usage-trends.js?v=warehouse-maintenance-1';
import { initializeInventoryAnalytics } from './inventory-analytics.js?v=inventory-analytics-1';
import { initializeFeatureOperations } from './feature-operations.js?v=maintenance-calendar-view-2';
import { initializeMachineReliability } from './machine-reliability.js?v=machine-reliability-1';
import { initializeLeadTimeAnalytics } from './lead-time-analytics.js?v=lead-time-1';

window.lucide?.createIcons();
initializeDashboard();
const sapDataPromise = getSapDemoData();
initializeOperations(sapDataPromise);
initializeUsageTrends(sapDataPromise);
initializeInventoryAnalytics(sapDataPromise);
initializeFeatureOperations(sapDataPromise);
initializeMachineReliability();
initializeLeadTimeAnalytics(sapDataPromise);

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;

  const closeTargets = [
    ['stockSettingsModal', '#closeSettingsModalBtn'],
    ['exportModal', '#closeExportModalBtn'],
    ['addPrModal', '[data-close-modal="addPrModal"]'],
    ['addPlanModal', '[data-close-modal="addPlanModal"]'],
    ['planDetailModal', '[data-close-modal="planDetailModal"]'],
    ['employeeModal', '[data-close-modal="employeeModal"]'],
    ['maintenanceCalendarDetailModal', '[data-close-modal="maintenanceCalendarDetailModal"]']
  ];
  for (const [modalId, closeSelector] of closeTargets) {
    const modal = document.getElementById(modalId);
    if (modal && !modal.classList.contains('hidden')) {
      document.querySelector(closeSelector)?.click();
      return;
    }
  }

  const notificationsPanel = document.getElementById('notificationsPanel');
  if (notificationsPanel && !notificationsPanel.classList.contains('hidden')) {
    notificationsPanel.classList.add('hidden');
    document.getElementById('openNotificationsBtn')?.setAttribute('aria-expanded', 'false');
    document.getElementById('openNotificationsBtn')?.focus();
    return;
  }

  const sidebarDrawer = document.getElementById('sidebarDrawer');
  if (sidebarDrawer && !sidebarDrawer.classList.contains('-translate-x-full') && window.innerWidth < 1440) {
    document.getElementById('closeMobileMenuBtn')?.click();
  }
});
