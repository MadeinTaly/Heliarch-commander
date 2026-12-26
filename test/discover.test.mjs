import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSocket } from 'node:dgram';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { BlockList } from 'node:net';
import { tmpdir } from 'node:os';
import { announced, around, question, search } from '../commander/discover.mjs';
import { createCommander } from '../commander/server.mjs';

const home = new BlockList(); for (const [net, bits] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['127.0.0.0', 8]]) home.addSubnet(net, bits);

test('it looks where the page was opened, and inside Docker only when there is nothing else', () => {
  assert.deepEqual(around(['192.168.1.50', '::ffff:172.17.0.1', '172.17.0.2'], home), ['192.168.1.0/24']);
  assert.deepEqual(around(['localhost', '127.0.0.1', '10.0.5.9', '10.0.5.77'], home), ['10.0.5.0/24']);
  assert.deepEqual(around(['commander', '172.17.0.1'], home), ['172.17.0.0/24']);
  assert.deepEqual(around(['8.8.8.8', undefined, '::1', 'evil.example'], home), []);
});
test('it asks for the lamps that announce themselves, and hears who answers', async () => {
  const asked = [], device = createSocket('udp4'); await new Promise((ok) => device.bind(0, '127.0.0.1', ok));
  device.on('message', (m, from) => { asked.push(m.toString('latin1')); device.send(Buffer.alloc(12), from.port, from.address); });
  const heard = await announced(300, [device.address().port, '127.0.0.1']); device.close();
  assert.deepEqual(heard, ['127.0.0.1']); for (const s of ['_http', '_arduino', '_wled']) assert.ok(asked.some((m) => m.includes(s)), s);
  assert.equal(question('_http._tcp').toString('hex'), '000000000001000000000000' + '055f68747470' + '045f746370' + '056c6f63616c' + '00' + '000c8001');
});
test('each one is asked once, never those of the list nor outside the house', async () => {
  const asked = [], who = async (h) => { asked.push(h); return h.endsWith('.9') || h.endsWith('.10') ? { address: h, driver: 'heliarch', name: h } : null; };
  const found = await search(['192.168.1.0/28'], { home, skip: ['192.168.1.3'], heard: async () => ['192.168.1.9', '192.168.7.10', '8.8.8.8'], who });
  assert.deepEqual(found.map((x) => x.address), ['192.168.1.9', '192.168.1.10', '192.168.7.10']);
  assert.equal(new Set(asked).size, asked.length); assert.ok(!asked.includes('192.168.1.3') && !asked.includes('8.8.8.8'));
});
test('the page gets only lamps it can open, and only the owner may ask', async (t) => {
  let searches = 0, options; const seek = async (ranges, o) => { searches++; options = { ranges, ...o }; await new Promise((ok) => setTimeout(ok, 30)); return [{ address: '192.168.1.9', driver: 'heliarch', name: 'Reef' }, { address: '192.168.1.1', driver: null, name: 'router' }]; };
  const c = await createCommander({ dir: mkdtempSync(`${tmpdir()}/discover-`), home, log: () => {}, seek, access: { access: 'look', password: 'a-password-of-mine' }, imported: [{ id: 'one', name: 'One', driver: 'heliarch', address: '192.168.1.5:80' }] });
  const s = createServer(c.handler); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => { c.close(); s.close(); });
  const at = `http://127.0.0.1:${s.address().port}`, ask = (headers) => fetch(`${at}/api/search`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: '{}' });
  assert.equal((await ask()).status, 401); assert.equal(searches, 0);
  const login = await fetch(`${at}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'a-password-of-mine' }) }), Cookie = login.headers.get('set-cookie').split(';')[0];
  const both = await Promise.all([ask({ Cookie }), ask({ Cookie })]);
  for (const r of both) assert.deepEqual(await r.json(), { found: [{ address: '192.168.1.9', driver: 'heliarch', name: 'Reef' }] });
  assert.equal(searches, 1); assert.deepEqual(options.skip, ['192.168.1.5']); assert.equal((await fetch(`${at}/api/search`)).status, 404);
});
test('what the search says is in Italian too', () => {
  const words = readFileSync(new URL(import.meta.resolve('heliarch/web/i18n.mjs')), 'utf8'), shell = readFileSync(new URL('../commander/shell.mjs', import.meta.url), 'utf8');
  for (const s of ['Looking for lamps on the home network', 'Found on the home network', 'No new lamps found. Write the address.']) assert.ok(shell.includes(`'${s}'`) && words.includes(`'${s}':`), s);
});
