export function writingUnits(word) {
  const size = word.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  const isNumber = /\d/.test(word);
  return Math.min(2.35, Math.max(0.55, 0.55 + size * 0.075 + (isNumber ? 0.35 : 0)));
}

export function writingPause(units, pace) {
  return Math.max(450, units * 60000 / pace);
}
