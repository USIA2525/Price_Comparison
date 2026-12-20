import type { ExtensionMessage } from '../core/types';
import type { SiteAdapter } from './adapter';

export function startPassiveCollector(adapter: SiteAdapter): void {
  let debounceTimer: number | undefined;
  let lastSignature = '';
  const startedAt = Date.now();

  const runExtraction = () => {
    const currentUrl = new URL(window.location.href);
    const match = adapter.matchesUrl(currentUrl);
    if (!match.matched || !match.mode) return;

    const status = adapter.detectPageStatus(document);
    const timedOut = Date.now() - startedAt > 15_000;
    if (status === 'loading' && !timedOut) return;

    const parseResult =
      status === 'ready' || timedOut
        ? adapter.extractItems(document, currentUrl)
        : { items: [], detectedTotalCount: 0, skippedAdCount: 0, warnings: [] };

    const sig = `${status}:${currentUrl.href}:${parseResult.items.length}:${parseResult.items[0]?.siteItemId ?? ''}`;
    if (sig === lastSignature) return;
    lastSignature = sig;

    const msg: ExtensionMessage = {
      type: 'PAGE_PARSED',
      site: adapter.site,
      mode: match.mode,
      pageUrl: currentUrl.href,
      pageStatus: status === 'loading' && timedOut ? 'ready' : status,
      parseResult,
      parserVersion: adapter.parserVersion,
    };

    browser.runtime.sendMessage(msg).catch(() => {});
  };

  const schedule = () => {
    if (debounceTimer !== undefined) window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(runExtraction, 600);
  };

  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener('scroll', schedule, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') schedule();
  });

  const pollId = window.setInterval(() => {
    runExtraction();
    if (Date.now() - startedAt > 20_000) {
      window.clearInterval(pollId);
    }
  }, 2000);

  schedule();
}
