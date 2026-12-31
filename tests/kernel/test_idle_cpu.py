"""Exercise the real Node launcher and /proc sampler without a Wolfram license."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'Scripts'))
import idle_cpu as idle


class IdleCPU(unittest.TestCase):
    def test_stat(self):
        fields = ['S', '44'] + ['0'] * 18
        fields[11], fields[12], fields[19] = '7', '3', '534'
        self.assertEqual(idle.parse_stat('5 (a ) b) ' + ' '.join(fields)),
                         idle.Process(5, 44, 534, 'a ) b', 10))

    def tree(self, server, worker, start=123):
        return idle.classify(10, [
            idle.Process(11, 10, 100, 'wolframscript', 0),
            idle.Process(12, 11, 110, 'WolframKernel', server),
            idle.Process(13, 12, start, 'WolframKernel', worker),
            idle.Process(14, 1, 102, 'WolframKernel', 1000),
        ])

    def sample(self, end):
        with patch.object(idle, 'snapshot', side_effect=[self.tree(11, 2), end]), \
             patch.object(idle.time, 'sleep'), patch.object(idle.time, 'monotonic', side_effect=[2, 7]), \
             patch.object(idle.os, 'sysconf', return_value=100):
            return idle.measure(10, idle.argparse.Namespace(samples=1, interval=5))

    def test_one_core_percent_and_unrelated_process(self):
        result = self.sample(self.tree(26, 7))
        self.assertEqual(result['cpu_percent'], dict(helper=0, server=3, evaluator=1, total=4))

    def test_replaced_kernel(self):
        with self.assertRaisesRegex(RuntimeError, 'tree changed'):
            self.sample(self.tree(26, 7, start=999))

    def test_no_evaluator(self):
        with self.assertRaisesRegex(RuntimeError, 'nested evaluator'):
            idle.classify(10, [idle.Process(11, 10, 100, 'WolframKernel', 0)])

    def test_launcher(self):
        with tempfile.TemporaryDirectory() as tmp:
            binary = Path(tmp) / 'wolframscript'
            binary.write_text('''#!/usr/bin/env python3
import ctypes, http.server, json, os, signal, sys
if '-code' in sys.argv:
    print('test engine')
    sys.exit()
ctypes.CDLL(None).prctl(15, b'WolframKernel', 0, 0, 0)
if not os.fork():
    signal.pause()
    sys.exit()
port = int(sys.argv[sys.argv.index('http')+1])
httpd = http.server.HTTPServer(('127.0.0.1', port), http.server.SimpleHTTPRequestHandler)
print('<<<IPC>>>' + json.dumps(['runningAt', ['127.0.0.1', port]], separators=(',', ':')), flush=True)
httpd.handle_request()
while True:
    pass
''')
            binary.chmod(0o700)
            result = subprocess.run([sys.executable, ROOT / 'Scripts/idle_cpu.py',
                                     '--warmup', '0', '--samples', '1', '--interval', '1', '--runs', '2'],
                                    env=dict(os.environ, WLJS_WOLFRAM_EXECUTABLE=str(binary), TMPDIR=tmp),
                                    text=True, capture_output=True, timeout=30)
            self.assertEqual(result.returncode, 0, result.stderr)
            report = json.loads(result.stdout)
            self.assertEqual(len(report['runs']), 2)
            for run in report['runs']:
                self.assertGreater(run['cpu_percent']['server'], run['cpu_percent']['evaluator'])
                for proc in run['processes']:
                    path = Path('/proc') / str(proc['pid']) / 'stat'
                    if path.exists():
                        self.assertIsNone(idle.parse_stat(path.read_text()))
            self.assertEqual(list(Path(tmp).iterdir()), [binary])


if __name__ == '__main__':
    unittest.main()
