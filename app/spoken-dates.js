const tens = ["", "", "двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто"];
const hundreds = ["", "сто", "двести", "триста", "четыреста", "пятьсот", "шестьсот", "семьсот", "восемьсот", "девятьсот"];
const finalDigits = ["", "перв", "втор", "трет", "четвёрт", "пят", "шест", "седьм", "восьм", "девят"];
const finalTeens = ["десят", "одиннадцат", "двенадцат", "тринадцат", "четырнадцат", "пятнадцат", "шестнадцат", "семнадцат", "восемнадцат", "девятнадцат"];
const finalTens = ["", "", "двадцат", "тридцат", "сороков", "пятидесят", "шестидесят", "семидесят", "восьмидесят", "девяност"];
const finalHundreds = ["", "сот", "двухсот", "трёхсот", "четырёхсот", "пятисот", "шестисот", "семисот", "восьмисот", "девятисот"];
const stressOy = new Set(["втор", "шест", "седьм", "восьм", "сороков", "сот"]);

function ordinalYear(n, grammaticalCase) {
  const rest = n % 100;
  const d = rest % 10;
  const h = Math.floor(n / 100) % 10;
  const prefix = n >= 1000 && n !== 1000 ? ["тысяча"] : [];
  if (h && rest) prefix.push(hundreds[h]);
  if (rest >= 20 && d) prefix.push(tens[Math.floor(rest / 10)]);
  const stem = n === 1000 ? "тысячн" :
    rest === 0 ? finalHundreds[h] :
    rest >= 10 && rest <= 19 ? finalTeens[rest - 10] :
    d ? finalDigits[d] : finalTens[Math.floor(rest / 10)];
  const endings = stem === "трет" ? { nom:"ий", gen:"ьего", prep:"ьем", ins:"ьим", plural:"ьих" } :
    { nom:stressOy.has(stem) ? "ой" : "ый", gen:"ого", prep:"ом", ins:"ым", plural:"ых" };
  return [...prefix, stem + endings[grammaticalCase]].join(" ");
}

export function speakDates(text) {
  return text
    .replace(/\b([1-9]\d{2,3}) по ([1-9]\d{2,3}) год(?!\p{L})/gu,
      (original, from, to) => Number(from) < 2000 && Number(to) < 2000
        ? ordinalYear(Number(from), "gen") + " по " + ordinalYear(Number(to), "nom") + " год"
        : original)
    .replace(/\b([1-9]\d{2,3}) и ([1-9]\d{2,3}) (годах|годов)(?!\p{L})/gu,
      (original, first, second, word) => {
        if (Number(first) >= 2000 || Number(second) >= 2000) return original;
        const grammaticalCase = word === "годах" ? "prep" : "gen";
        return ordinalYear(Number(first), grammaticalCase) + " и " + ordinalYear(Number(second), grammaticalCase) + " " + word;
      })
    .replace(/(?<![\p{L}\d])(\d{3,4})(-х)? (год(?:у|а|ом|ах|ов|ы)?)(?!\p{L})/gu,
    (original, digits, decade, word) => {
      const n = Number(digits);
      if (n < 100 || n >= 2000) return original;
      const grammaticalCase = decade ? "plural" :
        { году:"prep", года:"gen", годом:"ins", год:"nom" }[word];
      return grammaticalCase ? ordinalYear(n, grammaticalCase) + " " + word : original;
    });
}
