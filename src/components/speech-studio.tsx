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

    const response = await fetch("/api/correct", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ text: trimmed, grammar: true, questions: "smart" }),
      signal,
    });
    const data = (await response.json().catch(() => ({}))) as { corrected?: string; warning?: string; error?: string; changes?: number };
    if (!response.ok) {
      throw new Error((data as any)?.error || (data as any)?.warning || `Не удалось исправить текст (${response.status}).`);
    }
    const corrected = typeof data.corrected === "string" && data.corrected.trim() ? data.corrected.trim() : trimmed;
    correctedForRef.current = corrected;
    if (typeof data.warning === "string" && data.warning) {
      setNotice(data.warning);
    } else if ((data.changes ?? 0) > 0 || corrected !== trimmed) {
      setNotice("Текст исправлен. Можно отредактировать его перед озвучиванием.");
    } else {
      setNotice("Ошибок не найдено. Текст готов к озвучиванию.");
    }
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
    <div className="rounded-[1.5rem] border border-[#3E5270] bg-[#26364F] p-5 shadow-[0_6px_24px_rgba(31,45,61,0.05)] sm:p-8">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold tracking-[0.12em] uppercase text-[#E9D9CA]">Text to Speech</p>
          <h3 className="mt-2 text-2xl font-semibold tracking-tight text-[#FFFFFF]">Озвучить сообщение</h3>
        </div>
        <p className="text-sm text-[#C9D5E3]">Текст не сохраняется на сервере</p>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_260px]">
        <div>
          <label htmlFor="tts-text" className="mb-2 block text-base font-medium text-[#FFFFFF]">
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
            className="min-h-[220px] w-full resize-y rounded-2xl border border-[#3E5270] bg-[#2E405C] px-5 py-4 text-[1.05rem] leading-relaxed text-[#FFFFFF] outline-none transition placeholder:text-[#AEBBCC] focus:border-[#E9D9CA] focus:ring-4 focus:ring-[#E9D9CA]/15"
          />
          <div className="mt-2 flex items-center justify-between gap-4 text-sm text-[#C9D5E3]">
            <span>Например: «Здравствуйте, мне нужна помощь»</span>
            <span>{text.trim().length} симв.</span>
          </div>
        </div>

        <div className="flex flex-col gap-5 rounded-2xl bg-[#F7F4EF] p-5">
          <div>
            <label htmlFor="tts-lang" className="mb-2 block text-sm font-semibold text-[#EAF0F6]">
              Язык
            </label>
            <select
              id="tts-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full rounded-xl border border-[#3E5270] bg-[#26364F] px-4 py-3 text-base text-[#FFFFFF] outline-none focus:border-[#E9D9CA] focus:ring-4 focus:ring-[#E9D9CA]/15"
            >
              <option value="ru">Русский</option>
            </select>
          </div>

          <div>
            <label htmlFor="tts-voice" className="mb-2 block text-sm font-semibold text-[#EAF0F6]">
              Голос
            </label>
            <select
              id="tts-voice"
              value={voice}
              onChange={(e) => setVoice(e.target.value)}
              className="w-full rounded-xl border border-[#3E5270] bg-[#26364F] px-4 py-3 text-base text-[#FFFFFF] outline-none focus:border-[#E9D9CA] focus:ring-4 focus:ring-[#E9D9CA]/15"
            >
              <option value="female-natural">Женский, естественный</option>
            </select>
            <p className="mt-2 text-sm leading-relaxed text-[#C9D5E3]">Спокойный и понятный голос.</p>
          </div>

          <div>
            <label htmlFor="tts-speed" className="mb-2 flex items-center justify-between gap-3 text-sm font-semibold text-[#EAF0F6]">
              <span>Скорость речи</span>
              <span className="font-medium text-[#C9D5E3]">{speed.toFixed(2)}×</span>
            </label>
            <input
              id="tts-speed"
              type="range"
              min={0.75}
              max={1.25}
              step={0.05}
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              className="w-full accent-[#E9D9CA]"
            />
            <div className="mt-1 flex justify-between text-xs text-[#B9C7D8]">
              <span>Медленнее</span>
              <span>Быстрее</span>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-[#3E5270] pt-6">
        <button
          type="button"
          onClick={() => void handleCorrectClick()}
          disabled={correcting || busy || !text.trim()}
          className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full border border-[#3E5270] bg-[#2E405C] px-6 py-3 text-base font-semibold text-[#EAF0F6] transition hover:bg-[#2E405C] disabled:cursor-not-allowed disabled:opacity-45"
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
          className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-[#E9D9CA] px-7 py-3 text-base font-semibold text-[#26364F] shadow-sm transition hover:bg-[#DDD0C2] disabled:cursor-not-allowed disabled:opacity-45"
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
          className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full border border-[#3E5270] bg-[#26364F] px-6 py-3 text-base font-semibold text-[#EAF0F6] transition hover:bg-[#2E405C] disabled:cursor-not-allowed disabled:opacity-45"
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
          className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full border border-[#3E5270] bg-[#26364F] px-6 py-3 text-base font-semibold text-[#EAF0F6] transition hover:bg-[#2E405C] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/></svg>
          Stop
        </button>

        <span className="min-h-[24px] text-sm text-[#C9D5E3]" aria-live="polite">
          {correcting ? "Исправляю текст..." : busy ? "Генерация речи..." : playing ? "Идёт воспроизведение" : paused ? "Пауза" : ""}
        </span>
      </div>

      {notice && !error && (
        <p className="mt-4 rounded-2xl border border-[#3E5270] bg-[#2E405C] px-4 py-3 text-sm text-[#E9D9CA]" role="status">
          {notice}
        </p>
      )}

      {error && (
        <p className="mt-4 rounded-2xl border border-[#7A4A3A] bg-[#FBF1EC] px-4 py-3 text-sm text-[#C4552D]" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
