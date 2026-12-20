import Dexie, { type Table } from 'dexie';
import type { NormalizedItem, PriceSnapshot, SearchQuery, SearchSessionRecord } from '../core/types';

export class PriceCompareDB extends Dexie {
  search_queries!: Table<SearchQuery, string>;
  search_sessions!: Table<SearchSessionRecord, string>;
  session_items!: Table<NormalizedItem, string>;
  price_snapshots!: Table<PriceSnapshot, string>;

  constructor() {
    super('price_compare_db');
    this.version(1).stores({
      search_queries: 'id, keyword, lastRunAt, isPinned',
      search_sessions: 'sessionId, queryId, startedAt',
      session_items: 'pk, sessionId, [queryId+site+mode], capturedAt',
      price_snapshots: 'id, [queryId+site+mode], capturedAt',
    });
  }
}

export const db = new PriceCompareDB();

export async function purgeOldSessionItems(maxAgeDays = 30): Promise<number> {
  const cutoff = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
  return db.session_items.where('capturedAt').below(cutoff).delete();
}
