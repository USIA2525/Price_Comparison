import React, { useEffect, useState } from 'react';
import {
  classifyExcludedPksWithLocalLlm,
  DEFAULT_LLM_CONFIG,
  hasLocalhostPermission,
  type LlmConfig,
  requestLocalhostPermission,
} from '../core/llm-client';
import {
  type NormalizedItem,
  SITE_LABELS,
  type SiteKey,
} from '../core/types';
import { db } from '../storage/db';
import {
  clearSiteBlocked,
  getBlockedSitesToday,
  getLlmConfig,
  saveLlmConfig,
} from '../storage/settings';

interface Props {
  keyword: string;
  activeItems: NormalizedItem[];
  onItemsUpdated: () => Promise<void>;
  onAllDataCleared: () => void;
}

export function SettingsPanel({
  keyword,
  activeItems,
  onItemsUpdated,
  onAllDataCleared,
}: Props) {
  const [llmConfig, setLlmConfig] = useState<LlmConfig>(DEFAULT_LLM_CONFIG);
  const [hasPerm, setHasPerm] = useState(false);
  const [blockedSites, setBlockedSites] = useState<Partial<Record<SiteKey, string>>>({});
  const [llmRunning, setLlmRunning] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      getLlmConfig(),
      hasLocalhostPermission(),
      getBlockedSitesToday(),
    ])
      .then(([cfg, perm, blocked]) => {
        setLlmConfig(cfg);
        setHasPerm(perm);
        setBlockedSites(blocked);
      })
      .catch(() => {});
  }, []);

  const handleToggleLlm = async (checked: boolean) => {
    setStatusMsg(null);
    if (checked) {
      const granted = await requestLocalhostPermission();
      setHasPerm(granted);
      if (!granted) {
        setStatusMsg('localhost へのアクセス権限が許可されませんでした。');
        return;
      }
    }
    const next = { ...llmConfig, enabled: checked };
    setLlmConfig(next);
    await saveLlmConfig(next);
    setStatusMsg(checked ? 'ローカル LLM 連携を有効化しました。' : 'ローカル LLM 連携を無効化しました。');
  };

  const handleSaveEndpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveLlmConfig(llmConfig);
    setStatusMsg('LLM 設定を保存しました。');
  };

  const handleRunLlm = async () => {
    if (!llmConfig.enabled) {
      setStatusMsg('先にローカル LLM 連携を有効化してください。');
      return;
    }
    if (activeItems.length === 0) {
      setStatusMsg('判定対象の候補がありません。');
      return;
    }
    setLlmRunning(true);
    setStatusMsg(null);
    try {
      const excludedPks = await classifyExcludedPksWithLocalLlm(
        keyword,
        activeItems,
        llmConfig,
      );
      if (excludedPks.size > 0) {
        const updated = activeItems
          .filter((item) => excludedPks.has(item.pk))
          .map((item) => ({
            ...item,
            flags: Array.from(new Set([...item.flags, 'excluded_by_llm' as const])),
          }));
        await db.session_items.bulkPut(updated);
        await onItemsUpdated();
      }
      setStatusMsg(`ローカル LLM 判定完了: ${excludedPks.size} 件をノイズ除外しました。`);
    } catch (err) {
      setStatusMsg(`LLM 接続エラー: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLlmRunning(false);
    }
  };

  const handleUnblockSite = async (site: SiteKey) => {
    await clearSiteBlocked(site);
    setBlockedSites(await getBlockedSitesToday());
    setStatusMsg(`${SITE_LABELS[site]} の当日停止を解除しました。`);
  };

  const handleClearAllData = async () => {
    const ok = window.confirm(
      '端末内の検索履歴・候補一覧・相場スナップショットをすべて削除します。よろしいですか？',
    );
    if (!ok) return;
    await Promise.all([
      db.search_queries.clear(),
      db.search_sessions.clear(),
      db.session_items.clear(),
      db.price_snapshots.clear(),
    ]);
    onAllDataCleared();
    setStatusMsg('ローカルデータをすべて消去しました。');
  };

  const blockedKeys = Object.keys(blockedSites) as SiteKey[];

  return (
    <section className="rounded-lg border border-slate-700 bg-slate-900 p-3 space-y-3 text-xs">
      <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
        <h2 className="font-semibold text-slate-100">設定・データ管理</h2>
        <span className="text-[10px] text-slate-400">
          localhost権限: {hasPerm ? '許可済み' : '未許可'}
        </span>
      </div>

      <form onSubmit={handleSaveEndpoint} className="space-y-2">
        <label className="inline-flex items-center gap-1.5 text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={llmConfig.enabled}
            onChange={(e) => handleToggleLlm(e.target.checked)}
          />
          ローカル LLM 意味判定を有効化（オプトイン）
        </label>

        <div className="space-y-1.5">
          <input
            type="text"
            value={llmConfig.endpoint}
            onChange={(e) =>
              setLlmConfig((prev) => ({ ...prev, endpoint: e.target.value }))
            }
            placeholder="http://localhost:11434/v1/chat/completions"
            className="w-full rounded bg-slate-950 border border-slate-700 px-2 py-1 text-slate-100"
          />
          <div className="flex gap-1.5">
            <input
              type="text"
              value={llmConfig.model}
              onChange={(e) =>
                setLlmConfig((prev) => ({ ...prev, model: e.target.value }))
              }
              placeholder="モデル名 (例: qwen2.5:7b)"
              className="flex-1 rounded bg-slate-950 border border-slate-700 px-2 py-1 text-slate-100"
            />
            <button
              type="submit"
              className="rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-slate-200 cursor-pointer"
            >
              保存
            </button>
          </div>
        </div>

        <button
          type="button"
          disabled={!llmConfig.enabled || llmRunning}
          onClick={handleRunLlm}
          className="w-full rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 py-1.5 font-medium text-white cursor-pointer"
        >
          {llmRunning
            ? 'ローカル LLM で判定中...'
            : `今の表示候補 (${Math.min(activeItems.length, 30)}件) をローカル LLM で判定`}
        </button>
      </form>

      {blockedKeys.length > 0 && (
        <div className="space-y-1 border-t border-slate-800 pt-2">
          <div className="text-[11px] text-amber-300 font-medium">当日停止中のサイト</div>
          <div className="flex flex-wrap gap-1.5">
            {blockedKeys.map((site) => (
              <button
                key={site}
                type="button"
                onClick={() => handleUnblockSite(site)}
                className="rounded border border-amber-500/50 bg-amber-950/40 px-2 py-0.5 text-[11px] text-amber-200 hover:bg-amber-900/50 cursor-pointer"
              >
                {SITE_LABELS[site]} の停止を解除
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="border-t border-slate-800 pt-2 flex items-center justify-between">
        <span className="text-[11px] text-slate-400">
          履歴・相場ログはすべて端末内のみに保存されています。
        </span>
        <button
          type="button"
          onClick={handleClearAllData}
          className="shrink-0 rounded border border-rose-700/70 bg-rose-950/50 hover:bg-rose-900/70 px-2.5 py-1 text-[11px] text-rose-200 cursor-pointer"
        >
          ローカルデータを消去
        </button>
      </div>

      {statusMsg && (
        <div className="rounded bg-slate-950 border border-slate-800 px-2 py-1 text-[11px] text-slate-300">
          {statusMsg}
        </div>
      )}
    </section>
  );
}
