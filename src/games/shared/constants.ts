/** Rules and texts shared by the game code. World units are metres; +z points away from the camera. */

export const AUTHOR = "Abhishek Pal";
/** The game's name, for the page title, the app name and share previews. */
export const ARCADE_NAME = "Indian Rail Simulator";

/** Seconds the police stay on your heels after a stumble. A second stumble in that window gets you caught. */
export const CHASE_TIME = 6;
export const START_CHASE_TIME = 2.5;
export const INVULN_TIME = 2.5;

export const FREE_LIFELINES = 1;
export const MAX_LIFELINES = 3;

/** Hand-held signs in the crowd: English, Hinglish and Hindi cheers. */
export const PLACARDS = [
  "GO GO GO!",
  "RUN FASTER!",
  "YOU GOT THIS",
  "NEW HIGH SCORE?",
  "GAME ON",
  "LEVEL UP!",
  "PLAYER ONE",
  "DON'T STOP",
  "CHAMPION",
  "ONE MORE RUN",
  "CHAK DE!",
  "BHAAG BHAI BHAAG",
  "JEETEGA BHAI JEETEGA",
  "SHABASH!",
  "दौड़ो!",
  "शाबाश!",
  "चक दे!",
  "जीतेगा भाई जीतेगा",
  "रुकना मत",
];

/** Cloth banners carried across the sidewalk by two people in the crowd. */
export const BANNERS = [
  "CITY RUN • FINISH LINE AHEAD",
  "WELCOME TO THE GAME ZONE",
  "GAME ON • LEVEL UP",
  "चलो दौड़ें",
  "RUN • JUMP • SLIDE",
  "BARRICADE ARCADE FAN CLUB",
  "BEAT YOUR HIGH SCORE",
];

/** Hoardings on the buildings: [header, headline]. */
export const BILLBOARDS: [string, string][] = [
  ["NOW PLAYING", "CITY RUSH"],
  ["GAME ZONE", "PLAY • WIN • REPEAT"],
  ["WEEKEND CUP", "BEAT THE HIGH SCORE"],
  ["आज का ऑफर", "समोसा 2 का 1"],
  ["NEW", "NITRO COLA"],
  ["OPEN 24x7", "CHAI • VADA PAV"],
];

export const FONT = 'system-ui, "Segoe UI", "Nirmala UI", "Noto Sans Devanagari", "Kohinoor Devanagari", sans-serif';
