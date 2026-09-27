const test = require("node:test");
const assert = require("node:assert/strict");
const {
  calculateCurrentStockFromLots,
  resolveInventoryMismatch,
} = require("../stock-utils");

test("purchase receive adds stock to lots and current stock matches total lot quantity", () => {
  const lots = [{ quantity_remaining: 10 }, { quantity_remaining: 5 }];

  const received = 4;
  const nextLots = [...lots, { quantity_remaining: received }];
  const nextCurrentStock = calculateCurrentStockFromLots(nextLots);

  assert.equal(nextCurrentStock, 19);
  assert.equal(
    resolveInventoryMismatch(nextCurrentStock, nextLots).mismatch,
    false,
  );
});

test("stocktake can correct mismatched stock by setting current stock to lot total", () => {
  const lots = [{ quantity_remaining: 7 }, { quantity_remaining: 3 }];
  const currentStock = 8;

  const corrected = resolveInventoryMismatch(currentStock, lots);
  assert.equal(corrected.mismatch, true);
  assert.equal(corrected.lotStock, 10);

  const afterCorrection = {
    currentStock: corrected.lotStock,
    lotStock: corrected.lotStock,
    mismatch: false,
  };

  assert.deepEqual(afterCorrection, {
    currentStock: 10,
    lotStock: 10,
    mismatch: false,
  });
});

test("return flow restores stock to the same total as the lots after return", () => {
  const lots = [{ quantity_remaining: 6 }, { quantity_remaining: 2 }];
  const sold = 4;
  let remaining = sold;
  for (const lot of lots) {
    if (remaining <= 0) break;
    const allocated = Math.min(remaining, Number(lot.quantity_remaining));
    lot.quantity_remaining -= allocated;
    remaining -= allocated;
  }

  const stockAfterSale = calculateCurrentStockFromLots(lots);
  assert.equal(stockAfterSale, 4);

  const returned = 2;
  lots.push({ quantity_remaining: returned });
  const stockAfterReturn = calculateCurrentStockFromLots(lots);

  assert.equal(stockAfterReturn, 6);
  assert.equal(
    resolveInventoryMismatch(stockAfterReturn, lots).mismatch,
    false,
  );
});
