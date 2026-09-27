function calculateCurrentStockFromLots(lots = []) {
  return lots.reduce(
    (sum, lot) => sum + Number(lot.quantity_remaining || 0),
    0,
  );
}

function resolveInventoryMismatch(currentStock, lots = []) {
  const lotStock = calculateCurrentStockFromLots(lots);
  return {
    currentStock: Number(currentStock || 0),
    lotStock,
    mismatch: Number(currentStock || 0) !== lotStock,
  };
}

module.exports = {
  calculateCurrentStockFromLots,
  resolveInventoryMismatch,
};
