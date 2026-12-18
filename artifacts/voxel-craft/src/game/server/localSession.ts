/**
 * Einzelspieler: GameServer und GameClient im selben Prozess, verbunden über den Loopback-Transport.
 * Derselbe GameServer-Code läuft später auf dem 24/7-Server – dort nur mit WebSocket-Transport.
 */
import { GameClient } from '../client/GameClient';
import type { GameMode } from '../core/protocol';
import { GameServer } from './GameServer';
import { createLoopbackPair } from './transport';
import { worldManagerAccess } from './worldAccess';

export interface LocalSession {
  server: GameServer;
  client: GameClient;
  playerId: string;
  dispose(): void;
}

const TICK_MS = 100;

export function createLocalSession(mode: GameMode): LocalSession {
  const [clientEndpoint, serverEndpoint] = createLoopbackPair();
  const server = new GameServer({
    world: worldManagerAccess,
    allowStateReset: true,
    trustClientMobLoot: true,
    onError: error => console.error('[GameServer]', error),
  });
  const playerId = 'local';
  const client = new GameClient(clientEndpoint);
  server.attach(serverEndpoint, { id: playerId, name: 'Spieler', mode });
  const timer = window.setInterval(() => server.tick(), TICK_MS);
  return {
    server, client, playerId,
    dispose() {
      window.clearInterval(timer);
      client.close();
      server.dispose();
    },
  };
}
