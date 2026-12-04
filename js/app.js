import { initializeDashboard } from './dashboard.js';
import { getSapDemoData } from './api.js';
import { initializeOperations } from './operations.js';
import { initializeUsageTrends } from './usage-trends.js';

window.lucide?.createIcons();
initializeDashboard();
const sapDataPromise = getSapDemoData();
initializeOperations(sapDataPromise);
initializeUsageTrends(sapDataPromise);
