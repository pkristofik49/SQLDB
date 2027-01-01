import { demoMode } from '../demo/mode';
import { listenForInstall } from './install';
if (demoMode) {
  import('../demo/init');
} else {
  listenForInstall();
  import('./main');
}
