/**
 * SSRF (Server-Side Request Forgery) protection guard.
 * Validates protocols, hostnames, and resolved IP addresses before any outbound fetch.
 */

import dns from 'node:dns/promises';
import net from 'node:net';

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

function ipv4ToInt(ip) {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return null;
  }
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function inCidrV4(ipInt, baseIp, prefixLen) {
  const baseInt = ipv4ToInt(baseIp);
  if (baseInt === null) return false;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

const PRIVATE_V4_CIDRS = [
  ['0.0.0.0', 8],          // Current network
  ['10.0.0.0', 8],         // RFC1918 private
  ['100.64.0.0', 10],      // Carrier-grade NAT
  ['127.0.0.0', 8],        // Loopback
  ['169.254.0.0', 16],     // Link-local / Cloud metadata (169.254.169.254)
  ['172.16.0.0', 12],      // RFC1918 private
  ['192.0.0.0', 24],       // IETF protocol assignments
  ['192.0.2.0', 24],       // TEST-NET-1
  ['192.168.0.0', 16],     // RFC1918 private
  ['198.18.0.0', 15],      // Benchmark
  ['198.51.100.0', 24],    // TEST-NET-2
  ['203.0.113.0', 24],     // TEST-NET-3
  ['224.0.0.0', 4],        // Multicast
  ['240.0.0.0', 4],        // Reserved / Broadcast
];

/**
 * Returns true if an IPv4 or IPv6 address is private, loopback, link-local, or reserved.
 */
export function isPrivateIp(rawIp) {
  if (!rawIp || typeof rawIp !== 'string') return true;
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');

  const ipVersion = net.isIP(ip);
  if (ipVersion === 4) {
    const ipInt = ipv4ToInt(ip);
    if (ipInt === null) return true;
    return PRIVATE_V4_CIDRS.some(([base, prefix]) => inCidrV4(ipInt, base, prefix));
  }

  if (ipVersion === 6) {
    if (ip === '::' || ip === '::1') return true;

    // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
    const v4Mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (v4Mapped) {
      return isPrivateIp(v4Mapped[1]);
    }
    // Handle hex IPv4-mapped form ::ffff:7f00:1
    const hexMapped = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (hexMapped) {
      const hi = Number.parseInt(hexMapped[1], 16);
      const lo = Number.parseInt(hexMapped[2], 16);
      const v4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return isPrivateIp(v4);
    }

    // ULA fc00::/7 (fc.. or fd..), link-local fe80::/10 (fe8..feb), multicast ff00::/8
    if (/^(fc|fd)[0-9a-f]{2}:/i.test(ip)) return true;
    if (/^fe[89ab][0-9a-f]:/i.test(ip)) return true;
    if (/^ff[0-9a-f]{2}:/i.test(ip)) return true;
    return false;
  }

  // Anything not a valid IP is treated as unsafe
  return true;
}

function matchesAllowlist(hostname, allowedHosts) {
  if (!allowedHosts || allowedHosts.length === 0) return true;
  const host = hostname.toLowerCase();
  return allowedHosts.some((entry) => {
    const rule = entry.toLowerCase();
    if (rule.startsWith('*.')) {
      const suffix = rule.slice(1); // ".example.com"
      return host.endsWith(suffix) || host === rule.slice(2);
    }
    return host === rule;
  });
}

/**
 * Validates that a URL is safe for server-side outbound requests.
 * Throws an Error with code 'SSRF_BLOCKED' if any check fails.
 */
export async function assertSafeUrl(rawUrl, options = {}) {
  const { allowedHosts = null, dnsLookup = dns.lookup, skipDns = false } = options;

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    const err = new Error('Invalid URL syntax.');
    err.code = 'SSRF_BLOCKED';
    err.statusCode = 400;
    throw err;
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    const err = new Error(`Disallowed URL protocol: ${parsed.protocol}`);
    err.code = 'SSRF_BLOCKED';
    err.statusCode = 403;
    throw err;
  }

  if (parsed.username || parsed.password) {
    const err = new Error('Embedded credentials in outbound URLs are not allowed.');
    err.code = 'SSRF_BLOCKED';
    err.statusCode = 403;
    throw err;
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost')
  ) {
    const err = new Error(`Blocked internal hostname: ${hostname}`);
    err.code = 'SSRF_BLOCKED';
    err.statusCode = 403;
    throw err;
  }

  if (!matchesAllowlist(hostname, allowedHosts)) {
    const err = new Error(`Hostname not in allowlist: ${hostname}`);
    err.code = 'SSRF_BLOCKED';
    err.statusCode = 403;
    throw err;
  }

  // Direct IP literal check
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      const err = new Error(`Blocked private/reserved IP address: ${hostname}`);
      err.code = 'SSRF_BLOCKED';
      err.statusCode = 403;
      throw err;
    }
    return parsed;
  }

  if (!skipDns) {
    let addresses;
    try {
      addresses = await dnsLookup(hostname, { all: true });
    } catch {
      const err = new Error(`DNS resolution failed for host: ${hostname}`);
      err.code = 'DNS_FAILED';
      err.statusCode = 502;
      throw err;
    }

    if (!Array.isArray(addresses) || addresses.length === 0) {
      const err = new Error(`No DNS records found for host: ${hostname}`);
      err.code = 'DNS_FAILED';
      err.statusCode = 502;
      throw err;
    }

    for (const record of addresses) {
      if (isPrivateIp(record.address)) {
        const err = new Error(`Hostname resolved to blocked private IP: ${hostname}`);
        err.code = 'SSRF_BLOCKED';
        err.statusCode = 403;
        throw err;
      }
    }
  }

  return parsed;
}
