import { startPassiveCollector } from '../src/sites/content-runner';
import { melonbooksAdapter } from '../src/sites/melonbooks';

export default defineContentScript({
  matches: ['https://www.melonbooks.co.jp/*'],
  runAt: 'document_idle',
  main() {
    startPassiveCollector(melonbooksAdapter);
  },
});
