import { startPassiveCollector } from '../src/sites/content-runner';
import { pcKoubouAdapter } from '../src/sites/pc-koubou';

export default defineContentScript({
  matches: ['https://www.pc-koubou.jp/*'],
  runAt: 'document_idle',
  main() {
    startPassiveCollector(pcKoubouAdapter);
  },
});
