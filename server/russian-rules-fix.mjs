export function applyRussianRules(text) {
  let out = String(text ?? "");
  const before0 = out;

  // Нормализация пробелов
  out = out.replace(/\r\n?/g, "\n");
  out = out.replace(/[ \t]+/g, " ");
  out = out.replace(/ *\n */g, "\n");
  out = out.trim();

  // Частые опечатки/разговорные формы -> нормальная форма (без изменения смысла)
  const B = "(?<![\\p{L}\\p{N}_])";
  const E = "(?![\\p{L}\\p{N}_])";
  const R = (p, f = "giu") => new RegExp(p, f);

  const replacements = [
    [R(`${B}здаривъе${E}`), "здоровье"],
    [R(`${B}здаровье${E}`), "здоровье"],
    [R(`${B}здоровя${E}`), "здоровья"],
    [R(`${B}здраствуй${E}`), "здравствуй"],
    [R(`${B}здраствуйте${E}`), "здравствуйте"],
    [R(`${B}превет${E}`), "привет"],
    [R(`${B}првиет${E}`), "привет"],
    [R(`${B}пажалуста${E}`), "пожалуйста"],
    [R(`${B}пожалуста${E}`), "пожалуйста"],
    [R(`${B}пожайлуста${E}`), "пожалуйста"],
    [R(`${B}спосибо${E}`), "спасибо"],
    [R(`${B}спасиба${E}`), "спасибо"],
    [R(`${B}пасиб[ао]?${E}`), "спасибо"],
    [R(`${B}магазын${E}`), "магазин"],
    [R(`${B}магазен${E}`), "магазин"],
    [R(`${B}сегдня${E}`), "сегодня"],
    [R(`${B}севодня${E}`), "сегодня"],
    [R(`${B}патом${E}`), "потом"],
    [R(`${B}потаму${E}`), "потому"],
    [R(`${B}ничо${E}`), "ничего"],
    [R(`${B}ничево${E}`), "ничего"],
    [R(`${B}канешн[ао]${E}`), "конечно"],
    [R(`${B}конешно${E}`), "конечно"],
    [R(`${B}щас${E}`), "сейчас"],
    [R(`${B}сичас${E}`), "сейчас"],
    [R(`${B}када${E}`), "когда"],
    [R(`${B}токо${E}`), "только"],
    [R(`${B}толька${E}`), "только"],
    [R(`${B}хачу${E}`), "хочу"],
    [R(`${B}хочю${E}`), "хочу"],
    [R(`${B}пошол${E}`), "пошёл"],
    [R(`${B}пришол${E}`), "пришёл"],
    [R(`${B}вчира${E}`), "вчера"],
    [R(`${B}вчара${E}`), "вчера"],
    [R(`${B}делаеш${E}`), "делаешь"],
    [R(`${B}делаишь${E}`), "делаешь"],
    [R(`${B}немогу${E}`), "не могу"],
    [R(`${B}незнаю${E}`), "не знаю"],
    [R(`${B}непонимаю${E}`), "не понимаю"],
  ];
  for (const [re, rep] of replacements) out = out.replace(re, rep);

  // Разбиение склеенных предложений по вопросительным словам/приветствиям.
  const questionStarters = ["как", "что", "где", "куда", "откуда", "когда", "почему", "зачем", "сколько", "кто", "какой", "какая", "какое", "какие", "чей", "чья", "чьи", "можно", "во сколько"];
  const greetingWords = ["привет", "здравствуйте", "здравствуй", "добрый день", "добрый вечер", "доброе утро", "салют"];

  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const qs of questionStarters) {
      const re = R(`([A-Za-zА-Яа-яЁё0-9])\\s+(${qs})(\\s+[A-Za-zА-Яа-яЁё0-9])`);
      out = out.replace(re, (m, before, word, after, offset, full) => {
        const left = full.slice(0, offset + 1).trim();
        if (/[.!?:;,]$/.test(left)) return m;
        const prevSentence = left.split(/[.!?]\s*/).pop() || left;
        const prevLower = prevSentence.toLowerCase();
        const isGreeting = greetingWords.some(g => prevLower === g);
        if (isGreeting) {
          changed = true;
          return `${before}! ${String(word).charAt(0).toUpperCase()}${String(word).slice(1)}${after}`;
        }
        const hasPrevQuestion = questionStarters.some(q => R(`(^|\\s)${q}(\\s|$)`, 'iu').test(prevSentence));
        if (hasPrevQuestion) {
          changed = true;
          return `${before}? ${String(word).charAt(0).toUpperCase()}${String(word).slice(1)}${after}`;
        }
        if (prevSentence.split(/\s+/).length <= 4 && prevSentence.split(/\s+/).length >= 1) {
          const firstPrev = prevLower.split(/\s+/)[0];
          if (!questionStarters.includes(firstPrev)) {
            changed = true;
            return `${before}. ${String(word).charAt(0).toUpperCase()}${String(word).slice(1)}${after}`;
          }
        }
        return m;
      });
    }
    if (!changed) break;
  }

  // Пробелы перед знаками препинания убрать, после — добавить
  out = out.replace(/\s+([,.:;!?])/g, "$1");
  out = out.replace(/([,.:;!?])(?=[A-Za-zА-Яа-яЁё0-9"(\[])/gu, "$1 ");

  // Двойные пробелы
  out = out.replace(/[ \t]{2,}/g, " ").replace(/ *\n */g, "\n").trim();

  // Заглавная буква в начале текста и после . ! ?
  out = out.replace(/(^|[.!?]\s+|\n+)([a-zа-яё])/gu, (m, p, l) => p + l.toUpperCase());

  // Если в конце нет знака препинания — добавим точку/вопрос
  if (out && !/[.!?…]$/.test(out)) {
    const lastSentence = out.split(/[.!?]\s*/).pop() || out;
    const lower = lastSentence.toLowerCase().trim();
    const first = lower.split(/\s+/)[0]?.replace(/[^\p{L}-]+/gu, "") || "";
    const isQ = questionStarters.includes(first) || /(^|[\s,;:])ли([\s,;:!?]|$)/iu.test(lower);
    out += isQ ? "?" : ".";
  }

  // Финальная чистка пробелов
  out = out.replace(/\s+([,.:;!?])/g, "$1");
  out = out.replace(/([,.:;!?])(?=[A-Za-zА-Яа-яЁё0-9"(\[])/gu, "$1 ");
  out = out.replace(/[ \t]{2,}/g, " ").trim();

  const changes = out !== before0 ? 1 : 0;
  return { text: out, changes };
}
