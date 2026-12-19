/** Keep meaningful fractional resources while hiding floating-point noise. */
export function formatResource(amount: number): string {
  return amount.toLocaleString(undefined, { maximumFractionDigits: 6 });
}

/** Number inputs need ungrouped values; only remove precision noise. */
export function resourceInputValue(amount: number): string {
  return String(Number(amount.toPrecision(15)));
}
