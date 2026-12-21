import type { Speech } from "@/games/shared/types";

// Station announcements read aloud by the browser's own voices (speechSynthesis).

// Edge names its Hindi and Marathi voices in Devanagari (स्वरा, मधुर), so both spellings are listed.
const FEMALE = /swara|neerja|kalpana|heera|aarohi|ananya|pallavi|female|google|स्वरा|आरोही|नीरजा|हीरा|कल्पना|பல்லவி/;
const MALE = /madhur|prabhat|hemant|ravi|manohar|valluvar|\bmale|मधुर|मनोहर|प्रभात|रवि|हेमंत|வள்ளுவர்/;

/** A voice's sex, from its name (the voices do not say), or null when the name gives no clue. */
function voiceSex(v: SpeechSynthesisVoice): "female" | "male" | null {
  const n = v.name.toLowerCase();
  if (MALE.test(n) && !n.includes("female")) return "male";
  if (FEMALE.test(n)) return "female";
  return null;
}

/**
 * How good a voice sounds for a station announcement: the neural "Natural" and online voices (Edge's Swara,
 * Google's) are far less robotic than the older offline ones. The chosen announcer (a woman's voice unless
 * Settings say a man's) counts most; with none of that sex for a language, the best other voice reads it.
 */
function voiceScore(v: SpeechSynthesisVoice, want: "female" | "male") {
  const n = v.name.toLowerCase();
  let score = 0;
  if (/natural|neural|online/.test(n)) score += 4;
  if (n.includes("google")) score += 3;
  if (!v.localService) score += 1;
  const sex = voiceSex(v);
  if (sex === want) score += 10;
  else if (sex) score -= 2;
  return score;
}

/** The best voice for a language, Hindi standing in for Marathi when there is no Marathi voice. */
function bestVoice(voices: SpeechSynthesisVoice[], lang: string, want: "female" | "male") {
  const base = lang.slice(0, 2);
  const pick = (list: SpeechSynthesisVoice[]) => list.sort((a, b) => voiceScore(b, want) - voiceScore(a, want))[0];
  return (
    pick(voices.filter((v) => v.lang.replace("_", "-") === lang)) ??
    pick(voices.filter((v) => v.lang.startsWith(base))) ??
    (base === "mr" ? pick(voices.filter((v) => v.lang.startsWith("hi"))) : undefined)
  );
}

/** Reads the lines aloud, one after another, in place of anything still being read. */
export function speakLines(lines: Speech[]) {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  const synth = window.speechSynthesis;
  const voices = synth.getVoices();
  synth.cancel();
  for (const line of lines) {
    const base = line.lang.slice(0, 2);
    const want = line.voice ?? "female";
    // No Marathi voice? A Hindi one reads Devanagari fine.
    const voice = bestVoice(voices, line.lang, want);
    if (!voice && base !== "en") continue;
    const u = new SpeechSynthesisUtterance(line.text);
    u.lang = voice?.lang ?? line.lang;
    if (voice) u.voice = voice;
    // Platform announcements are slow and even.
    u.rate = voice && /natural|neural|online|google/i.test(voice.name) ? 0.9 : 0.88;
    // With no voice of the chosen sex, a lower or higher pitch is the nearest thing.
    u.pitch = voice && voiceSex(voice) !== want && voiceSex(voice) ? (want === "male" ? 0.75 : 1.2) : 1;
    synth.speak(u);
  }
}

/** The voices for each announcer, by name, for Settings to show what you will hear. */
export function voiceNames(want: "female" | "male") {
  if (typeof window === "undefined" || !window.speechSynthesis) return [];
  return window.speechSynthesis
    .getVoices()
    .filter((v) => /^(en-IN|hi|mr|ta)/.test(v.lang.replace("_", "-")) && voiceSex(v) === want)
    .map((v) => v.name.replace(/^Microsoft /, "").replace(/ Online \(Natural\)| - .*$/g, "").replace(/\s*\(.*\)$/, ""));
}
