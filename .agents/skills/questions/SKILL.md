---
name: questions
description: Write, change, check or retire questions in АЛМАНАХ's bank (private/questions/*.json, or the public sample in bank/sample). Use for every change to the questions — new batches, facts („Знаеше ли?“), rewording, difficulty, fixing a reported question — and before asking any agent to write questions.
---

# The questions

The questions are the game. A wrong answer or a wrong fact is the worst bug АЛМАНАХ can ship, because players learn
from it. Nothing goes into the bank unchecked, and every rule below holds for every question, whoever wrote it.

## Where things are

- `private/` is a clone of the private repo `almanac-bg/almanac-questions`, ignored by this repo. It holds
  `categories.json` and `questions/<category>.json`: the real bank, kept private so answers can't be searched. Never
  paste many of its questions anywhere public.
- `bank/sample/` is the public sample that CI and the browser tests play. Its answers are public, so the bank
  never asks what it asks: from the repo's root, `bank check` fails while a live question of the bank is one of the
  sample's, and `bank add` refuses a batch that brings one (`bank.Public`, the `public` rule: the same answer, with one
  text's words all in the other's; a "who or what is this" with the same picture or a clue of it; an order, match or
  split with all but one of its items); such a question is retired (`retiredWhy` `public`). Write a sample question
  new, never copy one from the bank.
- The format and the checks are the code: `internal/bank` (one file per type, `check.go` for the format,
  `rules.go` and the files it names for the rules below, `balance.go`). `internal/bank/names.json` is the spelling of
  names written more than one way; `internal/bank/language.json` the Russian words and loanwords the game never uses
  (the client's language test reads it too). A bank's `waivers.json` (in `private/`) lists its true exceptions, and
  its `themes.json` each chapter's themes with the share of the chapter each aims for (`internal/bank/themes.go`).
- The tools (from the repo root):
  - `go run ./cmd/almanac bank fmt private` writes the files in their one format, and sets the typography kept one
    way („…“ for three dots, „ — “ for a spaced hyphen, a no-break space between a number and its „г.“ or its „%“); run it after
    every edit;
  - `almanac bank used`, on the server, prints the question ids the days have had (played and drawn ahead), the
    last day drawn and which of them are today's (each with the version the day keeps of it), nothing of a
    player's; fetch it into a file for `-used` (the `new-questions` skill shows the ssh line);
  - `go run ./cmd/almanac bank plan [-n N] [-json] [-used file] private` plans a batch of N a category: the cells to
    write (the day's shortest runway first, at most a third of the batch in one place), how many about Bulgaria (30%,
    per cell: `bg`), the dates with the fewest questions left, the ids and the subjects to avoid, and **the themes to
    write into**: each chapter's themes furthest short of their targets, those about Bulgaria first, with how many of
    the batch each takes;
  - `go run ./cmd/almanac bank add [-check] [-checked-by P] [-waivers] <batch> private` puts a batch into the bank: new
    questions, changes to existing ones, retirements and waivers (`<category>.json` files, `images/`, maybe
    `retire.json`: `[{"id", "why", "by"}]`, maybe `waivers.json`: `[{"id", "rule", "why"}]`, with `"with"` on a rule
    over two questions, taken only with `-waivers`). It is the one checked
    way to change the bank, for a fix of one question and a content pass over thousands alike:
    - an id the bank doesn't have is a **new** question: a number above its category's last (the next free one; a
      plan's spares may leave gaps), with `added` today (or
      the day its batch was planned, at most 7 days back: every rule for a new question is read off that date, so one
      without it, or with an old one, is refused);
    - an id the bank has (live, in that category's file) is a **change**: the batch's object replaces the question
      whole, in its place. It keeps `added` as the bank has it, sets `updated` to today, and sets `changed` to today
      if what it asks changed (its text, answer, options, items, pairs, decoy, clues, groups, picture, tolerance,
      unit, step, scale or direction, against the bank's version); if only the fact, the day's line or the labels
      (difficulty, `on`, `bg`, `theme`, `sources`, `reviewBy`, a picture's credit) changed, `changed` stays as it was. A
      retired question isn't changed (a new one takes its place), nor one the batch also retires; one the same as
      the bank's is left out of the batch. **A question never changes its kind** (a number made a choice, a choice a
      true-or-not): that is another question, and a day drawn already holds this one in a place of its kind; it is
      refused: retire it (`retire.json`, `by` the new one) and add the new one with a new id;
    - the batch's `waivers.json` holds the true exceptions it brings (see the rules below), judged as the bank's own
      and added to them with the questions: a new question that needs one goes in only this way (a waiver written
      into the bank ahead of it names a question the bank doesn't have, an error; the question alone is refused).
      **It is taken only when `bank add` is told to (`-waivers`)**: without the flag a batch that has a
      `waivers.json` is refused whole, checked or added. A waiver lets a question past a rule, so it is someone's
      decision (a fix pass's checker, the owner's session), never a file an agent left beside a question: no command
      of `/new-questions` passes the flag;
    - all of it holds and the bank with it in loads with no errors, or nothing is written (a batch that holds nothing,
      a directory mistyped, is refused too). It reports how many
      questions it added, changed, retired and waived, and the warnings left on them; and, for a change to a question
      the bank's waiver joins with another, that pair („… is waived between it and … for what they said before this
      change“): the waiver lifts whatever its rule finds between the two, what the change brings too, so read the
      other question against it. `-check` only checks; `-checked-by`
      marks the new and changed questions checked today by that process (where the batch doesn't say otherwise: a
      question a pass returns as it was, with `updated` today, is so marked checked again);
  - `go run ./cmd/almanac bank check [-used file] [-live dir] private` checks everything the server checks before it plays a
    bank (the format) and **every rule below that code can judge** (the server never runs those: this is their one
    gate). It prints every error, then the balance report:
    the difficulty and kind mix, facts, dates and sources (how many have them, and the rest by kind), each
    category's kinds against their share, **the day's runway** — how many days from today each place of a day has
    questions for, and the day it runs out on — and **the dates' supply** („На този ден“: the dates of the year
    ahead with fewer than two questions no day has had), and **the national days** (`bank.NationalDays`: each with
    how many questions about Bulgaria a day can still deal: none a day has had, with `-used`). It **fails** on an
    error, while a category is more than 2% off the mean size (`bank.SizeSlack`), and while a national day has no
    question about Bulgaria left (`-sample` lets the small public sample pass these two; with `-live`, the bank the
    game plays, as `almanac-bank` runs it, only a national day this bank emptied fails, one empty there too is warned
    of, so an urgent fix is never held up by it; and a question the live bank has that this one dropped, or has as
    another kind, fails it: a hand in the files that `bank add` would have refused), and **warns** of every place under 150 days (`play.RunwayWarn`: the 90 days
    drawn ahead and 60 to write), of every thin date, and (with `-used`) of a question dated for today or tomorrow
    that those days were drawn without: they're never drawn again, so it waits a year (date it for a later day); and,
    with a `-used` list read today, of **each of today's questions this bank would void**: one it has as another
    version than the day keeps (what it asks changed, on whatever day the change was written), or takes out as untrue
    (see „Changing a question“): put live today it counts for nobody, so a change that can wait goes live after
    midnight. A list read on another day, or printed by an older almanac, can't say: the check then warns that today's
    questions weren't held against the bank (fetch the list again). Then **the subjects that come back** (listed, never failed): the answers and names
    more than 15 live questions name, by category (`*` over 1% of one); the top 20, all of them with
    `go run ./cmd/almanac bank subjects private`. Its last line counts the errors and the warnings by rule;
  - `go run ./cmd/almanac bank related [-n 10] [-from <batch>,…] [ids…] private` lists, for each question (a batch's, or
    those named), the questions most like it (the most rare words shared, in every field and the fact), each with its
    text, answer and fact: what a writer, a fixer and a checker read to see that it gives none of them away and tells
    none of their facts again;
  - `go run ./cmd/almanac bank lint [-rule giveaway,stale] [-summary] private` lists every problem by rule, with
    the question's id and what's wrong: what a content pass works through.

## The aims

- **Difficulty is the rubric's, not a quota.** There is no mix to aim for: a
  question is labelled for what Bulgarian players know (below), and batches are written by the day's runway.
- **The kinds are choice (with pictures), true-or-not, number, order (four items, all dealt), match, split and
  clues („Подсказки“).** A right answer is worth less at each clue that comes out (`bank.ClueWorth`), so a clue is worth waiting
  for, and the day has one medium clue question. Every kind is dealt: there is no switch to turn one off.
- **Points, not right or wrong:** a right answer is 100; an order, a match and a split pay each item or pair in place,
  a number pays in steps by how close it is (`bank.Question.Score` has every kind's). „Вярно“ (ink, mastery) is still all in place, or a number
  within a fifth of its tolerance. So a puzzle with one hard item is fair now: it costs that item's share, not the
  question.
- **Kinds: 50% choice, 15% true-or-not, 10% number, 7.5% order, 7.5% match, 5% split, 5% clues** of the kinds dealt,
  scaled to add up to all (`bank.TypeMix`: about 47.6 / 14.3 / 9.5 / 7.1 / 7.1 / 4.8 / 4.8%), in every category, close
  to what the game draws (a day has six choices, a true-or-not, a number, clues and one puzzle; a chapter's game five
  choices, a true-or-not, an order, a match, a number, and a split or clues), so that no kind runs out
  long before the others. `bank check` shows each category's kinds against it.
- **The bank grows by the day's runway:**
  the day spends its places at its own pace — one easy choice with a picture, one medium choice with a picture (while
  any are left: past them a plain choice takes its place, so it never stops the days, but it's written for like any
  place), one hard number, two hard choices, one medium puzzle (an order, a match or a split, in turn: the three
  share one place)… a day — about three times faster for the hard places than for the easy ones. So
  `bank check` prints, for each place of a day, how many days from today it has questions for, counted as the day
  takes them: only the questions a day can still take (with `-used`, none the days played or
  drawn ahead have had; without it, the whole bank, which overstates it), never a dated one (it waits for its date;
  those are counted apart), never one due for review, and for the hard number only the estimates (never an unwaived count of a list: `countable`). The questions about
  Bulgaria have their own line (a day takes three). The days are drawn 90 days ahead (`play.Ahead`), and only while
  every place has a question that fits it: a place that runs out stops them. **The bank is written at 1.5× the day's
  need, place by place** (`play.Supply`, the direction's rule since 20 Nov 2026): the days `bank check` and `bank plan`
  print for a place are the days it holds at one and a half times what the day takes from it (`Runway.Cover`; the
  date beside them is when the day itself would run out). The day draws its share; the other half is what the chapter
  games and duels deal fresh, since a new question is held out of them until a day draws it or it is 120 days old. So
  an easy place the day spends slowly is written for too, once it falls short, never left to the day's pace alone.
  **Every batch writes for the shortest runway first**, and no place may stay under 150 days at that pace (it warns:
  90 drawn ahead, 60 to write the batch). Never by
  filler (an "easy number" whose answer is 5 is a choice in disguise; an honest hard question beats a forced place). A retired question is still replaced in its place in the same commit.
- **The categories about the same size:** within 2% of the mean (`bank.SizeSlack`; `bank check` fails past it). No
  category outweighs another, so a batch adds about as many to every category, and never to one that is ahead while
  another is behind.
- **Each chapter by its themes:** a chapter isn't mostly one thing, and its Bulgarian side
  isn't thin. The bank's `themes.json` lists each chapter's themes (Спорт: football, the other team sports, tennis,
  the winter sports…; История: four Bulgarian periods and five of the world's), each with a target share of the
  chapter, set by its breadth for a Bulgarian player, not by what the bank has. **Every question names its theme**
  (`theme`): the one it is mainly about; when two fit, the more specific; a match, split or order over several of the
  chapter's themes takes „Смесени“ (`mixed`, in Спорт, Природа and Изкуство), and what fits none „друго“ (`other`).
  `bank check` shows each chapter's themes against their targets, the biggest gaps first; **a batch writes into the
  themes furthest short** (`bank plan` gives how many each), never into the catch-alls, and the batch's questions
  about Bulgaria go first to the Bulgarian themes that are short (in November 2026: Bulgarian history before 1878,
  Bulgarian music, Bulgarian art and Bulgaria's nature, all well under their targets). The themes steer the writing
  only: the draw never reads them.
- **Every question has a fact** („Знаеше ли?“), **the date it was added** and **the date it last changed**
  (`added`, `updated`, both YYYY-MM-DD). The checker refuses a question added since `RulesFrom` (2026-11-14)
  without them.
- **Every question has its sources,** in time: a question added since `SourcesFrom` (2026-11-17) or changed since
  `TouchedFrom` (2026-11-19) has the pages it was checked on (`bank check` refuses it without). The older ones get
  theirs in a sourcing pass (`/fix-questions`), in this order: the numbers and orders (their reveal shows every value
  as fact), the dated questions and those about Bulgaria, then the rest. `bank check` counts what's left, by kind.
- Grow by adding: the balance report counts what it takes without dropping anything.
- **Never retire to make room.** A question is retired only for a fault of its own:
  wrong, stale, weak, or a near-duplicate that gives another away. A batch that adds to some places (say, 250 easy
  choices with pictures) keeps the balance by writing for the other places, never by retiring good questions.

## The rules code checks

`bank check` judges these on every live question (`internal/bank/rules.go` lists them; `bank lint` shows each one's
findings). **A question added since `bank.StrictFrom` (2026-11-17) must pass all of them: a finding is an error and
the bank isn't played** (`bank add` refuses the batch); a rule added since is an error from its own day (the days'
audit's, marked † below: from `bank.AuditFrom`, 2026-11-21). Older questions are warned of until a content pass
fixes them. A finding about two questions is an error if either is new. The *hints* only ever warn: they are right often
enough to be worth a look, not always.

| Rule | What it holds |
| --- | --- |
| `ending` | A question ends in „?“ or „:“; a true-or-not statement and a clue end in a period |
| `address` | „ти“ to one player: „Подреди“, never „Подредете“ |
| `fact` | One or two sentences, ending in a period; never „Интересно е, че…“ |
| `typography` | „…“ quotes in pairs (never "…" or «…»); `bank fmt` sets the rest: „…“ for three dots, a spaced dash —, a no-break space before „г.“ and before „%“ („36 %“, as the game writes a share), none between an angle and its „°“ („90° с.ш.“; a temperature is „25 °C“); a quoted title keeps its own („18% сиво“) |
| `language` | None of the Russian words or loanwords in `language.json` |
| `spelling` | A name spelled as `names.json` says (Чингис хан, НАСА, Sony, „Дисни“, Ferrari, Нидерландия, олимпийските игри mid-sentence); a quoted title keeps its own spelling |
| `stale` | Wording that can stop being true has `reviewBy`: „към 2026 г.“, „все още“, „в момента“, „понастоящем“, the oldest still „действащ“, „държи рекорда“, „рекордьор“, „досега“ |
| `present` † | A career, a show or an office told as now, in a line with no time of its own, has `reviewBy` or a year: „Бие се в UFC“, „шоуто се записва всяка вечер“, „е председател на фондацията“. A line with a year, „когато“, a span (колко години), an order (първият) or a life that ended reads as the past |
| `estimate` | A number question is an estimate: a year, or a quantity of more than 20 of its steps (6,5 млн. on a step of 0,1 is 65). A small count, a phone number, a place in a row is a choice |
| `countable` † | A number doesn't count the items of a list (a composer's works, awards, a text's articles or clauses, seats, spectators, goals, points, the times something was done: `listWords` in estimate.go): nobody has counted them, so it's a guess. Ask it as a choice, or ask what can be placed; a true anchor (a famous total: the Bible's 66 books) is a waiver whose `why` names it. The day's hard number never takes one unwaived |
| `closing` (hint) | A hard number can close the day: its answer is over 20 (`Bank.Estimate` takes only those for the day's last place, whatever the step), so 6,5 млн. on a step of 0,1 is an estimate but fills no day: say it in a smaller unit (650 мм, not 0,65 м), or ask it at another difficulty |
| `unit` | A number has its unit; with none it asks a year („През коя година…“) or names its count („Колко държави…“, an octane number, an index). „Каква е височината на…?“ or „Кога е основан…?“ with no unit is refused: the player can't tell what to type, and it is read as a quantity, so a year asked that way gets 3/10 of itself for a tolerance and any guess is right (so does a year asked with „колко“). „няколко“ isn't „колко“: a year's question that says it is still a year's |
| `anchor` (hint) | An estimate counts what a well-read player can place, not an archive's count: a series' episodes, a hall's seats, a council's members, a dictionary's words, prize money, a fine |
| `easy-year` | An easy number doesn't ask a year: right only within a fifth of its tolerance (±2 for 1990), so only a date everyone is taught or lived through (1878, 1944, 1989) is easy, and a waiver names it. The year a film came out or a singer died is medium at best, or a choice of years far apart. An error from `bank.EasyYearSince` (2026-11-24) |
| `rounding` | A number's text doesn't say how to round („закръглено до сто метра“, „с точност до десети“): closeness scores whatever is typed (3 812 and 3 800 for Титикака alike), so the words only lengthen it and puzzle the player. A sure figure (Ком, 2 016 м) is asked plainly, its answer that figure; one the sources give differently or only ever approximate (Титикака: 3 810 or 3 812 м; a population, a depth) is asked with „около“ and a round answer, or pinned to its source („според преброяването от 2021 г.“), so the answer shown is true as asked. An error from `bank.RoundingSince` (2026-12-12) |
| `tolerance` | The tolerance follows the formula (below), within half again either way |
| `offset-scale` † | On a scale with no zero of its own (°C, an angle or a latitude in °, points, a rating such as Elo) the tolerance is judged: under 1/5 of the answer, never the formula's 3/10 (Topalov's Elo of 2 816 with 840 is a gift); linear |
| `own-number` † | A number question's text, and a name it quotes, shows no number (in figures or words) within the tolerance of its answer: „Стоте дни“ asked as 110 with 33 answers itself |
| `chronology` | An order of when things happened (years, no unit) goes from the earliest: „Подреди от най-ранния към най-новия:“, `asc`. Asked from the latest, players who knew every year put it the other way round. An error from `bank.ChronologySince` (2026-12-13) |
| `order-gap` | An order's measured values (м, км², кг, жители, %, …: `measured` in order.go) stand 10% apart; exact ones (years, counts, coordinates) only differ |
| `own-item` | An order's text names none of its items: „…като започнеш от новолунието:“ with Новолуние an item gives it the first place, and the player orders three. Matched when every word of one item is in the text (a word of the theme, „…тези риби…“ with Риба меч, names none; a text naming two or more names their series, „филми за Роки“). An error from `bank.OwnItemSince` (2026-12-15) |
| `options` | No option stands out by its form: only the answer with a regnal numeral (Симеон I), only the answer in Latin or in Cyrillic letters (bTV among БНТ, Нова), quotes on some options only |
| `number-rank` (hint) | Across the bank, and within a category, a choice of numbers has its answer about as often the smallest, the second, the third and the largest of its four: never mostly in the middle, where a player who doesn't know picks. Write the wrong numbers on either side as the question allows (all above, all below), not always around the answer |
| `split-sizes` (hint) | Across the bank, and within a category, the splits aren't mostly three and three: a split's six items go two and four, three and three or four and two about as often, the larger group on either side. When nearly every split is three and three (657 of 675 in December 2026), whoever has sent three cards one way knows where the rest go, and six cards sent one way are three in place every time |
| `long-answer` (hint) | The answer isn't half again as long as every wrong option and 10 letters longer |
| `answer-word` | No clue, and no question text, shares a word with the answer that no wrong option has („Кой е този водопад?“ — „Ниагарският водопад“; „френски лекари“ — „Лекари без граници“) |
| `clue-option` (hint) | No clue names a wrong option: it rules that option out for nothing and says nothing of the answer („Областен град е между Сливен и Елхово.“ with Сливен an option). Matched by stems, so read each finding |
| `dated` | A question for a day (`on`) has its day's line (`day`), ending in a period, and the line names the date („На 3 март 1878 г. …“; a moving feast's names the feast). One whose text names its date may go without it |
| `own-date` | A true-or-not for a day names no date and isn't about the day itself, nor has a choice for a day its date for the answer: dealt on it under „На този ден“, „3 юни е Световният ден на велосипеда.“ answers itself, and so do its mirror („…празнува Коледа на 7 януари.“ on 25 December) and „…са родени в един и същи ден.“ |
| `decoy` | A match has a decoy |
| `giveaway` | No question shows a value another asks (a number's answer, a year a choice asks, an order's values) next to the same subject: in its text, options, items, clues, fact, day's line or reveal. Judged by the value and the rare words around it; a small or round value (28) only with its unit („28 килограма“ for an answer in кг) |
| `item-giveaway` (hint) | No question shows an order's item right beside the value the order asks of it, within three words („…шампионка от игрите в Сеул (1988)“ when an order asks the year of Сеул's games), nor asks that value of it („През коя година е създаден НАТО?“ beside an order with НАТО): a name alone says too little for `giveaway` to weigh, so this reads where it stands. A year that is a coincidence (the club's cup, the city's Olympics) is a waiver on the order |
| `answer-giveaway` (hint) | No question shows a choice's or clues' answer as true (text, clue, fact, day's line, item, pair) in a line that, with its question's text and its answer, shares rare words with the asking question's subject („Ариел“ in „бащата на русалката Ариел в анимацията на „Дисни““). A short name counts (Рим, Шир Хан), of a person's name the surname alone, and a question asked the other way round shows it too („Кой е този голфър?“ → Тайгър Уудс, for „С кой спорт е свързано името на Тайгър Уудс?“) |
| `pair-giveaway` (hint) | No question shows both sides of a medium or hard match's pair within four words („Кучето Лайка“ for Лайка — Куче), another match's pair in other words and a split's item under its group too (Маями — Полуостров Флорида; Жоан Миро under „Испански“) |
| `own-pair` (hint) | A match's pair doesn't join by its own words, nor a split's item sort by its group's name: a word the two share that no other right (or the other group) has (Германий — Германия, Константин — Константинопол, „Интервю с вампир“ to Вампири) gives its points for nothing |
| `shared-items` | Two orders share no two items with the same values, nor three items in the same order (one's reveal orders the other); two matches share no pair |
| `length` (hint) | A question reads no longer than its kind's usual allows: `bank.Reading` (the letters and digits it shows, a picture as 24) past the kind's third quartile by twice the spread of its middle half. The clock gives time by length (`play.Limit`), so a long one runs long for everyone: say it shorter, drop a clause the answer doesn't need |
| `theme` | A question names one of its chapter's themes (`themes.json`): an error for a question added since `bank.ThemesFrom` (2026-11-24), a warning for an older one without (a theme the chapter doesn't have is always an error) |
| `same-identity` | A "who or what is this" answer (a picture choice, clues) is asked once |
| `twin` † | Two choices (or clues) over one set of options — three of four shared, each offered by few questions — ask one thing twice: the same answer, or mirrored (Карлоф or Лугоши, each the other's wrong option). Give one other options, or keep the better one |
| `retold` | A fact doesn't tell what another question's fact tells, nor what another question asks (its text with its answer, a true-or-not's statement): one thing told twice. Weighted likeness of their words from 45%, with two rare words shared (`internal/bank/retold.go`; the audit of 24 Nov 2026 found it the commonest fault). Tell another fact about the answer, or ask another thing; a waiver only for two facts that truly differ. An error from `bank.RetoldSince` (2026-11-24) |
| `near` (hint) | Two questions don't ask one fact in other words: a choice reworded with other options, a true-or-not of a choice's fact, two numbers of one quantity, one whose words answer another („Кой италиански град е люлка на Ренесанса?“ for „В коя държава е Флоренция?“). Read by their words (`internal/bank/near.go`): alike enough, each one's answer in the other, and one says nothing the other doesn't. About half its pairs are real: keep the better one or ask another fact; waive a false one with the two facts as its `why` |

**A true exception** (a proverb to finish ends without „?“; a question about the word „таг“ itself) goes into the
bank's `waivers.json`, with its reason: `[{"id": "gen-085", "rule": "ending", "why": "поговорка за довършване"}]`,
through a batch's own `waivers.json` (`bank add -waivers`), with the question it is for when that one is new.
**On a rule over two questions** (`giveaway`, `item-giveaway`, `answer-giveaway`, `pair-giveaway`, `shared-items`,
`twin`, `same-identity`, `retold`, `near`) **the waiver names the other question**: `{"id": "geo-412", "rule": "near",
"with": ["his-077"], "why": "едното пита столицата, другото реката"}`. It lifts that pair only, so the next pair the
rule finds on the question is still found; several questions in one `with` when one reason covers them (an order's
year that is ten other questions' by coincidence). A waiver without `with` lifts all its rule finds on the question:
right for a rule about one question, and what the waivers written before 15 Dec 2026 did, which hid new findings
behind old pairs: `bank add` refuses a batch's waiver of such a rule without `with`, and `bank check` warns of one
the bank still has; a waiver with `with` on a rule about one question is refused by both. `bank check` refuses a
waiver for a question or a rule that doesn't exist (in `with` too), and warns of one that waives nothing, and of a
question in `with` the rule finds nothing with (the pair was fixed: the waiver, or that id, can go).
**On a rule that counts questions together** (`number-rank`, `split-sizes`: a share of the bank's or a category's)
a waiver takes its question out of the count (a split whose subject truly gives only three and three), and the
finding stays for the others it names: one waiver never quiets the rule.
**A new spelling to keep one way** goes into `names.json` (`{"use": "НАСА", "not": ["NASA"], "except": [...]}`),
in the game's repo, with a pull request.

## Difficulty: the rubric

Difficulty is gameplay, not decoration: a run goes from easy to hard, a chapter's game follows how well a player knows the
chapter. So every label means the same thing, by these rules, for players in
Bulgaria (not for the writer).

| | Who gets it | What it asks | The wrong options |
| --- | --- | --- | --- |
| **easy** | three of four adults, with no interest in the subject | what school to the 7th grade, everyday life, the news or a famous name gives everyone: national holidays and symbols, famous people, places and works, a round famous number | clearly of another kind or era: someone who knows the category a little gets it |
| **medium** | about one in two: a well-read person, someone with a passing interest | high-school level, or a known fact taken one step further: the year of a major event, the author of a known (not the best-known) work, the capital of a mid-sized country | plausible, of the same kind; knowing the answer is needed, not just the category |
| **hard** | one in four or fewer: an enthusiast | a detail: a lesser event's year, a secondary work, a record, a term, a smaller place | close to each other: only knowing it exactly gets it |

By kind:

- **Choice:** the options decide as much as the question. Close options make the same question harder; reword or
  change them rather than mislabel.
- **True or not:** easy is a common misconception put plainly, true or false, that three of four adults still get
  right („Мълнията не удря два пъти на едно място.“), never a truism nobody can miss („Слънцето е звезда.“: a free
  point teaches nothing; the days' audit found a third of the easy ones were). Hard is a plausible detail (true or
  false) that only an enthusiast can tell. Never hard by a trick of wording.
- **Number:** easy is a number everyone has met (1878, the height of Мусала); hard is a figure only an enthusiast
  can place. A year is right only within a fifth of its tolerance (±2 for 1990), so the year of a film, an album, a
  death or a launch is never easy (the `easy-year` rule). The tolerance doesn't follow the label: it is one formula at every difficulty (see the format).
- **Order:** easy has familiar things with values far apart (centuries); hard has values close together, or
  unfamiliar things.
- **Clues:** the label is for the first clue's answer only if the last clue makes it easy: easy is a famous answer
  whose last clue gives it to anyone; hard is one whose last clue still needs knowing the subject.
- **Split:** easy groups are what most people tell apart already (a mammal or not); hard ones need the detail
  (Ботев or Вазов by a lesser poem), with items that look alike across the groups.
- **Match:** easy pairs are what most people associate already; hard ones need specific knowledge, with lefts (or
  rights) alike. The decoy sets the difficulty too: a far one for easy, a close one for hard.
- **A picture** makes a question easier only if it shows the answer's look to people who'd recognise it.

Check the labels against the answers: `DB_PATH=… almanac bank calibrate private` (on the server: as the almanac
user). It prints first **how each label of each kind goes over all its questions' answers together**
(`play.CalibratePooled`: the share right, and the share who knew it, above chance: easy from 65%, medium from 35%,
hard below): a day's question is answered by that day's players only, so while a day has few players no question
gathers answers of its own, and the labels can still be read as a whole: a label whose questions, together, land in
another band is a rubric read too kindly or too harshly, and the next batch and pass are told so. Then, once a
question has `play.CalibrateFrom` (30) answers of its own, it lists every question whose label disagrees with what
players knew. Judge each again by the rubric; the answers usually win.

## The format

Every question is one JSON object in its category's file:

| Field                | What                                                                                     |
| -------------------- | ---------------------------------------------------------------------------------------- |
| `id`                 | The category's prefix and a number (`his-412`). A number above the category's last (the next free one); never reuse or change one |
| `type`               | `choice`, `number`, `order`, `truefalse`, `match`, `split` or `clues` |
| `difficulty`         | `easy`, `medium` or `hard`                                                               |
| `text`               | The question: at most 160 characters (60 with a picture), ending in „?“ or „:“           |
| `fact`               | One or two sentences, at most 140 characters for a question added since `ShortFactsFrom` (2026-11-19: on a phone it shows whole, under the answer), 200 for the older ones as they stand (one written anew is held to 140 too: `bank add` refuses it longer) |
| `added`, `updated`   | The day it joined the bank; the day it last changed at all                               |
| `changed`            | The day what it asks last changed (text, answer, options, items, pairs, clues, picture): players' answers from before it don't count in its crowd and calibration. Not for a fix to the fact alone |
| `sources`            | The pages (https://…) the answer and the fact were confirmed on: what the next check starts from. Never shown to players. Required for a question added since `SourcesFrom` (2026-11-17), or changed since `TouchedFrom` (2026-11-19) |
| `checked`, `checkedBy` | When it was last checked against its sources, and by what: a process and its model (`"new-questions fable-5.2"`), or for older questions the bank commit that added or last changed it (`"bank 7bb2938"`: its message and report say how). Required with `sources` |
| `reviewBy`           | For an answer that may stop being true (an office holder, a record): when to check it. From that day no game deals it (`bank check` warns, the server logs it) until it is checked and the date moved |
| `image`              | A picture (see below)                                                                    |
| `retired`            | `true`: never dealt again, kept for history and stats; with `retiredWhy` (`wrong`, `stale`, `weak`, `twin`, `giveaway`, `rule`, `public`) and `replacedBy` (the id that took its place). A question retired as `wrong` or `stale` also leaves the players' Алманах |
| `on`                 | The days it belongs to: `"03-03"` every year, `"2027-05-02"` that year only (Великден). On such a day it goes into the day's ten as „На този ден“ |
| `day`                | With `on`, required (unless the text itself names the date it asks about): one short line (at most 100 characters, ending in a period) saying what happened on that day and naming the date: „На 16 декември 1982 г. умира Колин Чапман.“ The player reads it with the answer, only when the question is dealt on its date (never before answering: it could give the answer away; never in a chapter's game). See „A question for a day“ below |
| `bg`                 | `true` for a question about Bulgaria (people, places, history, culture, language, sport): every day has at least three |
| `theme`              | The one of its chapter's themes (the bank's `themes.json`: an id such as `bg_medieval`, `football`, `mixed`) it is mainly about. Every question added since 2026-11-24 has one. A label: changing it leaves `changed` as it was |

How long each kind is shown is the game's, never a number written here: `play.Limit`, a base for the kind and the
time a slow reader takes to read the question. A long question runs long for everyone (the `length` rule).

By type:

- **`choice`:** `answer` and three `wrong`, each at most 60 characters. The game shows them in its own order. The
  options may be pictures (flags, paintings, animals, buildings): `pictures`, four images in the options' order (the
  answer's first), each with its own licence like a question's picture, and no `image` over the question. The text
  then names what to find („Кое е знамето на Литва?“, at most 60 characters); the names show only with the answer.
  Each `alt` describes its picture without naming it („Три хоризонтални ивици: жълта, зелена, червена“), and the four
  look alike enough that the picture, not a giveaway, decides.
- **`number`:** an **estimate**: a year, or a quantity of more than 20 steps. A
  small count (4 evangelists, 7 times, the 15th of August) is a choice. `answer`, `unit` (empty only for a year, asked
  as „През коя година…“, and for a count the text names: „Колко държави…“; the `unit` rule), `step`
  (1 for whole numbers; 0.1 for one decimal), `scale` (`linear`, or `log` across orders of magnitude) and `tolerance`
  (how far off is no longer „близо“; on a log scale, a factor above 1). It's typed on a pad, and the player isn't
  told a range. Only a temperature (°C) may be below 0. A guess within a fifth of the tolerance is right
  (`bank.RightFrom`); one further off but within the tolerance is „близо“, which counts as not right; past it, wrong.
  **The tolerance is one formula** (`bank.Tolerance`), the same at every difficulty, so that a well-read guess lands
  about half the tolerance off, „близо“:
  - a quantity, linear: 3/10 of the answer (within 6% is right, within 30% „близо“);
  - a year: 3·∛(years since it), at least 3 (1990: 10; 1878: 16; 1519: 24; 681: 33);
  - a log scale: 3;
  - an offset scale (°C, °, points, a rating): by judgement, under 1/5 of the answer (the formula's proportion means
    nothing where the scale's zero is arbitrary).

  `bank check` takes a tolerance within half again of the formula, and says the formula's figure when it isn't.
- **`order`:** four `items` (`text` at most 45 characters and an exact `value`), `direction` (`asc` or `desc`) and
  `unit`. The text says the direction; a timeline (years) always goes from the earliest (`chronology`). A game deals all four (never already in order); each item in its place is 25
  points, and the answer is right only with all four. (A match pays 25 a pair, a split each item's share of 100: right
  only with all of them. Anything with points that isn't right is „близо“.)
- **`truefalse`:** the text is a statement ending with a period, and `answer` is `true` or `false`. Write about as
  many false ones as true, each false by one clear fact, not by a trick of wording. **A false statement's fact starts
  with what is true** („Монако граничи с Италия.“ — „Монако граничи по суша само с Франция…“), then the rest.
- **`clues`:** „Подсказки“ (off 2026-11-23, on again since 2026-12-11; points by the clue the answer came at,
  `bank.ClueWorth`, the clues ten seconds apart). The text asks what to name („Кой е този човек?“, „Коя е тази държава?“), three `clues`
  (each at most 110 characters, a sentence ending with a period), `answer` and three `wrong` like a choice. The clues
  go from the hardest to the easiest: the first one only an expert knows, the second narrows it to a well-read
  person, the third gives it to almost anyone who knows the subject at all. Every clue is true of the answer only, and
  none names it or gives it away by a word from it. The wrong options fit the first clue's kind (all people, all
  countries) and some of them fit a clue taken alone, so that one clue isn't enough.
- **`split`:** „Раздели“. The text asks the one question that sorts („Бозайник ли е животното?“, „Чия е
  творбата: на Ботев или на Вазов?“), `groups` are the two answers to it (each at most 24 characters, left first),
  and six `items` (`text` at most 45 characters, `group` 0 or 1), at least two in each group, **and not always three
  and three**: two and four, three and three and four and two come about as often, the larger group on either side
  (the `split-sizes` hint), so that counting the cards already sent tells nothing of the ones to come. Every item
  belongs to its group under every source, and to only that one: a pair of groups that leaves room for „both“ or
  „neither“ („Европа или Азия?“ for Турция) is not a split. No item sorts by a word of its group's name („Интервю с
  вампир“ under Вампири: the `own-pair` hint). The game shows the items one by one in its own order.
- **`match`:** the text says what to join („Свържи държавата със столицата ѝ:“), four `pairs` of `left` and
  `right`, and a `decoy`: a fifth right that fits no left, each at most 30 characters. Every left has exactly one
  right that fits, under every source, and the decoy fits none of them (check it as hard as an answer). The decoy is
  of the same kind as the rights and tempting: the city people take for the capital („Сидни“), a neighbour of the
  answer, a name from the same school. Without it, whoever knows three pairs gets the fourth for nothing. No pair joins
  by a word its two sides share and the other rights don't (Германий — Германия: the `own-pair` hint): each pair is
  25 points, and that one is given. The
  checker refuses a match added since `bank.DecoysFrom` (2026-11-15) without one.

## Writing a question

- **One right answer,** defensible under every reliable source. The wrong options are plausible and of the same
  kind and form as the answer (all cities, all years; no odd one out by length, quotes or wording).
- **Nothing gives the answer away:** not in the text, not in the picture, and not in another question or fact
  (games mix chapters). Grep the bank for the answer and the key words before adding, and once it's written read it
  against the questions most like it: `almanac bank related -from <batch> <bank>` lists, for each question of a batch, the
  ten in the bank (and the batch) that share the most rare words with it, each with its text, answer and fact. A grep
  finds the words you thought of; the list finds the ones you didn't („пет години след Чарлз Линдберг“ in a fact about
  Amelia Earhart, which answers who flew the Atlantic first). The audit of 24 Nov 2026 found two in three of its faults
  were one question giving another away, or telling its fact again.
- **Nothing goes stale.** No „сегашният“, „последният“ or „най-новият“ unless pinned to a date („към 2026 г.“), and
  add `reviewBy` for anything that can change (the `stale` rule finds the wording that needs it).
- **No near-duplicates.** Grep the bank for the subject first. The checker catches identical texts, the same
  options asked twice (`twin`), and points at one fact asked in other words (`near`, a hint); the rest is yours.
- **No subject everywhere.** A subject (Наполеон, „Титаник“, „Дисни“) stays under 1% of a category: past that, a
  player who plays daily meets it again and again. Write away from the subjects `bank subjects` marks with `*`, and
  never a second "who or what is this" question with an answer one already has (the `same-identity` rule): keep the
  better of the two and replace the other in its place. A day holds one question of each subject (same answer or quoted
  title) by itself, and, where the bank lets it, none the week before had (`play.Recent`).
- **Bulgarian, as the bank writes it:**
  - „…“ quotes, a spaced dash —, „г.“ after a year (`bank fmt` holds it to the year with a no-break space);
  - established spellings (Нидерландия, not Холандия), one way for one name: `names.json`; a foreign name or title,
    wherever it stands in the question, as Bulgarian sources write it (a film by its Bulgarian release title), never
    transliterated by ear or from Russian;
  - text that speaks to the player says „ти“ and is gender-neutral.
- **Numbers:** something worth estimating (a year, or more than 20 steps) with one accepted value, asked plainly,
  or with „около“ and a round answer where sources differ; never „закръглено до…“ (the `rounding` rule). Pin the source
  where sources differ („според измерването от 2020 г.“). The tolerance is the formula's.
- **An estimate a player can place.** The day ends on a hard quantity (the draw puts it last), the moment players
  remember most, so a number needs an **anchor** a well-read player has, and **its text or its fact names it**
  („…висок колкото 30-етажна сграда“, „…на около 2 000 км от Москва“), so that the reveal places the answer against
  something the player knows (a height, a length, a distance, an age, a duration, a famous total, a
  size against something known) and a reveal that teaches something. A count kept only in an archive or a document
  (a series' episodes, a hall's seats, a council's members, a dictionary's words, prize money, a fine, the species in
  a park's management plan, the walkers on one march) is a guess, not an estimate: the `anchor` hint flags the
  common ones and the `countable` rule the counts of a list; the checker judges the rest. Ask such a subject as a choice, or ask what about it can be placed.
- **It belongs under its category.** A day takes one question a category: a question filed under the wrong one („Правец е
  родното място на кой държавен ръководител?“ under technology, for the computers) takes that category's place with
  another's question. Ask of each: would a player of this category expect it here?
- **Orders:** exact, sourced values in the same order under every source. Measurements that sources give
  differently (areas, lengths, populations, heights) need at least 10% between neighbours; exact values (years,
  dates) only need to be distinct and undisputed. The reveal shows every value, so none of them may be another
  question's answer, and no other question's text, options or fact may show a value an order or number question
  asks next to its subject („„Титаник“ (1997)“ when an order asks it); drop the year unless it is needed to tell
  the thing apart (a remake, a namesake). **The text gives no item its place:** it names none of them (the `own-item`
  rule), and doesn't describe one either („…като започнеш от онази, при която Луната не се вижда“ is the new moon
  again). A cycle (the Moon's phases, the seasons, a life cycle) has no first item of its own, so anchor it on what
  isn't an item: „…в реда, в който идват след новолунието:“ with the four phases after it.

## Writing the fact

- One or two sentences, ending with a period, at most 140 characters (about 130 is the aim: on a phone the fact
  shows under the answer, with the day's line on a dated question). Something true and surprising **about the
  answer** that the question didn't say: a cause, a consequence, a number that gives scale, or a misconception put
  right. Not the answer restated, not a fact about something else the question merely mentions (a camel's nostrils
  under „Има ли животното рога?“), and not „Интересно е, че…“.
- It must not answer another question in the bank, nor tell a fact another question tells (the `retold` rule): grep its
  names and numbers, and read the question's `bank related` list.
- **Every claim in it is checked, the side details too:** the place, the count, the date beside the main claim (an
  office „в Софийския университет“ that is in БАН; „другата находка“ where there are three). A superlative keeps the
  scope its source gives („най-високият действащ вулкан в Европа“ isn't Etna without one).
- Claim only what the sources claim, and keep their hedges („според преданието“, „около“).

## A question for a day

A question with `on` is dealt on its date as „На този ден“ (its chapter and „На този ден“ over it), and its `day` line
shows with the answer, over the fact: the player learns why the day.

- **The `day` line** says what happened on that day and names the date, in one short sentence (at most 100
  characters, ending in a period): „На 16 декември 1982 г. умира Колин Чапман.“, „На 3 март 1878 г. е подписан
  Санстефанският мирен договор.“ A moving feast's line (`on` with years) names the feast and what it marks instead
  of a date („На Великден християните празнуват Възкресението Христово.“). It shows only after the answer, so it may
  name what the question asks; it never shows in a chapter's game.
- **The text names the date only when the date is what's asked.** Not „Колин Чапман, починал на 16 декември
  1982 г., основава коя марка…“, but „Кой основава марката „Лотус“?“: the day's line says the date. A question that
  does ask about its date („Коя държава празнува националния си ден на 1 юли?“) may go without a day's line, and
  should unless the line tells more than the text („На 1 юли 1867 г. е създадена Канадската конфедерация.“ does; „На
  14 март е Денят на числото π.“ after „Кое число празнуват математиците на 14 март?“ only takes a phone's screen).
- **A true-or-not never names a date** (the `own-date` rule): dealt on it, „3 юни е Световният ден на
  велосипеда.“ is true by construction, and „…празнува Коледа на 7 януари.“ on 25 December false by it; „…са родени
  в един и същи ден.“ on that day answers itself too. State something about the day that the date doesn't give away:
  who declared it, what it marks, how it's kept.
- **The fact says something new,** not the date again: the day's line has said it. „Чапман умира на 16 декември.“
  is a wasted fact.
- Bulgarian events before 1916: the New Style date Bulgaria marks today.
- **A date takes one question a year, and waits for it.** A day never deals a question twice, so a date with one
  question is blank the year after: `bank check` warns of every date of the year ahead with fewer than two that no day
  has had, and batches write for the thinnest dates (`bank plan` gives them). Until a day deals it, a dated question
  is kept out of every other game (chapter games, duels: `play.waiting`), so it isn't spent early.
- **The national days come first** (`bank.NationalDays`: the Liberation, the Unification, Independence, Левски's
  birth and death, Ботев, the 24th of May, the Enlighteners, Гергьовден, the students' day, the feasts): each has
  questions about Bulgaria on its own theme, two or three of them (`bank check` fails while one has none). A date's
  questions prefer a story with a Bulgarian or a human angle to a template („Коя държава празнува на … ?“, „Какво
  отбелязва ООН на …?“): templates stay under a tenth of the dated questions, and never a national day's.

## Pictures

- Free licences only (public domain, CC0, CC BY, CC BY-SA). Artworks only if the artist died 70 or more years ago.
  No film stills, posters, covers, logos, banknotes or screenshots. Portraits only of public figures.
- No legible text in the picture that names the answer.
- `alt` describes the picture without giving the answer. The credit and licence come from the file's page.

## Changing a question

- Change it through `bank add`: the changed questions, whole, in a batch's `<category>.json` (see the tools above),
  never by hand in the bank's files; it checks the dates below for you.
- Set `updated` to today whenever anything changes. If what it asks changed (text, answer, options, items, pairs,
  decoy, clues, groups, picture, tolerance, unit, step, scale, direction), set `changed` to today too: the answers
  given before then stop counting. A fix to the fact, the day's line or the labels leaves `changed` as it was.
- Change it in place when it still asks the same thing, better (a clearer wording, a fairer option). If it would ask
  something else (another subject or answer), **or as another kind** (`bank add` refuses a change of `type`), retire it (the batch's `retire.json`: its `why`, `by` the new one; `bank add` sets `retired`, `retiredWhy` and `replacedBy`, and refuses them written into a question by hand) and add a new
  one with a new id: answers already given and stats point at the old one.
- Keep `sources` true: add the page a fix rests on, drop one that no longer supports it. A fix checked again against
  its sources sets `checked` and `checkedBy`. A question without sources gets them with any change, a label's
  included (`TouchedFrom`): the check you make for the change is the check they record.
- Don't touch a retired question except to read it.
- Never take a question out of the bank: retire it. The server refuses a bank that drops an id (`bank.Dropped`).
- A question of today's ten changed in what it asks, or retired as `wrong` or `stale`, during its day counts for
  nobody that day (`internal/play/day.go`): everyone's day is then of the other nine. Fix it all the same; a polish
  that can wait (a clearer wording) waits for tomorrow. Which they are, `bank check -used` says, from a list
  `almanac bank used` printed that day (its „# today“ line, each question with the version the day keeps of it):
  before a pass or a batch goes live, fetch the list again and read the check's warnings. It goes by the versions,
  never by the dates, so a pass written yesterday and put live today is held like one written today; a list fetched
  before midnight says nothing of the day after it, nor does one fetched in a day's first minute, before the server
  has kept that day's questions (they have no version yet): the check says so instead of passing. More than five of
  a day at once the server takes for a mistake and voids none, so the day would go on with them changed: the check
  says that too, and such a bank waits for midnight.

## The workflow

**A new batch is `/new-questions`** (`.agents/skills/new-questions/`, from Claude Code or Codex): it runs these steps with the plan from
`almanac bank plan` (what to write, for the day's shortest runway and the dates with the fewest questions, the same in
every category), writers and independent checkers on fixed models, a cross-check over all categories, and `almanac bank add`
(all of the batch, or nothing). **Fixes by the rules are `/fix-questions`**: what `bank lint` flags (or a rule code can't check, judged by
selector), fixed a chunk at a time by a fixer and an independent checker, and added through `bank add` (from either agent as well). A new rule is
a check in `internal/bank/rules.go` first, then a `/fix-questions` pass over what it flags: never a pass over the whole
bank. By hand, for a fix or a few questions:

1. **Find the gaps:** run `bank check` and read the day's runway, the balance report and the chapters' themes. Plan
   the batch from the shortest runway first (every place under 150 days at 1.5× its need before anything else), then
   the kinds a category lacks; about the same count in every category; and in each, its questions in the themes
   furthest short (those about Bulgaria first).
2. **Write** the questions into a batch's category files (new ones with the next free ids, `added` and `updated` set
   to today, a fact and a `theme` on each; changed ones whole, with their own ids), and put it in with `bank add`
   (`-check` first).
3. **Verify independently.** Give a fresh agent the new questions and answers (not your reasoning). It checks each
   one against reliable sources: the marked answer is right, no other option is also right, nothing is outdated,
   the wording has one reading, the fact is true, and the difficulty fits the definitions. It reports OK, FIX or
   DROP, with evidence. Apply the fixes, and drop what it can't confirm.
4. **Check:** `bank fmt`, then `bank check`: no errors (every rule above holds for the new questions), the
   categories within 2% of each other's mean (it fails otherwise), and no place's runway shorter than before the
   batch.
5. **Commit in `private/`** (`git -C private …`), one commit per batch, its message listing the ids. On the server,
   `almanac-bank` takes the new questions without a restart.
6. **Tell the owner** what went in: a short list of question → answer, with the fact, so they can read it.

Agents doing this work never send personal data anywhere: no names or email addresses in search queries, URLs or
User-Agent headers.
