const plants = [
  { code: 'PLT-CKR', name: 'Plant Cikarang' },
  { code: 'PLT-KRW', name: 'Plant Karawang' }
];

const warehouses = [
  { code: 'WH-ATK', name: 'Warehouse ATK' },
  { code: 'WH-MNT', name: 'Warehouse Maintenance' },
  { code: 'WH-JIG', name: 'Warehouse Jig' },
  { code: 'WH-TLS', name: 'Warehouse Tools' },
  { code: 'WH-OLI', name: 'Warehouse Oli' }
];

const categories = ['Electrical', 'Mechanical', 'Tooling', 'Safety', 'Lubricants'];
const materialNames = [
  'Bearing Assembly', 'Hydraulic Seal Kit', 'Proximity Sensor', 'Hex Bolt Set',
  'Industrial Grease', 'Drive Belt', 'Pneumatic Valve', 'Cutting Insert',
  'Safety Gloves', 'Filter Cartridge', 'Pressure Gauge', 'Cable Harness',
  'Motor Coupling', 'Welding Electrode', 'Coolant Concentrate', 'Relay Module',
  'Air Hose', 'Protective Glasses', 'O-Ring Pack', 'Limit Switch'
];

function createMonthlyUsage(materialIndex, locationIndex, year) {
  const yearOffset = year - 2024;
  return Array.from({ length: 12 }, (_, monthIndex) => {
    const seasonal = (monthIndex + materialIndex + yearOffset) % 4;
    return 2 + ((materialIndex * 7 + locationIndex * 3 + monthIndex * 5 + yearOffset * 4) % 24) + seasonal;
  });
}

function createRecord(materialIndex, locationIndex) {
  const plant = plants[locationIndex % plants.length];
  const warehouse = warehouses[Math.floor(locationIndex / plants.length)];
  const category = categories[materialIndex % categories.length];
  const minimumStock = 12 + (materialIndex % 8) * 4;
  const reorderLevel = Math.floor(minimumStock / 2);
  const stockPattern = (materialIndex * warehouses.length + locationIndex) % 31;
  const currentStock = stockPattern === 0
    ? 0
    : stockPattern % 11 === 0
      ? reorderLevel - 1
      : stockPattern % 7 === 0
        ? minimumStock - 1
        : minimumStock + 8 + (stockPattern * 3) % 70;
  const monthlyUsage = {
    2024: createMonthlyUsage(materialIndex, locationIndex, 2024),
    2025: createMonthlyUsage(materialIndex, locationIndex, 2025),
    2026: createMonthlyUsage(materialIndex, locationIndex, 2026)
  };
  const materialCode = `MAT-${String(materialIndex + 1).padStart(4, '0')}`;

  return {
    materialCode,
    materialName: `${materialNames[materialIndex % materialNames.length]} ${String(materialIndex + 1).padStart(3, '0')}`,
    materialCategory: category,
    plantCode: plant.code,
    plantName: plant.name,
    warehouseCode: warehouse.code,
    warehouseName: warehouse.name,
    currentStock,
    minimumStock,
    maximumStock: minimumStock * 4,
    reorderLevel,
    reorderQuantity: Math.max(minimumStock, Math.ceil(minimumStock * 1.5)),
    leadTimeDays: 3 + (materialIndex * 2 + locationIndex) % 28,
    usageFrequency: 5 + (materialIndex * 3 + locationIndex) % 45,
    monthlyUsage
  };
}

export const dummyInventoryRecords = Array.from({ length: 120 }, (_, materialIndex) =>
  Array.from({ length: plants.length * warehouses.length }, (_, locationIndex) =>
    createRecord(materialIndex, locationIndex)
  )
).flat();
