import { startPassiveCollector } from '../src/sites/content-runner';
import { lashinbangAdapter } from '../src/sites/lashinbang';

export default defineContentScript({
  matches: ['https://shop.lashinbang.com/products/list*'],
  runAt: 'document_idle',
  main() {
    startPassiveCollector(lashinbangAdapter);
  },
});
