// UI strings. Hebrew (RTL) is the launch language; English is complete so adding the switch is a
// product decision, not an engineering task. Use ?lang=en to preview. Layout uses CSS logical
// properties only, so direction follows <html dir>.
import { createContext, useContext } from 'react';

const he = {
  appName: 'MyPadelCoach',
  tagline: 'מאמן הפאדל שלך, מתוך הווידאו',
  newAnalysis: 'ניתוח חדש',
  history: 'הניתוחים שלי',
  emptyHistory: 'עדיין אין ניתוחים. העלו קליפ של נקודה אחת כדי להתחיל.',
  back: 'חזרה',
  loading: 'טוען…',
  retry: 'נסו שוב',
  cancel: 'ביטול',
  delete: 'מחיקה',
  deleteConfirm: 'למחוק את הווידאו וכל הנתונים שנגזרו ממנו? לא ניתן לשחזר.',
  save: 'שמירה',
  continue: 'המשך',
  // upload
  chooseVideo: 'בחירת וידאו',
  chooseHint: 'MP4 או MOV, מהטלפון או ממצלמת המגרש',
  whatIsIt: 'מה מעלים?',
  modes: {
    good: 'מהלך טוב', bad: 'מהלך לא טוב', open: 'ניתוח פתוח', points: 'כמה נקודות', match: 'משחק מלא',
  },
  modeHints: {
    good: 'מה עבד, ואיך לחזור על זה',
    bad: 'מה קרה לפני הסוף, ומה לנסות בפעם הבאה',
    open: 'התצפית החיובית החזקה ביותר והתאמה מעשית אחת',
    points: 'ניתוח לכל נקודה ודפוסים שחוזרים',
    match: 'ציר נקודות, דפוסים, ועד שלוש עדיפויות',
  },
  focusTitle: 'מיקוד (לא חובה)',
  focus: { positioning: 'מיקום', recovery: 'חזרה לעמדה', footwork: 'עבודת רגליים', coordination: 'תיאום זוגי' },
  footworkNote: 'עבודת רגליים דורשת צילום קרוב; בצילום רחב ננתח תנועה ומיקום בלבד.',
  levelTitle: 'רמה',
  levels: { beginner: 'מתחיל/ה', advanced: 'מתקדם/ת' },
  startUpload: 'העלאה וניתוח',
  uploading: 'מעלה…',
  uploadResumed: 'ממשיכים מהמקום שבו ההעלאה נעצרה',
  uploadResumeFound: 'נמצאה העלאה שלא הושלמה לקובץ הזה — נמשיך ממנה.',
  uploadPaused: 'ההעלאה נעצרה. בחרו שוב את אותו קובץ כדי להמשיך מאותה נקודה.',
  privacyNote: 'הווידאו נשמר באופן פרטי, נגיש רק מהמכשיר הזה, ולא משמש לאימון מודלים. אפשר למחוק בכל רגע.',
  errors: {
    type: 'סוג קובץ לא נתמך. העלו MP4 או MOV.',
    size: 'הקובץ גדול מדי (עד 8GB).',
    empty: 'הקובץ ריק.',
    network: 'אין חיבור. בדקו את הרשת ונסו שוב.',
    generic: 'משהו השתבש. נסו שוב.',
    storage: 'גרסת הבטא עדיין לא מחוברת לאחסון וידאו, ולכן אי אפשר להעלות סרטונים כרגע.',
    notFound: 'הניתוח לא נמצא (ייתכן שנמחק, או שנוצר במכשיר אחר).',
  },
  // processing
  stages: {
    queued: 'ממתין בתור', probe: 'בדיקת הקובץ', normalize: 'הכנת הווידאו לניגון', camera: 'בדיקת יציבות המצלמה',
    calibrate: 'כיול המגרש', track: 'זיהוי ומעקב שחקנים', audio: 'זיהוי חבטות לפי צליל', assemble: 'סיכום התצפיות', done: 'הושלם',
  } as Record<string, string>,
  processingTitle: 'מעבדים את הווידאו',
  processingLeave: 'אפשר לסגור את הדף — העיבוד ממשיך בשרת, והתוצאה תחכה כאן.',
  waitingForWorker: 'ממתין לשרת העיבוד…',
  analyzingTitle: 'מנתחים את הנקודות',
  failedTitle: 'העיבוד נכשל',
  cancelledTitle: 'העיבוד בוטל',
  attempt: 'ניסיון {a} מתוך {m}',
  uploadIncomplete: 'ההעלאה לא הושלמה',
  uploadIncompleteHint: 'כדי להמשיך, חזרו ל"ניתוח חדש" ובחרו את אותו קובץ.',
  // identity
  identityTitle: 'מי את/ה בווידאו?',
  identityHint: 'הקישו על עצמכם בתמונה, ואז על השותף/ה. אפשר לעבור לפריים אחר אם לא רואים טוב.',
  pickMe: 'הקישו על עצמכם',
  pickPartner: 'עכשיו הקישו על השותף/ה',
  roles: { me: 'אני', partner: 'שותף/ה', opp1: 'יריב/ה', opp2: 'יריב/ה', none: 'לא משחק/ת' } as Record<string, string>,
  frame: 'פריים',
  prevFrame: 'הקודם',
  nextFrame: 'הבא',
  noPartner: 'המשך בלי שותף/ה',
  confirmIdentity: 'אישור והמשך לניתוח',
  changeIdentity: 'תיקון זיהוי שחקנים',
  sameOwner: 'אותו אדם, המשך המעקב',
  fragmentsHint: 'המעקב נקטע במהלך הווידאו. האם אלה אותם שחקנים?',
  person: 'שחקן {n}',
  seenRange: 'נראה בין {s} ל-{e}',
  identityNeedMe: 'בחרו קודם את עצמכם',
  // report
  reportTitle: 'הדוח שלך',
  findings: 'ממצאים',
  positive: 'עבד טוב',
  adjustment: 'לשיפור',
  watch: 'צפו',
  replay: 'ניגון חוזר',
  slow: 'הילוך איטי',
  overlay: 'סימון שחקנים',
  whatWeSaw: 'מה רואים',
  meaning: 'מה זה אומר',
  otherExplanation: 'הסבר אפשרי אחר',
  tryNext: 'מה לנסות',
  drill: 'תרגיל',
  confidence: { high: 'ביטחון גבוה', medium: 'ביטחון בינוני', low: 'ביטחון נמוך' } as Record<string, string>,
  missing: 'מה חסר כדי לדעת בוודאות',
  limitations: 'מה לא נותח, ולמה',
  priorities: 'העדיפויות שלך',
  strengths: 'מה עובד אצלך',
  patterns: 'דפוסים שחוזרים',
  inPoints: 'ב-{k} מתוך {n} נקודות שנמדדו',
  example: 'דוגמה',
  coverage: 'כמה מהווידאו נותח',
  coverageLine: 'נותחו {a} נקודות, {p} חלקית, {s} דולגו, {f} נכשלו',
  outdated: 'הדוח מתעדכן אחרי התיקון…',
  aiPolished: 'הניסוח לוטש בעזרת AI; העובדות והמספרים מגיעים מהמדידה בלבד.',
  // points
  points: 'נקודות',
  point: 'נקודה {n}',
  editPoints: 'עריכת גבולות נקודות',
  pointStart: 'התחלה',
  pointEnd: 'סוף',
  setToCurrent: 'לפי הנגן',
  addPoint: 'הוספת נקודה',
  removePoint: 'הסרה',
  rerun: 'ניתוח מחדש',
  pointStatus: { pending: 'ממתין', analyzed: 'נותח', partial: 'חלקי', skipped: 'דולג', unconfirmed: 'מחכה לאישור', failed: 'נכשל' } as Record<string, string>,
  proposed: 'הצעה אוטומטית — אפשר לתקן',
  confirmTitle: 'מתי שוחקה הנקודה?',
  confirmBody: 'הקטע סומן אוטומטית לפי קול בלבד, וזה לא מספיק כדי לדעת שהיה משחק (אולי אספו כדור או נחו בין נקודות). צפו בסרטון, סמנו מההגשה ועד סוף הנקודה, ושמרו. רק אז יופק משוב טקטי.',
  confirmCta: 'סימון ואישור הנקודה',
  confirmSave: 'אישור הגבולות וניתוח',
  pointsInvalid: 'נקודות לא יכולות לחפוף, והסוף חייב להיות אחרי ההתחלה.',
  statusLabels: {
    uploading: 'העלאה לא הושלמה', uploaded: 'בתור', processing: 'בעיבוד', needs_identity: 'מחכה לבחירת שחקן',
    analyzing: 'בניתוח', ready: 'מוכן', failed: 'נכשל',
  } as Record<string, string>,
};

const en: typeof he = {
  appName: 'MyPadelCoach',
  tagline: 'Your padel coach, straight from the video',
  newAnalysis: 'New analysis',
  history: 'My analyses',
  emptyHistory: 'No analyses yet. Upload a clip of a single point to get started.',
  back: 'Back',
  loading: 'Loading…',
  retry: 'Try again',
  cancel: 'Cancel',
  delete: 'Delete',
  deleteConfirm: 'Delete this video and everything derived from it? This cannot be undone.',
  save: 'Save',
  continue: 'Continue',
  chooseVideo: 'Choose a video',
  chooseHint: 'MP4 or MOV, from your phone or the court camera',
  whatIsIt: 'What are you uploading?',
  modes: { good: 'A good play', bad: 'A bad play', open: 'Open analysis', points: 'Several points', match: 'Full match' },
  modeHints: {
    good: 'What worked, and how to repeat it',
    bad: 'What happened before the end, and what to try next time',
    open: 'The strongest positive observation and one practical adjustment',
    points: 'Per-point analysis and repeated patterns',
    match: 'Point timeline, patterns, and up to three priorities',
  },
  focusTitle: 'Focus (optional)',
  focus: { positioning: 'Positioning', recovery: 'Recovery', footwork: 'Footwork', coordination: 'Pair coordination' },
  footworkNote: 'Footwork needs close-up footage; on wide footage we analyze movement and position only.',
  levelTitle: 'Level',
  levels: { beginner: 'Beginner', advanced: 'Advanced' },
  startUpload: 'Upload and analyze',
  uploading: 'Uploading…',
  uploadResumed: 'Resuming from where the upload stopped',
  uploadResumeFound: 'Found an unfinished upload of this file — we will resume it.',
  uploadPaused: 'The upload stopped. Choose the same file again to resume from the same point.',
  privacyNote: 'Your video is stored privately, is accessible only from this device, and is not used to train models. You can delete it at any time.',
  errors: {
    type: 'Unsupported file type. Upload MP4 or MOV.',
    size: 'The file is too large (up to 8 GB).',
    empty: 'The file is empty.',
    network: 'No connection. Check your network and try again.',
    generic: 'Something went wrong. Try again.',
    storage: 'This beta is not connected to video storage yet, so videos cannot be uploaded right now.',
    notFound: 'Analysis not found (it may have been deleted, or created on another device).',
  },
  stages: {
    queued: 'Waiting in queue', probe: 'Checking the file', normalize: 'Preparing playback', camera: 'Checking camera stability',
    calibrate: 'Calibrating the court', track: 'Detecting and tracking players', audio: 'Detecting hits by sound', assemble: 'Summarizing observations', done: 'Done',
  },
  processingTitle: 'Processing your video',
  processingLeave: 'You can close this page — processing continues on the server and the result will be waiting here.',
  waitingForWorker: 'Waiting for the processing server…',
  analyzingTitle: 'Analyzing the points',
  failedTitle: 'Processing failed',
  cancelledTitle: 'Processing was cancelled',
  attempt: 'Attempt {a} of {m}',
  uploadIncomplete: 'Upload not finished',
  uploadIncompleteHint: 'To resume, go to "New analysis" and choose the same file.',
  identityTitle: 'Which player are you?',
  identityHint: 'Tap yourself in the picture, then your partner. Switch to another frame if the view is unclear.',
  pickMe: 'Tap yourself',
  pickPartner: 'Now tap your partner',
  roles: { me: 'Me', partner: 'Partner', opp1: 'Opponent', opp2: 'Opponent', none: 'Not playing' },
  frame: 'Frame',
  prevFrame: 'Previous',
  nextFrame: 'Next',
  noPartner: 'Continue without a partner',
  confirmIdentity: 'Confirm and analyze',
  changeIdentity: 'Fix player identity',
  sameOwner: 'Same person, tracking continued',
  fragmentsHint: 'Tracking was interrupted during the video. Are these the same players?',
  person: 'Player {n}',
  seenRange: 'Visible from {s} to {e}',
  identityNeedMe: 'Choose yourself first',
  reportTitle: 'Your report',
  findings: 'Findings',
  positive: 'Worked well',
  adjustment: 'To improve',
  watch: 'Watch',
  replay: 'Replay',
  slow: 'Slow motion',
  overlay: 'Player markers',
  whatWeSaw: 'What we saw',
  meaning: 'What it means',
  otherExplanation: 'Another possible explanation',
  tryNext: 'What to try',
  drill: 'Drill',
  confidence: { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' },
  missing: 'What is missing to be sure',
  limitations: 'What was not analyzed, and why',
  priorities: 'Your priorities',
  strengths: 'What works for you',
  patterns: 'Repeated patterns',
  inPoints: 'In {k} of {n} measured points',
  example: 'Example',
  coverage: 'How much of the video was analyzed',
  coverageLine: '{a} points analyzed, {p} partial, {s} skipped, {f} failed',
  outdated: 'The report is updating after your correction…',
  aiPolished: 'Wording polished with AI; facts and numbers come only from measurement.',
  points: 'Points',
  point: 'Point {n}',
  editPoints: 'Edit point boundaries',
  pointStart: 'Start',
  pointEnd: 'End',
  setToCurrent: 'From player',
  addPoint: 'Add point',
  removePoint: 'Remove',
  rerun: 'Re-analyze',
  pointStatus: { pending: 'Pending', analyzed: 'Analyzed', partial: 'Partial', skipped: 'Skipped', unconfirmed: 'Awaiting confirmation', failed: 'Failed' },
  proposed: 'Automatic proposal — you can correct it',
  confirmTitle: 'When was the point played?',
  confirmBody: 'This interval was marked automatically from sound alone, which is not enough to know a point was being played (someone may have been collecting a ball or resting between points). Watch the video, mark from the serve to the end of the point, and save. Tactical feedback is produced only then.',
  confirmCta: 'Mark and confirm the point',
  confirmSave: 'Confirm boundaries and analyze',
  pointsInvalid: 'Points cannot overlap, and the end must be after the start.',
  statusLabels: {
    uploading: 'Upload not finished', uploaded: 'Queued', processing: 'Processing', needs_identity: 'Waiting for player selection',
    analyzing: 'Analyzing', ready: 'Ready', failed: 'Failed',
  },
};

export type Locale = 'he' | 'en';
export type Strings = typeof he;
export const DICTS: Record<Locale, Strings> = { he, en };
export const DIR: Record<Locale, 'rtl' | 'ltr'> = { he: 'rtl', en: 'ltr' };

export function detectLocale(): Locale {
  const q = new URLSearchParams(location.search).get('lang');
  if (q === 'en' || q === 'he') {
    try { localStorage.setItem('mpc.lang', q); } catch { /* ignore */ }
    return q;
  }
  try {
    const s = localStorage.getItem('mpc.lang');
    if (s === 'en' || s === 'he') return s;
  } catch { /* ignore */ }
  return 'he';
}

export function applyLocale(l: Locale) {
  document.documentElement.lang = l;
  document.documentElement.dir = DIR[l];
}

export const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));

export function clock(t: number): string {
  const s = Math.max(0, Math.floor(t));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export const I18n = createContext<{ t: Strings; locale: Locale }>({ t: he, locale: 'he' });
export const useT = () => useContext(I18n).t;
