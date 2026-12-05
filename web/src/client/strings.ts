// Strings for the app shell and the community features. The analysis flow keeps its strings in i18n.ts.
import { useContext } from 'react';
import { I18n } from './i18n';
import { P2 } from './strings.p2';
import { P3 } from './strings.p3';
import { P4 } from './strings.p4';
import { P5 } from './strings.p5';
import { P6 } from './strings.p6';
import { P7 } from './strings.p7';
import { P8 } from './strings.p8';

const he = {
  tabs: { feed: 'פיד', coach: 'המאמן שלי', upload: 'העלאה', market: 'יד שנייה', chat: 'צ׳אט' },
  navLabel: 'ניווט ראשי',
  unread: '{n} הודעות שלא נקראו',
  coach: {
    title: 'המאמן שלי',
    lede: 'העלו סרטון מהמגרש וקבלו דוח: איפה עמדתם, מתי, ומה לנסות בפעם הבאה.',
    upload: 'העלאת סרטון לניתוח',
    historyTitle: 'הניתוחים שלי',
    empty: 'עדיין אין ניתוחים. העלו סרטון של נקודה אחת או יותר, מצולם מאחורי המגרש.',
    filters: { all: 'הכול', active: 'בתהליך', input: 'מחכה לך', done: 'מוכנים' },
    noneInFilter: 'אין ניתוחים במצב הזה.',
    states: {
      uploading: 'ההעלאה לא הושלמה',
      processing: 'בעיבוד',
      analyzing: 'מנתחים',
      identity: 'צריך לבחור שחקן',
      confirm: 'צריך לאשר מתי שוחק',
      complete: 'הדוח מוכן',
      partial: 'ניתוח חלקי',
      empty: 'אין ממצאים',
      failed: 'נכשל',
      cancelled: 'בוטל',
    },
    hints: {
      uploading: 'בחרו שוב את אותו קובץ כדי להמשיך מאותה נקודה.',
      processing: 'אפשר לסגור את האפליקציה. הדוח יחכה כאן.',
      identity: 'סמנו את עצמכם בסרטון כדי לקבל דוח.',
      confirm: 'סמנו מתי שוחקה הנקודה כדי לקבל משוב טקטי.',
      findings: '{n} ממצאים',
      finding1: 'ממצא אחד',
      general: 'דוח כללי על שני הזוגות',
      partialCourt: 'המגרש לא כויל במלואו, ולכן חלק מהמדידות חסרות.',
      partialPoints: 'חלק מהנקודות לא נותחו במלואן.',
      failedRetry: 'אפשר לנסות שוב.',
      failedFinal: 'העיבוד נכשל ואי אפשר לחזור עליו. העלו את הסרטון מחדש.',
    },
  },
};

const en: typeof he = {
  tabs: { feed: 'Feed', coach: 'My coach', upload: 'Upload', market: 'Second hand', chat: 'Chat' },
  navLabel: 'Main navigation',
  unread: '{n} unread messages',
  coach: {
    title: 'My Coach',
    lede: 'Upload a video from the court and get a report: where you stood, when, and what to try next time.',
    upload: 'Upload a video for analysis',
    historyTitle: 'My analyses',
    empty: 'No analyses yet. Upload a video of one point or more, filmed from behind the court.',
    filters: { all: 'All', active: 'In progress', input: 'Waiting for you', done: 'Ready' },
    noneInFilter: 'No analyses in this state.',
    states: {
      uploading: 'Upload not finished',
      processing: 'Processing',
      analyzing: 'Analysing',
      identity: 'Choose a player',
      confirm: 'Confirm when play happened',
      complete: 'Report ready',
      partial: 'Partial analysis',
      empty: 'No findings',
      failed: 'Failed',
      cancelled: 'Cancelled',
    },
    hints: {
      uploading: 'Choose the same file again to continue from where it stopped.',
      processing: 'You can close the app. The report will wait here.',
      identity: 'Mark yourself in the video to get a report.',
      confirm: 'Mark when the point was played to get tactical feedback.',
      findings: '{n} findings',
      finding1: 'One finding',
      general: 'General report on both pairs',
      partialCourt: 'The court was not fully calibrated, so some measurements are missing.',
      partialPoints: 'Some points were not fully analysed.',
      failedRetry: 'You can try again.',
      failedFinal: 'Processing failed and cannot be retried. Upload the video again.',
    },
  },
};

const X = { he: { ...he, ...P2.he, ...P3.he, ...P4.he, ...P5.he, ...P6.he, ...P7.he, ...P8.he }, en: { ...en, ...P2.en, ...P3.en, ...P4.en, ...P5.en, ...P6.en, ...P7.en, ...P8.en } };
export type XStrings = typeof X.he;
/** Both languages, for clients that do not use the web I18n context (the native app). */
export const XDICTS = X;
export const useX = () => X[useContext(I18n).locale];
