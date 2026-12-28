import { Resolver } from 'node:dns/promises';
import { BlockList, createConnection, isIPv4 } from 'node:net';
import validator from 'validator';

const reserved = new BlockList();
for (const [network, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
]) reserved.addSubnet(network, bits);

const publicIp = address => isIPv4(address) && !reserved.check(address);
const result = (label, status, detail) => ({ label, status, detail });
const unknown = (label, detail) => result(label, 'unknown', detail);
const hostName = name => name.toLowerCase().replace(/\.$/, '');

export function builtinMailConfig(env) {
  if (env.BUILTIN_MAIL_ENABLED !== 'true' || env.OUTBOUNDOS_WORKSPACES?.trim()) return null;
  const hostname = hostName(env.BUILTIN_MAIL_HOSTNAME?.trim() || '');
  const secret = env.BUILTIN_MAIL_BOOTSTRAP_SECRET || '';
  const key = env.LEAD_SYNC_ENCRYPTION_KEY?.trim() || '';
  return {
    hostname: validator.isFQDN(hostname) ? hostname : '',
    ip: publicIp(env.BUILTIN_MAIL_PUBLIC_IP) ? env.BUILTIN_MAIL_PUBLIC_IP : null,
    dnsbl: env.BUILTIN_MAIL_DNSBL === 'true',
    configured: /^[a-f0-9]{64}$/.test(secret) && new Set(secret).size >= 10
      && key.length >= 32 && secret !== key,
  };
}

// Only check a fixed SMTP destination. Stop at TCP connect, before any SMTP commands.
async function outboundPort(dns) {
  const addresses = await dns.resolve4('gmail-smtp-in.l.google.com');
  const host = addresses.find(publicIp);
  if (!host) throw new Error('No public address');
  return new Promise(resolve => {
    const socket = createConnection({ host, port: 25, timeout: 2500 });
    const finish = ok => { socket.destroy(); resolve(ok); };
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.once('timeout', () => finish(false));
  });
}

async function listed(dns, ip, zone) {
  const query = address => dns.resolve4(address.split('.').reverse().join('.') + '.' + zone);
  // A resolver that cannot see a known positive must never report an IP as clear.
  if (!(await query('127.0.0.2')).includes('127.0.0.2')) return null;
  try {
    const replies = await query(ip);
    if (replies.some(value => /^127\.0\.0\.(?:[2-9]|1[01])$/.test(value))) return true;
    return null;
  } catch (error) {
    if (error.code === 'ENOTFOUND') return false;
    return null;
  }
}

export async function checkBuiltinMail(config, {
  dns = new Resolver({ timeout: 1600, tries: 1 }), connect = outboundPort, request = fetch,
} = {}) {
  const { hostname, ip, configured, dnsbl } = config;
  const checks = [];
  const check = async (label, task, fix) => {
    try { return await task(); }
    catch { return unknown(label, fix); }
  };
  const find = async (lookup) => {
    try { return await lookup(); }
    catch (error) {
      if (['ENOTFOUND', 'ENODATA'].includes(error.code)) return [];
      throw error;
    }
  };
  checks.push(configured
    ? result('Setup credentials', 'pass', 'The server has a bootstrap secret and a workspace encryption key.')
    : result('Setup credentials', 'fail', 'Generate a bootstrap secret with openssl rand -hex 32. Set a separate workspace encryption key of at least 32 characters.'));
  checks.push(await check('Stalwart', async () => {
    const response = await request('http://mail:8080/healthz/live', {
      signal: AbortSignal.timeout(2000), redirect: 'error',
    });
    await response.body?.cancel();
    return response.ok
      ? result('Stalwart', 'pass', 'The local server responded. Mailbox access and delivery need separate checks.')
      : result('Stalwart', 'fail', 'Check the mail container health and the private connection to the app.');
  }, 'Start the mail profile and check the private connection to the app.'));
  if (!ip || !hostname) {
    checks.push(result('Public address', 'fail', 'Set a public IPv4 address and a mail hostname in the server configuration.'));
    return checks;
  }
  if (!configured) return checks;
  const [address, reverse, outbound, ...lists] = await Promise.all([
    check('Public address', async () => {
      const records = await find(() => dns.resolve4(hostname));
      if (records.length !== 1 || records[0] !== ip) {
        return result('Public address', 'fail', 'Set one DNS-only A record for ' + hostname + ' pointing to ' + ip + '.');
      }
      const response = await request('https://api.ipify.org/', {
        signal: AbortSignal.timeout(2000), redirect: 'error',
      });
      if (!response.ok) throw new Error('Address check unavailable');
      const detected = (await response.text()).trim();
      if (!publicIp(detected)) throw new Error('Invalid IP result');
      return detected === ip
        ? result('Public address', 'pass', 'The detected IP matches the hostname. Confirm the address is static with your host.')
        : result('Public address', 'fail', 'The app connects from ' + detected + '. Ask your host to check the server’s public IP and network routing.');
    }, 'Check the A record and access to the public IP check.'),
    check('Reverse DNS', async () => {
      const names = await find(() => dns.reverse(ip));
      const matches = names.some(name => hostName(name) === hostname);
      const forward = matches && (await find(() => dns.resolve4(hostname))).includes(ip);
      return forward
        ? result('Reverse DNS', 'pass', 'The IP and hostname resolve to each other.')
        : result('Reverse DNS', 'fail', 'Ask your host to set the PTR for ' + ip + ' to ' + hostname + ' and check its A record.');
    }, 'Ask your host to check reverse DNS for the server IP.'),
    check('Outbound port 25', async () => {
      const ok = await connect(dns);
      return ok
        ? result('Outbound port 25', 'pass', 'The app opened a TCP connection without submitting a message.')
        : result('Outbound port 25', 'fail', 'Ask your host to allow outbound TCP port 25 and check the firewall.');
    }, 'Check DNS and ask your host to confirm outbound TCP port 25.'),
    ...[['Spamhaus ZEN', 'zen.spamhaus.org'], ['Barracuda', 'b.barracudacentral.org']].map(([label, zone]) =>
      check(label, async () => {
        const listedIp = dnsbl ? await listed(dns, ip, zone) : null;
        if (listedIp === null) return unknown(label, 'Use an authorized DNS resolver for this list and enable blocklist checks.');
        return listedIp
          ? result(label, 'fail', 'This IP is listed. Ask your hosting provider to investigate before sending.')
          : result(label, 'pass', 'The list returned no entry for this IP.');
      }, 'Check the resolver’s access to this list and try again.')),
  ]);
  checks.push(address, reverse, outbound, unknown('Inbound port 25',
    'Confirm TCP port 25 is open from another network. A local check cannot prove inbound access.'), ...lists);
  return checks;
}
