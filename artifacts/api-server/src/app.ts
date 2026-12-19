import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import path from "path";
import zlib from "node:zlib";
import fs from "node:fs";

const app: Express = express();
app.set("trust proxy", 1);

// 1. Health- & Sitemap-Endpunkte
app.get("/health", (_req, res) => {
  res.status(200).send("OK");
});

app.get("/sitemap.xml", (_req, res) => {
  res.header("Content-Type", "application/xml");
  res.header("Cache-Control", "public, max-age=86400");
  res.send(
    '<?xml version="1.0" encoding="UTF-8"?>' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      "<url><loc>https://tipecraft.onrender.com/</loc><lastmod>2026-12-19</lastmod><changefreq>weekly</changefreq><priority>1.0</priority></url>" +
      "</urlset>"
  );
});

// 2. Eingebaute Gzip/Brotli-Komprimierung (nur für große Antworten, sicher für res.json & API)
app.use((req, res, next) => {
  const acceptEncoding = req.headers["accept-encoding"] || "";
  const originalEnd = res.end.bind(res);

  res.end = function (chunk?: unknown, encodingOrCb?: BufferEncoding | (() => void), cb?: () => void) {
    if (
      res.headersSent ||
      !chunk ||
      res.getHeader("Content-Encoding") ||
      req.path.startsWith("/api/")
    ) {
      return originalEnd(chunk as never, encodingOrCb as never, cb);
    }

    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    if (buf.length < 2048) {
      return originalEnd(chunk as never, encodingOrCb as never, cb);
    }

    if (acceptEncoding.includes("br")) {
      res.setHeader("Content-Encoding", "br");
      res.setHeader("Vary", "Accept-Encoding");
      res.removeHeader("Content-Length");
      const compressed = zlib.brotliCompressSync(buf, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
      });
      return originalEnd(compressed, cb);
    }

    if (acceptEncoding.includes("gzip")) {
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Vary", "Accept-Encoding");
      res.removeHeader("Content-Length");
      const compressed = zlib.gzipSync(buf, { level: 6 });
      return originalEnd(compressed, cb);
    }

    return originalEnd(chunk as never, encodingOrCb as never, cb);
  };

  next();
});

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
app.use(express.json({ limit: "256kb" }));
app.use(express.urlencoded({ extended: true, limit: "256kb" }));

app.get("/api/multiplayer", (_req, res) => {
  res.status(200).json({ status: "signaling-ready" });
});
app.use("/api", router);

// 3. Frontend-Dateien mit On-the-Fly-Komprimierung & Browser-Caching ausliefern
const frontendDistPath = path.resolve(import.meta.dirname, "../../voxel-craft/dist/public");
const compressedAssetCache = new Map<string, { br?: Buffer; gzip?: Buffer; contentType: string }>();

const MIME_TYPES: Record<string, string> = {
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
};

app.get("/assets/{*splat}", (req, res, next) => {
  const safeRelPath = path.normalize(req.path).replace(/^(\.\.(\/|\\|$))+/, "");
  const filePath = path.join(frontendDistPath, safeRelPath);
  if (!filePath.startsWith(frontendDistPath) || !fs.existsSync(filePath)) {
    return next();
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext];
  if (!contentType) {
    return next();
  }

  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.setHeader("Content-Type", contentType);
  res.setHeader("Vary", "Accept-Encoding");

  let cached = compressedAssetCache.get(filePath);
  if (!cached) {
    const raw = fs.readFileSync(filePath);
    cached = {
      contentType,
      br: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }),
      gzip: zlib.gzipSync(raw, { level: 6 }),
    };
    compressedAssetCache.set(filePath, cached);
  }

  const acceptEncoding = req.headers["accept-encoding"] || "";
  if (acceptEncoding.includes("br") && cached.br) {
    res.setHeader("Content-Encoding", "br");
    return res.end(cached.br);
  }
  if (acceptEncoding.includes("gzip") && cached.gzip) {
    res.setHeader("Content-Encoding", "gzip");
    return res.end(cached.gzip);
  }

  return next();
});

app.use(
  express.static(frontendDistPath, {
    maxAge: "1d",
    etag: true,
  }),
);

app.get("/{*splat}", (_req, res) => {
  res.setHeader("Cache-Control", "no-cache");
  res.sendFile(path.join(frontendDistPath, "index.html"));
});

export default app;

