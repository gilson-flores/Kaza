import type { CatalogProductRecord } from './domain';

export interface ParsedBarcode {
  rawDigits: string;
  /** Code stored/matched in the catalog (for scale labels, only the PLU prefix — never variable trailing digits). */
  lookupCode: string;
  isWeighed: boolean;
  /** Best-effort weight hint (in kg) parsed from digits 7..12 when plausible (0.01 kg – 30 kg). Always confirm with the user. */
  suggestedWeightKg?: number;
  /** Alternative PLU prefix (2 + 4 digits) for fallback lookup when a store uses 4-digit PLUs. */
  altPrefix?: string;
}

export function cleanBarcodeDigits(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 20);
}

export function isValidBarcodeDigits(digits: string): boolean {
  return /^\d{4,20}$/.test(digits);
}

/**
 * Parses a scanned or typed barcode.
 * For Brazilian supermarket weighing labels (EAN-13 starting with "2"),
 * never stores the full variable label and never infers price automatically.
 */
export function parseScannedBarcode(raw: string): ParsedBarcode | null {
  const digits = cleanBarcodeDigits(raw);
  if (!isValidBarcodeDigits(digits)) return null;

  if (digits.length === 13 && digits.startsWith('2')) {
    const pluPrefix = digits.slice(0, 6); // 2 + 5-digit PLU (most common GS1 BR format)
    const altPrefix = digits.slice(0, 5); // 2 + 4-digit PLU fallback
    // Digits 7..12 (5 digits before check digit) may encode grams (00450 -> 0.450 kg) or total cents.
    // We offer it strictly as a weight suggestion to be confirmed by the user — never price!
    const middleVal = Number(digits.slice(7, 12));
    const suggestedWeightKg =
      Number.isFinite(middleVal) && middleVal >= 10 && middleVal <= 30_000
        ? Math.round((middleVal / 1000) * 1000) / 1000
        : undefined;

    return {
      rawDigits: digits,
      lookupCode: pluPrefix,
      altPrefix,
      isWeighed: true,
      suggestedWeightKg,
    };
  }

  return {
    rawDigits: digits,
    lookupCode: digits,
    isWeighed: false,
  };
}

export function findProductByParsedBarcode(
  catalog: CatalogProductRecord[],
  parsed: ParsedBarcode
): CatalogProductRecord | undefined {
  // Exact lookupCode match first
  const exact = catalog.find((p) => p.barcode && p.barcode === parsed.lookupCode);
  if (exact) return exact;

  // Fallback for full raw digits or 4-digit PLU prefix on weighed items
  if (parsed.isWeighed) {
    const byAlt = parsed.altPrefix
      ? catalog.find((p) => p.barcode && p.barcode === parsed.altPrefix)
      : undefined;
    if (byAlt) return byAlt;

    const byRawPrefix = catalog.find(
      (p) => p.barcode && p.isWeighed && parsed.rawDigits.startsWith(p.barcode)
    );
    if (byRawPrefix) return byRawPrefix;
  }

  return undefined;
}
