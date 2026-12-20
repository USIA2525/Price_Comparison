import { startPassiveCollector } from '../src/sites/content-runner';
import { surugayaAdapter } from '../src/sites/surugaya';

export default defineContentScript({
  matches: ['https://www.suruga-ya.jp/search*'],
  runAt: 'document_idle',
  main() {
    startPassiveCollector(surugayaAdapter);
  },
});
