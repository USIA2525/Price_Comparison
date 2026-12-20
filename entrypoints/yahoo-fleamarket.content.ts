import { startPassiveCollector } from '../src/sites/content-runner';
import { yahooFleamarketAdapter } from '../src/sites/yahoo-fleamarket';

export default defineContentScript({
  matches: ['https://paypayfleamarket.yahoo.co.jp/search/*'],
  runAt: 'document_idle',
  main() {
    startPassiveCollector(yahooFleamarketAdapter);
  },
});
