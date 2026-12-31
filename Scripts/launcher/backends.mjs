import { execFile } from 'node:child_process';
import { access, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { delimiter, isAbsolute, resolve } from 'node:path';
import { homedir } from 'node:os';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const cache = resolve(process.env.XDG_CACHE_HOME || resolve(homedir(), '.cache'), 'wl-benchmark');
export const engines = {
  wolfram: { label: 'Wolfram Engine', command: 'wolframscript', option: '-file', probe: ['-code', '$Version'] },
  symja: { label: 'Symja', command: 'symjascript', option: '-script', probe: ['-code', '$Version'] },
  woxi: { label: 'Woxi', command: 'woxi', option: 'run', probe: ['--version'] },
};

export async function findJava() {
  const javaHome = resolve(cache, 'jdk');
  return await access(resolve(javaHome, 'bin/java'), constants.X_OK).then(() => javaHome, () => undefined);
}

export async function findExecutable(id, override = '', env = process.env, hosted = null) {
  const engine = engines[id];
  if (override && !isAbsolute(override)) throw new Error('Enter an absolute executable path.');
  const fallback = {
    symja: resolve(cache, 'symjascript/matheclipse-console/target/appassembler/bin/symjascript'),
    woxi: resolve('..', 'Woxi', 'target/debug/woxi'),
  };
  const configured = override || process.env['WLJS_' + id.toUpperCase() + '_EXECUTABLE'];
  const candidates = hosted ? [hosted.paths[id]].filter(Boolean) : configured ? [configured] :
    [...(env.PATH || '').split(delimiter).filter(Boolean).map(dir => resolve(dir, engine.command)), fallback[id]].filter(Boolean);
  let executable;
  for (const path of candidates) {
    if (await access(path, constants.X_OK).then(() => true, () => false)) {
      executable = await realpath(path);
      break;
    }
  }
  if (!executable) throw new Error('Executable unavailable');
  return executable;
}

export async function inspect(id, override = '', hosted = null) {
  if (!Object.hasOwn(engines, id)) throw new Error('Unknown WLJS backend');
  const engine = engines[id];
  const env = { ...process.env };
  const javaHome = !hosted && await findJava();
  if (javaHome) env.JAVA_HOME ||= javaHome;
  try {
    const executable = await findExecutable(id, override, env, hosted);
    const options = { env, timeout: 45000, killSignal: 'SIGKILL', maxBuffer: 65536 };
    let stdout, kernel;
    if (id === 'wolfram') {
      try {
        const direct = process.platform === 'linux' && env.WLJS_WOLFRAM_DIRECT !== '0';
        // Ask the selected installation, even when several kernels are on PATH.
        const probe = direct ? ['-code',
          'StringJoin[$Version,"\\n",FileNameJoin[{$InstallationDirectory,"Executables","WolframKernel"}]]',
        ] : engine.probe;
        ({ stdout } = await execute(executable, probe, { ...options, timeout: hosted ? 40000 : 10000 }));
        const lines = stdout.trim().split('\n');
        const path = lines.at(-1);
        if (direct && lines.length > 1 && isAbsolute(path) && path.endsWith('/Executables/WolframKernel')) {
          kernel = await access(path, constants.X_OK).then(() => path, () => undefined);
          stdout = lines.slice(0, -1).join('\n');
        }
      } catch (error) {
        if (hosted) throw error;
        // WolframScript can find the engine but time out during kernel startup.
        // Show the launcher version and let startup report any engine error.
        ({ stdout } = await execute(executable, ['-version'], options));
      }
    } else {
      ({ stdout } = await execute(executable, engine.probe, options));
    }
    if (!stdout.trim()) throw new Error('Version probe returned no output');
    if (id === 'woxi') await execute(executable, ['notebook-worker', '--help'], options);
    return { executable, kernel, version: stdout.trim().slice(0, 240), env };
  } catch (error) {
    const diagnostic = String(error.stderr || error.stdout || error.message).trim().slice(-400);
    return { error: diagnostic || 'Executable could not be started' };
  }
}

export function launchArgs(host, evaluator, options, worker) {
  if (!Object.hasOwn(engines, host) || (evaluator !== host && evaluator !== 'woxi')) {
    throw new Error('Unsupported server and evaluator combination');
  }
  return [engines[host].option, 'Scripts/start.wls', ...Object.entries(options).flatMap(([key, value]) => [key, String(value)]),
    ...(evaluator === 'woxi' ? ['backend', 'woxi', 'woxiExecutable', worker] : [])];
}
