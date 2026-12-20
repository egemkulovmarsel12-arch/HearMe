import { useEffect, useMemo, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";

const STORAGE_KEY = "hearme:qr-contact:v1";
const CHAT_ROOM_KEY = "hearme:chat-room:v1";
const OWNER_TOKEN_KEY = "hearme:ownerToken";
const OWNER_NAME_KEY = "hearme:ownerName";

type SavedContact = { name: string; phone: string };
type ChatRoomSaved = { roomId: string; ownerName: string };

function getOrCreateOwnerToken(): string {
  try {
    let t = localStorage.getItem(OWNER_TOKEN_KEY);
    if (!t) {
      t = (crypto?.randomUUID?.() || Math.random().toString(36).slice(2)) + Math.random().toString(36).slice(2);
      localStorage.setItem(OWNER_TOKEN_KEY, t);
    }
    return t;
  } catch {
    return "local-owner";
  }
}

function loadSaved(): SavedContact {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { name: "", phone: "" };
    const parsed = JSON.parse(raw) as Partial<SavedContact>;
    return {
      name: typeof parsed.name === "string" ? parsed.name : "",
      phone: typeof parsed.phone === "string" ? parsed.phone : "",
    };
  } catch {
    return { name: "", phone: "" };
  }
}

function loadSavedRoom(): ChatRoomSaved | null {
  try {
    const raw = localStorage.getItem(CHAT_ROOM_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<ChatRoomSaved>;
    if (typeof p.roomId === "string" && p.roomId) {
      return { roomId: p.roomId, ownerName: typeof p.ownerName === "string" ? p.ownerName : "" };
    }
    return null;
  } catch {
    return null;
  }
}

function saveRoom(v: ChatRoomSaved | null) {
  try {
    if (!v) localStorage.removeItem(CHAT_ROOM_KEY);
    else localStorage.setItem(CHAT_ROOM_KEY, JSON.stringify(v));
  } catch {}
}

function normalizeBaseUrl(value: string): string {
  const v = String(value || "").trim();
  if (!v) return "";
  try {
    const u = new URL(v);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    u.hash = "";
    u.search = "";
    return u.toString().replace(/\/+$/, "");
  } catch {
    return "";
  }
}

function isLocalHostUrl(value: string): boolean {
  try {
    const u = new URL(value);
    const h = u.hostname.toLowerCase();
    return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "0.0.0.0" || h.endsWith(".local");
  } catch {
    return true;
  }
}

function isPrivateLanUrl(value: string): boolean {
  try {
    const u = new URL(value);
    const h = u.hostname;
    return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(h);
  } catch {
    return false;
  }
}

function isPublicHttpsUrl(value: string): boolean {
  const normalized = normalizeBaseUrl(value);
  if (!normalized) return false;
  if (!/^https:\/\//i.test(normalized)) return false;
  if (isLocalHostUrl(normalized) || isPrivateLanUrl(normalized)) return false;
  return true;
}

function buildVCard(name: string, phone: string) {
  const safe = (v: string) => v.replace(/[\r\n;]+/g, " ").trim();
  const n = safe(name) || "Контакт";
  const p = safe(phone);
  return [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `FN:${n}`,
    `N:${n};;;;`,
    p ? `TEL;TYPE=CELL:${p}` : "",
    "END:VCARD",
  ]
    .filter(Boolean)
    .join("\r\n");
}

type Mode = "contact" | "chat";

export function QrContact() {
  const [mode, setMode] = useState<Mode>("chat");

  // vCard state
  const [name, setName] = useState(() => loadSaved().name);
  const [phone, setPhone] = useState(() => loadSaved().phone);

  // chat state
  const [ownerToken] = useState(() => getOrCreateOwnerToken());
  const [ownerName, setOwnerName] = useState(() => {
    try { return localStorage.getItem(OWNER_NAME_KEY) || loadSavedRoom()?.ownerName || ""; } catch { return ""; }
  });
  const [room, setRoom] = useState<ChatRoomSaved | null>(() => loadSavedRoom());
  const [creating, setCreating] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [serverPublicUrl, setServerPublicUrl] = useState("");

  const canvasWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ name, phone })); } catch {}
  }, [name, phone]);

  useEffect(() => {
    try { localStorage.setItem(OWNER_NAME_KEY, ownerName); } catch {}
  }, [ownerName]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/chat/config");
        if (!r.ok) return;
        const d = await r.json() as { publicSiteUrl?: string };
        if (!cancelled && typeof d.publicSiteUrl === "string") setServerPublicUrl(d.publicSiteUrl);
      } catch {}
    })();
    return () => { cancelled = true; };
  }, []);

  const vcardValue = useMemo(() => buildVCard(name, phone), [name, phone]);
  const hasContactData = name.trim().length > 0 || phone.trim().length > 0;

  const envPublicUrl = normalizeBaseUrl((import.meta as any).env?.VITE_PUBLIC_SITE_URL || "");
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  const effectiveBaseUrl = useMemo(() => {
    if (isPublicHttpsUrl(envPublicUrl)) return normalizeBaseUrl(envPublicUrl);
    const server = normalizeBaseUrl(serverPublicUrl);
    if (isPublicHttpsUrl(server)) return server;
    const fromOrigin = normalizeBaseUrl(origin);
    if (isPublicHttpsUrl(fromOrigin)) return fromOrigin;
    return "";
  }, [envPublicUrl, serverPublicUrl, origin]);

  const siteStatus = useMemo(() => {
    if (effectiveBaseUrl) {
      return { ok: true, text: `Адрес сайта определён автоматически: ${effectiveBaseUrl}` };
    }
    const current = normalizeBaseUrl(origin);
    if (current && (isLocalHostUrl(current) || isPrivateLanUrl(current))) {
      return {
        ok: false,
        text: "Сайт открыт по локальному адресу. Для QR, который будут сканировать другие люди, нужен опубликованный HTTPS-домен (настройте PUBLIC_SITE_URL / VITE_PUBLIC_SITE_URL на сервере).",
      };
    }
    return {
      ok: false,
      text: "Публичный HTTPS-адрес сайта не настроен. Укажите PUBLIC_SITE_URL / VITE_PUBLIC_SITE_URL в конфигурации проекта (без ручного ввода в интерфейсе).",
    };
  }, [effectiveBaseUrl, origin]);

  const chatUrl = useMemo(() => {
    if (!room?.roomId || !effectiveBaseUrl) return "";
    return `${effectiveBaseUrl}/chat/${encodeURIComponent(room.roomId)}`;
  }, [room?.roomId, effectiveBaseUrl]);

  const qrValue = mode === "contact" ? vcardValue : chatUrl;
  const canDownload = mode === "contact" ? hasContactData : !!chatUrl;

  const createChatRoom = async () => {
    setCreating(true);
    setChatError(null);
    try {
      const r = await fetch("/api/chat/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerToken, ownerName: ownerName.trim() || "Я", name: "Чат со мной" }),
      });
      const d = await r.json() as { roomId?: string; room?: { id: string }; error?: string };
      if (!r.ok) throw new Error(d?.error || "Не удалось создать комнату.");
      const roomId = d.roomId || d.room?.id;
      if (!roomId) throw new Error("Сервер не вернул ID комнаты.");
      const saved: ChatRoomSaved = { roomId, ownerName: ownerName.trim() || "Я" };
      setRoom(saved);
      saveRoom(saved);
    } catch (e) {
      setChatError(e instanceof Error ? e.message : "Не удалось создать комнату.");
    } finally {
      setCreating(false);
    }
  };

  const resetContact = () => {
    setName("");
    setPhone("");
    try { localStorage.removeItem(STORAGE_KEY); } catch {}
  };

  const resetChat = () => {
    setRoom(null);
    saveRoom(null);
    setChatError(null);
  };

  const downloadPng = () => {
    const canvas = canvasWrapRef.current?.querySelector("canvas");
    if (!canvas) return;
    const url = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    const base = mode === "contact"
      ? (name.trim() || "contact").replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 40)
      : "hearme-chat";
    a.href = url;
    a.download = `${base || "qr"}-qr.png`;
    a.click();
  };

  const copyLink = async () => {
    if (!chatUrl) return;
    try {
      await navigator.clipboard.writeText(chatUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setChatError("Не удалось скопировать ссылку.");
    }
  };

  return (
    <section className="rounded-[1.5rem] border border-[#3E5270] bg-[#26364F] p-6 shadow-sm sm:p-8">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#E9D9CA]">QR-код</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#FFFFFF]">QR-код</h2>
          <p className="mt-2 text-sm leading-relaxed text-[#C9D5E3]">Выберите тип: контакт для телефона или личный QR для чата с вами.</p>
        </div>
        {mode === "contact" && hasContactData && (
          <button type="button" onClick={resetContact} className="rounded-full border border-[#3E5270] bg-[#26364F] px-4 py-2 text-sm font-medium text-[#C9D5E3] transition hover:bg-[#F6F1EA] hover:text-[#EAF0F6]">
            Очистить
          </button>
        )}
        {mode === "chat" && room && (
          <button type="button" onClick={resetChat} className="rounded-full border border-[#3E5270] bg-[#26364F] px-4 py-2 text-sm font-medium text-[#C9D5E3] transition hover:bg-[#F6F1EA] hover:text-[#EAF0F6]">
            Новый QR-чат
          </button>
        )}
      </div>

      <div className="mb-6 inline-flex rounded-full border border-[#3E5270] bg-[#F2EBE2] p-1">
        <button type="button" onClick={() => setMode("chat")} className={`rounded-full px-4 py-2 text-sm font-medium transition ${mode === "chat" ? "bg-[#2C3E55] text-white" : "text-[#C9D5E3] hover:text-[#FFFFFF]"}`}>
          QR для общения со мной
        </button>
        <button type="button" onClick={() => setMode("contact")} className={`rounded-full px-4 py-2 text-sm font-medium transition ${mode === "contact" ? "bg-[#2C3E55] text-white" : "text-[#C9D5E3] hover:text-[#FFFFFF]"}`}>
          QR-контакт (vCard)
        </button>
      </div>

      <div className="grid gap-6 md:grid-cols-[1fr_auto] md:items-start">
        <div className="space-y-4">
          {mode === "contact" ? (
            <>
              <div>
                <label htmlFor="qr-name" className="mb-2 block text-sm font-medium text-[#EAF0F6]">Имя</label>
                <input id="qr-name" type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Например: Айбек" className="w-full rounded-2xl border border-[#3E5270] bg-[#2E405C] px-4 py-3 text-[16px] text-[#FFFFFF] outline-none transition placeholder:text-[#AEBBCC] focus:border-[#E9D9CA] focus:ring-4 focus:ring-[#E9D9CA]/15" />
              </div>
              <div>
                <label htmlFor="qr-phone" className="mb-2 block text-sm font-medium text-[#EAF0F6]">Номер телефона</label>
                <input id="qr-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+996 700 000 000" className="w-full rounded-2xl border border-[#3E5270] bg-[#2E405C] px-4 py-3 text-[16px] text-[#FFFFFF] outline-none transition placeholder:text-[#AEBBCC] focus:border-[#E9D9CA] focus:ring-4 focus:ring-[#E9D9CA]/15" />
              </div>
              <p className="text-sm text-[#C9D5E3]">QR-код создаётся локально и сохраняется автоматически.</p>
            </>
          ) : (
            <>
              <div>
                <label htmlFor="owner-chat-name" className="mb-2 block text-sm font-medium text-[#EAF0F6]">Ваше имя (увидит собеседник)</label>
                <input id="owner-chat-name" type="text" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Например: Айгерим" className="w-full rounded-2xl border border-[#3E5270] bg-[#2E405C] px-4 py-3 text-[16px] text-[#FFFFFF] outline-none transition placeholder:text-[#AEBBCC] focus:border-[#E9D9CA] focus:ring-4 focus:ring-[#E9D9CA]/15" />
              </div>

              <div className={`rounded-2xl border px-4 py-3 text-sm leading-relaxed ${siteStatus.ok ? "border-[#D7E7DF] bg-[#2E405C] text-[#E9D9CA]" : "border-[#F0D8D4] bg-[#FBF1EC] text-[#8A3F35]"}`}>
                {siteStatus.text}
              </div>

              <div className="rounded-2xl border border-[#3E5270] bg-[#2E405C] p-4">
                <p className="text-sm font-semibold text-[#FFFFFF]">Как это работает</p>
                <ol className="mt-2 space-y-1.5 text-sm leading-relaxed text-[#C9D5E3]">
                  <li>1. Нажмите «Создать QR-код».</li>
                  <li>2. Система сама создаст комнату и ссылку на чат.</li>
                  <li>3. Покажите QR-код человеку или скачайте PNG.</li>
                  <li>4. Человек сканирует QR и сразу попадает в чат с вами.</li>
                </ol>
              </div>

              {!room ? (
                <button type="button" onClick={() => void createChatRoom()} disabled={creating} className="inline-flex items-center justify-center rounded-full bg-[#E9D9CA] px-6 py-3.5 text-base font-semibold text-[#26364F] shadow-sm transition hover:bg-[#DDD0C2] disabled:opacity-50">
                  {creating ? "Создаём QR-код..." : "Создать QR-код"}
                </button>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-2xl border border-[#3E5270] bg-[#2E405C] px-4 py-3">
                    <p className="text-sm font-medium text-[#FFFFFF]">Статус: {chatUrl ? "QR-код готов" : "Комната создана, но публичный HTTPS-адрес сайта не настроен"}</p>
                    {chatUrl && <p className="mt-1 break-all text-xs text-[#C9D5E3]">{chatUrl}</p>}
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <button type="button" onClick={() => void copyLink()} disabled={!chatUrl} className="rounded-full border border-[#3E5270] bg-[#26364F] px-5 py-3 text-sm font-semibold text-[#E9D9CA] hover:bg-[#F6F1EA] disabled:opacity-50">
                      {copied ? "Скопировано" : "Скопировать ссылку"}
                    </button>
                    <a href={chatUrl || "#"} onClick={(e) => { if (!chatUrl) e.preventDefault(); }} className={`inline-flex items-center justify-center rounded-full border border-[#3E5270] bg-[#26364F] px-5 py-3 text-sm font-medium text-[#EAF0F6] hover:bg-[#F6F1EA] ${!chatUrl ? "pointer-events-none opacity-50" : ""}`}>
                      Открыть чат
                    </a>
                    <a href="/inbox" className="inline-flex items-center justify-center rounded-full border border-[#3E5270] bg-[#26364F] px-5 py-3 text-sm font-medium text-[#EAF0F6] hover:bg-[#F6F1EA]">
                      Мои сообщения
                    </a>
                  </div>
                  {!chatUrl && (
                    <p className="text-sm text-[#8A3F35]">QR появится автоматически после публикации сайта на HTTPS-домене (адрес подхватится из конфигурации).</p>
                  )}
                </div>
              )}

              {chatError && <p className="text-sm text-[#C4552D]" role="alert">{chatError}</p>}
              <p className="text-sm text-[#C9D5E3]">QR ведёт на страницу конкретной комнаты: <span className="font-medium text-[#D7DFE8]">/chat/&lt;уникальный-id&gt;</span>. Доступ к комнате есть только по этой ссылке.</p>
            </>
          )}
        </div>

        <div className="flex flex-col items-center gap-4 rounded-2xl border border-[#3E5270] bg-[#2E405C] p-5">
          <div ref={canvasWrapRef} className="rounded-xl bg-[#26364F] p-3 shadow-sm ring-1 ring-[#E5DCD0]" aria-label={mode === "chat" ? "QR-код для чата" : "QR-код контакта"}>
            {mode === "chat" && !room ? (
              <div className="flex h-[180px] w-[180px] items-center justify-center rounded-lg border border-dashed border-[#3E5270] bg-[#26364F] px-4 text-center text-sm text-[#B9C7D8]">
                Нажмите «Создать QR-код»
              </div>
            ) : mode === "chat" && !chatUrl ? (
              <div className="flex h-[180px] w-[180px] items-center justify-center rounded-lg border border-dashed border-[#3E5270] bg-[#26364F] px-4 text-center text-sm text-[#B9C7D8]">
                QR появится после настройки публичного HTTPS-адреса
              </div>
            ) : (
              <QRCodeCanvas value={qrValue} size={180} level="M" marginSize={2} bgColor="#ffffff" fgColor="#2C3E55" />
            )}
          </div>

          <button type="button" onClick={downloadPng} disabled={!canDownload} className="inline-flex items-center justify-center rounded-full bg-[#E9D9CA] px-5 py-3 text-sm font-semibold text-[#26364F] shadow-sm transition hover:bg-[#DDD0C2] disabled:cursor-not-allowed disabled:opacity-45">
            Скачать PNG
          </button>

          <p className="max-w-[220px] text-center text-xs leading-relaxed text-[#B9C7D8]">
            {mode === "chat"
              ? (chatUrl ? "Этот QR открывает личный чат с вами на вашем сайте." : room ? "Комната создана. Для готового QR нужен публичный HTTPS-домен." : "Сначала создайте QR для чата.")
              : (hasContactData ? "Контакт сохранён. Можно отсканировать камерой или скачать PNG." : "Введите имя или номер, чтобы создать контакт.")}
          </p>
        </div>
      </div>
    </section>
  );
}
