const attached = /^(?:а|в|во|и|из|к|ко|на|над|не|ни|но|о|об|около|от|по|под|при|про|с|со|у|без|для|до|за|или|между|через|что)$/iu;
const year = /^\d{3,4}(?:[-–]\d{2,4})?$/u;
const yearUnit = /^год(?:а|у|ом|ы|ов|ах)?[,.!?;:]?$/iu;
const clauseEnd = /[,;:!?][»”"]?$|^[—–]$/u;
const plain = word => word.replace(/^[«„"“(]+|[»”")]+$/gu, "");

export function phraseEnd(words, start, sentenceEnd, size) {
  const preferred = Math.min(sentenceEnd, start + size);
  for (let cursor = start; cursor < preferred; cursor += 1) {
    if (cursor > start && /^[«„]/u.test(words[cursor])) return cursor;
    if (clauseEnd.test(words[cursor]) || /[»”]/u.test(words[cursor])) return cursor + 1;
  }
  let end = preferred;
  while (end < sentenceEnd && !/^[«„]/u.test(words[end]) && (
    attached.test(plain(words[end - 1])) ||
    (year.test(plain(words[end - 1])) && yearUnit.test(plain(words[end])))
  )) end += 1;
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
