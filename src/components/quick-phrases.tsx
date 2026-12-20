import { useEffect, useRef, useState } from "react";

type Phrase = { id: string; text: string; custom?: boolean };
type Category = { title: string; items: Phrase[] };

const STORAGE_KEY = "hearme:quick-phrases:v1";

const DEFAULT_CATEGORIES: Category[] = [
  {
    title: "Общение",
    items: [
      { id: "d1", text: "Здравствуйте." },
      { id: "d2", text: "Я вас не слышу, пожалуйста, говорите в микрофон или напишите." },
      { id: "d3", text: "Повторите, пожалуйста, помедленнее." },
      { id: "d4", text: "Спасибо." },
      { id: "d5", text: "До свидания." },
    ],
  },
  {
    title: "Помощь",
    items: [
      { id: "h1", text: "Помогите, пожалуйста." },
      { id: "h2", text: "Вызовите, пожалуйста, помощь." },
      { id: "h3", text: "Мне нужна медицинская помощь." },
    ],
  },
  {
    title: "В городе",
    items: [
      { id: "c1", text: "Сколько это стоит?" },
      { id: "c2", text: "Где находится ближайшая остановка?" },
      { id: "c3", text: "Где находится выход?" },
      { id: "c4", text: "Можно мне воду, пожалуйста?" },
    ],
  },
];

function loadCustom(): Phrase[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is { id: string; text: string } => !!x && typeof (x as any).id === "string" && typeof (x as any).text === "string")
      .map((x) => ({ id: x.id, text: x.text, custom: true }));
  } catch {
    return [];
  }
}

function saveCustom(items: Phrase[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.map(({ id, text }) => ({ id, text }))));
  } catch {}
}

export function QuickPhrases() {
  const [custom, setCustom] = useState<Phrase[]>(() => loadCustom());
  const [newText, setNewText] = useState("");
  const [adding, setAdding] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const stopAudio = () => {
    abortRef.current?.abort();
    abortRef.current = null;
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
    setActiveId(null);
    setLoadingId(null);
  };

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      const audio = audioRef.current;
      if (audio) { audio.pause(); audio.src = ""; }
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  useEffect(() => {
    saveCustom(custom);
  }, [custom]);

  const speak = async (phrase: Phrase) => {
    // Повторный клик по той же карточке останавливает воспроизведение.
    if (activeId === phrase.id || loadingId === phrase.id) {
      stopAudio();
      return;
    }

    stopAudio();
    setError(null);
    setLoadingId(phrase.id);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "audio/mpeg" },
        body: JSON.stringify({ text: phrase.text, emotion: "expressive" }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let message = `Не удалось озвучить фразу (${response.status}).`;
        try {
          const data = (await response.json()) as { error?: unknown };
          if (typeof data?.error === "string" && data.error) message = data.error;
        } catch {}
        throw new Error(message);
      }

      const blob = await response.blob();
      if (controller.signal.aborted) return;

      const objectUrl = URL.createObjectURL(blob);
      urlRef.current = objectUrl;
      const audio = new Audio(objectUrl);
      audio.preload = "auto";
      audioRef.current = audio;

      audio.addEventListener("playing", () => {
        setLoadingId(null);
        setActiveId(phrase.id);
      });
      audio.addEventListener("ended", () => {
        if (urlRef.current === objectUrl) {
          URL.revokeObjectURL(objectUrl);
          urlRef.current = null;
        }
        audioRef.current = null;
        setActiveId(null);
        setLoadingId(null);
      });
      audio.addEventListener("error", () => {
        if (urlRef.current === objectUrl) {
          URL.revokeObjectURL(objectUrl);
          urlRef.current = null;
        }
        audioRef.current = null;
        setActiveId(null);
        setLoadingId(null);
        setError("Не удалось воспроизвести аудио.");
      });

      setActiveId(phrase.id); // визуальная индикация сразу
      await audio.play();
    } catch (e) {
      if (controller.signal.aborted) return;
      if (urlRef.current) { URL.revokeObjectURL(urlRef.current); urlRef.current = null; }
      audioRef.current = null;
      setActiveId(null);
      setLoadingId(null);
      if (e instanceof DOMException && e.name === "NotAllowedError") {
        setError("Браузер заблокировал воспроизведение. Нажмите ещё раз.");
      } else {
        setError(e instanceof Error ? e.message : "Не удалось озвучить фразу.");
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const addCustom = () => {
    const text = newText.trim();
    if (!text) return;
    const item: Phrase = { id: `u_${Date.now().toString(36)}`, text, custom: true };
    setCustom((prev) => [...prev, item]);
    setNewText("");
    setAdding(false);
  };

  const removeCustom = (id: string) => {
    if (activeId === id || loadingId === id) stopAudio();
    setCustom((prev) => prev.filter((p) => p.id !== id));
  };

  return (
    <section className="rounded-[1.5rem] border border-[#3E5270] bg-[#26364F] p-6 shadow-sm  sm:p-8">
      <div className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#E9D9CA]">Быстрые фразы</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#FFFFFF]">Сказать одним нажатием</h2>
        <p className="mt-2 text-sm text-[#C9D5E3]">Нажмите на карточку — фраза сразу озвучится.</p>
      </div>

      <div className="space-y-7">
        {DEFAULT_CATEGORIES.map((cat) => (
          <div key={cat.title}>
            <h3 className="mb-3 text-sm font-semibold text-[#C9D5E3]">{cat.title}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {cat.items.map((phrase) => (
                <PhraseCard
                  key={phrase.id}
                  phrase={phrase}
                  active={activeId === phrase.id}
                  loading={loadingId === phrase.id}
                  onClick={() => void speak(phrase)}
                />
              ))}
            </div>
          </div>
        ))}

        <div>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-[#C9D5E3]">Мои фразы</h3>
            {!adding && (
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="text-sm font-medium text-[#E9D9CA] transition hover:text-[#3A4D66]"
              >
                + Добавить
              </button>
            )}
          </div>

          {custom.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {custom.map((phrase) => (
                <PhraseCard
                  key={phrase.id}
                  phrase={phrase}
                  active={activeId === phrase.id}
                  loading={loadingId === phrase.id}
                  onClick={() => void speak(phrase)}
                  onRemove={() => removeCustom(phrase.id)}
                />
              ))}
            </div>
          )}

          {adding && (
            <div className="mt-3 flex flex-col gap-3 rounded-2xl border border-[#3E5270] bg-[#2E405C] p-4 sm:flex-row sm:items-center">
              <input
                type="text"
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") addCustom(); if (e.key === "Escape") { setAdding(false); setNewText(""); } }}
                placeholder="Введите свою фразу..."
                className="min-w-0 flex-1 rounded-xl border border-[#3E5270] bg-[#26364F] px-4 py-3 text-[15px] text-[#FFFFFF] outline-none transition placeholder:text-[#AEBBCC] focus:border-[#E9D9CA] focus:ring-4 focus:ring-[#E9D9CA]/15"
                autoFocus
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={addCustom}
                  disabled={!newText.trim()}
                  className="inline-flex items-center justify-center rounded-full bg-[#E9D9CA] px-5 py-2.5 text-sm font-semibold text-[#26364F] transition hover:bg-[#DDD0C2] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Сохранить
                </button>
                <button
                  type="button"
                  onClick={() => { setAdding(false); setNewText(""); }}
                  className="inline-flex items-center justify-center rounded-full border border-[#3E5270] bg-[#26364F] px-4 py-2.5 text-sm font-medium text-[#C9D5E3] transition hover:bg-[#2E405C]"
                >
                  Отмена
                </button>
              </div>
            </div>
          )}

          {!adding && custom.length === 0 && (
            <p className="text-sm text-[#B9C7D8]">Можно добавить свою фразу — она сохранится на этом устройстве.</p>
          )}
        </div>
      </div>

      {error && (
        <p className="mt-5 rounded-2xl bg-[#FBF1EC] px-4 py-3 text-sm text-[#C4552D]" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function PhraseCard({
  phrase,
  active,
  loading,
  onClick,
  onRemove,
}: {
  phrase: Phrase;
  active: boolean;
  loading: boolean;
  onClick: () => void;
  onRemove?: () => void;
}) {
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onClick}
        className={`group flex min-h-[88px] w-full items-start gap-3 rounded-2xl border px-4 py-4 text-left transition ${
          active || loading
            ? "border-[#3E5270] bg-[#F1EAE1] shadow-sm ring-2 ring-[#4D6080]/15"
            : "border-[#3E5270] bg-[#2E405C] hover:border-[#3E5270] hover:bg-[#2E405C]"
        }`}
      >
        <span
          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition ${
            active || loading ? "bg-[#4D6080] text-white" : "bg-[#EFE6DA] text-[#C9D5E3] group-hover:bg-[#EAE1D6]"
          }`}
          aria-hidden="true"
        >
          {loading ? <LoadingDots /> : <SpeakerIcon active={active} />}
        </span>
        <span className="min-w-0 flex-1 pr-5">
          <span className={`block text-[15px] leading-relaxed ${active ? "text-[#FFFFFF]" : "text-[#2f2a24]"}`}>
            {phrase.text}
          </span>
          <span className="mt-1 block text-xs text-[#B9C7D8]">
            {loading ? "Загружаю..." : active ? "Озвучивается..." : "Нажмите, чтобы озвучить"}
          </span>
        </span>
      </button>

      {onRemove && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onRemove(); }}
          className="absolute right-2 top-2 rounded-full p-1.5 text-[#A89F95] transition hover:bg-[#F2EBE2] hover:text-[#B4532A]"
          aria-label="Удалить фразу"
          title="Удалить"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
            <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </div>
  );
}

function SpeakerIcon({ active }: { active: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 9v6h3l4 4V5L7 9H4Z" fill="currentColor" fillOpacity={active ? 1 : 0.9} />
      {active && <path d="M15 9a3 3 0 0 1 0 6M18 7a6 6 0 0 1 0 10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />}
    </svg>
  );
}

function LoadingDots() {
  return (
    <span className="inline-flex gap-0.5" aria-hidden="true">
      <span className="h-1 w-1 animate-pulse rounded-full bg-current" />
      <span className="h-1 w-1 animate-pulse rounded-full bg-current [animation-delay:120ms]" />
      <span className="h-1 w-1 animate-pulse rounded-full bg-current [animation-delay:240ms]" />
    </span>
  );
}
