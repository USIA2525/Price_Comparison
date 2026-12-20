import type { NormalizedItem } from './types';

export interface LlmConfig {
  enabled: boolean;
  endpoint: string;
  model: string;
}

export const DEFAULT_LLM_CONFIG: LlmConfig = {
  enabled: false,
  endpoint: 'http://localhost:11434/v1/chat/completions',
  model: 'qwen2.5:7b',
};

const LOCALHOST_ORIGINS = ['http://localhost/*', 'http://127.0.0.1/*'];

export async function requestLocalhostPermission(): Promise<boolean> {
  try {
    return await browser.permissions.request({ origins: LOCALHOST_ORIGINS });
  } catch {
    return false;
  }
}

export async function hasLocalhostPermission(): Promise<boolean> {
  try {
    return await browser.permissions.contains({ origins: LOCALHOST_ORIGINS });
  } catch {
    return false;
  }
}

export async function classifyExcludedPksWithLocalLlm(
  keyword: string,
  items: NormalizedItem[],
  config: LlmConfig,
): Promise<Set<string>> {
  const excluded = new Set<string>();
  if (!config.enabled || items.length === 0) return excluded;

  const target = items.slice(0, 30);
  const lines = target.map((item, idx) => `${idx}: ${item.title}`).join('\n');
  const prompt = [
    `検索キーワード: "${keyword}"`,
    '以下の出品タイトルのうち、検索対象の商品本体ではないもの（ジャンク、故障、空箱、交換ファン・冷却パーツ、アクセサリ、別型番、PC本体丸ごと等）の番号だけをJSON配列で返してください。',
    '出力形式は必ず {"exclude": [0, 3]} のJSONのみにしてください。',
    '',
    lines,
  ].join('\n');

  const res = await fetch(config.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: config.model,
      temperature: 0,
      messages: [
        { role: 'system', content: 'JSONのみを返す厳格な商品判定器です。' },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`LLM endpoint returned ${res.status}`);
  }
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = json.choices?.[0]?.message?.content ?? '';
  const match = content.match(/\{[\s\S]*\}/);
  if (!match) return excluded;

  const parsed = JSON.parse(match[0]) as { exclude?: unknown };
  if (Array.isArray(parsed.exclude)) {
    for (const n of parsed.exclude) {
      if (typeof n === 'number' && n >= 0 && n < target.length) {
        excluded.add(target[n].pk);
      }
    }
  }
  return excluded;
}
