import type { SupportedCurrency } from "@/lib/format";

/**
 * Fallback reference FX rates relative to 1 USD.
 * Used synchronously for fast aggregations and offline/test determinism.
 */
export const DEFAULT_USD_RATES: Record<SupportedCurrency, number> = {
  USD: 1,
  INR: 84.5,
  EUR: 0.92,
  GBP: 0.79,
};

let cachedRates: Record<SupportedCurrency, number> | null = null;
let cachedAt = 0;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export function normalizeCurrencyCode(code?: string | null): SupportedCurrency {
  const upper = (code || "INR").toUpperCase();
  if (upper === "USD" || upper === "EUR" || upper === "GBP" || upper === "INR") {
    return upper;
  }
  return "INR";
}

/**
 * Converts an amount from `fromCurrency` to `toCurrency`.
 */
export function convertCurrency(
  amount: number,
  fromCurrency: string | null | undefined,
  toCurrency: string | null | undefined,
  rates: Record<SupportedCurrency, number> = cachedRates || DEFAULT_USD_RATES
): number {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const from = normalizeCurrencyCode(fromCurrency);
  const to = normalizeCurrencyCode(toCurrency);
  if (from === to) return safeAmount;

  const fromRate = rates[from] || 1;
  const toRate = rates[to] || 1;
  const inUsd = safeAmount / fromRate;
  const converted = inUsd * toRate;
  return Math.round(converted * 100) / 100;
}

/**
 * Optionally refreshes live FX rates from open.er-api.com with 6h cache and safe fallback.
 */
export async function getExchangeRates(): Promise<Record<SupportedCurrency, number>> {
  const now = Date.now();
  if (cachedRates && now - cachedAt < CACHE_TTL_MS) {
    return cachedRates;
  }

  try {
    const res = await fetch("https://open.er-api.com/v6/latest/USD", {
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        rates?: Record<string, number>;
      };
      if (json.rates?.INR && json.rates?.EUR && json.rates?.GBP) {
        cachedRates = {
          USD: 1,
          INR: json.rates.INR,
          EUR: json.rates.EUR,
          GBP: json.rates.GBP,
        };
        cachedAt = now;
        return cachedRates;
      }
    }
  } catch {
    // Use deterministic fallback rates
  }

  return cachedRates || DEFAULT_USD_RATES;
}
