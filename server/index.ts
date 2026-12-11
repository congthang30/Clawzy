import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import QRCode from 'qrcode';
import { WebSocketServer } from 'ws';
import { RoomManager } from './RoomManager.ts';

const PORT = Number(process.env.PORT || 3001);
const IS_PROD = process.env.NODE_ENV === 'production';
const USE_HTTPS = process.env.HTTPS === 'true';

function getLanIpAddress(): string {
  const interfaces = os.networkInterfaces();
  const scored: { address: string; score: number }[] = [];

  for (const name of Object.keys(interfaces)) {
    const list = interfaces[name];
    if (!list) continue;
    const lowerName = name.toLowerCase();
    const isVirtual =
      lowerName.startsWith('docker') ||
      lowerName.startsWith('veth') ||
      lowerName.startsWith('br-') ||
      lowerName.startsWith('virbr') ||
      lowerName.startsWith('vmnet') ||
      lowerName.startsWith('tun') ||
      lowerName.startsWith('tap');

    for (const iface of list) {
      if (iface.family === 'IPv4' && !iface.internal) {
        let score = 0;
        if (!isVirtual) score += 100;
        if (iface.address.startsWith('192.168.')) score += 30;
        else if (iface.address.startsWith('10.')) score += 20;
        else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(iface.address)) score += 10;
        scored.push({ address: iface.address, score });
      }
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.address || '127.0.0.1';
}

function buildControllerUrl(req: express.Request, roomId: string): string {
  const lanIp = getLanIpAddress();
  const clientHost = typeof req.query.clientHost === 'string' ? req.query.clientHost : '';
  const rawHost =
    clientHost || req.headers['x-forwarded-host'] || req.headers.host || `${lanIp}:${PORT}`;
  const hostStr = Array.isArray(rawHost) ? rawHost[0] : rawHost;
  const proto =
    USE_HTTPS || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';

  // Extract port from host header (e.g. localhost:5173 -> port 5173)
  const colonIdx = hostStr.lastIndexOf(':');
  const hostname = colonIdx !== -1 ? hostStr.slice(0, colonIdx) : hostStr;
  const portPart = colonIdx !== -1 ? hostStr.slice(colonIdx) : '';

  // Never put localhost or 127.0.0.1 in the QR URL so phones on LAN can connect
  const isLocal =
    hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  const targetHost = isLocal ? `${lanIp}${portPart}` : hostStr;

  return `${proto}://${targetHost}/controller?room=${encodeURIComponent(roomId)}`;
}

const app = express();
app.use(express.json());

const roomManager = new RoomManager();

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, lanIp: getLanIpAddress() });
});

app.get('/api/rooms/:roomId', (req, res) => {
  const info = roomManager.getRoomInfo(req.params.roomId);
  res.json(info);
});

app.get('/api/qr', async (req, res) => {
  const roomId = String(req.query.room || '').trim().toUpperCase();
  if (!roomId) {
    res.status(400).json({ error: 'Missing room query parameter' });
    return;
  }
  const url = buildControllerUrl(req, roomId);
  try {
    const dataUrl = await QRCode.toDataURL(url, {
      margin: 2,
      width: 240,
      color: {
        dark: '#1e1b4b',
        light: '#ffffff',
      },
    });
    res.json({ url, dataUrl, lanIp: getLanIpAddress() });
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate QR code', detail: String(err) });
  }
});

if (IS_PROD) {
  const distDir = path.resolve(process.cwd(), 'dist');
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

let server: http.Server | https.Server;
if (USE_HTTPS) {
  const keyPath = path.resolve(process.cwd(), 'certs', 'key.pem');
  const certPath = path.resolve(process.cwd(), 'certs', 'cert.pem');
  server = https.createServer(
    {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath),
    },
    app
  );
} else {
  server = http.createServer(app);
}
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  roomManager.registerSocket(ws);

  ws.on('message', (data) => {
    roomManager.handleMessage(ws, data.toString());
  });

  ws.on('close', () => {
    roomManager.unregisterSocket(ws);
  });

  ws.on('error', () => {
    roomManager.unregisterSocket(ws);
  });
});

// Sweep expired rooms every 60s
setInterval(() => {
  roomManager.sweepExpired();
}, 60_000);

server.listen(PORT, '0.0.0.0', () => {
  const scheme = USE_HTTPS ? 'https' : 'http';
  console.log(
    `[PLUSHIE GRAB Server] Listening on ${scheme}://0.0.0.0:${PORT} (LAN IP: ${getLanIpAddress()})`
  );
});
