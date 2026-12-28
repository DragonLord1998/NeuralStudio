// Opens the studio, or says in plain words why that does not work.
import { sorry } from './controls.js';
import { module } from './files.js';

const NONE = 'This browser cannot show the studio';
// asked before anything else is loaded
if (!navigator.gpu)
  sorry(
    NONE,
    'It has no WebGPU, which the studio draws with: Chrome and Edge have it on computers and Android, Safari on a Mac from version 26 on, Firefox on Windows, and on an iPad or iPhone every browser from system version 26 on.',
  );
else if (!(await navigator.gpu.requestAdapter().catch(() => null)))
  sorry(NONE, 'It has WebGPU, but gets no graphics card for it. Switch on graphics acceleration in its settings, or try another browser.', true);
else
  try {
    await (await module(new URL('./studio.js', import.meta.url).href)).open();
  } catch (e) {
    console.error(e);
    sorry('The studio could not be opened', `${e.message}. ${e.advice || 'Check the connection and try again.'}`, true);
  }
