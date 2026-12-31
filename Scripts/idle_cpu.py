"""Measure idle WLJS CPU with a Wolfram server and linked Wolfram evaluator."""
import argparse
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import platform
import re
import signal
import statistics
import subprocess
import sys
import tempfile
import time
from urllib.request import Request, build_opener, ProxyHandler

ROOT = Path(__file__).resolve().parents[1]
LOCAL = build_opener(ProxyHandler({}))


def launch(process):
    line = process.stdout.readline()
    match = re.search(r'http://127\.0\.0\.1:\d+', line)
    if not match:
        raise RuntimeError("Launcher failed to start")
    origin = match[0]

    def api(route, body=None):
        request = Request(origin + '/api/' + route, body,
                          {'Origin': origin, 'Content-Type': 'application/json'})
        with LOCAL.open(request, timeout=10) as response:
            return json.load(response)

    api('start', b'{"host":"wolfram","evaluator":"wolfram"}')
    deadline = time.monotonic() + 600
    while time.monotonic() < deadline:
        state = api('status')
        if state['phase'] == 'running':
            if (state['host'], state['evaluator']) != ('wolfram', 'wolfram'):
                raise RuntimeError('Unexpected backend selection')
            return
        if state['phase'] == 'failed':
            raise RuntimeError(state.get('error', 'Startup failed') + '\n' + (state.get('log') or '')[-900:])
        time.sleep(0.5)
    raise RuntimeError('Timed out waiting for WLJS')


@dataclass(frozen=True)
class Process:
    pid: int
    parent: int
    start: int
    name: str
    ticks: int


def parse_stat(line):
    # comm can include spaces and even closing parentheses.
    head, tail = line.rsplit(') ', 1)
    pid, name = head.split(' (', 1)
    fields = tail.split()
    if fields[0] == 'Z':
        return None
    return Process(int(pid), int(fields[1]), int(fields[19]), name,
                   int(fields[11]) + int(fields[12]))


def classify(root, rows):
    children = defaultdict(list)
    result = {}
    for row in rows:
        children[row.parent].append(row)
        if row.pid == root:
            result[(row.pid, row.start)] = ('launcher', row)
    kernels = []
    pending = [(root, 0)]
    while pending:
        pid, depth = pending.pop()
        for row in children[pid]:
            role = 'helper'
            next_depth = depth
            if row.name in ('WolframKernel', 'MathKernel'):
                role = 'server' if depth == 0 else 'evaluator'
                kernels.append(role)
                next_depth += 1
            result[(row.pid, row.start)] = (role, row)
            pending.append((row.pid, next_depth))
    if sorted(kernels) != ['evaluator', 'server']:
        raise RuntimeError('Expected one Wolfram server kernel and one nested evaluator, '
                           f'found {kernels}. Check activation and startup.')
    return result


def snapshot(root):
    rows = []
    for path in Path('/proc').glob('[0-9]*/stat'):
        try:
            row = parse_stat(path.read_text(errors='replace'))
        except (FileNotFoundError, ProcessLookupError, PermissionError):
            continue
        if row:
            rows.append(row)
    return classify(root, rows)


def measure(root, args):
    hz = os.sysconf('SC_CLK_TCK')
    previous = snapshot(root)
    start = last = time.monotonic()
    samples = []
    totals = defaultdict(int)
    for _ in range(args.samples):
        time.sleep(args.interval)
        current = snapshot(root)
        now = time.monotonic()
        if current.keys() != previous.keys():
            raise RuntimeError('Process tree changed during sampling. Retry with a longer warm-up.')
        deltas = {}
        for key, (role, proc) in current.items():
            old_role, old = previous[key]
            delta = proc.ticks - old.ticks
            if role != old_role or proc.name != old.name or delta < 0:
                raise RuntimeError('Process changed during sampling')
            deltas[str(proc.pid)] = delta
            totals[role] += delta
        samples.append(dict(seconds=now-last, ticks=deltas,
                            cpu_percent=100 * sum(deltas.values()) / hz / (now-last)))
        previous, last = current, now
    elapsed = last - start
    cpu = {role: 100 * ticks / hz / elapsed for role, ticks in totals.items()}
    cpu['total'] = sum(cpu.values())
    return dict(seconds=elapsed, ticks_per_second=hz, cpu_percent=cpu,
                processes=[dict(pid=p.pid, name=p.name, role=role)
                           for role, p in previous.values()], samples=samples)


def run(args):
    with tempfile.TemporaryDirectory(prefix='wljs-idle-') as tmp:
        folder = Path(tmp) / 'notebooks'
        folder.mkdir()
        env = dict(os.environ, WLJS_LAUNCHER_HOSTED='0', WLJS_LAUNCHER_PORT='0',
                   WLJS_LAUNCHER_FOLDER=str(folder), WLJS_LAUNCHER_DATA=tmp, TMPDIR=tmp)
        with subprocess.Popen(['node', 'Scripts/launcher/server.mjs'], cwd=ROOT, env=env,
                              stdout=subprocess.PIPE, text=True, start_new_session=True) as process:
            try:
                launch(process)
                print('WLJS ready. Warming up...', file=sys.stderr)
                time.sleep(args.warmup)
                return measure(process.pid, args)
            finally:
                process.terminate()
                try:
                    process.wait(timeout=15)
                except subprocess.TimeoutExpired:
                    process.kill()
                    raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--warmup', type=int, default=30, help='seconds after readiness (30)')
    parser.add_argument('--interval', type=int, default=5, help='seconds per sample (5)')
    parser.add_argument('--samples', type=int, default=12, help='samples per run (12)')
    parser.add_argument('--runs', type=int, default=1, help='fresh launches (1)')
    args = parser.parse_args()
    if sys.platform != 'linux':
        parser.error('requires Linux /proc')
    if args.warmup < 0 or min(args.interval, args.samples, args.runs) < 1:
        parser.error('use positive counts and seconds (warmup may be zero)')

    def git(*cmd):
        return subprocess.check_output(['git', *cmd], cwd=ROOT, text=True).strip()

    report = dict(started=datetime.now(timezone.utc).isoformat(), revision=git('rev-parse', 'HEAD'),
                  dirty=bool(git('status', '--porcelain')), system=platform.platform(),
                  server='wolfram', evaluator='wolfram', config=vars(args), runs=[])
    for i in range(args.runs):
        result = run(args)
        report['runs'].append(result)
        print(f'Run {i+1}: ' + ', '.join(f'{k} {v:.2f}%' for k, v in result['cpu_percent'].items()),
              file=sys.stderr)
    median = statistics.median(r['cpu_percent']['total'] for r in report['runs'])
    report['median_cpu_percent'] = median
    print(f'Median total {median:.2f}% of one core', file=sys.stderr)
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    def interrupt(*_):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, interrupt)
    try:
        main()
    except (RuntimeError, OSError, subprocess.SubprocessError) as error:
        sys.exit(str(error))
    except KeyboardInterrupt:
        sys.exit(130)
