import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

type Msg = { id: string; from: "owner" | "guest"; name: string; text: string; createdAt: string };
type Room = { id: string; name: string; ownerName: string; createdAt: string };

export const Route = createFileRoute("/chat/$roomId")({
  component: ChatPage,
});

function getOwnerToken(): string {
  try { return localStorage.getItem("hearme:ownerToken") || ""; } catch { return ""; }
}
function getGuestName(): string {
  try { return localStorage.getItem("hearme:guestName") || ""; } catch { return ""; }
}
function setGuestName(v: string) {
  try { localStorage.setItem("hearme:guestName", v); } catch {}
}

function formatTime(iso: string) {
  try { return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); } catch { return ""; }
}

function ChatPage() {
  const { roomId } = Route.useParams();
  const [room, setRoom] = useState<Room | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState<boolean>(() => {
    try { return localStorage.getItem("hearme:autoSpeak") !== "0"; } catch { return true; }
  });
  const [guestName, setGuestNameState] = useState<string>(() => getGuestName());
  const [nameReady, setNameReady] = useState<boolean>(() => !!getGuestName());
  const listRef = useRef<HTMLDivElement | null>(null);
  const seenIds = useRef<Set<string>>(new Set());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const spokenIds = useRef<Set<string>>(new Set());
  const ownerToken = getOwnerToken();
  const [isOwner, setIsOwner] = useState(false);

  useEffect(() => { try { localStorage.setItem("hearme:autoSpeak", autoSpeak ? "1" : "0"); } catch {} }, [autoSpeak]);

  // Determine owner by checking inbox rooms
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!ownerToken) return;
      try {
        const r = await fetch(`/api/chat/rooms?ownerToken=${encodeURIComponent(ownerToken)}`);
        if (!r.ok) return;
        const d = await r.json() as { rooms?: { id: string }[] };
        if (!cancelled && d.rooms?.some((x) => x.id === roomId)) setIsOwner(true);
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [ownerToken, roomId]);

  // Load room + messages
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setStatus("loading");
      setError(null);
      try {
        const [r1, r2] = await Promise.all([
          fetch(`/api/chat/rooms/${encodeURIComponent(roomId)}`),
          fetch(`/api/chat/rooms/${encodeURIComponent(roomId)}/messages`),
        ]);
        if (!r1.ok) throw new Error("Комната не найдена.");
        const roomData = await r1.json() as { room: Room };
        const msgData = r2.ok ? await r2.json() as { messages: Msg[] } : { messages: [] };
        if (cancelled) return;
        setRoom(roomData.room);
        const msgs = Array.isArray(msgData.messages) ? msgData.messages : [];
        for (const m of msgs) { seenIds.current.add(m.id); spokenIds.current.add(m.id); }
        setMessages(msgs);
        setStatus("ready");
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Не удалось загрузить чат.");
        setStatus("error");
      }
    })();
    return () => { cancelled = true; };
  }, [roomId]);

  // SSE realtime
  useEffect(() => {
    if (status !== "ready") return;
    const es = new EventSource(`/api/chat/rooms/${encodeURIComponent(roomId)}/stream`);
    es.addEventListener("message", (ev) => {
      try {
        const msg = JSON.parse((ev as MessageEvent).data) as Msg;
        if (!msg?.id || seenIds.current.has(msg.id)) return;
        seenIds.current.add(msg.id);
        setMessages((prev) => [...prev, msg]);
      } catch {}
    });
    return () => { es.close(); };
  }, [roomId, status]);

  // Autoscroll
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  // Auto speak incoming messages (from the other side)
  useEffect(() => {
    if (!autoSpeak || status !== "ready") return;
    const last = messages[messages.length - 1];
    if (!last) return;
    if (spokenIds.current.has(last.id)) return;
    // Speak messages from the other side
    const myRole = isOwner ? "owner" : "guest";
    if (last.from === myRole) { spokenIds.current.add(last.id); return; }
    spokenIds.current.add(last.id);
    void speakText(last.text);
  }, [messages, autoSpeak, isOwner, status]);

  const speakText = async (t: string) => {
    try {
      if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
      const r = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "audio/mpeg" },
        body: JSON.stringify({ text: t, emotion: "expressive", speed: 1 }),
      });
      if (!r.ok) return;
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = new Audio(url);
      audioRef.current = a;
      a.onended = () => { URL.revokeObjectURL(url); };
      await a.play().catch(() => {});
    } catch {}
  };

  const send = async () => {
    const content = text.trim();
    if (!content || sending) return;
    if (!isOwner && !nameReady) return;
    setSending(true);
    setError(null);
    try {
      const from = isOwner ? "owner" : "guest";
      const name = isOwner ? (room?.ownerName || "Я") : (guestName.trim() || "Гость");
      const res = await fetch(`/api/chat/rooms/${encodeURIComponent(roomId)}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: content, from, name, ownerToken: isOwner ? ownerToken : undefined }),
      });
      const data = await res.json().catch(() => ({})) as { message?: Msg; error?: string };
      if (!res.ok) throw new Error(data?.error || "Не удалось отправить сообщение.");
      if (data.message && !seenIds.current.has(data.message.id)) {
        seenIds.current.add(data.message.id);
        setMessages((prev) => [...prev, data.message as Msg]);
      }
      setText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось отправить сообщение.");
    } finally {
      setSending(false);
    }
  };

  const submitName = () => {
    const n = guestName.trim();
    if (!n) return;
    setGuestName(n);
    setNameReady(true);
  };

  return (
    <div className="min-h-screen bg-[#4D6080] text-[#FFFFFF]">
      <header className="border-b border-white/15 bg-[#4D6080]/95">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link to="/" className="inline-flex items-center gap-2 text-[#FFFFFF]">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#26364F] text-[#E9D9CA]">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 9.5C7 6.462 9.462 4 12.5 4S18 6.462 18 9.5c0 2.02-1.09 3.784-2.714 4.74-.49.288-.786.83-.786 1.398V17" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/><path d="M9 17h7M12 17v3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>
            </span>
            <span className="text-lg font-semibold tracking-tight">HearMe</span>
          </Link>
          <div className="flex items-center gap-3">
            {isOwner && <Link to="/inbox" className="text-sm font-medium text-[#FFFFFF] underline underline-offset-4">??? ?????????</Link>}
            <label className="inline-flex items-center gap-2 text-sm text-[#FFFFFF]">
              <input type="checkbox" checked={autoSpeak} onChange={(e) => setAutoSpeak(e.target.checked)} className="accent-[#E9D9CA]" />
              ??????????
            </label>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-5">
          <p className="text-sm font-semibold tracking-[0.12em] uppercase text-[#FFFFFF]">???</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#FFFFFF]">
            {room ? room.name : "????????..."}
          </h1>
          <p className="mt-2 text-sm text-[#D7DFE8]">
            {isOwner ? "?? ? ???????? ????? ????. ???????? ???????????." : "?? ? ????. ???????? ????????? ? ?????????? ?????? ??? ?? ????? ??????????."}
          </p>
        </div>

        {status === "loading" && <p className="text-[#C9D5E3]">Загружаем чат...</p>}
        {status === "error" && <p className="rounded-2xl border border-[#7A4A3A] bg-[#FBF1EC] px-4 py-3 text-sm text-[#C4552D]">{error || "Чат не найден."}</p>}

        {status === "ready" && !isOwner && !nameReady && (
          <div className="mb-5 rounded-2xl border border-[#3E5270] bg-[#26364F] p-5">
            <label htmlFor="guest-name" className="block text-base font-medium text-[#FFFFFF]">??? ??? ????????????</label>
            <p className="mt-1 text-sm text-[#C9D5E3]">Имя увидит собеседник.</p>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <input id="guest-name" value={guestName} onChange={(e) => setGuestNameState(e.target.value)} placeholder="????????: ?????" className="min-w-0 flex-1 rounded-xl border border-[#3E5270] bg-[#2E405C] px-4 py-3 text-base text-[#FFFFFF] outline-none focus:border-[#E9D9CA] focus:ring-4 focus:ring-[#E9D9CA]/15" />
              <button type="button" onClick={submitName} disabled={!guestName.trim()} className="rounded-full bg-[#E9D9CA] px-6 py-3 text-base font-semibold text-[#26364F] disabled:opacity-45">??????????</button>
            </div>
          </div>
        )}

        {status === "ready" && (isOwner || nameReady) && (
          <div className="rounded-[1.5rem] border border-[#3E5270] bg-[#26364F] shadow-[0_8px_28px_rgba(24,36,54,0.12)]">
            <div ref={listRef} className="h-[52vh] min-h-[320px] overflow-y-auto px-4 py-5 sm:px-6" aria-live="polite">
              {messages.length === 0 ? (
                <div className="flex h-full items-center justify-center text-center">
                  <p className="max-w-sm text-base leading-relaxed text-[#C9D5E3]">Пока сообщений нет. Напишите первое сообщение.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {messages.map((m) => {
                    const mine = (isOwner && m.from === "owner") || (!isOwner && m.from === "guest");
                    return (
                      <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                        <div className={`max-w-[85%] rounded-2xl px-4 py-3 ${mine ? "bg-[#4D6080] text-white" : "bg-[#2E405C] text-[#FFFFFF] border border-[#3E5270]"}`}>
                          <p className={`text-xs font-medium ${mine ? "text-[#D7EAE8]" : "text-[#C9D5E3]"}`}>{m.name}</p>
                          <p className="mt-1 whitespace-pre-wrap break-words text-[0.98rem] leading-relaxed">{m.text}</p>
                          <p className={`mt-1 text-[11px] ${mine ? "text-[#D7EAE8]" : "text-[#AEBBCC]"}`}>{formatTime(m.createdAt)}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="border-t border-[#3E5270] p-4 sm:p-5">
              <label htmlFor="chat-msg" className="sr-only">Сообщение</label>
              <div className="flex flex-col gap-3 sm:flex-row">
                <textarea
                  id="chat-msg"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
                  placeholder="???????? ?????????..."
                  rows={2}
                  className="min-h-[56px] min-w-0 flex-1 resize-y rounded-2xl border border-[#3E5270] bg-[#2E405C] px-4 py-3 text-base text-[#FFFFFF] outline-none focus:border-[#E9D9CA] focus:ring-4 focus:ring-[#E9D9CA]/15"
                />
                <button type="button" onClick={() => void send()} disabled={sending || !text.trim()} className="inline-flex min-h-[52px] items-center justify-center rounded-full bg-[#E9D9CA] px-7 py-3 text-base font-semibold text-[#26364F] transition hover:bg-[#DDD0C2] disabled:opacity-45">
                  {sending ? "Отправка..." : "Отправить"}
                </button>
              </div>
              {error && <p className="mt-3 text-sm text-[#C4552D]" role="alert">{error}</p>}
              <p className="mt-3 text-xs text-[#B9C7D8]">Enter — отправить, Shift+Enter — новая строка.</p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
