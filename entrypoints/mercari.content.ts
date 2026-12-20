import { startPassiveCollector } from '../src/sites/content-runner';
import { mercariAdapter } from '../src/sites/mercari';

export default defineContentScript({
  matches: ['https://jp.mercari.com/search*'],
  runAt: 'document_idle',
  main() {
    startPassiveCollector(mercariAdapter);
  },
});
