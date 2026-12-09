/**
 * NetGuard — Deterministic SSRF and outbound URL validation for AI gateways,
 * image downloads, HTTP MCP servers, and remote Companion Skills.
 *
 * CALLING SPEC:
 *   isBlockedHostname(hostname: string) -> boolean
 *   isBlockedIp(ip: string, options?: { allowLoopback?: boolean, allowPrivate?: boolean }) -> boolean
 *   validateOutboundUrl(rawUrl: string, options?: {
 *     protocols?: string[],
 *     allowLoopback?: boolean,
 *     allowPrivate?: boolean,
 *     sameOriginAs?: string | null,
 *   }) -> Promise<{ ok: true, url: URL, addresses: string[] } | { ok: false, error: string }>
 *   Side effects: DNS lookup via node:dns/promises only.
 */
import dns from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
  'instance-data.ec2.internal',
  '169.254.169.254',
  '100.100.100.200',
  'fd00:ec2::254',
]);

function parseIpv4Octets(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return null;
  return nums;
}

function extractMappedIpv4(ipv6) {
  const lower = ipv6.toLowerCase().replace(/^\[|\]$/g, '');
  const dotted = lower.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (dotted) return parseIpv4Octets(dotted[1]);
  const hex = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
  }
  return null;
}

function isBlockedIpv4Octets([a, b, c, d], { allowLoopback = false, allowPrivate = false } = {}) {
  // Always block unspecified (0.0.0.0/8), link-local & cloud IMDS (169.254.0.0/16), Alibaba IMDS (100.100.100.200)
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b === 100 && c === 100 && d === 200) return true;
  if (a >= 224) return true; // multicast / reserved

  if (!allowLoopback && a === 127) return true;
  if (!allowPrivate) {
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  }
  return false;
}

export function isBlockedHostname(hostname) {
  const clean = String(hostname ?? '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!clean) return true;
  if (BLOCKED_HOSTNAMES.has(clean)) return true;
  if (clean.endsWith('.metadata.google.internal') || clean.endsWith('.internal.cloudapp.net')) return true;
  return false;
}

export function isBlockedIp(rawIp, options = {}) {
  const ip = String(rawIp ?? '').trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!ip) return true;

  if (net.isIPv4(ip)) {
    const octets = parseIpv4Octets(ip);
    return !octets || isBlockedIpv4Octets(octets, options);
  }

  if (net.isIPv6(ip)) {
    const mapped = extractMappedIpv4(ip);
    if (mapped) return isBlockedIpv4Octets(mapped, options);

    // Unspecified ::
    if (ip === '::' || /^0(:0)*$/.test(ip)) return true;
    // Loopback ::1
    if (ip === '::1' || /^(0:){7}1$/.test(ip)) return !options.allowLoopback;
    // AWS IPv6 IMDS fd00:ec2::254
    if (ip === 'fd00:ec2::254') return true;
    // Link-local fe80::/10 (fe80..febf)
    const firstGroup = parseInt(ip.split(':')[0] || '0', 16);
    if ((firstGroup & 0xffc0) === 0xfe80) return true;
    // Multicast ff00::/8
    if ((firstGroup & 0xff00) === 0xff00) return true;
    // Unique local fc00::/7 (fc00..fdff)
    if (!options.allowPrivate && (firstGroup & 0xfe00) === 0xfc00) return true;
    return false;
  }

  return true;
}

export async function validateOutboundUrl(rawUrl, options = {}) {
  const {
    protocols = ['http:', 'https:'],
    allowLoopback = false,
    allowPrivate = false,
    sameOriginAs = null,
  } = options;

  let parsed;
  try {
    parsed = new URL(String(rawUrl ?? '').trim());
  } catch {
    return { ok: false, error: '无效的 URL 格式' };
  }
  if (!protocols.includes(parsed.protocol)) {
    return { ok: false, error: `地址必须使用 ${protocols.join(' 或 ')} 协议` };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: '地址不能包含嵌入式凭据' };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (isBlockedHostname(hostname)) {
    return { ok: false, error: '禁止访问受限元数据地址' };
  }

  let effectiveLoopback = allowLoopback;
  let effectivePrivate = allowPrivate;
  if (sameOriginAs) {
    try {
      if (new URL(sameOriginAs).origin === parsed.origin) {
        effectiveLoopback = true;
        effectivePrivate = true;
      }
    } catch {
      // ignore invalid sameOriginAs
    }
  }

  const ipOptions = { allowLoopback: effectiveLoopback, allowPrivate: effectivePrivate };
  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname, ipOptions)) {
      return { ok: false, error: '禁止访问受限或私有网络地址' };
    }
    return { ok: true, url: parsed, addresses: [hostname] };
  }

  if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
    if (!effectiveLoopback) {
      return { ok: false, error: '禁止访问本地回环地址' };
    }
    return { ok: true, url: parsed, addresses: ['127.0.0.1'] };
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    if (records.length === 0 || records.some((r) => isBlockedIp(r.address, ipOptions))) {
      return { ok: false, error: '目标域名解析异常或指向受限地址' };
    }
    return { ok: true, url: parsed, addresses: records.map((r) => r.address) };
  } catch {
    return { ok: false, error: '无法解析目标服务器域名' };
  }
}
