/**
 * Comparing words of a task with words in the base, without a model and in any alphabet. Endings differ (report / reports,
 * Вова / Вовой), so two words count as the same when they start the same way and only the last letters differ.
 */
const STOP = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'about', 'your', 'you', 'can', 'could', 'please', 'how', 'what', 'when', 'make', 'write', 'create',
  'new', 'need', 'want', 'help', 'have', 'has', 'does', 'doing', 'some', 'any', 'all', 'one', 'out', 'get', 'give', 'show', 'tell', 'let', 'use', 'using', 'skill',
  'skills', 'task', 'work', 'thing', 'things',
  // the same kind of filler in Russian
  'для', 'это', 'как', 'что', 'или', 'при', 'над', 'под', 'про', 'мой', 'моя', 'мне', 'нужно', 'нужна', 'помоги', 'пожалуйста', 'сделай', 'хочу', 'можешь',
]);

/** Words of a text: letters and digits of any alphabet, lower case, at least three characters, no filler words. */
export const wordsOf = (text: string): string[] => [...new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !STOP.has(w)))];

export const hasNonLatinLetter = (s: string): boolean => /[^\u0000-ɏ\P{L}]/u.test(s);

/**
 * Same word, or the same word with another ending: they share a start that covers all but two letters of the shorter one.
 * Latin words need four shared letters. Words in other alphabets, which carry longer endings (Russian cases), need three.
 */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const shorter = Math.min(a.length, b.length);
  let common = 0;
  while (common < shorter && a[common] === b[common]) common++;
  const least = hasNonLatinLetter(a) || hasNonLatinLetter(b) ? 3 : 4;
  return common >= Math.max(least, shorter - 2);
}

/** True when every word of `name` has a word with the same start in `text`. Only for names in other alphabets: English names must match exactly. */
export function mentionsWithEndings(text: string, name: string): boolean {
  if (!hasNonLatinLetter(name)) return false;
  const need = name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2);
  if (need.length === 0) return false;
  const have = text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return need.every((n) => have.some((h) => sameWord(h, n) || h === n));
}

/**
 * One word standing for a whole name in another alphabet ("Беты" for "Бета Фитнес"). Stricter than sameWord, because no second
 * word confirms it: only the last letter of the name may change, and at most two letters follow, so "Альфред" is not "Альфа".
 */
export function mentionsShortName(text: string, name: string): boolean {
  const short = name.toLowerCase();
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .some((word) => {
      let common = 0;
      while (common < short.length && word[common] === short[common]) common++;
      return common >= Math.max(3, short.length - 1) && word.length - common <= 2;
    });
}

