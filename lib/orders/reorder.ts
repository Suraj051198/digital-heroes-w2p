import type { QuoteConfig } from "@/lib/pricing/server-quote";

export interface PastLine {
  product_id: string;
  quantity: number;
  config: unknown;
}

/**
 * What a reorder (or a resumed payment) is priced from: the past line's
 * product, size, options, quantity and CSV, and NOTHING about its price. The
 * stored quote snapshot is dropped so the server prices it at today's rates.
 */
export function reorderQuoteConfig(line: PastLine): QuoteConfig & { csv?: { path: string; rows: number; name?: string } } {
  const { quote: _quote, productName: _name, ...rest } = (line.config ?? {}) as Record<string, unknown> & QuoteConfig;
  void _quote;
  void _name;
  return { ...rest, productId: line.product_id, quantity: line.quantity, options: rest.options ?? {} };
}
