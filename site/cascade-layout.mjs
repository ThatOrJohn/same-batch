export function cascadeLayout(compact) {
  return compact
    ? { width: 360, firstRow: 84, rowHeight: 58, productColumns: [193], bottom: 8 }
    : { width: 760, firstRow: 39, rowHeight: 51, productColumns: [391, 582], bottom: 16 };
}

export function branchRows(productCount, layout) {
  return Math.max(1, Math.ceil(productCount / layout.productColumns.length));
}

export function cascadeHeight(rows, layout) {
  return Math.max(layout.firstRow + rows * layout.rowHeight + layout.bottom, 215);
}
