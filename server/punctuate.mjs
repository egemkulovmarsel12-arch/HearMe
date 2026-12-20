export function normalizeWhitespace(text) {
  return String(text ?? "").replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim();
}

const GREETINGS = [
  "привет", "здравствуйте", "здравствуй", "доброе утро", "добрый день", "добрый вечер", "доброй ночи", "салют"
];

const QUESTION_STARTERS = new Set([
  "как","что","где","куда","откуда","когда","почему","зачем","сколько","кто","какой","какая","какое","какие","чей","чья","чьё","чьи","который","которая","которое","которые"
]);

const QUESTION_PHRASES = [
  "как дела","как здоровье","как ты","как вы","как у тебя","как у вас","как поживаешь","как поживаете",
  "что нового","всё хорошо","все хорошо","ты меня слышишь","вы меня слышите","сколько это стоит"
];

const B = "(?<![\\p{L}\\p{N}_])";
const E = "(?![\\p{L}\\p{N}_])";

function lowerFirstToken(s) {
  return (String(s).toLowerCase().match(/[\p{L}\p{N}''-]+/u)?.[0] || "");
}

function lastToken(s) {
  const tokens = String(s).toLowerCase().match(/[\p{L}\p{N}''-]+/gu) || [];
  return tokens[tokens.length - 1] || "";
}

function wordTokens(s) {
  return String(s).toLowerCase().match(/[\p{L}\p{N}''-]+/gu) || [];
}

function isQuestionSentence(s) {
  const t = normalizeWhitespace(s).replace(/[.!?…]+$/g, "").trim();
  if (!t) return false;
  const lower = t.toLowerCase();
  for (const p of QUESTION_PHRASES) {
    if (lower === p || lower.startsWith(p + " ") || lower.startsWith(p + ",")) return true;
  }
  const first = lowerFirstToken(lower);
  if (QUESTION_STARTERS.has(first)) return true;
  if (/(?:^|[^\p{L}\p{N}_])ли(?:[^\p{L}\p{N}_]|$)/u.test(lower)) return true;
  // choice questions / yes-no questions starting with pronoun
  if (/^(ты|вы|он|она|они|мы|я)(?:[^\p{L}\p{N}_]|$)/u.test(lower)) {
    // choice with "или"
    if (/(?:^|[^\p{L}\p{N}_])или(?:[^\p{L}\p{N}_]|$)/u.test(lower)) return true;
    // direct 2nd-person question like "ты сегодня придешь ...?"
    if (/(ешь|ёшь|ете|ёте|ишь|ите|ешься|ёшься|етесь|ётесь|ишься|итесь)(?:[^\p{L}\p{N}_]|$)/u.test(lower) && wordTokens(lower).length <= 14) return true;
  }
  return false;
}

function isGreetingSentence(s) {
  const lower = normalizeWhitespace(s).toLowerCase().replace(/[!?.…]+$/g, "").trim();
  return GREETINGS.some((g) => lower === g);
}

function capFirst(s) {
  const t = String(s ?? "");
  const m = t.match(/^(\s*)([\p{L}])/u);
  if (!m) return t;
  const i = m.index ?? 0;
  return t.slice(0, i) + m[1] + m[2].toUpperCase() + t.slice(i + m[0].length);
}

function splitLongByClauses(text) {
  const t = normalizeWhitespace(text);
  if (!t) return [];
  if (/[.!?]/.test(t)) {
    return t.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map((x) => x.trim()).filter(Boolean) || [t];
  }

  const words = t.split(/\s+/);
  const out = [];
  let cur = [];
  const flush = () => { if (cur.length) { out.push(cur.join(" ")); cur = []; } };
  const norm = (w) => w.toLowerCase().replace(/[^\p{L}]+/gu, "");
  const isGreetingWord = (w) => GREETINGS.includes(norm(w));
  const isQStart = (w) => QUESTION_STARTERS.has(norm(w));

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const wl = norm(w);
    const prev = cur[cur.length - 1] ? norm(cur[cur.length - 1]) : "";

    if (cur.length === 0) { cur.push(w); continue; }

    // greeting as own sentence
    if (isGreetingWord(prev) && cur.length === 1 && (isQStart(wl) || ["меня","я","мы","ты","вы","он","она","они","это","сегодня","завтра"].includes(wl))) {
      flush(); cur.push(w); continue;
    }

    // split before question starters when current chunk already forms a clause
    if (isQStart(wl) && cur.length >= 2) {
      flush(); cur.push(w); continue;
    }

    // split before new clause starting with pronoun/name-intro after question is complete
    if (["я","мы","ты","вы","он","она","они","это","меня"].includes(wl)) {
      const curFirst = lowerFirstToken(cur[0]);
      const curIsQuestion = QUESTION_STARTERS.has(curFirst) || curFirst === "можно";
      if (curIsQuestion) {
        const last = lastToken(cur.join(" "));
        const questionComplete = cur.length >= 3 || ["дела","здоровье","поживаешь","поживаете","жизнь","настроение","сам","сама","нового"].includes(last);
        if (questionComplete) { flush(); cur.push(w); continue; }
      } else {
        // "меня зовут Марсель я ..." -> split before "я"
        const curLower = cur.map(norm);
        if (curLower[0] === "меня" && curLower[1] === "зовут" && cur.length >= 3) {
          flush(); cur.push(w); continue;
        }
        // statement clause: split if long enough
        if (cur.length >= 4) { flush(); cur.push(w); continue; }
      }
    }

    cur.push(w);
  }
  flush();
  return out.length ? out : [t];
}

function punctuationForSentence(s) {
  const t = s.trim();
  if (!t) return t;
  if (/[!?…]$/.test(t)) return capFirst(t);
  const core = t.replace(/[.!?…]+$/g, "").trim();
  if (!core) return t;
  if (isGreetingSentence(core)) return capFirst(core) + "!";
  if (isQuestionSentence(core)) return capFirst(core) + "?";
  return capFirst(core) + ".";
}

function addListCommas(text) {
  // "хлеб молоко яблоки и воду" -> "хлеб, молоко, яблоки и воду" (4+ items with conjunction before last)
  let out = text;
  // 4 items: a b c и/или d
  out = out.replace(/(^|[^\p{L}\p{N}_])([\p{L}][\p{L}'-]*)\s+([\p{L}][\p{L}'-]*)\s+([\p{L}][\p{L}'-]*)\s+(и|или)\s+([\p{L}][\p{L}'-]*)(?=[.!?]|$)/gmu,
    (m, prefix, a, b, c, conj, d) => {
      const items = [a,b,c,d];
      if (items.some((x) => x.length > 20)) return m;
      return `${prefix}${a}, ${b}, ${c} ${conj} ${d}`;
    }
  );
  // 3 items after list verb: verb a b и/или c
  out = out.replace(/(^|[^\p{L}\p{N}_])(купил|купила|купили|куплю|взял|взяла|взяли|принёс|принес|принеси|принесла|принесли|нужно|нужны|добавь|добавьте)\s+([\p{L}][\p{L}'-]*)\s+([\p{L}][\p{L}'-]*)\s+(и|или)\s+([\p{L}][\p{L}'-]*)(?=[.!?]|$)/gimu,
    (m, prefix, verb, a, b, conj, c) => `${prefix}${verb} ${a}, ${b} ${conj} ${c}`
  );
  // 2 items after list verb without conjunction: "купил хлеб молоко" -> "купил хлеб, молоко"
  out = out.replace(/(^|[^\p{L}\p{N}_])(купил|купила|купили|куплю|взял|взяла|взяли|принёс|принес|принеси|принесла|принесли|привёз|привез|привезла|привезли|нужно|нужны|добавь|добавьте)\s+([\p{L}][\p{L}'-]*)\s+([\p{L}][\p{L}'-]*)(?=[.!?]|$)/gimu,
    (m, prefix, verb, a, b) => {
      // don't break "купил красное яблоко" style? keep conservative: only short noun-like tokens
      if (a.length > 18 || b.length > 18) return m;
      return `${prefix}${verb} ${a}, ${b}`;
    }
  );
  return out;
}

function fixCommasBeforeA(text) {
  // add comma before "а" / "но" when used as conjunction inside a sentence
  return text.replace(/(\S)\s+(а|но)\s+/giu, (m, beforeChar, conj, offset, full) => {
    if (/[,:;.!?]/.test(beforeChar)) return m;
    const before = full.slice(0, offset + 1);
    if (before.trim().split(/\s+/).length < 3) return m;
    return `${beforeChar}, ${String(conj).toLowerCase()} `;
  });
}

export function punctuateText(text) {
  let t = normalizeWhitespace(text);
  if (!t) return { text: t, changed: false };

  t = t.replace(/\s+([,.:;!?])/g, "$1").replace(/([,:;])(?=[\p{L}\p{N}])/gu, "$1 ");

  const parts = splitLongByClauses(t);
  let out = parts.map((p) => punctuationForSentence(p)).join(" ");
  out = addListCommas(out);
  out = fixCommasBeforeA(out);
  out = out.replace(/\s+([,.:;!?])/g, "$1").replace(/([,:;!?])(?=[\p{L}\p{N}])/gu, "$1 ");
  out = out.replace(/\s{2,}/g, " ").trim();
  out = capFirst(out);

  // If still no punctuation at end
  if (out && !/[.!?…]$/.test(out)) out += isQuestionSentence(out) ? "?" : ".";

  return { text: out, changed: out !== t };
}
