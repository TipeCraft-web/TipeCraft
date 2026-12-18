/**
 * Transport zwischen Client und GameServer.
 * Der Loopback-Transport verbindet beide im selben Prozess (Einzelspieler); WebSocket/Worker-Adapter
 * implementieren dieselbe Schnittstelle und folgen in späteren Schritten.
 */
export interface Endpoint {
  send(message: unknown): void;
  onMessage(handler: (message: unknown) => void): void;
  close(): void;
}

class LoopbackEndpoint implements Endpoint {
  peer: LoopbackEndpoint | null = null;
  private handler: ((message: unknown) => void) | null = null;
  private closed = false;

  send(message: unknown): void {
    const peer = this.peer;
    if (this.closed || !peer || peer.closed) return;
    // Kopie wie auf einer echten Leitung: keine gemeinsamen Referenzen zwischen Client und Server
    const copy = structuredClone(message);
    queueMicrotask(() => {
      if (!peer.closed) peer.handler?.(copy);
    });
  }

  onMessage(handler: (message: unknown) => void): void {
    this.handler = handler;
  }

  close(): void {
    this.closed = true;
  }
}

/** Gibt [Client-Seite, Server-Seite] zurück. */
export function createLoopbackPair(): [Endpoint, Endpoint] {
  const client = new LoopbackEndpoint();
  const server = new LoopbackEndpoint();
  client.peer = server;
  server.peer = client;
  return [client, server];
}
