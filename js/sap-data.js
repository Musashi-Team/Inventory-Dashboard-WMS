import { dummyInventoryRecords } from './dummy-data.js?v=warehouse-maintenance-1';

const YEARS = [2024, 2025, 2026];
const DEMO_AS_OF = new Date(2026, 11, 4, 12);
const STORAGE_LOCATION_BY_WAREHOUSE = {
  'WH-MNT': '1050',
  'WH-ATK': '5050',
  'WH-JIG': '2050',
  'WH-TLS': '3050',
  'WH-OLI': '4050'
};
const STORAGE_LOCATION_NAMES = {
  '1050': 'Maintenance',
  '5050': 'Storage Transit',
  '2050': 'Jig',
  '3050': 'Tools',
  '4050': 'Oli'
};
const MATERIAL_GROUP_ASSIGNMENTS = {
  'MAT-0001': { group: 'Bearing 6201 family', main: 'MAT-0001' },
  'MAT-0021': { group: 'Bearing 6201 family', main: 'MAT-0001' },
  'MAT-0041': { group: 'Bearing 6201 family', main: 'MAT-0001' },
  'MAT-0002': { group: 'Hydraulic seal family', main: 'MAT-0002' },
  'MAT-0022': { group: 'Hydraulic seal family', main: 'MAT-0002' },
  'MAT-0042': { group: 'Hydraulic seal family', main: 'MAT-0002' },
  'MAT-0011': { group: 'Inactive bearing family', main: 'MAT-0011' },
  'MAT-0031': { group: 'Inactive bearing family', main: 'MAT-0011' },
  'MAT-0051': { group: 'Inactive bearing family', main: 'MAT-0011' },
  'MAT-0004': { group: 'Fastener family', main: 'MAT-0004' },
  'MAT-0024': { group: 'Fastener family', main: 'MAT-0004' },
  'MAT-0044': { group: 'Fastener family', main: 'MAT-0004' }
};
const OBSOLETE_MATERIALS = new Set(['MAT-0117', 'MAT-0118', 'MAT-0119']);
const STALE_USAGE_MATERIALS = new Set(['MAT-0024', 'MAT-0044']);

function pad(value, size = 2) {
  return String(value).padStart(size, '0');
}

function toIsoDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function makeIsoDate(year, monthIndex, day) {
  return toIsoDate(new Date(year, monthIndex, day, 12));
}

function shiftIsoDate(dateText, days) {
  const [year, month, day] = dateText.split('-').map(Number);
  const date = new Date(year, month - 1, day, 12);
  date.setDate(date.getDate() + days);
  return toIsoDate(date);
}

function getPlantCode(plantCode) {
  return plantCode === 'PLT-CKR' ? '6410' : '6420';
}

function getUnitOfMeasure(record, materialIndex) {
  if (record.materialCategory === 'Lubricants') {
    return materialIndex % 2 === 0 ? 'L' : 'KG';
  }
  if (record.materialCategory === 'Mechanical' && materialIndex % 3 === 1) {
    return 'KG';
  }
  return 'EA';
}

function getMaterialIndex(materialCode) {
  const match = String(materialCode).match(/(\d+)$/);
  return match ? Number(match[1]) - 1 : 0;
}

function buildMaintenanceRequests(inventoryRecords) {
  const today = toIsoDate(new Date());
  return inventoryRecords
    .filter((_, index) => index % 7 === 0)
    .map((record, index) => {
      const requestQuantity = index % 4 === 0
        ? record.currentStock + 12
        : index % 4 === 1
          ? Math.max(1, Math.floor(record.currentStock * 0.4))
          : record.currentStock + 4;
      const availabilityStatus = record.currentStock <= 0
        ? 'Out of Stock'
        : record.currentStock < requestQuantity
          ? 'Insufficient Stock'
          : 'Available';

      return {
        requestId: `MR-${today.replace(/-/g, '')}-${pad(index + 1, 4)}`,
        material: record.materialCode,
        materialDescription: record.materialName,
        requiredDate: today,
        requiredQuantity: requestQuantity,
        availableStock: record.currentStock,
        remainingStock: Math.max(0, record.currentStock - requestQuantity),
        shortageQuantity: Math.max(0, requestQuantity - record.currentStock),
        plant: record.plant,
        plantCodeInternal: record.plantCode,
        plantName: record.plantName,
        storageLocation: record.storageLocation,
        warehouseCode: record.warehouseCode,
        warehouseName: record.warehouseName,
        unitOfMeasure: record.baseUnitOfMeasure,
        requestStatus: availabilityStatus,
        requester: `USR${pad(1000 + (index % 80), 6)}`
      };
    });
}

function buildNotifications(data) {
  const notifications = [];
  const push = (id, category, type, title, message, occurredAt, targetNav, severity = 'info') => {
    notifications.push({
      id,
      category,
      type,
      title,
      message,
      occurredAt,
      targetNav,
      severity
    });
  };

  data.mb52Snapshot.forEach(record => {
    const stock = record.Unrestricted;
    let type = '';
    let title = '';
    let severity = 'warning';
    if (stock <= 0) {
      type = 'out-of-stock';
      title = 'Stock is out';
      severity = 'critical';
    } else if (stock <= record.reorderLevel) {
      type = 'reorder-level';
      title = 'Stock at reorder level';
      severity = 'critical';
    } else if (stock < record.minimumStock) {
      type = 'below-minimum';
      title = 'Stock below minimum';
    } else if (stock > record.maximumStock) {
      type = 'above-maximum';
      title = 'Stock above maximum';
    }
    if (type) {
      push(
        `inventory:${type}:${record.Material}:${record.Plant}:${record.StorageLocation}`,
        'Inventory',
        type,
        title,
        `${record.Material} — ${record.MaterialDescription} at ${record.PlantName} / ${record.StorageLocationName}: ${stock} ${record.BaseUnitOfMeasure}.`,
        toIsoDate(DEMO_AS_OF),
        'monitoring',
        severity
      );
    }
  });

  const openOrders = data.purchasingOrders.filter(order =>
    order.outstandingQuantity > 0 && order.purchasingStatus !== 'Cancelled'
  );
  openOrders
    .slice()
    .sort((a, b) => a.expectedDeliveryDate.localeCompare(b.expectedDeliveryDate))
    .slice(0, 16)
    .forEach(order => {
      const overdue = order.expectedDeliveryDate < toIsoDate(DEMO_AS_OF);
      push(
        `purchasing:${overdue ? 'overdue' : 'outstanding'}:${order.purchaseOrder}`,
        'Purchasing',
        overdue ? 'overdue-delivery' : 'outstanding-delivery',
        overdue ? 'Purchase order is overdue' : 'Purchase order has not arrived',
        `${order.purchaseOrder} — ${order.material} has ${order.outstandingQuantity} ${order.unitOfMeasure} outstanding; expected ${order.expectedDeliveryDate}.`,
        order.orderDate,
        'purchasing',
        overdue ? 'critical' : 'warning'
      );
    });

  data.materialMaster
    .filter(material => material.lifecycleStatus === 'Inactive' && material.lastUsageDate)
    .slice(0, 8)
    .forEach(material => {
      push(
        `material:inactive:${material.material}`,
        'Material',
        'inactive-period',
        'Material has been inactive',
        `${material.material} — last used ${material.lastUsageDate} (${material.daysSinceLastUsage} days ago).`,
        material.lastUsageDate,
        'materials',
        'warning'
      );
    });

  data.purchasingOrders
    .filter(order => order.purchasingStatus === 'Partially Received')
    .slice(0, 8)
    .forEach(order => {
      push(
        `purchasing:partial:${order.purchaseOrder}`,
        'Purchasing',
        'partial-receipt',
        'Purchase order partially received',
        `${order.purchaseOrder} — ${order.receivedQuantity} of ${order.orderedQuantity} ${order.unitOfMeasure} received.`,
        order.orderDate,
        'purchasing'
      );
    });

  data.purchasingOrders
    .filter(order => order.purchasingStatus === 'Received')
    .slice(-8)
    .forEach(order => {
      push(
        `purchasing:received:${order.purchaseOrder}`,
        'Purchasing',
        'new-receipt',
        'Purchase order received',
        `${order.purchaseOrder} — ${order.receivedQuantity} ${order.unitOfMeasure} received for ${order.material}.`,
        order.expectedDeliveryDate,
        'purchasing'
      );
    });

  data.maintenanceRequests.slice(0, 24).forEach(request => {
    const insufficient = request.requestStatus === 'Insufficient Stock';
    const unavailable = request.requestStatus === 'Out of Stock';
    push(
      `maintenance:${request.requestId}`,
      'Maintenance',
      unavailable ? 'material-unavailable' : insufficient ? 'insufficient-stock' : 'daily-requirement',
      unavailable ? 'Required material is unavailable' : insufficient ? 'Maintenance request exceeds stock' : 'Maintenance material required today',
      `${request.requestId} — ${request.material} requests ${request.requiredQuantity}; available ${request.availableStock} ${request.unitOfMeasure}.`,
      request.requiredDate,
      'maintenance',
      unavailable || insufficient ? 'critical' : 'info'
    );
  });

  data.materialMaster
    .filter(material => material.classificationStatus === 'Unclassified')
    .slice(0, 10)
    .forEach(material => {
      push(
        `material:unclassified:${material.material}`,
        'Material',
        'unclassified',
        'Material needs classification',
        `${material.material} — ${material.materialDescription} has no assigned material group.`,
        toIsoDate(DEMO_AS_OF),
        'materials',
        'warning'
      );
    });

  data.materialMaster
    .filter(material => material.lifecycleStatus === 'Inactive' && !material.lastUsageDate)
    .slice(0, 8)
    .forEach(material => {
      push(
        `material:no-usage:${material.material}`,
        'Material',
        'no-usage-history',
        'Material has no usage history',
        `${material.material} — ${material.materialDescription} has no effective goods issue history.`,
        toIsoDate(DEMO_AS_OF),
        'materials',
        'info'
      );
    });

  const movementTypes = [
    { type: '101', category: 'goods-receipt', title: 'New goods receipt', nav: 'movements' },
    { type: '102', category: 'receipt-reversal', title: 'Goods receipt reversed', nav: 'movements' },
    { type: '201', category: 'goods-issue', title: 'New goods issue', nav: 'movements' },
    { type: '202', category: 'issue-reversal', title: 'Goods issue reversed', nav: 'movements' }
  ];
  movementTypes.forEach(movement => {
    const source = movement.type === '101' || movement.type === '102'
      ? data.goodsReceipts
      : data.goodsIssues;
    source
      .filter(record => record.movementType === movement.type)
      .slice(-6)
      .forEach(record => {
        push(
          `transaction:${movement.type}:${record.materialDocument}`,
          'Transaction',
          movement.category,
          movement.title,
          `${record.materialDocument} — ${record.material} ${record.quantity > 0 ? '+' : ''}${record.quantity} ${record.unitOfEntry}.`,
          record.postingDate,
          movement.nav,
          movement.type === '102' || movement.type === '202' ? 'warning' : 'info'
        );
      });
  });

  return notifications.sort((a, b) =>
    b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id)
  );
}

export function buildSapDemoData(sourceRecords = dummyInventoryRecords) {
  let documentSequence = 0;
  let purchaseOrderSequence = 0;
  const goodsReceipts = [];
  const goodsIssues = [];
  const purchasingOrders = [];
  const contexts = [];
  sourceRecords.forEach((source, rowIndex) => {
    const materialIndex = getMaterialIndex(source.materialCode);
    const plant = getPlantCode(source.plantCode);
    const storageLocation = STORAGE_LOCATION_BY_WAREHOUSE[source.warehouseCode] || '1050';
    const unitOfMeasure = getUnitOfMeasure(source, materialIndex);
    const supplier = String(100000 + (materialIndex % 40)).padStart(6, '0');
    const materialDocument = () => String(4900000000 + ++documentSequence);
    const purchaseOrder = () => String(4500000000 + ++purchaseOrderSequence);
    const reference = prefix => `${prefix}-${pad(documentSequence + 1, 8)}`;
    const baseMovement = (movementType, quantity, date, po, header, reversalOf = '') => ({
      material: source.materialCode,
      materialDescription: source.materialName,
      plant,
      plantCodeInternal: source.plantCode,
      plantName: source.plantName,
      storageLocation,
      storageLocationName: STORAGE_LOCATION_NAMES[storageLocation] || source.warehouseName,
      warehouseCode: source.warehouseCode,
      warehouseName: source.warehouseName,
      movementType,
      specialStock: '',
      reference: reference(movementType === '101' || movementType === '102' ? 'GR' : 'GI'),
      materialDocument: materialDocument(),
      materialDocItem: '0001',
      postingDate: date,
      supplier: movementType === '101' || movementType === '102' ? supplier : '',
      qtyInUnitOfEntry: Math.abs(quantity),
      qtyInUnit: Math.abs(quantity),
      unitOfEntry: unitOfMeasure,
      purchaseOrder: po || '',
      quantity,
      documentHeaderText: header,
      username: `USR${pad(1000 + ((materialIndex * 7 + rowIndex) % 80), 6)}`,
      reversalOf,
      reversedBy: '',
      isReversal: Boolean(reversalOf)
    });

    const issueRows = [];
    const issueCountByYear = new Map(YEARS.map(year => [year, 0]));
    const monthlyUsage = Object.fromEntries(YEARS.map(year => [year, Array(12).fill(0)]));
    const effectiveUsageDates = [];
    const hasUsage = materialIndex % 10 !== 0 && materialIndex < 116;

    if (hasUsage) {
      YEARS.forEach(year => {
        for (let month = 0; month < 12; month += 1) {
          if (year === 2026 && month === 11 && DEMO_AS_OF.getDate() < 28) break;
          if (year === 2026 && STALE_USAGE_MATERIALS.has(source.materialCode)) continue;
          if ((materialIndex + rowIndex + year + month) % 4 === 0) continue;

          const day = year === 2026 && month === 11
            ? Math.min(DEMO_AS_OF.getDate(), 2 + ((materialIndex + rowIndex) % 3))
            : 7 + ((materialIndex * 7 + rowIndex * 3 + month * 5 + year) % 20);
          const quantity = 1 + ((materialIndex * 3 + rowIndex * 5 + month * 2 + year) % 5);
          const date = makeIsoDate(year, month, day);
          const issue = baseMovement('201', -quantity, date, '', 'MAINTENANCE ISSUE');
          const cancelled = (materialIndex * 13 + rowIndex * 7 + month * 5 + year) % 31 === 0;
          issueRows.push(issue);
          goodsIssues.push(issue);

          if (cancelled) {
            const reversalDate = year === 2026 && month === 11 ? date : shiftIsoDate(date, 1);
            const reversal = baseMovement('202', quantity, reversalDate, '', 'CANCEL REQ REQUEST', issue.materialDocument);
            issue.reversedBy = reversal.materialDocument;
            issueRows.push(reversal);
            goodsIssues.push(reversal);
          } else {
            issueCountByYear.set(year, issueCountByYear.get(year) + 1);
            monthlyUsage[year][month] += quantity;
            effectiveUsageDates.push(date);
          }
        }
      });
    }

    const netIssueByYear = new Map(YEARS.map(year => [year, 0]));
    issueRows.forEach(row => {
      const year = Number(row.postingDate.slice(0, 4));
      netIssueByYear.set(year, netIssueByYear.get(year) - row.quantity);
    });

    const receiptRows = [];
    YEARS.forEach(year => {
      const netIssue = netIssueByYear.get(year) || 0;
      const netReceipt = Math.floor(netIssue * 0.45);
      if (netReceipt <= 0) return;

      const po = purchaseOrder();
      const cancelQuantity = netReceipt >= 8 && (materialIndex + rowIndex + year) % 17 === 0 ? 1 : 0;
      const date = makeIsoDate(year, 0, 2);
      const receipt = baseMovement('101', netReceipt, date, po, 'DEMO PURCHASE RECEIPT');
      receiptRows.push(receipt);
      goodsReceipts.push(receipt);

      if (cancelQuantity > 0) {
        const cancelledReceipt = baseMovement('101', cancelQuantity, date, po, 'DEMO PURCHASE RECEIPT');
        const reversal = baseMovement('102', -cancelQuantity, makeIsoDate(year, 0, 3), po, 'CANCEL REQ PURCHASE', cancelledReceipt.materialDocument);
        cancelledReceipt.reversedBy = reversal.materialDocument;
        receiptRows.push(cancelledReceipt);
        receiptRows.push(reversal);
        goodsReceipts.push(cancelledReceipt);
        goodsReceipts.push(reversal);
      }

      const partial = year === 2026 && (materialIndex + rowIndex) % 4 === 0;
      const outstanding = partial ? Math.max(2, Math.ceil(netReceipt * 0.25)) : 0;
      const orderDate = makeIsoDate(year, 0, 1);
      const expectedDeliveryDate = year === 2026 && partial
        ? shiftIsoDate(toIsoDate(DEMO_AS_OF), (rowIndex % 25) - 10)
        : makeIsoDate(year, 0, 5);
      purchasingOrders.push({
        purchaseOrder: po,
        material: source.materialCode,
        materialDescription: source.materialName,
        supplier,
        plant,
        plantCodeInternal: source.plantCode,
        plantName: source.plantName,
        storageLocation,
        storageLocationName: STORAGE_LOCATION_NAMES[storageLocation] || source.warehouseName,
        warehouseCode: source.warehouseCode,
        warehouseName: source.warehouseName,
        orderDate,
        expectedDeliveryDate,
        orderedQuantity: netReceipt + outstanding,
        receivedQuantity: netReceipt,
        outstandingQuantity: outstanding,
        unitOfMeasure,
        purchasingStatus: partial ? 'Partially Received' : 'Received'
      });
    });

    const openPurchaseOrder = purchaseOrder();
    const openStatuses = ['Ordered', 'Processing', 'Shipped', 'Cancelled'];
    const status = openStatuses[(materialIndex + rowIndex) % openStatuses.length];
    const expectedOffset = (rowIndex % 31) - 10;
    const outstandingQuantity = 8 + ((materialIndex * 3 + rowIndex) % 28);
    const openOrderDate = shiftIsoDate(toIsoDate(DEMO_AS_OF), -14 - (rowIndex % 24));
    purchasingOrders.push({
      purchaseOrder: openPurchaseOrder,
      material: source.materialCode,
      materialDescription: source.materialName,
      supplier,
      plant,
      plantCodeInternal: source.plantCode,
      plantName: source.plantName,
      storageLocation,
      storageLocationName: STORAGE_LOCATION_NAMES[storageLocation] || source.warehouseName,
      warehouseCode: source.warehouseCode,
      warehouseName: source.warehouseName,
      orderDate: openOrderDate,
      expectedDeliveryDate: shiftIsoDate(toIsoDate(DEMO_AS_OF), expectedOffset),
      orderedQuantity: outstandingQuantity,
      receivedQuantity: 0,
      outstandingQuantity,
      unitOfMeasure,
      purchasingStatus: status
    });

    const materialEvents = [...receiptRows, ...issueRows]
      .sort((a, b) => a.postingDate.localeCompare(b.postingDate) ||
      a.materialDocument.localeCompare(b.materialDocument));
    let netMovement = 0;
    let cumulativeMovement = 0;
    let minimumMovement = 0;
    materialEvents.forEach(event => {
      netMovement += event.quantity;
      cumulativeMovement += event.quantity;
      minimumMovement = Math.min(minimumMovement, cumulativeMovement);
    });

    const materialCode = source.materialCode;
    const desiredStock = rowIndex === 10
      ? source.maximumStock + 17
      : source.currentStock;
    const openingStock = Math.max(0, desiredStock - netMovement, -minimumMovement);
    const currentStock = openingStock + netMovement;
    const lastUsageDate = effectiveUsageDates.sort().at(-1) || '';
    const usageFrequency = [...issueCountByYear.values()].reduce((sum, count) => sum + count, 0);
    const sapPlant = getPlantCode(source.plantCode);
    const batch = storageLocation === '1050' || rowIndex % 3 !== 0
      ? ''
      : `BATCH-${pad(materialIndex + 1, 4)}-${pad(rowIndex % 97 + 1, 3)}`;

    const inventoryRecord = {
      ...source,
      material: materialCode,
      materialDescription: source.materialName,
      plant: sapPlant,
      storageLocation,
      storageLocationName: STORAGE_LOCATION_NAMES[storageLocation] || source.warehouseName,
      Batch: batch,
      BaseUnitOfMeasure: unitOfMeasure,
      Unrestricted: currentStock,
      MaterialType: source.materialCategory,
      Plant: sapPlant,
      StorageLocation: storageLocation,
      Material: materialCode,
      MaterialDescription: source.materialName,
      openingStock,
      currentStock,
      baseUnitOfMeasure: unitOfMeasure,
      batch,
      monthlyUsage,
      usageFrequency,
      lastUsageDate,
      initialStock: openingStock
    };

    contexts[rowIndex] = {
      source,
      rowIndex,
      materialIndex,
      plant: sapPlant,
      storageLocation,
      unitOfMeasure,
      supplier,
      inventoryRecord
    };
  });

  const recordsByMaterial = new Map();
  contexts.forEach(context => {
    const list = recordsByMaterial.get(context.source.materialCode) || [];
    list.push(context);
    recordsByMaterial.set(context.source.materialCode, list);
  });

  const materialMaster = [...recordsByMaterial.entries()].map(([material, locations]) => {
    const sample = locations[0].inventoryRecord;
    const group = MATERIAL_GROUP_ASSIGNMENTS[material];
    const lastUsageDate = locations
      .map(location => location.inventoryRecord.lastUsageDate)
      .filter(Boolean)
      .sort()
      .at(-1) || '';
    const daysSinceLastUsage = lastUsageDate
      ? Math.max(0, Math.floor((DEMO_AS_OF - new Date(`${lastUsageDate}T12:00:00`)) / 86400000))
      : null;
    const classificationStatus = group ? 'Classified' : 'Unclassified';
    let lifecycleStatus = 'Active';
    if (OBSOLETE_MATERIALS.has(material)) lifecycleStatus = 'Obsolete';
    else if (!group) lifecycleStatus = 'Unclassified';
    else if (!lastUsageDate || daysSinceLastUsage >= 180) lifecycleStatus = 'Inactive';

    return {
      material,
      materialDescription: sample.materialName,
      materialCategory: sample.materialCategory,
      materialType: sample.materialCategory,
      materialGroup: group?.group || '',
      mainMaterial: group?.main || '',
      subPart: Boolean(group && group.main !== material),
      classificationStatus,
      lifecycleStatus,
      lastUsageDate,
      daysSinceLastUsage,
      usageEvents: locations.reduce((sum, location) =>
        sum + location.inventoryRecord.usageFrequency, 0)
    };
  });

  const materialMasterByCode = new Map(materialMaster.map(item => [item.material, item]));
  const inventoryRecords = contexts.map(context => {
    const record = context.inventoryRecord;
    const material = materialMasterByCode.get(record.materialCode);
    return {
      ...record,
      materialGroup: material.materialGroup,
      mainMaterial: material.mainMaterial,
      subPart: material.subPart,
      classificationStatus: material.classificationStatus,
      lifecycleStatus: material.lifecycleStatus,
      lastUsageDate: material.lastUsageDate,
      daysSinceLastUsage: material.daysSinceLastUsage
    };
  });

  const mb52Snapshot = inventoryRecords.map(record => ({
    Material: record.Material,
    Batch: record.Batch,
    MaterialDescription: record.MaterialDescription,
    StorageLocation: record.StorageLocation,
    StorageLocationName: record.storageLocationName,
    BaseUnitOfMeasure: record.BaseUnitOfMeasure,
    Unrestricted: record.Unrestricted,
    MaterialType: record.MaterialType,
    Plant: record.Plant,
    PlantName: record.plantName,
    plantCodeInternal: record.plantCode,
    materialCode: record.materialCode,
    materialCategory: record.materialCategory,
    warehouseCode: record.warehouseCode,
    warehouseName: record.warehouseName,
    minimumStock: record.minimumStock,
    maximumStock: record.maximumStock,
    reorderLevel: record.reorderLevel,
    reorderQuantity: record.reorderQuantity,
    leadTimeDays: record.leadTimeDays,
    openingStock: record.openingStock,
    classificationStatus: record.classificationStatus,
    materialGroup: record.materialGroup
  }));

  const data = {
    asOfDate: toIsoDate(DEMO_AS_OF),
    inventoryRecords,
    goodsReceipts: goodsReceipts.sort((a, b) =>
      a.postingDate.localeCompare(b.postingDate) || a.materialDocument.localeCompare(b.materialDocument)
    ),
    goodsIssues: goodsIssues.sort((a, b) =>
      a.postingDate.localeCompare(b.postingDate) || a.materialDocument.localeCompare(b.materialDocument)
    ),
    mb52Snapshot,
    materialMaster,
    purchasingOrders: purchasingOrders.sort((a, b) =>
      b.orderDate.localeCompare(a.orderDate) || a.purchaseOrder.localeCompare(b.purchaseOrder)
    ),
    maintenanceRequests: buildMaintenanceRequests(inventoryRecords)
  };
  data.notifications = buildNotifications(data);
  return data;
}

export const sapDemoData = buildSapDemoData();

function getDateOnly(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
}

function getWeekStart(date) {
  const weekStart = getDateOnly(date);
  const weekday = (weekStart.getDay() + 6) % 7;
  weekStart.setDate(weekStart.getDate() - weekday);
  return weekStart;
}

function dateKey(date) {
  return toIsoDate(date);
}

function addUsageForDates(transactions, filter, startDate, endDate, bucketForDate, bucketCount) {
  const values = Array(bucketCount).fill(0);
  transactions.forEach(transaction => {
    if (filter.material !== 'ALL' && transaction.material !== filter.material) return;
    if (filter.plant !== 'ALL' && transaction.plant !== filter.plant) return;
    if (filter.storageLocation !== 'ALL' && transaction.storageLocation !== filter.storageLocation) return;
    const postingDate = new Date(`${transaction.postingDate}T12:00:00`);
    if (postingDate < startDate || postingDate > endDate) return;
    const index = bucketForDate(postingDate);
    if (index >= 0 && index < values.length) {
      values[index] += transaction.movementType === '201'
        ? Math.abs(transaction.quantity)
        : -Math.abs(transaction.quantity);
    }
  });
  return values;
}

export function buildUsageTrend({
  period = 'monthly',
  material = 'ALL',
  plant = 'ALL',
  storageLocation = 'ALL',
  asOf = DEMO_AS_OF
} = {}) {
  const anchor = getDateOnly(asOf);
  const filters = { material, plant, storageLocation };
  const transactions = sapDemoData.goodsIssues;

  if (period === 'daily') {
    const currentEnd = anchor;
    const currentStart = new Date(anchor);
    currentStart.setDate(currentStart.getDate() - 29);
    const previousStart = new Date(currentStart);
    previousStart.setDate(previousStart.getDate() - 30);
    const previousEnd = new Date(currentStart);
    previousEnd.setDate(previousEnd.getDate() - 1);
    const labels = [];
    for (let index = 0; index < 30; index += 1) {
      const date = new Date(currentStart);
      date.setDate(date.getDate() + index);
      labels.push(date.toLocaleDateString('en', { month: 'short', day: 'numeric' }));
    }
    const current = addUsageForDates(transactions, filters, currentStart, currentEnd,
      date => Math.floor((date - currentStart) / 86400000), 30);
    const previous = addUsageForDates(transactions, filters, previousStart, previousEnd,
      date => Math.floor((date - previousStart) / 86400000), 30);
    return { labels, current, previous, currentTotal: current.reduce((sum, value) => sum + value, 0), previousTotal: previous.reduce((sum, value) => sum + value, 0), periodLabel: '30 days' };
  }

  if (period === 'weekly') {
    const currentWeek = getWeekStart(anchor);
    const currentStart = new Date(currentWeek);
    currentStart.setDate(currentStart.getDate() - 11 * 7);
    const currentEnd = anchor;
    const previousStart = new Date(currentStart);
    previousStart.setDate(previousStart.getDate() - 12 * 7);
    const previousEnd = new Date(currentStart);
    previousEnd.setDate(previousEnd.getDate() - 1);
    const labels = [];
    for (let index = 0; index < 12; index += 1) {
      const date = new Date(currentStart);
      date.setDate(date.getDate() + index * 7);
      labels.push(`Week of ${date.toLocaleDateString('en', { month: 'short', day: 'numeric' })}`);
    }
    const bucket = (date, start) =>
      Math.floor((getWeekStart(date) - getWeekStart(start)) / (7 * 86400000));
    const current = addUsageForDates(transactions, filters, currentStart, currentEnd,
      date => bucket(date, currentStart), 12);
    const previous = addUsageForDates(transactions, filters, previousStart, previousEnd,
      date => bucket(date, previousStart), 12);
    return { labels, current, previous, currentTotal: current.reduce((sum, value) => sum + value, 0), previousTotal: previous.reduce((sum, value) => sum + value, 0), periodLabel: '12 weeks' };
  }

  if (period === 'yearly') {
    const year = anchor.getFullYear();
    const years = [year - 2, year - 1, year];
    const labels = years.map(String);
    const current = years.map(selectedYear =>
      transactions.reduce((sum, transaction) => {
        if (transaction.postingDate.slice(0, 4) !== String(selectedYear)) return sum;
        if (filters.material !== 'ALL' && transaction.material !== filters.material) return sum;
        if (filters.plant !== 'ALL' && transaction.plant !== filters.plant) return sum;
        if (filters.storageLocation !== 'ALL' && transaction.storageLocation !== filters.storageLocation) return sum;
        return sum + (transaction.movementType === '201'
          ? Math.abs(transaction.quantity)
          : -Math.abs(transaction.quantity));
      }, 0)
    );
    return {
      labels,
      current,
      previous: [],
      currentTotal: current[current.length - 1] || 0,
      previousTotal: current[current.length - 2] || 0,
      periodLabel: `${year}`
    };
  }

  const currentMonthStart = new Date(anchor.getFullYear(), anchor.getMonth(), 1, 12);
  const currentStart = new Date(currentMonthStart);
  currentStart.setMonth(currentStart.getMonth() - 11);
  const previousStart = new Date(currentStart);
  previousStart.setMonth(previousStart.getMonth() - 12);
  const previousEnd = new Date(currentStart);
  previousEnd.setDate(previousEnd.getDate() - 1);
  const currentEnd = anchor;
  const labels = [];
  for (let index = 0; index < 12; index += 1) {
    const date = new Date(currentStart);
    date.setMonth(date.getMonth() + index);
    labels.push(date.toLocaleDateString('en', { month: 'short', year: '2-digit' }));
  }
  const bucketMonth = (date, start) =>
    (date.getFullYear() - start.getFullYear()) * 12 + date.getMonth() - start.getMonth();
  const current = addUsageForDates(transactions, filters, currentStart, currentEnd,
    date => bucketMonth(date, currentStart), 12);
  const previous = addUsageForDates(transactions, filters, previousStart, previousEnd,
    date => bucketMonth(date, previousStart), 12);
  return { labels, current, previous, currentTotal: current.reduce((sum, value) => sum + value, 0), previousTotal: previous.reduce((sum, value) => sum + value, 0), periodLabel: '12 months' };
}

export function getSapPlantAndLocationOptions() {
  const plants = [...new Map(sapDemoData.mb52Snapshot.map(row =>
    [row.Plant, row.PlantName]
  )).entries()].map(([code, name]) => ({ code, name }));
  const storageLocations = [...new Map(sapDemoData.mb52Snapshot.map(row =>
    [row.StorageLocation, row.StorageLocationName]
  )).entries()].map(([code, name]) => ({ code, name }));
  return { plants, storageLocations };
}

export function getLocationKey(record) {
  return `${record.material}|${record.plant}|${record.storageLocation}`;
}

export function getIsoDateKey() {
  return toIsoDate(new Date());
}

export function getPeriodDateKey(date) {
  return dateKey(date);
}
