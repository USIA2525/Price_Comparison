import { startPassiveCollector } from '../src/sites/content-runner';
import { rakutenAdapter } from '../src/sites/rakuten';

export default defineContentScript({
  matches: ['https://search.rakuten.co.jp/search/mall/*'],
  runAt: 'document_idle',
  main() {
    startPassiveCollector(rakutenAdapter);
  },
});
