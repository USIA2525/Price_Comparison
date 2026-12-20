export interface YahooClParams {
  map: Map<string, string>;
  get(key: string): string | null;
  getInt(key: string): number | null;
}

export function parseYahooClParams(raw: string | null | undefined): YahooClParams {
  const map = new Map<string, string>();
  if (raw) {
    for (const token of raw.split(';')) {
      const trimmed = token.trim();
      if (!trimmed) continue;
      const colonIdx = trimmed.indexOf(':');
      const eqIdx = trimmed.indexOf('=');
      let sepIdx = -1;
      if (colonIdx !== -1 && eqIdx !== -1) {
        sepIdx = Math.min(colonIdx, eqIdx);
      } else {
        sepIdx = Math.max(colonIdx, eqIdx);
      }
      if (sepIdx <= 0) continue;
      const key = trimmed.slice(0, sepIdx).trim();
      const val = trimmed.slice(sepIdx + 1).trim();
      if (key) {
        map.set(key, val);
      }
    }
  }

  return {
    map,
    get(key: string): string | null {
      const v = map.get(key);
      return v !== undefined && v !== '' ? v : null;
    },
    getInt(key: string): number | null {
      const v = map.get(key);
      if (!v || !/^\d+$/.test(v)) return null;
      return Number(v);
    },
  };
}
