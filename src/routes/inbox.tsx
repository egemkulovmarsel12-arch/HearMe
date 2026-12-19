import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

type Room = {
  id: string;
  name: string;
  ownerName: string;
  createdAt: string;
  lastMessage?: { text: string; from: "owner" | "guest"; createdAt: string } | null;
  messageCount?: number;
};

export const Route = createFileRoute("/inbox")({
  component: InboxPage,
});

function getOrCreateOwnerToken(): string {
  try {
    let t = localStorage.getItem("hearme:ownerToken");
    if (!t) {
      t = (crypto?.randomUUID?.() || Math.random().toString(36).slice(2)) + Math.random().toString(36).slice(2);
      localStorage.setItem("hearme:ownerToken", t);
    }
    return t;
  } catch {
    return "local-owner";
  }
}

function formatTime(iso?: string) {
  if (!iso) return "";
  try { return new Date(iso).toLocaleString([], { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch { return ""; }
}

function InboxPage() {
  const [ownerToken] = useState(() => getOrCreateOwnerToken());
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ownerName, setOwnerName] = useState(() => { try { return localStorage.getItem("hearme:ownerName") || "Я"; } catch { return "Я"; } });
  const [creating, setCreating] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch(`/api/chat/rooms?ownerToken=${encodeURIComponent(ownerToken)}`);
      const d = await r.json() as { rooms?: Room[]; error?: string };
      if (!r.ok) throw new Error(d?.error || "Не удалось загрузить чаты.");
      setRooms(Array.isArray(d.rooms) ? d.rooms : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить чаты.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const t = setInterval(() => { void loadQuiet(); }, 5000);
    const onFocus = () => { void loadQuiet(); };
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(t); window.removeEventListener("focus", onFocus); };
  }, []);

  const loadQuiet = async () => {
    try {
      const r = await fetch(`/api/chat/rooms?ownerToken=${encodeURIComponent(ownerToken)}`);
      const d = await r.json() as { rooms?: Room[] };
      if (r.ok && Array.isArray(d.rooms)) setRooms(d.rooms);
    } catch {}
  };

  const createRoom = async () => {
    setCreating(true);
    setError(null);
    try {
      try { localStorage.setItem("hearme:ownerName", ownerName.trim() || "Я"); } catch {}
      const r = await fetch("/api/chat/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerToken, ownerName: ownerName.trim() || "Я", name: "Чат со мной" }),
      });
      const d = await r.json() as { roomId?: string; error?: string };
      if (!r.ok || !d.roomId) throw new Error(d?.error || "Не удалось создать комнату.");
      await load();
      // navigate to room
      window.location.href = `/chat/${encodeURIComponent(d.roomId)}`;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось создать комнату.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#E9D9CA] text-[#2C3E55]">
      <header className="border-b border-[#DDD1C3] bg-[#E9D9CA]/95">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link to="/" className="inline-flex items-center gap-2 text-[#2C3E55]">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#E7DDD1] text-[#4D6080]">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 9.5C7 6.462 9.462 4 12.5 4S18 6.462 18 9.5c0 2.02-1.09 3.784-2.714 4.74-.49.288-.786.83-.786 1.398V17" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/><path d="M9 17h7M12 17v3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>
            </span>
            <span className="text-lg font-semibold tracking-tight">HearMe</span>
          </Link>
          <Link to="/" className="text-sm font-medium text-[#4D6080] underline underline-offset-4">На главную</Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold tracking-[0.12em] uppercase text-[#4D6080]">Личный кабинет</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-[#2C3E55]">Мои сообщения</h1>
            <p className="mt-3 text-base leading-relaxed text-[#6A7480]">Здесь появляются чаты людей, которые написали вам по QR-коду.</p>
          </div>
          <button type="button" onClick={() => void createRoom()} disabled={creating} className="inline-flex items-center justify-center rounded-full bg-[#F4721E] px-6 py-3 text-sm font-semibold text-white hover:bg-[#E06818] disabled:opacity-50">
            {creating ? "Создаём..." : "Создать QR-чат"}
          </button>
        </div>

        <div className="mt-6 rounded-2xl border border-[#DDD1C3] bg-white p-5">
          <label htmlFor="owner-name" className="block text-sm font-medium text-[#3E4F63]">Ваше имя (видят собеседники)</label>
          <input id="owner-name" value={ownerName} onChange={(e) => { setOwnerName(e.target.value); try { localStorage.setItem("hearme:ownerName", e.target.value); } catch {} }} className="mt-2 w-full max-w-sm rounded-xl border border-[#D6CABB] bg-[#FAF6F1] px-4 py-3 text-base text-[#2C3E55] outline-none focus:border-[#4D6080] focus:ring-4 focus:ring-[#4D6080]/10" />
        </div>

        {error && <p className="mt-4 rounded-2xl border border-[#F7E2D6] bg-[#FBF1EC] px-4 py-3 text-sm text-[#C4552D]">{error}</p>}

        <div className="mt-6">
          {loading ? (
            <p className="text-[#6A7480]">Загружаем...</p>
          ) : rooms.length === 0 ? (
            <div className="rounded-2xl border border-[#DDD1C3] bg-white p-8 text-center">
              <p className="text-lg font-medium text-[#2C3E55]">Пока нет чатов</p>
              <p className="mt-2 text-base text-[#74808C]">Создайте QR-код для общения и покажите его человеку. Когда он отсканирует и напишет — чат появится здесь.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {rooms.map((room) => (
                <Link key={room.id} to="/chat/$roomId" params={{ roomId: room.id }} className="block rounded-2xl border border-[#DDD1C3] bg-white p-5 transition hover:border-[#C9DAD5] hover:bg-[#FAFCFB]">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-base font-semibold text-[#2C3E55]">{room.name}</p>
                      <p className="mt-1 truncate text-sm text-[#6A7480]">
                        {room.lastMessage ? <><span className="font-medium text-[#556476]">{room.lastMessage.from === "owner" ? "Вы" : "Собеседник"}:</span> {room.lastMessage.text}</> : "Сообщений пока нет"}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-xs text-[#7E8A95]">{formatTime(room.lastMessage?.createdAt || room.createdAt)}</p>
                      <p className="mt-2 inline-flex rounded-full bg-[#EFE5D8] px-2.5 py-1 text-xs font-medium text-[#6A7480]">{room.messageCount || 0} сообщ.</p>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
