# Design

АЛМАНАХ is being redrawn as **a stage** (DECISIONS.md, „How it looks and speaks“; „The stage“ below), place by place;
until a place's turn comes it keeps the bright almanac's look the rest of this file describes. Every day is an issue
(„Брой 31“) of ten questions; what a player has got right in the issue is written in ink in their Алманах. This file holds the rules. The values live in `web/src/app.css` (the tokens at its
top; the admin pages in `admin.css`), the pieces several screens share in
`web/src/ui.ts`, and the seal in `web/src/seal.ts`. Follow all of them when you add or change a screen. A change to
this file passes the rule for later (DECISIONS.md).

## The stage

The game is being redrawn, place by place (owner, 2026-12-09: DECISIONS.md, „How it looks and speaks“), as a **stage**:
the look of the Арена brought to the whole game. A screen drawn on it says its heat on the page (`lib/heat.ts`,
`onStage`: `html[data-heat]`), and everything of the stage is scoped under it at the end of `app.css`; a screen not yet
redrawn keeps the rules after this section until its turn. On the stage:

- **Two materials.** The stage: one saturated colour lit from above, darker toward the foot, its words white. Paper:
  warm (`--paper`), set in ink, on a hard shadow of the stage's dark (`--deep`), never a soft one. Nothing else.
- **Colour is intensity.** The day's ten climb: questions 1–3 cobalt (`h1`), 4–6 pink (`h2`), 7–9 fire (`h3`), the
  tenth black (`h4`), two lamps over it, one gold. Днес and „Приготви се“ are `h1`. **Lime is only right** (with its
  ✓); a miss is pencil (`--pencil`) with its ✕; **yellow is only the player** (`--you`: their streak, the place here);
  **red is only the clock** near its end, and what's live.
- **The display face** is Sofia Sans Extra Condensed, italic, heavy, in capitals: the date, the masthead, verdicts,
  buttons, the places, numbers. Questions, answers and facts stay in Sofia Sans, upright.
- **The issue's dial** (`game/dial.ts`): the day's ten as ten segments of a ring, clockwise from the top in the order
  asked, each its heat with its chapter's glyph; answered, a right one keeps its heat with a ✓, a missed one turns to
  pencil with a ✕. Its middle holds what it frames: „Играй“ (`.issue-go`) on Днес.
- **The mark leans** (`rosette()`, the icons, `favicon.svg`): four petals at 45°, pushed apart, the upper right gold.
- **The light** (`.lights`, in the frame, app.ts): three beams from above sweeping slowly (still with less motion),
  white on every heat, red on the night with its middle one out, none in the book; under them the glow from above
  (`--glow`, 14 % at most: white text holds 4.5:1 under it, `contrast.test.ts`). The stage's colour is the page's,
  however long it is.
- **The device's Day or Night** doesn't touch the stage: a page on it is the one look the mockup has
  (`:root[data-heat]` sets its own tokens and `color-scheme: dark`, outside the layer). The game offers no choice of
  its own: every page is on the stage, so one would change nothing.
- **Every word reads on what's under it** (`e2e/stage.spec.ts`): at rest, under a pointer, in a sheet, 3:1 at the
  least. A word's colour on the stage is a token (`--ink`: white on the stage, ink on paper), never a literal white
  that would follow it onto paper.

### The pieces on the stage

The classes every page on the stage builds with (app.css, „The stage's pieces“, at its end); the mockup's
(`site-arena/src/v5.css`) by the same names, display type growing at half the rate the text does.

| Class                            | What                                                                                                                                                           |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.page-h`                        | A page's heading: display italic 900, 44–84px (13vw), capitals, a 4px hard shadow of `--deep` („ПРИЯТЕЛИ“)                                                     |
| `.section-h`                     | A section's heading: display italic 900 26px, capitals („ГРУПИ“); `.sect-head > h2` on the stage is the same                                                   |
| `.masthead`                      | A line of capitals between two rules (2px over, 1px under), its parts as spans joined by „·“                                                                   |
| `.label`                         | A kicker: display italic 800 14px, capitals, 0.08em                                                                                                            |
| `.body-text`, `.body-text.quiet` | Body text, 17px / 1.4; a quieter line, 15px at 78 %                                                                                                            |
| `.paper`                         | Paper: `--paper`, set in ink, radius 6px, a 6px hard shadow of `--deep`                                                                                        |
| `.slab`                          | The one action: 64px, display italic 900 30px, capitals; `.paper.slab` on the stage, a slab of the stage (its colour, white words, `--deep` under it) on paper |
| `.ghost` (`.wide`, `.sm`)        | Any other button: a 2px outline of its own words' colour (white on the stage, ink on paper), 52px, display 21px                                                |
| `.quiet-link`                    | A quiet way (back, „Отказ“): display italic 900 20px, capitals, no line until a pointer is on it                                                               |

The pages' own buttons take these looks on the stage: `.btn.primary` the slab, `.btn` the ghost, a sheet's „Отказ“
(`.sheet-skip`) and „Затвори“ the quiet link.

- **Sheets over the page** (`sheet()`, the ask to leave a game) on the stage are paper: from the foot on a phone, in the
  middle on a big screen on a hard black shadow, over the stage's dark; the heading display italic 900 30px in
  capitals; the action a slab of the stage, never ink; the rest ghosts and quiet links. Everything in one is in the
  paper's ink.

## Principles

- **Colour belongs to the chapters,** always with their glyph: a chapter's sheet, its tile, its seal. Everything
  else is ink on a light page by day and a light ink on a deep violet-blue page by night. There is no gold button, and
  right and wrong are never green and red: the one red is a step that can't be undone (`--danger`).
- **Right and wrong lead with shape and fill:** right is ink, filled, with a solid ✓; wrong is hollow and dashed, a ✕
  in a dashed ring; близо is half filled (a square its upper left half, ◩). Colour is never their only sign. **Dashes
  mean wrong**, and only that.
- **The almanac's forms, never a paper texture:** the issue's coloured sheet and its turned corner, ink and pencil in
  the book. The folded corner belongs to the issue's cover and the Алманах's chapter cards, nothing else.
- **One obvious action per screen:** `.btn.primary`, a full-width bar of ink, raised a little („Започни“, „Напред“,
  „Сподели“). Everything else is an outlined `.btn` or a `.link`.
- **Numerals are the heroes:** the date, the score, the question's number, a chapter's ink, the streak, in Sofia Sans
  Extra Condensed, heavy.
- **Only what the game counts:** the score is the number right out of ten; ink per chapter, its seal; the streak.
  Nothing else adds up. A wrong game is never celebrated; a best grade rising and ten of ten are the big moments.
- **The seal is the only ornament.** It is never the logo (the rosette's four petals).
- **The mark has one version:** the leaning rosette light on an ink tile, its upper right petal gold (the icons, the browser's tab, the bar by night); by day on the page its petals are ink. One gold, the game's. The icons are drawn by `internal/card/icon.go`, never by hand.
- **Few taps; leaving asks.** Every game starts one tap from where it's offered, and only a tap starts one
  (`startScreen()`). While leaving costs something (a question's time running), every way out asks first
  (`guardLeaving()`).
- **Phone first, a spread on a big screen.** Every screen fits a 320px phone with no sideways scroll, at the usual
  text size and at twice it. From 56.25rem a place is two pages side by side (`.spread`, `.page-1`, `.page-2`); short of
  that (a tablet, a laptop with its text at twice its size) the phone's column, 40rem in the middle, the places' words
  as wide in the bar at the foot, never a phone's page stretched from edge to edge.

## Places and their budgets

Three places: **Днес** (`/`, the day's board on its result), **Алманах** (`/almanac`), **Приятели** (`/friends`).
The player's own things (the face, the @username, Настройки) are on the Алманах's title page, which the face in the bar
opens (`/almanac`; `/me` goes there: 2026-12-10, v7). Each screen holds its budget, in this order **in the HTML** (a big screen
places it in columns, never with `order`: `contrast.test.ts` forbids it; `e2e/layout.spec.ts` holds Днес's).

- **The frame** (`app.ts`, the v7 mockup's): the bar across the top, the page's whole width, holds the rosette (28px)
  and „АЛМАНАХ“ in the display face, italic 900 25px (a way to Днес), at the left; the player's face (36px, `.bar-me`: the way to their Алманах, „Твоят Алманах“, on every page; Настройки on its title page)
  or „Влез“ (display italic 900 20px, capitals, underlined: the sign-in page, `/signin`) at the right. The three places are words alone, no icons: display italic 900
  19px in capitals, white at 72 %, the one here white and underlined 4px in the player's yellow (`--bar-you`), a yellow
  dot on Приятели while something has come there since the player last looked (a request), gone as it opens. From
  56.25rem (and on any short wide screen: a phone on its side, a laptop at 200 % zoom) they are in the middle of the
  bar (`.places`), 26px apart; on a phone upright in a flat bar across the foot (`.places-foot`), in the stage's dark
  (`--bar`: `--deep`, black on the night; off the stage the blue stage's), spread over it (in the middle 40rem of a
  tablet), and the page ends clear of it (`--foot-h`). The same on every page, on the stage or off it. It
  steps aside in a game (`html.playing`); on a new visitor's cover and on the sign-in page it is bare (`html.bare`):
  the mark where it always is and no places, „Влез“ at the right on the cover, nothing at the right on the sign-in page.
- **Вход** (`/signin`, `signInPage` in `screens/signin.ts`), on the stage (`h1`): under the bare frame, „‹ Назад“ (to
  the page it was come from, else Днес), „Вход“ big in the display face, the form on one sheet of paper, nothing else
  but „Какво пазим и защо“ under it, a quiet link (the email is asked for here; its way back is to Вход): the email and
  „Прати ми код“, then the code (`signIn`, the same steps and words as everywhere a code is asked for). Signed in,
  back to that page (Днес or the Алманах says what came of it). Every way in by name points here: the bar's and the
  cover's „Влез“, the guest's slip on the title page („Имаш профил? Влез“), a player's page's „Влез“. A player signed
  in already who opens it lands on the Алманах. The forms that keep a guest's game with an email stay where they are
  asked.
- **Днес** (`screens/today.ts`), on the stage (`h1`), the v7 mockup's cover: the issue, its action in its dial, what
  waits.
  - The issue (`.issue`): its masthead between two rules (`dayMasthead`: „Четвъртък · Днес е Никулден“, the day's
    name where it has one, else „Брой 29“; a narrow screen breaks it after the „·“), the date set large in the display face („9 декември“, `.issue-date`), the issue's dial with „Играй“ in its
    middle, then „Едни и същи 10 въпроса за цяла България“ (`.issue-deck`) and the friends who have played today by
    their first names in the alphabet's order, never how they did („Васил и Мария вече играха“; from five, „и още N“; with none, „Днес играха N
    души“ from 100 players). Left half-way: the dial with the answers so far, „Продължи“ in it, and „Следва въпрос 4
    от 10.“; yesterday's left so just before midnight, while the game lets it be finished (`play.DayGrace`), comes
    first, with its date and „Вчерашният брой. Довърши го до 00:15.“ Come by a shared link: the sharer's face and „Мария позна 7 от
    10. А ти?“ over the dial, the dial with the shared answers.
  - On a national day (`bank.NationalDays`) its name is in the masthead, and the share and the card say it after the
    issue; nothing else marks it. The questions dated to the day come first in its draw, but the issue stays one
    question a chapter, never a themed ten, and those of them on the date have their „На този ден“, as any day's. On
    a name day (the best-known saints' days, fixed or moving with Easter: `bank.DayName`, „Никулден“, „Цветница“) its
    name is there the same way, a national day's first; its draw doesn't change for it (the v7 redesign, 2026-12-09).
  - What waits (`.waits`), under the dial on the stage, a line each with a face or a mark, nothing boxed: a friend's
    answer to the question the player shared („Мария отговори на въпроса ти: знаеше го.“), the facts in pencil that
    come back after the ten („3 факта в молив се връщат след десетте.“), last night's place in Вечерта („Снощи във
    Вечерта: 4-то място от 37.“; first: „Снощи спечели Вечерта.“; no live dot), and the streak only when something
    came of it: what came of the days just missed (told once), or from the evening that it ends at midnight without
    the day. No streak block on the cover: its number is on the result. Nothing at all when nothing waits.
  - A new visitor: the cover and under it „Без регистрация.“ In an app's own browser, one line under the dial: on
    Android „Имаш игра в браузъра? Отвори я там“, a tap that opens it; on an iPhone, where no link can, „Имаш игра в
    браузъра? Отвори я там: ··· → Отвори в Safari“, no button (`coverExit`).
  - Nothing over the issue but what came of the player's own step (a profile signed in to, a game brought here).
    Others' news is Приятели's (its dot for a request since the last look, its line for a friend's yes).
- **The day's result** (Днес once the day is played), on the stage: black (the tenth's, the climb's top) for a good day,
  7 right or more (the v7 mockup), else blue (where the climb began); never pink or fire, where muted words don't
  read. On a big screen the player's own day (1–5) is the left page and the rivals (6)
  the right one:
  1. The cover, played: its masthead, then the score in the middle of the issue's dial (`.result-dial`), the numeral
     in the player's yellow, „от 10“ under it, the dial's ten as they went (✓ on its heat, the tenth turned white; ✕ on
     the pencil's hatch), drawn in round from the top as the result lands (feel.ts); under it what the day left in the
     book („Знаеш 8. Другите 2 са в молив и се връщат след седмица.“, „Знаеш и десетте.“, a close one said: „Един от
     тях беше близо.“; once today's Повторение is played with a fact in ink: „Знаеш 8. Другите 2 са в молив. От
     повторението: 2 от 3 вече с мастило.“) and the streak with today's (`.streak-line`: „30 дни поред“, the number in the
     player's yellow, no icon); come by someone's shared link to that day, a player with friends: „Мария изкара 7 от
     10.“, for the page's life, nothing kept. The dial's ten answered are buttons, each at its own question. The dial opens the day's questions (below). None right: right under the score, „Въпросите“ open
     (`.missed-day`): the first four, each its dashed tile, the question, the right answer (an order, a match, a split
     in lines) and its fact, and „Прегледай въпросите“ under them; no word of praise; each on pencil's grey, as the book has it. A best grade
     risen, the big moment, right under the score, on paper: the seal set large beside „Нова оценка“, the chapter and
     its grade („История · Много добър 5“), what made it („Вече знаеш 50 факта по история.“), and other grades risen
     with it in a line.
  2. The action: on the first results (a guest's first day, a game just brought here), keeping the game and being
     reminded, right under the score; in an app's own browser, the way out to the phone's browser; while facts in
     pencil are back (Повторение), they (`recallGo`: „Три факта в молив се връщат. Познаеш ли ги, влизат с мастило.“,
     „Повтори трите факта“).
  3. The day's card as it goes (`.share-card`, drawn as `internal/card` draws it: the question the link carries, how
     many know it on its dial or the sharer's own day while too few have answered, the question on paper, „Мария го
     знаеше. А ти?“; a link with none, its picture), and „Изпрати“ under it, a slab while it's the one action, else an
     outline; on a name day „Днес е Никулден: прати го на някой Никола.“
  4. „Прегледай въпросите“, an outline. No card of what the day wrote in the book: the line under the dial says it
     (the v7 mockup), and a grade risen is the paper at 1. Yesterday's issue finished after
     midnight: today's under it („Брой 30, петък, 11 декември, вече излезе.“, „Към днешния брой“).
  5. Nothing of tomorrow (no „Утре“ card: the result is the day's).
  6. „Днешните съперници“ (`.rivals`, `rivals()`): each friend who played the day, best first, on one sheet of paper
     (`.match-list`): the first name in the display face (a link to their page), their face, the player's score against
     theirs („7:9“, the player's in dark gold) and under it who won: „Победа“, „Загуба“, „Равно“, and, equal in right
     answers, why („Загуба · Мария е по-близо до числото“: the board's rule). The first row opens to the ten side by side
     (`lanes()`: „Ти“ and the friend, ✓ or ✕ each, those they differ on underlined in gold); every row opens and closes
     to them (a `details`). With no friend played: why (no friends yet: „Още нямаш приятели. Добави приятели и всеки
     ден ще виждаш как се справят.“, „Добави приятели“ a link to Приятели; come by someone else's link to that day,
     the sharer as the day's rival (their name and face, the two scores, the ten side by side) and under it
     „Добави Мария в приятели“ („Покани човека, който ти прати връзката“ for „Някой“), a quiet line, „Ще види поканата в
     Приятели.“, then „Поканата е изпратена. Ако Мария я приеме, ще сте приятели.“: the request names nobody to its
     sender (DECISIONS.md, Friends); else „Още никой от приятелите ти не е играл днес.“). Under the sheet, with a
     crowd, „Средно за България днес: 6,2“ (always to one decimal: „6,0“); the friends who haven't played („Деси,
     Тодор и Ивана още не са играли.“; one: „Днешният брой още чака Деси.“) with „Прати им въпроса“, the day's link
     sent as „Изпрати“ sends it; Вечерта tonight (`eveLine`: its red dot only while it's live); the player's place in
     one line, „В България: 312-о място от 2418“, from two players; and at the foot one ask at a time: a group come by
     its link first, else the reminder's (a guest's by mail keeps the game too), none when neither is asked. Nothing of a board of everyone: no list, no tabs, no page. Never for yesterday's issue finished late,
     and never before the day is played: Днес is then the issue alone.

  Everything else is in the questions' dialog, opened by „Прегледай въпросите“ (`.review-go`: on the player's own
  page, never under the rivals), and by a tap on the dial.
- **The questions gone over** (`reviewSheet()`, `.review-sheet`): one dialog for every game (the day's issue,
  Повторение), on the game's sheet: „Въпросите“ and „Затвори“ at its head, which stays as the questions scroll under
  it; under it whose they are („Брой 11 · 22 ноември · 7 от 10“, „Повторение · 2 от 3“); then a card a question: its
  number and its chapter's chip (`chip()`), how it went with its sign (never a true-or-not's answer: „✓ Точно“ in ink, or „✓ Вярно“ for a number near enough but not spot on, as
  the run says it; „✕ Грешно“, „◩ Близо“, „– Без отговор“ quieter), the question, the answers as given with the right one, how others answered, the
  fact, and „Нещо не е наред с въпроса?“. On a phone it never takes the whole height: the page shows
  over it, and a tap there puts it away. Never a list in the page.
- **What a tap led to is marked for a moment** (`.lit`): the question a tile opened the dialog at, the facts the
  day's ink opened a chapter at. A soft tint of its chapter's colour over it, held a moment and faded out in about a
  second and a half; nothing moves. With less motion it shows as long and goes at once, with no fade. A chapter reads
  the facts from its address once (`?fact=<id>`, one for each), opens on the page that holds them, the first of them
  in sight, and the address becomes the chapter's own: a reload or the way back marks nothing.
- **Алманах:** a book on the stage's night blue (`onStage("book")`), its leaves paper (`.book-leaf`, ink on
  `--paper`, a hard shadow of `--deep`). The left leaf is its title page: the face (a button: a tap gives another
  nobody has, at once, fading in, as many times as the player likes, ↻ on its corner, on a phone always, on a big
  screen as the pointer comes over it; never a seal on it), „Алманахът на“, the name in the display face, the
  @username, and three numbers: знам, в молив in grey, дни поред (what the week forgives is the streak's `title`);
  under them a guest's slip („Играта ти е само на това устройство. Запази я с имейл · Имаш профил? Влез“) and
  „Настройки“, quiet; a visitor's says how ink is written. Then „Съдържание“, a line a chapter: its seal, its name in
  the display face, dots to the right, its grade in words („Добър 4“, its column empty before a first) and its ink,
  big, always at the line's right end. The right leaf is the chapter last written in, its head and four latest
  entries, „Цялата глава ›“, and the book's fore-edge down its side, a band a chapter, as thick as its ink; a book
  with nothing in it, its first page and „Изиграй днешния брой“. On a phone the two leaves are one under the other;
  from 56.25rem a spread, a shadow at the spine. No bars, no list of past games, no statistics of one's answers.
  The chapters in their numbers' order (Глава 1, 2, …), always: a book's contents, never resorted.
- **Повторение** (`/recall`, `recall()` in screens/play.ts): the facts in pencil back a week or more after they were
  last met, three at most, the longest waiting first, on pencil's grey stage (`onStage("pen")`): the count, then the
  questions as the day's are asked (Play), each with the day it went into pencil („В молив от 29 ноември“); right,
  „Сега го знаеш!“ and „Вече е с мастило“ over the fact in ink; missed, „Пак не е това“ and „Остава в молив още
  седмица“ over it in pencil. It has no end of its own: its last question's „Виж деня си“ goes back to Днес, whose
  result says under the dial what it inked („От повторението: 2 от 3 вече с мастило.“) and tells its news (a grade
  risen) once. A miss in the issue says „В молив“ and „Повторение след седмица“. Opened with nothing due, its start
  says why, with no „Започни“: before the day's ten, „Първо изиграй днешните 10. Повторението идва след тях.“ and
  „Играй днешните 10“; after them, „Днес няма какво да повториш.“ and „Към Днес“.
- **Вечерта** (`/evening`, screens/evening.ts), the live hall at 21:00, on the night's stage (`onStage("night")`: near
  black, its hard shadows dark red, lit red from the middle), red only for what's live (`.live`, a dot that pulses
  on the hall's page alone).
  The masthead is live („● Игра на живо · Четвъртък, 21:00“) while the hall is open or the game on, plain otherwise,
  the day alone („Четвъртък“): the time is said once, where it counts. Shut: „Вечерта“ big, its one line („Цяла
  България, в една зала. Всеки кръг половината продължават, до финал на двама.“), the paper disc with the time („21:00
  / тази вечер“), „Залата отваря в 20:50, след 10 ч 36 мин.“, and Вечерният брой on paper (`.eve-paper`; „Никой не го
  знаеше.“ at none) for one who has played the day. One who hasn't sees the hall all the same (shut, open, playing),
  under it „Залата е за изигралите деня. Изиграй днешните 10 и влез.“ (playing: „Играе се сега. Изиграй днешните 10 и
  гледай до края.“) and „Играй днешните 10“ a paper slab. Open (from 20:50): the hall (`.hall`), big faces (48 px, 56
  for twelve or fewer) overlapping in two staggered rings round a large paper disc (one ring, for a few), each sitting
  down as it comes, the player's own first, at the top, ringed in gold, the rest spread round by the golden step
  (`seatAt`: those still in first, so a cut thins the hall evenly), the disc counting down („4:12 / до началото“), and
  who is in („Мария и Калин са в залата“, or „В залата сте 37.“). A question has the screen to itself on every screen
  (no frame, no places): the bar the page's width (the cross, „● Вечерта · Кръг 2 от 5“, the seconds), the faces
  still in (24 at most, the player's first in gold), „19 продължават · половината минават в кръг 3“, then on a phone
  the question with its answers at the foot, on a big screen the question on the left and its answers on the right
  (`.eve-q-grid`). The answer picked is ringed in ink and lifted until the hall's answer comes; then marked as the
  day's run marks them, the verdict under them („Вярно.“). One watching (out, or come after 21:00) has the answers
  flat and dimmed, „Гледаш“ where the verdict goes. The cut, under the frame again: „Продължаваш. Отпаднаха 18.
  Следва кръг 2.“ or „Отпадна в кръг 2. 12‑о място от 37.“, the hall again with those out greyed; before the final,
  „Финал“ and the two faces large. The end: the place big („4‑то“, „място от 37“), under it the player's own face in
  gold; the winner beside their face, „Спечели Елена.“; the winner themself a moment of their own (the face larger, in
  a gold glow, „Ти спечели Вечерта.“); „Утре в 21:00“ and „Към Днес“. Too few at 21:00: „Тази вечер в залата си само
  ти. Утре в 21:00 — доведи приятел.“, the faces that came round „1 / в залата“, and „Сподели залата“. Called off:
  „Тази вечер играта не можа да започне.“ (or „спря по средата.“) „Грешката е наша.“, the hall's faces round „21:00 /
  утре“. A seat the page couldn't take for the player says why over the page, and it tries again by itself.
  On Днес: the result's line under the rivals (`.eve-line`: „● Вечерта“, when; from 20:50 „Залата е отворена“, then
  „Играе се сега“; over, it goes: the result says nothing of tomorrow), and on the next day's cover „● Снощи във Вечерта: 4‑то място от 37.“
- **A chapter:** one leaf of the book, „‹ Съдържание“ over it: its head (the seal, 64px; „Глава 3“; the name; „Много
  добър 5 · 50 знам · 2 в молив“; a rule under it), what's left to the next grade in a line („Още 15 факта с мастило
  до Добър 4.“, none at Отличен), then its facts, the latest first: ink ruled down the left in the
  chapter's colour, pencil dashed in grey and lighter. An entry reads in the order it was lived:
  the dateline, the question small and muted (a kicker), the answer as the headword (big, bold) between it and the
  fact, then the fact in body text; a statement has no question, its headword right under the dateline; an answer of
  parts a line each. A picture question shows its picture (a choice of pictures, its answer's) beside the question and
  headword, its whole shape (88px wide on a phone, 112px on a big screen), the fact running on beside it (no hole
  under the headword), credited in the entry's small text; a tap
  („Виж снимката голяма“, a magnifier for a pointer) shows it on a sheet as large as the screen holds it, whole, its
  biggest file, the headword its title and its credit under it (no zoom, no gallery). One
  column on a big screen too, 44rem at most, the head at the left: a book reads top to bottom, the latest first
  exactly, and one column leaves no hole beside a tall entry (two across did; columns or masonry would read down then
  across, and reshuffle as a page comes in). Thirty a page: „По-нови“ and „По-стари“
  either side of „Страница 2 от 4“ (at large text that on a line of its own, the two under it), each off at its end, each page a link of its own (back is the page before;
  owner, 2026-11-23). From ten facts, a search over them („Търси факт“); fewer are read at a
  glance. What a search found is marked in each entry (its question, headword and fact) in a soft tone of the
  chapter's colour under the full ink, never split by a soft hyphen. Each entry's dateline says which it is: „Знам го · 20 ноем. · Брой 9“ in ink, „В молив · …“ in pencil.
- **Приятели:** the people (the day's board is Днес's; duels went on 2026-12-09, DECISIONS.md), on one page with no
  tabs, one column on a big screen too, on the day's blue (`onStage("h1")`), everything paper rows on the stage. Top to
  bottom: „Приятели“ huge (`.page-h`); who asks to be friends, rows on one sheet of paper (`.asking`: the name and the
  face after it, a way to their profile, „Иска да сте приятели.“ under it, or „… По връзката ти от Брой 13.“, then
  „Приеми“ a slab and „Откажи“ quiet); a friend's yes, once, on a paper slip (`.notice`); „Всеки приятел, който изиграе
  днешните 10, ти е съперник за деня. Всеки месец започва от нула.“; the month on a sheet of paper (`.month-sheet`): a
  head „Декември · Този месец · Днес“, then a line each friend, those who played today first, best first: the full
  name, the face after it (a way to their profile; the @username only where two share a name), the month as days won :
  lost (yours gold, „—“ before a day together) and today's „9 от 10“ or „още не“; „Премахни приятел“ quiet under the
  sheet (while changing, „Премахни“ in each row, „Готово“). With none yet, the sheet says „Още нямаш приятели тук.
  Добави някого по потребителско име или имейл.“ A visitor, or a guest who hasn't finished a game, has the sheet say
  „Първо изиграй днешните 10. После добави приятели по потребителско име.“, „Играй днешните 10“ a slab under it, and
  nothing more. Then „Групи“ (`.section-h`): a paper card each (`.group-card`, a chevron): the name, „6 души · мама
  води декември с 51 верни“ („ти водиш…“, „Мария и Иво водят… с по 47 верни“, „през декември още никой не е играл“),
  „Нова група: връзка за чата“ outlined (a sheet: „Как се казва групата?“, „Направи групата“; a name of letters,
  digits, punctuation, quotes and one emoji, 24 at most), „Който отвори връзката, става приятел с всички в групата.“
  Then „Добави приятел“: one field, „потребителско име или имейл“, „Добави“ outlined, what it says under the field
  (a name typed: „Търси се по потребителско име (например @elena) или по имейл, не по име.“; asked back: „Сега сте
  приятели с Ана.“; asked twice: „Поканата до Ана още чака отговор.“; by email „Писмо не пращаме.“ and „Сподели“: today's
  issue and the player's username), the player's own under it („Твоето потребителско име е @ivo.“); then „Изпратени
  покани“, rows on paper, „Отмени“ quiet; one by a shared link names nobody, „Който ти прати връзката към Брой 13“. A
  friend removed only after a sheet asks „Премахваш ли Иво от приятелите си?“, „Премахни“ and „Отказ“.
  A group's page (`/groups/<code>`, screens/group.ts, on the blue too): „‹ Приятели“ (for one in it), its name huge,
  the line, its members on the month's sheet („Декември · Верни · Игри“, a place for each who has a right answer,
  first names, „Ти“ in gold), „Прати връзката в чата“ a slab (where the browser can't share: „Връзката е копирана.
  Постави я в чата.“, or the link on paper to copy), and „Излез от групата“ quiet (a sheet: „Излизаш ли от
  „Семейство“?“, „Приятелите ти от групата остават.“, „Излез“). Come by its link and not in it: on paper the line and
  what joining does, „Влез в групата“; nobody yet, or a guest who hasn't played, at once (the group kept from then), „Първо изиграй днешните 10. Групата ще те чака след
  тях.“, „Играй днешните 10“, and the day's result's action is then „Влез в групата“ (`groupGo`, before Повторение). A
  group gone: „Няма такава група“, „Връзката е грешна или групата вече я няма.“ (a code never made and a group all left are one answer), „Към Приятели“. An opened
  rival on Днес says the month under its ten, „Декември: 2 : 1“ (`.m-month`).
- **Another player's page** (`/players/<tag>`, `screens/player.ts`), on the book's night blue: „‹ Приятели“, their
  book's title page (their face, „Алманахът на“, their name, the @username, знам and дни поред, the streak only as it
  is now: never the longest nor an ended one's, nothing while none runs, and not what the week forgives: that's
  theirs), how you stand on a strip of paper (its kicker „Приятели“, „Покана за приятелство“, „Не сте приятели“; as
  friends a line, „Виждате резултатите си всеки ден.“; else a line and its buttons: ask to be friends, answer their
  asking, call it off), and their contents, read only (`contentsLine` with no link). From 56.25rem the title page and
  the strip at the left, the contents at the right. Nobody by that @username: „Няма такъв профил“ said big on the
  stage, a line, „Към Приятели“; a page that couldn't load: why, on a slip of paper, „Опитай пак“. A link to
  oneself, wherever one's name is (a board, the friends), goes to the Алманах (`profileHref`), and one's own page
  opened by its @username is the Алманах too. No way to the page as others see it: it is one's own without what's
  one's own.
- **Настройки** (`/settings`), on the book's night blue: „‹ Алманах“, „Настройки“ big, then a sheet of paper a part,
  its name in the display face: the name and the @username (ruled fields, a refusal said at its field), „Известия“
  and „Звук“ (the game's own switches, ink on paper, gold when on), the email, sign-out, the profile's deletion.
  Where no email may be asked for (an app's browser that reads what's typed: `noEmail`), the title page and
  Настройки offer none, only the line that says so.
- **Pages with little on them** (a page that isn't there, the server's own: privacy, a mail's „no more of these“):
  the way back and the page's name big on the stage, the words on one sheet of paper.

## Colour

Off the stage, Day is on `:root`, and Night replaces it under `prefers-color-scheme: dark`, as the device is set. A
rule never holds a literal colour but `#fff` and `#16132b` on a chapter's colour (which are the same in both themes);
it takes a token.

| Token                      | Day                   | Night                 | Use                                                    |
| -------------------------- | --------------------- | --------------------- | ------------------------------------------------------ |
| `--bg`                     | `#f3f4fa`             | `#0e0c1d`             | the page                                               |
| `--surface`                | `#ffffff`             | `#1a1730`             | cards, answers, the bars, the answer's panel           |
| `--surface-2`              | `#eaecf5`             | `#262243`             | a well: the player's row, a letter's box, a tab chosen |
| `--surface-3`              | `#dfe1ee`             | `#312c54`             | a pressed key, a disabled action                       |
| `--ink`                    | `#16132b`             | `#f5f3ff`             | text, numerals, right (filled), the pips done          |
| `--ink-2`                  | `#47445f`             | `#cdc9e6`             | secondary text                                         |
| `--ink-3`                  | `#5d5a77`             | `#a7a3c6`             | kickers, meta, labels                                  |
| `--grey`                   | `#66637f`             | `#9a96bb`             | a fact met, in grey                                    |
| `--line`                   | `#dadced`             | `#34305a`             | hairlines, tracks                                      |
| `--line-2`                 | `#8a87a6`             | `#7f7aa8`             | control lines: an answer's 2px frame, a pip to come    |
| `--action` / `--on-action` | `#16132b` / `#ffffff` | `#f5f3ff` / `#16132b` | the one action                                         |
| `--on-sheet`               | `#16132b`             | `#16132b`             | text on a chapter's colour                             |
| `--danger`                 | `#b3261e`             | `#ff8f80`             | something gone wrong, a step that can't be undone      |
| `--gold`, `--petal`        | `#e0a81e`, `#16132b`  | `#e0a81e`, `#f5f3ff`  | the mark's petals                                      |

**The chapters** each have three colours, set as `--tv`, `--td` and `--ts` by `.ch-<chapter>`:

| Chapter    | Vivid `--t-` (both) | Deep `--d-` day / night | Sheet `--s-` night |
| ---------- | ------------------- | ----------------------- | ------------------ |
| general    | `#ffc21a`           | `#8a5d00` / `#ffc21a`   | `#cc9b15`          |
| science    | `#22ccc4`           | `#00777a` / `#22ccc4`   | `#1ba39d`          |
| history    | `#ff6b4a`           | `#c33a1c` / `#ff7f63`   | `#e05e41`          |
| geography  | `#4b90ff`           | `#1f5fd6` / `#6aa3ff`   | `#427fe0`          |
| movies     | `#e863e6`           | `#a52ba6` / `#ec7eea`   | `#cc57cb`          |
| music      | `#9a82ff`           | `#5a43e0` / `#a893ff`   | `#8873e0`          |
| sports     | `#ff9a2e`           | `#ad5300` / `#ff9a2e`   | `#cc7b25`          |
| technology | `#a3db2e`           | `#4c7700` / `#a3db2e`   | `#82af25`          |
| literature | `#ff77ae`           | `#c42d6c` / `#ff89b9`   | `#cc5f8b`          |
| nature     | `#33cf7a`           | `#0f8148` / `#33cf7a`   | `#29a662`          |
| mix        | `#c9c4de`           | `#4a4766` / `#c9c4de`   | `#a19db2`          |

- **Vivid** is a tile, a seal, a glyph's ground, and a large sheet by day; **deep** is a line or a word in the
  chapter's colour on the page (a hollow tile's outline, the seal's fine edge by day); **sheet** is a large sheet by
  night: 20% darker for the light chapters, 12% for История, География, Кино and Музика, so that the dark ink on it
  holds 4.5:1.
- **Contrast** (`contrast.test.ts`, both themes): text 4.5:1 on `--bg`, `--surface` and `--surface-2`; `--line-2`
  3:1; the ink on every chapter's sheet 4.5:1. `e2e/a11y.spec.ts` checks text with axe.
- A chapter's art takes its vivid as `--tone`; art drawn on white (a glyph, a tile, the seal's core) keeps the day's
  inks by night too.

## Type

- **Faces:** Sofia Sans 400–900 (`--font-sans`) for everything, and Sofia Sans Extra Condensed 600–900
  (`--font-numeral`) for the numerals that matter, tabular. Our own files in `web/src/fonts`, each cut into a file for
  Bulgarian and one for the rest (`subset.sh`, `fonts.test.ts`); never a font from another host. With `lang="bg"`,
  Sofia Sans draws the Bulgarian letter forms (д, л, т): keep them.
- **Scale** (phone / big screen; display type grows at half the rate the text does, Large text):

  | Role                                 | Size                         | Weight                        |
  | ------------------------------------ | ---------------------------- | ----------------------------- |
  | The date on the cover                | 40–144px by width and height | display italic 900, line 0.86 |
  | The score                            | 128px (34vw at most) / 192px | numeral 900                   |
  | A big figure (streak, ink, tomorrow) | 48–52px                      | numeral 900                   |
  | The question's number in a run       | 32px                         | numeral 900                   |
  | `h1`                                 | 32 / 44px                    | 900, −0.01em                  |
  | The question                         | 26 / 38px (18px under 620px) | 900                           |
  | `h2`, a section's heading            | 22px, 20px                   | 900                           |
  | An answer                            | 18px                         | 800                           |
  | Body (a fact)                        | 17px, line 1.45              | 500                           |
  | A note: a sentence under a thing     | 14px, line 1.4 (`--t-note`)  | 600                           |
  | A label: a short meta line           | 14px, line 1.3 (`--t-label`) | 700, `--ink-3`                |
  | A compact card's fine print          | 13px, line 1.3 (`--t-fine`)  | 600                           |
  | A kicker (`.kicker`)                 | 12px                         | 800, capitals, 0.12em         |
  | „ти“ beside the player's own         | 12px                         | 800, capitals, 0.08em         |
  | The name in the bar                  | 15 / 17px                    | 900, capitals, 0.2em          |
- **Case:** sentence case everywhere; capitals only through `.kicker`, „ти“ and the wordmark.
- **Under the body's size, a role, never a look of its own:** a note, a label or fine print (the tokens above); a
  control's words (a tab, a chip, „Назад“) 15px 800; a number's unit beside its figure („от 10“) and a picture's tag
  (12px) are the only others, and nothing is under 12px (`type.test.ts`). A link in a sentence takes the sentence's
  size. Weight says the role, not emphasis: 500 reading, 600 a note, 700 a label, 800 a control, 900 a title or a
  name. No italics; underline only on a link.

## Shape and space

- **Radii:** 10px (`--r-1`, a letter's box), 16px (`--r-2`, an answer, a button, a row card), 24px (`--r-3`, a card, a
  sheet). Glyphs are rounded tiles, their corners 28% of their size (a card's corner, small); faces and seals are
  round.
- **A box in a box sits evenly:** a letter's box in its answer, the player's row on a board's card, as far from the
  edges it's near as from each other (an answer's height sets its padding, `--row`: `.option`); a well that meets its
  card's corner has the card's corner drawn that far in (the card's 24px, 8px in: 16px).
- **Space** on a 4px base (`--space-1` … `--space-7`: 4 · 8 · 12 · 16 · 24 · 32 · 48); the page's gutter is 16px on a
  phone, 40px on a big screen; the page is up to 1260px (`/admin` too); a long read in it up to 45rem.
- **Cards** (`.card`, `.rows`) are white surfaces on the page; rows have a hairline between them and are 48px or more.
  What's on a surface starts 16px in from its side, on every card, list and box alike, so that cards one under
  another share their edge: a card 16px all round, a small box (a notice, a request, a row to tap) 12px over and under
  its words.
- **Depth:** the primary action is raised by a 4px shadow below (`--lift`); the answer's panel docked at a phone's
  foot casts a soft shadow up. Nothing else.
- **Touch targets** are at least 44px; anything drawn smaller gets its room around it (`e2e/layout.spec.ts`).
- **Focus:** one rule for everything (`:focus-visible`): a 3px ink outline, 2px off the edge.

## The pieces

- **The sheet** (`leaf()` in `ui.ts`, `.leaf`): a chapter's colour (`--ts`), the dark ink on it, round corners. With
  `{ next }` its corner is turned (`.folded`, `.fold`): the back of the sheet lighter, a fine shade on its edge, and
  under it the next sheet's colour (`.leaf-next`) — the issue's cover and the chapter cards only.
- **The glyph** (`glyph()`): a chapter's art on a white rounded tile, without the art's round ground (the tile is its
  ground; the seal's core keeps it). **The chip** (`chip()`): the glyph and the chapter's name on a white pill.
  Wherever a chapter's colour is, its glyph is.
- **The tiles** (`tiles()`): the day's ten in their chapters' colours, a glyph on each. Right: filled, the glyph on a
  white rounded tile. Близо: the upper left half in the chapter's colour, cut on the diagonal (◩, never the left half,
  which reads too near a full one), the lower right hollow, the glyph straight over both, a 2.5px outline in the deep
  colour. Wrong: hollow, a dashed outline, the glyph faded. A void one dashed and empty; one to come a quiet well. On
  the score's sheet a hollow or half one is see-through (a faint wash of white, its line the sheet's ink, faded), never
  brighter than a right one; under 22.5rem its ten are two rows of five, as the share's card has them. They read at
  28px. **The small squares** (`mini()`, 10px): a friend's or a board's row, in ink: full, the diagonal half,
  empty; told apart by fill, never by colour, and nothing drawn inside them (unreadable at 10px). A day has one close
  answer at most (the hard number), so one ◩ at most.
- **The pips** (`.trail`): a run's ten, a bar each: done right filled in ink, близо half, wrong hollow, the one asked in
  its chapter's colour and ringed, the ones to come quiet with a `--line-2` edge.
- **The seal** (`seal()`, `seal.ts`): a chapter's grade drawn, a teacher's mark: wax in the chapter's colour, its lip
  in beads, a darker disc pressed in it and the grade in white, italic, in the display face, a hard shadow under it.
  Before a first grade, an empty ring dashed in the text's colour. 24px at the least.

  | Grade         | Level | Ink from |
  | ------------- | ----- | -------- |
  | Среден 3      | 1     | 5        |
  | Добър 4       | 2     | 20       |
  | Много добър 5 | 3     | 50       |
  | Отличен 6     | 4     | 150      |

  A grade is written with its number held to its word by a no-break space („Много добър 5“). How far towards the next
  grade: on a chapter's leaf a line („Още 15 факта с мастило до Добър 4.“), in words only: no bar anywhere (v7,
  2026-12-10). A player's grades are in their Алманах's contents (and so on their page), never beside their name nor on their avatar
  (the owner, 2026-11-22: a face, nothing over it). A seal's reward is the seal itself: it unlocks nothing.
- **The ladder** (`ladder()`, `.ladder`): a chapter's four grades in a row, each its seal and its words; the one reached
  ringed in ink, its words heavy; those to come faded. On a grade risen. Sized by the ladder's own width (a container
  query), so that under 24rem only the reached one is named; every seal stays.
- **Buttons:** `.btn` (outlined in `--line-2`), `.btn.primary` (the one action), `.btn.danger`, `.link` (`.tap` for a
  finger's height). Fields (`input`) are white boxes with a 2px `--line-2` frame, a button's height. A switch is a
  52 × 30 track, its knob white by day (on: the action's colours). Never a native select, radio or checkbox.
- **Sheets over the page** (`sheet()`, `.sheet`, a `<dialog>`): a surface with round top corners over a scrim, from the foot on a
  phone, centred on a big screen (a name asked for, the share, a way out of a game, the avatars, an entry's picture,
  a game's questions gone over);
  its title's words whole,
  „Затвори“ under it where they don't fit beside it.
- **Names** (`nameWords()`): a name breaks between its words first; a single word wider than its line, and only
  then, at its syllables with a hyphen; figures, which no syllable saves (a name ending in a year), where they must.
  „ти“ stays on its last word's line, never alone. Never cut
  with an ellipsis. Outside the play screen a fact or an entry holds its words the same way (`textWords()`), and an
  email address breaks after its @ or before a dot (`emailWords()`). A chart's axis labels never wrap („10“). A name
  in Latin letters breaks at its syllables too („Maximi-lian“). A name that links to its player is never underlined
  at rest (its row or place says whose it is), and under a pointer underlined whole.
- **What a tap brings up** under it (an ask, an answer: „Нова връзка“, „Добави“, „Изтрий профила“) is scrolled into
  sight whole, clear of a phone's places at the foot (`inSight()`).
- **Rows of players:** `who()` (the avatar and the name), `playerRow()` (a friend's `.friend`, on Приятели); the
  day's rivals are rows of their own (`.match-list`). **Avatars** (`avatar()`): the player's
  face (`art/face.ts`, the Арена's: bold shapes on a dark disc of its own tint, a soft shadow under it, no frame),
  nothing on it; a player gone, a bare disc.
- **What went wrong** is never a dead end: `failure()` says what happened, offers „Опитай пак“ where it can help, and
  always a way on.

## Play

A run (`game/run.ts`) is on the stage, its heat by the question (`onStage`; Повторение on pencil's grey): the frame
steps aside, and the page is the question's alone. On a phone it's a column the screen's height: the head at the top,
then the question, what answers it at the foot under the thumb. From 900px it's two columns, centred, 1080px at the
most: the question (and its picture) on the left, what answers it on the right, level with it, and once answered the
verdict and the fact under the question on the left, beside the answers; the head the page's whole width over both.

- **The head** (`.question-head`): the cross out („Към Днес“: a round button of the stage's deep colour), the pips a
  question each (lime with ✓ right, outlined with ✕ missed, white the one asked, faint the ones to come; Повторение's
  in grey), and the count big in the display face: „4/10“ to the eye, „4 от 10“ aloud. Nothing counts right answers
  in a row.
- **The clock** is the asked pip draining, and nothing more until its last ten seconds (five, for a clock of ten):
  then the red chip „7 с“ in the count's place, its tick heard. Stopped at the tap (the answer is given, whatever the
  line does with it after), and gone.
- **The question** (`.q-head`): its chapter's glyph and „Брой 31 · История“ (Повторение: „Повторение · История“, and
  under it „В молив от 29 ноември“, the day the fact was last met), small capitals in the display face; a true-or-not
  „Вярно или не?“; then the question, white and big (`.q-text`), whole where what answers it and „Готово“ fit the
  screen under it (or its own column, beside them); else, while it's asked, cut at a whole word with „…“ (a tap on it
  reads it all; answered, it's whole again). A picture under it gives up its room first, never under 120px; its credits
  after the answer, on one line („Снимки: …“, an author once for all of theirs).
- **Answers** (`.option`) are paper on the stage, 60px rows with a hard shadow of the stage's deep colour, the letter
  in a box (А–Г; keys 1–4, or the letters, answer on a computer, never drawn on a button). No focus ring before a tap
  (only `:focus-visible`, the keyboard's). A true-or-not is two big words side by side; a number is typed on the
  game's own paper pad with „Готово“ in its corner; an order's rows are picked up and put down or dragged; pairs are
  two columns joined by a line, the right one taking its left one's letter; a split's cards go left or right. The
  answer picked is ringed in ink and lifted until its verdict comes, as Вечерта's is.
- **Answered:** the right row lime edge to edge with its ✓ (its letter on the lime), the player's wrong one paper with
  ✕, its words struck through (never the letter: it isn't the answer), the rest faint. An order says each row's place
  („мястото му е 2-то“); pairs, the right pairs and what the player gave; a number, the answer big on lime with the
  player's „Ти: 1990 · на 2 години“ under it, and under the fact „Как гадае България“: a chart of the guesses, the
  answer's bar lime, the player's gold, those beyond the range a guess scores in on a hatched bar at its end („под 40“,
  „над 60“): every guess the line under it counts is drawn, „Ти си по-близо от 60 % от България.“
- **The verdict** (`.q-said`), over the fact: a fixed set in the display face, big, never an answer's own word:
  „Точно!“, „Вярно!“ (a number near enough to count), „Близо“, „Не е това“, „Времето изтече“; in Повторение
  „Сега го знаеш!“ and „Пак не е това“. Under it the crowd's line („75 % от България го знаят“), or Повторение's
  („Вече е с мастило“, „Остава в молив още седмица“), or a question given up's („Излезе, без да отговориш.“). An
  answer given in time that reached the server past the time it takes one in (`play/late.go`) is „Не стигна“,
  „Отговорът ти не стигна до нас навреме.“, no answer marked as the player's: never „Времето изтече“ for an answer
  tapped in time.
- **The fact** (`.q-fact`): ink is a paper card with the chapter's colour down its left edge, „Знаеш го · История“
  and „+1“ on a tab, the answer in words where a few words hold it, on a question of the date „На този ден.“ and what
  happened, then the fact. A miss is pencil: the card hatched grey, „В молив · История“ and „Повторение след седмица“.
- **„Напред“** is a paper slab in the page's flow under the answers, never a sheet stuck over them; nothing moves on
  by itself: the game waits for it (or Enter). Pressed, it stays pressed and fainter until the next question comes.
  On the last question it says „Виж деня си“: the day's ten go to the
  result, Повторение back to Днес (it has no end of its own). The page moves for an answer only as far as „Напред“
  needs to be in sight under the answers, the right row and the player's in sight above it (on a small phone the
  verdict may go up past the screen's top for it, a scroll away), or to bring the verdict back if the page was scrolled
  past it.
- **A laptop, and a phone on its side** (`(orientation: landscape) and (max-height: 30rem)`): two columns under the
  head, the question and its verdict on the left, the answers and „Напред“ on the right, in the middle of the height as
  the question opens. Answered, they stay where they were (`--q-top`) and the rows keep their height: nothing under the
  pointer moves. On a phone on its side the question and the rows are smaller, so a question's answers fit its height.
- **Leaving** while a question's time runs asks on a paper sheet („Остани“, „Излез“); the question left comes back
  first, once, in the run's frame: „Без отговор“, its answer marked, its fact in pencil, „Напред“.
- **Offline:** the answer is sent again by itself, every second or two, for as long as the server takes it as given in
  time, whether the browser knows the line is down or not (a server restarting, a phone between masts); a moment in,
  the line under the answers says what's wrong, as it is: „Няма връзка със сървъра. Пращаме отговора ти пак…“, the
  server's own trouble „При нас има прекъсване. Пращаме отговора ти пак…“ (never the player's line for it), and past
  that time „Отговорът ти не стигна до нас навреме.“ Nothing to tap: it goes by itself. A step between questions that
  doesn't get through says so with „Опитай пак“ on paper.

## Fit and large text

- **Fit** (`e2e/layout.spec.ts`, at 320 × 568, 375 × 600, 390 × 664 and 1366 × 900, by day and by night; every kind of
  question at its longest in the sample bank, and beside them the real bank's longest orders, pairs, choices, clues,
  numbers and groups and its longest choice under a portrait where it's here (`private/`; CI has only the sample),
  answered right, wrong and close: `e2e/kinds.ts`, `e2e/bank.ts`; and a phone held either way, 375 × 812, 320 × 568
  and 812 × 375, at the usual text, half as big again and twice it): nothing scrolls sideways; Днес shows „Играй“
  whole and high; from 375 × 600 (and on a phone on its side) a question shows every answer or its pad and its action
  whole; at 320 × 568 every control is a scroll away, under nothing, the first answer in sight; where the page scrolls
  while it's asked, the question is cut, its picture at 120px first; once answered, „Напред“ in sight in the page's
  flow under the answers, nothing over it, the right row lime and with the player's in sight over it where the screen
  holds them; on a laptop the verdict beside the answers; a row's sign never on a line of its own, nor a punctuation
  mark.
- **Large text:** the text grows with the browser's or the phone's setting (up to twice); the game has no size setting of its own. Everything is
  in rem from `<html>`; display type grows at half the rate (half px, half rem) and a big numeral is capped by the
  screen's width or height. One-column grids are `minmax(0, 1fr)`; a row of things wraps. `lib/prefs.ts` puts `tight`
  and `tighter` on `<html>` when the column holds few words, and rows give way to columns there. With `tighter`, an
  order's or pairs' line on how to answer is read, not shown (the first rows show over „Готово“). With `tight`, the
  places' bar at a phone's foot grows at most a quarter, so „Играй“ stays over it; Днес's date and dial are sized by
  the screen, not the text. A media query's rem
  is the browser's own size, so a short screen is a phone on its side only with `(orientation: landscape)` too, and any
  short wide window is laid out as one, with a mouse as with a finger (a laptop at 200 % zoom is 640 × 400).
  `e2e/layout.spec.ts` holds it at every size above.

## Motion

- **At most 400ms an animation;** two big moments (DECISIONS.md): a best grade risen (the seal set large, `rankup`)
  and ten of ten (the mark drawn petal by petal); on the rare day both come, both show, each told as it is. A right answer pops (360ms, to 1.04), a wrong one shakes once (320ms, 4px); an
  answer comes into place in one movement (240ms, `settle`); a pip lands (200ms).
- **A result lands, once** (`feel.ts`): the tiles fill one by one with a pluck on the scale for each right one, and
  the score lands; a tap jumps to the end; never again on a reload.
- **No ambient motion,** no confetti. **Less motion** (the device's `prefers-reduced-motion`, and only it: the game
  has no switch of its own): the pops, shakes and steps stop; the clock and the count before a run still move, as they are information.

## Sound

Made in the browser, in code (`feel.ts`, `lib/sound.ts`): one key (D major pentatonic), the motif D–A–F♯–D as bells
for the end of a game, a wooden pluck for the player's touches, a soft thud for a wrong answer (never a buzzer), a
short beep for the clock's last seconds. One sound per moment, only game moments; on by default, one switch in
Настройки.

## Pictures

Drawn by hand as paths (`art/pictures.ts`), placed with `picture(id)`, loaded as a file of their own: a picture per
chapter (its glyph), the book, Рила for България, the flame. One style:
flat shapes with depth, lit from the top left, no outlines, painted from one tone in its inks (`k0`–`k5`, `kw`, `ks`,
`kh`, `kt`). Art never changes the rules. A new picture is checked at its smallest (24px) in both themes.

Every picture is drawn to one sheet, so that none stands out as another hand's:

- **One light**, from the top left: a highlight up left, a shade down right.
- **Filled shapes, never outlines.** A stroke is only what is a line in life, round-ended, 1.2 wide or more.
  Symmetric parts are drawn once and mirrored; only the light is one-sided.
- **A glyph** is one object, upright, within the ground (30 from the middle), in the chapter's tone with its dark and
  white, never pale on pale; a highlight up left, a shade down right.

Look at all of them together after changing one: 200, 64, 40 and 32px, by day and by night.

A player's face isn't one of these: `art/face.ts` composes it from numbers (one of 24 compositions laid out by hand,
two or three of the stage's bright colours, a turn, the disc's tint), so that no two players' are alike; face n is
the same forever (`face.test.ts`).

## The share

- **The text:** „АЛМАНАХ · Брой 42 · 8/10 · серия 23 дни“, the name first (seen without its preview, it says what it is; the streak from three days; on a national day its date and name after
  the issue, „АЛМАНАХ · Брой 112 · 3 март · Освобождението · 8/10“), the squares ■ right, ◩ близо (U+25E9, the upper left half, as the tiles), □ not, and the
  link whole, „https://almanac.bg/d/…“, so that every messenger links it (`game/share.ts`). The text says no name.
- **The link is a question** (DECISIONS.md): one the sharer got right, the hardest of theirs that reads without its picture. Its card
  (`internal/card/question.go`, `/card/<issue>-<link>-<known>-<name>.png`, drawn anew when the day's percentage moves):
  the stage's night with a gold glow, the dial left (its ten segments, as many lit in the chapter's tone as tens in a
  hundred know it, grey with no number; the chapter's glyph on a paper disc in the middle, almanac.bg under it); right,
  the mark with „АЛМАНАХ · 6 декември“, „Само 41 % знаят“ big in gold (no line under 100 answers), the question on a
  paper slab (its text shrinks to fit five lines), and a lime tick with „Мария го знаеше. А ти?“. Never the answer.
  Its preview's text is the question.
- **The link's question, opened** (`game/link.ts`, `game/run.ts`): the run's first question, with the dare over it
  on the stage, „**Мария** го знаеше. Само 41 % го знаят. А ти?“ (the name bold). Answered, the answer marks and its
  sound plays, then the link's result on the fire: the line big in the display face („Позна го. Знаят го само 41 %.“ /
  „Мария го знаеше. Ти още не.“), the fact as the answer left it in the book: in ink, on paper with its chapter's
  edge and the hard shadow, or in pencil, flat graphite on grey, or on plain paper where the book had it already;
  labelled „Знаеш го · История“ when right, „Запомни го“ when not (the answer in the display face, then the fact), the
  sharer's score and what's left („Мария изкара 7 от 10 днес. Ще стигнеш ли 7 в другите 9?“), and the slab „Играй
  срещу Мария“ („Играй останалите 9“ with no name), „Без регистрация.“ under it for a guest. The run goes on with the
  rest at the second question, the rail counting from it.
- **The day's card** (`internal/card`, `/card/<issue>-<shape>.png`), for a link that carries no question, drawn once, by the server, one look in every theme: the
  picture a shared link's preview shows, and the one the sheet shows and shares. The mark and the name, „Брой 9 · 20
  ноември“ small (on a national day „3 март · Освобождението“ after it), the score big as the result's hero („6 от
  9“: a thumbnail says it at a glance), „Десет въпроса на ден, едни и същи за цяла България.“ under it (the card
  alone, with no title, says what it is), the ten tiles two rows of five (filled with the glyph on a white tile, the
  upper left half, dashed and hollow: they part in grey too), and almanac.bg. No streak, no name, no answer. In the
  same look the site's own picture (`/og.png`): the mark and the name,
  „Десет въпроса на ден, едни и същи за цяла България.“, a day's ten tiles and almanac.bg.
- **The sheet** („Сподели резултата“): the link's card (its question's, else the day's), the text, „Сподели“ (the text with its link, through the device's
  share sheet), „Копирай текста“, and „Сподели картинката“ where the device shares a picture. Never the text and the
  card together: an app given both may keep only the picture (WhatsApp on an iPhone), and the link is the share's
  point.

## Copy

- **Standard Bulgarian,** to one player with „ти“, short plain sentences, gender-neutral („ако броят още те чака“).
  Bulgarian words, not Russian ones, and not loanwords where a Bulgarian word is in common use (`language.test.ts`).
- **Buttons are verbs:** „Започни“, „Продължи“, „Напред“, „Сподели“, „Повтори фактите“.
- **The nouns are a closed list** (DECISIONS.md): Брой, близо, серия, тема, Алманах (глави, факти, мастило, молив), печат, оценка, повторение,
  приятели, класация, споделяне, профил, напомняне. What questions are about is a „тема“; „глава“ only
  in the Алманах itself („Глава 1“ over a chapter's name), never out of the book (`language.test.ts`). A seal's states are a teacher's grades,
  Среден 3 to Отличен 6; „звание“ is not a word the game uses.
- **A chapter's name is in quotes only right after the word „тема“ (or „глава“ in the book):** „тема „История““,
  „Носиш печата на тема „Наука““. Standing alone it's bare: „Печат: История“, „Печатът на История“
  (`language.test.ts`).
- **Copy promises nothing the game doesn't do:** ink is a right answer in the issue, and the book says it as known
  („знам“, „Знам го“, „Вече знаеш 50 факта“: the v7 book, the owner, 2026-12-09); a counter at zero is hidden; an ended streak's number is never named.
- **„със“ before с and з** („със Стефан Баторий“, „със 7“), „с“ before the rest; before a name, a number or anything
  that comes in, through `withWord()` (the server's `withWord` in words.go): `language.test.ts`.
- **Numbers the Bulgarian way** (`formatNumber()`): a space between thousands from 10 000; a decimal comma; „38 %“
  with a no-break space; the minus „−“; a unit after a no-break space; months in lower case. A number and the word it
  goes with („7 от 10“, „3 дни“) never part at a line's end.
- **No emoji in the interface.**

## In code

- **The pieces several screens share** are `web/src/ui.ts`'s exports (a game's own are `web/src/game/`'s): use one
  before making another.
- **Selectors:** a part has its own class (`.status-n`), not a tag under a class; Biome flags the other kind. A class
  nothing names any more goes, with its rules.
- **A class an `e2e/` spec names is a test hook:** grep `e2e/` before renaming or removing one.

## Before a UI change ships

- **Look at it** on a seeded database (CLAUDE.md) as its personas, by day and by night, at 320, 375 × 600 and 390 ×
  664 and at 1366px, and at twice the text.
- **Run the checks:** `npm run check && npm test` (with `contrast.test.ts`), then the browser specs the change touches
  in Chromium, `e2e/layout.spec.ts` and `e2e/a11y.spec.ts` among them.
- **Keep it light:** `go run ./cmd/build` holds the first screen to its budget.
