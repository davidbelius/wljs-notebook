import { isAbsolute } from 'node:path';

function httpsOrigin(value, name) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || value !== url.origin) {
    throw new Error(name + ' must be an HTTPS origin without a path');
  }
  return url;
}

export function hostedConfig(env) {
  if (env.WLJS_LAUNCHER_HOSTED !== '1') return null;
  if (env.WLJS_LAUNCHER_HOST !== '127.0.0.1' || env.WLJS_LAUNCHER_PORT !== '20558') {
    throw new Error('Hosted launcher requires 127.0.0.1:20558');
  }
  const selector = httpsOrigin(env.WLJS_SELECTOR_ORIGIN, 'WLJS_SELECTOR_ORIGIN');
  const notebook = httpsOrigin(env.WLJS_NOTEBOOK_ORIGIN, 'WLJS_NOTEBOOK_ORIGIN');
  if (selector.origin === notebook.origin) throw new Error('Separate origins are required');
  const paths = { wolfram: env.WLJS_WOLFRAMSCRIPT, symja: env.WLJS_SYMJASCRIPT, woxi: env.WLJS_WOXI };
  for (const path of [paths.symja, paths.woxi, env.WLJS_LAUNCHER_FOLDER, env.WLJS_LAUNCHER_DATA]) {
    if (!path || !isAbsolute(path)) throw new Error('Hosted configuration requires absolute paths');
  }
  if (paths.wolfram && !isAbsolute(paths.wolfram)) throw new Error('Invalid Wolfram executable path');
  return { selector, notebook, paths };
}
