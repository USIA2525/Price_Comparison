import React, { useCallback, useEffect, useState } from 'react';
import type { BasketItem, SearchQuery } from '../core/types';
import { db } from '../storage/db';

interface Props {
  queries: SearchQuery[];
}

interface BasketRow {
  item: BasketItem;
  minJpy: number | null;
  medianJpy: number | null;
}

function fmtYen(v: number | null): string {
  return v === null ? '-' : `¥${v.toLocaleString('ja-JP')}`;
}

export function BasketPanel({ queries }: Props) {
  const [rows, setRows] = useState<BasketRow[]>([]);
  const [selectedQueryId, setSelectedQueryId] = useState<string>('');

  const loadBasket = useCallback(async () => {
    const items = await db.basket_items.orderBy('addedAt').toArray();
    const enriched = await Promise.all(
      items.map(async (item) => {
        const snaps = await db.price_snapshots
          .where('[queryId+site+mode]')
          .between([item.queryId, '', ''], [item.queryId, '￿', '￿'])
          .toArray();
        const active = snaps.filter((s) => s.mode === 'active' && s.minTotalJpy !== null);
        const minVals = active.map((s) => s.minTotalJpy as number);
        const medVals = active
          .map((s) => s.medianTotalJpy)
          .filter((v): v is number => v !== null);
        const minJpy = minVals.length > 0 ? Math.min(...minVals) : null;
        const medianJpy =
          medVals.length > 0
            ? Math.round(medVals.reduce((a, b) => a + b, 0) / medVals.length)
            : null;
        return { item, minJpy, medianJpy };
      }),
    );
    setRows(enriched);
  }, []);

  useEffect(() => {
    void loadBasket();
  }, [loadBasket, queries]);

  const handleAdd = async () => {
    const q = queries.find((x) => x.id === selectedQueryId);
    if (!q) return;
    const existing = await db.basket_items.where('queryId').equals(q.id).first();
    if (existing) {
      await db.basket_items.update(existing.id, { quantity: existing.quantity + 1 });
    } else {
      await db.basket_items.put({
        id: crypto.randomUUID(),
        queryId: q.id,
        keyword: q.keyword,
        quantity: 1,
        addedAt: Date.now(),
      });
    }
    await loadBasket();
  };

  const updateQty = async (id: string, qty: number) => {
    if (qty <= 0) {
      await db.basket_items.delete(id);
    } else {
      await db.basket_items.update(id, { quantity: qty });
    }
    await loadBasket();
  };

  const totalMin = rows.reduce((sum, r) => sum + (r.minJpy ?? 0) * r.item.quantity, 0);
  const totalMedian = rows.reduce((sum, r) => sum + (r.medianJpy ?? r.minJpy ?? 0) * r.item.quantity, 0);

  return (
    <section className="space-y-3">
      <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5 space-y-2">
        <h2 className="font-semibold text-slate-200">構成合計・まとめ買い見積もり</h2>
        <div className="flex gap-1.5">
          <select
            value={selectedQueryId}
            onChange={(e) => setSelectedQueryId(e.target.value)}
            className="flex-1 min-w-0 rounded bg-slate-950 border border-slate-700 px-2 py-1 text-xs text-slate-100"
          >
            <option value="">検索済みクエリを選択...</option>
            {queries.map((q) => (
              <option key={q.id} value={q.id}>
                {q.keyword}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!selectedQueryId}
            onClick={() => void handleAdd()}
            className="rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 px-2.5 py-1 text-xs font-medium text-white cursor-pointer"
          >
            追加
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="text-[11px] text-slate-400 text-center py-4">
          複数パーツやシリーズ商品を追加すると、最安構成と中央値構成の合計金額を試算できます。
        </p>
      ) : (
        <>
          <div className="rounded-lg border border-emerald-800/70 bg-emerald-950/25 p-2.5 grid grid-cols-2 gap-2">
            <div>
              <div className="text-[10px] text-slate-400">最安構成 合計</div>
              <div className="text-base font-bold text-emerald-300">{fmtYen(totalMin)}</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">中央値構成 合計</div>
              <div className="text-base font-bold text-sky-300">{fmtYen(totalMedian)}</div>
            </div>
          </div>

          <div className="space-y-1.5">
            {rows.map(({ item, minJpy, medianJpy }) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900/60 px-2.5 py-2"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-100 truncate">{item.keyword}</div>
                  <div className="text-[10px] text-slate-400">
                    最安 {fmtYen(minJpy)} / 中央 {fmtYen(medianJpy)}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void updateQty(item.id, item.quantity - 1)}
                    className="w-6 h-6 rounded border border-slate-700 bg-slate-800 text-slate-200 cursor-pointer"
                  >
                    -
                  </button>
                  <span className="w-6 text-center text-slate-100">{item.quantity}</span>
                  <button
                    type="button"
                    onClick={() => void updateQty(item.id, item.quantity + 1)}
                    className="w-6 h-6 rounded border border-slate-700 bg-slate-800 text-slate-200 cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
