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
- **Ден and Нощ** don't touch the stage: a page on it is the one look the mockup has, whatever the player picked
  (`:root[data-heat]` sets its own tokens and `color-scheme: dark`, outside the layer). The choice applies only to a
  page not yet redrawn.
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
Профил and Настройки open from the avatar in the bar (`/me`, `/settings`). Each screen holds its budget, in this order **in the HTML** (a big screen
places it in columns, never with `order`: `contrast.test.ts` forbids it; `e2e/layout.spec.ts` holds Днес's).

- **The frame** (`app.ts`, the v7 mockup's): the bar across the top, the page's whole width, holds the rosette (28px)
  and „АЛМАНАХ“ in the display face, italic 900 25px (a way to Днес), at the left; the player's face (36px, `.bar-me`: the way to their Алманах, „Твоят Алманах“, on every page; Профил and Настройки at the Алманах's foot, `.book-me`)
  or „Влез“ (display italic 900 20px, capitals, underlined: the sign-in page, `/signin`) at the right. The three places are words alone, no icons: display italic 900
  19px in capitals, white at 72 %, the one here white and underlined 4px in the player's yellow (`--bar-you`), a yellow
  dot on Приятели while something has come there since the player last looked (a request), gone as it opens. From
  56.25rem (and on any short wide screen: a phone on its side, a laptop at 200 % zoom) they are in the middle of the
  bar (`.places`), 26px apart; on a phone upright in a flat bar across the foot (`.places-foot`), in the stage's dark
  (`--bar`: `--deep`, black on the night; off the stage the blue stage's), spread over it (in the middle 40rem of a
  tablet), and the page ends clear of it (`--foot-h`). The same on every page, on the stage or off it. It
  steps aside in a game (`html.playing`); on a new visitor's cover and on the sign-in page it is bare (`html.bare`):
  the mark where it always is and no places, „Влез“ at the right on the cover, nothing at the right on the sign-in page.
- **Вход** (`/signin`, `signInPage` in `screens/signin.ts`): under the bare frame, „Назад“ (to the page it was come
  from, else Днес), „Влез в профила си“, and the form, nothing else but „Какво пазим и защо“ under it, a quiet link (the email is asked for here; its way back is to Вход): the email and „Прати ми код“, then the code
  (`signIn`, the same steps and words as everywhere a code is asked for). Signed in, back to that page (Днес or Профил
  says what came of it). Every way in by name points here: the bar's and the cover's „Влез“, Профил's „Имаш профил?
  Влез“, a player's page's „Влез“. A player signed in already who opens it lands on Профил; Профил with nobody on the
  device is this page. The forms that keep a guest's game with an email stay where they are asked.
- **Днес** (`screens/today.ts`), on the stage (`h1`): the issue, its action in its dial, the streak.
  - The issue (`.issue`): its masthead between two rules (`.masthead`: „Брой N · сряда“, a national day's name after
    them), the date set large in the display face („9 декември“, `.issue-date`), the issue's dial with „Играй“ in its
    middle, then „Едни и същи 10 въпроса за цяла България“ (`.issue-deck`) and the friends who have played today by
    their first names in the alphabet's order, never how they did („Васил и Мария вече играха“; from five, „и още N“; with none, „Днес играха N
    души“ from 100 players). Left half-way: the dial with the answers so far, „Продължи“ in it, and „Следва въпрос 4
    от 10.“; yesterday's left so just before midnight, while the game lets it be finished (`play.DayGrace`), comes
    first, with its date and „Вчерашният брой. Довърши го до 00:15.“ Come by a shared link: „Някой позна 7 от 10. А
    ти?“ over the dial, the dial with the shared answers.
  - On a national day (`bank.NationalDays`) its name is in the masthead, and the share and the card say it after the
    issue; nothing else marks it. The questions dated to the day come first in its draw, but the issue stays one
    question a chapter, never a themed ten, and those of them on the date have their „На този ден“, as any day's. On
    a name day (the best-known saints' days, fixed or moving with Easter: `bank.DayName`, „Никулден“, „Цветница“) its
    name is there the same way, a national day's first; its draw doesn't change for it (the v7 redesign, 2026-12-09).
  - The streak (`.streak-chip`): the flame (unlit while the day waits: its outline alone, hollow), the
    number (two digits wide, so the words stay put) and „дни без прекъсване“ (one: „ден“), from its first day (owner,
    2026-11-23: a player's second day showed nothing of the first; now „1 ден без прекъсване · С днешния брой серията
    ти става 2.“); under it one line: what came of the days just missed (told once), a day the week forgave, or while
    the day waits what it makes of the streak (`stakeLine`). With no streak running, what came of the days just missed
    is that line on its own, in the streak's place (`.streak-notice`).
  - Under the dial, on the stage, a line between hairlines: the streak.
  - A new visitor: the cover and under it „Без регистрация.“ In an app's own browser, one line under the dial: on
    Android „Имаш игра в браузъра? Отвори я там“, a tap that opens it; on an iPhone, where no link can, „Имаш игра в
    браузъра? Отвори я там: ··· → Отвори в Safari“, no button (`coverExit`).
  - Nothing over the issue but what came of the player's own step (a profile signed in to, a game brought here).
    Others' news is Приятели's (its dot for a request since the last look, its line for a friend's yes).
- **The day's result** (Днес once the day is played), on the stage: black (the tenth's, the climb's top) once the
  last question that counts was right, else blue (where the climb began); never pink or fire, where muted words don't
  read. On a big screen the player's own day (1–5) is the left page and the rivals (6)
  the right one:
  1. The cover, played: its masthead, then the score in the middle of the issue's dial (`.result-dial`), the numeral
     in the player's yellow, „от 10“ under it, the dial's ten as they went (✓ on its heat, ✕ in pencil), drawn in round
     from the top as the result lands (feel.ts); „2 близо“ under it if any; „На десетия въпрос вярно отговарят 14 %“
     (nothing before a crowd: the tenth is always the hardest); come by that day's shared link (or opened it having
     played), „По връзката: 2 от 10“, for the page's life, nothing kept. Ten of ten: the game's mark drawn large above
     the dial, „Всички верни“ under it, in white. The dial's ten answered are buttons, each at its own question. The dial opens the day's questions (below). None right: right under the score, „Въпросите“ open
     (`.missed-day`): the first four, each its dashed tile, the question, the right answer (an order, a match, a split
     in lines) and its fact, and „Прегледай въпросите“ under them; no word of praise. A best grade risen, the big moment, right
     under the score, on its chapter's sheet: „Нова оценка“, the seal set large, the grade („Много добър 5“), what
     made it („Вече знаеш 50 факта по История.“), the ladder from Среден 3 to Отличен 6 (`ladder()`), and other
     grades risen with it in a line.
  2. On the first results (a guest's first day, a game just brought here, an app's own browser): the action, right
     under what the day wrote in the book (3: what keeping the game keeps, in the first screen) — keeping the game and being reminded, or the way out to the phone's browser (a button: on Android
     it opens the phone's browser, elsewhere it copies the link for it; the app's menu named under it, „Или от менюто
     на приложението: ··· → Отвори в Safari“); sharing then stays a quiet link under the dial („Сподели резултата“).
  3. What the day wrote in the book, „Днес в Алманаха“ (`game/news.ts`), on a card: the whole of its ink at a glance,
     „+6 с мастило“ (a tap from the Алманах), and under it the chapters it went to, in the order the issue asked them,
     a row of their tiles (a right answer's, as the score has them), each with its „+1“ (or „+2“; a tap from those facts in its chapter, marked there for a moment: `/almanac/<chapter>?fact=<id>`); „Един от въпросите вече беше в твоя
     Алманах и остава в молив.“; grades risen, their seals and one line, each grade once with its chapters, their names
     the links („Нови оценки: Среден 3 по География и по Технологии и игри.“; one chapter's: its ladder under it). No
     single question picked out of the ten (the day's ten are all a tap away, in their dialog), and no one chapter's
     bar beside the day's whole ink: next to it, either reads as the day's ink.
  4. The action, past the first results: while facts in pencil are back (Повторение), they come first (`recallGo`:
     „Повторение“, „Три факта в молив се връщат. Познаеш ли ги, влизат с мастило.“, „Повтори трите
     факта“), sharing then the quiet link under the dial; else „Сподели“. Over it, the streak as the cover has
     it, lit, with today's in it („30 дни без прекъсване“; owner, 2026-11-23: it grew out of sight).
  5. Nothing of tomorrow (no „Утре“ card: the result is the day's). Past the first results, a guest's ask to keep the
     game and the reminder's ask while reminders are off, a player with a profile's too (a plain button, never a second
     action; three times at most, once a day), in a card of their own with no heading, none when neither is asked.
     Yesterday's issue finished after midnight has today's in their place („Вече излезе.“, „Към днешния брой“).
  6. „Днешните съперници“ (`.rivals`, `rivals()`): each friend who played the day, best first, on one sheet of paper
     (`.match-list`): the first name in the display face (a link to their page), their face, the player's score against
     theirs („7:9“, the player's in dark gold) and under it who won: „Победа“, „Загуба“, „Равно“, and, equal in right
     answers, why („Загуба · Мария е по-близо до числото“: the board's rule). The first row opens to the ten side by side
     (`lanes()`: „Ти“ and the friend, ✓ or ✕ each, those they differ on underlined in gold); every row opens and closes
     to them (a `details`). With no friend played: why (no friends yet: „Още нямаш приятели. Добави приятели и всеки
     ден ще виждаш как се справят.“, „Добави приятели“ a link to Приятели; come by someone else's link to that day,
     „Още нямаш приятели.“ and in its place one `.btn.inline`, „Покани човека, който ти прати връзката“, a quiet line
     under it, „Ще види поканата в Приятели. Кой е, ще разбереш, ако я приеме.“, then „Поканата е изпратена. Ако я
     приеме, ще се появи в приятелите ти.“: the request names nobody to its sender (DECISIONS.md, Friends); else „Още
     никой от приятелите ти не е играл днес.“). Under the sheet, with a crowd, „Средно за България днес: 6,2“ (always
     to one decimal: „6,0“); then, centred, the player's place in one line, „В България: 312-о място от 2418“, from two
     players. Nothing of a board of everyone: no list, no tabs, no page. Never for yesterday's issue finished late,
     and never before the day is played: Днес is then the issue alone.

  Everything else is in the questions' dialog, opened by „Прегледай въпросите“ (`.more`: under the action, on the
  player's own page, never under the rivals), and by a tap on the dial.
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
  `--paper`, a hard shadow of `--deep`). The left leaf is its title page (the avatar, „Алманахът на“, the name in the
  display face, and three numbers: знам, в молив in grey, дни без прекъсване; a visitor's says how ink is written)
  and „Съдържание“, a line a chapter: its seal (40px), its name in the display face, dots to the right, its grade in
  words („Добър 4“, none before a first) and its ink, big. The right leaf is the chapter last written in, its head
  and four latest entries, „Цялата глава ›“, and the book's fore-edge down its side, a band a chapter, as thick as
  its ink. On a phone the two leaves are one under the other; from 56.25rem a spread, a shadow at the spine.
  The chapters in their numbers' order (Глава 1, 2, …), always: a book's contents, never resorted.
- **Повторение** (`/recall`, `recall()` in screens/play.ts): the facts in pencil back a week or more after they were
  last met, three at most, the longest waiting first, on
  pencil's grey stage (`onStage("pen")`): the count, then the questions as the day's are asked; a miss says „Остава в
  молив · ще се върне след седмица“ (`.filed.pencilled`, dashed), a right answer „Записано с мастило“. Its end, on the
  grey too: „Повторение“, the number known now big („2 от 3“), what it wrote in words („Два факта вече са с мастило.
  Един остава в молив и ще се върне след седмица.“), the news of a grade risen, „Виж деня си“, and „Прегледай
  въпросите“ quiet. A miss in the issue says it too, „В молив · ще се върне след седмица“.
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
  what joining does, „Влез в групата“; a guest who hasn't played, „Първо изиграй днешните 10. Групата ще те чака след
  тях.“, „Играй днешните 10“, and the day's result's action is then „Влез в групата“ (`groupGo`, before Повторение). A
  group gone: „Няма такава група“, „Тази група вече я няма: последният в нея е излязъл.“, „Към Приятели“. An opened
  rival on Днес says the month under its ten, „Декември: 2 : 1“ (`.m-month`).
- **Профил:** one column, on a big screen too: the player's face with ↻ on its corner (a phone: always; a big screen: as
  the pointer comes over it, with the tooltip „Друго лице“), the
  name, the @username and under it the streak as it is now, a quiet line, its number heavy, no flame („Играеш от 58
  дни без прекъсване“, „Играе от …“ on another's page; never an ended one's, nothing while none runs; no card of its
  own). No day they started: the streak says how long they've kept at it. What the week
  forgives is no line of the page: the streak's `title`, for a pointer resting on it (that it's used up, only while a
  streak runs); a phone is told it where it matters, when a day missed is forgiven. A guest's ways in one quiet line
  under it („Играта ти е само на това устройство. Запази я с имейл · Имаш профил? Влез“: the first opens its form in
  the line's place, the second is the sign-in page); „Оценки“, and beside it at the right the book's whole ink, the
  rows' summed („47 факта с мастило“, „1 факт с мастило“; nothing at none: ink only, so no second score), one list on
  a card (`sealList()`), a row a chapter with a grade (only those earned), the most ink first, then the bank's order:
  its seal; its name with its
  ink at the line's end („27 с мастило“, the book's count; under the name where they don't fit); under them where it
  stands (`standing()`); a view of the grades: nothing to tap, none ringed, no single chapter's ladder; Настройки
  last. No way to the page as others see it: it is this one
  without what's one's own. No list of past games (a
  game isn't gone over after its day). No duplicate face in the bar's corner on this page. The face is the button: a tap gives
  another nobody has, at once, fading in, as many times as the player likes; no sheet, no list to choose from (62 400
  faces). Never a seal on it. Another player's page (`/players/<tag>`) is
  laid out the same, one column (`profileHead`, `sealsSection`): the same head without a way to change it, their streak under the @username as Профил has it, said of them („Играе
  от 58 дни без прекъсване“; only as it is now: never the
  longest nor an ended one's, nothing while none runs, and not what the week forgives: that's theirs), right under
  the head a card of how you stand: its kicker („Приятели“, „Покана за приятелство“, „Не сте приятели“); as
  friends a line („Виждате резултатите си всеки ден.“); else a line and its buttons (ask to be friends, answer their asking, call it off); the same seals; nothing of one's own
  (Смени, Настройки). A link to oneself, wherever one's name is (a board, the friends), goes to Профил
  (`profileHref`), and one's own page opened by its @username is Профил too (`/me`). Where no email may be asked for (an app's browser that reads what's typed: `noEmail`), Профил and
  Настройки offer none, only the line that says so.

## Colour

Day is on `:root`. Night replaces it under `prefers-color-scheme: dark` unless Day is chosen, and wherever Night is
chosen („Изглед“ in Настройки: `data-scheme` on `<html>`, `lib/prefs.ts`). So each Night rule is written twice:
`:root:not([data-scheme="day"])` under the media query, and `:root[data-scheme="night"]` outside it (`scheme.test.ts`
holds them equal). Never call this choice „Тема“: a „тема“ is what questions are about. A rule never holds a literal
colour but `#fff` and `#16132b` on a chapter's colour (which are the same in both themes); it takes a token.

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
  grade: on a chapter's leaf a line („Още 15 факта с мастило до Добър 4.“); on Профил one component, `standing()`, a
  bar of steps filled for the chapter's ink out of the next grade's (the way halved, and its right end halved again,
  until five or fewer are left, those one ink each: `barOf`), whole at Отличен; under it at the left the grade held,
  bold („Добър 4“; before a first „Още без оценка“), at the right what's left („още 8 до „Много добър 5““), nothing at
  Отличен. With large text the right goes under the left, never cut (`standing.test.ts` holds its colours 3:1). A
  player's grades are on their profile („Оценки“) and in their Алманах, never beside their name nor on their avatar
  (the owner, 2026-11-22: a face, nothing over it). A seal's reward is the seal itself: it unlocks nothing.
- **The ladder** (`ladder()`, `.ladder`): a chapter's four grades in a row, each its seal and its words; the one reached
  ringed in ink, its words heavy; those to come faded. On a grade risen. Sized by the ladder's own width (a container
  query), so that under 24rem only the reached one is named; every seal stays.
- **Buttons:** `.btn` (outlined in `--line-2`), `.btn.primary` (the one action), `.btn.danger`, `.link` (`.tap` for a
  finger's height). Fields (`input`) are white boxes with a 2px `--line-2` frame, a button's height. `.segmented`: tabs
  or a setting's few choices on a well, the chosen one a raised surface, both fully round (pills), of one width unless
  a word needs more (never broken inside one); on a phone the well is the screen's width, its choices sharing it. A
  switch is a 52 × 30 track, its knob white by day (on: the action's colours). Never a native select, radio or
  checkbox.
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

A run (`game/run.ts`) on a phone is a column the screen's height: the head, the pips and the clock at the top (kept in
sight as the page scrolls, smaller once stuck), the question's sheet under them, what answers it at the foot under the
thumb. On a laptop (64rem) it's a spread the page's width (1180px): the head and the sheet (and its picture) on the
left; what answers it on the right, level with the sheet, and the answer right under it, the page moving just enough
to show it whole; nothing over the question.

- **The head** (`.question-head`): the cross out („Към Днес“), what's played („Брой 31“, or the chapter), and the number big: „4/10“ to the eye, „4 от 10“ aloud. Nothing counts right answers in a row.
- **The clock** (`.timer`): a bar under the pips, the seconds at its end; ink and heavier for the last ten seconds;
  gone once answered. Its sound: silent until ten seconds are left.
- **The sheet** (`.q-leaf`, no corner): the chip (and on the day's last question „Най-трудният: число“ beside it), then the
  question. Under 700px of height the sheet is the question with the chapter's glyph beside it (on the day's last, its
  tag; under 620px the chip's glyph alone beside it), so that a picture, a pad or rows fit under it; under 620px an
  answer is 52px. Under 680px, while an order or pairs are asked, the question is a size smaller, the rows right under
  it (not at the foot), and the rows and cells are 44px; from 375px across at the usual text it's cut to as many lines
  as leave every row and „Готово“ on the screen (two at the least), at a whole word with „…“, the same in every engine
  (a tap on it reads it all: answering.ts, `clamp`); where the page scrolls anyway (320px, large text) it's whole; the pairs' right
  column, a cell more, has five ninths of the width. A picture over the question
  takes at most 30% of the height, and shrinks where the screen is short, never under 120px. A choice of pictures is
  two by two, each picture whole and centred in its card, the letter and
  (answered) the ✓ or ✕ in the picture's corners, its name under it across the card once answered (no room kept for
  it before).
- **What fits** (21 Nov: the fit machinery kept trading one defect for another): from 375 × 600 up, a question and what answers it fit without scrolling.
  On a 320 × 568 phone and with twice the text the page may scroll, but nothing is shrunk into uselessness, cut
  mid-element or covered: what answers it starts in sight, a picture is never under 120px, a cut question ends at a
  whole word, the page moved for an answer lands on whole edges, and the answer's panel comes under the answers,
  never over them. „Отговори“ and „Готово“ are in the page's flow, never over what they'd cover. Prefer removing fit logic
  to adding more.
- **A cell's words** (`wholeWords()`): a long word breaks only at its syllables (soft hyphens, `lib/words.ts`) and only
  where it's wider than its cell; a punctuation mark stays with its word. Never `break-all`.
- **Answers** (`.option`): white, a 2px `--line-2` frame, the letter in a box (А–Г; keys 1–4, or the letters, answer on a computer, never drawn on a button); a
  choice's words have the row's width while it's asked.
- **Answered:** the player's own right answer is ink — a dark fill with white text by day, a light fill with dark
  text by night — and a solid ✓; the right one they didn't give has a 3px ink outline and a ✓ in a ring; their wrong
  one is hollow and dashed with a ✕ in a dashed ring and „ти“. The rest shrink to their own words, a size smaller (from
  2.25rem, wrapping, never cut with „…“), so
  that the player's row and the right row are right under the question; the page moves once, as little as it can
  (the answer, below), and moved, the head's foot falls between two parts, never across one: no scrap of the sheet,
  a clue or a row left under it. On a
  laptop the sheet stays whole under the head however far the page moves. The crowd's shares fill in
  behind each answer. After a choice's words, in this order: „ти“, the share, the ✓ or ✕, in one box (`.row-end`) on a
  line with them, or together on the line under them, at the row's end, where they'd squeeze the words (with large
  text, in the row's foot). An order's value and its ✓ or ✕ are such a box too, never broken.
- **Each kind:** true-or-not, two side by side, answered with the ✓ or ✕ beside the word and „ти“ under the player's
  wrong one; order, its four rows of 48px picked up and put down or dragged by their grip, answered as the right order — a row
  in place with a solid ✓, one out of place hollow and dashed with „при теб: 3-то“ under its words, its value and ✕
  at its end; match, two columns from their tops, the left lettered А–Г and a right one joined taking its left one's
  letter (never colour), each letter on its cell's edge where the line joins it (with few words to a line, one column
  over the other, the letters beside the words, no lines); split, a card sent left or right, each group's arrow beside
  its name; clues (switched off since 2026-11-23: no game deals new ones, and none is written; the screen stays for a
  game that dealt one before), coming out as their time does, those still to come in one line („Още 2 подсказки: след
  10 с и 20 с“); number, typed on the game's own pad (keys
  44px at the least; with large text what's typed stays in sight under the head), answered as what was said, the
  answer (not again where it was spot on), and both on a scale with its key (the answer a filled square; „ти,
  вярно“ a filled disc, „ти, близо“ half filled, „ти“ hollow), nothing else (how everyone guessed is said under the verdict; its chart is the review's: the player's own bar outlined as their disc is, one beyond the chart's range named at its end, „1900 лв. →“). Pairs or groups
  whose time ran out with nothing given show the right ones with a ✓ in a ring: none of it the player's.
- **The answer** (`.after`): under the answers, never over them; on a phone at the screen's foot, edge to edge, a
  surface. The page moves once (run.ts, `settle`), as little as it can: to show the verdict over „Напред“ (under an
  order's rows, and with large text, the fact's first line too, whole, or where the verdict leaves it no room the fact
  whole under „Напред“, a scroll away), and the fact's first two lines where that leaves the player's row and the
  right one (an order's rows) clear of the head. Where the panel goes on past the screen's foot, „Напред“ stays there on a foot of the panel's colour down
  to its edge (`.after-foot`), what goes on under it fading out over it: nothing shows under it. In it, the verdict,
  a choice
  missed its right answer in words („Вярно е: Съединението.“; not a choice of pictures, each named under it, nor
  where the question names it), how many got it, „Записано с мастило · тема „История““
  for ink, on a question of the date „На този ден“ and what happened that day, „Знаеше ли?“ and the fact, a picture's credits (a choice of pictures' too, here where nothing covers
  them), and „Напред“ (the one action).
- **Verdicts** are a fixed set, never an answer's own word: „Точно!“, „Вярно!“ (a number near enough to count, not
  spot on), „Не е това.“, „Близо, но не се брои.“, „Времето изтече.“ The verdict's sign is ink: a filled disc with ✓, a half-filled disc, a ✕ or a clock in a dashed
  ring.
- **Leaving** while a question's time runs asks in a sheet at the foot („Остани“, „Излез“).

## Fit and large text

- **Fit** (`e2e/layout.spec.ts`, at 320 × 568, 375 × 600, 390 × 664 and 1366 × 900, by day and by night; every kind of
  question at its longest in the sample bank, and beside them the real bank's longest orders, pairs, choices, clues,
  numbers and groups and its longest choice under a portrait where it's here (`private/`; CI has only the sample),
  answered right, wrong and close: `e2e/kinds.ts`, `e2e/bank.ts`): nothing scrolls sideways; Днес shows „Играй“
  whole and high; from 375 × 600 a question shows every answer or its pad and its action
  whole; at 320 × 568 every control is a scroll away, under nothing, the first answer in sight; a picture never under
  120px; once answered, the player's row, the right one, the verdict and „Напред“ are in sight, nothing under „Напред“,
  nothing under the panel nor a scrap under the head, the panel packed; a row's sign never on a line of its own, nor a punctuation mark.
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
