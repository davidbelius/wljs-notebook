import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchArgs } from '../../Scripts/launcher/backends.mjs';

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
