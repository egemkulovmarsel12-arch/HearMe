import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";

import { ttsHandler, voicesHandler } from "./server/tts.mjs";
import { correctHandler } from "./server/correct.mjs";
import { polishHandler } from "./server/polish.mjs";
import { chatHandler } from "./server/chat.mjs";

// Загружаем .env для продакшн-запуска (Node 21.7+). В dev-режиме это делает Vite.
try {
  process.loadEnvFile?.(".env");
} catch {
  // .env не обязателен, если переменные заданы в окружении.
}

const DIST_DIR = resolve("dist");
const PORT = Number(process.env.PORT) || 4173;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

    if (url.pathname === "/api/tts") {
      await ttsHandler(req, res);
      return;
    }

    if (url.pathname === "/api/voices") {
      await voicesHandler(req, res);
      return;
    }

    if (url.pathname === "/api/correct") {
      await correctHandler(req, res);
      return;
    }

    if (url.pathname === "/api/polish") {
      await polishHandler(req, res);
      return;
    }

    if (url.pathname === "/api/chat" || url.pathname.startsWith("/api/chat/")) {
      await chatHandler(req, res);
      return;
    }

    let pathname = decodeURIComponent(url.pathname);
    if (pathname === "/") pathname = "/index.html";

    const filePath = resolve(DIST_DIR, "." + pathname);
    if (filePath !== DIST_DIR && !filePath.startsWith(DIST_DIR + sep)) {
      res.statusCode = 403;
      res.end("Forbidden");
      return;
    }

    let body;
    try {
      body = await readFile(filePath);
    } catch {
      // SPA fallback: любой неизвестный путь отдаёт index.html.
      if (extname(pathname)) {
        res.statusCode = 404;
        res.end("Not Found");
        return;
      }
      body = await readFile(join(DIST_DIR, "index.html"));
      pathname = "/index.html";
    }

    res.statusCode = 200;
    res.setHeader("Content-Type", MIME[extname(pathname)] ?? "application/octet-stream");
    res.end(body);
  } catch (error) {
    console.error("[server] request failed:", error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.end("Internal Server Error");
    } else {
      res.destroy(error);
    }
  }
});

server.listen(PORT, () => {
  console.log(`Сервер запущен: http://localhost:${PORT}`);
  console.log(
    process.env.ELEVENLABS_API_KEY
      ? "ELEVENLABS_API_KEY: задан"
      : "ELEVENLABS_API_KEY: НЕ задан — озвучка вернёт ошибку",
  );
});
