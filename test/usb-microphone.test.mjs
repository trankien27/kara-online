import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { once } from 'node:events';
import { createServer, get } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import { test } from 'node:test';
import { WebSocket } from 'ws';

test('discovers Android over USB and relays microphone packets until disconnected', { timeout: 7000 }, async (t) => {
  const calls = [];
  let localPort;
  let phoneLink;
  const adb = t.mock.method(childProcess, 'execFile', (_file, args, _options, callback) => {
    calls.push(args);
    let stdout = '';
    if (args[0] === 'devices') {
      stdout = [
        'List of devices attached',
        'PHONEX device model:Pixel_9 transport_id:7',
        'PHONEY unauthorized usb:1-3 transport_id:8',
        '192.168.1.15:5555 device model:Wireless_Phone transport_id:9',
        'adb-PHONE-abcd._adb-tls-connect._tcp device transport_id:10',
        'emulator-5554 device transport_id:11',
      ].join('\r\n');
    } else if (args.includes('--no-rebind')) {
      localPort = args.at(-1).split(':')[1];
    } else if (args.includes('shell')) {
      phoneLink = new URL(args.at(-1));
    }
    queueMicrotask(() => callback(null, stdout));
  });
  syncBuiltinESMExports();
  t.after(() => {
    adb.mock.restore();
    syncBuiltinESMExports();
  });

  const { startMicrophone } = await import('../microphone.mjs');
  const desktopServer = createServer(async (request, response) => {
    const url = new URL(request.url, origin);
    const [status, body] = url.pathname === '/devices'
      ? await microphone.getUsbDevices(request)
      : await microphone.createRoom(request, url);
    response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  });
  const microphone = await startMicrophone(desktopServer);
  desktopServer.listen(0, '127.0.0.1');
  await once(desktopServer, 'listening');
  t.after(() => desktopServer.close());
  const origin = `http://127.0.0.1:${desktopServer.address().port}`;
  const post = (path, requestOrigin = origin) => fetch(`${origin}${path}`, {
    method: 'POST', headers: { Origin: requestOrigin },
  });
  assert.equal((await post('/devices', 'https://other.example')).status, 403);
  const devices = await (await post('/devices')).json();
  assert.deepEqual(devices, { devices: [
    { id: '7', name: 'Pixel 9', state: 'device' },
    { id: '8', name: 'Android (PHONEY)', state: 'unauthorized' },
  ] });
  assert.equal((await post('/session?mode=usb-direct&device=8')).status, 409);

  const created = await post('/session?mode=usb-direct&device=7');
  assert.equal(created.status, 201);
  const { id } = await created.json();
  const desktop = new WebSocket(`${origin.replace('http:', 'ws:')}/mic-socket/${id}`, { origin });
  t.after(() => desktop.terminate());
  const [ready] = await once(desktop, 'message');
  assert.equal(JSON.parse(ready).type, 'usb-ready');
  assert.equal(phoneLink.hash, `#${id}`);
  assert.equal((await post('/session?mode=usb-direct&device=7')).status, 409);

  const pageRequest = get(`http://127.0.0.1:${localPort}/mic`, { headers: { Host: phoneLink.host } });
  const [response] = await once(pageRequest, 'response');
  assert.equal(response.statusCode, 200);
  response.resume();
  const connected = once(desktop, 'message');
  const phone = new WebSocket(`ws://127.0.0.1:${localPort}/mic-socket/${id}`, { origin: phoneLink.origin });
  t.after(() => phone.terminate());
  await once(phone, 'open');
  assert.equal(JSON.parse((await connected)[0]).type, 'phone-connected');
  const packet = Buffer.alloc(1024, 1);
  const received = once(desktop, 'message');
  phone.send(packet);
  assert.deepEqual(await received, [packet, true]);

  const closed = once(phone, 'close');
  desktop.close();
  await closed;
  assert.deepEqual(calls.at(-1), ['-t', '7', 'reverse', '--remove', `tcp:${phoneLink.port}`]);
});
