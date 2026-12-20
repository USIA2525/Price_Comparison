import { DEFAULT_LLM_CONFIG, type LlmConfig } from '../core/llm-client';
import type { SiteKey } from '../core/types';

const BLOCKED_KEY = 'blocked_sites_by_date';
const LLM_KEY = 'local_llm_config';

function todayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function getBlockedSitesToday(): Promise<Partial<Record<SiteKey, string>>> {
  const res = await browser.storage.local.get(BLOCKED_KEY);
  const raw = (res[BLOCKED_KEY] as Partial<Record<SiteKey, string>>) ?? {};
  const today = todayKey();
  const active: Partial<Record<SiteKey, string>> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === today) {
      active[k as SiteKey] = v;
    }
  }
  return active;
}

export async function markSiteBlockedToday(site: SiteKey): Promise<void> {
  const current = await getBlockedSitesToday();
  current[site] = todayKey();
  await browser.storage.local.set({ [BLOCKED_KEY]: current });
}

export async function clearSiteBlocked(site: SiteKey): Promise<void> {
  const current = await getBlockedSitesToday();
  delete current[site];
  await browser.storage.local.set({ [BLOCKED_KEY]: current });
}

export async function getLlmConfig(): Promise<LlmConfig> {
  const res = await browser.storage.local.get(LLM_KEY);
  const raw = res[LLM_KEY] as Partial<LlmConfig> | undefined;
  return { ...DEFAULT_LLM_CONFIG, ...(raw ?? {}) };
}

export async function saveLlmConfig(config: LlmConfig): Promise<void> {
  await browser.storage.local.set({ [LLM_KEY]: config });
}
