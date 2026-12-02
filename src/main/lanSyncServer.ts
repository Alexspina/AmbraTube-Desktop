import http from 'node:http';
import os from 'node:os';
import { serializePolicyJson } from '../shared/parental/policyJson.js';
import type { LanServerStatus } from '../shared/ipc.js';
import type { ParentalStore } from './storage.js';

/**
 * Built-in read-only HTTP server serving `GET /ambratube-parental.json` on the LAN
 * so AmbraTube Android TV can sync rules directly from the PC without exposing any PIN.
 */
export class LanSyncServer {
  private readonly store: ParentalStore;
  private server: http.Server | null = null;
  private boundPort = 0;
  private lastError: string | undefined;

  constructor(store: ParentalStore) {
    this.store = store;
  }

  async start(port: number): Promise<LanServerStatus> {
    await this.stop();
    this.lastError = undefined;

    return new Promise((resolve) => {
      const server = http.createServer((req, res) => {
        if (req.method !== 'GET') {
          res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Method Not Allowed');
          return;
        }

        const urlPath = (req.url || '/').split('?')[0];
        if (urlPath === '/ambratube-parental.json') {
          const json = serializePolicyJson(this.store.getPolicy());
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store'
          });
          res.end(json);
          return;
        }

        if (urlPath === '/health') {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ status: 'ok', app: 'AmbraTube-Desktop', schemaVersion: 1 }));
          return;
        }

        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
      });

      server.on('error', (err) => {
        this.lastError = err.message;
        this.server = null;
        this.boundPort = 0;
        resolve(this.getStatus());
      });

      server.listen(port, '0.0.0.0', () => {
        this.server = server;
        const addr = server.address();
        this.boundPort = typeof addr === 'object' && addr ? addr.port : port;
        resolve(this.getStatus());
      });
    });
  }

  async stop(): Promise<void> {
    if (!this.server) {
      this.boundPort = 0;
      return;
    }
    const current = this.server;
    this.server = null;
    this.boundPort = 0;
    await new Promise<void>((resolve) => {
      current.close(() => resolve());
    });
  }

  getStatus(): LanServerStatus {
    const running = Boolean(this.server && this.boundPort > 0);
    const port = running ? this.boundPort : this.store.getLanServerPort();
    return {
      enabled: this.store.isLanServerEnabled(),
      running,
      port,
      urls: running ? this.getLanUrls(port) : [],
      error: this.lastError
    };
  }

  private getLanUrls(port: number): string[] {
    const urls: string[] = [];
    const nets = os.networkInterfaces();
    for (const iface of Object.values(nets)) {
      if (!iface) continue;
      for (const addr of iface) {
        if (addr.family === 'IPv4' && !addr.internal) {
          urls.push(`http://${addr.address}:${port}/ambratube-parental.json`);
        }
      }
    }
    if (urls.length === 0) {
      urls.push(`http://127.0.0.1:${port}/ambratube-parental.json`);
    }
    return urls;
  }
}
