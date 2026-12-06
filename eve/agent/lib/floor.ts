export function applyDiscountWithFloor(listSubtotal: number, pct: number, floorSubtotal: number) {
  const list = Math.round((listSubtotal + Number.EPSILON) * 100);
  const floor = Math.round((floorSubtotal + Number.EPSILON) * 100);
  const discounted = Math.round(list * (1 - pct / 100));
  const subtotal = Math.max(discounted, floor);
  return { subtotal: subtotal / 100, appliedPct: list ? Math.round((list - subtotal) / list * 10000) / 100 : 0, floorApplied: subtotal > discounted };
}
