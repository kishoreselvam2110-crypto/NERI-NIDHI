import { Prisma } from "../../generated/prisma/client.ts";

export const SUPPORTED_CURRENCY = "INR" as const;

export class MonetaryValidationError extends Error {
  readonly code = "MONETARY_VALIDATION_ERROR";
  constructor(message: string) {
    super(message);
    this.name = "MonetaryValidationError";
  }
}

export class CurrencyBoundaryError extends Error {
  readonly code = "CURRENCY_BOUNDARY_VIOLATION";
  constructor(currency: string) {
    super(
      `Unsupported currency '${currency}'. Statutory FDR register exclusively permits '${SUPPORTED_CURRENCY}'.`
    );
    this.name = "CurrencyBoundaryError";
  }
}

export function assertInrCurrency(currency?: string | null): "INR" {
  const normalized = (currency ?? SUPPORTED_CURRENCY).trim().toUpperCase();
  if (normalized !== SUPPORTED_CURRENCY) {
    throw new CurrencyBoundaryError(currency || "");
  }
  return SUPPORTED_CURRENCY;
}

/**
 * Converts a monetary input (Prisma.Decimal, string, or finite number) into exact Prisma.Decimal
 * rounded safely to 2 decimal places (paise precision) without binary float drift.
 */
export function toInrDecimal(
  value: Prisma.Decimal | string | number,
  options?: { allowZero?: boolean }
): Prisma.Decimal {
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw new MonetaryValidationError("Monetary value must be finite.");
  }

  let cleaned: string | number | Prisma.Decimal = value;
  if (typeof value === "string") {
    cleaned = value.replace(/[₹,\s]|INR|Rs\.?|\/-$/gi, "").trim();
    if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) {
      throw new MonetaryValidationError(`Invalid monetary string '${value}'.`);
    }
  }

  let dec: Prisma.Decimal;
  try {
    dec = new Prisma.Decimal(cleaned);
  } catch {
    throw new MonetaryValidationError(`Unable to parse monetary amount '${String(value)}'.`);
  }

  if (!dec.isFinite()) {
    throw new MonetaryValidationError("Monetary value must be finite.");
  }

  const rounded = dec.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  if (options?.allowZero ? rounded.lt(0) : rounded.lte(0)) {
    throw new MonetaryValidationError(
      options?.allowZero
        ? `Monetary amount must be >= 0 INR (got ${rounded.toFixed(2)}).`
        : `Monetary amount must be > 0 INR (got ${rounded.toFixed(2)}).`
    );
  }

  return rounded;
}

/**
 * Converts monetary amount to exact integer paise using Prisma.Decimal string arithmetic.
 */
export function toPaise(value: Prisma.Decimal | string | number): number {
  const dec = toInrDecimal(value, { allowZero: true });
  return parseInt(dec.mul(100).toFixed(0), 10);
}

export function fromPaise(paise: number): Prisma.Decimal {
  return new Prisma.Decimal(Math.trunc(paise)).div(100).toDecimalPlaces(2);
}

export function compareInrAmounts(
  a: Prisma.Decimal | string | number,
  b: Prisma.Decimal | string | number
): {
  equal: boolean;
  diffPaise: number;
  diffDecimal: string;
  aFormatted: string;
  bFormatted: string;
} {
  const decA = toInrDecimal(a, { allowZero: true });
  const decB = toInrDecimal(b, { allowZero: true });
  const equal = decA.eq(decB);
  const diffDec = decA.sub(decB).abs().toDecimalPlaces(2);
  const diffPaise = parseInt(diffDec.mul(100).toFixed(0), 10);
  return {
    equal,
    diffPaise,
    diffDecimal: diffDec.toFixed(2),
    aFormatted: formatInr(decA),
    bFormatted: formatInr(decB),
  };
}

/**
 * Exact monetary summation using Prisma.Decimal (eliminates IEEE-754 drift).
 */
export function sumInrAmounts(
  values: Array<Prisma.Decimal | string | number>
): {
  totalDecimal: Prisma.Decimal;
  totalPaise: number;
  decimalString: string;
  numberValue: number;
  formattedInr: string;
} {
  let totalDec = new Prisma.Decimal(0);
  for (const val of values) {
    totalDec = totalDec.add(toInrDecimal(val, { allowZero: true }));
  }
  const rounded = totalDec.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  return {
    totalDecimal: rounded,
    totalPaise: parseInt(rounded.mul(100).toFixed(0), 10),
    decimalString: rounded.toFixed(2),
    numberValue: Number(rounded.toFixed(2)),
    formattedInr: formatInr(rounded),
  };
}

export function formatInr(
  value: Prisma.Decimal | string | number,
  options?: { minimumFractionDigits?: number; maximumFractionDigits?: number }
): string {
  const num = Number(toInrDecimal(value, { allowZero: true }).toFixed(2));
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: options?.minimumFractionDigits ?? (Number.isInteger(num) ? 0 : 2),
    maximumFractionDigits: options?.maximumFractionDigits ?? 2,
  }).format(num);
}
