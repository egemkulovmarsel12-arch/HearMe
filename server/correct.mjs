import { applyRussianRules } from "./russian-rules.mjs";
import { punctuateText } from "./punctuate.mjs";

const LANGUAGETOOL_URL = "https://api.languagetool.org/v2/check";
const MAX_TEXT_LENGTH = 20000;
const MAX_BODY_BYTES = 1024 * 1024;
const QUESTION_MODES = new Set(["off", "smart", "all"]);

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

async function proofread(text, language = "ru-RU") {
  const response = await fetch(LANGUAGETOOL_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({ text, language }),
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    throw new Error(`LanguageTool вернул ${response.status}`);
  }

  const data = await response.json();
  const matches = Array.isArray(data?.matches) ? data.matches : [];

  // Apply all replacements (spelling, grammar, punctuation) right-to-left.
  const applicable = matches.filter((match) => {
    const replacement = match?.replacements?.[0]?.value;
    return typeof replacement === "string" && typeof match.offset === "number" && typeof match.length === "number";
  });

  let corrected = text;
  let changes = 0;

  for (const match of [...applicable].sort((a, b) => b.offset - a.offset)) {
    const replacement = match?.replacements?.[0]?.value;
    if (typeof replacement !== "string") continue;
    if (typeof match.offset !== "number" || typeof match.length !== "number") continue;
    if (match.offset < 0 || match.length < 0 || match.offset > corrected.length) continue;
    const original = corrected.slice(match.offset, match.offset + match.length);
    if (original === replacement) continue;
    corrected = corrected.slice(0, match.offset) + replacement + corrected.slice(match.offset + match.length);
    changes += 1;
  }

  return { corrected, changes };
}

function detectLanguage(text) {
  return /[\u0400-\u04FF]/.test(text) ? "ru-RU" : "en-US";
}

function postClean(text) {
  let out = String(text ?? "");
  out = out.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim();
  out = out.replace(/\s+([,.:;!?])/g, "$1");
  out = out.replace(/([,.:;!?])(?=[A-Za-z\u0410-\u044f\u0401\u04510-9"(\[])/gu, "$1 ");
  out = out.replace(/[ \t]{2,}/g, " ").trim();
  out = out.replace(/(^|[.!?]\s+|\n+)([\p{Ll}])/gu, (m, p, l) => p + l.toUpperCase());
  return out;
}

/**
 * POST /api/correct
 * { text, grammar?: boolean, questions?: "off" | "smart" | "all" }
 */
export async function correctHandler(req, res) {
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
        sendJson(res, 413, { error: "Слишком большой текст." });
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

  const text = typeof payload.text === "string" ? payload.text : "";
  if (!text.trim()) {
    sendJson(res, 400, { error: "Поле text обязательно и не может быть пустым." });
    return;
  }

  const grammar = payload.grammar !== false;
  const questions =
    typeof payload.questions === "string" && QUESTION_MODES.has(payload.questions)
      ? payload.questions
      : "smart";

  if (text.length > MAX_TEXT_LENGTH) {
    sendJson(res, 200, {
      corrected: text,
      changes: 0,
      questionsAdded: 0,
      skipped: true,
      warning: "Текст слишком длинный для автоматической проверки.",
    });
    return;
  }

  const language = detectLanguage(text);

  // 1) Local spelling/normalization rules
  const ruleResult = applyRussianRules(text);
  let corrected = ruleResult.text;
  let changes = ruleResult.changes;
  let warning;

  // 2) Local punctuation/sentence boundaries (works even without LanguageTool)
  const punct1 = punctuateText(corrected);
  if (punct1.text !== corrected) { corrected = punct1.text; changes += 1; }

  // 3) LanguageTool (spelling, grammar, punctuation) - best effort
  if (grammar) {
    for (let pass = 0; pass < 2; pass += 1) {
      try {
        const proofreadResult = await proofread(corrected, language);
        if (proofreadResult.changes === 0 && proofreadResult.corrected === corrected) break;
        corrected = proofreadResult.corrected;
        changes += proofreadResult.changes;
      } catch (error) {
        console.error("[api/correct] LanguageTool failed:", error);
        warning = "Сервис проверки недоступен. Применены локальные исправления.";
        break;
      }
    }
  }

  // 4) Re-apply local rules and punctuation after LT
  const ruleResult2 = applyRussianRules(corrected);
  if (ruleResult2.text !== corrected) { corrected = ruleResult2.text; changes += ruleResult2.changes; }

  if (questions !== "off") {
    const punct2 = punctuateText(corrected);
    if (punct2.text !== corrected) { corrected = punct2.text; changes += 1; }
  }

  corrected = postClean(corrected);

  const questionCount = (corrected.match(/\?/g) || []).length;
  sendJson(res, 200, {
    corrected,
    changes,
    questionsAdded: questionCount,
    skipped: false,
    ...(warning ? { warning } : {}),
  });
}
