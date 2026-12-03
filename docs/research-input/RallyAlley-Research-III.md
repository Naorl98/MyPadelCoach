# RallyAlley — מחקר מתקדם על כיול חיתוך דינמי, מדידה ומשוב

תאריך: 2 בדצמבר 2026. מסמך המשך לשני דוחות RallyAlley הקודמים. העדפתי מסמכי יצרן, מאמרים מקוריים, מאגרים רשמיים וניסויים מקומיים חוזרים. טענות מוצר מצוינות כטענות ספק. מטרת המחקר: להחזיר דוח שימושי מסרטון מועדון קצר של כ־30 שניות, ברזולוציות שנמצאו בפועל, בלי לבקש סימון ידני של קווים וזמנים. אין שינוי בקוד האפליקציה או באתר החי במסגרת המחקר.

## 1. ניסוי חדש: האם תנועת הווידאו האנכי שייכת למצלמה או לחיתוך?

בניסוי הקודם נמצאה התאמת אודיו של כ־0.999 בהיסט אפס בין המקור לעריכה של 8088277. הפעם בדקתי התאמה של התמונה עצמה: פריים כל 0.5 שנייה, מ־0.5 עד 30.5, 61 זוגות. בשני הסרטונים חילצתי מאפייני SIFT בגווני אפור והוצאתי את 17% התחתונים, שבהם מופיעים סימני מים. השתמשתי ביחס תיאורי 0.74, בחלוקת התאמות 70/30 לפי זרע אקראי קבוע לכל זוג וב־RANSAC להתאמת טרנספורמציית דמיון. נקודות ה־30% שימשו לבדיקה ולא להתאמה. הגדרתי זוג נמדד אם היו לפחות 15 התאמות אימון התואמות למודל, ולפחות 75% מהתאמות הבדיקה היו עד 3 פיקסלים בהיטל. ספים אלה הם בחירת ניסוי, לא תקן כיול.

- התקבל פתרון לכל 61 הזוגות, ו־57 עברו את סף הבדיקה.
- בחלונות שעברו, חציון חציוני השגיאה המוחזקת בצד היה 0.36 פיקסל בקובץ האנכי. חציון שיעור התאמות הבדיקה בתוך 3 פיקסלים היה 91.5%.
- מרכז החלון בציר אופקי במקור נע בקירוב בין x=192 ל־x=718 בפיקסלים של המקור. מרכז אנכי נע בין 255.5 ל־256.3. קנה המידה נשאר סביב 1.333.
- רוחב החלון בקואורדינטות המקור הוא בקירוב 512/1.333=384 פיקסלים מתוך 910, כ־42% מרוחב התמונה. באזור שבו החלון נשאר בצד, יתר השטח אינו נצפה באותו רגע, גם אם ניתן לשחזר את הגאומטריה שלו מפריים אחר.

המדידה תומכת מאוד בהסבר שהקובץ הזה נוצר מחיתוך אופקי נע מעל תצפית קבועה. היא אינה מוכיחה אפיון זהה לכל יצוא אנכי של ספק, או מדידת כדור ברמת פיקסל אחד.

## 2. אותו מבחן כשמקבלים רק את האנכי

הפעם השתמשתי רק בתמונות האנכיות לחישוב התנועה. התאמתי כל דגימה לעד שלוש שכנות קדימה (0.5, 1, 1.5 שנ׳), באמצעות אותו עיקרון של פיצול בדיקה, דחיית התאמות ופתרון least squares למיקום אופקי יחסי. המקור המלא שימש רק לבדיקה בדיעבד.

| מדד | תוצאה |
|---|---:|
| קשתות התאמה שעברו את הסף | 165 |
| דגימות המחוברות לדגימה הראשונה | 48 מתוך 61 |
| דגימות מחוברות עם השוואה תקפה למקור | 44 |
| שגיאת תזוזה אופקית יחסית במקור, חציון / אחוזון 95 / מקסימום | 0.095 / 0.252 / 0.395 פיקסל |
| מקטע שמנותק מהדגימה הראשונה בשיטה זו | 24.5–30.5 שנ׳ |

זו שגיאת **הזזת החלון** לעומת התאמה מקבילה בקובץ הרחב. זו אינה שגיאת מדידת מרחק במגרש, תוצאה על קליפ נפרד או שגיאת לוקליזציה של השחקן. ההתאמות מבוססות על פריימים שנמצאים במרווחים של חצי שנייה באותו מקור; הפיצול לפי נקודות מונע מדידה ישירה של נקודות ההתאמה בלבד, אך הוא אינו מחליף בדיקה על מגרש עצמאי.

### איך הופכים את זה ליכולת מוצר

1. התאמת רצפי פריימים בחפיפה. בדוק התפלגות התאמות על הרקע וראיות עקיבות משני צדדים של המגרש. אל תסתמך על סימן מים, אנשים או מגרש שכן כשיש מספיק ראיות בתוך המגרש הנבחר.
2. קבץ פריימים לרכיבי חפיפה. קפיצה לרכיב אחר יכולה לקרות גם אם זו אותה מצלמה. שמור את המגרש הלוגי והמשך ניתוח בכל רכיב בנפרד. נסה עיגון מחדש לגאומטריית המגרש רק כשאפשר לאמת עם ראיות נוספות.
3. בדוק כל רכיב על מספר פריימים. השווה שגיאת הקרנה על מפגשי קווים או החזר ממספר מסלולים המגיעים לאותו פריים. יש להבדיל בין תיקון חיתוך לבין תיקון עיוות עדשה או תנודת מצלמה.
4. שמור visibility mask לכל זמן. שחזור רקע יכול לעזור לכיול. אין להציג שחקן מחוץ לחיתוך כמי שנמדד. הצגת רקע מיוצב מנותקת מן ההחלטה אם מותר לתת עצה על השחקן באותו זמן.
5. בגרסה הראשונה השווה `native` / `verified static crop` / `disconnected crop segment` / `unknown camera`. אין צורך לאלץ כפתור כיול כתנאי לניתוח חלקי.

## 3. עד כמה ניתן ללמוד ממוצרים אחרים?

| מוצר | מה מתועד בידי הספק | מה זה אומר ל־RallyAlley |
|---|---|---|
| Padel Vision | מדווח על מעקב, ראלים וסטטיסטיקה. מבקש מצלמה קבועה ומגרש מלא. מתעד במפורש שמהירות לא נמדדת לכל חבטה בצד הרחוק והמדידה מוצגת עם כיסוי. | להציג כיסוי לכל יכולת ולחלקים שונים של המגרש. אין להסיק הצלחה על קליפ 910×512 חלקי. [מקור](https://padelvision.padelradar.io/en/padel-ai) |
| Padelapu | מבקש את שני הקירות האחוריים ומצלמה קבועה גבוהה לאנליזה. מציין שנקודות, ווינרים ושגיאות מגיעים מתיוג המשתמש, ושמאמן יכול לרשום הערות בזמן. | UI יכול להציג אינדקס חילופים אוטומטי גם כשסוג סיום אינו זמין. סימון תוצאה נשמר כשדה אופציונלי ומובחן. [מקור](https://padelapu.com/) |
| OrcaEye Rally Cutter | מצהיר על חתך אוטומטי של חילופים ומעבר על תיוג ידני באימון. דרישת הספק: צילום קבוע של כל המגרש, רזולוציית 720p ומעלה. | עצם קיום חותך נקודות מעיד על תקדים מוצרי. דרישותיו מגבילות את ההשוואה לקליפ שלנו. מדידת מוצר משווה על הקבצים שלנו דורשת הרשאה נפרדת. [מקור](https://orcaeye.ai/) |
| Coda Padel | זרימה של שחקן יחיד ובחירה עצמית. ממליץ על 4K/60, מקבל 1080p ומציין שהערכת טכניקה נחלשת. | זיהוי חבטה מקצועי הוא יכולת נפרדת מניתוח מיקום קבוצתי. בשביל ביקורת על אחיזה והנפה כדאי למסגר מצב צילום ייעודי, ואילו ברירת המחדל ממשיכה לעבוד עם קובץ מהמגרש. [מקור](https://codapadel.com/) |
| Bandeja AI | מפרסם דוחות טקטיים וטכניים, בקשת צילום של 30–40 דקות והנחיות הצבה. | מוצרים רבים ממוקדים בצילום מכוון של משחק שלם. מקרה השימוש כאן הוא קליפ שנוצר בעקבות לחיצה, קצר וחלקי. [מקור](https://www.bandeja.ai/) |
| PUSHIT / SEND-IT | לכידת ריפליי באמצעות כפתור במגרש. PUSHIT מתעד חלון שניתן לכוונון, כולל חיתוך. | הקליפ הוא חלון יחסי ללחיצה, שיכול לכלול סוף נקודה, התארגנות וראלי אחר. לחיצה או סוף הקובץ הם איתות חלש לגבול פעולה. [PUSHIT](https://pushitreplays.com/padel/) · [SEND-IT](https://play.google.com/store/apps/details?hl=en&id=com.sendItMobile) |

בדקתי תיעוד פומבי בלבד. לא העליתי את הקליפים הפרטיים למתחרים. לא אימתתי את הטענות שלהם במבחן ראש בראש, ולכן לא דירגתי דיוק או זמני ביצוע.

## 4. לבנות משוב לפי דרגת ראיה

| דרגת ראיה | דוגמה מתאימה | דוגמה לטענה שדורשת עוד ראיות |
|---|---|---|
| מסגרת ברורה וזהות עקבית | "במהלך הקטע השחקן שבחרת התקדם ביחס לשותף" | "נוצר פער של 3.4 מטר" מצריך כיול תקף ורגליים נראות. |
| חילוף מזוהה + שני שותפים נראים | "במהלך החילוף אחד מכם התקדם והשני נשאר עמוק" | "השחקן הקדמי היה צריך לעלות" מצריך מצב של היריב, כדור והקשר. |
| מגעי כדור והחזרות חזותיות | "אחרי ההגשה נראית עלייה של המגיש, ובזמן ההחזרה השותף נשאר בצד שלו" | יצירת קשר סיבתי בין התנועה לאובדן נקודה מצריכה תוצאה וראיה שהפער נוצל. |
| כדור וחבטה ברורים בצילום מתאים | "הכדור נחת קרוב לצד החיצוני של תיבת ההגשה" | "הגשת סלייס חוקית" מצריך ראיות על תנועה, גובה, מגע, מנח ונתיב. |
| אין ראיה לפעולה בתוך מגרש המטרה | ציר זמן עם "חלק לא ברור" וניתוח חלקים אחרים | עצה שנבנית מצליל בודד או מתנועה של שחקן זר. |

טקסונומיית הגשה צריכה לשמור חמישה צירים בלתי תלויים: חוקיות, צד, אזור נחיתה, סגנון ביצוע ותנועה לאחר ההגשה. לדוגמה, מחקר ב־U-18 מחלק את תיבת הקבלה לשליש ליד ה־T, שליש אמצעי ושליש ליד הזכוכית, ומתעד מגע זכוכית בנפרד. זו תבנית שימושית לתיוג. "לגוף" הוא תיוג יחסי למקבל, כך שאזור אמצעי אינו זהה להגשה לגוף. [מחקר ההגשה ב־U-18](https://revista-padel.unex.es/index.php/padel/article/download/2443/2176)

דווקא כאשר לא מצליחים לראות את הכדור בהגשה, לפעמים אפשר לתת משוב טוב על העמידה, על ההתאוששות או על זיהוי העמידה האוסטרלית אם רואים את ההכנה ואת ההחזרה. מחקר שמשווה סידורי הגשה ברמות שונות שימושי לבחירת משתנים ולבקרת הכללות. הצלחות שנצפו בהתפלגות מקצועית אינן סף קבוע להגיד לחובב שהתקדם בזמן הלא נכון. [PLOS One](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0250225)

## 5. ניסוי החלטה לפני בחירת מודל כדור

A. קח את הפייפליין קיים. הפלט שלו הוא בסיס להשוואה ובמיוחד לאימות זמן וזכויות גישה.
B. הוסף אות כדור פשוט: תנועה מקומית בצפיפות גבוהה סביב חבטות אפשריות, כמה מועמדים ולא אובייקט אחד, עקביות בכיוון, וקבלת ״כדור לא נראה״. מדוד את העלות והתועלת לפני אימון.
C. השווה מודל heatmap כגון WASB/TrackNet בקלט מוגדר ורק במקטעים במגרש המטרה. לאחד פלטים בין הרזולוציות, להשוות באותו קובץ, ובמידת הצורך לבצע התאמת נתונים לפאדל. כדורי ספייר והתזות אור נכללים כשליליים קשים.
D. שיקול מודל מולטימודאלי רק בניסוי נפרד עם קלט שמותר לשלוח ובהסכמה. בתיעוד Gemini, מצב הווידאו הסטטי דוגם כברירת מחדל פריים אחד לשנייה. הוא אינו מספק מעצמו תצפית צפופה בחבטה מהירה. נשאיר את סרטוני המשתמש מקומיים ואת Gemini בתפקיד הקיים של ניסוח טקסט. [תיעוד Google](https://ai.google.dev/gemini-api/docs/video-understanding)

שלב ראשון כדאי לבנות כך שהפייפליין בודק את **כל ציר הזמן** בדגימה כללית ואחר כך פותח חלונות צפופים סביב אירועים אפשריים. אם השמע חסר, ניתן לפתוח חלונות לפי תנועת כדור/שחקנים. אם הכדור מוסתר, שומרים את התצפיות היחסיות שנותרו. הצגת מצב חסר לא מחייבת עצירת ניתוח של שאר הסרטון.

### יעדי בדיקה שצריך להפריד

- **מדידת כדור**: זיהוי נקודה בפריים, שיעור פריימים עם כדור גלוי, שיעור פגיעה בכדור ספייר, שגיאה בפיקסלים ברזולוציית המקור. עבור מצב no-visible-ball למדוד בנפרד המצאה והימנעות. עבור זיהוי bounce לאחד תיוג של זמן ומקום, ולא לסמן כל שינוי כיוון כהקפצה.
- **שיוך חבטה**: האם המכה נמדדה, אם היא מהמגרש הראשי, ומה רמת הזיהוי — זוג או שחקן. מדד זיהוי חבטות אינו מדד לזיהוי ראלי.
- **חלוקת ציר זמן**: מספר חילופים שהוחמצו, מיזוגים, פיצולים, שגיאת גבולות ומשך עצה שנזל להפסקה. למדוד בנפרד קליפים חלקיים, תחילת קובץ בתוך משחק וקליפים עם היילייט ממוסגר.
- **רלוונטיות משוב**: שני מתייגים לפחות במדגם ביקורת קוראים את הטקסט ובודקים אם המסקנה והזמן נתמכים. להבחין בין תצפית נכונה, חשיבות טקטית והמלצה שימושית. לפלח לפי איכות וזווית ולתת מכנה של ממצאים שנבדקו.
- **חיכוך**: מסלול דוח כללי אפס תיקונים, מסלול אישי שתי בחירות. למדוד זמן לעיבוד, זמן לדוח ראשון, נפילות תור, חזרה לדוח ממכשיר נוסף ודיוק לחיצה על חותמת הזמן. לשמור גם שיעור הימנעות כדי שמערכת ששותקת תמיד לא תצטייר כמדויקת.

## 6. הוראה ישירה לקלוד

> Read RallyAlley-Research.md, RallyAlley-Experimental-Deep-Dive.md and this memo before implementing. Reproduce the crop benchmark using the matched 8088277 source and edit. Then use the portrait file alone and treat the wide source as evaluation only. Verify why the overlap graph disconnects in the final portion; retain independent segment identity and per-frame visibility rather than extrapolating. Report relative crop error separately from court reprojection error and player-position error.
>
> Define two camera pathways: stable or recoverable capture with automatic metric court calibration, and partially visible/uncertain capture with defensible qualitative findings. Run target-court eligibility before roster presentation and timeline scoring. Do not select a different court just because the crop exposes it. Teach the movement and rally subsystems to handle re-anchoring without adding a neighboring player to the roster.
>
> Build a reproducible benchmark table for original/vertical pairs, independent amateur capture, neighboring-court negatives, and multiple points in one file. Reproduce the measured failures, then compare the current pipeline, a targeted crop/roster improvement, and a combined segmentation/ball experiment. Keep alternatives and errors in the report. Evaluate one candidate ball model only after baseline tests or explain why it would not resolve the measured failure. Keep all private video local. Verify the user-facing upload-to-evidence flow for one real multi-rally clip without manual interval edits and without requiring off-screen landmarks. Only turn on automated tactical claims for categories supported by held-out evidence.


## נספח באנגלית — מחקרי טקטיקה ומעקב כדור

**Scope.** Primary research and first-party implementations located on 2 December 2026. This is a targeted evidence review for 30-second club-camera clips with cropped court boundaries, spare balls and adjacent courts. It is not a systematic literature review or a report of new model performance. Include original studies with explicit task, sample and measurement, plus official data releases. Exclude vendor claims from the research-model accuracy comparison. Professional performance analyses contribute to a vocabulary of observations and training situations. They do not validate a recommendation on an uploaded amateur clip.

### A. Positioning and shot choices — what the evidence supports

| Source and sample | Observation in the study | Consequence for RallyAlley |
|---|---|---|
| Mauro et al., 3,537 points across 41 2023 Premier Padel men's matches; observer reliabilities 0.97 intra and 0.96 inter | Side-glass direction was the most frequent reported serve direction (64.83%); the association between T serves and outcome varied with side and conventional formation. | Store court side, formation, placement, visible first/second serve context and return separately. Frequency is not superiority. Label professional tendencies as a research example, never as an instruction to serve wide every time. [Publisher abstract](https://doi.org/10.1177/00315125251359775) |
| *Absence of association between serve and winning point in professional padel*, 1,089 points, eight men's WPT matches in 2020 | No statistically significant association between serve direction and effectiveness within Australian or conventional formations in that sample. | A different circuit season, sample and grouping can yield different findings. Don't average incompatible conditional effects or treat non-significance as proof of no effect. Report observable return pressure and recovery, while avoiding rules that predict a winner from placement. [Author abstract indexed in PubMed](https://pubmed.ncbi.nlm.nih.gov/37902801/) |
| Escudero-Tena et al., 2,752 points from 69 WPT matches in 2021 (1,431 men's, 1,321 women's) | Observers separately coded straight/lob returns, return target, point importance, serving formation and serve direction; distributions varied by context. | A useful review panel is *serve → return → next contact*; each slot can be unknown. A clip opening mid-rally cannot support an assumed serve sequence. Avoid using demographic categories as defaults for an individual amateur. [Study](https://doi.org/10.1177/17479541231167752) |
| Escudero-Tena et al., 2,756 WPT rallies in 2021 | Offensive zone at the finishing shot was associated with outcomes. In this sample the serving men maintained the net in 65.9% of rallies and no net exchange was recorded in 50.7% of the women's rallies. | Review where both players were **before**, **at**, and **after** a key contact. Observed association does not imply that moving forward always fixes a point. A short moment of split depth could be intentional; require a meaningful transition, sustained evidence and the opponent situation before proposing a correction. [Publisher abstract](https://doi.org/10.1177/00315125231194026) |
| Escudero-Tena et al., 324 selected moves from 14 women's WPT finals in 2018 | The lob accounted for 85.4% of the selected situations concerning a defensive pair's attempt to move past the offensive pair. Many situations continued after a change of position. | This sample is conditional on a targeted sequence. Keep four distinct labels: attempted lob, opponents displaced, advancing pair obtains attacking position, point outcome. Do not treat 85.4% as the success rate for all lobs. [Methods/results](https://www.mdpi.com/1660-4601/17/11/4061) |
| Sánchez-Alcaraz et al. pilot, 296 lobs, eight finalists, two WPT finals in 2021 | 28.3% were coded as overcoming rivals and 64.6% as not overcoming them in the authors' coding scheme. | Useful counterweight to the transition-selected data. The samples answer different questions. A high ball and a successful transition remain separate, with Unknown when opponents or ball contacts leave frame. [Primary study](https://revista-padel.unex.es/index.php/padel/article/view/1754) |
| Conde-Ripoll et al., 17,557 actions within 1,640 WPT rallies | Conditional sequence analysis identified recurring combinations; 36 patterns accounted for 55% of men's and 63% of women's recorded actions. | Prefer temporal cards about a sequence over treating one frame as a tactical verdict. Recurrence in elite data doesn't certify a technique for club players. Account for clustering by match. [Published study](https://doi.org/10.1123/ijspp.2023-0484) |
| Courel-Ibáñez et al., 1,527 rallies from ten men’s 2013 WPT Masters Finals matches | Recorded from serve contact to the end under match rules. More than half of scored points were between 5 and 11 seconds. This describes that event sample, which includes other durations. | Include short, ordinary and long sequences as separate evaluation strata. A replay clipped at the beginning has no measurable full rally duration. The published distribution is not an automatic start/end threshold. [Primary paper](https://digibug.ugr.es/bitstream/handle/10481/45157/CourelIbanez_PadelPlayers.pdf?sequence=1) |
| Fernández de Ossó et al., 180 professional games and 180 amateur games, stratified by gender | Last-shot characteristics varied by groups and context. Only final shots were the focus. | Professionals are a separate validation slice. Establish desired coverage and usefulness on local club recordings, including mixed pairs, differing skill levels, failed serves and non-competitive feeds. [Publisher](https://doi.org/10.1177/00315125241303276) |

**Independence caveat.** The 2021 WPT serve-return, third-shot, golden-point and net-position papers have overlapping authors, similar sample sizes and the same circuit season. Treat them as potentially overlapping evidence until the match IDs are confirmed. Forty thousand annotated frames from one game are repeated observations, not forty thousand independent examples. The prior systematic review covered 27 studies and counted only two under player movements, compared with 23 under game actions. This evidential gap reinforces use of expert validation before hard-coding club-wide distance or timing thresholds. [Review methods and results](https://pmc.ncbi.nlm.nih.gov/articles/PMC10694705/)

#### Convert research to a review rubric

- **Serve and move:** describe a visible serve attempt, observed landing, return trajectory family, and paired movement. An “advance earlier” suggestion requires evidence that a more aggressive position was available; a direct fast return near the advancing player's feet may warrant holding or preparing instead.
- **Lob and transition:** distinguish an opponent retreat followed by two teammates advancing from one teammate pausing to play the next shot. Return to net is a sequence to observe and a possible drill to suggest. The existence of a lob alone is insufficient.
- **Partner depth separation:** report an evidenced difference with exact timestamps. A recommendation requires the ball state and opponents' ability to exploit the gap; a measured spatial distance alone is descriptive. Omit numerical distances when the projection is uncertain in either player's visible feet region.
- **Defending glass:** label wall use only where the visible order of floor, wall and racket contact supports it. If the player is visible moving away from the glass before contact but the ball is small, describe that movement and avoid claiming the wall bounce or a successful return.
- **Shot families:** use independent fields for method and target: groundstroke/volley/overhead/unknown, wall involvement, forehand/backhand/unknown, placement, outcome. Bandeja, víbora, gancho, rulo and smash are useful coaching vocabulary. Exact subclass or spin require video evidence. Unknown subclasses must not prevent a supported observation about a pair transition.
- **Do not grade what is outside of the clip:** a highlight cannot produce serve percentages, unforced-error rates, foot fault decisions, rating changes or comparisons across sessions without a defined denominator and enough observations.

### B. Single-camera ball tracking — models and what their metrics mean

| Candidate | Evidence, fit and limitation | What merits an experiment |
|---|---|---|
| TrackNet original | The authors used a heatmap and multiple consecutive frames for tiny balls. Their tennis F1 was 98.5% on the reused original test set, 84.3% under ten-fold cross-validation on the more diverse collection (precision 95.3%, recall 75.7%), and 35.2% F1 with the tennis weights applied to their badminton setting. Their original tennis detection criterion was center distance within 5 pixels. [Paper](https://arxiv.org/pdf/1907.03698) | Include it as a concept or historical baseline. Do not promise published accuracy. Test on a held-out venue instead of splitting neighboring frames of one clip. |
| WASB, BMVC 2023 | Multi-frame, high-resolution features and temporal consistency, evaluated on five sports: soccer, tennis, badminton, volleyball and basketball. Table 2 uses a 4-pixel center threshold. Tennis F1 94.0 for Step=3 vs 95.6 for Step=1; throughput 58.2 vs 35.2 FPS in the authors' setup, which used V100 GPUs. Their final formulation outputs at most one candidate location per frame. Neither the speed nor F1 is an estimate for the laptop or amateur padel. [Paper, §§4–5 and Table 2](https://arxiv.org/pdf/2311.05237) · [Authors' repo](https://github.com/nttcom/WASB-SBDT) | Worth a baseline where weights can be legally used. Retain multiple heatmap peaks for association if implementation allows, quantify false lock onto spare balls, and compare stride versus dense pass for contacts. Do not infer event boundaries using the final global argmax blindly. |
| TrackNetV3 | The authors use an estimated scene background and rectify missing trajectory sections via inpainting. The implementation reports 98.56% F1/test on their badminton dataset. A video clip with shifting crop does not have a stable image-space background unless alignment is verified. [Authors' repository and benchmark](https://github.com/qaz812345/TrackNetV3) | A closure over short occlusions can aid visualization if tagged inferred. Never use rectified position as sole contact, bounce, glass-impact or line-call evidence. Score raw visible detections and inferred gaps separately. |
| PadelTracker100 v2 | Article describes nearly 100,000 annotated frames from two 2022 WPT finals, 1080p at 30 FPS, and 40,135 shot-annotated frames. The authors' six event classes are backhand, forehand, smash, serve, dropshot and other, so there are no project-grade independent classes for bandeja, víbora or separate volley and wall subtypes in that list. Source records list CC BY 4.0 for the processed dataset. Audit rights for the original linked video and model checkpoints separately. [Dataset](https://zenodo.org/records/17020011) · [Data article](https://doi.org/10.1016/j.dib.2026.112546) | Useful for padel initialization and label-format tests. Two professional main-camera matches cannot independently validate a fixed court cam next to another occupied court. Training row count is less important here than coverage of camera/session/ball visibility. |

#### Ball evaluation specific to our use case

1. Tag each timestamped ball sample as visible active ball, occluded, off-screen, ambiguous, stationary spare, handled/pre-serve ball, adjacent-court ball, or no evidence. For visible objects record annotated centroid, apparent diameter and uncertainty; for distractors record centroid or zone. Keep examples at red/blue courts, both ends and both sides of the image, direct sun and glass glare, wide and shifted crop. Use the same label protocol in silence.
2. Compare a simple court-stabilized background/motion + color candidate baseline against WASB/TrackNet or locally fine-tuned temporal heatmaps. Keep top-k candidates before trajectory association. Background motion compensation must preserve native time and visibility; if registration is weak, avoid comparing positions across unrelated crops. Score heatmap candidates on small targets at native scale, and compare ROI tiles against whole-frame downsizing. Use the floor plane for foot points; allowed airborne positions may project beyond the visible floor mask in the source view, so a floor mask is not a literal airspace boundary.
3. Associate short tracks using motion continuity, side transitions, proximity to an appropriate racket where visible, and scene change. Separate stationary-spare rejection from active status: a previously stationary ball can enter play, and a ball near the target player may instead be held. An audio transient is supporting timing only; for impact labels maintain alternative causes and score localization separately.
4. Use an adaptive compute pass: first detect the court and players at a lower sample rate. Run higher-frame-rate ball/pose inference in informative neighborhoods, plus an evenly-spaced discovery pass or validation sweep so no-audio or quiet points are not systematically missed. Benchmark dense and adaptive variants on exactly the same input copies and CPU/GPU; measure median and p95 end-to-end time, warm vs cold cost, detection coverage and lost contacts.
5. Publish center error in source pixels **and** normalized by object diameter, precision/recall at several thresholds, mistaken lock-on per minute, time-to-recover after occlusion, and per-stage time. Use event timing error for impacts around 0.10 s and 0.25 s as proposed evaluation bands, with count of annotated events per band. Document unknown timestamps separately. A high fraction of No Ball frames can inflate accuracy without improving useful recall.
6. Run downstream ablations with exactly the same held-out recordings: video-only no ball model, video + audio, video + ball, video + both. The gate is useful rally separation and coaching coverage, plus no false advice during ball pickup. A prettier trajectory or higher frame F1 alone is insufficient for shipping.

**Decision.** Start with court membership, visible-play segmentation and a simple temporal candidate mechanism. Compare pre-trained temporal detectors on a labeled padel subset before investing in new training. Build richer shots only if an independent expert review confirms the next-contact sequence is reliable. Treat any threshold proposed here as a benchmark parameter to tune out of sample, never as a sport rule. Public clips are instructional references; they are not permission to redistribute media or use it for training.
