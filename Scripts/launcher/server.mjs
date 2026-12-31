import { createServer } from 'node:http';
import { createServer as tcpServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { engines, findExecutable, inspect, launchArgs } from './backends.mjs';

import { ready } from './readiness.mjs';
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
const instance = randomUUID();
let inventory = new Map();
let discovery;
function discoverHosted() {
  if (!discovery) {
    discovery = Promise.all(Object.keys(engines).map(async id => {
      const details = await inspect(id, '', hosted);
      if (details.error) console.warn(id + ': ' + details.error);
      inventory.set(id, details);
    })).finally(() => { discovery = undefined; });
  }
  return discovery;
}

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
  const previous = state;
  let replaced = false;
  operation = true;
  state = { ...state, phase: previous.url ? 'switching' : 'starting', error: undefined, attempt: id };
  try {
    if (hosted) await discoverHosted();
    const probe = backend => hosted ? inventory.get(backend) : inspect(backend, paths[backend]);
    const selected = await probe(host);
    const worker = evaluator === host ? selected : await probe(evaluator);
    if (id !== attempt) return;
    if (selected.error || worker.error) throw new Error(selected.error || worker.error);
    const installed = await Promise.all(Object.keys(engines).map(async backend => {
      if (backend === 'woxi' && evaluator === 'woxi') return;
      const executable = hosted ? inventory.get(backend)?.executable :
        await findExecutable(backend, paths[backend]).catch(() => undefined);
      return executable ? [backend + 'Executable', executable] : undefined;
    }));
    const evaluatorOptions = Object.fromEntries(installed.filter(Boolean));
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
      launcherPort: server.address().port, ...evaluatorOptions, ...(hosted ? { wsprefix: 'ws', ws2prefix: 'ws2',
        launcherOrigin: hosted.selector.origin } : {}) }, worker.executable);
    // A server restart can stop workers before their normal unlink handlers run.
    const mailboxes = mkdtempSync(resolve(tmpdir(), 'wljs-workers-'));
    const cleanup = () => {
      try { rmSync(mailboxes, { recursive: true, force: true }); }
      catch (error) { console.warn('Cannot remove evaluator mailboxes', error); }
    };
    const direct = host === 'wolfram' && evaluator === 'wolfram' && selected.kernel;
    let child;
    try {
      const env = { ...selected.env, WLJS_EVALUATOR_TEMP: mailboxes };
      if (direct) env.WLJS_START_OPTIONS = JSON.stringify(args.slice(2));
      child = spawn(direct || selected.executable, direct ? ['-noprompt'] : args, { cwd: root, env,
        stdio: [direct ? 'pipe' : 'ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
      if (direct) {
        // Leave stdin open. At its prompt the kernel dispatches asynchronous events.
        child.stdin.on('error', () => signalGroup({ child }, 'SIGTERM'));
        child.stdin.write('Internal`WLJSDirect = True; Get["Scripts/start.wls"];\n');
      }
    } catch (error) {
      cleanup();
      throw error;
    }
    child.once('close', cleanup);
    const run = { child, log: '', ready: false, linked: !direct };
    current = run;
    const marker = '<<<IPC>>>["runningAt",["' + loopback + '",' + options.http + ']]';
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', chunk => {
        if (hosted) process.stderr.write(chunk);
        run.log = (run.log + chunk).slice(-12000);
        run.ready ||= run.log.includes(marker);
        run.linked ||= run.log.includes('<<<IPC>>>["evaluatorReady",[true]]');
      });
    }
    child.on('error', error => { run.log += '\n' + error.message; });
    run.closed = new Promise(done => child.once('close', (code, signal) => {
      if (current === run && state.phase === 'running') {
        signalGroup(run, 'SIGKILL');
        current = undefined;
        state = { phase: 'failed', error: 'WLJS exited (' + (signal || code) + ').', log: run.log, attempt: id };
      }
      run.exited = true;
      done();
    }));
    const websocketPorts = hosted ? (evaluator === 'woxi' ? [options.ws] : [options.ws, options.ws2]) : [];
    const deadline = Date.now() + timeout;
    while (!run.exited && Date.now() < deadline && id === attempt) {
      if (run.ready && run.linked && await ready(internal, websocketPorts) && id === attempt && !run.exited) {
        state = { phase: 'running', host, evaluator, url, destination: destination(url, returnPath), attempt: id,
          ...(hosted ? { websocketPorts } : {}) };
        return;
      }
      await sleep(hosted ? 1000 : 300);
    }
    if (id === attempt) throw new Error(run.exited ? 'WLJS exited during startup.' : 'WLJS startup timed out.');
    await stop();
  } catch (error) {
    if (hosted) console.error(error);
    const log = replaced ? current?.log : '';
    if (replaced) await stop();
    if (id === attempt) state = {
      ...(!replaced && current && !current.exited && previous.url ? previous : { phase: 'failed' }),
      error: hosted ? 'WLJS backend startup failed. Check the service journal.' : error.message, log, attempt: id,
    };
  } finally {
    operation = false;
    if (id !== attempt) state = current && !current.exited && state.url ?
      { ...previous, phase: 'running', attempt } : { phase: 'stopped', attempt };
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

function destination(origin, path = '/') {
  if (typeof path !== 'string' || !/^\/(?![\/\\])/.test(path) || /[\p{Cc}\\]/u.test(path)) {
    throw new Error('Invalid notebook return path');
  }
  const target = new URL(path, origin);
  if (target.origin !== origin) throw new Error('Invalid notebook return origin');
  return target.href;
}

const assets = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/ui.js': ['ui.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/favicon.png': ['../../Assets/favicon.png', 'image/png'],
};
const server = createServer(async (request, response) => {
  const origin = hosted?.selector.origin || 'http://' + loopback + ':' + server.address().port;
  const authority = new URL(origin).host;
  if (request.headers.host !== authority) return json(response, 403, { error: 'Invalid host' });
  try {
    const requestURL = new URL(request.url, origin);
    const route = requestURL.pathname;
    if (request.method === 'GET' && Object.hasOwn(assets, route)) {
      const [file, type] = assets[route];
      let content = await readFile(new URL(file, import.meta.url));
      if (hosted && route === '/') content = content.toString('utf8').replace('<body>', '<body data-hosted="true">');
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'" });
      return response.end(content);
    }
    if (request.method === 'GET' && route === '/api/status') {
      const log = state.log || (operation || requestURL.searchParams.get('log') === '1' ? current?.log : undefined);
      const status = { ...state, busy: operation, log: hosted ? undefined : log };
      if (hosted) {
        status.instance = instance;
        status.attempt = attempt;
        status.state = state.phase === 'stopped' ? 'idle' : state.phase;
        status.available = [...inventory].filter(([, details]) => !details.error).map(([id]) => id);
      }
      if (state.url) {
        try { status.returnURL = destination(state.url, requestURL.searchParams.get('return') || '/'); }
        catch { status.returnURL = destination(state.url); }
      }
      return json(response, 200, status);
    }
    if (request.method !== 'POST' || request.headers.origin !== origin ||
        !/^application\/json(?:;.*)?$/i.test(request.headers['content-type'] || '')) return json(response, 403, { error: 'Request denied' });
    const body = await readJson(request);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Expected a JSON object');
    if (hosted && Object.hasOwn(body, 'paths')) throw new Error('Executable overrides are disabled');
    const paths = body.paths || {};
    for (const [id, path] of Object.entries(paths)) {
      if (!Object.hasOwn(engines, id) || typeof path !== 'string') throw new Error('Invalid executable paths');
    }
    if (route === '/api/discover') {
      if (hosted) await discoverHosted();
      const results = await Promise.all(Object.keys(engines).map(async id => {
        const { env, ...details } = hosted ? inventory.get(id) : await inspect(id, paths[id]);
        return [id, hosted ? {
          label: engines[id].label, available: !details.error,
          ...(details.error ? { error: 'Engine unavailable' } : {})
        } : { label: engines[id].label, ...details }];
      }));
      return json(response, 200, Object.fromEntries(results));
    }
    if (route === '/api/cancel' && operation) {
      if (hosted && (body.instance !== instance || body.attempt !== attempt)) {
        return json(response, 409, { error: 'The WLJS backend request has changed.' });
      }
      ++attempt;
      state = { ...state, phase: 'stopping' };
      return json(response, 202, { attempt });
    }
    if (route !== '/api/start') return json(response, 404, { error: 'Unknown action' });
    if (operation) return json(response, 409, { error: 'A WLJS backend change is already in progress' });
    if (hosted && (body.instance !== instance || body.attempt !== (state.attempt ?? 0))) {
      return json(response, 409, { error: 'The WLJS backend has changed. Review the current session and try again.' });
    }
    const { host, evaluator } = body;
    launchArgs(host, evaluator, {}, '');
    const returnPath = typeof body.returnPath === 'string' && /^\/(?![\/\\])[^\r\n\\]*$/.test(body.returnPath) ? body.returnPath : '/';
    if (hosted) destination(hosted.notebook.origin, body.returnPath);
    void start(host, evaluator, paths, returnPath);
    return json(response, 202, { attempt });
  } catch (error) {
    return json(response, 400, { error: error.message });
  }
});

server.listen(Number(process.env.WLJS_LAUNCHER_PORT || 20558), loopback, () => {
  console.log('WLJS backend selector at http://' + loopback + ':' + server.address().port + '/');
  if (hosted) void discoverHosted();
});
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => {
  ++attempt;
  await stop();
  process.exit(0);
});
