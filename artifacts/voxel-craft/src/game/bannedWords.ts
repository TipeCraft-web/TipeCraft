export const BANNED_WORDS: string[] = [
  'beleidigung1',
  'beleidigung2',
  'schimpfwort',
];

export function containsBannedWord(text: string): boolean {
  const wordsInText = text
    .toLowerCase()
    .split(/[^a-zäöüß0-9]+/)
    .filter(Boolean);

  return BANNED_WORDS.some(banned => {
    const cleanBanned = banned.trim().toLowerCase();
    return cleanBanned !== '' && wordsInText.includes(cleanBanned);
  });
}
