// Opens the studio, or says in plain words why that does not work.
import { sorry } from './controls.js';

try {
  await (await import('./studio.js')).open();
} catch (e) {
  console.error(e);
  if (e.message === 'no webgpu')
    sorry(
      'This browser cannot show the studio',
      'It needs WebGPU, which draws on the graphics card. Current versions of Chrome, Edge and Safari have it: on an iPad or iPhone from version 26 of the system on, on a Mac and on Windows in any browser that is up to date.',
    );
  else sorry('The studio could not be opened', `${e.message}. ${e.advice || 'Check the connection and try again.'}`, true);
}
