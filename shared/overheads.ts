export interface OverheadItem {
  item: string;
  usd: number | null;
  zmw: number;
}

export const FIXED_OVERHEADS_SETTING_KEY = 'fixed_overheads';

export const DEFAULT_FIXED_OVERHEADS: OverheadItem[] = [
  { item: 'Vercel Hosting', usd: 20, zmw: 520 },
  { item: 'Supabase Database', usd: 25, zmw: 650 },
  { item: 'AI Subscription', usd: 25, zmw: 650 },
  { item: 'Internet Service', usd: null, zmw: 500 },
  { item: 'Bank Account Fee', usd: null, zmw: 100 },
  { item: 'Salaries', usd: null, zmw: 0 },
];

export function parseFixedOverheads(raw: unknown): OverheadItem[] {
  if (typeof raw !== 'string' || raw.trim() === '') return DEFAULT_FIXED_OVERHEADS;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_FIXED_OVERHEADS;
    const items = parsed
      .filter((row) => row && typeof row === 'object')
      .map((row: any) => {
        const rawUsd = row.usd;
        const usd = rawUsd === null || rawUsd === undefined || rawUsd === '' ? null : Number(rawUsd);
        return {
          item: String(row.item ?? '').trim(),
          usd,
          zmw: Number(row.zmw ?? 0),
        };
      })
      .filter((row) => row.item !== '' && Number.isFinite(row.zmw) && (row.usd === null || Number.isFinite(row.usd)));
    return items;
  } catch {
    return DEFAULT_FIXED_OVERHEADS;
  }
}

export function overheadTotals(items: OverheadItem[]): { usd: number; zmw: number } {
  return items.reduce(
    (acc, row) => ({
      usd: acc.usd + (row.usd ?? 0),
      zmw: acc.zmw + row.zmw,
    }),
    { usd: 0, zmw: 0 }
  );
}
