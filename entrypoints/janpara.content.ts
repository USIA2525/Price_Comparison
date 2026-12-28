import { startPassiveCollector } from '../src/sites/content-runner';
import { janparaAdapter } from '../src/sites/janpara';

export default defineContentScript({
  matches: ['https://www.janpara.co.jp/*'],
  runAt: 'document_idle',
  main() {
    startPassiveCollector(janparaAdapter);
  },
});
