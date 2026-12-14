// src/bannedWords.ts

export const BANNED_WORDS: string[] = [
  // Abkürzungen & Chat-Slang
  'hs',
  'huso',
  'hdf',
  'kys',
  'stfu',

  // Deutsch (Beispiele – hier beliebig erweitern)
  'arschloch',
  'arschloecher',
  'arschlöcher',
  'wichser',
  'hurensohn',
  'hurensöhne',
  'missgeburt',
  'fotze',
  'schlampe',
  'spast',
  'spasti',
  'vollidiot',

  // Englisch (Beispiele)
  'fuck',
  'fucking',
  'fucker',
  'bitch',
  'bitches',
  'asshole',
  'bastard',
  'cunt',
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'goonen';
  'gooner';
  'goon';
  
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
