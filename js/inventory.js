const YEARS = [2024, 2025, 2026];

function numberOrDefault(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function normalizeInventoryRecords(rawRecords) {
  return rawRecords.map((raw, index) => {
    const monthlyUsage = Object.fromEntries(YEARS.map(year => [
      year,
      Array.from({ length: 12 }, (_, month) =>
        numberOrDefault(raw.monthlyUsage?.[year]?.[month])
      )
    ]));
    const rawFields = { ...raw };
    delete rawFields.monthlyUsage;
    YEARS.forEach(year => {
      rawFields[`usage${year}`] = monthlyUsage[year].join(', ');
    });
    const normalized = {
      _rowIndex: index,
      _raw: rawFields,
      plantCode: String(raw.plantCode ?? ''),
      plantName: String(raw.plantName ?? raw.plantCode ?? ''),
      warehouseCode: String(raw.warehouseCode ?? ''),
      warehouseName: String(raw.warehouseName ?? raw.warehouseCode ?? ''),
      materialCode: String(raw.materialCode ?? `ROW-${index + 1}`),
      materialName: String(raw.materialName ?? raw.materialCode ?? ''),
      materialCategory: String(raw.materialCategory ?? 'General'),
      currentStock: numberOrDefault(raw.currentStock),
      minimumStock: raw.minimumStock == null ? null : numberOrDefault(raw.minimumStock),
      maximumStock: raw.maximumStock == null ? null : numberOrDefault(raw.maximumStock),
      reorderLevel: raw.reorderLevel == null ? null : numberOrDefault(raw.reorderLevel),
      reorderQuantity: raw.reorderQuantity == null ? null : numberOrDefault(raw.reorderQuantity),
      leadTimeDays: numberOrDefault(raw.leadTimeDays),
      usageFrequency: numberOrDefault(raw.usageFrequency),
      monthlyUsage,
      currentYearUsage: monthlyUsage[2026].reduce((sum, quantity) => sum + quantity, 0),
      lastUpdated: String(raw.lastUpdated ?? new Date().toISOString())
    };
    normalized._searchText = Object.values(normalized._raw)
      .filter(value => value !== null && value !== undefined)
      .join(' ')
      .toLocaleLowerCase();
    return normalized;
  });
}

export function getInventoryFilters(records) {
  const uniqueSorted = values => [...new Set(values)].sort((a, b) => a.localeCompare(b));
  return {
    plants: uniqueSorted(records.map(record => record.plantCode)),
    storageLocations: uniqueSorted(records.map(record => record.warehouseCode)),
    categories: uniqueSorted(records.map(record => record.materialCategory))
  };
}

export function buildDashboardSummary(records) {
  const byStorageLocation = new Map();
  const byCategory = new Map();
  const byMonth = new Map();
  const byStorageLocationMonth = new Map();
  const byPlantMonth = new Map();
  const materials = new Map();
  let outOfStock = 0;
  let critical = 0;
  let lowStock = 0;
  let normalStock = 0;
  let reorderLevelTotal = 0;
  let reorderQuantityTotal = 0;
  let leadTimeTotal = 0;

  records.forEach(record => {
    const status = record.status || 'Unclassified';
    if (status === 'Out of Stock') outOfStock += 1;
    else if (status === 'Critical') critical += 1;
    else if (status === 'Low Stock') lowStock += 1;
    else if (status === 'Normal') normalStock += 1;

    reorderLevelTotal += record.reorderLevel ?? 0;
    reorderQuantityTotal += record.reorderQuantity ?? 0;
    leadTimeTotal += record.leadTimeDays;

    const location = byStorageLocation.get(record.warehouseCode) || {
      name: record.warehouseCode,
      critical: 0,
      low: 0,
      normal: 0
    };
    if (status === 'Critical') location.critical += 1;
    else if (status === 'Low Stock') location.low += 1;
    else if (status === 'Normal') location.normal += 1;
    byStorageLocation.set(record.warehouseCode, location);

    byCategory.set(record.materialCategory, (byCategory.get(record.materialCategory) || 0) + 1);
    const material = materials.get(record.materialCode) || {
      code: record.materialCode,
      name: record.materialName,
      frequency: 0,
      quantity: 0
    };
    material.frequency += record.usageFrequency;
    material.quantity += record.currentYearUsage;
    materials.set(record.materialCode, material);

    YEARS.forEach(year => {
      record.monthlyUsage[year].forEach((quantity, monthIndex) => {
        const monthKey = `${year}:${monthIndex + 1}`;
        byMonth.set(monthKey, (byMonth.get(monthKey) || 0) + quantity);
        const storageKey = `${record.warehouseCode}:${year}:${monthIndex + 1}`;
        const storageEntry = byStorageLocationMonth.get(storageKey) || {
          storageLocation: record.warehouseCode,
          year,
          month: monthIndex + 1,
          quantity: 0
        };
        storageEntry.quantity += quantity;
        byStorageLocationMonth.set(storageKey, storageEntry);
        const plantKey = `${record.plantCode}:${year}:${monthIndex + 1}`;
        const plantEntry = byPlantMonth.get(plantKey) || {
          plant: record.plantCode,
          year,
          month: monthIndex + 1,
          quantity: 0
        };
        plantEntry.quantity += quantity;
        byPlantMonth.set(plantKey, plantEntry);
      });
    });
  });

  const materialList = [...materials.values()];
  const total = records.length;
  const average = value => total ? value / total : 0;
  const monthlyTotals = [...byMonth.entries()].map(([key, quantity]) => {
    const [year, month] = key.split(':').map(Number);
    return { year, month, quantity };
  });

  return {
    transactionCount: total,
    totalMaterial: new Set(records.map(record => record.materialCode)).size,
    critical,
    lowStock,
    normalStock,
    outOfStock,
    stockClassificationAvailable: true,
    averages: {
      reorderLevel: average(reorderLevelTotal),
      reorderQuantity: average(reorderQuantityTotal),
      leadTimeDays: average(leadTimeTotal)
    },
    byStorageLocation: [...byStorageLocation.values()],
    byCategory: [...byCategory.entries()].map(([name, count]) => ({ name, records: count })),
    byMonth: monthlyTotals,
    byStorageLocationMonth: [...byStorageLocationMonth.values()],
    byPlantMonth: [...byPlantMonth.values()],
    topMaterials: materialList
      .slice()
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 10),
    topFrequentMaterials: materialList
      .slice()
      .sort((a, b) => b.frequency - a.frequency)
      .slice(0, 10)
  };
}
