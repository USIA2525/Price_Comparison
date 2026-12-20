import { startPassiveCollector } from '../src/sites/content-runner';
import { amazonAdapter } from '../src/sites/amazon';

export default defineContentScript({
  matches: ['https://www.amazon.co.jp/s*'],
  runAt: 'document_idle',
  main() {
    startPassiveCollector(amazonAdapter);
  },
});
