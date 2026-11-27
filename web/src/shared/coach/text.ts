// Coaching text. Hebrew is primary. Hebrew 2nd-person past tense is spelled the same for all genders
// (e.g. "התקדמת"), and actions use the plural imperative ("נסו"), which reads gender-neutral.
import type { Level, Locale } from './types';

export function fmt(t: number): string {
  const s = Math.max(0, Math.round(t));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

type Vars = Record<string, string | number>;
const fill = (s: string, v: Vars) => s.replace(/\{(\w+)\}/g, (_, k) => (k in v ? String(v[k]) : `{${k}}`));

const he = {
  you: 'את/ה',
  partner: 'השותף/ה',
  half: { left: 'השמאלי', right: 'הימני' } as Record<string, string>,
  ballNotTracked: 'מיקום הכדור לא זוהה באופן אמין בווידאו, ולכן לא ניתן לדעת איזה כדור קדם לתנועה.',
  outcomeUnknown: 'תוצאת הנקודה לא נקבעת מהווידאו.',
  feetOut: 'חלק מהזמן הרגליים מחוץ לפריים, ולכן המיקום המדויק חסר.',
  lowCoverage: 'מיקום על המגרש נמדד רק בחלק מהזמן ({pct}%).',
  staggered: {
    titleMe: 'התקדמת לרשת לבד',
    titlePartner: 'השותף/ה עלה/תה לרשת ואת/ה נשארת מאחור',
    momentAdvanceMe: 'התקדמת מכ-{from} מ\' ל-{to} מ\' מהרשת',
    momentAdvancePartner: 'השותף/ה התקדם/ה מכ-{from} מ\' ל-{to} מ\' מהרשת',
    momentGap: 'פער עומק של עד כ-{gap} מ\' ביניכם למשך כ-{dur} שניות',
    momentClose: 'הפער נסגר — {who} חזר/ה לאותו קו',
    momentLate: '{who} התקדם/ה בעיכוב',
    interpretation: 'כשאחד ברשת והשני מאחור נפתח ביניכם רווח באלכסון. כדור לאמצע או לרגליים של מי שברשת קשה לכיסוי, והיריבים יכולים לבחור את הצד הקל.',
    alternative: 'ייתכן שמי שנשאר מאחור עשה זאת בכוונה (למשל ציפה ללוב) או שהכדור הקודם דחק אותו לאחור. הכדור לא נעקב, ולכן אי אפשר לאשר זאת.',
    actionBeginner: 'כשאחד מכם עולה לרשת — קראו "עולים" ובדקו שהשני מגיע. אם הוא לא יכול, עצרו יחד על קו ההגשה.',
    actionAdvanced: 'עלו לרשת על כדור שמכריח את היריבים להכות מנמוך או מאחור, ותזמנו שתגיעו בהפרש של פחות משנייה. אם השותף נעול מאחור — עצרו על קו ההגשה במקום לסגור לבד, ובחרו כדור עמוק כדי לקנות זמן.',
    drill: 'תרגיל צל "עולים-יורדים": המאמן קורא "עולים"/"יורדים" והזוג זז יחד בשמירה על מרחק 2–3 מ\' ביניכם. 3 סבבים של 2 דקות.',
  },
  sameHalf: {
    title: 'שניכם בחצי {half} — החצי {open} פתוח',
    moment: 'במשך כ-{dur} שניות שניכם הייתם בחצי {half} של המגרש',
    interpretation: 'כששני השחקנים באותו חצי, כדור לחצי הפתוח או לקיר שלו כמעט ולא ניתן להחזרה.',
    alternative: 'ייתכן שאחד מכם חצה כדי ליירט כדור (פוץ\'). הכדור לא נעקב, ולכן לא ידוע אם המעבר היה מוצדק — מה שחשוב הוא הכיסוי אחריו.',
    actionBeginner: 'אחרי שחציתם לצד של השותף — חזרו מיד לחצי שלכם, או קראו "החלפה" כדי שהשותף יעבור לחצי הפתוח.',
    actionAdvanced: 'הגדירו מראש מתי חוצים (כדור גבוה ואיטי באמצע) וסגרו את הנקודה או קראו "החלפה" ברגע החצייה. השותף מתחיל לזוז לחצי הפתוח עוד לפני שהכדור חוזר.',
    drill: 'תרגיל "פוץ\' והחלפה": המאמן מזין כדור לאמצע, שחקן הרשת חוצה ומיירט, השותף עובר לחצי הפתוח. 10 חזרות לכל צד.',
  },
  retreatAlone: {
    title: 'נסיגה מהרשת לבד',
    titlePartner: 'השותף/ה נסוג/ה מהרשת לבד',
    moment: '{who} נסוג/ה מכ-{from} מ\' ל-{to} מ\' מהרשת תוך כ-{dur} שניות',
    momentOther: '{who} נשאר/ה בכ-{d} מ\' מהרשת',
    interpretation: 'נסיגה של שחקן אחד בלבד משאירה את הזוג מפוצל בעומק בדיוק כשהיריבים תוקפים.',
    alternative: 'ייתכן שהנסיגה הייתה תגובה ללוב מעל הראש, ושהשותף נשאר כדי לכסות את הרשת. הכדור לא נעקב.',
    actionBeginner: 'כשאחד חוזר אחורה בגלל לוב — חזרו שניכם יחד, ואז עלו שוב יחד.',
    actionAdvanced: 'מול לוב: מי שהלוב מעליו חוזר, והשותף חוזר במקביל לגובה דומה. אם הלוב קצר ואפשר לבנדחה/ויבורה — שניכם נשארים ומחזיקים את הרשת.',
    drill: 'תרגיל לובים: המאמן מלביב, שני השחקנים חוזרים יחד ומחזירים בלוב או ב"צ\'יקיטה", ואז עולים יחד. 8 חזרות.',
  },
  retreatTogether: {
    title: 'חזרתם אחורה יחד',
    moment: 'שניכם נסוגתם מהרשת בהפרש של כ-{lag} שניות',
    interpretation: 'חזרתם כזוג ושמרתם על קו משותף — כך אין רווח באמצע בזמן ההגנה.',
    conditions: 'זה עובד במיוחד אחרי לוב טוב של היריבים. כדי לחזור על זה: מי שרואה את הלוב קורא "אחורה", ושניכם זזים יחד.',
  },
  syncAdvance: {
    title: 'עליתם לרשת יחד',
    moment: 'שניכם התקדמתם לרשת בהפרש של כ-{lag} שניות (אל כ-{me} מ\' ו-{pa} מ\')',
    interpretation: 'עלייה מתואמת משאירה את המגרש מכוסה ומאפשרת לשלוט ברשת.',
    conditions: 'זה עובד כשהכדור שלכם מכריח את היריבים להגן (כדור עמוק, לוב טוב, או כדור נמוך לרגליים). כדי לחזור על זה: עלו על כדור כזה, וקראו "עולים".',
  },
  netVsDeep: {
    title: 'לקחת את הרשת כשהיריבים מאחור',
    momentOpp: 'שני היריבים היו באזור האחורי (6.5 מ׳ ומעלה מהרשת)',
    moment: 'התקדמת מכ-{from} מ׳ ל-{to} מ׳ מהרשת',
    interpretation: 'כששני היריבים מאחור, עלייה לרשת לוקחת מהם זמן ומעבירה אליכם את היוזמה.',
    alternative: 'אם הכדור שלפני העלייה היה קצר או נוח ליריב, העלייה עלולה להיות מוקדמת. הכדור לא נעקב.',
    conditions: 'זה עובד אחרי כדור שמכריח את היריבים להגן מאחור (עמוק, לקיר, או לוב טוב). כדי לחזור על זה: עלו אחרי כדור כזה — ועם השותף.',
  },
  netPair: {
    title: 'שניכם ברשת',
    moment: 'שניכם הייתם באזור הרשת (עד 4.5 מ\') כ-{dur} שניות',
    interpretation: 'שליטה ברשת כזוג היא העמדה החזקה בפאדל: אתם מקצרים זמן ליריבים.',
    conditions: 'כדי לשמור על זה: שמרו מרחק קבוע ביניכם והיו מוכנים ללוב — מי שהלוב מעליו חוזר והשני מכסה.',
  },
  visibility: {
    note: 'בין {s} ל-{e} המיקום שלך לא נמדד ({reason}); ממצאים לתקופה זו הושמטו.',
    reasons: { not_detected: 'לא זוהית בפריים', feet_out_of_frame: 'הרגליים מחוץ לפריים', no_calibration: 'אין כיול מגרש בזמן זה' } as Record<string, string>,
  },
  lookback: 'זה קרה כ-{n} חבטות (לפי צליל) לפני סוף הנקודה.',
  modeBad: 'נקודה שהלכה רע לא מוכיחה שההחלטה הייתה שגויה — כאן מה שאפשר לראות לפני הסוף.',
  modeGood: 'נקודה טובה לא מוכיחה שכל החלטה בה הייתה נכונה — כאן מה שעבד ובאילו תנאים.',
  noFindings: 'לא נמצא בווידאו דפוס מיקום שעומד בסף הראיות. זה לא אומר שהכול היה מושלם — רק שאין מספיק ראיות לטעון משהו.',
  headlineReady: 'ניתוח {n} ממצאים מבוססי וידאו',
  pairUnavailable: 'ניתוח תיאום זוגי לא זמין: {why}',
  whyNoPartner: 'לא נבחר/ה שותף/ה',
  whyCoverage: 'המיקום של שניכם נמדד רק ב-{pct}% מהזמן',
  priorityWhy: 'הופיע ב-{k} מתוך {n} נקודות שניתן היה למדוד בהן',
  contrast: 'באותה החלטה — {note}',
  limitations: {
    ball: 'מעקב כדור לא אומת על הצילום הזה; מסקנות שדורשות מיקום כדור, סוג מכה או תוצאה לא נוצרות.',
    technique: 'טכניקה (אחיזה, נקודת מגע, עבודת רגליים בזמן המכה) דורשת צילום קרוב וחד יותר — לא נותחה.',
    nearBack: 'החלק האחורי של המגרש הקרוב למצלמה (~2.3 מ\' ליד הזכוכית) לא נראה בפריים; מיקום שם אינו נמדד.',
    crop: 'המצלמה/החיתוך זז ב-{pct}% מהזמן; מדידות מגרש מושבתות בקטעים אלה.',
    noCalibration: 'לא ניתן היה לכייל את המגרש בצילום הזה, ולכן אין מדידות מיקום במטרים. צילום רחב ממצלמה קבועה מאחורי המגרש נותן את התוצאה הטובה ביותר.',
    noSubjectPositions: 'בנקודה הזו אין מיקום מגרש מדוד עבורך, ולכן היא לא נותחה.',
  },
};

const en: typeof he = {
  you: 'you',
  partner: 'your partner',
  half: { left: 'left', right: 'right' },
  ballNotTracked: 'The ball position was not reliably tracked, so the shot that preceded this movement is unknown.',
  outcomeUnknown: 'The outcome of the point is not determined from the video.',
  feetOut: 'Part of the time the feet are outside the frame, so the exact position is missing.',
  lowCoverage: 'Court position was measured for only part of the time ({pct}%).',
  staggered: {
    titleMe: 'You went to the net alone',
    titlePartner: 'Your partner went to the net while you stayed back',
    momentAdvanceMe: 'You advanced from ~{from} m to {to} m from the net',
    momentAdvancePartner: 'Your partner advanced from ~{from} m to {to} m from the net',
    momentGap: 'Up to ~{gap} m depth gap between you for ~{dur} s',
    momentClose: 'The gap closed — {who} came back level',
    momentLate: '{who} advanced late',
    interpretation: 'With one player at the net and one back, a diagonal gap opens between you. Balls through the middle or at the net player\'s feet are hard to cover, and the opponents can pick the easy side.',
    alternative: 'The back player may have stayed back on purpose (e.g. expecting a lob) or been pushed back by the previous ball. The ball was not tracked, so this cannot be confirmed.',
    actionBeginner: 'When one of you moves up, call "up" and check that the other follows. If they cannot, stop together at the service line.',
    actionAdvanced: 'Move up on a ball that forces the opponents to hit from low or deep, and time it so you arrive within a second of each other. If your partner is pinned back, hold at the service line instead of closing alone, and play deep to buy time.',
    drill: 'Shadow drill "up-back": the coach calls "up"/"back" and the pair moves together keeping 2–3 m apart. 3 rounds of 2 minutes.',
  },
  sameHalf: {
    title: 'Both of you on the {half} half — the {open} half open',
    moment: 'For ~{dur} s both of you were on the {half} half of the court',
    interpretation: 'With both players on one half, a ball to the open half or its wall is almost impossible to return.',
    alternative: 'One of you may have crossed to intercept a ball (a poach). The ball was not tracked, so whether the cross was justified is unknown — what matters is the cover after it.',
    actionBeginner: 'After crossing into your partner\'s half, get back to yours immediately, or call "switch" so your partner covers the open half.',
    actionAdvanced: 'Agree in advance when to cross (high, slow ball through the middle) and either finish or call "switch" as you cross. Your partner starts moving to the open half before the ball comes back.',
    drill: '"Poach and switch": the coach feeds to the middle, the net player crosses and intercepts, the partner moves to the open half. 10 reps per side.',
  },
  retreatAlone: {
    title: 'Retreated from the net alone',
    titlePartner: 'Your partner retreated from the net alone',
    moment: '{who} moved back from ~{from} m to {to} m from the net in ~{dur} s',
    momentOther: '{who} stayed at ~{d} m from the net',
    interpretation: 'When only one player retreats, the pair is split in depth exactly when the opponents attack.',
    alternative: 'The retreat may have been a response to a lob overhead, with the partner staying to cover the net. The ball was not tracked.',
    actionBeginner: 'When one of you goes back for a lob, both go back together, then come forward together.',
    actionAdvanced: 'Against a lob: the player it passes over goes back and the partner retreats in parallel to a similar depth. If the lob is short enough for a bandeja/víbora, both stay and hold the net.',
    drill: 'Lob drill: the coach lobs, both players retreat together and reply with a lob or a chiquita, then advance together. 8 reps.',
  },
  retreatTogether: {
    title: 'You moved back together',
    moment: 'Both of you retreated from the net within ~{lag} s of each other',
    interpretation: 'You retreated as a pair and kept a shared line — no gap in the middle while defending.',
    conditions: 'This works especially after a good lob from the opponents. To repeat it: whoever sees the lob calls "back", and you move together.',
  },
  syncAdvance: {
    title: 'You advanced to the net together',
    moment: 'Both of you advanced within ~{lag} s of each other (to ~{me} m and ~{pa} m)',
    interpretation: 'A coordinated advance keeps the court covered and lets you control the net.',
    conditions: 'This works when your ball forces the opponents to defend (deep ball, good lob, or a low ball at their feet). To repeat it: advance on such a ball and call "up".',
  },
  netVsDeep: {
    title: 'You took the net while the opponents were back',
    momentOpp: 'Both opponents were in the back zone (6.5 m or more from the net)',
    moment: 'You advanced from ~{from} m to {to} m from the net',
    interpretation: 'With both opponents back, moving to the net takes time away from them and gives you the initiative.',
    alternative: 'If the ball before the advance was short or comfortable for the opponent, the advance may have been early. The ball was not tracked.',
    conditions: 'This works after a ball that forces the opponents to defend from the back (deep, into the glass, or a good lob). To repeat it: advance after such a ball — together with your partner.',
  },
  netPair: {
    title: 'Both of you at the net',
    moment: 'Both of you were in the net zone (within 4.5 m) for ~{dur} s',
    interpretation: 'Controlling the net as a pair is the strongest position in padel: it takes time away from the opponents.',
    conditions: 'To keep it: hold a constant distance between you and be ready for the lob — the player it passes over goes back, the other covers.',
  },
  visibility: {
    note: 'Between {s} and {e} your position was not measured ({reason}); findings for that span were suppressed.',
    reasons: { not_detected: 'you were not detected', feet_out_of_frame: 'feet outside the frame', no_calibration: 'no court calibration at that time' },
  },
  lookback: 'This happened about {n} ball impacts (by sound) before the end of the point.',
  modeBad: 'A point that went badly does not prove the decision was wrong — here is what can be seen before the end.',
  modeGood: 'A good point does not prove every decision in it was right — here is what worked and under which conditions.',
  noFindings: 'No positioning pattern in the video met the evidence threshold. That does not mean everything was perfect — only that there is not enough evidence to claim something.',
  headlineReady: 'Analysis: {n} video-based findings',
  pairUnavailable: 'Pair-coordination analysis unavailable: {why}',
  whyNoPartner: 'no partner selected',
  whyCoverage: 'both positions were measured only {pct}% of the time',
  priorityWhy: 'seen in {k} of {n} points where it could be measured',
  contrast: 'Same decision — {note}',
  limitations: {
    ball: 'Ball tracking was not validated on this footage; conclusions that need ball position, shot type or outcome are not generated.',
    technique: 'Technique (grip, contact point, footwork at contact) needs closer, sharper footage — not analyzed.',
    nearBack: 'The back of the court nearest the camera (~2.3 m by the glass) is outside the frame; positions there are not measured.',
    crop: 'The camera/crop moved {pct}% of the time; court measurements are disabled in those spans.',
    noCalibration: 'The court could not be calibrated on this footage, so there are no position measurements in metres. A wide shot from a fixed camera behind the court works best.',
    noSubjectPositions: 'There are no measured court positions for you in this point, so it was not analyzed.',
  },
};

export const STRINGS = { he, en };
export function S(locale: Locale) { return STRINGS[locale] ?? he; }
export function t(locale: Locale, s: string, v: Vars = {}) { void locale; return fill(s, v); }
export function pick(level: Level, beginner: string, advanced: string) { return level === 'advanced' ? advanced : beginner; }
