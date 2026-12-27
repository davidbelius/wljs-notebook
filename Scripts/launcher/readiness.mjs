import { createHash, randomBytes } from 'node:crypto';
import { request } from 'node:http';

function acceptsWebSocket(port) {
  return new Promise(resolve => {
    const key = randomBytes(16).toString('base64');
    const expected = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    const probe = request({
      host: '127.0.0.1', port, path: '/', agent: false,
      headers: { Host: 'localhost', Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': key },
    });
    probe.on('upgrade', (response, socket) => {
      resolve(response.statusCode === 101 && response.headers['sec-websocket-accept'] === expected);
      socket.destroy();
    });
    probe.on('response', response => { response.destroy(); resolve(false); });
    probe.on('error', () => resolve(false));
    const deadline = setTimeout(() => probe.destroy(new Error('WebSocket probe timed out')), 5000);
    probe.once('close', () => clearTimeout(deadline));
    probe.end();
  });
}

export async function ready(url, websocketPorts) {
  // Some Wolfram hosts process pending upgrades only after HTTP activity.
  const probes = websocketPorts.map(acceptsWebSocket);
  probes.push(fetch(url, {
    signal: AbortSignal.timeout(5000), headers: { Connection: 'keep-alive' },
  }).then(response => { void response.body?.cancel(); return response.ok; }, () => false));
  return (await Promise.all(probes)).every(Boolean);
}
