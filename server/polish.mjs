import { readFileSync } from "node:fs";

const MAX_TEXT_LENGTH = 15000;
const MAX_BODY_BYTES = 1024 * 1024;

const SYSTEM_PROMPT =
  "Ты корректор текста. Исправь пунктуацию, орфографию, расставь все запятые, точки, вопросительные и восклицательные знаки, исправь заглавные и строчные буквы. Разбивай длинный поток речи на логические предложения. Не меняй смысл, не добавляй своих слов и не отвечай на текст — верни ТОЛЬКО исправленный текст. Пример: \"алло привет как дела\" -> \"Алло, привет, как дела?\"";

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function readEnvKey(name) {
  if (process.env[name]) return process.env[name];
  try {
    const env = readFileSync(".env", "utf-8");
    for (const line of env.split(/\r?\n/)) {
      const m = line.match(new RegExp(`^${name}=(.*)$`));
      if (m) return m[1].trim();
    }
  } catch {
    // ignore
  }
  return "";
}

function detectProvider(apiKey, providerHint) {
  const hint = (providerHint || "").toLowerCase();
  if (hint === "gemini" || hint === "openai") return hint;
  if (apiKey.startsWith("AIza")) return "gemini";
  if (apiKey.startsWith("sk-")) return "openai";
  // default to gemini
  return "gemini";
}

async function polishWithGemini(text, apiKey) {
  const model = process.env.GEMINI_MODEL || readEnvKey("GEMINI_MODEL") || "gemini-2.0-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text }] }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 2048,
      },
    }),
    signal: AbortSignal.timeout(30000),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = data?.error?.message || `Gemini API error ${response.status}`;
    const err = new Error(msg);
    err.status = response.status;
    throw err;
  }

  const parts = data?.candidates?.[0]?.content?.parts;
  const out = Array.isArray(parts) ? parts.map((p) => p?.text || "").join("").trim() : "";
  if (!out) throw new Error("Gemini вернул пустой ответ.");
  return out;
}

async function polishWithOpenAI(text, apiKey) {
  const model = process.env.OPENAI_MODEL || readEnvKey("OPENAI_MODEL") || "gpt-4o-mini";
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: text },
      ],
    }),
    signal: AbortSignal.timeout(30000),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = data?.error?.message || `OpenAI API error ${response.status}`;
    const err = new Error(msg);
    err.status = response.status;
    throw err;
  }

  const out = (data?.choices?.[0]?.message?.content || "").trim();
  if (!out) throw new Error("OpenAI вернул пустой ответ.");
  return out;
}

/**
 * POST /api/polish
 * { text: string, apiKey?: string, provider?: "gemini"|"openai" }
 */
export async function polishHandler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    sendJson(res, 405, { error: "Метод не поддерживается. Используйте POST." });
    return;
  }

  let raw = "";
  try {
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > MAX_BODY_BYTES) {
        sendJson(res, 413, { error: "Слишком большой запрос." });
        return;
      }
    }
  } catch {
    sendJson(res, 400, { error: "Не удалось прочитать запрос." });
    return;
  }

  let payload;
  try {
    payload = JSON.parse(raw || "{}");
  } catch {
    sendJson(res, 400, { error: "Некорректный JSON в запросе." });
    return;
  }

  const text = typeof payload.text === "string" ? payload.text.trim() : "";
  if (!text) {
    sendJson(res, 400, { error: "Поле text обязательно." });
    return;
  }
  if (text.length > MAX_TEXT_LENGTH) {
    sendJson(res, 413, { error: "Текст слишком длинный для коррекции." });
    return;
  }

  const clientKey = typeof payload.apiKey === "string" ? payload.apiKey.trim() : "";
  const providerHint = typeof payload.provider === "string" ? payload.provider : "";

  const geminiEnv = readEnvKey("GEMINI_API_KEY");
  const openaiEnv = readEnvKey("OPENAI_API_KEY");

  let apiKey = clientKey;
  let provider = detectProvider(apiKey, providerHint);

  if (!apiKey) {
    // Берём из env: предпочитаем подсказанный провайдер.
    if (providerHint === "openai" && openaiEnv) { apiKey = openaiEnv; provider = "openai"; }
    else if (providerHint === "gemini" && geminiEnv) { apiKey = geminiEnv; provider = "gemini"; }
    else if (geminiEnv) { apiKey = geminiEnv; provider = "gemini"; }
    else if (openaiEnv) { apiKey = openaiEnv; provider = "openai"; }
  }

  if (!apiKey) {
    sendJson(res, 400, { error: "Не указан API-ключ. Введите Gemini или OpenAI API-ключ в настройках блока (он сохранится только в вашем браузере) или добавьте GEMINI_API_KEY/OPENAI_API_KEY в .env." });
    return;
  }

  try {
    const corrected = provider === "openai"
      ? await polishWithOpenAI(text, apiKey)
      : await polishWithGemini(text, apiKey);
    sendJson(res, 200, { corrected, provider });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status = error && typeof error === "object" && "status" in error ? Number(error.status) : 500;
    console.error("[api/polish] failed:", message);
    sendJson(res, status >= 400 && status < 600 ? status : 500, { error: message });
  }
}
