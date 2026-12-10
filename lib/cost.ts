import type { GenModel } from "@/lib/types";

/**
 * Estimated cost of one generation from the prices you entered for the model.
 * Returns null when no price is set — never guess.
 */
export function estimateCost(model: Pick<GenModel, "price_per_second" | "price_per_generation">, durationS: number | null): number | null {
  if (model.price_per_generation != null) return Number(model.price_per_generation);
  if (model.price_per_second != null && durationS) return Number(model.price_per_second) * durationS;
  return null;
}

export function money(v: number | null | undefined, currency = "USD") {
  if (v == null || Number.isNaN(Number(v))) return "—";
  return `${currency} ${Number(v).toFixed(2)}`;
}

export function monthStartISO(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString();
}
