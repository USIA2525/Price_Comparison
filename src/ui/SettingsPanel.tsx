import React, { useEffect, useRef, useState } from 'react';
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
  type UserPreferences,
} from '../core/types';
import { db, exportAllDataJson, importAllDataJson } from '../storage/db';
import {
  clearSiteBlocked,
  DEFAULT_USER_PREFERENCES,
  getBlockedSitesToday,
  getLlmConfig,
  getUserPreferences,
  saveLlmConfig,
  saveUserPreferences,
} from '../storage/settings';

interface Props {
  keyword: string;
  activeItems: NormalizedItem[];
  onItemsUpdated: () => Promise<void>;
  onAllDataCleared: () => void;
  onPreferencesChanged?: (prefs: UserPreferences) => void;
}

const POINT_SITES: SiteKey[] = ['rakuten', 'yahoo_shopping', 'amazon', 'mercari', 'surugaya'];

export function SettingsPanel({
  keyword,
  activeItems,
  onItemsUpdated,
  onAllDataCleared,
  onPreferencesChanged,
}: Props) {
  const [llmConfig, setLlmConfig] = useState<LlmConfig>(DEFAULT_LLM_CONFIG);
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_USER_PREFERENCES);
  const [hasPerm, setHasPerm] = useState(false);
  const [blockedSites, setBlockedSites] = useState<Partial<Record<SiteKey, string>>>({});
  const [llmRunning, setLlmRunning] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    Promise.all([
      getLlmConfig(),
      hasLocalhostPermission(),
      getBlockedSitesToday(),
      getUserPreferences(),
    ])
      .then(([cfg, perm, blocked, loadedPrefs]) => {
        setLlmConfig(cfg);
        setHasPerm(perm);
        setBlockedSites(blocked);
        setPrefs(loadedPrefs);
      })
      .catch(() => {});
  }, []);

  const updatePrefs = async (next: UserPreferences) => {
    setPrefs(next);
    await saveUserPreferences(next);
    onPreferencesChanged?.(next);
  };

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

  const handleSaveLlm = async () => {
    await saveLlmConfig(llmConfig);
    setStatusMsg('LLM 設定を保存しました。');
  };

  const handleRunLlm = async () => {
    if (!llmConfig.enabled) {
      setStatusMsg('先にローカル LLM 連携を有効化してください。');
      return;
    }
    if (activeItems.length === 0) {
      setStatusMsg('判定対象の商品がありません。');
      return;
    }
    setLlmRunning(true);
    setStatusMsg('ローカル LLM でノイズ判定中...');
    try {
      const excludedPks = await classifyExcludedPksWithLocalLlm(keyword, activeItems, llmConfig);
      if (excludedPks.size > 0) {
        for (const pk of excludedPks) {
          const item = await db.session_items.get(pk);
          if (item && !item.flags.includes('excluded_by_llm')) {
            await db.session_items.update(pk, { flags: [...item.flags, 'excluded_by_llm'] });
          }
        }
        await onItemsUpdated();
      }
      setStatusMsg(`ローカル LLM 判定完了: ${excludedPks.size} 件をノイズとして除外しました。`);
    } catch (err) {
      setStatusMsg(`ローカル LLM エラー: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLlmRunning(false);
    }
  };

  const handleClearBlocked = async (site: SiteKey) => {
    await clearSiteBlocked(site);
    setBlockedSites(await getBlockedSitesToday());
    setStatusMsg(`${SITE_LABELS[site]} のブロック停止を解除しました。`);
  };

  const handleExportJson = async () => {
    const json = await exportAllDataJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `price-compare-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    setStatusMsg('履歴・スナップショットの JSON バックアップを出力しました。');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await importAllDataJson(await file.text());
      await onItemsUpdated();
      setStatusMsg(`JSON 復元完了: クエリ ${res.queries}件 / スナップショット ${res.snapshots}件 / バスケット ${res.baskets}件`);
    } catch (err) {
      setStatusMsg(`JSON 復元エラー: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      e.target.value = '';
    }
  };

  const handleClearAll = async () => {
    if (!window.confirm('保存された検索履歴・スナップショット・バスケットをすべて削除しますか？')) return;
    await Promise.all([
      db.search_queries.clear(),
      db.search_sessions.clear(),
      db.session_items.clear(),
      db.price_snapshots.clear(),
      db.basket_items.clear(),
    ]);
    onAllDataCleared();
    setStatusMsg('ローカルデータをすべて消去しました。');
  };

  return (
    <section className="rounded-lg border border-slate-700 bg-slate-900/80 p-3 space-y-3 text-xs">
      <h2 className="font-semibold text-slate-100">設定・データ管理</h2>

      <div className="space-y-2 border-b border-slate-800 pb-3">
        <div className="font-medium text-slate-200">実質価格（ポイント還元率 %）＆タブ動作</div>
        <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={prefs.useEffectivePrice}
            onChange={(e) => void updatePrefs({ ...prefs, useEffectivePrice: e.target.checked })}
          />
          ポイント還元を差し引いた「実質価格」で比較・表示する
        </label>
        <div className="grid grid-cols-2 gap-1.5">
          {POINT_SITES.map((site) => (
            <label key={site} className="flex items-center justify-between gap-1 bg-slate-950/60 border border-slate-800 rounded px-2 py-1">
              <span className="text-[11px] text-slate-300 truncate">{SITE_LABELS[site]}</span>
              <input
                type="number"
                min={0}
                max={50}
                step={0.5}
                value={prefs.pointRates[site] ?? 0}
                onChange={(e) =>
                  void updatePrefs({
                    ...prefs,
                    pointRates: { ...prefs.pointRates, [site]: Number(e.target.value) || 0 },
                  })
                }
                className="w-12 rounded bg-slate-900 border border-slate-700 px-1 py-0.5 text-right text-[11px] text-slate-100"
              />
            </label>
          ))}
        </div>
        <label className="flex items-center gap-2 text-slate-300 cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={prefs.autoCloseSearchTabs}
            onChange={(e) => void updatePrefs({ ...prefs, autoCloseSearchTabs: e.target.checked })}
          />
          検索ページの解析完了後に自動でタブを閉じる
        </label>
        <div className="grid grid-cols-2 gap-2 pt-1">
          <label className="text-[11px] text-slate-400">
            想定売却手数料 (%)
            <input
              type="number"
              min={0}
              max={30}
              value={prefs.resaleFeePct}
              onChange={(e) => void updatePrefs({ ...prefs, resaleFeePct: Number(e.target.value) || 0 })}
              className="mt-0.5 w-full rounded bg-slate-950 border border-slate-700 px-2 py-1 text-slate-100"
            />
          </label>
          <label className="text-[11px] text-slate-400">
            想定売却送料 (円)
            <input
              type="number"
              min={0}
              step={50}
              value={prefs.resaleShippingJpy}
              onChange={(e) => void updatePrefs({ ...prefs, resaleShippingJpy: Number(e.target.value) || 0 })}
              className="mt-0.5 w-full rounded bg-slate-950 border border-slate-700 px-2 py-1 text-slate-100"
            />
          </label>
        </div>
      </div>

      <div className="space-y-2 border-b border-slate-800 pb-3">
        <div className="font-medium text-slate-200">バックアップ・復元（JSON）</div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleExportJson()}
            className="rounded border border-sky-700 bg-sky-950/60 hover:bg-sky-900/60 px-2.5 py-1 text-[11px] text-sky-200 cursor-pointer"
          >
            JSON 出力
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-[11px] text-slate-200 cursor-pointer"
          >
            JSON 復元
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={(e) => void handleImportJson(e)}
            className="hidden"
          />
        </div>
      </div>

      <div className="space-y-2 border-b border-slate-800 pb-3">
        <label className="flex items-center gap-2 text-slate-200 font-medium cursor-pointer">
          <input
            type="checkbox"
            checked={llmConfig.enabled}
            onChange={(e) => void handleToggleLlm(e.target.checked)}
          />
          ローカル LLM ノイズ判定（任意オプトイン / localhost のみ）
        </label>
        <p className="text-[11px] text-slate-400">
          権限状態: {hasPerm ? '許可済み' : '未許可'}
        </p>
        <div className="space-y-1.5">
          <input
            type="text"
            value={llmConfig.endpoint}
            onChange={(e) => setLlmConfig({ ...llmConfig, endpoint: e.target.value })}
            placeholder="OpenAI互換エンドポイント"
            className="w-full rounded bg-slate-950 border border-slate-700 px-2 py-1 text-slate-100"
          />
          <input
            type="text"
            value={llmConfig.model}
            onChange={(e) => setLlmConfig({ ...llmConfig, model: e.target.value })}
            placeholder="モデル名"
            className="w-full rounded bg-slate-950 border border-slate-700 px-2 py-1 text-slate-100"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleSaveLlm()}
              className="rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-[11px] text-slate-200 cursor-pointer"
            >
              LLM設定保存
            </button>
            <button
              type="button"
              disabled={llmRunning}
              onClick={() => void handleRunLlm()}
              className="rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 px-2.5 py-1 text-[11px] text-white cursor-pointer"
            >
              {llmRunning ? '判定中...' : '表示中アイテムをLLM判定'}
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        {Object.keys(blockedSites).length > 0 && (
          <div className="space-y-1">
            <div className="font-medium text-amber-300">本日のブロック自動停止中</div>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(blockedSites) as SiteKey[]).map((site) => (
                <button
                  key={site}
                  type="button"
                  onClick={() => void handleClearBlocked(site)}
                  className="rounded border border-amber-700 bg-amber-950/60 px-2 py-0.5 text-[11px] text-amber-200 cursor-pointer"
                >
                  {SITE_LABELS[site]} を解除
                </button>
              ))}
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => void handleClearAll()}
          className="rounded border border-rose-800 bg-rose-950/60 hover:bg-rose-900/60 px-2.5 py-1 text-[11px] text-rose-200 cursor-pointer"
        >
          ローカルデータをすべて消去
        </button>
      </div>

      {statusMsg && <p className="text-[11px] text-sky-300">{statusMsg}</p>}
    </section>
  );
}
