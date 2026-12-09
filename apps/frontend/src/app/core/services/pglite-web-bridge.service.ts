import { Injectable, OnDestroy } from '@angular/core';
import { PGlite } from '@electric-sql/pglite';

const PGLITE_DATA_DIR = 'idb://nembus-pos';
const WS_CONNECT_TIMEOUT_MS = 10000;

@Injectable({ providedIn: 'root' })
export class PGliteWebBridgeService implements OnDestroy {
  private db: PGlite | null = null;
  private dbInitPromise: Promise<PGlite> | null = null;
  private ws: WebSocket | null = null;
  private activePort = 0;
  private activeToken = '';
  private protocolQueue: Promise<void> = Promise.resolve();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private intentionalDisconnect = false;

  async connectAndInit(port: number, localToken: string): Promise<void> {
    if (!port || !localToken) {
      throw new Error('PGliteWebBridgeService: port and localToken are required');
    }

    const db = await this.ensureDatabase();
    await this.ensureWebSocket(db, port, localToken);

    const initUrl = `http://127.0.0.1:${port}/api/mobile/pglite/init`;
    const resp = await fetch(initUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Local-Engine-Token': localToken,
      },
    });
    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      throw new Error(`PGlite engine init failed (HTTP ${resp.status}): ${text}`);
    }
  }

  disconnect(): void {
    this.intentionalDisconnect = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore close errors
      }
      this.ws = null;
    }
    this.activePort = 0;
    this.activeToken = '';
  }

  ngOnDestroy(): void {
    this.disconnect();
  }

  private async ensureDatabase(): Promise<PGlite> {
    if (this.db) {
      return this.db;
    }
    if (this.dbInitPromise) {
      return this.dbInitPromise;
    }

    this.dbInitPromise = this.createDatabase().finally(() => {
      this.dbInitPromise = null;
    });
    return this.dbInitPromise;
  }

  private async createDatabase(): Promise<PGlite> {
    const [pgliteWasmResp, initdbWasmResp, dataResp] = await Promise.all([
      fetch('assets/pglite/pglite.wasm'),
      fetch('assets/pglite/initdb.wasm'),
      fetch('assets/pglite/pglite.data'),
    ]);
    if (!pgliteWasmResp.ok) {
      throw new Error(`Failed to fetch assets/pglite/pglite.wasm (HTTP ${pgliteWasmResp.status})`);
    }
    if (!initdbWasmResp.ok) {
      throw new Error(`Failed to fetch assets/pglite/initdb.wasm (HTTP ${initdbWasmResp.status})`);
    }
    if (!dataResp.ok) {
      throw new Error(`Failed to fetch assets/pglite/pglite.data (HTTP ${dataResp.status})`);
    }

    const [pgliteWasmBytes, initdbWasmBytes, fsBundle] = await Promise.all([
      pgliteWasmResp.arrayBuffer(),
      initdbWasmResp.arrayBuffer(),
      dataResp.blob(),
    ]);
    const [pgliteWasmModule, initdbWasmModule] = await Promise.all([
      WebAssembly.compile(pgliteWasmBytes),
      WebAssembly.compile(initdbWasmBytes),
    ]);

    const db = await PGlite.create({
      dataDir: PGLITE_DATA_DIR,
      relaxedDurability: true,
      pgliteWasmModule,
      initdbWasmModule,
      fsBundle,
    } as Record<string, unknown>);
    await db.waitReady;
    this.db = db;
    return db;
  }

  private async ensureWebSocket(db: PGlite, port: number, localToken: string): Promise<void> {
    if (
      this.ws &&
      this.ws.readyState === WebSocket.OPEN &&
      this.activePort === port &&
      this.activeToken === localToken
    ) {
      return;
    }

    this.disconnect();
    this.intentionalDisconnect = false;

    const wsUrl = `ws://127.0.0.1:${port}/ws/pglite?token=${encodeURIComponent(localToken)}`;
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';

      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            ws.close();
          } catch {
            // ignore
          }
          reject(new Error(`Timed out connecting PGlite WebSocket to ${wsUrl}`));
        }
      }, WS_CONNECT_TIMEOUT_MS);

      ws.onopen = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          this.ws = ws;
          this.activePort = port;
          this.activeToken = localToken;
          resolve();
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(`PGlite WebSocket connection error on port ${port}`));
        }
      };

      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
          if (!this.intentionalDisconnect && this.activePort > 0 && this.activeToken && this.db) {
            const reconnectPort = this.activePort;
            const reconnectToken = this.activeToken;
            const reconnectDb = this.db;
            this.reconnectTimer = setTimeout(() => {
              this.reconnectTimer = null;
              if (!this.intentionalDisconnect && !this.ws) {
                console.warn('[PGliteWebBridge] WebSocket closed unexpectedly; reconnecting...');
                this.ensureWebSocket(reconnectDb, reconnectPort, reconnectToken).catch((err) => {
                  console.error('[PGliteWebBridge] WebSocket reconnect failed:', err);
                });
              }
            }, 250);
          }
        }
      };

      ws.onmessage = (event: MessageEvent) => {
        if (!(event.data instanceof ArrayBuffer) || event.data.byteLength < 4) {
          return;
        }
        const incoming = new Uint8Array(event.data);
        const reqHeader = incoming.slice(0, 4);
        const pgMsg = incoming.slice(4);

        this.protocolQueue = this.protocolQueue
          .then(async () => {
            let replyBytes: Uint8Array;
            try {
              replyBytes = await db.execProtocolRaw(pgMsg);
            } catch (err) {
              console.error('[PGliteWebBridge] execProtocolRaw error:', err);
              replyBytes = new Uint8Array(0);
            }
            if (ws.readyState !== WebSocket.OPEN) {
              return;
            }
            const frame = new Uint8Array(4 + replyBytes.byteLength);
            frame.set(reqHeader, 0);
            frame.set(replyBytes, 4);
            ws.send(frame.buffer);
          })
          .catch((err) => {
            console.error('[PGliteWebBridge] protocol queue error:', err);
          });
      };
    });
  }
}
