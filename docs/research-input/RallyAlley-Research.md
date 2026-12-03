# RallyAlley | מחקר על ניתוח סרטוני פאדל ממצלמות מגרש

## מסקנה והיקף

האפיון שהכי מתאים למוצר הוא **ניתוח אוטומטי של המגרש הראשי לאורך כל הקובץ**, עם בחירה אופציונלית של עצמי והשותף לקבלת דוח אישי. הפעולה הראשונה היא לאמוד מה באמת נראה, השנייה לזהות מי משחק ומתי, והשלישית לתת משוב מבוסס וידאו. שיפור נוסח המשוב באמצעות Gemini לא פותר שגיאה בשייכות שחקן למגרש או בחלוקת הקליפ.

המחקר כלל קריאת מקורות ראשוניים, בדיקת גרסת GitHub הציבורית `b7bf894` וסקירה מקומית של פריימים מארבעה סרטונים שסיפק המשתמש, בדגימה של כשתי שניות, לצד מטא־דאטה של הקבצים. בסרטוני ההדרכה המקוונים נבדקו עמודי המקור, תיאורים ופרקים כשזמינים. לצפייה הזאת אין תיוג פריים-אחר-פריים של שיעורי הרשת. לא הורץ מודל חדש ולא נבדקה התאמה בין ה־commit שזמין ב־GitHub לגרסה הפעילה בשרת. קבצים פרטיים לא נשלחו לספק חיצוני.

## 1. אבחון בקוד

| רכיב | ממצא בגרסה שבדקתי | תוצאה מעשית |
|---|---|---|
| [IdentityPicker.tsx](https://github.com/Naorl98/MyPadelCoach/blob/b7bf894642f36ff9c60fc7975cab35a76fbea6fa/web/src/client/components/IdentityPicker.tsx) | בורר התצוגה מסנן לפי משך של לפחות 2 שניות וממיין לפי `on_court_frac`. בדיקת 0.5 מופיעה בחלק מענפי ההצעה האוטומטית, אך אינה מסנן סופי של הבורר. | מסלול ארוך מחוץ למגרש יכול להופיע אפילו אם דורג נמוך. |
| [pipeline.py](https://github.com/Naorl98/MyPadelCoach/blob/b7bf894642f36ff9c60fc7975cab35a76fbea6fa/media-service/padelcv/pipeline.py) | כל המסלולים שנאספו נמסרים ל־`motion_energy`. נקודת הרגליים מוערכת באמצעות אמצע תחתית התיבה, ושדה ה״בתוך״ משתמש בהיטל רצפה עם שוליים. | תנועה של אנשים זרים יכולה להשפיע גם על חלוקת הזמן. תחתית תיבה קטועה, צל או השתקפות יכולים להטות את שיוך המסלול. |
| [segment.py](https://github.com/Naorl98/MyPadelCoach/blob/b7bf894642f36ff9c60fc7975cab35a76fbea6fa/media-service/padelcv/segment.py) | אשכולות אודיו עם פער מקסימלי 3.5 שניות, לפחות 3 אימפולסים, הרחבה של 1.5 שניות לפני ו־2 אחרי, ומיזוג חלונות במרווח קטן מ־2 שניות לאחר ההרחבה. בהיעדר הצעה, כל קליפ עד 90 שניות מוצע כחלון יחיד. | פעימות ממגרש צמוד ופרקי ההרחבה עלולים לגשר על הפסקות. כאשר הסיגנל חלש, הנגן מציג חלון ארוך שהמשתמש צריך לתקן. |
| [jobs.ts](https://github.com/Naorl98/MyPadelCoach/blob/b7bf894642f36ff9c60fc7975cab35a76fbea6fa/web/src/worker/jobs.ts), [engine.ts](https://github.com/Naorl98/MyPadelCoach/blob/b7bf894642f36ff9c60fc7975cab35a76fbea6fa/web/src/shared/coach/engine.ts) | ה־Worker דורש אישור משתמש או ראיה corroborated תחת דגל ההפעלה. המנוע מדלג על נקודה שאינה מאושרת. | הגנה מוצדקת מפני משוב שגוי, אך גם עם זיהוי שחקנים מוצלח המסלול נעצר לפני דוח טקטי. |
| [calibration.py](https://github.com/Naorl98/MyPadelCoach/blob/b7bf894642f36ff9c60fc7975cab35a76fbea6fa/media-service/padelcv/calibration.py) | יש צינור כיול מבוסס קווים, צבע משטח ובליול עבור צילום מאחורי המגרש, וכן כיול ידני. | כדאי להעריך בנפרד זיהוי מגרש, כיול מטרי וכיסוי השחקנים, כדי שכשל באחד לא ישבית כל מסקנה. |

## 2. מה נראה בסרטוני המשתמש

| קובץ | עובדות מהבדיקה המקומית | מבחן מוצע |
|---|---|---|
| `8184336_original` | 31.40 שניות, ‎910×512, 30 FPS ואודיו. מגרש אדום, מבט גבוה מאחור עם פרספקטיבה אלכסונית. רואים מגרש נוסף דרך הדופן השמאלית; שחקן קרוב יוצא מתחת לפריים. ההתנהגות בין החילופים משתנה, וכדור קטן קשה לאמת בדגימה המרווחת. | לבדוק שיוך למגרש גם כאשר צבעי שני המשטחים דומים, ולבדוק ברזולוציית זמן צפופה את החילופים הקצרים סביב תחילת הקליפ וסביב 19–24 שניות. |
| `8088277_original(1)` | 31.07 שניות, ‎910×512, 30 FPS ואודיו. מגרש כחול, מעבר ומגרש סמוך מימין. נראים שחקן שמתקדם לכדור, מתכופף וחוזר, ופעילות קצרה בהמשך. | רגרסיה לאיסוף כדור. לפי תיוג הפרויקט הקודם יש חילוף קצר סביב 19.4–23; להתייחס לזה כהשערת התחלה, לבצע תיוג חדש צפוף לפני מדידת דיוק. |
| `8088267_ai(1)` | 31.02 שניות, ‎512×682, כמעט 30 FPS ואודיו. רוחב המגרש והאנשים הנראים משתנים עם החיתוך; רואים בתמונות שנדגמו גם מספר כדורים צהובים, כולל אחד ביד. | לבדוק הפרדה בין תנועת חיתוך, כדורים נייחים וכדור פעיל. לבדוק מחדש את הממצא הקודם סביב 20–22 שניות מול רצף מלא. |
| `8088277_ai` | 31.00 שניות, ‎512×682, 30 FPS ואודיו. רואים שהמסגור זז לצד המגרש ומבליט לעיתים את האזור שמעבר לדופן. | לבדוק שהמערכת לא מחליפה מגרש כשהחיתוך זז, ושומרת על עקביות בזמן בין הדוח לנגן. התאמת האודיו למקור כ־0.999 בהיסט אפס. אותו חלון צילום לצורך הערכה; עדיין צריך לבדוק התאמה בין פריימים לאחר החיתוך. |

בדיקת התאמת אודיו מקומית על ששת הקבצים זיהתה שלושה חלונות צילום שונים. שתי גרסאות המקור של 8088277 ושתי הגרסאות של 8088267 תואמות כמעט במלואן בתוך כל זוג. שלושה חלונות שונים אינם הוכחה לשלושה מפגשים או מגרשים שונים. השיטה והתוצאות המלאות בנספח.

דגימת פריימים כל שתי שניות יעילה לאפיון המצלמה, לזיהוי השחקנים ולתצפית על הפסקות. היא גסה מדי לתיוג מגע כדור או מועד תחילת נקודה בדיוק של עשיריות שנייה. בייצור תייג חלונות קצרים סביב האירועים לפי חותמות הזמן המקוריות, והשתמש בטווח אי־ודאות כאשר הכדור נעלם.

## 3. מגרש, חוקה, וטקסונומיית הגשות

המקור הקובע הוא [מסמכי FIP](https://www.padelfip.com/documents/) ו[חוקת הפאדל](https://www.padelfip.com/wp-content/uploads/2025/12/FIP_Rules-of-Padel.pdf), עמודי המגרש וסעיפים 6–16. מגרש זוגות הוא 10×20 מ׳ בפנים. הרשת חוצה את המגרש לשני חצאים; קווי ההגשה במרחק 6.95 מ׳ מהרשת; קווי האמצע מחלקים את שטחי ההגשה. בחר מערכת צירים קבועה ובה הרשת ב־y=10 וקווי ההגשה ב־y=3.05 וב־y=16.95. השתמש בקווים שעל הרצפה להתאמת היטל, ובזכוכית, בגדר ובפתחים כראיות מבניות. שפת רשת עליונה אינה קו על הרצפה.

| שאלה שהמאמן רוצה לענות עליה | מה דורש החישוב |
|---|---|
| האם נראה ניסיון הגשה? | רוטינה של שחקן מאחורי קו ההגשה, הקפצה, מגע ותנועה של המקבל. כשהכדור או הרגליים מוסתרים, אפשר להציג „הגשה אפשרית”. |
| האם ההגשה חוקית? | סדר הקפצה ומגע, מיקום ביחס לקווים, גובה מגע ביחס למותן, רגל על הקרקע, ונחיתה באלכסון בתוך תיבת היעד. כל תנאי נבדק לפי סעיף 6. חלק מהם אינם ניתנים לאימות בצילום רחב. |
| לאן היא נשלחה? | Bounce נמדד ביחס לתיבת הקבלה. הפרד יעד סמוך לזכוכית/לקו האמצע מ״לגוף״, שמצריך גם לדעת איפה המקבל והמסלול ביחס אליו. הפרד בין יעד נצפה וכוונת המגיש. |
| שטוחה, סלייס או סיבוב אחר? | למד את הנושא ממאמנים. רוטציית הכדור אינה נצפית באופן אמין בקליפים כאלה; מסלול הנפת המחבט יכול לתמוך בזיהוי אם המצלמה קרובה. סמן Unknown כשאין ראיה. |
| ראשונה, שנייה או let? | צריך רצף מלא והקשר לפני ההגשה. אל תניח שקטע שמתחיל בהגשה מציג בהכרח הגשה ראשונה. Return דורש קפיצה לפני החזרה; פגיעת גדר אחרי הקפצה בהגשה נבחנת לפי כללי ההגשה, בנפרד ממגע גדר במהלך חילוף רגיל. |
| מה קרה אחרי ההגשה? | עקוב אחרי המגיש, השותף והמקבל בזמן ההחזרה. האם שני בני הזוג התקדמו, מי נשאר מאחור, והאם ההחזרה שללה עלייה בטוחה. ניתן למדוד גם כשהספין בלתי ידוע. תעד בנפרד עמידה אוסטרלית לעומת סידור רגיל. |

נקודה, ניסיון הגשה וחילוף הם סוגים שונים של ישות. לפי FIP כדור במשחק אחרי הגשה חוקית ועד הכרעה או עצירה. בחילוף יש משמעות לסדר מגע קרקע/קיר/גדר ולמספר ההקפצות; בהגשה חלים כללים נפרדים. שחקן שכבר זוהה עשוי לצאת לרגע מחוץ למגרש בתנאים שבהם משחק מחוץ למגרש מותר. אין להסב לו את הזהות לשחקן ממגרש אחר. אם הסרטון נחתך לפני הסוף או אחרי ההתחלה, שמור את החלק הנראה וסמן גבול חתוך. הימנע מהכרעה מי ניצח, האם הייתה עבירה או מה היה הניקוד בלי ראיה מספקת.

## 4. ספריית אימון ורמות ראיה

| מקורות וידאו ראשוניים | מה ללמוד | איך לשלב בבדיקות |
|---|---|---|
| [Otro Nivel: הגשה](https://www.youtube.com/watch?v=O0UguzM5sA4), [EverythingPadel: יסודות הגשה](https://www.youtube.com/watch?v=tTKIF6BJ_Ms) | תנועה בהגשה, סלייס, מיקום לכיוון הזכוכית/מרכז/גוף. | לתייג בנפרד מגע, נחיתה, יעד, וסוג חבטה. לאמת אילו מהמאפיינים נשארים זמינים בצילום מגרש מרוחק. |
| [The Padel School: מה עושים אחרי הגשה](https://www.youtube.com/watch?v=R96NGzHJThs) | קישור בין ההגשה, תנועת המגיש והשותף והתגובה בהחזרה. | תזמון יחסי של זוג, עם דוגמה שבה ההחזרה חזקה ומצדיקה עצירה. |
| [Hello Padel: איך להגיע לרשת](https://www.youtube.com/watch?v=BvVZVaGsAsw), [The Padel School: חזרה לרשת אחרי לוב](https://www.youtube.com/watch?v=LSRSZrlZJY0) | לוב וצ׳יקיטה ככלי מעבר, ותגובה ללוב של היריב. | לזהות היכן היריב פוגש את הכדור לפני המלצה להתקדם. לכסות גם מקרה שבו נכון לשמור עמדה או לסגת. |
| [The Padel School: בנדחה](https://thepadelschool.com/resources/padel-tips/bandeja-secrets) | חבטה עילית בתגובה ללוב ושמירה על עמדה. | עיצוב תווית ״חבטה עילית״ כשהבחנה בין בנדחה, ויבורה וסמאש אינה נתמכת. |
| [Premier Padel: שידורים וקליפים רשמיים](https://premierpadel.com/en/wheretowatch) | צפייה בנקודות מקצועניות ובמעברים טקטיים. | להשתמש ללימוד דוגמאות. קליפ היילייטס ערוך אינו מדגם אמין של הפסקות, מגרשים צמודים ואיסוף כדורים. |

סדר לתיעוד חבטה: מגע נצפה → משפחה רחבה (חבטה אחרי הקפצה / וולי / עילית) → סוג ספציפי אם נראה → מיקום והתאוששות. הוסף מחקר מדוגמאות על פוראהנד/בקהאנד, הגנה מזכוכית צד ואחורית, שני קירות, לוב, צ׳יקיטה, וולי, דרופ, בנדחה, ויבורה וסמאש. לכל אחד תייג מה מוכח, מה משוער ומה נשאר לא ידוע. תובנת תנועה זוגית יכולה לעמוד בפני עצמה כשהכדור מוסתר זמנית; הסבר כגון ״היריב ניצל את הרווח״ מצריך ראיה על הנתיב והתוצאה.

## 5. מקורות מדעיים והעברה למקרה שלנו

- [Decorte et al., CVPR Workshops 2024](https://openaccess.thecvf.com/content/CVPR2024W/CVsports/html/Decorte_Multi-Modal_Hit_Detection_and_Positional_Analysis_in_Padel_Competitions_CVPRW_2024_paper.html): מדווח F1 של כ־92% לזיהוי חבטות עם פרוטוקול התאמה המתואר במאמר, על 99 ראלים ב־11 טורנירים ו־2,377 חבטות מתויגות. זהו זיהוי אירועי חבטה על חומר שכבר אורגן סביב ראלים. אין להשתמש בציון כאומדן לדיוק חלוקת הקליפים שלנו. אודיו מתאים להציע חלון בדיקה צפוף; ההכרעה אם מקורו במגרש הפעיל דורשת ראיות נוספות.
- [PadelTracker100](https://doi.org/10.1016/j.dib.2026.112546): כמעט 100 אלף פריימים משני משחקי WPT, עם מיקומי שחקנים, מסלולי כדור, תנוחה ואירועי חבטה. מתאים לבדיקת היתכנות ולעבודה על תתי-משימות. שני משחקים מזווית מקור אחת אינם מבחן כללי לצילומי חובבים, חיתוך אנכי או זליגת שחקנים דרך זכוכית. פצל לפי משחק/מצלמה, ובדוק רישיון ארכיון, משקלים והרשאות שימוש במדיה בנפרד.
- [TVCalib](https://openaccess.thecvf.com/content/WACV2023/papers/Theiner_TVCalib_Camera_Calibration_for_Sports_Field_Registration_in_Soccer_WACV_2023_paper.pdf), [A Universal Protocol to Benchmark Camera Calibration for Sports](https://openaccess.thecvf.com/content/CVPR2024W/CVsports/papers/Magera_A_Universal_Protocol_to_Benchmark_Camera_Calibration_for_Sports_CVPRW_2024_paper.pdf): מסגרות להערכת התאמה לפי סימוני מגרש ולבדיקה מחוץ לנקודות ששימשו להתאמה. המקורות מבוססי כדורגל או ענפים אחרים; יש לתקף על פאדל. מדוד שגיאה על סימונים מוחזקים בצד, ובדוק שגיאה באזור שבו רגלי השחקנים נמדדות, לא רק בחלק הקרוב והמואר.
- [PUSHIT](https://pushitreplays.com/padel/): הספק מתאר חלון לפני ואחרי לחיצה, אורך שניתן לכוונון וחיתוך אנכי. ההגדרה של המגרש של המשתמש נמסרה כחלון של כ־30 שניות אחורה. בלי מטא־דאטה מתאים, אין לזהות קצה קובץ כזמן סיום הנקודה, או להניח שההגשה בתחילת החלון.

## 6. ארכיטקטורה מומלצת ומדרג עבודה

| שלב | חלופה ראשונה לבדיקה | חלופה כשאין מספיק דיוק |
|---|---|---|
| מצלמה ומגרש | איתור קווי רצפה, רשת ודפנות מכמה פריימים; תבנית גאומטרית עם התאמה חסינה וראיות מוחזקות בצד. | מסכת מגרש/דפנות שנלמדה מנתונים מקומיים; כיול נפרד למקטע. לעולם לא להסיק מרחקים מטריים כשהפתרון אינו יציב. |
| שיוך שחקן למגרש | סיווג Track-level: מיקום רגליים או קרסול, ראיה לעמידה מעבר לדופן, עקביות, תנועה וקנה מידה מקומי. סינון לפני הבורר ולפני כל חישוב זמן. | גלאי ייעודי למסכות מגרש או תנוחה, ומיזוג מבוקר של שברי מסלולים. שמור Unknown כשהראיה חסרה. |
| חילוקים בזמן | מצב תנועה ומגע לאורך זמן מרובה איתותים: preparation, exchange, reset, unknown. חישוב של המגרש הראשי בלבד. אפשרות לשחק מתחילת הקליפ. | מודל חלונות זמן מקומי, אחרי תיוג מגוון; השוואה עם ובלי כדור או אודיו על אותו סט. |
| זיהוי כדור | חיפוש צפוף בחלונות סביב פעילות אפשרית. תנועה עקבית קדימה בזמן, תמיכה בתזמון מגע וסינון כדורים נייחים. | מודל כדור ייעודי והשוואה על קרופ אנכי, רזולוציה נמוכה וזכוכית. הערך כל שלב בפני עצמו, כולל המחיר בזמן עיבוד. |
| דוח | דוח תיאורי אוטומטי לכל קליפ, עם קטעי ראיה, כיסוי ואי־ודאות. משוב טקטי רק בתוך חילוף שנתמך. | בחירה ידנית כאפשרות לפתוח יכולת נוספת, בלי לעצור את הדוח. |

### חוזה נתונים מוצע

- CourtSegment: חלון זמן, מקור הפריימים, סוג שינוי מצלמה, מסכת מגרש, ביטחון בזיהוי והערכה מטרית נפרדת.
- Track: מזהה זמני לסרטון, שייכות למגרש, כיסוי נראה, צד, מדידות, מקטעים לא ידועים ועדות לשיוך. אל תשתמש בזיהוי פנים.
- Interval: גבול נראה, גבול משוער, התחלה או סוף חתוכים, מצב משחק, מקורות ראיה וסיבת אי־ודאות. חלון צפייה עם שוליים נשמר בנפרד מגבולות החילוף.
- Finding: נקודת מבט, זהויות, חלון, עדויות, סוג מדידה, פרשנות והמלצה. צרף מזהי גרסאות לסרטון, מסלולים והגדרות בחירת שחקן.
- Report: כיסוי, מצב כל שלב ושינויים מתועדים. חישוב חוזר בעקבות בחירת שחקן משתמש באותן תוצאות הווידאו ושומר חותמות זמן. אל תציג דוח קודם בזמן החלפת POV.

## 7. ניסויים ובדיקות קבלה

1. **השוואת בסיס.** על אותו חומר, רוץ בגרסה הקיימת, בגרסה שמבודדת מגרש בלבד, בגרסה עם חלוקה חזותית, ועם תוספת אודיו או כדור בנפרד. כך נדע מה פותר כל כשל.
2. **איסוף והפרדה.** להתחלה מעשית הצעה ל־40–60 חלונות ממספר מפגשים ומגרשים, עם איזון בין ראלי, הפסקה, מגרש צמוד פעיל, חיתוך וקצוות. המספר הוא יעד עבודה. הפרד אימון, כיוונון ובדיקה לפי מפגש ומצלמה. חלונות מאותו משחק וקבצי original/AI תואמים אינם קבוצות עצמאיות.
3. **תיוג.** דגום בצפיפות סביב מגעים וקצוות. סמן גבולות בטווח אי־ודאות אם אין תצפית טובה. בצע ביקורת שנייה בחלק מהמקרים ושמור חילוקי דעות. קליפים מקצועיים ולימודיים הם קבוצות נפרדות.
4. **מדדים.** זיהוי המגרש הנכון, זרים בבורר לקליפ, recall של שחקנים נראים, החלפות זהות; דיוק ומיצוי של חילופים, שגיאת התחלה/סוף, פיצול ומיזוג, זמן טקטי מחוץ למשחק; שיעור ממצאים נכונים ושימושיים בביקורת אנושית. פרסם מכנים לפי תנאי צילום ונתוני זמני עיבוד, זיכרון וכמות פעולות משתמש.
5. **פרוטוקול זמני מוצע.** דווח התאמה לפי IoU לפחות 0.5 וגם סבילות קצוות של 0.5/1 שנייה. סמן גבולות חתוכים בנפרד. השתמש בהתאמת אחד-לאחד כדי שמיזוג שני חילופים לא יזכה פעמיים. חלק מקרים שבהם האדם אינו יכול לקבוע גבול לקטגוריה נפרדת. הספים הם נקודת התחלה, לא נתון מחקרי.
6. **שערים לבטא.** אפס זרים בבורר במקרי הרגרסיה המסומנים; אפס עצות בזמן איסוף כדור/יציאה במקרי הרגרסיה; קליפ עם שני חילופים מקבל שני חלונות שימושיים; דוח לפחות אחד עם ממצא נכון ואוטומטי בקליפ שלא שימש לכיוונון; כל דוח מציג כיסוי וכשל חלקי; מסלול ברירת מחדל דורש העלאה בלבד, ושתי בחירות עבור התאמה אישית. שמור תקופת shadow review לפני הפעלת משוב אוטומטי לקהל רחב.
7. **הוכחה באתר.** אמת מקליפ אמיתי ומאושר: העלאה, עיבוד גם אחרי סגירת הטאב, בורר ארבעה שחקנים כשארבעתם נראים, החלפה בין ארבע נקודות המבט בלי עיבוד מחדש, קפיצה לחותמת זמן, ודוח שמיש גם כשחלק מהקליפ בלתי מדיד. הצלחת דוח ריק אינה בדיקה חיובית.

## 8. פרומפט המשך להדבקה ב־Claude Code

> Work in the existing MyPadelCoach repository and use RallyAlley as the product name. Read this research memo and independently verify the cited FIP rules, coaching videos and research. For videos you can actually inspect, produce an evidence table with timestamp, action, context and limits. For sources available only as text or chapters, label that access. Find additional serve, wall-play and doubles-position examples. Keep a rights and provenance register.
>
> Audit HEAD, working-tree changes and the deployed revision separately. Reproduce the picker and segmentation failures with the local sample-videos directory. Begin with IdentityPicker.tsx, pipeline.py, segment.py, jobs.ts and the coaching engine. Trace all candidate consumers. Verify whether the checked-in fallback still proposes a whole short clip and whether non-target tracks still enter motion features. Benchmark the unchanged system first.
>
> Build the automatic path in stages. First isolate the main court and apply evidence-based track membership both to the picker and the segmentation inputs. Support partial courts without requiring the near baseline. Keep visible court membership separate from metric camera calibration. Allow fewer than four visible identities, preserve uncertainty and never fill a vacancy with a neighbor.
>
> Next segment the entire uploaded timeline. Treat a 30-second court replay as a rolling recording, potentially with multiple exchanges, clipped edges, pauses, pickups and button walks. Rebuild moving crops only when verified; keep source times. Audio proposes events, while visual evidence from the target court establishes play. Compare to the current heuristic. Do not turn the current AUTO_CONFIRM_POINTS switch on globally. Return useful supported description automatically and gate tactical recommendations per interval and per finding. Make manual correction optional. A general report needs no player selection; a personal report only requires choosing self and partner.
>
> Implement and validate before expanding shot taxonomy. Store source observations and time ranges before AI wording. Verify the chosen player, partner, evidence and overlay. Enforce separate claim thresholds for movement, measured distance, serve placement, shot family, exact shot type, legality and outcome. No video, frames or audio may go to Gemini. Reuse the existing model as an optional text editor only.
>
> Follow the evaluation protocol above. Provide results for neighboring-court exclusion, entire-clip analysis, two separate rallies, absence of tactical feedback on non-play, four viewpoints, clipping, and the normal live user flow with no mandatory corrections. Preserve the failed cases. If the data is insufficient to validate independent positives, finish the measurable work and state the exact missing test footage.
>
> Run and record the relevant web and media suites. Commit the verified changes and deploy only validated behavior to the existing Workers Free app. Keep uploads out of Git, do not provision AWS, and preserve production data. Deliver exact revisions, time per stage, example findings with verified timestamps, failures, and remaining verification gaps.


## נספח טכני באנגלית — מקורות, מתודולוגיה ומדידות

### Direct inspection of the supplied files

Probe and inspect the media itself before selecting a model. I ran FFprobe and visually inspected four contact sheets sampled every three seconds at reduced width. I also decoded all six audio tracks to mono at 8 kHz, applied a third-order Butterworth high-pass at 250 Hz, and compared normalized FFT cross-correlation peaks within ±5 seconds. The measurements below are descriptive checks, not manual strike or boundary labels. In particular, a modified crop retains matched audio without necessarily retaining every source video frame.

| Input family | Direct observations | What the asset can test |
|---|---|---|
| 8088277_original and (1) | 910×512, 30 fps, 31.0667 s, audio present. Pairwise audio match ~1.000 at zero lag even though file hashes differ. A player advances, bends to pick up a ball and returns. The long painted near line is where the center service marking ends, not the rear enclosure beneath the camera. | A near boundary clipped out of frame must not veto an otherwise supportable court fit. A pickup and a walk must not become tactical “moving to the net”. |
| 8088277_ai | 512×682, 30 fps, 31 s, audio present. Audio match ~0.999 with 8088277_original at zero lag. The crop shifts toward the right enclosure, and the next red court occupies a prominent part of the crop in some frames. | Same underlying recording as the original. Court identity should remain stable when the crop composition changes, and player IDs outside this court must stay out of the picker. A vertical export has a 512:682 ratio here despite the vendor advertising 9:16 as a supported output. |
| 8088267_ai and (1) | 512×682, ~29.98 fps, 31.02 s, audio present. Audio match ~1.000 at zero lag. The crop visibly follows/reframes the blue court. The back of the near side goes off screen in some frames. | Check per-frame visibility and no inference at crop-hidden player positions. Historical 20–22 s observation needs dense verification before using as truth. |
| 8184336_original | 910×512, 30 fps, 31.4 s, audio present. Red court with large shadows and an adjacent enclosure visible to the left. Near baseline falls below the frame. Some views have sparse overlap between near and far players' reliable detections. | Far and near foot localization are different reliability slices. Select target court first, separate shadow duplicates and neighbor tracks, preserve interruptions between potential play. |

Cross-family audio maxima were around 0.020–0.029 over the tested lag window. Accordingly the six files represent three distinct recording windows for evaluation purposes, and there is no basis to claim three independent clubs, matches or sessions from that alone. Group by physical recording and venue/camera when creating splits. Three-second frame sampling cannot identify contact times, exact point boundaries or score.

### Capture workflow and vendor behavior

The user's reported experience is a post-point button that saves about the prior 30 seconds, possibly including time spent walking to the button inside the saved window. Model this as an unknown rolling window around an event. PUSHIT describes configurable pre/post durations and a SmartCrop reframing feature; their advertised example need not match the user's club. A public vendor article does not establish that a hardware-press timestamp, full-match context or original crop coordinates are embedded in an uploaded MP4. No integration with the vendor is needed for clip analysis. [PUSHIT for padel](https://pushitreplays.com/padel/).

- At 30 fps, a 30-second window contains ~900 frames, but repeated/timestamp-discontinuous frames or audio drift may occur. Use presentation timestamps, decode streams independently, preserve original seek times, and report observed codec timing. Frame numbers are indexes into a sampled sequence, not a clock.
- Do not cut the clip into 30-second “points”. Separate dead ball, ball collection, serve routine, possible serve attempt, playable exchange, uncertain transition and clipped beginning/ending. Allow a return without visible serve at the first frame.
- Pauses before and after the important play are valuable negatives. Highlight the last reliable exchange as a convenience only if the full clip-index contains all eligible exchanges. Avoid amplifying unrelated neighboring audio.
- Use static floor/enclosure features to tell horizontal viewport movement over a fixed camera from true camera movement. Exclude overlay logos and people from alignment features. Check drift on held-out markings; compose transformations back to the clicked source time; track per-frame visibility. A stitched visualization must not imply that people or balls were observed off the actual frame.

### Primary rule and coaching sources

The FIP court is 10 m wide and 20 m long internally, with service lines 6.95 m from the net. Center service markings divide the court area between the net and these lines. Design calibration landmarks on the floor using net-plane floor intersections, painted service lines, the center-service T intersections and side-wall floor boundaries. The top net tape, wall framing, wall shadows and painted marks in another court do not lie on the target floor. [FIP Rules PDF](https://www.padelfip.com/wp-content/uploads/2025/12/FIP_Rules-of-Padel.pdf), court dimensions and Rules 6–16.

A legal serve involves a bounce then contact at or below waist with at least one foot grounded, and a diagonal bounce inside the receiving service box. Service boxes are bounded by lines that count as in. The returner waits for the first bounce. A serve bouncing in the valid box then touching the metal fence before the second bounce is a fault, while contact with glass after a valid bounce does not by itself make it a fault. Net/post first contact can lead to a let subject to the particular conditions. Do not conflate these serve rules with the rest of the exchange. During a rally, a ball that legally bounced on the opposing floor can remain playable after contacting the enclosure and before the second bounce. A ball directly hitting opposing glass/fence before the required floor contact is different. Let/replay, authorized out-of-court play, direct contact with a person, or contest-specific scoring are separate branches. A highlight clip usually cannot establish first versus second serve, scoring method, the score, or rule exceptions requiring context. [FIP Rules](https://www.padelfip.com/wp-content/uploads/2025/12/FIP_Rules-of-Padel.pdf).

Coaching content consulted through the coaches’ public teaching descriptions, linked teaching pages and published chapter markers. Online clips were not frame-played or downloaded during this reading pass. Use these chapters as navigation, not ground-truth timestamps for uploaded benchmarks. Direct frame inspection for the supplied RallyAlley footage is described separately above.

| Primary teaching source | What it supports | How to turn it into a video label |
|---|---|---|
| [Otro Nivel's serve guide](https://www.youtube.com/watch?v=O0UguzM5sA4) | Slice mechanics and distinct serve placements toward glass, body or middle | Make contact style, first observed bounce, intended target and returner's position separate. Only emit glass contact if seen. T requires map orientation; body is defined relative to receiver and movement, not one fixed court cell. |
| [The Padel School serve formations](https://www.youtube.com/watch?v=itpO32tGlKQ) | The publisher lists Australian formation from 1:58 and net position from 3:19 | Observe both partners before the serve and through the return. Starting asymmetric can be an intentional formation. A temporary front-to-back gap is not automatically an error. |
| [LTA padel tutorials](https://www.lta.org.uk/advantage-home/content/padel-tutorials-how-to-play-basic-shots/) | First-party episodes on forehand, single back glass, volley, double glass, bandeja and playing slowly | Train a taxonomy based on evidence. Before-bounce contact versus after-bounce is essential for volley. A wall-return subclass requires observed floor/wall order; occlusion warrants a broad label. |
| [Hello Padel shot guide](https://www.youtube.com/watch?v=LDkU__Vi_JI) | Publisher chapter labels include lob at 1:18, chiquita at 2:20, and bandeja/víbora at 3:05 | Distinguish lob over opponents from chiquita aimed low at their feet. Distinguish a broad elevated contact from precise overhead subtype when ball/racket visibility is poor. |
| [Hello Padel live session](https://www.youtube.com/watch?v=BvVZVaGsAsw) | Coach discusses lob and chiquita as alternatives for reaching net safely | Record shot, opponent's response and partner movement before recommending advancement. Never reason from apparent swing alone, especially when the ball is hidden. |
| [The Padel School bandeja](https://thepadelschool.com/resources/padel-tips/bandeja-secrets) | Emphasizes retention of net area on deep lobs and tactical targets | A deep lob causing an overhead retreat differs from a high easy put-away. With incomplete trajectory, identify only “overhead” and grade relative recovery if visible. |
| [Premier Padel 2026 Madrid replay](https://www.youtube.com/watch?v=hNVFGkHlBes) | Publisher provides a full live replay of multiple scheduled men's and women's matches | Use professional matches to study tactics and event semantics. Broadcast cuts, replays and graphic overlays make unvalidated broadcast windows unsuitable as held-out amateur-camera tests. Public availability does not itself settle download, redistribution or training rights. |

Serve implementation order: serve attempt and return sequence → map eligible bounce locations → aim-label only where trajectory and receiver position agree → spin/legality only with richer camera evidence. Generalize back-glass and double-glass label decisions using witnessed contact order. A shot taxonomy should store swing side, contact context, trajectory purpose, and outcome as independent attributes. Unknown is a valid label for every attribute. With sparse video, “high defensive ball” or “overhead” can be accurate even when “lob”, “bandeja”, “víbora”, “rulo”, “gancho”, “kick smash” and “bajada” cannot be separated. Do not equate a ball passing in front of a person on screen with that person contacting it. Without a view of the outcome do not infer blame or winner.

### Computer vision evidence and candidate comparison

#### Court template

- Reuse the incumbent detector before procuring a model. Fit a padel floor-plane graph/perimeter hypothesis from visible lines and labeled intersections. A planar projective model has eight independent degrees of freedom for a general homography, with at least four independent correspondence pairs in a nondegenerate layout. Collinear points, repeated symmetric intersections, and a narrow floor strip can make a fit ill-conditioned or semantically wrong. A four-point fit can pass through its own points perfectly. Hold out individual visible segments and frames and measure normalized pixel error, orientation consistency, projected floor region, and estimated ground-foot uncertainty. A court mask plus unknown scale still allows cautious region and motion summaries.
- Model lens distortion or reject a bad wide-angle fit if straight markings curve, rather than explaining warped positions with confident tactical advice. Use corner and end-on camera candidates, ranking by line identities, enclosure consistency and temporal stability. Keep near and far floor regions separately reportable.
- TVCalib computes segment reprojection for fixed geometry and camera models; its research validation is soccer. Use the design principle and evaluation discipline, not its soccer field weights or reported success rates as RallyAlley evidence. [TVCalib original paper/repository](https://github.com/mm4spa/tvcalib) · [OpenCV geometric transform reference](https://legacy-docs.opencv.org/4.x/d2/d75/namespacecv.html).

#### Court membership and identity

- A person detector answers “person present?” not “eligible player on the active court?” First fit a target enclosure/visible floor region. Classify trajectories rather than bounding-box centers, using visible feet or low-confidence bottom-of-box proxies, emergence through actual doors, crossing topology, duration, side consistency, occlusion, and stationary fence/reflection geometry. Keep probabilities for target, unknown, and external. Enclosure evidence should penalize a spectator with an obscured foot that happens to project into the court. Never use the 4-player prior to promote an external track.
- Preserve target identity when the person briefly leaves the video, passes behind a partner or legally moves outside near a door. Report unknown positions during invisibility. An appearance-based relink should be checked against predicted motion, playing side, and co-occurrence to avoid merging different people. A correct team is insufficient to assign a finding to the correct person.
- ByteTrack can recover occluded trajectories by associating low-score detections; neighbor/ghost detections are also low-score. Compare incumbent versus ByteTrack association using the same detector and target membership filter, then compare membership filter absent/present. [ByteTrack author repository](https://github.com/FoundationVision/ByteTrack). TrackEval supplies HOTA and identity-aware metrics; add product metrics reflecting picker contamination and retention of the chosen actor. [TrackEval](https://github.com/JonathonLuiten/TrackEval).

#### Contact events and temporal segmentation

- Decorte et al. (CVPR Workshops 2024) report 92% mean audio hit-spotting F1 with event matching using a 250 ms collar or overlap condition on their split. This is a metric on hit events, not complete segmentation of replay windows. Their primary paper reports missed quiet slices, and false events from frame or floor strikes, plexiglass collision and stomping. Reported hitter/team assignment accuracies (83.70%/86.83%) are also from that evaluation, not production claims. [Paper landing page](https://openaccess.thecvf.com/content/CVPR2024W/CVsports/html/Decorte_Multi-Modal_Hit_Detection_and_Positional_Analysis_in_Padel_Competitions_CVPRW_2024_paper.html) · [methods/results, p. 7 in PDF](https://openaccess.thecvf.com/content/CVPR2024W/CVsports/papers/Decorte_Multi-Modal_Hit_Detection_and_Positional_Analysis_in_Padel_Competitions_CVPRW_2024_paper.pdf#page=7).
- Treat audio events as priors; associate with visible active-ball motion near rackets, or observed target-court player response. Do not demand that the ball be visible for each frame. Opposite-side evidence must be connected to the target court; mere alternate impulses could be adjacent games. Include slow tempo, waiting to serve, a double fault, one-shot points and a clip starting/ending inside play. Temporal smoothing can join genuine sparse evidence but must not swallow dead-ball pauses. Compare audio-only, target-player motion only, and multimodal visual plus audio; add muted-clip tests as diagnostic.
- PadelTracker100 contains ~100,000 frames from two 2022 WPT matches with ball, player, pose and six coarse shot classes. Zenodo advertises CC BY 4.0 and a 7.1 GB archive. Review the record and any third-party rights before use. Use benchmark cohorts from separate amateur sessions because two professional broadcast matches are not equivalent to target-camera clips. [Article](https://doi.org/10.1016/j.dib.2026.112546) · [Zenodo](https://zenodo.org/records/14653706).
- TrackNetV3 estimates and reconstructs shuttlecock tracks in badminton, demonstrating temporal design and explicit repair hypotheses. It offers useful candidate architecture, not padel recognition results. Keep directly observed and reconstructed/fitted coordinates separate; code, checkpoint and training assets may have different reuse conditions. [Authors' TrackNetV3 repo](https://github.com/qaz812345/TrackNetV3).
- Avoid inventing a 3D bounce location from a 2D airborne coordinate projected on the floor. Distinguish contact events, intervals, shot type, tactics and score as separate tasks. Try sparse frame processing for camera/player estimation and dense decode only in uncertain/likely contact neighborhoods; track both runtime and real recall relative to the baseline.

### Evaluation design and release decision

Collect consented amateur clips across at least a few sessions and camera setups before tuning confidence. Include busy neighboring courts (near, far and superimposed), glass reflection, outside doors, lost ball, audible play with no action on the main court, true pickup, slow movement in real play, two-point 30-second buffer, clipped start/end, dynamic crop, and a genuinely moving camera. Capture one original and one vendor crop for a paired invariance check, not as a different independent game. Add manual timecoded annotations for six layers: visible target floor, person IDs/team membership with time-dependent visible state, contact candidates with uncertainty, play intervals with uncertain boundaries and venue source, observation evidence and plausible alternates, and coach-evaluated recommendation. Double-annotate a subset, reconcile uncertainty rather than creating fake precision.

- Court: report target selection success, held-out projected error and type-specific coverage with denominators; test near initialization when far landmarks dominate.
- Roster: adjacent-player inclusion per clip and per candidate, target-player recall while actually visible, wrong person-click/association, ID switches per minute, fragment merges and signed report actor accuracy for all four selected perspectives.
- Intervals: precision/recall at temporal IoU thresholds, separate boundary median/p90 error where observable, time uncovered, false-play seconds per dead-ball minute, and merged/split counts. Treat clipped endpoints as censored, not a failure to see off-screen events. Include a track of “play detected without exact score or winner”.
- Report: timestamped coaching claims independently agreed against the original footage, supported observation coverage, correctness and usability of recommendation. Distinguish accepted qualitative observations from accepted metric ones. Detect unsafe confidence and repetitive irrelevant disclaimers.
- Product: explicit taps by user, p50/p95 wall clock, stage distribution, retries and safe reuse of cached provenance, failures by capture type. Report successes by video family/court and uncertainty for each slice. Establish release bars before tuning; use a zero-tolerance regression for known pickup false advice and neighboring candidates in curated examples. Production cohort rollout depends on independent amateur evidence; model confidence thresholds can change precision/coverage and should be stored with a version.

Example of minimal input: one upload and optional two selectors. If identity is unavailable, show neutral report first; if court scale is unavailable, show reliable 2D observations; if evidence of active play is unavailable, show reason and replay timeline plus optional editing. Keep raw upload, analysis revisions, user roster selection and derived report independently versioned. Recomputing report viewpoints must not re-run video detection and a reprocessed clip must not re-use incompatible player assignments or old evidence silently.
