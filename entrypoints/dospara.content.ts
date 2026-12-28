import { startPassiveCollector } from '../src/sites/content-runner';
import { dosparaAdapter } from '../src/sites/dospara';

export default defineContentScript({
  matches: ['https://www.dospara.co.jp/*'],
  runAt: 'document_idle',
  main() {
    startPassiveCollector(dosparaAdapter);
  },
});
