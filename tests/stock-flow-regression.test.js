const test = require("node:test");
const assert = require("node:assert/strict");
const {
  calculateCurrentStockFromLots,
  resolveInventoryMismatch,
} = require("../stock-utils");

test("sum lots correctly for a full inventory snapshot", () => {
  const lots = [
    { quantity_remaining: 10 },
    { quantity_remaining: 3 },
    { quantity_remaining: 7 },
  ];

  assert.equal(calculateCurrentStockFromLots(lots), 20);
});

test("detects mismatch when product stock and lot stock disagree", () => {
  const mismatch = resolveInventoryMismatch(12, [
    { quantity_remaining: 7 },
    { quantity_remaining: 5 },
  ]);

  assert.deepEqual(mismatch, {
    currentStock: 12,
    lotStock: 12,
    mismatch: false,
  });

  const bad = resolveInventoryMismatch(11, [
    { quantity_remaining: 7 },
    { quantity_remaining: 5 },
  ]);

  assert.deepEqual(bad, {
    currentStock: 11,
    lotStock: 12,
    mismatch: true,
  });
});

test("treats empty lots as zero stock without throwing", () => {
  assert.equal(calculateCurrentStockFromLots([]), 0);
  assert.deepEqual(resolveInventoryMismatch(0, []), {
    currentStock: 0,
    lotStock: 0,
    mismatch: false,
  });
});

test("sale-flow simulation keeps current stock aligned with remaining lot quantities", () => {
  const startingLots = [{ quantity_remaining: 8 }, { quantity_remaining: 4 }];
  const currentStock = calculateCurrentStockFromLots(startingLots);
  const sold = 5;

  const nextLots = startingLots.map((lot) => ({ ...lot }));
  let remaining = sold;
  for (const lot of nextLots) {
    if (remaining <= 0) break;
    const allocated = Math.min(remaining, Number(lot.quantity_remaining));
    lot.quantity_remaining -= allocated;
    remaining -= allocated;
  }

  const nextCurrentStock = calculateCurrentStockFromLots(nextLots);
  assert.equal(currentStock, 12);
  assert.equal(nextCurrentStock, 7);
  assert.equal(resolveInventoryMismatch(7, nextLots).mismatch, false);
  assert.equal(resolveInventoryMismatch(6, nextLots).mismatch, true);
});
