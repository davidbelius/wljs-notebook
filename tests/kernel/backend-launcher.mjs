import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, readFile, realpath, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchArgs } from '../../Scripts/launcher/backends.mjs';

// Set this to a directory containing the matched base, A, AB and ABC release executables.
const woxiMatrix = process.env.WLJS_WOXI_EVENT_LOOP_BINARIES;
for (const [build, expectedMode] of [['base', 'polling'], ['A', 'polling'], ['AB', 'polling'], ['ABC', 'socket waits']]) {
  test('selects the Woxi event loop for ' + build, {
    skip: !woxiMatrix || process.platform !== 'linux', timeout: 200000,
  }, async () => {
    const binary = await realpath(join(woxiMatrix, build));
    const dir = await mkdtemp(join(tmpdir(), 'wljs-woxi-event-loop-'));
    const launcher = spawn(process.execPath, ['Scripts/launcher/server.mjs'], {
      env: { ...process.env, HOME: dir, TMPDIR: dir, XDG_CACHE_HOME: join(dir, 'cache'),
        XDG_CONFIG_HOME: join(dir, 'config'), XDG_DATA_HOME: join(dir, 'data'), WLJS_LAUNCHER_PORT: '0',
        WLJS_LAUNCHER_HOSTED: '0', WLJS_LAUNCHER_FOLDER: dir, WLJS_LAUNCHER_DATA: dir,
        WLJS_WOXI_EXECUTABLE: binary },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const closed = once(launcher, 'close');
    try {
      const [line] = await once(launcher.stdout, 'data', { signal: AbortSignal.timeout(10000) });
      const url = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
      const response = await fetch(url + '/api/start', {
        method: 'POST', headers: { Origin: url, 'Content-Type': 'application/json' },
        body: JSON.stringify({ host: 'woxi', evaluator: 'woxi' }), signal: AbortSignal.timeout(10000),
      });
      assert.equal(response.status, 202);
      const deadline = Date.now() + 180000;
      let status;
      let startupMode;
      while (Date.now() < deadline) {
        status = await fetch(url + '/api/status?log=1', { signal: AbortSignal.timeout(10000) }).then(r => r.json());
        if (status.phase === 'failed') assert.fail(status.error + '\n' + status.log);
        startupMode = status.log?.match(/\[Startup\] Woxi event loop using (socket waits|polling)\./)?.[1];
        if (status.phase === 'running' && startupMode) break;
        await sleep(250);
      }
      assert.equal(status?.phase, 'running', status?.log);
      assert.equal(status.host, 'woxi');
      assert.equal(status.evaluator, 'woxi');
      const entries = (await readdir('/proc')).filter(entry => /^\d+$/.test(entry));
      const children = await Promise.all(entries.map(async pid => {
        const stat = await readFile('/proc/' + pid + '/stat', 'utf8').catch(() => '');
        const [state, parent] = stat.slice(stat.lastIndexOf(') ') + 2).split(' ');
        if (state === 'Z' || parent !== String(launcher.pid)) return null;
        const args = await readFile('/proc/' + pid + '/cmdline', 'utf8').catch(() => '');
        return args.split('\0').includes('Scripts/start.wls') ? await realpath('/proc/' + pid + '/exe') : null;
      }));
      assert.deepEqual(children.filter(Boolean), [binary]);
      assert.equal(startupMode, expectedMode, binary + '\n' + status.log);
    } finally {
      launcher.kill('SIGTERM');
      await closed;
      await rm(dir, { recursive: true, force: true });
    }
  });
}

test('maps the server and evaluator to the WLJS startup arguments', () => {
  assert.deepEqual(launchArgs('symja', 'woxi', { folder: '/with spaces' }, '/bin/worker'), [
    '-script', 'Scripts/start.wls', 'folder', '/with spaces', 'backend', 'woxi', 'woxiExecutable', '/bin/worker',
  ]);
  assert.throws(() => launchArgs('woxi', 'wolfram', {}, ''), /Unsupported/);
});

test('starts and replaces a session, rejects foreign requests and reports startup failure', { timeout: 30000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wljs-launcher-test-'));
  const binary = join(dir, 'mock executable');
  const broken = join(dir, 'broken executable');
  const code = `#!/usr/bin/env node
const {createServer} = require('node:http');
if (process.argv.includes('-code') || process.argv.includes('--version') || process.argv.includes('--help')) {
  console.log('Mock backend 1');
} else {
  require('node:fs').writeFileSync(process.env.WLJS_EVALUATOR_TEMP + '/mock', 'private');
  const port = Number(process.argv[process.argv.indexOf('http')+1]);
  createServer((req,res) => res.end('ready')).listen(port,'127.0.0.1',() =>
    console.log('<<<IPC>>>' + JSON.stringify(['runningAt',['127.0.0.1',port]])));
}
`;
  await writeFile(binary, code, { mode: 0o755 });
  await writeFile(broken, code.replace('const port', "console.log('mock startup failure'); process.exit(3); const port"), { mode: 0o755 });
  const launcher = spawn(process.execPath, ['Scripts/launcher/server.mjs'], { env: { ...process.env,
    TMPDIR: dir, WLJS_LAUNCHER_PORT: '0', WLJS_LAUNCHER_FOLDER: dir, WLJS_LAUNCHER_DATA: dir, WLJS_WOLFRAM_EXECUTABLE: binary,
    WLJS_WOXI_EXECUTABLE: binary, WLJS_SYMJA_EXECUTABLE: broken } });
  const closed = once(launcher, 'close');
  try {
    const [line] = await once(launcher.stdout, 'data');
    const url = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const html = await fetch(url).then(response => response.text());
    assert.match(html, /<link rel="icon" type="image\/png" href="\/favicon.png"/);
    const icon = await fetch(url + '/favicon.png');
    assert.equal(icon.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await icon.arrayBuffer()), await readFile('Electron/build/icon.png'));
    const post = (route, body, origin = url) => fetch(url + '/api/' + route, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    async function waitFor(phase, attempt) {
      for (let i = 0; i < 100; i++) {
        const status = await fetch(url + '/api/status').then(r => r.json());
        if (!status.busy && status.phase === phase && status.attempt === attempt) return status;
        await sleep(50);
      }
      assert.fail('No state ' + phase + ' for attempt ' + attempt);
    }
    assert.equal((await post('start', {}, 'http://example.com')).status, 403);
    const choices = await post('discover', { paths: { symja: join(dir, 'missing') } }).then(r => r.json());
    assert.ok(choices.symja.error);
    assert.equal(choices.wolfram.executable, binary);
    assert.equal((await post('start', { host: 'woxi', evaluator: 'symja' })).status, 400);
    let previous;
    for (const [engine, n] of [['wolfram', 1], ['woxi', 2]]) {
      assert.equal((await post('start', { host: engine, evaluator: engine, returnPath: '/notebook.wln' })).status, 202);
      const state = await waitFor('running', n);
      assert.equal(state.evaluator, engine);
      assert.equal((await readdir(dir)).filter(name => name.startsWith('wljs-workers-')).length, 1);
      assert.equal(state.destination, state.url + '/notebook.wln');
      if (n === 1) previous = state.url;
    }
    await assert.rejects(fetch(previous));
    await post('start', { host: 'symja', evaluator: 'symja' });
    assert.match((await waitFor('failed', 3)).log, /mock startup failure/);
    assert.equal((await readdir(dir)).some(name => name.startsWith('wljs-workers-')), false);
  } finally {
    launcher.kill('SIGTERM');
    await closed;
    await rm(dir, { recursive: true, force: true });
  }
});

test('checks HTTP even when a WebSocket upgrade is waiting for HTTP activity', async () => {
  const { ready } = await import('../../Scripts/launcher/readiness.mjs');
  const { createServer } = await import('node:http');
  const { createHash } = await import('node:crypto');
  let release;
  const httpSeen = new Promise(resolve => { release = resolve; });
  const server = createServer((request, response) => {
    release();
    response.end('ready');
  });
  server.on('upgrade', async (request, socket) => {
    await httpSeen;
    const key = request.headers['sec-websocket-key'];
    const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.end('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  try {
    assert.equal(await ready('http://127.0.0.1:' + port, [port]), true);
    server.removeAllListeners('upgrade');
    assert.equal(await ready('http://127.0.0.1:' + port, [port]), false);
  } finally {
    server.close();
  }
});

test('direct Wolfram startup keeps stdin open and waits for the evaluator', {
  skip: process.platform !== 'linux', timeout: 20000,
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wljs direct '));
  const bin = join(dir, 'Executables');
  await mkdir(bin);
  const kernel = join(bin, 'WolframKernel');
  const script = join(dir, 'wolframscript');
  await writeFile(script, `#!/usr/bin/env node
if (process.argv[2] !== '-code') process.exit(1);
console.log('mock version');
console.log(${JSON.stringify(kernel)});
`, { mode: 0o700 });
  await writeFile(kernel, `#!/usr/bin/env node
const args = JSON.parse(process.env.WLJS_START_OPTIONS);
const port = Number(args[args.indexOf('http') + 1]);
if (process.argv[2] !== '-noprompt' || args[args.indexOf('folder') + 1] !== process.env.WLJS_LAUNCHER_FOLDER) process.exit(2);
process.stdin.on('end', () => process.exit(3));
process.stdin.once('data', chunk => {
  if (!String(chunk).includes('Get["Scripts/start.wls"]')) process.exit(4);
  require('node:http').createServer((req, res) => res.end('ready')).listen(port, '127.0.0.1', () => {
    console.log('<<<IPC>>>' + JSON.stringify(['runningAt', ['127.0.0.1', port]]));
    const timer = setInterval(() => {
      if (require('node:fs').existsSync(process.env.WLJS_LAUNCHER_DATA + '/release')) {
        clearInterval(timer);
        console.log('<<<IPC>>>["evaluatorReady",[true]]');
      }
    }, 20);
  });
});
`, { mode: 0o700 });
  const launcher = spawn(process.execPath, ['Scripts/launcher/server.mjs'], { env: { ...process.env,
    WLJS_LAUNCHER_PORT: '0', WLJS_LAUNCHER_FOLDER: dir, WLJS_LAUNCHER_DATA: dir,
    WLJS_WOLFRAM_EXECUTABLE: script, WLJS_WOLFRAM_DIRECT: '1' } });
  const closed = once(launcher, 'close');
  try {
    const [line] = await once(launcher.stdout, 'data');
    const url = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const response = await fetch(url + '/api/start', { method: 'POST',
      headers: { Origin: url, 'Content-Type': 'application/json' },
      body: JSON.stringify({ host: 'wolfram', evaluator: 'wolfram' }) });
    assert.equal(response.status, 202);
    async function waitFor(predicate) {
      for (let i = 0; i < 100; ++i) {
        const state = await fetch(url + '/api/status?log=1').then(r => r.json());
        assert.notEqual(state.phase, 'failed', state.error);
        if (predicate(state)) return state;
        await sleep(50);
      }
      assert.fail('Launcher never reached expected state');
    }
    await waitFor(s => s.log?.includes('runningAt'));
    await sleep(500);
    assert.equal((await fetch(url + '/api/status').then(r => r.json())).phase, 'starting');
    await writeFile(join(dir, 'release'), '');
    await waitFor(s => s.phase === 'running');
  } finally {
    launcher.kill('SIGTERM');
    await closed;
    await rm(dir, { recursive: true, force: true });
  }
});
