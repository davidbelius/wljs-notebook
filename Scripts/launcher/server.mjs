import { createServer } from 'node:http';
import { createServer as tcpServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { engines, inspect, launchArgs } from './backends.mjs';

import { hostedConfig } from './config.mjs';

const hosted = hostedConfig(process.env);
const fixedPorts = { http: 4000, ws: 4001, ws2: 4002, jtp: 4003 };
const loopback = '127.0.0.1';
const root = fileURLToPath(new URL('../../', import.meta.url));
process.chdir(root);
const folder = resolve(process.env.WLJS_LAUNCHER_FOLDER || homedir());
const data = resolve(process.env.WLJS_LAUNCHER_DATA || resolve(homedir(), '.local/state/wljs-launcher'));
const timeout = Number(process.env.WLJS_LAUNCHER_TIMEOUT || 600000);
let state = { phase: 'stopped' };
let current;
let operation = false;
let attempt = 0;

async function ports() {
  const names = ['http', 'ws', 'jtp', 'ws2'];
  const sockets = names.map(() => tcpServer());
  try {
    await Promise.all(sockets.map((socket, index) => new Promise((ready, fail) =>
      socket.once('error', fail).listen(hosted ? fixedPorts[names[index]] : 0, loopback, ready))));
    return Object.fromEntries(names.map((name, i) => [name, sockets[i].address().port]));
  } finally {
    await Promise.all(sockets.map(socket => new Promise(done => socket.close(done))));
  }
}

function signalGroup(run, signal) {
  if (!run.child.pid) return;
  try {
    if (process.platform === 'win32') run.child.kill(signal);
    else process.kill(-run.child.pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

async function stop() {
  const run = current;
  current = undefined;
  if (!run) return;
  signalGroup(run, 'SIGTERM');
  await Promise.race([run.closed, sleep(3000, undefined, { ref: false })]);
  signalGroup(run, 'SIGKILL');
  await run.closed;
}

async function start(host, evaluator, paths, returnPath) {
  const id = ++attempt;
  let replaced = false;
  operation = true;
  state = { ...state, phase: 'starting', error: undefined, attempt: id };
  try {
    const selected = await inspect(host, paths[host], hosted);
    const worker = evaluator === 'woxi' && host !== 'woxi' ? await inspect('woxi', paths.woxi, hosted) : selected;
    if (id !== attempt) return;
    if (selected.error || worker.error) throw new Error(selected.error || worker.error);
    const appData = resolve(data, host);
    await mkdir(appData, { recursive: true });
    if (id !== attempt) return;
    replaced = true;
    await stop();
    if (id !== attempt) return;
    const options = await ports();
    if (id !== attempt) return;
    const internal = 'http://' + loopback + ':' + options.http;
    const url = hosted?.notebook.origin || internal;
    const args = launchArgs(host, evaluator, { host: loopback, ...options, folder, AppData: appData,
      launcherPort: server.address().port, ...(hosted ? { wsprefix: 'ws', ws2prefix: 'ws2',
        launcherOrigin: hosted.selector.origin } : {}) }, worker.executable);
    const child = spawn(selected.executable, args, { cwd: root, env: selected.env,
      stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
    const run = { child, log: '', ready: false };
    current = run;
    const marker = '<<<IPC>>>["runningAt",["' + loopback + '",' + options.http + ']]';
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', chunk => {
        run.log = (run.log + chunk).slice(-12000);
        run.ready ||= run.log.includes(marker);
      });
    }
    child.on('error', error => { run.log += '\n' + error.message; });
    run.closed = new Promise(done => child.once('close', (code, signal) => {
      if (current === run && state.phase === 'running') {
        state = { phase: 'failed', error: 'WLJS exited (' + (signal || code) + ').', log: run.log, attempt: id };
      }
      run.exited = true;
      done();
    }));
    const deadline = Date.now() + timeout;
    while (!run.exited && Date.now() < deadline && id === attempt) {
      if (run.ready && await fetch(internal, { signal: AbortSignal.timeout(1500) }).then(r => {
        void r.body?.cancel();
        return r.ok;
      }, () => false)) {
        state = { phase: 'running', host, evaluator, url, destination: url + returnPath, attempt: id };
        return;
      }
      await sleep(300);
    }
    if (id === attempt) throw new Error(run.exited ? 'WLJS exited during startup.' : 'WLJS startup timed out.');
    await stop();
  } catch (error) {
    const log = replaced ? current?.log : '';
    if (replaced) await stop();
    if (id === attempt) state = { ...(replaced ? {} : state), phase: 'failed', error: error.message, log, attempt: id };
  } finally {
    operation = false;
    if (id !== attempt) state = current && !current.exited && state.url ?
      { ...state, phase: 'running', attempt } : { phase: 'stopped', attempt };
  }
}

function json(response, code, data) {
  response.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

async function readJson(request) {
  let text = '';
  for await (const chunk of request) {
    text += chunk;
    if (text.length > 16384) throw new Error('Request too large');
  }
  return JSON.parse(text);
}

const assets = { '/': ['index.html', 'text/html'], '/ui.js': ['ui.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
const server = createServer(async (request, response) => {
  const authority = loopback + ':' + server.address().port;
  if (request.headers.host !== authority) return json(response, 403, { error: 'Invalid host' });
  const requestURL = new URL(request.url, 'http://' + authority);
  const route = requestURL.pathname;
  try {
    if (request.method === 'GET' && Object.hasOwn(assets, route)) {
      const [file, type] = assets[route];
      const content = await readFile(new URL(file, import.meta.url));
      response.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'" });
      return response.end(content);
    }
    if (request.method === 'GET' && route === '/api/status') {
      const log = state.log || (operation || requestURL.searchParams.get('log') === '1' ? current?.log : undefined);
      return json(response, 200, { ...state, busy: operation, log });
    }
    if (request.method !== 'POST' || request.headers.origin !== 'http://' + authority ||
        request.headers['content-type'] !== 'application/json') return json(response, 403, { error: 'Request denied' });
    const body = await readJson(request);
    const paths = body.paths || {};
    for (const [id, path] of Object.entries(paths)) {
      if (!Object.hasOwn(engines, id) || typeof path !== 'string') throw new Error('Invalid executable paths');
    }
    if (route === '/api/discover') {
      const results = await Promise.all(Object.keys(engines).map(async id => {
        const { env, ...details } = await inspect(id, paths[id], hosted);
        return [id, { label: engines[id].label, ...details }];
      }));
      return json(response, 200, Object.fromEntries(results));
    }
    if (route === '/api/cancel' && operation) {
      ++attempt;
      state = { ...state, phase: 'stopping' };
      return json(response, 202, { attempt });
    }
    if (route !== '/api/start') return json(response, 404, { error: 'Unknown action' });
    if (operation) return json(response, 409, { error: 'A backend change is already in progress' });
    const { host, evaluator } = body;
    launchArgs(host, evaluator, {}, '');
    const returnPath = typeof body.returnPath === 'string' && /^\/(?![\/\\])[^\r\n\\]*$/.test(body.returnPath) ? body.returnPath : '/';
    void start(host, evaluator, paths, returnPath);
    return json(response, 202, { attempt });
  } catch (error) {
    return json(response, 400, { error: error.message });
  }
});

server.listen(Number(process.env.WLJS_LAUNCHER_PORT || 20558), loopback, () =>
  console.log('WLJS backend selector at http://' + loopback + ':' + server.address().port + '/'));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => {
  ++attempt;
  await stop();
  process.exit(0);
});
