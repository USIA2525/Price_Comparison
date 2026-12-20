import {
  DEFAULT_EXCLUDE_KEYWORDS,
  type ItemFlag,
  PC_BUNDLE_EXCLUDE_KEYWORDS,
  type SearchQuery,
} from './types';

const VARIANT_SUFFIXES = ['ti', 'super', 'pro', 'max', 'mini', 'xt', 'xtx'];

const ACCESSORY_EXCLUDE_KEYWORDS = [
  '交換ファン',
  '冷却ファン',
  'ファン交換',
  'gpuファン',
  '水冷ブロック',
  'ウォーターブロック',
  'バックプレート',
  'ヒートシンク',
  'ブラケット',
  'ライザーケーブル',
];

export function normalizeText(input: string): string {
  return input.normalize('NFKC').toLowerCase();
}

export function compactText(input: string): string {
  return normalizeText(input).replace(/[\s\-_/]+/g, '');
}

export function parseExcludeInput(input: string): string[] {
  return input
    .split(/[\s,、]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function evaluateFilterFlags(
  title: string,
  query: Pick<
    SearchQuery,
    'keyword' | 'excludeKeywords' | 'strictModelMatch' | 'excludePcBundle'
  >,
): ItemFlag[] {
  const flags: ItemFlag[] = [];
  const normTitle = normalizeText(title);
  const compactTitle = compactText(title);
  const compactQuery = compactText(query.keyword);

  const excludeList = [
    ...DEFAULT_EXCLUDE_KEYWORDS,
    ...ACCESSORY_EXCLUDE_KEYWORDS,
    ...query.excludeKeywords,
    ...(query.excludePcBundle ? PC_BUNDLE_EXCLUDE_KEYWORDS : []),
  ]
    .map((w) => normalizeText(w).trim())
    .filter(Boolean);

  if (
    excludeList.some(
      (word) =>
        normTitle.includes(word) || compactTitle.includes(compactText(word)),
    )
  ) {
    flags.push('excluded_by_rule');
  }

  if (query.strictModelMatch && compactQuery.length > 0) {
    const queryModelNums = compactQuery.match(/\d{3,5}/g) ?? [];
    for (const num of queryModelNums) {
      if (!compactTitle.includes(num)) {
        flags.push('model_mismatch');
        break;
      }
      for (const suffix of VARIANT_SUFFIXES) {
        const queryHasSuffix = compactQuery.includes(`${num}${suffix}`);
        if (!queryHasSuffix) {
          const pattern = new RegExp(`${num}[\\s\\-_]*${suffix}(?![a-z])`);
          if (pattern.test(normTitle)) {
            flags.push('variant_mismatch');
            break;
          }
        }
      }
    }
  }

  return Array.from(new Set(flags));
}

export function isItemExcluded(flags: ItemFlag[]): boolean {
  return (
    flags.includes('sponsored') ||
    flags.includes('deduped_cross_list') ||
    flags.includes('excluded_by_rule') ||
    flags.includes('model_mismatch') ||
    flags.includes('variant_mismatch') ||
    flags.includes('excluded_by_llm')
  );
}
