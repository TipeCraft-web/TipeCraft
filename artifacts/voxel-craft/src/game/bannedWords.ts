// src/game/bannedWords.ts

export const BANNED_WORDS: string[] = [
  // Abkürzungen & Chat-Slang
  'hs',
  'huso',
  'hdf',
  'kys',
  'stfu',

  // Deutsch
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

  // Englisch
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
  "putin",
  "trump",
  "67",
  "sixseven",
  "huss",
  "Lea",
  "Hitler",
  "dieentwiklersindscheisse",
  "sex",
  "ficken",
  "nazi",
  "goon",
  
];

// Wandelt Leetspeak, Umlaute und Wiederholungen in normalisierten Text um
function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[@4]/g, 'a')
    .replace(/[3€]/g, 'e')
    .replace(/[1!|]/g, 'i')
    .replace(/[0]/g, 'o')
    .replace(/[$5]/g, 's')
    .replace(/[7+]/g, 't')
    // Mehrfache gleiche Buchstaben (z.B. "fuuuuck" -> "fuuck") reduzieren
    .replace(/(.)\1{2,}/g, '$1$1');
}

// Vorbereitete Liste der normalisierten Bannwörter
const NORMALIZED_BANNED = BANNED_WORDS
  .map(w => normalizeText(w.trim()).replace(/[^a-z0-9]/g, ''))
  .filter(Boolean);

export function containsBannedWord(text: string): boolean {
  const normalized = normalizeText(text);

  // 1. Prüfung auf einzelne Wörter (inkl. Leetspeak & gestreckte Buchstaben)
  const words = normalized.split(/[^a-z0-9]+/).filter(Boolean);
  const collapsedWords = words.map(w => w.replace(/(.)\1+/g, '$1'));

  // 2. Prüfung auf auseinandergezogene Einzelbuchstaben (z.B. "f u c k" oder "h.u.s.o")
  const squeezedSpacedLetters = normalized
    .replace(/\b([a-z0-9])[\s._-]+(?=[a-z0-9]\b)/g, '$1')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  return NORMALIZED_BANNED.some(banned => {
    const collapsedBanned = banned.replace(/(.)\1+/g, '$1');

    // Exakter Treffer (funktioniert für kurze und lange Wörter)
    if (
      words.includes(banned) ||
      collapsedWords.includes(collapsedBanned) ||
      squeezedSpacedLetters.includes(banned)
    ) {
      return true;
    }

    // Teilwort-Prüfung nur ab 5 Buchstaben (verhindert Fehlalarme bei kurzen Kürzeln wie "hs")
    if (banned.length >= 5) {
      return words.some(w => w.includes(banned)) ||
             collapsedWords.some(w => w.includes(collapsedBanned));
    }

    return false;
  });
}
