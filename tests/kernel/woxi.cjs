// Run with node tests/kernel/woxi.cjs /absolute/path/to/woxi.
// A terminated WL evaluation can leave the script runner's exit code at
// zero. Require the final assertion marker from each independent process.
const { spawnSync } = require('node:child_process');
const { mkdtempSync, realpathSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const binary = realpathSync(process.argv[2] || path.join(root, '../Woxi/target/debug',
  process.platform === 'win32' ? 'woxi.exe' : 'woxi'));
const checks = [
  ['byte-positions', 'Byte position tests passed'],
  ['sockets', 'Woxi socket round trips passed'],
  ['http', 'Woxi HTTP round trip passed'],
  ['websocket', 'Woxi WebSocket round trip passed'],
  ['wlx', 'Woxi WLX rendering passed'],
  ['host', 'Woxi host kernel passed'],
  ['evaluator', 'Woxi evaluator passed'],
  ['notebook', 'Woxi notebook round trip passed'],
];

for (const [name, marker] of checks) {
  const home = mkdtempSync(path.join(tmpdir(), 'wljs-woxi-kernel-'));
  try {
    // Neither a host kernel nor a fallback evaluator should be on PATH.
    // The notebook worker must use the same executable as the server.
    const result = spawnSync(binary, ['run', `tests/kernel/woxi-${name}.wls`], {
      cwd: root,
      env: { ...process.env, PATH: home, HOME: home, TMPDIR: home, TEMP: home, TMP: home },
      encoding: 'utf8',
      timeout: 240000,
      killSignal: 'SIGKILL',
    });
    if (result.error || result.status !== 0 || !result.stdout.split(/\r?\n/).includes(marker)) {
      console.error(`Failed Woxi check ${name}`, result.error || result.signal || result.status);
      console.error(result.stdout, result.stderr);
      process.exitCode = 1;
    } else {
      console.log(marker);
    }
  } finally {
    rmSync(home, { force: true, recursive: true });
  }
}
