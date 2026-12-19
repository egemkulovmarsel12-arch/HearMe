import { addQuestionMarks } from "./text-prep-fix.mjs";
import { applyRussianRules } from "./russian-rules-fix.mjs";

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

  // Принимаем все исправления с предложенной заменой (орфография, грамматика, пунктуация).
  // Применяем справа налево, чтобы смещения не ломались.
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
  // Если есть кириллица — проверяем как русский, иначе как английский.
  return /[А-Яа-яЁё]/.test(text) ? "ru-RU" : "en-US";
}

function fixGreetingPunctuation(text) {
  // "Привет, как дела..." -> "Привет! Как дела..."
  return text.replace(/^(Привет|Здравствуйте|Добрый день|Добрый вечер|Доброе утро),(\s+)/u, "$1!$2");
}

/**
 * POST /api/correct
 * { text, grammar?: boolean, questions?: "off" | "smart" | "all" }
 * -> { corrected, changes, questionsAdded, warning? }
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

  // 1) Базовая нормализация/правила.
  const ruleResult = applyRussianRules(text);
  let corrected = ruleResult.text;
  let changes = ruleResult.changes;
  let warning;

  // 2) LanguageTool (орфография, грамматика, пунктуация) — несколько проходов.
  if (grammar) {
    for (let pass = 0; pass < 2; pass += 1) {
      try {
        const proofreadResult = await proofread(corrected, language);
        if (proofreadResult.changes === 0 && proofreadResult.corrected === corrected) break;
        corrected = proofreadResult.corrected;
        changes += proofreadResult.changes;
      } catch (error) {
        console.error("[api/correct] LanguageTool failed:", error);
        warning = "Не удалось связаться с сервисом проверки. Применены только базовые правила.";
        break;
      }
    }
  }

  // 3) Повтор правил после коррекции.
  for (let pass = 0; pass < 2; pass += 1) {
    const afterRules = applyRussianRules(corrected);
    if (afterRules.text === corrected) break;
    corrected = afterRules.text;
    changes += afterRules.changes;
  }

  // 4) Вопросительные знаки.
  let questionsAdded = 0;
  if (questions !== "off") {
    const withQuestions = addQuestionMarks(corrected, { all: questions === "all" });
    corrected = withQuestions.text;
    questionsAdded = withQuestions.added;
  }

  // 5) Финальная чистка.
  const finalRules = applyRussianRules(corrected);
  if (finalRules.text !== corrected) {
    corrected = finalRules.text;
    changes += finalRules.changes;
  }
  const withGreeting = fixGreetingPunctuation(corrected);
  if (withGreeting !== corrected) {
    corrected = withGreeting;
    changes += 1;
  }
  const finalRules2 = applyRussianRules(corrected);
  if (finalRules2.text !== corrected) {
    corrected = finalRules2.text;
    changes += finalRules2.changes;
  }

  sendJson(res, 200, {
    corrected,
    changes,
    questionsAdded,
    skipped: false,
    ...(warning ? { warning } : {}),
  });
}
