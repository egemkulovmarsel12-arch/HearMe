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
    <div className="min-h-screen bg-[#4D6080] text-[#FFFFFF]">
      <header className="border-b border-white/15 bg-[#4D6080]/95">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link to="/" className="inline-flex items-center gap-2 text-[#FFFFFF]">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#26364F] text-[#E9D9CA]">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 9.5C7 6.462 9.462 4 12.5 4S18 6.462 18 9.5c0 2.02-1.09 3.784-2.714 4.74-.49.288-.786.83-.786 1.398V17" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/><path d="M9 17h7M12 17v3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>
            </span>
            <span className="text-lg font-semibold tracking-tight">HearMe</span>
          </Link>
          <Link to="/" className="text-sm font-medium text-[#FFFFFF] underline underline-offset-4">?? ???????</Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold tracking-[0.12em] uppercase text-[#FFFFFF]">?????? ????</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-[#FFFFFF]">Мои сообщения</h1>
            <p className="mt-3 text-base leading-relaxed text-[#C9D5E3]">Здесь появляются чаты людей, которые написали вам по QR-коду.</p>
          </div>
          <button type="button" onClick={() => void createRoom()} disabled={creating} className="inline-flex items-center justify-center rounded-full bg-[#E9D9CA] px-6 py-3 text-sm font-semibold text-[#26364F] hover:bg-[#DDD0C2] disabled:opacity-50">
            {creating ? "???????..." : "??????? QR-???"}
          </button>
        </div>

        <div className="mt-6 rounded-2xl border border-[#3E5270] bg-[#26364F] p-5">
          <label htmlFor="owner-name" className="block text-sm font-medium text-[#EAF0F6]">???? ??? (????? ???????????)</label>
          <input id="owner-name" value={ownerName} onChange={(e) => { setOwnerName(e.target.value); try { localStorage.setItem("hearme:ownerName", e.target.value); } catch {} }} className="mt-2 w-full max-w-sm rounded-xl border border-[#3E5270] bg-[#2E405C] px-4 py-3 text-base text-[#FFFFFF] outline-none focus:border-[#E9D9CA] focus:ring-4 focus:ring-[#E9D9CA]/15" />
        </div>

        {error && <p className="mt-4 rounded-2xl border border-[#7A4A3A] bg-[#FBF1EC] px-4 py-3 text-sm text-[#C4552D]">{error}</p>}

        <div className="mt-6">
          {loading ? (
            <p className="text-[#C9D5E3]">Загружаем...</p>
          ) : rooms.length === 0 ? (
            <div className="rounded-2xl border border-[#3E5270] bg-[#26364F] p-8 text-center">
              <p className="text-lg font-medium text-[#FFFFFF]">???? ??? ?????</p>
              <p className="mt-2 text-base text-[#C9D5E3]">Создайте QR-код для общения и покажите его человеку. Когда он отсканирует и напишет — чат появится здесь.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {rooms.map((room) => (
                <Link key={room.id} to="/chat/$roomId" params={{ roomId: room.id }} className="block rounded-2xl border border-[#3E5270] bg-[#26364F] p-5 transition hover:bg-[#2E405C]">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-base font-semibold text-[#FFFFFF]">{room.name}</p>
                      <p className="mt-1 truncate text-sm text-[#C9D5E3]">
                        {room.lastMessage ? <><span className="font-medium text-[#D7DFE8]">{room.lastMessage.from === "owner" ? "??" : "??????????"}:</span> {room.lastMessage.text}</> : "????????? ???? ???"}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-xs text-[#B9C7D8]">{formatTime(room.lastMessage?.createdAt || room.createdAt)}</p>
                      <p className="mt-2 inline-flex rounded-full bg-[#2E405C] px-2.5 py-1 text-xs font-medium text-[#C9D5E3]">{room.messageCount || 0} ?????.</p>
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
