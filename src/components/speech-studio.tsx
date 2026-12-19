import { useCallback, useEffect, useRef, useState } from "react";

type Status = "idle" | "correcting" | "loading" | "playing" | "paused";

export function SpeechStudio() {
  const [text, setText] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [language, setLanguage] = useState("ru");
  const [voice, setVoice] = useState("female-natural");
  const [speed, setSpeed] = useState(1);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const audioCacheRef = useRef<Map<string, Blob>>(new Map());
  // Храним текст, для которого уже применена коррекция (чтобы не гонять повторно).
  const correctedForRef = useRef<string>("");

  const releaseAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.src = "";
      audioRef.current = null;
    }
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      releaseAudio();
    };
  }, [releaseAudio]);

  useEffect(() => {
    fetch("/api/tts").catch(() => {});
  }, []);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    releaseAudio();
    setStatus("idle");
  }, [releaseAudio]);

  const correctText = useCallback(async (sourceText: string, signal?: AbortSignal): Promise<string> => {
    const trimmed = sourceText.trim();
    if (!trimmed) return trimmed;
    if (correctedForRef.current === trimmed) return trimmed;

    // Локальные частые опечатки (до LanguageTool)
    let pre = trimmed;
    const B = "(?<![\\p{L}\\p{N}_])";
    const E = "(?![\\p{L}\\p{N}_])";
    const R = (p: string, f = "giu") => new RegExp(p, f);
    const typoPairs: [RegExp, string][] = [
      [R(`${B}здаривъе${E}`), "здоровье"],
      [R(`${B}здаровье${E}`), "здоровье"],
      [R(`${B}здраствуй${E}`), "здравствуй"],
      [R(`${B}здраствуйте${E}`), "здравствуйте"],
      [R(`${B}превет${E}`), "привет"],
      [R(`${B}првиет${E}`), "привет"],
      [R(`${B}пажалуста${E}`), "пожалуйста"],
      [R(`${B}пожалуста${E}`), "пожалуйста"],
      [R(`${B}спосибо${E}`), "спасибо"],
      [R(`${B}спасиба${E}`), "спасибо"],
      [R(`${B}магазын${E}`), "магазин"],
      [R(`${B}сегдня${E}`), "сегодня"],
      [R(`${B}немогу${E}`), "не могу"],
      [R(`${B}незнаю${E}`), "не знаю"],
      [R(`${B}непонимаю${E}`), "не понимаю"],
    ];
    for (const [re, rep] of typoPairs) pre = pre.replace(re, rep);

    // Клиентская коррекция (LanguageTool public API)
    const lang = /[\u0410-\u042f\u0430-\u044f\u0401\u0451]/.test(pre) ? "ru-RU" : "en-US";
    const body = new URLSearchParams({ text: pre, language: lang });
    const response = await fetch("https://api.languagetool.org/v2/check", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body,
      signal,
    });
    const data = (await response.json().catch(() => ({}))) as { matches?: Array<{ offset: number; length: number; replacements?: { value: string }[] }>; message?: string };
    if (!response.ok) {
      throw new Error((data as any)?.message || `Не удалось исправить текст (${response.status}).`);
    }

    const matches = Array.isArray(data.matches) ? data.matches : [];
    let corrected = pre;
    const sorted = [...matches]
      .filter((m) => typeof m.offset === "number" && typeof m.length === "number" && m.offset >= 0 && m.length >= 0 && m.replacements?.[0]?.value)
      .sort((a, b) => b.offset - a.offset);
    let changes = 0;
    for (const m of sorted) {
      const rep = m.replacements?.[0]?.value;
      if (typeof rep !== "string") continue;
      if (m.offset > corrected.length) continue;
      const original = corrected.slice(m.offset, m.offset + m.length);
      if (original === rep) continue;
      corrected = corrected.slice(0, m.offset) + rep + corrected.slice(m.offset + m.length);
      changes += 1;
    }

    // Локальная дочистка: пробелы, заглавные, знаки.
    corrected = corrected.replace(/\s+([,.:;!?])/g, "$1").replace(/([,.:;!?])(?=[A-Za-z\u0410-\u042f\u0430-\u044f\u0401\u04510-9])/gu, "$1 ");
    corrected = corrected.replace(/[ \t]{2,}/g, " ").trim();
    corrected = corrected.replace(/(^|[.!?]\s+|\n+)([a-z\u0430-\u044f\u0451])/gu, (_m, p, l) => p + l.toUpperCase());
    corrected = corrected.replace(/^(\u041f\u0440\u0438\u0432\u0435\u0442|\u0417\u0434\u0440\u0430\u0432\u0441\u0442\u0432\u0443\u0439\u0442\u0435|\u0414\u043e\u0431\u0440\u044b\u0439 \u0434\u0435\u043d\u044c|\u0414\u043e\u0431\u0440\u044b\u0439 \u0432\u0435\u0447\u0435\u0440|\u0414\u043e\u0431\u0440\u043e\u0435 \u0443\u0442\u0440\u043e),(\s+)/u, "$1!$2");
    if (corrected && !/[.!?]$/.test(corrected)) {
      const last = corrected.split(/[.!?]\s*/).pop() || corrected;
      const lower = last.toLowerCase();
      const first = lower.split(/\s+/)[0]?.replace(/[^\p{L}-]+/gu, "") || "";
      const qWords = new Set(["\u043a\u0430\u043a","\u0447\u0442\u043e","\u0433\u0434\u0435","\u043a\u0443\u0434\u0430","\u043a\u043e\u0433\u0434\u0430","\u043f\u043e\u0447\u0435\u043c\u0443","\u0437\u0430\u0447\u0435\u043c","\u0441\u043a\u043e\u043b\u044c\u043a\u043e","\u043a\u0442\u043e","\u043a\u0430\u043a\u043e\u0439","\u043a\u0430\u043a\u0430\u044f","\u043a\u0430\u043a\u043e\u0435","\u043a\u0430\u043a\u0438\u0435","\u043c\u043e\u0436\u043d\u043e"]);
      corrected += qWords.has(first) ? "?" : ".";
    }

    corrected = corrected.trim();
    correctedForRef.current = corrected;
    if (changes > 0 || corrected !== trimmed) setNotice("Текст исправлен. Можно отредактировать его перед озвучиванием.");
    else setNotice("Ошибок не найдено. Текст готов к озвучиванию.");
    return corrected;
  }, []);

  const handleCorrectClick = useCallback(async () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setNotice(null);
    setStatus("correcting");
    try {
      const corrected = await correctText(trimmed, controller.signal);
      if (controller.signal.aborted) return;
      setText(corrected);
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(e instanceof Error ? e.message : "Не удалось исправить текст.");
    } finally {
      if (abortRef.current === controller) { abortRef.current = null; setStatus("idle"); }
    }
  }, [text, correctText]);

  const speak = useCallback(async () => {
    const original = text.trim();
    if (!original) return;

    abortRef.current?.abort();
    releaseAudio();
    setError(null);
    setNotice(null);
    setStatus("correcting");

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      // 1) Сначала полностью исправляем текст.
      const corrected = await correctText(original, controller.signal);
      if (controller.signal.aborted) return;
      if (corrected !== original) setText(corrected);

      // 2) Только после исправления — озвучиваем исправленную версию.
      setStatus("loading");
      const cacheKey = JSON.stringify({ t: corrected, s: speed, v: "female-natural" });

      const playBlob = async (blob: Blob) => {
        if (controller.signal.aborted) return;
        const objectUrl = URL.createObjectURL(blob);
        urlRef.current = objectUrl;
        const audio = new Audio(objectUrl);
        audio.preload = "auto";
        audioRef.current = audio;
        audio.addEventListener("playing", () => setStatus("playing"));
        audio.addEventListener("pause", () => { if (!audio.ended) setStatus("paused"); });
        audio.addEventListener("ended", () => setStatus("idle"));
        audio.addEventListener("error", () => { setStatus("idle"); setError("Не удалось воспроизвести аудио."); });
        setStatus("playing");
        await audio.play();
      };

      const cached = audioCacheRef.current.get(cacheKey);
      if (cached) { await playBlob(cached); return; }

      const response = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "audio/mpeg" },
        body: JSON.stringify({ text: corrected, emotion: "expressive", speed }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let message = `Не удалось озвучить текст (${response.status}).`;
        try {
          const data = (await response.json()) as { error?: unknown };
          if (typeof data?.error === "string" && data.error) message = data.error;
        } catch {}
        throw new Error(message);
      }

      // Потоковое воспроизведение (MediaSource): начинаем играть по мере прихода чанков.
      const canStream =
        typeof MediaSource !== "undefined" &&
        MediaSource.isTypeSupported("audio/mpeg") &&
        !!response.body;

      if (canStream) {
        const mediaSource = new MediaSource();
        const objectUrl = URL.createObjectURL(mediaSource);
        urlRef.current = objectUrl;
        const audio = new Audio(objectUrl);
        audio.preload = "auto";
        audioRef.current = audio;
        audio.addEventListener("playing", () => setStatus("playing"));
        audio.addEventListener("pause", () => { if (!audio.ended) setStatus("paused"); });
        audio.addEventListener("ended", () => setStatus("idle"));

        const collected: Uint8Array[] = [];
        let streamedOk = true;
        await new Promise<void>((resolve) => {
          mediaSource.addEventListener("sourceopen", async () => {
            try {
              const sb = mediaSource.addSourceBuffer("audio/mpeg");
              const reader = (response.body as ReadableStream<Uint8Array>).getReader();
              let started = false;
              const append = (chunk: Uint8Array) =>
                new Promise<void>((res, rej) => {
                  const onEnd = () => { sb.removeEventListener("updateend", onEnd); sb.removeEventListener("error", onErr); res(); };
                  const onErr = () => { sb.removeEventListener("updateend", onEnd); sb.removeEventListener("error", onErr); rej(new Error("buffer append error")); };
                  sb.addEventListener("updateend", onEnd);
                  sb.addEventListener("error", onErr);
                  sb.appendBuffer(chunk as BufferSource);
                });

              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (controller.signal.aborted) { reader.cancel().catch(() => {}); resolve(); return; }
                if (value && value.byteLength) {
                  collected.push(value);
                  await append(value);
                  if (!started) {
                    started = true;
                    setStatus("playing");
                    audio.play().catch(() => {});
                  }
                }
              }

              if (mediaSource.readyState === "open") {
                try { mediaSource.endOfStream(); } catch {}
              }
              const total = collected.reduce((n, c) => n + c.byteLength, 0);
              const merged = new Uint8Array(total);
              let off = 0;
              for (const c of collected) { merged.set(c, off); off += c.byteLength; }
              const blob = new Blob([merged], { type: "audio/mpeg" });
              if (blob.size > 0) {
                audioCacheRef.current.set(cacheKey, blob);
                if (audioCacheRef.current.size > 20) {
                  const first = audioCacheRef.current.keys().next().value;
                  if (first) audioCacheRef.current.delete(first);
                }
              }
              resolve();
            } catch {
              streamedOk = false;
              resolve();
            }
          }, { once: true });
        });

        if (streamedOk) return;
        if (collected.length > 0) {
          const total = collected.reduce((n, c) => n + c.byteLength, 0);
          const merged = new Uint8Array(total);
          let off = 0; for (const c of collected) { merged.set(c, off); off += c.byteLength; }
          await playBlob(new Blob([merged], { type: "audio/mpeg" }));
          return;
        }
        throw new Error("Не удалось воспроизвести потоковое аудио.");
      }

      // Fallback: обычная загрузка blob.
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      if (blob.size > 0) {
        audioCacheRef.current.set(cacheKey, blob);
        if (audioCacheRef.current.size > 20) {
          const first = audioCacheRef.current.keys().next().value;
          if (first) audioCacheRef.current.delete(first);
        }
      }
      await playBlob(blob);
    } catch (err) {
      if (controller.signal.aborted) return;
      releaseAudio();
      setStatus("idle");
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        setError("Браузер заблокировал автовоспроизведение. Нажмите «Play Message» ещё раз.");
      } else {
        setError(err instanceof Error ? err.message : "Не удалось озвучить текст.");
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, [releaseAudio, text, speed, correctText]);

  const togglePause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) { void audio.play().catch(() => {}); setStatus("playing"); }
    else { audio.pause(); setStatus("paused"); }
  }, []);

  const correcting = status === "correcting";
  const busy = status === "loading";
  const playing = status === "playing";
  const paused = status === "paused";
  const hasAudio = playing || paused;

  return (
    <div className="rounded-[1.5rem] border border-[#D6CABB] bg-white p-5 shadow-[0_6px_24px_rgba(31,45,61,0.05)] sm:p-8">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold tracking-[0.12em] uppercase text-[#4D6080]">Text to Speech</p>
          <h3 className="mt-2 text-2xl font-semibold tracking-tight text-[#2C3E55]">Озвучить сообщение</h3>
        </div>
        <p className="text-sm text-[#74808C]">Текст не сохраняется на сервере</p>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_260px]">
        <div>
          <label htmlFor="tts-text" className="mb-2 block text-base font-medium text-[#2C3E55]">
            Ваше сообщение
          </label>
          <textarea
            id="tts-text"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              // Текст изменился — сбрасываем отметку «уже исправлен».
              correctedForRef.current = "";
              if (notice) setNotice(null);
            }}
            placeholder="Напишите здесь сообщение, которое нужно озвучить..."
            spellCheck={false}
            className="min-h-[220px] w-full resize-y rounded-2xl border border-[#D6CABB] bg-[#FAF6F1] px-5 py-4 text-[1.05rem] leading-relaxed text-[#2C3E55] outline-none transition placeholder:text-[#8C96A0] focus:border-[#4D6080] focus:ring-4 focus:ring-[#4D6080]/10"
          />
          <div className="mt-2 flex items-center justify-between gap-4 text-sm text-[#74808C]">
            <span>Например: «Здравствуйте, мне нужна помощь»</span>
            <span>{text.trim().length} симв.</span>
          </div>
        </div>

        <div className="flex flex-col gap-5 rounded-2xl bg-[#F7F4EF] p-5">
          <div>
            <label htmlFor="tts-lang" className="mb-2 block text-sm font-semibold text-[#3E4F63]">
              Язык
            </label>
            <select
              id="tts-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full rounded-xl border border-[#D6CABB] bg-white px-4 py-3 text-base text-[#2C3E55] outline-none focus:border-[#4D6080] focus:ring-4 focus:ring-[#4D6080]/10"
            >
              <option value="ru">Русский</option>
            </select>
          </div>

          <div>
            <label htmlFor="tts-voice" className="mb-2 block text-sm font-semibold text-[#3E4F63]">
              Голос
            </label>
            <select
              id="tts-voice"
              value={voice}
              onChange={(e) => setVoice(e.target.value)}
              className="w-full rounded-xl border border-[#D6CABB] bg-white px-4 py-3 text-base text-[#2C3E55] outline-none focus:border-[#4D6080] focus:ring-4 focus:ring-[#4D6080]/10"
            >
              <option value="female-natural">Женский, естественный</option>
            </select>
            <p className="mt-2 text-sm leading-relaxed text-[#74808C]">Спокойный и понятный голос.</p>
          </div>

          <div>
            <label htmlFor="tts-speed" className="mb-2 flex items-center justify-between gap-3 text-sm font-semibold text-[#3E4F63]">
              <span>Скорость речи</span>
              <span className="font-medium text-[#6A7480]">{speed.toFixed(2)}×</span>
            </label>
            <input
              id="tts-speed"
              type="range"
              min={0.75}
              max={1.25}
              step={0.05}
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              className="w-full accent-[#4D6080]"
            />
            <div className="mt-1 flex justify-between text-xs text-[#7E8A95]">
              <span>Медленнее</span>
              <span>Быстрее</span>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-[#E3D9CD] pt-6">
        <button
          type="button"
          onClick={() => void handleCorrectClick()}
          disabled={correcting || busy || !text.trim()}
          className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full border border-[#D2C4B3] bg-[#F3EDE4] px-6 py-3 text-base font-semibold text-[#425571] transition hover:bg-[#EFE5D8] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 7h11M4 12h7M4 17h5M16 13l2 2 4-5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          {correcting ? "Исправляю..." : "Исправить текст"}
        </button>

        <button
          type="button"
          onClick={() => void speak()}
          disabled={correcting || busy || !text.trim()}
          className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-[#F4721E] px-7 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-[#E06818] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M8 7.5v9l8-4.5L8 7.5Z" fill="currentColor" />
          </svg>
          {correcting ? "Исправляю..." : busy ? "Генерация речи..." : "Play Message"}
        </button>

        <button
          type="button"
          onClick={togglePause}
          disabled={!hasAudio}
          className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full border border-[#D2C4B3] bg-white px-6 py-3 text-base font-semibold text-[#3E4F63] transition hover:bg-[#E9D9CA] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {playing ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8 6h2.5v12H8V6Zm5.5 0H16v12h-2.5V6Z" fill="currentColor"/></svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8 7.5v9l8-4.5L8 7.5Z" fill="currentColor"/></svg>
          )}
          {playing ? "Pause" : "Pause / Resume"}
        </button>

        <button
          type="button"
          onClick={stop}
          disabled={!hasAudio && !busy && !correcting}
          className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full border border-[#D2C4B3] bg-white px-6 py-3 text-base font-semibold text-[#3E4F63] transition hover:bg-[#E9D9CA] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/></svg>
          Stop
        </button>

        <span className="min-h-[24px] text-sm text-[#6A7480]" aria-live="polite">
          {correcting ? "Исправляю текст..." : busy ? "Генерация речи..." : playing ? "Идёт воспроизведение" : paused ? "Пауза" : ""}
        </span>
      </div>

      {notice && !error && (
        <p className="mt-4 rounded-2xl border border-[#DDD1C3] bg-[#F3EDE4] px-4 py-3 text-sm text-[#4D6080]" role="status">
          {notice}
        </p>
      )}

      {error && (
        <p className="mt-4 rounded-2xl border border-[#F7E2D6] bg-[#FBF1EC] px-4 py-3 text-sm text-[#C4552D]" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
