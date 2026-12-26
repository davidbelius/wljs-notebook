// @ts-check
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const address = '127.0.0.1';

// Reserve distinct loopback ports together, then release them for WLJS.
async function ports() {
  const listeners = ['http', 'ws', 'jtp', 'ws2'].map(name => ({
    name, server: net.createServer(),
  }));
  try {
    return Object.fromEntries(await Promise.all(listeners.map(async ({ name, server }) => {
      server.listen(0, address);
      await once(server, 'listening');
      const bound = server.address();
      if (!bound || typeof bound === 'string') throw new Error('Expected a TCP port');
      return [name, String(bound.port)];
    })));
  } finally {
    await Promise.all(listeners.map(({ server }) => new Promise(resolve =>
      server.close(() => resolve(undefined)))));
  }
}

/** @param {string} executable */
export async function startWoxi(executable) {
  const binary = await fs.realpath(executable);
  const options = await ports();
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'wljs-woxi-server-'));
  const documents = path.join(home, 'Documents');
  const empty = path.join(home, 'empty');
  await fs.mkdir(documents);
  await fs.mkdir(empty);
  // Start outside the checkout with a relative executable. WLJS changes
  // directories before starting the worker for the first input cell.
  const script = path.resolve(__dirname, '../../Scripts/start.wls');
  const child = spawn(path.relative(home, binary), [
    'run', script, 'host', address, 'folder', documents,
    'AppData', home, ...Object.entries(options).flat(),
  ], {
    cwd: home,
    env: { ...process.env, HOME: home, PATH: empty, TMPDIR: home, TEMP: home, TMP: home },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const closed = new Promise(resolve => child.once('close', resolve));
  const close = async () => {
    child.kill();
    const force = setTimeout(() => child.kill('SIGKILL'), 5000);
    await closed;
    clearTimeout(force);
    await fs.rm(home, { recursive: true, force: true });
  };
  let log = '';
  try {
    // The sockets open before the routes are installed. A TCP connection
    // can succeed while the notebook URL still returns 404.
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('WLJS startup timed out')), 1200000);
      const marker = '<<<IPC>>>["runningAt",["' + address + '",' + options.http + ']]';
      child.once('error', reject);
      child.once('close', code => {
        clearTimeout(timeout);
        reject(new Error('Woxi exited during startup (' + code + ')'));
      });
      const capture = (/** @type {string} */ text) => {
        log = (log + text).slice(-8192);
        if (log.includes(marker)) {
          clearTimeout(timeout);
          resolve(undefined);
        }
      };
      child.stdout.setEncoding('utf8').on('data', capture);
      child.stderr.setEncoding('utf8').on('data', capture);
    });
    return { url: 'http://' + address + ':' + options.http, documents, close };
  } catch (error) {
    await close();
    throw new Error(String(error) + '\n' + log);
  }
}
