import { cmmsApi } from './api';
import { getLocalInventoryRecords } from './localInventoryService';
import type { InventoryResult } from '../types/api';

const dataSource = (import.meta.env.VITE_DATA_SOURCE as string | undefined) ?? 'local';

export async function getInventory(): Promise<InventoryResult> {
  if (dataSource === 'api') {
    const response = await cmmsApi.get<unknown[]>('/api/inventory');
    return {
      records: response.data,
      dynamicColumns: [],
    };
  }

  const records = getLocalInventoryRecords();
  return {
    records,
    dynamicColumns: [],
  };
}
