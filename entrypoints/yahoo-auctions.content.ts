import { startPassiveCollector } from '../src/sites/content-runner';
import { yahooAuctionsAdapter } from '../src/sites/yahoo-auctions';

export default defineContentScript({
  matches: [
    'https://auctions.yahoo.co.jp/search/search*',
    'https://auctions.yahoo.co.jp/closedsearch/closedsearch*',
  ],
  runAt: 'document_idle',
  main() {
    startPassiveCollector(yahooAuctionsAdapter);
  },
});
