import { startPassiveCollector } from '../src/sites/content-runner';
import { yahooShoppingAdapter } from '../src/sites/yahoo-shopping';

export default defineContentScript({
  matches: ['https://shopping.yahoo.co.jp/search*'],
  runAt: 'document_idle',
  main() {
    startPassiveCollector(yahooShoppingAdapter);
  },
});
