import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { randomUUID, randomBytes } from "node:crypto";

const DATA_DIR = join(process.cwd(), "data");
const ROOMS_FILE = join(DATA_DIR, "rooms.json");
const MSG_DIR = join(DATA_DIR, "messages");

function ensureStore() {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(MSG_DIR)) mkdirSync(MSG_DIR, { recursive: true });
  if (!existsSync(ROOMS_FILE)) writeFileSync(ROOMS_FILE, JSON.stringify({ rooms: {} }, null, 2), "utf8");
}

function readJson(file, fallback) {
  try { return JSON.parse(readFileSync(file, "utf8")); } catch { return fallback; }
}
function writeJson(file, data) {
  const tmp = file + ".tmp";
  writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  renameSync(tmp, file);
}

function loadRooms() { ensureStore(); return readJson(ROOMS_FILE, { rooms: {} }); }
function saveRooms(data) { ensureStore(); writeJson(ROOMS_FILE, data); }
function msgFile(roomId) { return join(MSG_DIR, `${roomId}.json`); }
function loadMessages(roomId) { ensureStore(); return readJson(msgFile(roomId), { messages: [] }); }
function saveMessages(roomId, data) { ensureStore(); writeJson(msgFile(roomId), data); }

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

async function readBody(req, limit = 256 * 1024) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > limit) throw Object.assign(new Error("too_large"), { status: 413 });
  }
  try { return JSON.parse(raw || "{}"); } catch { throw Object.assign(new Error("bad_json"), { status: 400 }); }
}

function makeId() { return randomBytes(9).toString("base64url"); }
function now() { return new Date().toISOString(); }

function sanitizeName(name) {
  return String(name ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, 60);
}
function sanitizeText(text) {
  return String(text ?? "").replace(/\r\n?/g, "\n").trim().slice(0, 4000);
}

// --- SSE clients per room ---
const roomClients = new Map(); // roomId -> Set<res>
function addClient(roomId, res) {
  if (!roomClients.has(roomId)) roomClients.set(roomId, new Set());
  roomClients.get(roomId).add(res);
}
function removeClient(roomId, res) {
  const set = roomClients.get(roomId);
  if (!set) return;
  set.delete(res);
  if (set.size === 0) roomClients.delete(roomId);
}
function publish(roomId, event, data) {
  const set = roomClients.get(roomId);
  if (!set) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of set) {
    try { res.write(payload); } catch {}
  }
}

function getRoomOr404(res, roomId) {
  const db = loadRooms();
  const room = db.rooms[roomId];
  if (!room) { sendJson(res, 404, { error: "Комната не найдена." }); return null; }
  return { db, room };
}

function publicRoom(room) {
  return { id: room.id, name: room.name, createdAt: room.createdAt, ownerName: room.ownerName || "Владелец" };
}

function getPublicSiteUrl() {
  const envUrl = String(process.env.PUBLIC_SITE_URL || process.env.SITE_URL || "").trim();
  return envUrl.replace(/\/+$/, "");
}

export async function chatHandler(req, res) {
  const rawUrl = req.originalUrl || req.url || "/";
  const url = new URL(rawUrl, `http://${req.headers.host ?? "localhost"}`);
  // Support both direct mounting (/api/chat/...) and middleware mounting (prefix stripped).
  let path = url.pathname;
  if (!path.startsWith("/api/chat")) {
    // mounted at /api/chat, so req.url is like /rooms or /rooms/:id
    path = "/api/chat" + (path === "/" ? "" : path);
  }

  // GET /api/chat/config
  if (req.method === "GET" && path === "/api/chat/config") {
    sendJson(res, 200, { publicSiteUrl: getPublicSiteUrl() });
    return;
  }

  // POST /api/chat/rooms  { ownerToken, ownerName, name }
  if (req.method === "POST" && path === "/api/chat/rooms") {
    let body;
    try { body = await readBody(req); } catch (e) { sendJson(res, e.status || 400, { error: e.message === "too_large" ? "Слишком большой запрос." : "Некорректный JSON." }); return; }
    const ownerToken = String(body.ownerToken || "").trim() || randomBytes(16).toString("hex");
    const ownerName = sanitizeName(body.ownerName) || "Я";
    const name = sanitizeName(body.name) || "Чат со мной";

    const db = loadRooms();
    // If this owner already has a room with same name, return it (idempotent)
    const existing = Object.values(db.rooms).find((r) => r.ownerToken === ownerToken && r.name === name);
    if (existing) {
      sendJson(res, 200, { room: publicRoom(existing), ownerToken, roomId: existing.id, reused: true });
      return;
    }

    const id = makeId();
    const room = { id, ownerToken, ownerName, name, createdAt: now() };
    db.rooms[id] = room;
    saveRooms(db);
    saveMessages(id, { messages: [] });
    sendJson(res, 201, { room: publicRoom(room), ownerToken, roomId: id, reused: false });
    return;
  }

  // GET /api/chat/rooms?ownerToken=...
  if (req.method === "GET" && path === "/api/chat/rooms") {
    const ownerToken = String(url.searchParams.get("ownerToken") || "").trim();
    if (!ownerToken) { sendJson(res, 400, { error: "ownerToken обязателен." }); return; }
    const db = loadRooms();
    const rooms = Object.values(db.rooms)
      .filter((r) => r.ownerToken === ownerToken)
      .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))
      .map((r) => {
        const msgs = loadMessages(r.id).messages || [];
        const last = msgs[msgs.length - 1] || null;
        return { ...publicRoom(r), lastMessage: last ? { text: last.text, from: last.from, createdAt: last.createdAt } : null, messageCount: msgs.length };
      });
    sendJson(res, 200, { rooms });
    return;
  }

  // Routes: /api/chat/rooms/:roomId...
  const m = path.match(/^\/api\/chat\/rooms\/([^/]+)(?:\/(messages|stream))?$/);
  if (!m) { sendJson(res, 404, { error: "Not found" }); return; }
  const roomId = decodeURIComponent(m[1]);
  const sub = m[2] || "";

  // GET /api/chat/rooms/:roomId
  if (req.method === "GET" && !sub) {
    const found = getRoomOr404(res, roomId);
    if (!found) return;
    sendJson(res, 200, { room: publicRoom(found.room) });
    return;
  }

  // GET /api/chat/rooms/:roomId/messages
  if (req.method === "GET" && sub === "messages") {
    const found = getRoomOr404(res, roomId);
    if (!found) return;
    const data = loadMessages(roomId);
    sendJson(res, 200, { messages: data.messages || [] });
    return;
  }

  // POST /api/chat/rooms/:roomId/messages { from: "owner"|"guest", name, text }
  if (req.method === "POST" && sub === "messages") {
    const found = getRoomOr404(res, roomId);
    if (!found) return;
    let body;
    try { body = await readBody(req); } catch (e) { sendJson(res, e.status || 400, { error: e.message === "too_large" ? "Слишком большое сообщение." : "Некорректный JSON." }); return; }
    const text = sanitizeText(body.text);
    if (!text) { sendJson(res, 400, { error: "Сообщение не может быть пустым." }); return; }

    const from = body.from === "owner" ? "owner" : "guest";
    const name = sanitizeName(body.name) || (from === "owner" ? (found.room.ownerName || "Я") : "Гость");

    // simple owner auth: if from=owner, require matching ownerToken
    if (from === "owner") {
      const token = String(body.ownerToken || "").trim();
      if (!token || token !== found.room.ownerToken) { sendJson(res, 403, { error: "Нет доступа." }); return; }
    }

    const msg = { id: makeId(), from, name, text, createdAt: now() };
    const data = loadMessages(roomId);
    data.messages = data.messages || [];
    data.messages.push(msg);
    // limit history size
    if (data.messages.length > 500) data.messages = data.messages.slice(-500);
    saveMessages(roomId, data);

    // update room updatedAt
    const db = loadRooms();
    if (db.rooms[roomId]) { db.rooms[roomId].updatedAt = msg.createdAt; saveRooms(db); }

    publish(roomId, "message", msg);
    sendJson(res, 201, { message: msg });
    return;
  }

  // GET /api/chat/rooms/:roomId/stream  (SSE)
  if (req.method === "GET" && sub === "stream") {
    const found = getRoomOr404(res, roomId);
    if (!found) return;
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.write(`event: ready\ndata: ${JSON.stringify({ ok: true, roomId })}\n\n`);
    addClient(roomId, res);
    const ping = setInterval(() => {
      try { res.write(`: ping\n\n`); } catch {}
    }, 25000);
    req.on("close", () => { clearInterval(ping); removeClient(roomId, res); });
    return;
  }

  sendJson(res, 405, { error: "Method not allowed" });
}
