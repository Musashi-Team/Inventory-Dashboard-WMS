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
