export type StockStatus = 'Critical' | 'Low Stock' | 'Normal' | 'Unclassified';

export interface MonthlyUsage {
  2024: number[];
  2025: number[];
  2026: number[];
}

export interface InventoryRecord {
  _rowIndex: number;
  _raw: Record<string, unknown>;
  plantCode: string;
  plantName: string;
  warehouseCode: string;
  warehouseName: string;
  materialCode: string;
  materialName: string;
  materialCategory: string;
  currentStock: number;
  minimumStock: number | null;
  maximumStock: number | null;
  reorderLevel: number | null;
  reorderQuantity: number | null;
  leadTimeDays: number;
  usageFrequency: number;
  monthlyUsage: MonthlyUsage;
  currentYearUsage: number;
  lastUpdated: string;
  status?: StockStatus;
}
