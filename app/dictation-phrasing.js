const attached = /^(?:а|в|во|и|из|к|ко|на|над|не|ни|но|о|об|около|от|по|под|при|про|с|со|у|без|для|до|за|или|между|через|после|перед|возле|кроме|против|вместо|среди|благодаря|из-за|из-под|что)$/iu;
const year = /^\d{3,4}(?:[-–](?:х|\d{2,4}))?$/u;
const ordinal = /^(?:Первый|Первая|Второй|Вторая|Третий|Третья|Четвертый|Четвёртый|Пятый|Шестой|Седьмой|Восьмой|Девятый|Десятый|Великий|Мудрый|Донской|Невский|Грозный|Темный|Тёмный|Большое)$/u;
const yearUnit = /^год(?:а|у|ом|ы|ов|ах|ам|ами)?[,.!?;:]?$/iu;
const month = /^(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)[,.!?;:]?$/u;
const clauseEnd = /[,;:!?][»”"]?$|^[—–]$/u;
const plain = word => word.replace(/^[«„"“(]+|[»”")]+$/gu, "");

function attachedAcross(left, right) {
  return attached.test(left) ||
    (year.test(left) && yearUnit.test(right)) ||
    (/^\d{1,2}$/u.test(left) && month.test(right)) ||
    (month.test(left) && year.test(right)) ||
    (/^[А-ЯЁ][а-яё-]+$/u.test(left) && ordinal.test(right.replace(/[,.!?;:]$/u, "")));
}

export function phraseEnd(words, start, sentenceEnd, size) {
  const preferred = Math.min(sentenceEnd, start + size);
  for (let cursor = start; cursor < preferred; cursor += 1) {
    if (cursor > start && /^[«„]/u.test(words[cursor])) return cursor;
    if (clauseEnd.test(words[cursor]) || /[»”]/u.test(words[cursor])) return cursor + 1;
  }
  let end = preferred;
  while (end < sentenceEnd && !/^[«„]/u.test(words[end])) {
    const left = plain(words[end - 1]);
    const right = plain(words[end]);
    const joinedYears = year.test(left) && /^(?:и|по)$/u.test(right) &&
      year.test(words[end + 1] ?? "") && yearUnit.test(words[end + 2] ?? "");
    if (!joinedYears && !attachedAcross(left, right)) break;
    end += 1;
  }
  return end;
}

export function punctuationCue(words) {
  const marks = {
    ",": "запятая", ".": "точка", ":": "двоеточие", ";": "точка с запятой",
    "?": "вопросительный знак", "!": "восклицательный знак", "—": "тире", "–": "тире",
  };
  return words.flatMap(word => {
    const closing = /[»”]/u.test(word) ? ["закрываем кавычки"] : [];
    const trailing = word.match(/([,.:;?!—–])([»”"])?$/u);
    const symbol = trailing ? [marks[trailing[1]]] : [];
    return trailing?.[2] ? [...symbol, ...closing] : [...closing, ...symbol];
  });
}
