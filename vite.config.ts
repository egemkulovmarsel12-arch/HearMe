import { defineConfig, loadEnv } from "vite";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import tailwindcss from "@tailwindcss/vite";

import { ttsHandler, voicesHandler } from "./server/tts.mjs";
import { polishHandler } from "./server/polish.mjs";
import { chatHandler } from "./server/chat.mjs";

const LANGUAGETOOL_URL = "https://api.languagetool.org/v2/check";
const MAX_TEXT_LENGTH = 20000;
const MAX_BODY_BYTES = 1024 * 1024;
const QUESTION_MODES = new Set(["off", "smart", "all"]);

function sendJson(res: any, status: number, payload: any) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}
function detectLanguage(text: string) { return /[\u0410-\u042f\u0430-\u044f\u0401\u0451]/.test(text) ? "ru-RU" : "en-US"; }
function fixGreetingPunctuation(text: string) {
  return text.replace(/^(\u041f\u0440\u0438\u0432\u0435\u0442|\u0417\u0434\u0440\u0430\u0432\u0441\u0442\u0432\u0443\u0439\u0442\u0435|\u0414\u043e\u0431\u0440\u044b\u0439 \u0434\u0435\u043d\u044c|\u0414\u043e\u0431\u0440\u044b\u0439 \u0432\u0435\u0447\u0435\u0440|\u0414\u043e\u0431\u0440\u043e\u0435 \u0443\u0442\u0440\u043e),(\s+)/u, "$1!$2");
}
function applyRussianRules(text: string) {
  let out = String(text ?? "");
  const before0 = out;
  out = out.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim();
  const B = "(?<![\\p{L}\\p{N}_])";
  const E = "(?![\\p{L}\\p{N}_])";
  const R = (p: string, f = "giu") => new RegExp(p, f);
  const replacements: [RegExp, string][] = [
    [R(`${B}\u0437\u0434\u0430\u0440\u0438\u0432\u044a\u0435${E}`), "\u0437\u0434\u043e\u0440\u043e\u0432\u044c\u0435"],
    [R(`${B}\u0437\u0434\u0430\u0440\u043e\u0432\u044c\u0435${E}`), "\u0437\u0434\u043e\u0440\u043e\u0432\u044c\u0435"],
    [R(`${B}\u043f\u0440\u0435\u0432\u0435\u0442${E}`), "\u043f\u0440\u0438\u0432\u0435\u0442"],
    [R(`${B}\u043f\u043e\u0436\u0430\u043b\u0443\u0441\u0442\u0430${E}`), "\u043f\u043e\u0436\u0430\u043b\u0443\u0439\u0441\u0442\u0430"],
    [R(`${B}\u0441\u043f\u0430\u0441\u0438\u0431\u043e${E}`), "\u0441\u043f\u0430\u0441\u0438\u0431\u043e"],
    [R(`${B}\u043c\u0430\u0433\u0430\u0437\u044b\u043d${E}`), "\u043c\u0430\u0433\u0430\u0437\u0438\u043d"],
    [R(`${B}\u0441\u0435\u0433\u0434\u043d\u044f${E}`), "\u0441\u0435\u0433\u043e\u0434\u043d\u044f"],
    [R(`${B}\u043d\u0435\u043c\u043e\u0433\u0443${E}`), "\u043d\u0435 \u043c\u043e\u0433\u0443"],
    [R(`${B}\u043d\u0435\u0437\u043d\u0430\u044e${E}`), "\u043d\u0435 \u0437\u043d\u0430\u044e"],
  ];
  for (const [re, rep] of replacements) out = out.replace(re, rep);
  const questionStarters = ["\u043a\u0430\u043a","\u0447\u0442\u043e","\u0433\u0434\u0435","\u043a\u0443\u0434\u0430","\u043e\u0442\u043a\u0443\u0434\u0430","\u043a\u043e\u0433\u0434\u0430","\u043f\u043e\u0447\u0435\u043c\u0443","\u0437\u0430\u0447\u0435\u043c","\u0441\u043a\u043e\u043b\u044c\u043a\u043e","\u043a\u0442\u043e","\u043a\u0430\u043a\u043e\u0439","\u043a\u0430\u043a\u0430\u044f","\u043a\u0430\u043a\u043e\u0435","\u043a\u0430\u043a\u0438\u0435","\u043c\u043e\u0436\u043d\u043e"];
  const greetingWords = ["\u043f\u0440\u0438\u0432\u0435\u0442","\u0437\u0434\u0440\u0430\u0432\u0441\u0442\u0432\u0443\u0439\u0442\u0435","\u0437\u0434\u0440\u0430\u0432\u0441\u0442\u0432\u0443\u0439","\u0434\u043e\u0431\u0440\u044b\u0439 \u0434\u0435\u043d\u044c","\u0434\u043e\u0431\u0440\u044b\u0439 \u0432\u0435\u0447\u0435\u0440","\u0434\u043e\u0431\u0440\u043e\u0435 \u0443\u0442\u0440\u043e","\u0441\u0430\u043b\u044e\u0442"];
  const upperFirst = (w: string) => { const c = [...w]; if (c.length) c[0] = c[0].toUpperCase(); return c.join(''); };
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const qs of questionStarters) {
      const re = R(`([A-Za-z\u0410-\u042f\u0430-\u044f\u0401\u04510-9])\\s+(${qs})(\\s+[A-Za-z\u0410-\u042f\u0430-\u044f\u0401\u04510-9])`);
      out = out.replace(re, (m: string, before: string, word: string, after: string, offset: number, full: string) => {
        const left = full.slice(0, offset + 1).trim();
        if (/[.!?:;,]$/.test(left)) return m;
        const prevSentence = left.split(/[.!?]\s*/).pop() || left;
        const prevLower = prevSentence.toLowerCase();
        const isGreeting = greetingWords.some(g => prevLower === g);
        if (isGreeting) { changed = true; return `${before}! ${upperFirst(word)}${after}`; }
        const hasPrevQuestion = questionStarters.some(q => R(`(^|\\s)${q}(\\s|$)`, 'iu').test(prevSentence));
        if (hasPrevQuestion) { changed = true; return `${before}? ${upperFirst(word)}${after}`; }
        if (prevSentence.split(/\s+/).length <= 4 && prevSentence.split(/\s+/).length >= 1) {
          const firstPrev = prevLower.split(/\s+/)[0];
          if (!questionStarters.includes(firstPrev)) { changed = true; return `${before}. ${upperFirst(word)}${after}`; }
        }
        return m;
      });
    }
    if (!changed) break;
  }
  out = out.replace(/\s+([,.:;!?])/g, "$1").replace(/([,.:;!?])(?=[A-Za-z\u0410-\u042f\u0430-\u044f\u0401\u04510-9"(\[])/gu, "$1 ");
  out = out.replace(/[ \t]{2,}/g, " ").replace(/ *\n */g, "\n").trim();
  out = out.replace(/(^|[.!?]\s+|\n+)([a-z\u0430-\u044f\u0451])/gu, (_m: string, p: string, l: string) => p + l.toUpperCase());
  if (out && !/[.!?…]$/.test(out)) {
    const lastSentence = out.split(/[.!?]\s*/).pop() || out;
    const lower = lastSentence.toLowerCase().trim();
    const first = lower.split(/\s+/)[0]?.replace(/[^\p{L}-]+/gu, "") || "";
    const isQ = questionStarters.includes(first) || /(^|[\s,;:])\u043b\u0438([\s,;:!?]|$)/iu.test(lower);
    out += isQ ? "?" : ".";
  }
  out = out.replace(/\s+([,.:;!?])/g, "$1").replace(/([,.:;!?])(?=[A-Za-z\u0410-\u042f\u0430-\u044f\u0401\u04510-9"(\[])/gu, "$1 ").replace(/[ \t]{2,}/g, " ").trim();
  return { text: out, changes: out !== before0 ? 1 : 0 };
}
function addQuestionMarks(text: string) {
  let out = String(text ?? "");
  const before = out;
  const lines = out.split("\n");
  const fixedLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return trimmed;
    const parts = trimmed.match(/[^.!?]+[.!?]?/g);
    if (!parts) return trimmed;
    return parts.map((part) => {
      let p = part.trim();
      if (!p) return "";
      const hasEnd = /[.!?]$/.test(p);
      if (hasEnd) { if (/\.$/.test(p) && isQuestionLike(p.slice(0, -1))) return p.slice(0, -1) + "?"; return p; }
      if (isQuestionLike(p)) return p + "?";
      return p;
    }).filter(Boolean).join(" ");
  });
  out = fixedLines.join("\n").trim();
  if (out && !/[.!?]$/.test(out)) out += isQuestionLike(out.split(/[.!?]\s*/).pop() || out) ? "?" : ".";
  const added = (out.match(/[?]/g) || []).length - (before.match(/[?]/g) || []).length;
  return { text: out, added: Math.max(0, added) };
}
const QUESTION_WORDS = new Set(["\u043a\u0442\u043e","\u0447\u0442\u043e","\u043a\u0430\u043a\u043e\u0439","\u043a\u0430\u043a\u0430\u044f","\u043a\u0430\u043a\u043e\u0435","\u043a\u0430\u043a\u0438\u0435","\u0433\u0434\u0435","\u043a\u0443\u0434\u0430","\u043e\u0442\u043a\u0443\u0434\u0430","\u043a\u043e\u0433\u0434\u0430","\u043f\u043e\u0447\u0435\u043c\u0443","\u0437\u0430\u0447\u0435\u043c","\u043a\u0430\u043a","\u0441\u043a\u043e\u043b\u044c\u043a\u043e","\u043b\u0438","\u043c\u043e\u0436\u043d\u043e"]);
const QUESTION_PHRASES = ["\u043a\u0430\u043a \u0434\u0435\u043b\u0430","\u043a\u0430\u043a \u0437\u0434\u043e\u0440\u043e\u0432\u044c\u0435","\u043a\u0430\u043a \u0442\u044b","\u043a\u0430\u043a \u0432\u044b"];
function isQuestionLike(sentence: string) {
  const s = sentence.trim();
  if (!s) return false;
  if (/[?？]\s*$/.test(s)) return true;
  const lower = s.toLowerCase().replace(/^[^\p{L}]+/gu, "");
  const first = lower.split(/\s+/)[0]?.replace(/[^\p{L}-]+/gu, "") || "";
  if (QUESTION_WORDS.has(first)) return true;
  for (const phrase of QUESTION_PHRASES) { if (lower === phrase || lower.startsWith(phrase + " ") || lower.startsWith(phrase + ",")) return true; }
  return false;
}
async function proofread(text: string, language = "ru-RU") {
  const response = await fetch(LANGUAGETOOL_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ text, language }), signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`LanguageTool вернул ${response.status}`);
  const data: any = await response.json();
  const matches = Array.isArray(data?.matches) ? data.matches : [];
  const applicable = matches.filter((m: any) => typeof m?.replacements?.[0]?.value === "string" && typeof m.offset === "number" && typeof m.length === "number");
  let corrected = text; let changes = 0;
  for (const match of [...applicable].sort((a: any, b: any) => b.offset - a.offset)) {
    const replacement = match?.replacements?.[0]?.value;
    if (typeof replacement !== "string") continue;
    if (match.offset < 0 || match.length < 0 || match.offset > corrected.length) continue;
    const original = corrected.slice(match.offset, match.offset + match.length);
    if (original === replacement) continue;
    corrected = corrected.slice(0, match.offset) + replacement + corrected.slice(match.offset + match.length);
    changes += 1;
  }
  return { corrected, changes };
}
async function correctHandler(req: any, res: any) {
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); sendJson(res, 405, { error: "Method not allowed" }); return; }
  let raw = "";
  try { for await (const chunk of req) { raw += chunk; if (raw.length > MAX_BODY_BYTES) { sendJson(res, 413, { error: "Text too large" }); return; } } } catch { sendJson(res, 400, { error: "Bad request" }); return; }
  let payload: any; try { payload = JSON.parse(raw || "{}"); } catch { sendJson(res, 400, { error: "Invalid JSON" }); return; }
  const text = typeof payload.text === "string" ? payload.text : "";
  if (!text.trim()) { sendJson(res, 400, { error: "Field text is required" }); return; }
  const grammar = payload.grammar !== false;
  const questions = typeof payload.questions === "string" && QUESTION_MODES.has(payload.questions) ? payload.questions : "smart";
  if (text.length > MAX_TEXT_LENGTH) { sendJson(res, 200, { corrected: text, changes: 0, questionsAdded: 0, skipped: true, warning: "Text too long" }); return; }
  const language = detectLanguage(text);
  const ruleResult = applyRussianRules(text);
  let corrected = ruleResult.text; let changes = ruleResult.changes; let warning: string | undefined;
  if (grammar) {
    for (let pass = 0; pass < 2; pass += 1) {
      try { const pr = await proofread(corrected, language); if (pr.changes === 0 && pr.corrected === corrected) break; corrected = pr.corrected; changes += pr.changes; } catch (error) { console.error("[api/correct] LanguageTool failed:", error); warning = "Service unavailable, basic rules applied."; break; }
    }
  }
  for (let pass = 0; pass < 2; pass += 1) { const ar = applyRussianRules(corrected); if (ar.text === corrected) break; corrected = ar.text; changes += ar.changes; }
  let questionsAdded = 0;
  if (questions !== "off") { const wq = addQuestionMarks(corrected); corrected = wq.text; questionsAdded = wq.added; }
  const fr = applyRussianRules(corrected); if (fr.text !== corrected) { corrected = fr.text; changes += fr.changes; }
  const wg = fixGreetingPunctuation(corrected); if (wg !== corrected) { corrected = wg; changes += 1; }
  const fr2 = applyRussianRules(corrected); if (fr2.text !== corrected) { corrected = fr2.text; changes += fr2.changes; }
  sendJson(res, 200, { corrected, changes, questionsAdded, skipped: false, ...(warning ? { warning } : {}) });
}

function apiTtsPlugin(): Plugin {
  return {
    name: "api-tts",
    configureServer(server) {
      server.middlewares.use("/api/tts", ttsHandler);
      server.middlewares.use("/api/voices", voicesHandler);
      server.middlewares.use("/api/correct", correctHandler);
      server.middlewares.use("/api/polish", polishHandler);
      server.middlewares.use("/api/chat", chatHandler);
    },
    configurePreviewServer(server) {
      server.middlewares.use("/api/tts", ttsHandler);
      server.middlewares.use("/api/voices", voicesHandler);
      server.middlewares.use("/api/correct", correctHandler);
      server.middlewares.use("/api/polish", polishHandler);
      server.middlewares.use("/api/chat", chatHandler);
    },
  };
}

export default defineConfig(({ mode }) => {
  // Прокси-эндпоинту нужны серверные переменные из .env (без префикса VITE_).
  const env = loadEnv(mode, process.cwd(), "");
  for (const [key, value] of Object.entries(env)) {
    if (!(key in process.env)) process.env[key] = value;
  }

  return {
    plugins: [
      tanstackRouter({
        target: "react",
        autoCodeSplitting: true,
      }),
      react(),
      tailwindcss(),
      apiTtsPlugin(),
    ],
    server: {
      port: 5173,
      open: true,
      proxy: {
        "/surdo-api": {
          target: "https://surdo.media",
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/surdo-api/, ""),
        },
      },
    },
  };
});
