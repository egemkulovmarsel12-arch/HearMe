import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { SpeechStudio } from "../components/speech-studio";
import { SpeechToText } from "../components/speech-to-text";
import { QrContact } from "../components/qr-generator";
import { QuickPhrases } from "../components/quick-phrases";

export const Route = createFileRoute("/")({
  component: HomePage,
});

type ToolTab = "tts" | "stt" | "phrases" | "qr";

function HomePage() {
  const [tab, setTab] = useState<ToolTab>("tts");

  return (
    <div className="min-h-screen bg-white text-[#2C3E55]">
      <a className="skip-link" href="#main">Перейти к содержанию</a>
      <SiteHeader />
      <main id="main">
        <HeroSection onStart={() => { setTab("tts"); document.getElementById("tool")?.scrollIntoView({ behavior: "smooth" }); }} />
        <SituationsSection onPick={() => { setTab("phrases"); document.getElementById("tool")?.scrollIntoView({ behavior: "smooth" }); }} />

        <section id="tool" className="px-4 py-16 sm:px-6 sm:py-20 bg-[#FBF7F2]" aria-labelledby="tool-heading">
          <div className="mx-auto w-full max-w-6xl">
            <div className="max-w-2xl">
              <div className="flex items-center gap-3">
                <span className="h-[3px] w-8 rounded-full bg-[#F4721E]" aria-hidden="true"></span>
                <p className="text-sm font-semibold tracking-[0.12em] uppercase text-[#4D6080]">Рабочая зона</p>
              </div>
              <h2 id="tool-heading" className="mt-4 text-3xl font-bold tracking-tight text-[#2C3E55] sm:text-4xl">
                Напишите — и вас <span className="text-[#F4721E]">услышат</span>
              </h2>
              <p className="mt-4 text-lg leading-relaxed text-[#6A7480]">
                Озвучьте текст, переведите речь в текст, выберите готовую фразу или создайте QR для чата.
              </p>
            </div>

            <div className="mt-8 flex flex-wrap gap-2" role="tablist" aria-label="Инструменты">
              <ToolTabButton active={tab === "tts"} onClick={() => setTab("tts")} id="tab-tts" controls="panel-tts">Текст в голос</ToolTabButton>
              <ToolTabButton active={tab === "stt"} onClick={() => setTab("stt")} id="tab-stt" controls="panel-stt">Речь в текст</ToolTabButton>
              <ToolTabButton active={tab === "phrases"} onClick={() => setTab("phrases")} id="tab-phrases" controls="panel-phrases">Быстрые фразы</ToolTabButton>
              <ToolTabButton active={tab === "qr"} onClick={() => setTab("qr")} id="tab-qr" controls="panel-qr">QR-чат</ToolTabButton>
            </div>

            <div className="mt-6">
              <div role="tabpanel" id="panel-tts" aria-labelledby="tab-tts" hidden={tab !== "tts"}>{tab === "tts" && <SpeechStudio />}</div>
              <div role="tabpanel" id="panel-stt" aria-labelledby="tab-stt" hidden={tab !== "stt"}>{tab === "stt" && <SpeechToText />}</div>
              <div role="tabpanel" id="panel-phrases" aria-labelledby="tab-phrases" hidden={tab !== "phrases"}>{tab === "phrases" && <QuickPhrases />}</div>
              <div role="tabpanel" id="panel-qr" aria-labelledby="tab-qr" hidden={tab !== "qr"}>{tab === "qr" && <QrContact />}</div>
            </div>
          </div>
        </section>

        <DialoguePromo />
        <TrustSection />
        <HowItWorks />
      </main>
      <SiteFooter />
    </div>
  );
}

function SiteHeader() {
  const [open, setOpen] = useState(false);
  const nav = [
    { label: "Возможности", href: "#tool" },
    { label: "Как это работает", href: "#how-it-works" },
    { label: "Преимущества", href: "#trust" },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-[#F0E8DD] bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <a href="#home" className="inline-flex items-center gap-3 text-[#2C3E55]" aria-label="HearMe — на главную">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FBF7F2] text-[#F4721E] ring-1 ring-[#E9D9CA]" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M12 3v10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/><path d="M8 7v6a4 4 0 0 0 8 0V7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/><path d="M12 17v4M8 21h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>
          </span>
          <span className="flex flex-col leading-none">
            <span className="text-[1.35rem] font-bold tracking-tight text-[#2C3E55]">HearMe</span>
            <span className="mt-1 text-[0.68rem] font-medium tracking-[0.14em] uppercase text-[#7E8A95]">Общение без барьеров</span>
          </span>
        </a>

        <nav className="hidden items-center gap-7 lg:flex" aria-label="Основная навигация">
          {nav.map((item, i) => (
            <a key={item.href} href={item.href} className={`text-[0.95rem] font-medium transition hover:text-[#2C3E55] ${i === 0 ? "text-[#2C3E55] border-b-2 border-[#F4721E] pb-1" : "text-[#6A7480]"}`}>
              {item.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          <Link to="/inbox" className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#E9D9CA] bg-white text-[#4D6080] transition hover:bg-[#FBF7F2]" aria-label="Мои сообщения" title="Мои сообщения">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v7a2.5 2.5 0 0 1-2.5 2.5H9l-4.2 2.8c-.33.22-.8-.02-.8-.42V17A2.5 2.5 0 0 1 4 14.5v-7Z" stroke="currentColor" strokeWidth="1.7"/></svg>
          </Link>
          <a href="#tool" className="inline-flex items-center justify-center rounded-full bg-[#F4721E] px-5 py-2.5 text-[0.95rem] font-semibold text-white transition hover:bg-[#E06818]">
            Начать
          </a>
        </div>

        <button type="button" className="inline-flex items-center justify-center rounded-xl border border-[#E9D9CA] bg-white px-3 py-2 text-[#2C3E55] md:hidden" aria-expanded={open} aria-controls="mobile-nav" aria-label={open ? "Закрыть меню" : "Открыть меню"} onClick={() => setOpen((v) => !v)}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">{open ? <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/> : <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>}</svg>
        </button>
      </div>

      {open && (
        <nav id="mobile-nav" className="border-t border-[#F0E8DD] bg-white px-4 py-4 md:hidden" aria-label="Основная навигация">
          <div className="flex flex-col gap-1">
            {nav.map((item) => (<a key={item.href} href={item.href} onClick={() => setOpen(false)} className="rounded-xl px-3 py-3 text-base font-medium text-[#3E4F63] hover:bg-[#FBF7F2]">{item.label}</a>))}
            <Link to="/inbox" onClick={() => setOpen(false)} className="rounded-xl px-3 py-3 text-base font-medium text-[#3E4F63] hover:bg-[#FBF7F2]">Мои сообщения</Link>
            <a href="#tool" onClick={() => setOpen(false)} className="mt-2 inline-flex items-center justify-center rounded-full bg-[#F4721E] px-5 py-3 text-base font-semibold text-white">Начать</a>
          </div>
        </nav>
      )}
    </header>
  );
}

function HeroSection({ onStart }: { onStart: () => void }) {
  return (
    <section id="home" className="px-4 pt-6 pb-10 sm:px-6 sm:pt-10 sm:pb-16">
      <div className="mx-auto w-full max-w-6xl overflow-hidden rounded-[24px] border border-[#E9D9CA] bg-[#FBF7F2] shadow-[0_8px_30px_rgba(44,62,85,0.04)]">
        <div className="grid items-stretch lg:grid-cols-2">
          <div className="px-6 py-10 sm:px-10 sm:py-14 lg:py-16">
            <p className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium text-[#4D6080] ring-1 ring-[#E9D9CA]">
              <span className="h-2 w-2 rounded-full bg-[#F4721E]" aria-hidden="true"></span>
              Без барьеров
            </p>
            <h1 className="mt-6 max-w-xl text-4xl font-bold leading-[1.1] tracking-tight text-[#2C3E55] sm:text-5xl">
              Ваши слова заслуживают быть <span className="text-[#F4721E]">услышанными</span>
            </h1>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-[#6A7480]">
              Помогаем людям с нарушением слуха легко общаться с окружающими — текст в голос, речь в текст и личный QR-чат.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button type="button" onClick={onStart} className="inline-flex items-center justify-center gap-2 rounded-full bg-[#F4721E] px-7 py-3.5 text-base font-semibold text-white shadow-sm transition hover:bg-[#E06818]">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z" fill="currentColor" fillOpacity=".18" stroke="currentColor" strokeWidth="1.7"/><path d="M15 9a4 4 0 0 1 0 6M18.5 6a8 8 0 0 1 0 12" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>
                Начать общение
              </button>
              <a href="#how-it-works" className="inline-flex items-center gap-2 rounded-full px-2 py-3 text-base font-medium text-[#4D6080] underline decoration-[#E9D9CA] underline-offset-4 hover:text-[#2C3E55]">
                Как это работает
              </a>
            </div>

            <div className="mt-10 grid gap-4 sm:grid-cols-3">
              <MiniFeature icon={<WaveIcon />} title="Мгновенная озвучка" />
              <MiniFeature icon={<SmileIcon />} title="Понятный интерфейс" />
              <MiniFeature icon={<QrIcon />} title="Личный QR-чат" />
            </div>
          </div>

          <div className="relative min-h-[320px] bg-[#F3EDE4] lg:min-h-full">
            <div className="absolute inset-0 overflow-hidden">
              <div className="absolute -right-10 -top-10 h-64 w-64 rounded-full bg-[#4D6080]/10"></div>
              <div className="absolute right-10 top-16 h-40 w-40 rounded-[32px] rotate-12 bg-[#F4721E]/15"></div>
              <div className="absolute bottom-0 left-0 h-48 w-48 rounded-full bg-[#E9D9CA]"></div>
              <svg className="absolute inset-0 h-full w-full" viewBox="0 0 600 600" fill="none" aria-hidden="true">
                <path d="M340 80c70 0 140 30 180 90 50 76 30 180-30 240-58 58-150 70-220 40-70-30-130-100-130-180 0-105 95-190 200-190Z" fill="#4D6080" fillOpacity="0.10"/>
                <path d="M420 170c40 20 70 60 70 110 0 74-58 134-132 134-52 0-98-30-120-74" stroke="#4D6080" strokeOpacity="0.35" strokeWidth="2"/>
                <path d="M120 420c60 40 140 55 220 35 70-18 126-60 160-118" stroke="#F4721E" strokeOpacity="0.45" strokeWidth="3" strokeLinecap="round"/>
                <circle cx="430" cy="330" r="54" fill="#F4721E" fillOpacity="0.14"/>
                <circle cx="430" cy="330" r="8" fill="#F4721E"/>
              </svg>
            </div>
            <div className="relative flex h-full items-end justify-center p-6 sm:p-10">
              <div className="w-full max-w-sm rounded-[24px] border border-[#E9D9CA] bg-white/95 p-5 shadow-[0_10px_30px_rgba(44,62,85,0.08)] backdrop-blur">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#4D6080]">Превью озвучки</p>
                <p className="mt-3 text-lg font-semibold leading-snug text-[#2C3E55]">«Здравствуйте! Мне нужна помощь, пожалуйста.»</p>
                <div className="mt-4 flex items-end gap-1.5" aria-hidden="true">
                  {[10,18,12,26,16,30,20,14,24,12,18,8].map((h, i) => (
                    <span key={i} className="w-2 rounded-full bg-[#F4721E]/70" style={{ height: `${h + 8}px` }}></span>
                  ))}
                </div>
                <div className="mt-5 flex items-center gap-3">
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#F4721E] text-white">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5L8 5.5Z"/></svg>
                  </span>
                  <div>
                    <p className="text-sm font-medium text-[#2C3E55]">Естественный голос</p>
                    <p className="text-xs text-[#7E8A95]">Готово к воспроизведению</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function MiniFeature({ icon, title }: { icon: ReactNode; title: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-white/70 px-3 py-3 ring-1 ring-[#E9D9CA]/80">
      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FBF7F2] text-[#F4721E] ring-1 ring-[#E9D9CA]">{icon}</span>
      <span className="text-sm font-medium leading-snug text-[#3E4F63]">{title}</span>
    </div>
  );
}

function SituationsSection({ onPick }: { onPick: () => void }) {
  const items = [
    { label: "В магазине", icon: <BagIcon /> },
    { label: "В транспорте", icon: <BusIcon /> },
    { label: "У врача", icon: <MedIcon /> },
    { label: "Кафе", icon: <CafeIcon /> },
    { label: "Работа", icon: <WorkIcon /> },
    { label: "Экстренно", icon: <AlertIcon /> },
  ];
  return (
    <section className="px-4 py-14 sm:px-6 sm:py-16" aria-labelledby="situations-heading">
      <div className="mx-auto w-full max-w-6xl">
        <div className="flex items-center gap-3">
          <span className="h-[3px] w-8 rounded-full bg-[#F4721E]" aria-hidden="true"></span>
          <p className="text-sm font-semibold tracking-[0.12em] uppercase text-[#4D6080]">Быстрые фразы</p>
        </div>
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <h2 id="situations-heading" className="text-3xl font-bold tracking-tight text-[#2C3E55] sm:text-4xl">Ситуации, где <span className="text-[#F4721E]">важно быть понятым</span></h2>
          <button type="button" onClick={onPick} className="inline-flex items-center gap-2 self-start rounded-full border border-[#E9D9CA] bg-white px-5 py-2.5 text-sm font-medium text-[#4D6080] hover:bg-[#FBF7F2]">Все фразы <span aria-hidden="true">→</span></button>
        </div>

        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {items.map((item) => (
            <button key={item.label} type="button" onClick={onPick} className="group flex flex-col items-center justify-center rounded-[16px] border border-[#E9D9CA] bg-[#FBF7F2] px-4 py-6 text-center transition hover:-translate-y-0.5 hover:bg-white hover:shadow-[0_8px_24px_rgba(44,62,85,0.06)]">
              <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-[#4D6080] ring-1 ring-[#E9D9CA] transition group-hover:text-[#F4721E]">{item.icon}</span>
              <span className="mt-4 text-sm font-semibold text-[#2C3E55]">{item.label}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function ToolTabButton({ active, onClick, id, controls, children }: { active: boolean; onClick: () => void; id: string; controls: string; children: ReactNode }) {
  return (
    <button type="button" role="tab" id={id} aria-selected={active} aria-controls={controls} onClick={onClick}
      className={`rounded-full px-5 py-3 text-[0.95rem] font-medium transition ${active ? "bg-[#4D6080] text-white shadow-sm" : "bg-white text-[#5F6D7C] border border-[#E9D9CA] hover:bg-[#FBF7F2] hover:text-[#2C3E55]"}`}>
      {children}
    </button>
  );
}

function DialoguePromo() {
  return (
    <section className="px-4 py-10 sm:px-6 sm:py-14" aria-labelledby="dialogue-heading">
      <div className="mx-auto w-full max-w-6xl overflow-hidden rounded-[24px] border border-[#E9D9CA] shadow-[0_8px_30px_rgba(44,62,85,0.05)]">
        <div className="grid lg:grid-cols-[1.1fr_0.9fr]">
          <div className="bg-[#2C3E55] px-6 py-10 text-white sm:px-10 sm:py-12">
            <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm font-medium text-[#F3EDE4] ring-1 ring-white/15">
              <span className="h-2 w-2 rounded-full bg-[#F4721E]" aria-hidden="true"></span>
              Режим диалога
            </p>
            <h2 id="dialogue-heading" className="mt-5 max-w-xl text-3xl font-bold tracking-tight sm:text-4xl">
              Общайтесь вживую через <span className="text-[#F4721E]">QR-чат</span>
            </h2>
            <p className="mt-4 max-w-lg text-base leading-relaxed text-[#D7DFE8]">
              Покажите QR-код собеседнику — он откроет чат на своём телефоне и сможет написать вам. Сообщения приходят в реальном времени, а ответы можно озвучить.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#tool" className="inline-flex items-center justify-center rounded-full bg-[#F4721E] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#E06818]">Создать QR-чат</a>
              <Link to="/inbox" className="inline-flex items-center justify-center rounded-full border border-white/25 bg-white/5 px-6 py-3 text-sm font-medium text-white transition hover:bg-white/10">Мои сообщения</Link>
            </div>
          </div>
          <div className="relative bg-[#F4721E] px-6 py-10 sm:px-10 sm:py-12">
            <div className="absolute inset-0 opacity-20" aria-hidden="true">
              <svg className="h-full w-full" viewBox="0 0 400 400" preserveAspectRatio="none"><path d="M0 320 C 80 260, 140 360, 220 300 S 340 220, 400 260" fill="none" stroke="white" strokeWidth="2"/><path d="M0 360 C 90 320, 160 400, 260 340 S 360 280, 400 300" fill="none" stroke="white" strokeWidth="2"/></svg>
            </div>
            <div className="relative mx-auto max-w-sm rounded-[24px] bg-white p-5 text-[#2C3E55] shadow-[0_10px_30px_rgba(0,0,0,0.12)]">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-[#2C3E55]">Чат по QR</p>
                <span className="rounded-full bg-[#FBF7F2] px-3 py-1 text-xs font-medium text-[#4D6080]">в реальном времени</span>
              </div>
              <div className="mt-5 space-y-3">
                <div className="max-w-[85%] rounded-2xl rounded-bl-md bg-[#F3EDE4] px-4 py-3 text-sm text-[#2C3E55]">Здравствуйте! Чем могу помочь?</div>
                <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-[#4D6080] px-4 py-3 text-sm text-white">Мне нужен билет на автобус, пожалуйста.</div>
                <div className="max-w-[85%] rounded-2xl rounded-bl-md bg-[#F3EDE4] px-4 py-3 text-sm text-[#2C3E55]">Конечно, куда вам ехать?</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function TrustSection() {
  const items = [
    { title: "Доступность", text: "Крупный текст, понятные кнопки и контрастный интерфейс.", icon: <AccessIcon /> },
    { title: "Живые голоса", text: "Естественное озвучивание, которое приятно слушать.", icon: <VoiceIcon /> },
    { title: "Быстрый старт", text: "Открыл, написал, нажал — и вас услышали.", icon: <BoltIcon /> },
    { title: "Конфиденциальность", text: "Ваши сообщения остаются в вашем чате.", icon: <ShieldIcon /> },
  ];
  return (
    <section id="trust" className="px-4 py-14 sm:px-6 sm:py-16 bg-white" aria-labelledby="trust-heading">
      <div className="mx-auto w-full max-w-6xl">
        <div className="flex items-center gap-3">
          <span className="h-[3px] w-8 rounded-full bg-[#F4721E]" aria-hidden="true"></span>
          <p className="text-sm font-semibold tracking-[0.12em] uppercase text-[#4D6080]">Почему HearMe</p>
        </div>
        <h2 id="trust-heading" className="mt-4 text-3xl font-bold tracking-tight text-[#2C3E55] sm:text-4xl">Просто. Тепло. <span className="text-[#F4721E]">Надёжно.</span></h2>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {items.map((item) => (
            <div key={item.title} className="rounded-[16px] border border-[#E9D9CA] bg-white p-6 shadow-[0_2px_10px_rgba(44,62,85,0.03)]">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FBF7F2] text-[#F4721E] ring-1 ring-[#E9D9CA]">{item.icon}</span>
              <h3 className="mt-4 text-lg font-bold text-[#2C3E55]">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#6A7480]">{item.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function HowItWorks() {
  const steps = [
    { number: "01", title: "Напишите сообщение", text: "Введите текст, фразу или вопрос — как вам удобно." },
    { number: "02", title: "Выберите голос", text: "Настройте скорость и выберите подходящий голос." },
    { number: "03", title: "Вас услышат", text: "Нажмите «Озвучить» или покажите QR-код для живого чата." },
  ];
  return (
    <section id="how-it-works" className="px-4 py-14 sm:px-6 sm:py-16 bg-[#FBF7F2]" aria-labelledby="how-heading">
      <div className="mx-auto w-full max-w-6xl">
        <div className="flex items-center gap-3">
          <span className="h-[3px] w-8 rounded-full bg-[#F4721E]" aria-hidden="true"></span>
          <p className="text-sm font-semibold tracking-[0.12em] uppercase text-[#4D6080]">Как это работает</p>
        </div>
        <h2 id="how-heading" className="mt-4 text-3xl font-bold tracking-tight text-[#2C3E55] sm:text-4xl">Три простых шага</h2>
        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {steps.map((step) => (
            <div key={step.number} className="rounded-[24px] border border-[#E9D9CA] bg-white p-7">
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#F4721E]/10 text-sm font-bold text-[#F4721E]">{step.number}</span>
              <h3 className="mt-5 text-xl font-bold text-[#2C3E55]">{step.title}</h3>
              <p className="mt-3 text-base leading-relaxed text-[#6A7480]">{step.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function SiteFooter() {
  return (
    <footer className="relative overflow-hidden bg-[#182436] px-4 py-12 text-white sm:px-6 sm:py-14">
      <div className="pointer-events-none absolute -top-16 right-0 h-56 w-56 rounded-full bg-[#F4721E]/20 blur-2xl" aria-hidden="true"></div>
      <div className="pointer-events-none absolute bottom-0 left-0 h-40 w-72 rounded-full bg-[#E9D9CA]/10 blur-2xl" aria-hidden="true"></div>
      <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-24 opacity-30" aria-hidden="true">
        <svg viewBox="0 0 1440 120" preserveAspectRatio="none" className="h-full w-full"><path d="M0,80 C180,120 360,20 540,60 C720,100 900,120 1080,70 C1260,20 1380,40 1440,60 L1440,120 L0,120 Z" fill="#F4721E"/></svg>
      </div>

      <div className="relative mx-auto grid w-full max-w-6xl gap-10 md:grid-cols-[1.2fr_0.8fr_0.8fr]">
        <div>
          <div className="flex items-center gap-3">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10 text-[#F4721E] ring-1 ring-white/15">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3v10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/><path d="M8 7v6a4 4 0 0 0 8 0V7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/><path d="M12 17v4M8 21h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>
            </span>
            <div>
              <p className="text-xl font-bold tracking-tight">HearMe</p>
              <p className="text-sm text-[#C9D3DE]">Общение без барьеров</p>
            </div>
          </div>
          <p className="mt-5 max-w-md text-sm leading-relaxed text-[#C9D3DE]">
            Тёплый и понятный сервис, который помогает людям с нарушением слуха быть услышанными каждый день.
          </p>
        </div>

        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.12em] text-[#E9D9CA]">Разделы</p>
          <div className="mt-4 flex flex-col gap-3 text-sm text-[#D7DFE8]">
            <a href="#tool" className="hover:text-white">Инструменты</a>
            <a href="#how-it-works" className="hover:text-white">Как это работает</a>
            <a href="#trust" className="hover:text-white">Преимущества</a>
            <Link to="/inbox" className="hover:text-white">Мои сообщения</Link>
          </div>
        </div>

        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.12em] text-[#E9D9CA]">Контакт</p>
          <div className="mt-4 space-y-3 text-sm text-[#D7DFE8]">
            <p>hear.me.app@gmail.com</p>
            <p>Работает на телефоне и компьютере</p>
            <p className="inline-flex rounded-full bg-white/10 px-3 py-1.5 text-xs text-[#F3EDE4] ring-1 ring-white/10">Сделано с заботой</p>
          </div>
        </div>
      </div>
      <div className="relative mx-auto mt-10 flex w-full max-w-6xl flex-col gap-2 border-t border-white/10 pt-5 text-sm text-[#B8C6D6] sm:flex-row sm:items-center sm:justify-between">
        <p>© {new Date().getFullYear()} HearMe. Все права защищены.</p>
        <p>Communication should have no barriers.</p>
      </div>
    </footer>
  );
}

function WaveIcon() { return (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 9v6M8 6v12M12 3v18M16 6v12M20 9v6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>); }
function SmileIcon() { return (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.8"/><path d="M8.5 10h.01M15.5 10h.01M9 14c.8 1 1.8 1.5 3 1.5s2.2-.5 3-1.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>); }
function QrIcon() { return (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 7h3v3H7V7Zm7 0h3v3h-3V7ZM7 14h3v3H7v-3Zm7 1h1m2 0h1m-4 2h1m2 0h1m-1-2v3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>); }
function BagIcon() { return (<svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 8h12l-1 11H7L6 8Z" stroke="currentColor" strokeWidth="1.7"/><path d="M9 8a3 3 0 1 1 6 0" stroke="currentColor" strokeWidth="1.7"/></svg>); }
function BusIcon() { return (<svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="5" y="4" width="14" height="14" rx="3" stroke="currentColor" strokeWidth="1.7"/><path d="M8 18v2m8-2v2M5 10h14M9 14h.01M15 14h.01" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>); }
function MedIcon() { return (<svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/><rect x="4" y="4" width="16" height="16" rx="4" stroke="currentColor" strokeWidth="1.7"/></svg>); }
function CafeIcon() { return (<svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 8h9v5a4 4 0 0 1-4 4H9a3 3 0 0 1-3-3V8Z" stroke="currentColor" strokeWidth="1.7"/><path d="M15 9h1.5a2 2 0 1 1 0 4H15M8 4c0 1 1 1 1 2S8 7 8 8m4-4c0 1 1 1 1 2s-1 1-1 2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>); }
function WorkIcon() { return (<svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="7" width="18" height="12" rx="2.5" stroke="currentColor" strokeWidth="1.7"/><path d="M9 7V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1M3 12h18" stroke="currentColor" strokeWidth="1.7"/></svg>); }
function AlertIcon() { return (<svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3 20.5 18a1 1 0 0 1-.87 1.5H4.37a1 1 0 0 1-.87-1.5L12 3Z" stroke="currentColor" strokeWidth="1.7"/><path d="M12 9v4m0 3h.01" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>); }
function AccessIcon() { return (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="8" r="2.5" stroke="currentColor" strokeWidth="1.7"/><path d="M7 19c0-2.8 2.2-5 5-5s5 2.2 5 5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>); }
function VoiceIcon() { return (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 4v10" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/><path d="M8 8a4 4 0 1 0 8 0" stroke="currentColor" strokeWidth="1.7"/><path d="M12 18v2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>); }
function BoltIcon() { return (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m13 3-7 9h5l-1 9 8-10h-5l0-8Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/></svg>); }
function ShieldIcon() { return (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3 19 6v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3Z" stroke="currentColor" strokeWidth="1.7"/><path d="m9 12 2 2 4-5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg>); }
