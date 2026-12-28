import { hostname, networkInterfaces } from 'node:os';

/** Card mạng ảo của máy ảo, Docker, VPN: máy khác trong công ty không vào được bằng các địa chỉ này. */
const VIRTUAL = /vethernet|virtual|vmware|vbox|docker|^veth|^br-|hyper-v|wsl|tailscale|zerotier|^tun|^utun|loopback|bluetooth/i;
const isPrivate = (ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);

/**
 * Máy khác vào app bằng địa chỉ nào. open: app có nhận máy khác không; sites: các địa chỉ để gõ ở máy khác, hợp nhất đứng đầu; name: địa chỉ theo tên máy.
 */
export function reachOf({ host, port }, nets = networkInterfaces(), computer = hostname()) {
  const open = !['127.0.0.1', '::1', 'localhost', ''].includes(host);
  const all = Object.entries(nets).flatMap(([name, list]) => (list || []).filter((x) => x.family === 'IPv4' && !x.internal && !x.address.startsWith('169.254.')).map((x) => ({ ip: x.address, odd: VIRTUAL.test(name) })));
  const real = all.some((x) => !x.odd) ? all.filter((x) => !x.odd) : all;
  const ips = ['0.0.0.0', '::'].includes(host) || !open ? real.sort((a, b) => isPrivate(b.ip) - isPrivate(a.ip)).map((x) => x.ip) : [host];
  const site = (x) => `http://${x}${port === 80 ? '' : `:${port}`}`;
  return { open, sites: ips.map(site), name: computer && !computer.includes('.') ? site(computer.toLowerCase()) : '' };
}
