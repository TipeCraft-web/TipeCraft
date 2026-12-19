import app from "./app";
import { logger } from "./lib/logger";
import { createServer } from "node:http";
import * as signalingModule from "./lib/multiplayerSignaling";
import { initializeAccountStore } from "./lib/accountStore";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const server = createServer(app);

// OPTIMIERUNG: Verbindungen länger offen halten -> spart wiederholte TLS-Handshakes & Bandbreite
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

await initializeAccountStore();
const signalingServer = signalingModule.attachMultiplayerSignaling(server);

server.listen(port, () => {
  logger.info({ port }, "Server listening");
});

let isShuttingDown = false;
const shutdown = async () => {
  if (isShuttingDown) return;
  isShuttingDown = true;

  logger.info("Server shutting down, closing connections...");
  for (const client of signalingServer.clients) {
    client.close(1001, "Server shutting down");
  }
  signalingServer.close();

  // Falls vorhanden, 24/7-Welt vor dem Beenden noch schnell in Turso sichern
  const maybeFlush = (signalingModule as { flushDedicatedWorldOnShutdown?: () => Promise<void> })
    .flushDedicatedWorldOnShutdown;
  if (typeof maybeFlush === "function") {
    try {
      await maybeFlush();
    } catch (err) {
      logger.error({ err }, "Fehler beim finalen Speichern der Welt");
    }
  }

  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 4000).unref();
};

process.once("SIGTERM", () => void shutdown());
process.once("SIGINT", () => void shutdown());
