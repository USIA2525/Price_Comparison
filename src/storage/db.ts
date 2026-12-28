import Dexie, { type Table } from 'dexie';
import type {
  BasketItem,
  NormalizedItem,
  PriceSnapshot,
  SearchQuery,
  SearchSessionRecord,
} from '../core/types';

export class PriceCompareDB extends Dexie {
  search_queries!: Table<SearchQuery, string>;
  search_sessions!: Table<SearchSessionRecord, string>;
  session_items!: Table<NormalizedItem, string>;
  price_snapshots!: Table<PriceSnapshot, string>;
  basket_items!: Table<BasketItem, string>;

  constructor() {
    super('price_compare_db');
    this.version(1).stores({
      search_queries: 'id, keyword, lastRunAt, isPinned',
      search_sessions: 'sessionId, queryId, startedAt',
      session_items: 'pk, sessionId, [queryId+site+mode], capturedAt',
      price_snapshots: 'id, [queryId+site+mode], capturedAt',
    });
    this.version(2).stores({
      search_queries: 'id, keyword, lastRunAt, isPinned',
      search_sessions: 'sessionId, queryId, startedAt',
      session_items: 'pk, sessionId, [queryId+site+mode], capturedAt',
      price_snapshots: 'id, [queryId+site+mode], capturedAt',
      basket_items: 'id, queryId, addedAt',
    });
  }
}

export const db = new PriceCompareDB();

export async function purgeOldSessionItems(maxAgeDays = 30): Promise<number> {
  const cutoff = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
  return db.session_items.where('capturedAt').below(cutoff).delete();
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  search_queries: SearchQuery[];
  price_snapshots: PriceSnapshot[];
  basket_items: BasketItem[];
}

export async function exportAllDataJson(): Promise<string> {
  const [search_queries, price_snapshots, basket_items] = await Promise.all([
    db.search_queries.toArray(),
    db.price_snapshots.toArray(),
    db.basket_items.toArray(),
  ]);
  const payload: BackupPayload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    search_queries,
    price_snapshots,
    basket_items,
  };
  return JSON.stringify(payload, null, 2);
}

export async function importAllDataJson(rawJson: string): Promise<{ queries: number; snapshots: number; baskets: number }> {
  const parsed = JSON.parse(rawJson) as Partial<BackupPayload>;
  const queries = Array.isArray(parsed.search_queries) ? parsed.search_queries : [];
  const snapshots = Array.isArray(parsed.price_snapshots) ? parsed.price_snapshots : [];
  const baskets = Array.isArray(parsed.basket_items) ? parsed.basket_items : [];

  if (queries.length > 0) await db.search_queries.bulkPut(queries);
  if (snapshots.length > 0) await db.price_snapshots.bulkPut(snapshots);
  if (baskets.length > 0) await db.basket_items.bulkPut(baskets);

  return { queries: queries.length, snapshots: snapshots.length, baskets: baskets.length };
}
