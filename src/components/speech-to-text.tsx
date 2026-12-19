import { useEffect, useRef, useState } from "react";

type Lang = "ru-RU" | "en-US";

type SpeechRecognitionAlternativeLike = { transcript: string; confidence?: number };
type SpeechRecognitionResultLike = {
  isFinal: boolean;
  length: number;
  0: SpeechRecognitionAlternativeLike;
};
type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
};
type SpeechRecognitionErrorEventLike = { error?: string; message?: string };
type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onaudiostart: (() => void) | null;
  onsoundstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;
type LTMatch = { offset: number; length: number; replacements?: { value: string }[] };

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const w = window as Window & { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function normalizeSpaces(text: string) { return text.replace(/\s+/g, " ").trim(); }
function capitalizeSentences(text: string) { return text.replace(/(^|[.!?]\s+|[\n\r]+)([a-zа-яё])/giu, (_, p: string, l: string) => p + l.toUpperCase()); }
function ensureEndingPunctuation(text: string) {
  const t = text.trim();
  if (!t) return t;
  if (/[.!?:]$/u.test(t)) return t;
  const lower = t.toLowerCase();
  const firstWord = lower.split(/\s+/)[0]?.replace(/[^\p{L}]+/gu, "") ?? "";
  const questionStarts = ["кто","что","какой","какая","какое","какие","где","куда","откуда","когда","почему","зачем","как","сколько","ли","чей","чья","чьё","можно","разве","who","what","which","where","when","why","how","is","are","do","does","did","can","could","will","would"];
  const isQuestion = questionStarts.includes(firstWord) || /^(правда|неужели)\b.*\b(ли|же)\b/u.test(lower);
  return t + (isQuestion ? "?" : ".");
}
function applyLanguageToolMatches(text: string, matches: LTMatch[]) {
  const sorted = [...matches]
    .filter((m) => typeof m.offset === "number" && typeof m.length === "number" && m.offset >= 0 && m.length >= 0)
    .sort((a, b) => b.offset - a.offset);
  let out = text;
  for (const m of sorted) {
    const replacement = m.replacements?.[0]?.value;
    if (typeof replacement !== "string") continue;
    if (m.offset > out.length) continue;
    out = out.slice(0, m.offset) + replacement + out.slice(m.offset + m.length);
  }
  return out;
}
async function correctWithLanguageTool(text: string, lang: Lang): Promise<string> {
  const language = lang === "en-US" ? "en-US" : "ru-RU";
  const body = new URLSearchParams({ text, language });
  const response = await fetch("https://api.languagetool.org/v2/check", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
  const data = (await response.json().catch(() => ({}))) as { matches?: LTMatch[]; message?: string };
  if (!response.ok) throw new Error(data?.message || `LanguageTool error ${response.status}`);
  const matches = Array.isArray(data.matches) ? data.matches : [];
  let corrected = applyLanguageToolMatches(text, matches);
  corrected = normalizeSpaces(corrected);
  corrected = capitalizeSentences(corrected);
  corrected = ensureEndingPunctuation(corrected);
  corrected = corrected.replace(/\s+([,.:;!?])/g, "$1").replace(/([,.:;!?])(?=[A-Za-zА-Яа-яЁё0-9"(\[])/gu, "$1 ");
  corrected = capitalizeSentences(corrected);
  return corrected.trim();
}

export function SpeechToText() {
  const [supported, setSupported] = useState(true);
  const [listening, setListening] = useState(false);
  const [text, setText] = useState("");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [status, setStatus] = useState("Готово к записи");

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const manualStopRef = useRef(false);
  const finalTextRef = useRef("");
  const isSpeakingRef = useRef(false);
  const correctingRef = useRef(false);
  const correctionRunRef = useRef(0);
  const ignoreResultsRef = useRef(false);
  const lang: Lang = "ru-RU";

  useEffect(() => {
    const ctor = getSpeechRecognitionCtor();
    setSupported(ctor !== null);
    if (!ctor) setStatus("Распознавание речи не поддерживается в этом браузере");
    return () => {
      manualStopRef.current = true;
      try { recognitionRef.current?.abort(); } catch {}
      recognitionRef.current = null;
    };
  }, []);

  const applyCorrectedText = (corrected: string) => {
    if (isSpeakingRef.current || recognitionRef.current) return false;
    finalTextRef.current = corrected;
    setText(corrected);
    setInterim("");
    return true;
  };

  const correctText = async () => {
    const source = finalTextRef.current.trim();
    if (!source || correctingRef.current) return;
    if (isSpeakingRef.current || recognitionRef.current) return;
    const runId = ++correctionRunRef.current;
    correctingRef.current = true;
    setCorrecting(true);
    setError(null);
    setStatus("Исправляю текст...");
    try {
      const corrected = await correctWithLanguageTool(source, lang);
      if (runId !== correctionRunRef.current) return;
      if (isSpeakingRef.current || recognitionRef.current) return;
      if (!corrected.trim()) { setError("Не удалось исправить текст."); setStatus("Ошибка при исправлении"); return; }
      applyCorrectedText(corrected);
      setStatus("Текст исправлен");
    } catch (e) {
      if (runId !== correctionRunRef.current) return;
      console.error("[STT] correction failed", e);
      setError(`Не удалось исправить текст: ${e instanceof Error ? e.message : String(e)}`);
      setStatus("Ошибка при исправлении");
    } finally {
      if (runId === correctionRunRef.current) { correctingRef.current = false; setCorrecting(false); }
    }
  };

  const scheduleAutoCorrect = () => {
    window.setTimeout(() => {
      if (isSpeakingRef.current || recognitionRef.current) return;
      if (!finalTextRef.current.trim()) return;
      void correctText();
    }, 250);
  };

  const start = () => {
    setError(null);
    setCopied(false);
    setInterim("");
    manualStopRef.current = false;
    ignoreResultsRef.current = false;
    correctionRunRef.current += 1;

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSupported(false);
      const msg = "Этот браузер не поддерживает распознавание речи. Попробуйте Chrome или Edge.";
      setError(msg); setStatus(msg); return;
    }

    const isLocalhost = location.hostname === "localhost" || location.hostname === "127.0.0.1";
    if (!window.isSecureContext && !isLocalhost) {
      const msg = `Нужен HTTPS или localhost. Текущий адрес: ${location.protocol}//${location.host}`;
      setError(msg); setStatus(msg); return;
    }

    if (recognitionRef.current) { try { recognitionRef.current.abort(); } catch {} recognitionRef.current = null; }

    const recognition = new Ctor();
    recognition.lang = lang;
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onstart = () => { setListening(true); isSpeakingRef.current = false; setStatus("Слушаю..."); };
    recognition.onaudiostart = () => { setStatus("Микрофон активен..."); };
    recognition.onsoundstart = () => { setStatus("Слышу звук..."); };
    recognition.onspeechstart = () => { isSpeakingRef.current = true; setStatus("Распознаю речь..."); };
    recognition.onspeechend = () => { isSpeakingRef.current = false; setStatus("Обрабатываю..."); };

    recognition.onresult = (event) => {
      if (ignoreResultsRef.current) return;
      let finalChunk = "";
      let interimChunk = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript ?? "";
        if (result.isFinal) finalChunk += transcript;
        else interimChunk += transcript;
      }
      if (finalChunk) {
        finalTextRef.current = (finalTextRef.current + " " + finalChunk).trim();
        setText(finalTextRef.current);
      }
      setInterim(interimChunk);
      if (finalChunk || interimChunk) setStatus("Распознаю речь...");
    };

    recognition.onerror = (event) => {
      const code = event?.error ?? "unknown";
      const message = event?.message ?? "";
      console.error("[STT] onerror", { code, message, event });
      if (code === "aborted" && manualStopRef.current) { setStatus("Запись остановлена"); return; }
      let hint = "";
      if (code === "not-allowed" || code === "service-not-allowed") hint = " (доступ к микрофону отклонён)";
      else if (code === "no-speech") hint = " (речь не обнаружена)";
      else if (code === "audio-capture") hint = " (микрофон не найден)";
      else if (code === "network") hint = " (ошибка сети)";
      const msg = `Ошибка распознавания: ${code}${message ? ` - ${message}` : ""}${hint}`;
      setError(msg); setStatus("Ошибка"); setListening(false); setInterim(""); isSpeakingRef.current = false;
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      setListening(false);
      setInterim("");
      isSpeakingRef.current = false;
      ignoreResultsRef.current = true;
      if (manualStopRef.current) { setStatus("Запись остановлена"); scheduleAutoCorrect(); }
      else { setStatus((prev) => (prev.startsWith("Ошибка") ? prev : "Распознавание завершилось.")); scheduleAutoCorrect(); }
      manualStopRef.current = false;
    };

    try {
      recognition.start();
      recognitionRef.current = recognition;
      setListening(true);
      setStatus("Запускаю распознавание...");
    } catch (e) {
      const err = e as Error & { name?: string };
      setError(`Не удалось запустить распознавание: ${err?.name ?? "Error"}${err?.message ? ` - ${err.message}` : ""}`);
      setStatus("Ошибка"); setListening(false); recognitionRef.current = null; isSpeakingRef.current = false;
    }
  };

  const stop = () => {
    manualStopRef.current = true;
    ignoreResultsRef.current = true;
    setStatus("Останавливаю...");
    const rec = recognitionRef.current;
    if (rec) { try { rec.stop(); } catch { try { rec.abort(); } catch {} } }
    setListening(false); setInterim(""); isSpeakingRef.current = false;
  };

  const copy = async () => {
    const value = (finalTextRef.current + (interim ? " " + interim : "")).trim();
    if (!value) return;
    try { await navigator.clipboard.writeText(value); setCopied(true); window.setTimeout(() => setCopied(false), 1500); }
    catch (e) { setError(`Не удалось скопировать: ${e instanceof Error ? e.message : String(e)}`); }
  };

  const clear = () => {
    manualStopRef.current = true;
    correctionRunRef.current += 1;
    correctingRef.current = false;
    ignoreResultsRef.current = true;
    try { recognitionRef.current?.abort(); } catch {}
    recognitionRef.current = null;
    isSpeakingRef.current = false;
    setListening(false); setText(""); setInterim(""); setError(null); setCopied(false); setCorrecting(false);
    finalTextRef.current = ""; setStatus("Готово к записи");
  };

  const displayText = (text + (interim ? (text ? " " : "") + interim : "")).trimStart();

  return (
    <div className="rounded-[1.5rem] border border-[#D6CABB] bg-white p-5 shadow-[0_6px_24px_rgba(31,45,61,0.05)] sm:p-8">
      <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold tracking-[0.12em] uppercase text-[#4D6080]">Speech to Text</p>
          <h3 className="mt-2 text-2xl font-semibold tracking-tight text-[#2C3E55]">Распознать речь</h3>
          <p className="mt-2 text-base text-[#6A7480]">Говорите в микрофон — текст появится в поле ниже.</p>
        </div>
        <div className="inline-flex items-center gap-2 self-start rounded-full bg-[#F7F4EF] px-4 py-2 text-sm text-[#5F6D7C]">
          <span className={`h-2.5 w-2.5 rounded-full ${listening ? "bg-[#D96C5C] animate-pulse" : "bg-[#B9C7BF]"}`} aria-hidden="true"></span>
          <span aria-live="polite">{status}</span>
        </div>
      </div>

      <label htmlFor="stt-text" className="mb-2 block text-base font-medium text-[#2C3E55]">
        Распознанный текст
      </label>
      <textarea
        id="stt-text"
        value={displayText}
        onChange={(e) => { setText(e.target.value); setInterim(""); finalTextRef.current = e.target.value; }}
        placeholder="Нажмите «Начать запись» и говорите..."
        spellCheck={false}
        className="min-h-[180px] w-full resize-y rounded-2xl border border-[#D6CABB] bg-[#FAF6F1] px-5 py-4 text-[1.05rem] leading-relaxed text-[#2C3E55] outline-none transition placeholder:text-[#8C96A0] focus:border-[#4D6080] focus:ring-4 focus:ring-[#4D6080]/10"
      />

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {!listening ? (
          <button
            type="button"
            onClick={start}
            disabled={!supported || correcting}
            className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-[#F4721E] px-7 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-[#E06818] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V7a3 3 0 1 0-6 0v4a3 3 0 0 0 3 3Z" stroke="currentColor" strokeWidth="1.7"/><path d="M7 11a5 5 0 0 0 10 0M12 16v4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>
            Начать запись
          </button>
        ) : (
          <button
            type="button"
            onClick={stop}
            className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-[#C45F52] px-7 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-[#B45347]"
          >
            <span className="h-2.5 w-2.5 rounded-sm bg-white" aria-hidden="true"></span>
            Остановить
          </button>
        )}

        <button
          type="button"
          onClick={() => void copy()}
          disabled={!displayText.trim()}
          className="inline-flex min-h-[52px] items-center justify-center rounded-full border border-[#D2C4B3] bg-white px-6 py-3 text-base font-semibold text-[#3E4F63] transition hover:bg-[#E9D9CA] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {copied ? "Скопировано" : "Копировать"}
        </button>

        <button
          type="button"
          onClick={clear}
          disabled={!displayText.trim() && !error && !listening}
          className="inline-flex min-h-[52px] items-center justify-center rounded-full border border-[#D2C4B3] bg-white px-6 py-3 text-base font-semibold text-[#3E4F63] transition hover:bg-[#E9D9CA] disabled:cursor-not-allowed disabled:opacity-45"
        >
          Очистить
        </button>

        <span className="text-sm text-[#74808C]">{correcting ? "Исправляю текст..." : listening ? "Идёт запись" : ""}</span>
      </div>

      {error && (
        <p className="mt-4 rounded-2xl border border-[#F7E2D6] bg-[#FBF1EC] px-4 py-3 text-sm text-[#C4552D]" role="alert">
          {error}
        </p>
      )}

      {!supported && (
        <p className="mt-4 rounded-2xl border border-[#E8DEC8] bg-[#FBF7EF] px-4 py-3 text-sm text-[#6A5A3A]">
          Распознавание речи лучше всего работает в Google Chrome или Microsoft Edge.
        </p>
      )}
    </div>
  );
}
