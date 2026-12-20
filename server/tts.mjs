import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";

import { EdgeTTS } from "@andresaya/edge-tts";
import { prepareRussianTextForTts } from "./tts-preprocess.mjs";

const ELEVENLABS_URL = "https://api.elevenlabs.io/v1/text-to-speech";
const ELEVENLABS_VOICES_URL = "https://api.elevenlabs.io/v1/voices";
const DEFAULT_ELEVENLABS_MODEL = "eleven_flash_v2_5";
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB

// ??????? in-memory ??? ????? (???????? ???????). ???? = ?????+??????+?????????+?????.
const ttsCache = new Map();
const TTS_CACHE_MAX = 60;
function cacheKey(obj) {
  return JSON.stringify(obj);
}
function cacheGet(key) {
  const v = ttsCache.get(key);
  if (!v) return null;
  // ????????? ??????? (LRU-lite)
  ttsCache.delete(key);
  ttsCache.set(key, v);
  return v;
}
function cacheSet(key, value) {
  if (ttsCache.has(key)) ttsCache.delete(key);
  ttsCache.set(key, value);
  while (ttsCache.size > TTS_CACHE_MAX) {
    const first = ttsCache.keys().next().value;
    ttsCache.delete(first);
  }
}

const EDGE_VOICES = [
  { id: "ru-RU-DmitryNeural", name: "??????? - ???????", gender: "male" },
  { id: "ru-RU-SvetlanaNeural", name: "???????? - ???????", gender: "female" },
];
const DEFAULT_EDGE_VOICE = "ru-RU-DmitryNeural";

// Default voice is resolved dynamically from the account's available voices.
// Avoid hardcoding a Voice Library ID (free tier may block it via API).

const EDGE_OUTPUT_FORMAT = "audio-24khz-96kbitrate-mono-mp3";
// Edge синтезирует до ~10 минут аудио за запрос; 900 символов — безопасный кусок.
const EDGE_CHUNK_CHARS = 900;
const EMOTION_LEVELS = new Set(["calm", "expressive", "emotional"]);

const POSITIVE_WORDS =
  /(отличн|прекрасн|замечательн|здоров|супер|класс|круто|радост|счаст|люблю|обожаю|поздравля|ура|молодец|спасибо|благодар|восторг|успех|побед|лучш)/iu;
const NEGATIVE_WORDS =
  /(ужас|плох|груст|печал|злюсь|злост|ненавиж|проблем|бед[аоу]|увы|к сожалению|больно|страшн|тревог|устал|скучн|разочаров)/iu;

const ENV_PATH = fileURLToPath(new URL("../.env", import.meta.url));
let cachedEnv = { mtimeMs: -1, values: {} };

function parseDotEnv(source) {
  const values = {};
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z0-9_.-]+)\s*=\s*(.*)\s*$/);
    if (!match || line.trimStart().startsWith("#")) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

// Читаем .env на каждом запросе (с кэшем по mtime), чтобы добавленный ключ
// начинал работать без ручного перезапуска сервера.
function readDotEnv() {
  try {
    const stat = statSync(ENV_PATH);
    if (stat.mtimeMs !== cachedEnv.mtimeMs) {
      cachedEnv = { mtimeMs: stat.mtimeMs, values: parseDotEnv(readFileSync(ENV_PATH, "utf8")) };
    }
    return cachedEnv.values;
  } catch {
    return {};
  }
}

function getEnv(name) {
  const fromProcess = process.env[name];
  if (fromProcess && fromProcess.trim()) return fromProcess.trim();
  return (readDotEnv()[name] ?? "").trim();
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function resolveEdgeVoice(requestedVoice) {
  if (EDGE_VOICES.some((voice) => voice.id === requestedVoice)) return requestedVoice;
  return "ru-RU-SvetlanaNeural";
}

let cachedAccountVoice = { key: "", value: "", at: 0 };

function pickBestVoiceId(voices) {
  const list = Array.isArray(voices) ? voices : [];
  const norm = (v) => String(v || "").toLowerCase().trim();
  const isRu = (v) => {
    const labels = v?.labels || {};
    const lang = norm(labels.language);
    const accent = norm(labels.accent);
    const name = norm(v?.name);
    const desc = norm(labels.description);
    // Exact language labels/codes only (avoid false positives like "true", "russian_blue", etc.)
    const langTokens = lang.split(/[\s,;|/()\[\]-]+/).filter(Boolean);
    const accentTokens = accent.split(/[\s,;|/()\[\]-]+/).filter(Boolean);
    const hasRuCode = langTokens.includes("ru") || langTokens.includes("ru-ru") || accentTokens.includes("ru") || accentTokens.includes("ru-ru");
    const hasRussianWord = langTokens.includes("russian") || accentTokens.includes("russian") || lang === "russian" || accent === "russian";
    const hasCyrillicHint = /[\u0400-\u04FF]/.test(String(v?.name || "")) || desc.includes("russian");
    return hasRuCode || hasRussianWord || hasCyrillicHint || name.includes("russian");
  };

  const allowedCategory = (v) => {
    const cat = norm(v?.category);
    // Never pick library/shared voices (not safe for free API).
    if (cat === "shared" || cat === "library") return false;
    return true;
  };

  const score = (v) => {
    let sScore = 0;
    const cat = norm(v?.category);
    if (isRu(v)) sScore += 100;
    if (cat === "premade") sScore += 40;
    if (cat === "professional" || cat === "generated" || cat === "cloned") sScore += 10;
    if (cat === "shared" || cat === "library") sScore -= 1000;
    return sScore;
  };

  const candidates = [...list].filter((v) => v?.voice_id && allowedCategory(v));
  candidates.sort((a, b) => score(b) - score(a));
  return candidates[0]?.voice_id || "";
}

async function resolveElevenVoiceId(requestedVoiceId, apiKey) {
  const explicit = typeof requestedVoiceId === "string" ? requestedVoiceId.trim() : "";
  if (explicit) return explicit;
  const configured = getEnv("ELEVENLABS_VOICE_ID");
  if (configured) return configured;

  const now = Date.now();
  if (cachedAccountVoice.key === apiKey && cachedAccountVoice.value && (now - cachedAccountVoice.at) < 10 * 60 * 1000) {
    return cachedAccountVoice.value;
  }

  try {
    const upstream = await fetch(ELEVENLABS_VOICES_URL, {
      headers: { "xi-api-key": apiKey, Accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    });
    if (upstream.ok) {
      const data = await upstream.json();
      const picked = pickBestVoiceId(data?.voices);
      if (picked) {
        cachedAccountVoice = { key: apiKey, value: picked, at: now };
        console.log("[api/tts] Using ElevenLabs account voice:", picked);
        return picked;
      }
    }
  } catch (e) {
    console.warn("[api/tts] Could not resolve account voice:", e?.message || e);
  }

  // Last-resort premade fallback ID; if unavailable the handler will fall back to Edge TTS.
  return "21m00Tcm4TlvDq8ikWAM";
}

function detectLanguageCode(text) {
  const cyrillic = (text.match(/[\u0400-\u04FF]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  if (cyrillic > 0 && cyrillic >= latin) return "ru";
  if (latin > 0) return "en";
  return undefined;
}

function getElevenLabsModel() {
  return getEnv("ELEVENLABS_MODEL_ID") || DEFAULT_ELEVENLABS_MODEL;
}

function getElevenLabsVoiceSettings() {
  // ??? ???????? ????? ?? ???????? similarity_boost, ????? ?????????? ?????????.
  return {
    stability: 0.5,
    similarity_boost: 0.75,
    style: 0.2,
    use_speaker_boost: true,
  };
}

export function normalizeForSpeech(text) {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\.{3,}/g, "…")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, " ")
    .trim();
}

// Отдаём нейросети целые фрагменты текста: она сама правильно интонирует
// запятые, вопросы, восклицания и многоточия. Режем только очень длинный текст.
export function splitForEdge(text) {
  const normalized = normalizeForSpeech(text);
  if (!normalized) return [];
  if (normalized.length <= EDGE_CHUNK_CHARS) return [normalized];

  const sentences = normalized.match(/[^.!?…]+[.!?…]*["»”'`)\]]*/gu) ?? [normalized];
  const chunks = [];
  let current = "";

  for (const sentence of sentences) {
    const piece = sentence.trim();
    if (!piece) continue;

    if (current && current.length + piece.length + 1 > EDGE_CHUNK_CHARS) {
      chunks.push(current);
      current = piece;
    } else {
      current = current ? `${current} ${piece}` : piece;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function signed(value, unit) {
  const rounded = Math.round(value);
  return `${rounded >= 0 ? "+" : ""}${rounded}${unit}`;
}

// Edge принимает максимум 2 элемента <prosody> в одном SSML, поэтому
// эмоцию задаём одной проценой на весь фрагмент текста.
function profileFor(text, emotion, speed = 1) {
  let pitch = 0;
  let rate = 0;
  let volume = 0;

  if (text.includes("!")) {
    pitch += 6;
    rate += 5;
    volume += 6;
  }
  if (text.includes("?")) {
    pitch += 3;
    rate += 2;
    volume += 1;
  }
  if (text.includes("…") || text.includes("...")) {
    pitch -= 2;
    rate -= 6;
    volume -= 1;
  }

  if (POSITIVE_WORDS.test(text)) {
    pitch += 2;
    rate += 2;
    volume += 2;
  } else if (NEGATIVE_WORDS.test(text)) {
    pitch -= 2;
    rate -= 6;
    volume -= 1;
  }

  const factor = emotion === "emotional" ? 1.6 : emotion === "calm" ? 0.3 : 1;
  const rateBoost = (speed - 1) * 40; // 0.75 -> -10%, 1 -> 0%, 1.25 -> +10%

  return {
    pitch: signed(clamp(pitch * factor, -30, 30), "Hz"),
    rate: signed(clamp(rate * factor + rateBoost, -35, 35), "%"),
    volume: signed(clamp(volume * factor, -25, 25), "%"),
  };
}

function escapeXml(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function buildSsml(voice, text, prosody) {
  return (
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" ` +
    `xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="ru-RU">` +
    `<voice name="${voice}"><prosody pitch="${prosody.pitch}" rate="${prosody.rate}" volume="${prosody.volume}">${escapeXml(text)}</prosody></voice></speak>`
  );
}

// Библиотека экранирует текст и не даёт собрать свой SSML, поэтому подменяем
// построитель SSML: так вся эмоциональная просодия уходит одним запросом.
class ExpressiveEdgeTTS extends EdgeTTS {
  constructor(ssml) {
    super();
    this.customSsml = ssml;
  }

  buildSSML() {
    return this.customSsml;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function synthesizeWithEdge(text, requestedVoice, res, emotionValue, speedValue) {
  const voice = resolveEdgeVoice(requestedVoice);
  const emotion = EMOTION_LEVELS.has(emotionValue) ? emotionValue : "expressive";
  const speed = typeof speedValue === "number" && Number.isFinite(speedValue)
    ? Math.min(1.5, Math.max(0.75, speedValue))
    : 1;
  // ???????????? ??? ??????? ? ?????? ??? TTS, ?? ??? UI.
  const ttsText = detectLanguageCode(text) === "ru" ? prepareRussianTextForTts(text) : text;
  try {
    const chunks = splitForEdge(ttsText);
    if (!chunks.length) throw new Error("Пустой текст после нормализации");

    const buffers = [];
    for (const chunk of chunks) {
      const prosody = profileFor(chunk, emotion, speed);
      let lastError;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const tts = new ExpressiveEdgeTTS(buildSsml(voice, chunk, prosody));
          const result = await tts.generate(chunk, voice, {
            outputFormat: EDGE_OUTPUT_FORMAT,
          });
          const buffer = Buffer.from(result.audio);
          if (buffer.length) buffers.push(buffer);
          lastError = null;
          break;
        } catch (err) {
          lastError = err;
          const status = err?.status ?? err?.cause?.status;
          if (status === 429 && attempt < 2) {
            await sleep(1200 * (attempt + 1));
            continue;
          }
          throw err;
        }
      }
      if (lastError) throw lastError;
    }

    const buffer = Buffer.concat(buffers);
    if (!buffer.length) throw new Error("Edge TTS вернул пустое аудио");

    res.statusCode = 200;
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Content-Length", buffer.length);
    res.setHeader("Cache-Control", "no-store");
    res.end(buffer);
  } catch (error) {
    console.error("[api/tts] Edge TTS failed:", error);
    const status = error?.status ?? error?.cause?.status;
    if (status === 429) {
      sendJson(res, 429, {
        error:
          "Сервис озвучки временно ограничил частоту запросов (429). Подождите несколько секунд и попробуйте ещё раз.",
      });
      return;
    }
    sendJson(res, 502, {
      error:
        "Не удалось синтезировать речь через Edge TTS. Проверьте подключение к интернету или добавьте ELEVENLABS_API_KEY в .env.",
    });
  }
}

/**
 * Общий серверный обработчик /api/tts.
 * GET  — какой движок активен и какие голоса доступны.
 * POST — { text, voice? } для Edge TTS или { text, voiceId? } для ElevenLabs.
 *
 * API-ключ никогда не попадает на клиент: браузер общается только с этим эндпоинтом.
 */
export async function voicesHandler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    sendJson(res, 405, { error: "Метод не поддерживается. Используйте GET." });
    return;
  }

  const apiKey = getEnv("ELEVENLABS_API_KEY");
  if (!apiKey) {
    sendJson(res, 200, { voices: [], engine: "edge" });
    return;
  }

  try {
    const upstream = await fetch(ELEVENLABS_VOICES_URL, {
      headers: { "xi-api-key": apiKey, Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    if (!upstream.ok) {
      const details = await upstream.text().catch(() => "");
      sendJson(res, upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502, {
        error: "Не удалось получить список голосов ElevenLabs.",
        details: details.slice(0, 300),
      });
      return;
    }
    const data = await upstream.json();
    const voices = Array.isArray(data?.voices)
      ? data.voices.map((v) => ({
          id: v.voice_id,
          name: v.name,
          category: v.category,
          labels: v.labels ?? {},
          previewUrl: v.preview_url ?? null,
        }))
      : [];
    sendJson(res, 200, { voices, engine: "elevenlabs" });
  } catch (error) {
    console.error("[api/voices] ElevenLabs voices failed:", error);
    sendJson(res, 502, { error: "Не удалось получить список голосов ElevenLabs." });
  }
}

// Возвращает список голосов ElevenLabs (для UI). Ключ не уходит на клиент.
export async function ttsHandler(req, res) {
  if (req.method === "GET") {
    const apiKey = getEnv("ELEVENLABS_API_KEY");
    sendJson(res, 200, {
      engine: apiKey ? "elevenlabs" : "edge",
      voices: apiKey ? [] : EDGE_VOICES,
      defaultEdgeVoice: resolveEdgeVoice(""),
      elevenlabsModel: apiKey ? getElevenLabsModel() : null,
      elevenlabsVoiceId: apiKey ? (getEnv("ELEVENLABS_VOICE_ID") || null) : null,
    });
    return;
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    sendJson(res, 405, { error: "????? ?? ??????????????. ??????????? GET ??? POST." });
    return;
  }

  let raw = "";
  try {
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > MAX_BODY_BYTES) {
        sendJson(res, 413, { error: "??????? ??????? ?????." });
        return;
      }
    }
  } catch {
    sendJson(res, 400, { error: "?? ??????? ????????? ??????." });
    return;
  }

  let payload;
  try {
    payload = JSON.parse(raw || "{}");
  } catch {
    sendJson(res, 400, { error: "???????????? JSON ? ???????." });
    return;
  }

  const text = typeof payload.text === "string" ? payload.text.trim() : "";
  if (!text) {
    sendJson(res, 400, { error: "???? text ??????????? ? ?? ????? ???? ??????." });
    return;
  }

  const speed = typeof payload.speed === "number" ? payload.speed : 1;
  const apiKey = getEnv("ELEVENLABS_API_KEY");
  if (!apiKey) {
    await synthesizeWithEdge(text, payload.voice, res, payload.emotion, speed);
    return;
  }

  const voiceId = await resolveElevenVoiceId(payload.voiceId, apiKey);

  try {
    const languageCode = detectLanguageCode(text);
    const modelId = getElevenLabsModel();
    // ???????????? ??? ??????? (??? ????????/????????????) ? ?????? ??? API, ?? ??? UI.
    const ttsText = languageCode === "ru" ? prepareRussianTextForTts(text) : text;
    const voiceSettings = getElevenLabsVoiceSettings();
    const body = {
      text: ttsText,
      model_id: modelId,
      voice_settings: voiceSettings,
    };
    // ??????????? ????????? ???? ??? multilingual/turbo/flash ??????? (??????? ????????????/????????).
    if (languageCode && (modelId.includes("multilingual") || modelId.includes("turbo") || modelId.includes("flash"))) {
      body.language_code = languageCode;
    }

    const key = cacheKey({ v: 1, voiceId, modelId, ttsText, voiceSettings, languageCode: body.language_code || "" });
    const cached = cacheGet(key);
    if (cached) {
      res.statusCode = 200;
      res.setHeader("Content-Type", "audio/mpeg");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Length", String(cached.length));
      res.setHeader("X-TTS-Cache", "HIT");
      res.end(cached);
      return;
    }

    // Streaming endpoint + optimize_streaming_latency ??? ??????????? ????????.
    const url = new URL(`${ELEVENLABS_URL}/${encodeURIComponent(voiceId)}/stream`);
    url.searchParams.set("optimize_streaming_latency", "3");
    url.searchParams.set("output_format", "mp3_44100_128");

    const upstream = await fetch(url, {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify(body),
    });

    if (!upstream.ok) {
      const details = await upstream.text().catch(() => "");
      let message = `ElevenLabs ?????? ?????? ${upstream.status}.`;
      try {
        const parsed = JSON.parse(details);
        const detail = parsed?.detail;
        if (typeof detail === "string") message = detail;
        else if (detail?.message) message = String(detail.message);
        else if (parsed?.message) message = String(parsed.message);
      } catch {
        if (details) message = details.slice(0, 300);
      }

      const lower = String(message).toLowerCase();
      const isInvalidApiKey =
        lower.includes("invalid api key") ||
        lower.includes("invalid_api_key") ||
        lower.includes("api key is invalid") ||
        lower.includes("unauthorized") && lower.includes("api");

      const isVoiceAccessError =
        (!isInvalidApiKey) && (
          lower.includes("free users cannot use library voices") ||
          lower.includes("library voices via the api") ||
          lower.includes("voice_not_found") ||
          lower.includes("voice not found") ||
          lower.includes("not have access") ||
          (lower.includes("subscription") && lower.includes("voice")) ||
          lower.includes("can not use") && lower.includes("voice")
        );

      if (isInvalidApiKey) {
        console.error("[api/tts] ElevenLabs invalid API key:", upstream.status, message);
        sendJson(res, 401, {
          error: "???????? ELEVENLABS_API_KEY. ????????? ???? ? ?????????? Render.",
          details: String(message).slice(0, 300),
        });
        return;
      }

      if (isVoiceAccessError) {
        console.warn("[api/tts] ElevenLabs voice unavailable, falling back to Edge TTS:", message);
        await synthesizeWithEdge(text, payload.voice, res, payload.emotion, speed);
        return;
      }

      // keep original behavior for other errors
      console.error("[api/tts] ElevenLabs failed:", upstream.status, message);
      sendJson(res, upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502, {
        error: message,
        details: details.slice(0, 300),
      });
      return;
    }

    res.statusCode = 200;
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-TTS-Cache", "MISS");
    const contentLength = upstream.headers.get("content-length");
    if (contentLength) res.setHeader("Content-Length", contentLength);

    if (!upstream.body) {
      res.end();
      return;
    }

    // ??????? ??????? ????? ? ??????????? ???????? ????? ??? ????.
    const chunks = [];
    let total = 0;
    const MAX_CACHE_BYTES = 5 * 1024 * 1024; // ?? ???????? ??????? ??????? ??????
    const nodeStream = Readable.fromWeb(upstream.body);

    nodeStream.on("data", (chunk) => {
      total += chunk.length;
      if (total <= MAX_CACHE_BYTES) chunks.push(Buffer.from(chunk));
    });
    nodeStream.on("end", () => {
      if (!res.writableEnded && total > 0 && total <= MAX_CACHE_BYTES) {
        try { cacheSet(key, Buffer.concat(chunks, total)); } catch {}
      }
    });
    nodeStream.on("error", (error) => {
      console.error("[api/tts] stream error:", error);
      if (!res.headersSent) {
        sendJson(res, 502, { error: "?????? ??? ????????? ????? ?? ElevenLabs." });
      } else {
        res.destroy(error);
      }
    });

    res.on("close", () => {
      if (!nodeStream.destroyed) nodeStream.destroy();
    });

    nodeStream.pipe(res);
    return;
  } catch (error) {
    console.error("[api/tts] ElevenLabs request failed:", error);
    sendJson(res, 502, { error: "?? ??????? ????????? ? ElevenLabs." });
    return;
  }
}
