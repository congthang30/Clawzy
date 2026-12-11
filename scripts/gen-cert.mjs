import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function getAllLanIps(): string[] {
  const interfaces = os.networkInterfaces();
  const ips: string[] = [];
  for (const name of Object.keys(interfaces)) {
    const list = interfaces[name];
    if (!list) continue;
    for (const iface of list) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

const certsDir = path.resolve(process.cwd(), 'certs');
fs.mkdirSync(certsDir, { recursive: true });

const keyPath = path.join(certsDir, 'key.pem');
const certPath = path.join(certsDir, 'cert.pem');
const confPath = path.join(certsDir, 'openssl.cnf');

const lanIps = getAllLanIps();
const sanEntries = ['DNS:localhost', 'IP:127.0.0.1', ...lanIps.map((ip) => `IP:${ip}`)];

const cnf = `[req]
default_bits = 2048
prompt = no
default_md = sha256
x509_extensions = v3_req
distinguished_name = dn

[dn]
CN = PlushieGrab-LAN

[v3_req]
subjectAltName = ${sanEntries.join(', ')}
`;

fs.writeFileSync(confPath, cnf);

execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-nodes',
    '-days',
    '365',
    '-newkey',
    'rsa:2048',
    '-keyout',
    keyPath,
    '-out',
    certPath,
    '-config',
    confPath,
  ],
  { stdio: 'inherit' }
);

fs.unlinkSync(confPath);
console.log('Generated HTTPS certificate with SANs:', sanEntries.join(', '));
