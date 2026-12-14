/** Display helpers. The API always uses integer cents (paise); we format only for display. */

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

export const formatMoney = (cents: number) => inr.format(cents / 100);

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

export const shortId = (id: string) => `#${id.slice(0, 8)}`;

/** Rupees typed by an admin ("499.50") -> integer cents (49950), or null if invalid. */
export function rupeesToCents(input: string): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(input.trim())) return null;
  return Math.round(Number(input) * 100);
}
