const QUESTION_WORDS = new Set([
  "кто","что","какой","какая","какое","какие","где","куда","откуда","когда","почему","зачем","как","сколько",
  "чей","чья","чьё","чьи","ли","разве","неужели","можно","нужен","нужна","нужно","нужны","есть","будет","будут",
  "смогу","сможешь","сможете","умеешь","умеете","хочешь","хотите","можешь","можете"
]);

const QUESTION_PHRASES = [
  "как дела","как здоровье","как ты","как вы","как у тебя","как у вас","что нового","всё хорошо","все хорошо",
  "ты меня слышишь","вы меня слышите","это ты","это вы","можно мне","сколько это стоит"
];

function isQuestionLike(sentence) {
  const s = sentence.trim();
  if (!s) return false;
  if (/[?？]\s*$/.test(s)) return true;
  const lower = s.toLowerCase().replace(/^[^\p{L}]+/gu, "");
  const first = lower.split(/\s+/)[0]?.replace(/[^\p{L}-]+/gu, "") || "";
  if (QUESTION_WORDS.has(first)) return true;
  for (const phrase of QUESTION_PHRASES) {
    if (lower === phrase || lower.startsWith(phrase + " ") || lower.startsWith(phrase + ",")) return true;
  }
  return false;
}

export function addQuestionMarks(text, options = {}) {
  const all = options.all === true;
  let out = String(text ?? "");
  const before = out;

  // Разбиваем на строки, внутри строк — на предложения по .!? если уже есть.
  const lines = out.split("\n");
  const fixedLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return trimmed;

    const parts = trimmed.match(/[^.!?]+[.!?]?/g);
    if (!parts) return trimmed;

    const rebuilt = parts.map((part) => {
      let p = part.trim();
      if (!p) return "";
      const hasEnd = /[.!?]$/.test(p);
      if (hasEnd) {
        // Если уже точка, но похоже на вопрос — заменим на '?'
        if (/\.$/.test(p) && isQuestionLike(p.slice(0, -1))) {
          return p.slice(0, -1) + "?";
        }
        return p;
      }
      if (isQuestionLike(p)) return p + "?";
      if (all) return p + ".";
      return p;
    }).filter(Boolean);

    return rebuilt.join(" ");
  });

  out = fixedLines.join("\n").trim();

  // Доп. эвристика: если вообще нет пунктуации — попробуем разбить.
  if (!/[.!?]/.test(out)) {
    const qStarts = ["как", "что", "где", "куда", "когда", "почему", "зачем", "сколько", "кто", "какой", "какая", "какое", "какие", "чей", "чья", "чьи", "можно", "неужели", "разве"];
    const words = out.split(/\s+/);
    if (words.length > 3) {
      const rebuilt = [];
      for (let i = 0; i < words.length; i++) {
        const w = words[i];
        const wl = w.toLowerCase().replace(/[^\p{L}-]+/gu, "");
        if (i > 0 && qStarts.includes(wl)) {
          const prev = rebuilt[rebuilt.length - 1];
          if (prev && !/[.!?,:;]$/.test(prev)) {
            const prevSentenceStart = rebuilt.findLastIndex((x) => /[.!?]$/.test(x));
            const prevSentence = rebuilt.slice(prevSentenceStart + 1).join(" ");
            rebuilt[rebuilt.length - 1] = prev + (isQuestionLike(prevSentence) ? "?" : ".");
          }
        }
        rebuilt.push(w);
      }
      out = rebuilt.join(" ");
      if (out && !/[.!?]$/.test(out)) out += isQuestionLike(out.replace(/^.*[.!?]\s*/s, "")) ? "?" : ".";
      out = out.replace(/(^|[.!?]\s+)([a-zа-яё])/gu, (m, p, l) => p + l.toUpperCase());
    }
  } else {
    if (out && !/[.!?]$/.test(out)) out += isQuestionLike(out.split(/[.!?]\s*/).pop() || out) ? "?" : ".";
  }

  const added = (out.match(/[?]/g) || []).length - (before.match(/[?]/g) || []).length;
  return { text: out, added: Math.max(0, added) };
}
