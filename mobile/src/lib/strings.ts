// The few strings only the native app needs. Everything else comes from the website's dictionaries
// (web/src/client/strings*.ts, read through `useApp().x`).
import type { Locale } from './app';

const he = {
  reel: {
    editExcerpts: 'עריכת הקטעים',
    closeEdit: 'סגירת העריכה',
    uploadIncomplete: 'ההעלאה לא הושלמה. הסירו את הסרטון והעלו אותו שוב.',
    loadFailed: 'לא הצלחנו לטעון את סרטון התדמית.',
  },
  venue: {
    membersShown: 'מוצגים {n} מתוך {total} חברים',
    openFailed: 'לא הצלחנו לפתוח את הקישור.',
    levelOther: 'רמה אחרת',
    communityMenu: 'תפריט הקהילה',
    membersList: 'חברי הקהילה',
    place: 'מקום',
  },
};
const en: typeof he = {
  reel: {
    editExcerpts: 'Edit the excerpts',
    closeEdit: 'Close editing',
    uploadIncomplete: 'The upload did not finish. Remove the video and upload it again.',
    loadFailed: 'We could not load the highlight reel.',
  },
  venue: {
    membersShown: 'Showing {n} of {total} members',
    openFailed: 'We could not open the link.',
    levelOther: 'Another level',
    communityMenu: 'Community menu',
    membersList: 'Community members',
    place: 'Place',
  },
};
export const LOCAL: Record<Locale, typeof he> = { he, en };
