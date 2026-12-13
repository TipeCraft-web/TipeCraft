import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import path from "path";

const app: Express = express();
app.set("trust proxy", 1);

// 👇 HIER einfügen (vor pinoHttp, damit die Logs sauber bleiben)
app.get("/health", (_req, res) => {
  res.status(200).send("OK");
});

app.get("/sitemap.xml", (_req, res) => {
  res.header("Content-Type", "application/xml");
  res.send('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://sitemaps.org"><url><loc>https://onrender.com</loc><lastmod>2026-09-17</lastmod><changefreq>weekly</changefreq><priority>1.0</priority></url></urlset>');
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
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get("/api/multiplayer", (_req, res) => {
  res.status(200).json({ status: "signaling-ready" });
});
app.use("/api", router);

// Frontend-Dateien aus voxel-craft ausliefern
const frontendDistPath = path.resolve(import.meta.dirname, "../../voxel-craft/dist/public");
app.use(express.static(frontendDistPath));

// Fallback für React-Router (alle anderen Seiten auf index.html leiten)
app.get("/{*splat}", (_req, res) => {
  res.sendFile(path.join(frontendDistPath, "index.html"));
});

export default app;
