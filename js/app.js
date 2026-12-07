import { initializeDashboard } from './dashboard.js';
import { getSapDemoData } from './api.js';
import { initializeOperations } from './operations.js?v=notif-delete-3';
import { initializeUsageTrends } from './usage-trends.js';
import { initializeFeatureOperations } from './feature-operations.js?v=plan-actions-2';

window.lucide?.createIcons();
initializeDashboard();
const sapDataPromise = getSapDemoData();
initializeOperations(sapDataPromise);
initializeUsageTrends(sapDataPromise);
initializeFeatureOperations(sapDataPromise);
