export type PricingConfig = {
  baseFare: number;
  extraFare: number;
  discountEnabled: boolean;
  discount: number;
};
export type Channel = "WEB" | "ADMIN";

export const pickupPaymentPercent = 50;

// The pickup amount is part of the quoted total. Round odd satang up.
export function pickupDue(totalBaht: number, percent = pickupPaymentPercent) {
  return Math.round((Math.round(totalBaht * 100) * percent) / 100) / 100;
}

// Calculate in satang and round once per reservation. A pickup fee applies only once.
export function fareBreakdown(
  rates: PricingConfig,
  extra: boolean,
  channel: Channel,
  days = 1,
) {
  const base = Math.round(rates.baseFare * 100) * days;
  const pickup = extra ? Math.round(rates.extraFare * 100) : 0;
  const subtotal = base + pickup;
  const bps =
    channel === "WEB" && rates.discountEnabled
      ? Math.round(rates.discount * 100)
      : 0;
  const discount = Math.floor((subtotal * bps + 5000) / 10000);
  return { base, pickup, subtotal, bps, discount, total: subtotal - discount };
}

export type Money = ReturnType<typeof fareBreakdown>;
export function amounts(price: Money) {
  return {
    baseFare: price.base / 100,
    pickupFee: price.pickup / 100,
    subtotal: price.subtotal / 100,
    discountPercent: price.bps / 100,
    discountAmount: price.discount / 100,
    total: price.total / 100,
  };
}
