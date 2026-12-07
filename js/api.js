import { getInventoryFilters, normalizeInventoryRecords } from './inventory.js';
import { sapDemoData } from './sap-data.js?v=warehouse-maintenance-1';

let inventorySnapshot;

export async function getInventory() {
  if (!inventorySnapshot) {
    const records = normalizeInventoryRecords(sapDemoData.inventoryRecords);
    inventorySnapshot = {
      records,
      dynamicColumns: Object.keys(records[0]?._raw || {})
    };
  }
  return inventorySnapshot;
}

export async function getInventoryOptions() {
  const { records } = await getInventory();
  return getInventoryFilters(records);
}

export async function getSapDemoData() {
  return sapDemoData;
}
