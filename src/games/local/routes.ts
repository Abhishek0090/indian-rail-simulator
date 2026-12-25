/**
 * Indian Rail Simulator routes. Stations carry their real chainage (km along the line); the game shortens each stretch by
 * its own scale, so long routes play in minutes while the ghat keeps more of its length. Speed limits, gradients,
 * tunnels and scenery are given by chainage too.
 */

/**
 * Stations with their goods yard just past them (the line runs on beyond the platforms): where the stations before
 * stand too close for a siding, a freight runs through the platform and into the yard beyond (Pune: its goods
 * yard lies on towards Ghorpadi).
 */
export const YARD_PAST = new Set(["Pune", "Madgaon Jn", "Kalyan", "Chiplun"]);
/**
 * Passenger terminals a goods train never starts from or runs into: a freight's run begins or ends instead at the
 * goods yard of the nearest junction with one (Kalyan, for CSMT and LTT).
 */
const PASSENGER_TERMINI = new Set(["CSMT", "Lokmanya Tilak Terminus"]);

/** The stations of a freight's run, in its order: cut back at either end from a passenger terminal to the goods yard. */
export function freightStations<T extends { en: string }>(list: T[]): T[] {
  let a = 0;
  let b = list.length - 1;
  if (PASSENGER_TERMINI.has(list[a].en)) {
    let k = a + 1;
    while (k < b && !YARD_PAST.has(list[k].en)) k++;
    if (k < b) a = k;
  }
  if (PASSENGER_TERMINI.has(list[b].en)) {
    let k = b - 1;
    while (k > a && !YARD_PAST.has(list[k].en)) k--;
    if (k > a) b = k;
  }
  return a === 0 && b === list.length - 1 ? list : list.slice(a, b + 1);
}

export interface Station {
  en: string;
  /** Name in Devanagari, as on the station boards (Marathi or Hindi). */
  mr: string;
  /** Chainage, km. */
  km: number;
  /** Fast locals / expresses halt here. */
  fast: boolean;
  big: boolean;
  /** How the English announcement says it, when the board abbreviates. */
  spoken?: string;
  /** Name in Tamil (Tamil Nadu stations: on the boards and in the Tamil announcements). */
  ta?: string;
}

export type Theme = "suburban" | "town" | "ghat" | "plains" | "konkan";
export type Lang = "mr" | "hi" | "en" | "ta";
export type RouteId = "mumbai" | "ghat" | "agra" | "konkan" | "dudhsagar" | "nashik" | "prayagraj" | "chennai";

/** A real end of a train's run, beyond the stretch you drive when it is a through train. */
export interface End {
  /** As announced in English. */
  en: string;
  /** In Devanagari, for the Hindi and Marathi announcements. */
  hi: string;
  /** In Tamil, for the Tamil announcements. */
  ta?: string;
}

/**
 * A real Indian Railways train on a route: its number each way, name, where it really starts and ends, and the
 * stations of this route where it halts (the ends of the stretch always). Stops are approximate.
 */
export interface Service {
  /** Number running in the route's order (the first duty), and the number of the return train. */
  no: number;
  back: number;
  en: string;
  hi: string;
  /** The name in Tamil, on Tamil Nadu routes. */
  ta?: string;
  from: End;
  to: End;
  stops: string[];
  /** Runs as a Vande Bharat set. */
  vb?: boolean;
}

const E = (en: string, hi: string, ta?: string): End => ({ en, hi, ta });
const MAS_END = E("Chennai Central", "चेन्नई सेंट्रल", "சென்னை சென்ட்ரல்");
const MYS_END = E("Mysuru", "मैसूरु", "மைசூரு");
const SBC_END = E("KSR Bengaluru", "केएसआर बेंगलुरु", "கே.எஸ்.ஆர். பெங்களூரு");
const CSMT_END = E("Chhatrapati Shivaji Maharaj Terminus", "छत्रपति शिवाजी महाराज टर्मिनस");
const LTT_END = E("Lokmanya Tilak Terminus", "लोकमान्य तिलक टर्मिनस");
const NZM_END = E("Hazrat Nizamuddin", "हज़रत निज़ामुद्दीन");
const MAO_END = E("Madgaon", "मडगांव");
const GKP_END = E("Gorakhpur", "गोरखपुर");
const AYC_END = E("Ayodhya Cantonment", "अयोध्या कैंट");

export interface RouteDef {
  id: RouteId;
  name: string;
  /** Short line for the cards. */
  tag: string;
  desc: string;
  /** Stations in the order of the first duty. */
  stations: Station[];
  langs: Lang[];
  /** Only the 12-car EMU runs here (Mumbai suburban). */
  emu: boolean;
  /** [from chainage, metres of game line per real metre], sorted by chainage. */
  scale: [number, number][];
  lineKmh: number;
  /** [from, to, km/h] by chainage. */
  limits: [number, number, number][];
  /** [from, to, rise per metre towards higher chainage]. */
  grades: [number, number, number][];
  tunnels: [number, number][];
  /** River bridges (steel through-truss spans), [from, to] by chainage. */
  bridges: [number, number][];
  /** A waterfall beside the line at this chainage (Dudhsagar). */
  falls?: number;
  themes: [number, number, Theme][];
  /** Banker engines push heavy trains up the ghat between these stations (towards higher chainage). */
  banker?: { from: string; to: string };
  platform: number;
  tracks: 2 | 4;
  /** Names of the two services: halts at the fast stations only, or at all of them. */
  services: [string, string];
  /** Real trains you can drive here (none on the Mumbai suburban, which runs locals). */
  trains: Service[];
  trainName: string;
  /** First departure, seconds since midnight. */
  start: number;
}

const MUMBAI: Station[] = [
  { en: "Kalyan", mr: "कल्याण", km: 53.9, fast: true, big: true },
  { en: "Thakurli", mr: "ठाकुर्ली", km: 50.3, fast: false, big: false },
  { en: "Dombivli", mr: "डोंबिवली", km: 48.4, fast: true, big: true },
  { en: "Kopar", mr: "कोपर", km: 46.2, fast: false, big: false },
  { en: "Diva", mr: "दिवा", km: 42.7, fast: false, big: false },
  { en: "Mumbra", mr: "मुंब्रा", km: 40.0, fast: false, big: false },
  { en: "Kalwa", mr: "कळवा", km: 36.0, fast: false, big: false },
  { en: "Thane", mr: "ठाणे", km: 33.6, fast: true, big: true },
  { en: "Mulund", mr: "मुलुंड", km: 30.8, fast: false, big: false },
  { en: "Nahur", mr: "नाहूर", km: 28.9, fast: false, big: false },
  { en: "Bhandup", mr: "भांडुप", km: 26.6, fast: false, big: false },
  { en: "Kanjurmarg", mr: "कांजुरमार्ग", km: 24.6, fast: false, big: false },
  { en: "Vikhroli", mr: "विक्रोळी", km: 22.6, fast: false, big: false },
  { en: "Ghatkopar", mr: "घाटकोपर", km: 19.7, fast: true, big: true },
  { en: "Vidyavihar", mr: "विद्याविहार", km: 17.8, fast: false, big: false },
  { en: "Kurla", mr: "कुर्ला", km: 15.8, fast: true, big: true },
  { en: "Sion", mr: "शीव", km: 13.6, fast: false, big: false },
  { en: "Matunga", mr: "माटुंगा", km: 11.2, fast: false, big: false },
  { en: "Dadar", mr: "दादर", km: 9.0, fast: true, big: true },
  { en: "Parel", mr: "परळ", km: 7.8, fast: false, big: false },
  { en: "Currey Road", mr: "करी रोड", km: 6.6, fast: false, big: false },
  { en: "Chinchpokli", mr: "चिंचपोकळी", km: 5.6, fast: false, big: false },
  { en: "Byculla", mr: "भायखळा", km: 4.3, fast: true, big: true },
  { en: "Sandhurst Road", mr: "सँडहर्स्ट रोड", km: 2.6, fast: false, big: false },
  { en: "Masjid", mr: "मशीद", km: 1.3, fast: false, big: false },
  { en: "CSMT", mr: "छत्रपती शिवाजी महाराज टर्मिनस", km: 0, fast: true, big: true },
];

/** CSMT to Pune over the Bhor Ghat: 1 in 37 grades, the tunnels between Palasdhari and Khandala, bankers at Karjat. */
const GHAT: Station[] = [
  { en: "CSMT", mr: "छत्रपती शिवाजी महाराज टर्मिनस", km: 0, fast: true, big: true, spoken: "Chhatrapati Shivaji Maharaj Terminus" },
  { en: "Dadar", mr: "दादर", km: 9.0, fast: true, big: true },
  { en: "Thane", mr: "ठाणे", km: 33.6, fast: true, big: true },
  { en: "Kalyan", mr: "कल्याण", km: 53.9, fast: true, big: true },
  { en: "Badlapur", mr: "बदलापूर", km: 67.6, fast: false, big: false },
  { en: "Neral", mr: "नेरळ", km: 86.5, fast: false, big: false },
  { en: "Karjat", mr: "कर्जत", km: 100.3, fast: true, big: true },
  { en: "Palasdhari", mr: "पळसधरी", km: 103.2, fast: false, big: false },
  { en: "Jambrung", mr: "जांबरुंग", km: 108.6, fast: false, big: false },
  { en: "Thakurwadi", mr: "ठाकूरवाडी", km: 113.4, fast: false, big: false },
  { en: "Monkey Hill", mr: "मंकी हिल", km: 119.6, fast: false, big: false },
  { en: "Khandala", mr: "खंडाळा", km: 124.5, fast: false, big: false },
  { en: "Lonavala", mr: "लोणावळा", km: 128.3, fast: true, big: true },
  { en: "Kamshet", mr: "कामशेत", km: 142.1, fast: false, big: false },
  { en: "Talegaon", mr: "तळेगाव", km: 155.6, fast: false, big: false },
  { en: "Chinchwad", mr: "चिंचवड", km: 174.9, fast: false, big: false },
  { en: "Shivajinagar", mr: "शिवाजीनगर", km: 189.3, fast: true, big: true },
  { en: "Pune", mr: "पुणे", km: 191.9, fast: true, big: true },
];

/** Hazrat Nizamuddin to Agra Cantt: India's fastest stretch, flat and straight through Haryana and Braj. */
/**
 * Chennai Central to Katpadi (for Vellore), on the main line towards Bengaluru: the suburban stretch to Tiruvallur,
 * Arakkonam junction, then out across the plains. Chainage approximate.
 */
const CHENNAI: Station[] = [
  { en: "Chennai Central", mr: "चेन्नई सेंट्रल", ta: "சென்னை சென்ட்ரல்", km: 0, fast: true, big: true },
  { en: "Perambur", mr: "पेरम्बूर", ta: "பெரம்பூர்", km: 5.6, fast: true, big: false },
  { en: "Villivakkam", mr: "विल्लिवाक्कम", ta: "வில்லிவாக்கம்", km: 8.6, fast: false, big: false },
  { en: "Ambattur", mr: "अंबत्तूर", ta: "அம்பத்தூர்", km: 14.0, fast: false, big: false },
  { en: "Avadi", mr: "आवडी", ta: "ஆவடி", km: 21.8, fast: false, big: true },
  { en: "Tiruninravur", mr: "तिरुनिन्रवूर", ta: "திருநின்றவூர்", km: 30.0, fast: false, big: false },
  { en: "Tiruvallur", mr: "तिरुवल्लूर", ta: "திருவள்ளூர்", km: 41.8, fast: true, big: true },
  { en: "Kadambattur", mr: "कडम्बत्तूर", ta: "கடம்பத்தூர்", km: 50.5, fast: false, big: false },
  { en: "Tiruvalangadu", mr: "तिरुवालंगाडु", ta: "திருவாலங்காடு", km: 59.6, fast: false, big: false },
  { en: "Arakkonam Jn", mr: "अरक्कोणम जं.", ta: "அரக்கோணம் சந்திப்பு", km: 68.6, fast: true, big: true, spoken: "Arakkonam Junction" },
  { en: "Sholinghur", mr: "शोलिंगुर", ta: "சோளிங்கர்", km: 88.4, fast: false, big: false },
  { en: "Walajah Road", mr: "वालाजा रोड", ta: "வாலாஜா ரோடு", km: 104.2, fast: false, big: true },
  { en: "Katpadi Jn", mr: "काटपाडी जं.", ta: "காட்பாடி சந்திப்பு", km: 129.3, fast: true, big: true, spoken: "Katpadi Junction" },
];

const AGRA: Station[] = [
  { en: "H. Nizamuddin", mr: "हज़रत निज़ामुद्दीन", km: 0, fast: true, big: true, spoken: "Hazrat Nizamuddin" },
  { en: "Tughlakabad", mr: "तुग़लकाबाद", km: 11.2, fast: false, big: false },
  { en: "Faridabad", mr: "फ़रीदाबाद", km: 21.6, fast: false, big: true },
  { en: "Ballabgarh", mr: "बल्लभगढ़", km: 30.4, fast: false, big: false },
  { en: "Palwal", mr: "पलवल", km: 57.1, fast: false, big: true },
  { en: "Hodal", mr: "होडल", km: 82.3, fast: false, big: false },
  { en: "Kosi Kalan", mr: "कोसी कलाँ", km: 95.4, fast: false, big: false },
  { en: "Mathura Jn", mr: "मथुरा जंक्शन", km: 141.2, fast: true, big: true, spoken: "Mathura Junction" },
  { en: "Raja Ki Mandi", mr: "राजा की मंडी", km: 184.0, fast: false, big: false },
  { en: "Agra Cantt", mr: "आगरा छावनी", km: 188.1, fast: true, big: true, spoken: "Agra Cantonment" },
];

/**
 * The Konkan Railway from Chiplun to Madgaon, chainage from Roha. Approximate: from the public station
 * distances, not the KR survey markers.
 */
const KONKAN: Station[] = [
  { en: "Chiplun", mr: "चिपळूण", km: 128, fast: true, big: true },
  { en: "Savarda", mr: "सावर्डे", km: 150, fast: false, big: false },
  { en: "Aravali Road", mr: "आरवली रोड", km: 163, fast: false, big: false },
  { en: "Sangameshwar Road", mr: "संगमेश्वर रोड", km: 175, fast: false, big: false },
  { en: "Ukshi", mr: "उक्षी", km: 184, fast: false, big: false },
  { en: "Bhoke", mr: "भोके", km: 195, fast: false, big: false },
  { en: "Ratnagiri", mr: "रत्नागिरी", km: 205, fast: true, big: true },
  { en: "Nivasar", mr: "निवसर", km: 218, fast: false, big: false },
  { en: "Adavali", mr: "आडवली", km: 230, fast: false, big: false },
  { en: "Vilavade", mr: "विलवडे", km: 247, fast: false, big: false },
  { en: "Rajapur Road", mr: "राजापूर रोड", km: 262, fast: false, big: false },
  { en: "Vaibhavwadi Road", mr: "वैभववाडी रोड", km: 280, fast: false, big: false },
  { en: "Nandgaon Road", mr: "नांदगाव रोड", km: 298, fast: false, big: false },
  { en: "Kankavli", mr: "कणकवली", km: 313, fast: true, big: true },
  { en: "Sindhudurg", mr: "सिंधुदुर्ग", km: 324, fast: false, big: false },
  { en: "Kudal", mr: "कुडाळ", km: 345, fast: true, big: true },
  { en: "Zarap", mr: "झाराप", km: 352, fast: false, big: false },
  { en: "Sawantwadi Road", mr: "सावंतवाडी रोड", km: 370, fast: true, big: true },
  { en: "Pernem", mr: "पेडणे", km: 381, fast: false, big: false },
  { en: "Thivim", mr: "थिवी", km: 389, fast: true, big: true },
  { en: "Karmali", mr: "करमळी", km: 407, fast: true, big: true },
  { en: "Verna", mr: "वेर्णा", km: 425, fast: false, big: false },
  { en: "Madgaon Jn", mr: "मडगांव जंक्शन", km: 444, fast: true, big: true, spoken: "Madgaon Junction" },
];

/** Konkan tunnels: the long ones (Karbude 6.5 km, Tike, Berdewadi, Pernem) and shorter bores between. Approximate positions. */
const KONKAN_TUNNELS: [number, number][] = [
  [137.5, 138.3],
  [143.2, 144.3],
  [158.0, 158.6],
  [169.5, 170.4],
  [178.0, 178.8],
  [186.6, 193.1],
  [198.0, 198.9],
  [208.5, 212.4],
  [222.0, 222.8],
  [235.5, 239.5],
  [252.0, 252.9],
  [268.0, 268.7],
  [287.0, 288.2],
  [305.0, 305.6],
  [333.0, 333.8],
  [358.0, 358.7],
  [383.2, 384.7],
  [415.0, 415.6],
  [431.0, 431.7],
];

/** Madgaon to Londa over the Braganza Ghat: 1 in 37 from Kulem to Castle Rock, past the Dudhsagar falls. Chainage approximate, from Madgaon. */
const DUDHSAGAR: Station[] = [
  { en: "Madgaon Jn", mr: "मडगांव जंक्शन", km: 0, fast: true, big: true, spoken: "Madgaon Junction" },
  { en: "Chandor", mr: "चांदर", km: 11, fast: false, big: false },
  { en: "Sanvordem", mr: "सांवर्डे", km: 19, fast: true, big: false },
  { en: "Kulem", mr: "कुळे", km: 31, fast: true, big: true },
  { en: "Sonaulim", mr: "सोनावली", km: 37.5, fast: false, big: false },
  { en: "Dudhsagar", mr: "दूधसागर", km: 45, fast: false, big: false },
  { en: "Caranzol", mr: "करंझोळ", km: 51, fast: false, big: false },
  { en: "Castle Rock", mr: "कॅसल रॉक", km: 57.2, fast: true, big: true },
  { en: "Londa Jn", mr: "लोंढा जंक्शन", km: 82, fast: true, big: true, spoken: "Londa Junction" },
];

/** Tunnels on the Braganza Ghat (approximate). */
const DUDHSAGAR_TUNNELS: [number, number][] = [
  [39.2, 39.5],
  [41.3, 41.8],
  [43.2, 43.45],
  [46.6, 47.1],
  [48.4, 48.6],
  [49.6, 50.2],
  [52.8, 53.1],
  [54.3, 54.9],
  [56.0, 56.35],
];

/** Kalyan to Nashik Road over the Thal (Kasara) Ghat, chainage from CSMT. Approximate. */
const NASHIK: Station[] = [
  { en: "Kalyan", mr: "कल्याण", km: 53.9, fast: true, big: true },
  { en: "Titwala", mr: "टिटवाळा", km: 64.0, fast: false, big: false },
  { en: "Vasind", mr: "वासिंद", km: 76.0, fast: false, big: false },
  { en: "Asangaon", mr: "आसनगाव", km: 86.0, fast: false, big: false },
  { en: "Khardi", mr: "खर्डी", km: 100.5, fast: false, big: false },
  { en: "Kasara", mr: "कसारा", km: 121.0, fast: true, big: true },
  { en: "Igatpuri", mr: "इगतपुरी", km: 136.5, fast: true, big: true },
  { en: "Ghoti", mr: "घोटी", km: 143.5, fast: false, big: false },
  { en: "Lahavit", mr: "लहवित", km: 175.0, fast: false, big: false },
  { en: "Devlali", mr: "देवळाली", km: 181.5, fast: false, big: false },
  { en: "Nashik Road", mr: "नाशिक रोड", km: 186.5, fast: true, big: true },
];

/** Tunnels on the Thal Ghat between Kasara and Igatpuri (approximate). */
const NASHIK_TUNNELS: [number, number][] = [
  [122.6, 122.9],
  [123.8, 124.3],
  [125.2, 125.4],
  [126.3, 126.9],
  [127.8, 128.0],
  [129.0, 129.5],
  [130.4, 130.6],
  [131.6, 132.2],
  [133.0, 133.3],
  [134.2, 134.5],
];

/**
 * LTT to Sultanpur the way the Tulsi Express runs (22129: LTT, Kalyan, the Thal Ghat, Itarsi, Bhopal, Jhansi,
 * Banda, Manikpur, Prayagraj, Pratapgarh, Sultanpur). Chainage is km from LTT along the real track in
 * OpenStreetMap (scripts/fetch-route-geometry.mjs, leg by leg between the stations); Prayagraj Jn at 1,513 km
 * agrees with the 1,503-1,517 km the timetables give. Karwi-Manikpur has a gap in the map data and is taken
 * as the direct distance there.
 */
const PRAYAGRAJ: Station[] = [
  { en: "Lokmanya Tilak Terminus", mr: "लोकमान्य टिळक टर्मिनस", km: 0, fast: true, big: true, spoken: "Lokmanya Tilak Terminus" },
  { en: "Thane", mr: "ठाणे", km: 16.7, fast: true, big: true },
  { en: "Kalyan", mr: "कल्याण", km: 35.4, fast: true, big: true },
  { en: "Kasara", mr: "कसारा", km: 102.8, fast: false, big: false },
  { en: "Igatpuri", mr: "इगतपुरी", km: 116.9, fast: true, big: true },
  { en: "Nashik Road", mr: "नाशिक रोड", km: 167.5, fast: true, big: true },
  { en: "Manmad", mr: "मनमाड", km: 240.5, fast: true, big: true },
  { en: "Bhusaval", mr: "भुसावळ", km: 424.6, fast: true, big: true },
  { en: "Burhanpur", mr: "बुरहानपुर", km: 479.5, fast: false, big: false },
  { en: "Khandwa", mr: "खंडवा", km: 562.0, fast: true, big: true },
  { en: "Harda", mr: "हरदा", km: 669.8, fast: false, big: false },
  { en: "Itarsi", mr: "इटारसी", km: 745.4, fast: true, big: true },
  { en: "Rani Kamlapati", mr: "रानी कमलापति", km: 830.9, fast: false, big: true },
  { en: "Bhopal", mr: "भोपाल", km: 837.1, fast: true, big: true },
  { en: "Bina", mr: "बीना", km: 976.0, fast: true, big: true },
  { en: "Lalitpur", mr: "ललितपुर", km: 1038.7, fast: false, big: false },
  { en: "Virangana Lakshmibai Jhansi", mr: "वीरांगना लक्ष्मीबाई झांसी", km: 1129.2, fast: true, big: true, spoken: "Jhansi" },
  { en: "Mahoba", mr: "महोबा", km: 1267.3, fast: false, big: false },
  { en: "Banda", mr: "बांदा", km: 1320.0, fast: true, big: true },
  { en: "Chitrakut Dham Karwi", mr: "चित्रकूट धाम कर्वी", km: 1389.2, fast: false, big: false },
  { en: "Manikpur", mr: "मानिकपुर", km: 1413.5, fast: true, big: true },
  { en: "Naini", mr: "नैनी", km: 1506.0, fast: false, big: false },
  { en: "Prayagraj", mr: "प्रयागराज", km: 1513.4, fast: true, big: true },
  { en: "Prayag", mr: "प्रयाग", km: 1520.2, fast: false, big: false },
  { en: "Phaphamau", mr: "फाफामऊ", km: 1526.5, fast: false, big: false },
  { en: "Pratapgarh", mr: "प्रतापगढ़", km: 1572.5, fast: true, big: true },
  { en: "Sultanpur", mr: "सुल्तानपुर", km: 1612.8, fast: true, big: true },
];

/** The Thal Ghat tunnels (as on the Kasara Ghat route) moved to this route's chainage, Kasara to Igatpuri. */
const PRAYAGRAJ_TUNNELS: [number, number][] = NASHIK_TUNNELS.map(([a, b]) => {
  const k = (x: number) => 102.8 + ((x - 121.0) / (136.5 - 121.0)) * (116.9 - 102.8);
  return [Math.round(k(a) * 10) / 10, Math.round(k(b) * 10) / 10];
});

/** Tunnels on the ghat between Palasdhari and Khandala (spread as on the real incline; not surveyed positions). */
const GHAT_TUNNELS: [number, number][] = [
  [103.9, 104.15],
  [104.9, 105.3],
  [106.1, 106.25],
  [107.2, 107.7],
  [109.4, 109.6],
  [110.5, 110.8],
  [111.7, 111.85],
  [112.3, 112.8],
  [114.3, 114.5],
  [115.4, 115.65],
  [116.6, 117.05],
  [118.0, 118.2],
  [120.3, 120.65],
  [121.5, 121.65],
  [122.4, 122.9],
  [123.4, 123.6],
];

export const ROUTES: RouteDef[] = [
  {
    id: "mumbai",
    name: "Mumbai Local",
    tag: "Kalyan → CSMT • Central line",
    desc: "Motorman of a 12-car local: 25 stations and packed platforms, from Kalyan to CSMT.",
    stations: MUMBAI,
    langs: ["mr", "hi", "en"],
    emu: true,
    scale: [[0, 0.35]],
    lineKmh: 100,
    limits: [
      [33.8, 36.2, 60],
      [13.8, 15.6, 70],
    ],
    grades: [],
    tunnels: [],
    bridges: [],
    themes: [[0, 60, "suburban"]],
    platform: 260,
    tracks: 4,
    services: ["Fast local", "Slow local"],
    trains: [],
    trainName: "local",
    start: 8 * 3600 + 12 * 60,
  },
  {
    id: "ghat",
    name: "Mumbai → Pune",
    tag: "CSMT → Pune • Bhor Ghat",
    desc: "Climb the Sahyadri at 1 in 40 through 13 tunnels. Bankers push you from Karjat to Lonavala.",
    stations: GHAT,
    langs: ["mr", "hi", "en"],
    emu: false,
    scale: [
      [0, 0.05],
      [97, 0.35],
      [130, 0.06],
    ],
    lineKmh: 110,
    limits: [
      [0, 54, 100],
      [101, 127.5, 45],
    ],
    grades: [
      [101.5, 127, 1 / 40],
      [129, 190, -1 / 260],
    ],
    tunnels: GHAT_TUNNELS,
    bridges: [],
    themes: [
      [0, 56, "suburban"],
      [56, 98, "town"],
      [98, 127.5, "ghat"],
      [127.5, 133, "town"],
      [133, 168, "plains"],
      [168, 195, "town"],
    ],
    banker: { from: "Karjat", to: "Lonavala" },
    platform: 600,
    tracks: 2,
    services: ["Superfast", "Passenger (all stops)"],
    trains: [
      { no: 12123, back: 12124, en: "Deccan Queen", hi: "डेक्कन क्वीन", from: CSMT_END, to: E("Pune", "पुणे"), stops: ["Dadar", "Thane", "Kalyan", "Karjat", "Lonavala", "Shivajinagar"] },
      { no: 12127, back: 12128, en: "Intercity Express", hi: "इंटरसिटी एक्सप्रेस", from: CSMT_END, to: E("Pune", "पुणे"), stops: ["Dadar", "Thane", "Kalyan", "Karjat", "Lonavala", "Shivajinagar"] },
      { no: 11007, back: 11008, en: "Deccan Express", hi: "डेक्कन एक्सप्रेस", from: CSMT_END, to: E("Pune", "पुणे"), stops: ["Dadar", "Thane", "Kalyan", "Neral", "Karjat", "Lonavala", "Talegaon", "Chinchwad", "Shivajinagar"] },
      { no: 22225, back: 22226, en: "Vande Bharat Express", hi: "वंदे भारत एक्सप्रेस", from: CSMT_END, to: E("Solapur", "सोलापुर"), stops: ["Dadar", "Thane", "Kalyan", "Lonavala"], vb: true },
    ],
    trainName: "CSMT–Pune",
    start: 7 * 3600 + 10 * 60,
  },
  {
    id: "agra",
    name: "Delhi → Agra",
    tag: "Nizamuddin → Agra Cantt • 160 km/h line",
    desc: "Flat out across the plains on India's fastest stretch, past Mathura to the city of the Taj.",
    stations: AGRA,
    langs: ["hi", "en"],
    emu: false,
    scale: [[0, 0.1]],
    lineKmh: 160,
    limits: [
      [0, 13, 100],
      [138.5, 143.5, 80],
    ],
    grades: [],
    tunnels: [],
    bridges: [],
    themes: [
      [0, 32, "suburban"],
      [32, 136, "plains"],
      [136, 146, "town"],
      [146, 180, "plains"],
      [180, 190, "town"],
    ],
    platform: 600,
    tracks: 2,
    services: ["Express", "Passenger (all stops)"],
    trains: [
      { no: 12050, back: 12049, en: "Gatimaan Express", hi: "गतिमान एक्सप्रेस", from: NZM_END, to: E("Virangana Lakshmibai Jhansi", "वीरांगना लक्ष्मीबाई झांसी"), stops: [] },
      { no: 12280, back: 12279, en: "Taj Express", hi: "ताज एक्सप्रेस", from: NZM_END, to: E("Virangana Lakshmibai Jhansi", "वीरांगना लक्ष्मीबाई झांसी"), stops: ["Faridabad", "Mathura Jn", "Raja Ki Mandi"] },
      { no: 12780, back: 12779, en: "Goa Express", hi: "गोवा एक्सप्रेस", from: NZM_END, to: E("Vasco da Gama", "वास्को द गामा"), stops: ["Mathura Jn"] },
      { no: 22222, back: 22221, en: "Rajdhani Express", hi: "राजधानी एक्सप्रेस", from: NZM_END, to: CSMT_END, stops: [] },
      { no: 20172, back: 20171, en: "Vande Bharat Express", hi: "वंदे भारत एक्सप्रेस", from: NZM_END, to: E("Rani Kamlapati", "रानी कमलापति"), stops: [], vb: true },
    ],
    trainName: "Nizamuddin–Agra",
    start: 6 * 3600 + 40 * 60,
  },
  {
    id: "konkan",
    name: "Konkan Railway",
    tag: "Chiplun → Madgaon • along the coast",
    desc: "Tunnels through the laterite, rivers on steel truss bridges, palms and paddy all the way to Goa.",
    stations: KONKAN,
    langs: ["hi", "en", "mr"],
    emu: false,
    scale: [[0, 0.1]],
    lineKmh: 120,
    limits: [
      [126, 131, 75],
      [440, 446, 75],
    ],
    grades: [
      [146, 162, 1 / 150],
      [164, 174, -1 / 150],
      [186, 193, 1 / 200],
      [214, 228, -1 / 150],
      [240, 260, 1 / 150],
      [272, 296, -1 / 150],
      [300, 311, 1 / 150],
      [352, 368, 1 / 150],
      [374, 380, -1 / 150],
    ],
    tunnels: KONKAN_TUNNELS,
    // Vashishti, Shastri, Kajali, Muchkundi, Vaghotan, Gad, Karli, Terekhol, Mandovi and Zuari rivers (approximate).
    bridges: [
      [133.0, 133.6],
      [179.2, 179.8],
      [200.0, 200.5],
      [224.0, 224.4],
      [270.3, 270.7],
      [318.4, 318.8],
      [340.0, 340.5],
      [376.0, 376.8],
      [397.5, 398.4],
      [417.0, 417.7],
    ],
    themes: [
      [120, 131, "town"],
      [131, 202, "konkan"],
      [202, 208, "town"],
      [208, 311, "konkan"],
      [311, 315, "town"],
      [315, 343, "konkan"],
      [343, 347, "town"],
      [347, 405, "konkan"],
      [405, 409, "town"],
      [409, 441, "konkan"],
      [441, 450, "town"],
    ],
    platform: 600,
    tracks: 2,
    services: ["Superfast", "Passenger (all stops)"],
    trains: [
      { no: 10103, back: 10104, en: "Mandovi Express", hi: "मांडवी एक्सप्रेस", from: CSMT_END, to: MAO_END, stops: ["Savarda", "Sangameshwar Road", "Ratnagiri", "Adavali", "Rajapur Road", "Vaibhavwadi Road", "Kankavli", "Sindhudurg", "Kudal", "Sawantwadi Road", "Pernem", "Thivim", "Karmali"] },
      { no: 10111, back: 10112, en: "Konkan Kanya Express", hi: "कोंकण कन्या एक्सप्रेस", from: CSMT_END, to: MAO_END, stops: ["Sangameshwar Road", "Ratnagiri", "Vilavade", "Rajapur Road", "Vaibhavwadi Road", "Kankavli", "Sindhudurg", "Kudal", "Sawantwadi Road", "Thivim", "Karmali"] },
      { no: 12051, back: 12052, en: "Jan Shatabdi Express", hi: "जन शताब्दी एक्सप्रेस", from: CSMT_END, to: MAO_END, stops: ["Ratnagiri", "Kankavli", "Kudal", "Sawantwadi Road", "Thivim", "Karmali"] },
      { no: 12619, back: 12620, en: "Matsyagandha Express", hi: "मत्स्यगंधा एक्सप्रेस", from: LTT_END, to: E("Mangaluru Central", "मंगलुरु सेंट्रल"), stops: ["Sangameshwar Road", "Ratnagiri", "Rajapur Road", "Kankavli", "Kudal", "Thivim", "Karmali"] },
      { no: 22119, back: 22120, en: "Tejas Express", hi: "तेजस एक्सप्रेस", from: CSMT_END, to: MAO_END, stops: ["Ratnagiri", "Kudal", "Karmali"] },
      { no: 22229, back: 22230, en: "Vande Bharat Express", hi: "वंदे भारत एक्सप्रेस", from: CSMT_END, to: MAO_END, stops: ["Ratnagiri", "Kankavli", "Thivim"], vb: true },
    ],
    trainName: "Chiplun–Madgaon",
    start: 6 * 3600 + 20 * 60,
  },
  {
    id: "dudhsagar",
    name: "Dudhsagar Ghat",
    tag: "Madgaon → Londa • Braganza Ghat",
    desc: "Up the 1 in 37 from Kulem with bankers behind, across the bridge in front of the Dudhsagar falls.",
    stations: DUDHSAGAR,
    langs: ["hi", "en"],
    emu: false,
    scale: [
      [0, 0.08],
      [30, 0.3],
      [58, 0.1],
    ],
    lineKmh: 100,
    limits: [
      [-1, 3, 50],
      [31.5, 57, 40],
      [80, 83, 50],
    ],
    grades: [[32, 56.8, 1 / 37]],
    tunnels: DUDHSAGAR_TUNNELS,
    bridges: [
      [5.3, 5.7],
      [42.33, 42.5],
    ],
    falls: 42.42,
    themes: [
      [-1, 3, "town"],
      [3, 31.3, "konkan"],
      [31.3, 57, "ghat"],
      [57, 79, "plains"],
      [79, 84, "town"],
    ],
    banker: { from: "Kulem", to: "Castle Rock" },
    platform: 600,
    tracks: 2,
    services: ["Express", "Passenger (all stops)"],
    trains: [{ no: 12779, back: 12780, en: "Goa Express", hi: "गोवा एक्सप्रेस", from: E("Vasco da Gama", "वास्को द गामा"), to: NZM_END, stops: ["Kulem", "Castle Rock"] }],
    trainName: "Madgaon–Londa",
    start: 9 * 3600 + 5 * 60,
  },
  {
    id: "nashik",
    name: "Kasara Ghat",
    tag: "Kalyan → Nashik Road • Thal Ghat",
    desc: "The main line north out of Mumbai: up the 1 in 37 from Kasara to Igatpuri with bankers, on to Nashik.",
    stations: NASHIK,
    langs: ["hi", "en", "mr"],
    emu: false,
    scale: [
      [0, 0.06],
      [120, 0.35],
      [137.5, 0.06],
    ],
    lineKmh: 110,
    limits: [
      [52, 56, 60],
      [121.3, 136.2, 45],
    ],
    grades: [[121.6, 136, 1 / 37]],
    tunnels: NASHIK_TUNNELS,
    bridges: [],
    themes: [
      [50, 58, "town"],
      [58, 120, "plains"],
      [120, 136, "ghat"],
      [136, 139, "town"],
      [139, 179, "plains"],
      [179, 190, "town"],
    ],
    banker: { from: "Kasara", to: "Igatpuri" },
    platform: 600,
    tracks: 2,
    services: ["Express", "Passenger (all stops)"],
    trains: [
      { no: 11055, back: 11056, en: "Godan Express", hi: "गोदान एक्सप्रेस", from: LTT_END, to: GKP_END, stops: ["Igatpuri"] },
      { no: 22129, back: 22130, en: "Tulsi Express", hi: "तुलसी एक्सप्रेस", from: LTT_END, to: AYC_END, stops: ["Igatpuri"] },
      { no: 22183, back: 22184, en: "Saket Express", hi: "साकेत एक्सप्रेस", from: LTT_END, to: E("Ayodhya Cantonment", "अयोध्या कैंट"), stops: ["Igatpuri"] },
      { no: 20103, back: 20104, en: "LTT Gorakhpur Superfast Express", hi: "एलटीटी गोरखपुर सुपरफ़ास्ट एक्सप्रेस", from: LTT_END, to: GKP_END, stops: [] },
      { no: 15017, back: 15018, en: "LTT Gorakhpur Express", hi: "एलटीटी गोरखपुर एक्सप्रेस", from: LTT_END, to: GKP_END, stops: ["Titwala", "Asangaon", "Igatpuri", "Devlali"] },
      { no: 12109, back: 12110, en: "Panchavati Express", hi: "पंचवटी एक्सप्रेस", from: CSMT_END, to: E("Manmad", "मनमाड"), stops: ["Igatpuri", "Devlali"] },
      { no: 12534, back: 12533, en: "Pushpak Express", hi: "पुष्पक एक्सप्रेस", from: CSMT_END, to: E("Lucknow", "लखनऊ"), stops: [] },
      { no: 22221, back: 22222, en: "Rajdhani Express", hi: "राजधानी एक्सप्रेस", from: CSMT_END, to: NZM_END, stops: [] },
      { no: 22223, back: 22224, en: "Vande Bharat Express", hi: "वंदे भारत एक्सप्रेस", from: CSMT_END, to: E("Sainagar Shirdi", "साईनगर शिरडी"), stops: [], vb: true },
    ],
    trainName: "Kalyan–Nashik",
    start: 13 * 3600 + 5 * 60,
  },
];

ROUTES.push({
  id: "prayagraj",
  name: "Mumbai → Prayagraj",
  tag: "LTT → Prayagraj → Pratapgarh → Sultanpur",
  desc: "The Tulsi Express run across India: over the Thal Ghat with bankers, the Narmada at Hoshangabad, the Budni ghat to Bhopal, Jhansi, Bundelkhand, the Yamuna at Naini and the Ganga at Phaphamau, on to Pratapgarh and Sultanpur.",
  stations: PRAYAGRAJ,
  langs: ["hi", "en"],
  emu: false,
  // About 1,613 km: shortened hard, with more of the Thal Ghat kept, and room between close stations.
  scale: [
    [0, 0.08],
    [36, 0.03],
    [102, 0.35],
    [117, 0.03],
    [826, 0.25],
    [842, 0.03],
    [1500, 0.25],
    [1530, 0.04],
  ],
  lineKmh: 110,
  limits: [
    [0, 36, 80],
    [102.8, 116.9, 45],
    // The Budni ghat climbing to Bhopal (approximate).
    [776, 798, 75],
  ],
  grades: [
    [103.2, 116.5, 1 / 37],
    [776, 798, 1 / 100],
  ],
  tunnels: [...PRAYAGRAJ_TUNNELS, [784.0, 784.4], [790.2, 790.5]],
  // Tapti near Bhusaval, Narmada at Hoshangabad, Betwa, Ken near Banda, Yamuna at Naini, Ganga at Phaphamau
  // (positions approximate).
  bridges: [
    [431.5, 432.2],
    [763.0, 764.3],
    [1095.0, 1095.6],
    [1313.0, 1313.5],
    [1509.3, 1510.3],
    [1523.2, 1524.4],
  ],
  themes: [
    [0, 36, "suburban"],
    [36, 100, "plains"],
    [100, 117.5, "ghat"],
    [117.5, 164, "plains"],
    [164, 171, "town"],
    [171, 237, "plains"],
    [237, 244, "town"],
    [244, 421, "plains"],
    [421, 428, "town"],
    [428, 559, "plains"],
    [559, 565, "town"],
    [565, 742, "plains"],
    [742, 749, "town"],
    [749, 776, "plains"],
    [776, 798, "ghat"],
    [798, 826, "plains"],
    [826, 841, "town"],
    [841, 973, "plains"],
    [973, 979, "town"],
    [979, 1126, "plains"],
    [1126, 1133, "town"],
    [1133, 1317, "plains"],
    [1317, 1323, "town"],
    [1323, 1504, "plains"],
    [1504, 1528, "town"],
    [1528, 1570, "plains"],
    [1570, 1575, "town"],
    [1575, 1610, "plains"],
    [1610, 1615, "town"],
  ],
  banker: { from: "Kasara", to: "Igatpuri" },
  platform: 600,
  tracks: 2,
  services: ["Express", "Passenger (all stops)"],
  trains: [
    {
      no: 22129,
      back: 22130,
      en: "Tulsi Express",
      hi: "तुलसी एक्सप्रेस",
      from: LTT_END,
      to: AYC_END,
      stops: ["Thane", "Kalyan", "Igatpuri", "Nashik Road", "Manmad", "Bhusaval", "Burhanpur", "Khandwa", "Harda", "Itarsi", "Rani Kamlapati", "Bhopal", "Bina", "Lalitpur", "Virangana Lakshmibai Jhansi", "Mahoba", "Banda", "Chitrakut Dham Karwi", "Manikpur", "Prayagraj", "Prayag", "Pratapgarh"],
    },
  ],
  trainName: "LTT–Sultanpur",
  start: 6 * 3600,
});

// Added after the rest, so the saved route numbers of the others stay the same.
ROUTES.push({
  id: "chennai",
  name: "Chennai → Katpadi",
  tag: "Chennai Central → Katpadi • Tamil Nadu",
  desc: "Out of Chennai Central through the suburbs to Arakkonam junction, then across the Tamil plains to Katpadi for Vellore. Announcements in Tamil, Hindi and English.",
  stations: CHENNAI,
  langs: ["ta", "hi", "en"],
  emu: false,
  scale: [[0, 0.12]],
  lineKmh: 110,
  limits: [
    [0, 3, 30],
    [3, 12, 80],
    [66, 71, 60],
    [126, 130, 60],
  ],
  grades: [],
  tunnels: [],
  bridges: [],
  themes: [
    [0, 24, "suburban"],
    [24, 39, "plains"],
    [39, 45, "town"],
    [45, 66, "plains"],
    [66, 72, "town"],
    [72, 125, "plains"],
    [125, 131, "town"],
  ],
  platform: 600,
  tracks: 2,
  services: ["Express", "Passenger (all stops)"],
  trains: [
    { no: 12007, back: 12008, en: "Shatabdi Express", hi: "शताब्दी एक्सप्रेस", ta: "சதாப்தி எக்ஸ்பிரஸ்", from: MAS_END, to: MYS_END, stops: [] },
    { no: 12639, back: 12640, en: "Brindavan Express", hi: "वृंदावन एक्सप्रेस", ta: "பிருந்தாவன் எக்ஸ்பிரஸ்", from: MAS_END, to: SBC_END, stops: ["Arakkonam Jn"] },
    { no: 12607, back: 12608, en: "Lalbagh Express", hi: "लालबाग एक्सप्रेस", ta: "லால்பாக் எக்ஸ்பிரஸ்", from: MAS_END, to: SBC_END, stops: ["Perambur", "Arakkonam Jn"] },
    { no: 20607, back: 20608, en: "Vande Bharat Express", hi: "वंदे भारत एक्सप्रेस", ta: "வந்தே பாரத் எக்ஸ்பிரஸ்", from: MAS_END, to: MYS_END, stops: [], vb: true },
  ],
  trainName: "Chennai–Katpadi",
  start: 6 * 3600,
});

export const routeById = (id: string | undefined) => ROUTES.find((r) => r.id === id) ?? ROUTES[0];

/** Value of a [from, to, value] list at chainage km, or fallback. */
export function rangeAt<T>(list: [number, number, T][], km: number, fallback: T): T {
  for (const [a, b, v] of list) if (km >= Math.min(a, b) && km < Math.max(a, b)) return v;
  return fallback;
}

/**
 * The game line for one direction of a route: line position (metres from the first station) to chainage and back,
 * with each stretch shortened by its scale.
 */
export class LineMap {
  private ks: number[] = [];
  private ps: number[] = [];

  constructor(
    readonly route: RouteDef,
    readonly stations: Station[],
  ) {
    const k0 = stations[0].km;
    const k1 = stations[stations.length - 1].km;
    const dir = k1 >= k0 ? 1 : -1;
    const scaleAt = (km: number) => {
      let s = route.scale[0][1];
      for (const [from, v] of route.scale) if (km >= from) s = v;
      return s;
    };
    const step = 0.05;
    let p = 0;
    for (let i = 0, km = k0; ; i++) {
      this.ks.push(km);
      this.ps.push(p);
      if ((km - k1) * dir >= 0) break;
      const next = dir > 0 ? Math.min(k1, km + step) : Math.max(k1, km - step);
      p += Math.abs(next - km) * 1000 * scaleAt((km + next) / 2);
      km = next;
    }
  }

  /** +1 when the duty runs towards higher chainage. */
  get dir() {
    return this.ks[this.ks.length - 1] >= this.ks[0] ? 1 : -1;
  }

  get length() {
    return this.ps[this.ps.length - 1];
  }

  posOfKm(km: number) {
    return this.lerp(this.ks, this.ps, km, this.dir);
  }

  kmAt(p: number) {
    return this.lerp(this.ps, this.ks, p, 1);
  }

  /** Real metres per game metre here (for km posts). */
  private lerp(from: number[], to: number[], x: number, dir: number) {
    const n = from.length;
    const v = x * dir;
    if (v <= from[0] * dir) return to[0] + (x - from[0]) * ((to[1] - to[0]) / (from[1] - from[0] || 1));
    if (v >= from[n - 1] * dir) return to[n - 1] + (x - from[n - 1]) * ((to[n - 1] - to[n - 2]) / (from[n - 1] - from[n - 2] || 1));
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (from[mid] * dir <= v) lo = mid;
      else hi = mid;
    }
    const t = (x - from[lo]) / (from[hi] - from[lo] || 1);
    return to[lo] + (to[hi] - to[lo]) * t;
  }
}
