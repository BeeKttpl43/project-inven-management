const assert = require("node:assert/strict");
const {
  calculateCurrentStockFromLots,
  resolveInventoryMismatch,
} = require("../stock-utils");

assert.equal(
  calculateCurrentStockFromLots([
    { quantity_remaining: 5 },
    { quantity_remaining: 2 },
  ]),
  7,
);
assert.equal(calculateCurrentStockFromLots([]), 0);
assert.deepEqual(
  resolveInventoryMismatch(7, [
    { quantity_remaining: 5 },
    { quantity_remaining: 2 },
  ]),
  {
    currentStock: 7,
    lotStock: 7,
    mismatch: false,
  },
);
assert.deepEqual(
  resolveInventoryMismatch(6, [
    { quantity_remaining: 5 },
    { quantity_remaining: 2 },
  ]),
  {
    currentStock: 6,
    lotStock: 7,
    mismatch: true,
  },
);

console.log("stock consistency checks passed");
