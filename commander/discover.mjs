// The lamps of the home network that Commander can open, for its page and for npm run discover [-- 192.168.1.0/24]. It only reads.
import { createSocket } from 'node:dgram';
import { BlockList, connect, isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { pathToFileURL } from 'node:url';
import { call, DRIVERS, esp } from './drivers.mjs';

const answers = (host, port, ms = 700) => new Promise((ok) => { const s = connect({ host, port }), end = (v) => { s.destroy(); ok(v); }; s.setTimeout(ms, () => end(false)).on('connect', () => end(true)).on('error', () => end(false)); });
// Every driver says how it is recognised (`find`). A device that is none of these is left alone.
// `ports` lets the tests use others.
export async function identify(host, ports = {}) {
  const kinds = [['heliarch', { port: 80, name: async (a) => { await esp(a); return (await call(a, '/api/profile').catch(() => null))?.profile?.name ?? 'Heliarch'; } }], ...Object.entries(DRIVERS).filter(([, d]) => d.find).map(([id, d]) => [id, d.find])];
  let web = null;
  for (const port of new Set(kinds.map(([, f]) => f.port))) {
    const real = ports[port] ?? port, address = real === 80 ? host : `${host}:${real}`;
    if (!await answers(host, real)) continue;
    for (const [driver, f] of kinds) if (f.port === port) { const name = await f.name(address).catch(() => null); if (name) return { address: port === 80 ? address : ports[port] ? address : host, driver, name }; }
    if (port === 80) web = { address, driver: null, name: 'something with a web page' };
  }
  return web;
}
export function hostsOf(range) {
  const [ip, bits = '32'] = range.split('/'), n = Number(bits);
  if (!isIPv4(ip) || !(n >= 22 && n <= 32)) throw new Error('give a range such as 192.168.1.0/24, not wider than /22');
  const size = 2 ** (32 - n), first = Math.floor(ip.split('.').reduce((a, b) => a * 256 + Number(b), 0) / size) * size;
  return Array.from({ length: size }, (_, i) => first + i).filter((_, i) => size < 4 || (i > 0 && i < size - 1)).map((v) => [24, 16, 8, 0].map((s) => Math.floor(v / 2 ** s) % 256).join('.'));
}

// Those that announce themselves (mDNS), as the apps of the makers find them: whoever answers is then asked who it is. Also on another range of
// the same network. Nothing comes back from inside Docker, and there the range is enough.
const SERVICES = ['_http._tcp', '_arduino._tcp'], dns = (name) => Buffer.concat([...name.split('.').map((x) => Buffer.concat([Buffer.from([x.length]), Buffer.from(x)])), Buffer.from([0])]);
export const question = (service) => Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]), dns(`${service}.local`), Buffer.from([0, 12, 0x80, 1])]);
export const announced = (ms = 1500, [port, group] = [5353, '224.0.0.251']) => new Promise((done) => {
  const found = new Set(), s = createSocket('udp4'), end = () => { try { s.close(); } catch { /* closed by its error */ } done([...found]); };
  const services = [...SERVICES, ...Object.values(DRIVERS).map((d) => d.find?.service).filter(Boolean)], ask = () => { for (const x of new Set(services)) s.send(question(x), port, group, () => {}); };
  s.on('message', (_, from) => found.add(from.address)).on('error', end).bind(0, () => { ask(); setTimeout(ask, ms / 3); setTimeout(end, ms); });
});

// Where to look, from what is known of the home network: the address the page was opened at, who asks, the computer itself.
// The inner network of Docker counts only when there is nothing else.
const INNER = new BlockList(); INNER.addSubnet('172.16.0.0', 12);
export function around(addresses, home) {
  const near = [...new Set(addresses.map((a) => String(a ?? '').replace(/^::ffff:/, '')).filter((a) => isIPv4(a) && !a.startsWith('127.') && home.check(a)).map((a) => a.replace(/\d+$/, '0/24')))];
  const outer = near.filter((r) => !INNER.check(r.split('/')[0]));
  return (outer.length ? outer : near).slice(0, 2);
}
export const mine = () => Object.values(networkInterfaces()).flat().filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address);

export async function search(ranges, { home, skip = [], heard = announced, who = identify } = {}) {
  const found = new Map(), look = async (hosts) => { await Promise.all(Array.from({ length: 64 }, async () => { for (let h; (h = hosts.shift());) { if (found.has(h) || skip.includes(h) || (home && !home.check(h))) continue; found.set(h, null); found.set(h, await who(h)); } })); };
  await Promise.all([heard().then(look), look(ranges.flatMap(hostsOf))]);
  return [...found.values()].filter(Boolean).sort((a, b) => a.address.localeCompare(b.address, 'en', { numeric: true }));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const here = mine()[0], range = process.argv[2] ?? (here && `${here}/24`);
  if (!range) throw new Error('no network found: give the range, for example 192.168.1.0/24');
  console.log(`Looking in ${range}, reading only.`);
  const found = await search([range]);
  for (const x of found.filter((f) => f.driver)) console.log(`${x.address.padEnd(16)} ${x.driver.padEnd(9)} ${x.name}`);
  const rest = found.filter((f) => !f.driver);
  if (rest.length) console.log(`Not recognised, with a web page: ${rest.map((x) => x.address).join(', ')}`);
  if (!found.length) console.log('Nothing found.');
}
