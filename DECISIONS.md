# Decisions

The owner's calls that the code alone doesn't explain, each with its reason. A session doesn't undo one of these on its
own judgment, however good the case: it says so, and why, and the owner decides. When the owner makes a new call, or
changes one, the session that hears it writes it here in the same pull request as the work. Mechanics live in the
packages' doc comments; this file holds only what must not drift.

## How the work is done

- **The session owns the product (owner, 2026-11-21).** The session is the product's PM and PO: it decides the
  product, its design, its priorities and its quality, and answers for them. The owner provides the money
  (infrastructure, servers, domains, accounts) and access where only the owner's hands can do it, asked for as one
  short, concrete step. A session never hands a product decision back to the owner, and every decision carries its
  own reason, never "the owner said so" or "it was approved". The owner's wishes and complaints are an opinion worth
  hearing, not an order: the session weighs them, argues back when they're wrong, and adopts them only on their
  merits. The calls written below stand until the owner changes them (owner, 2026-11-24): a session that thinks one
  wrong says so, and why, as the top of this file says.
- **The owner gives a purpose; the session decides the rest** and says why in a line. A question back is only for what
  is truly the owner's: money, legal, credentials, something that can't be undone, a change to a decision below.
- **The right shape, not a pleasing one.** Asked „ok?“, give the trade-off first: what it duplicates, what it should
  replace. A complaint („I don't see it“) is a reason to rethink the design, not to add another way in.
- **Asked for an opinion, give your own,** even against a decision here: say where it's wrong. Building still follows
  the decision until the owner changes it.
- **Made for ourselves (the owner, 2026-12-10, „веднъж за винаги“).** A change is judged by whether we, who make the
  game, love playing it: never by guessing what other people would like. A game we don't love won't be loved; one we
  don't love but think others will is as bad. No argument from „players would want“, „a new player expects“ or
  „people like“; argue from playing it ourselves. Nor from a known game that works (Wordle and the like): its pattern
  made the quiet, minimal version before v7, which bored the owner so much he didn't open it. Bold, alive and ours,
  never a safe, mediocre copy to please someone.
- **The best finished product,** not one tuned to today (few players, little time). Effort is never the reason to
  leave something out.
- **Fast over ceremony.** Merge is deploy; nothing waits on the browser tests (CLAUDE.md, Shipping). Work from several
  builders at once gets an independent review before or right after it merges.
- **No open-source ritual** (contributing guides, templates, changelogs by hand): the repo serves the game and the
  sessions that build it.
- **No mechanism for a risk already covered, and no experiment or metric whose answer can't be read:** a review's
  finding gets the smallest fix, not a system (the owner's delegation, 2026-11-21).

## The game

- **The direction (owner, 2026-11-20; final).** The owner asked for one direction to keep for years, after which the
  work is only fixing and finishing; it was set after eight rounds of independent review (simulations, player panels,
  evidence, security), whose last round found no flaw in it. *Every day ten questions; each one a player gets right in
  the issue writes its fact in ink in their Алманах; their grade in a chapter says how much of it the book holds in ink;
  played alone, with friends, and beside all of Bulgaria.* Not to drift:
  - **Three places:** Днес (the issue and, on its result, the day's rivals), Алманах (the book), Приятели (friends).
    The bar's face opens the player's Алманах (2026-12-10, v7: Профил went into the book's title page, `/me` goes to
    `/almanac`); Настройки opens from its foot. Nothing else gets a place. The day among friends is about the day's
    issue, so it is Днес's (2026-11-22), and Приятели is what it says, the people, on one page with no tabs: who asks
    to be friends, and the friends. The day has no board of its own and no page of its own (see „The day after play“).
  - **The issue is asked once.** Its score is the number right out of 10; a close answer is „близо“, not right. No
    points and no bonus. No played question is asked again (no Втори шанс, no past issues), and a share link opened
    after its day opens today's issue.
  - **Time never counts:** not in the score, not in a tie (two rivals even in right answers and the hard number's
    closeness are a draw).
  - **Right or not** (owner, 2026-11-21, the direction audit): „близо“ is the number's alone. An order is right or
    wrong (dealt all four of its items again since 2026-11-23, the owner; three from 21 Nov); a question's hardness
    counts right answers, never a partial score. Every right answer sounds the same: nothing counts a
    row of them.
  - **The kinds** (owner, 2026-11-23): choice (with pictures), true-or-not, number, order (4 items), match and split.
    Clues („Подсказки“) are switched off (2026-11-23, the owner): with only right or wrong, waiting for clues was
    pointless. Their questions stay in the bank, never dealt, and no new one is written (`bank.Off`); match and split,
    converted to choices on 21–22 Nov, came back as they were.
  - **The issue's shape** (2026-11-23): one puzzle a day (an order, a match or a split, in turn), so that a single
    slip on an all-or-nothing puzzle can't sink the day as three of them could, and two pictures (an easy one, and a
    medium one while the bank has them, written for by the runway); the rest plain choices, a true-or-not and the hard
    number last (`daySlots`).
  - **Ink.** A right answer in the issue, the first time a player meets that question, writes its fact in ink. Every
    other fact a player meets (a miss; once, any answer in chapter games and duels) is in the book in pencil („в молив“,
    grey), as met. A chapter says what it knows (its ink) and what it has in pencil (2026-12-09, the book of the v7
    redesign: „146 знам · 7 в молив“); only ink counts toward a grade.
  - **The masthead says the day's name** (the owner, 2026-12-09, v7): a national day's, else a name day's, the
    best-known saints' days only, fixed or moving with Easter („Брой 29 · неделя · Никулден“), on the share and the
    card too. Nothing else changes for a name day.
  - **Повторение** (the owner, 2026-12-09, v7): what a player has in pencil comes back a week after they last met it,
    after the day's ten, three a day at most, the longest waiting first, on pencil's quiet grey. Answered right, it's
    written in ink („Сега го знаеш!“, „Вече е с мастило“) and counts toward its grade as the issue's ink does; missed, it stays in
    pencil and comes back a week after („Остава в молив още седмица“). One a day, the day's result's
    action while it waits; no score of its own, nothing for the streak or the rivals. A fact missed in the issue says
    so as it's missed („В молив“, „Повторение след седмица“): the week, never a date it might miss.
  - **Each chapter's seal (печат) is its grade** (the owner, 2026-12-09, the v7 redesign, replacing the book-named
    ranks Бележка to Летопис): a teacher's mark from its ink, never falling, Среден 3 at 5 facts, Добър 4 at 20,
    Много добър 5 at 50, Отличен 6 at 150, the highest; under 5, none (an empty ring). The seal is wax in the chapter's
    colour with the grade pressed in it. A grade risen is told once, the first too („Нова оценка“). The way to the
    next grade is said in words on the chapter („Още 15 факта с мастило до Добър 4.“), never as a bar (2026-12-10, v7); a
    player's grades are on their profile and in their Алманах, never with their name nor on their face (the owner,
    2026-11-22, „махни печата от аватара навсякъде“); no seal is worn, none chosen. No check against guessing: a grade
    claims nothing a count doesn't hold. A seal's reward is the seal itself: it unlocks no face.
  - **The book is the issue's and Повторение's alone** (the owner, 2026-12-10): a fact met in a game of a kind that
    went (a chapter's game, a duel) is no part of it, and doesn't come back in Повторение; those were in pencil only,
    so no grade changes (migration 0137).
  - **The Алманах is a book** (the owner, 2026-12-09, v7), on the night blue: its title page (whose book, „знам“,
    „в молив“, the days in a row) and its contents, a line a chapter (the seal, the name, dots, the grade in words and
    its ink), and beside it (under it on a phone) the chapter last written in; a chapter is a leaf of the book, its
    entries „Знам го“ in ink and „В молив“ in pencil, the latest first.
    These are the only levels, titles and unlocks; nothing else adds up across games (no XP, currencies, goals,
    achievements, notes as rewards, lifetime totals, rating, divisions, leagues, rooms). Anything live stays out until
    the owner reopens it: he reopened it once, for Вечерта (2026-12-09, v7, below), which keeps a place and nothing else.
    The book's title page names its whole ink („знам“; 2026-11-22, then on Профил, which v7 folded into it): ink, summed, earned only by the day's issue,
    so it adds no second score. No statistics of one's answers on it (2026-11-22, the owner: a chapter's „% верни“ on
    the profile was mocked up and declined, „не ме кефи, остави“): not to be proposed again.
  - **The streak counts days the issue was played** and forgives up to two missed days a week by itself; an ended
    streak's number is never named. The result shows it from its first day (2026-11-23, the owner: a player's second
    day, the one that decides whether they stay, showed nothing of the first): „30 дни поред“ under the dial. It reads
    „N дни поред“, „1 ден поред“ everywhere (the title page, a player's page, the result), as the v7 mockup draws it.
    The cover has no streak block (the owner's v7 mockup, 2026-12-10: the date, the dial, what waits): it says the
    streak only in a line of what waits, when a missed day was forgiven or it ends at midnight without the day.
  - **Duels and chapter games went (the owner, 2026-12-09, v7):** the day's ten, Повторение, the Алманах, friends
    and the Арена are the game; a duel's and a chapter's past games stay the players' history, their facts in the book.
  - **Приятели is the month among friends, and groups** (the owner, 2026-12-09, v7): every friend who plays the day's
    ten is a rival for the day (Днес), and the month is kept against each, days won : lost by the day's verdict, from
    nothing each month (on Приятели beside today's right answers, and under a rival opened on Днес, „Декември: 11 :
    14“). A group is made with a name and its link is sent to a chat: whoever opens it and joins becomes a friend of
    everyone in it at once; its page ranks the month's right answers and Приятели says who leads („мама води декември
    с 51 верни“). Fifty in a group, twenty groups a player; a guest joins once they've played a game (from the link,
    the day first, then „Влез в групата“ as the result's action). A member leaves and keeps the friends. No chat, no
    news, no board beyond the month.
  - **Friends** are added by username or email, a request the other says yes to, or from a day someone shared with
    you (owner, 2026-11-24): having played that day by its link, a player with no friends yet has among the day's
    rivals one action, „Покани човека, който ти прати връзката“, a request to whoever shared it, within the
    request's limits and from at most 20 people by one link; they see it with the link's issue, and its sender learns
    who it was only if they say yes: nothing they can see or do tells them before, whatever username they guess (a
    request by a link stands apart from one by username, and a no to it leaves it waiting on the sender's side). The share was the one way a new person came, and it left them with no friends, so the
    day's rivals and the push naming a friend never began for them; this rides on the link already shared,
    with no new link, page or noun. The personal invite link was removed (21 Nov): little use, much machinery, a
    separate link to make and send.
  - **A player's name is theirs alone** (owner, 9 Dec 2026: ten „Ицо Иванов“ are fakes): two names that differ only in
    case, spaces and dashes, or Latin letters drawn as Cyrillic ones are one name, and the second is told „Това име е заето“. Names
    two players had before were kept for the first; the later got a number („Ицо Иванов 2“), or a drawn name another.
  - **Приятели's dot is news since the player last looked there** (2026-11-21), on any device: a friend request.
    Opening Приятели clears it: it isn't a to-do count.
  - **Sharing:** the score and its tiles, never the answers, with a way into the same ten. A request by the link
    (Friends) names nobody to its sender until it's accepted (2026-11-24); the one who asks sees whom they ask by the
    link's first name and face („Добави Мария в приятели“, v7), „Някой“'s link as before.
  - **A shared link is a question** (the owner, 2026-12-09, v7, replacing „unsigned“): the link carries one of the
    sharer's right questions, the one fewest got right in the issue when it was shared (ties: the earlier; one asked
    by its picture, or a puzzle (its items nowhere), only if all are, as the card and the preview have only words), kept with the link; a day with none right carries none and works as before, naming nobody, as do links made before. One that carries
    a question says the sharer's first name (a drawn name: „Някой“). Opened that day by someone who hasn't begun the ten (not the sharer), the link's question is the first
    of their day, straight away, no cover, no sign-in: „Мария го знаеше. Само 41 % го знаят. А ти?“ over it (no
    number under 100 answers to it that day; „Само“ only under half); answered, the link's result (got it, in ink; or
    „Мария го знаеше. Ти още не.“, in pencil; how the sharer did, „Играй срещу Мария“), then the other nine in the
    issue's order, and „Мария изкара 7 от 10.“ on the result (a player with no friends yet has Мария as the day's
    rival there instead, the ten side by side, and the ask to be friends). Opened later, by one who began, or by the sharer: as
    before. Its card is the question on paper, how many know it, the dare and the dial lit by it; its preview's text is
    the question. Never the answer, on the card, in its address or in the preview. Chosen in building it: the run
    keeps the question's place in the issue for every answer (a friend's ten, the review, the void, the tie go by the
    issue as for any run), only the dealing differs; the percentage is the day's, so the card's address names it and
    an old address is drawn anew (not kept); a reload on the question loses the dare, not the question; the share
    sheet shows and shares the link's own card. An answer to the question a link dealt first counts in neither the
    link's percentage nor the day's crowd (its player saw it on the card, maybe long before, and could look it up),
    but it inks as any right answer in the issue does; the percentage is counted again once a minute at most.
  - **A result has a budget:** the score in the issue's dial, what the day wrote in the book (its ink by chapter, a
    grade risen: 2026-11-22, no single question picked out of the ten), the streak with today's in it (2026-11-23, the
    owner: it grew out of sight once the „Утре“ card went), one action (Повторение while it waits, else „Сподели“), the day's rivals, how Bulgaria did on average, and the player's place in one line (no
    „Утре“ card, nothing of tomorrow's issue: 2026-11-22, the owner: superfluous). Everything else is in the
    questions' dialog, off the page: one dialog for every game's questions, opened by
    „Прегледай въпросите“, by the score's card, and by a tile at its question (2026-11-22, the owner: the list in the
    page made the result long). A
    wrong game is never celebrated; a best grade rising and a ten of ten are the only big moments.
  - **The day's questions say how the player's friends did** (owner, 2026-11-22): in the day's questions' dialog,
    under how Bulgaria did with each question, which of the friends who finished the day got it right (up to four by
    name, each with their sign; more, two rows, those who did and those who didn't, each opening to its whole list);
    never before the player has finished, never anyone's answers. The day is the same ten for everyone, and this turns
    a score into something to talk about. The day's issue only: Повторение has no friends in it. The faces there are the players' faces alone, as everywhere.
  - **The player's nouns are a closed list:** Брой, близо, серия, тема, Алманах (глави, факти, мастило, молив), печат, оценка,
    повторение, група, месец, приятели, класация, споделяне, профил, напомняне. Adding one is the owner's
    call.
  - **What questions are about is a „тема“; „глава“ is the book's word** (owner, 2026-11-22, undoing „глава“
    everywhere): in the Алманах a topic is a chapter of the book („Глава 1“ over „Обща култура“, „Главите“), and
    everywhere else it's a „тема“ („всяка от десетте теми“, „тема „История““, „Към темата“, „Печат за
    тема“). „Глава“ read oddly out of the book: one is „силен в тема Технологии“, never „в глава Технологии“
    (`language.test.ts`: „глава“ is said only in `screens/almanac.ts`).
  - **The rule for later.** A change is made only if it makes the issue better or names the measure it moves and what
    it removes; adds no noun; keeps every place's budget; is good at zero (first player, first day, 0 right, no
    friends); pays one deed once; removes at least as much as it adds while effects are too small to detect (judged
    before and after, by the players who come back: `/admin`); and answers „Built to hold“ (CLAUDE.md). "Makes the
    issue better" means it changes only the questions, the clock or the play screen and adds nothing outside it. A
    fix restores stated behaviour; polish adds no data, count, block or notification.
  - **The bets,** each read from what the game keeps anyway (runs, facts, shares), by a query when it's asked,
    never by new tracking, but for one count: that ink from the issue alone is enough progress (D30 of the players
    whose games are only the day's); that the share brings players (new players beside the days shared, and of them
    „Нови по връзка“, day by day). That one count (owner, 2026-11-24) is of the new players whose first game, the day's
    issue played as a person plays, began on a page opened by a shared link: a mark on that game alone, that it came by
    a link and not whose (privacy.go says so), counted as /admin draws, so a guest who signs in to an older account,
    not new after all, drops out of it as out of „Нови“ (a count a day kept apart couldn't). Without it, a day the share brought players can't be told from a day a mention or a search
    did, and the bet that justifies sharing can't be read.
  The decisions below that this replaces are gone from this file.
- **The day's ten questions are the heart;** everything else serves them or stays out of the way. A new system replaces
  one or proves it's needed (CLAUDE.md, Direction).
- **For everyone, not for a group.** The game is made for any player, not tailored to one audience (children,
  classrooms, schools): no levels, question pools, filters, reports or texts that exist for one group (owner,
  2026-11-18, after the product review's classroom items).
- **Duels and chapter games went (the owner, 2026-12-09, v7):** the game outside the day is Повторение (and,
  apart, the Арена); a chapter is a leaf of the book, never a game.
- **Вечерта** (the owner, 2026-12-09, v7: „one game, one day“, ten quiet questions by day and one loud live hall at
  21:00; rules by the session, 2026-12-10, `play/evening.go`). Every day at 21:00 Bulgarian time, at `/evening`, part
  of Днес (no place of its own), on the night's stage. The hall opens at 20:50 to anyone who has finished the day's
  ten (the day first, always: watching too); in it by 21:00 is a seat, after it is watching („● Гледаш“). One question
  a round, 15 seconds, a choice without pictures or a true-or-not, the same for the whole hall; then the cut: the
  better half go on, ceil(n/2), right before wrong or none, then the faster (as sent, clamped as the Арена's), then
  the earlier seat; two left play the final, the faster right answer wins, up to five questions, after them the faster
  answer of the last, and neither answering, both first. Fewer than two at 21:00: no game, said as it is, with the
  hall's link to share. No simulated players, ever. A place is kept („4‑то място от 37“), said on the next day's cover
  („Снощи във Вечерта“); the day's result has a line of when tonight's is, until it's over; the questions it served are met (never asked again,
  as the Арена's), and it writes nothing else: no ink, no pencil, nothing to the day, the streak, grades or the month.
  Вечерният брой, the day's question the fewest knew, shows on the hall's page only to one who has played the day.
  The session's choices: a fixed timeline from 21:00 (a step every 25 s: 15 s to answer, settled 2 s after, the
  answer and the cut in the rest), settled by whichever call comes first (and the server's minute), one caller at a
  time, so a restart loses nothing; a server away for more than a step mid-game calls the evening off (a cut by seat
  order alone, with nobody able to answer, is no game), and so does a deck the bank can't fill, each said as it is on
  the page („Грешката е наша“); the page sits a player down by itself as the hall opens; a seat's rounds from the
  seats at 21:00 (easy, then medium, then hard; the final medium); none of today's or the days ahead's questions, nor,
  while the bank allows, a fact due back in Повторение within two days for anyone in the hall; the question shown,
  and the final's names, only to one who has played the day (a visitor, or one who hasn't, sees the hall's faces);
  a question met by those still in as it's settled, by one who answered it, and by one watching (or out) whose look
  showed it; a wrong answer named in Вечерният брой from 30 % of the day's answers; no push and no mail.
- **Accessibility for special needs comes later, not now.** No new work for screen readers, extra time, pausing the
  pace or similar needs until the owner calls for it; what the game already has (contrast, labels, the axe checks)
  stays and isn't broken. Layout that breaks for ordinary players (large system text, small tap targets) is not this:
  it's fixed as any bug (owner, 2026-11-18).
- **Removed to keep the game simple** (owner, 2026-11-19; sharing came back with the redesign): past days'
  questions (the archive of past issues, and going over a game after its day), winning a broken streak back, and the
  year's report; and on 20 Nov, Профил's chart of the days („Твоите броеве“), Начало's line of how yesterday ended,
  Класации' „Вчера“, the book's notes and profile totals (on the direction), Втори шанс (the questions got wrong, asked again days later), the weekly leagues, rooms
  (playing together with a code; the games played in them stay the players'), and blocking players (a request can
  still be declined, a friend removed); and on 9 Dec duels and chapter games (v7). The
  Алманах's facts are a chapter's entries, the latest first, each dated with where it was learned (the edition's
  mockups, chosen 20 Nov), never one list of them all. Friends are added by username, email or a shared day (Friends).
  Don't bring any of them back, or something in their place, without the owner's call.
- **Gamification only from what the game really counts:** no invented currencies, no random boxes, never real money.
- **The Арена is a world of its own** (owner, 6–8 Dec 2026, mockups v1–v46, built as v46 shows): an exception to „The
  direction“, made by the owner and only for `/arena`. It is not one of the three places and is linked from none of the
  game's pages; its own dark look, sound and words (мач, рунд, опит, жокер) are outside `web/DESIGN.md`. There, and
  only there, the direction's rules are set aside: time counts (a right answer earns more the sooner it comes, ties go
  to the quicker, the final's point to the faster right answer), a row of right answers is named („серия“), one number
  adds up across matches (опит, with its board), and the player's page has statistics of their answers. The day, the
  Алманах, its ink, grades and seals, the streak and Приятели are untouched by it, and none of it is brought into them,
  but for one thing: a question the Арена served counts as met everywhere (not dealt again while others remain, and
  never ink later), as any question played does.
  Only for players with a profile (owner, 8 Dec): without one, no game but the day's issue; /arena sends a visitor
  signed out, or a guest of the day, to sign in, and back.
  How it plays: twenty in a match, the last going after each round (20 → 12 → 6 → a final of two, first to three).
  People come first (owner, 8 Dec): those who press ИГРАЙ near the same time share a room and play one match, and
  the seats nobody takes are players the server plays itself, with faces like players' and abstract names, never a
  person's nor any player's („Енигма“, „Призма“, „Вихър“: owner, 9 Dec), sitting down over the wait so the room is full as it starts; they give way to a person who comes, so a room is open until twenty
  people are in it, and one waiting for someone about fills as it waits, never full from the start. Nobody waits long: alone, the room starts in 6 s (or at once, „Почни
  веднага“); with someone else about, 25 s, 5 s more for each person who joins, never past 40 s. The front page's
  ring of faces stays alive, the people waiting among them. The questions
  are the bank's choice and true-or-false ones without pictures, never the days ahead's; the server deals them, times
  and checks the answers. Two jokers, „Двойно“ and „50 на 50“, each once a match, never both on one question (owner, 8
  Dec). It is for fun, not to find a genius (owner, 8 Dec): the rounds start with the easiest of the
  easy (the third of them most players know) and grow harder (round 1 three of those and an easy one, round 2 two easy
  and a medium, round 3 two medium and a hard, the final medium), and the server's players are a little under the
  average person against the clock, so one who knows as much as most comes through the first round more often than
  not. They play as people do (with an expert, 8 Dec): a question the game's players mostly know they mostly know, and
  answer once they have read it; one they don't, they guess, mostly later, or now and then let the clock run out, and go wrong
  where people went wrong. They take no joker, have faces of their own (none a player had as they sat down), and come into rooms by the faces the ring
  showed them by. The room waits only for someone on the front page in the last 20 s, and „в Арената сега“ counts
  the people waiting in a room too. Not done: the same server's players from match to match, matching people by опит
  (only once two rooms gather at once most evenings). опит is a rating, as chess has (owner, 8 Dec): a match is a meeting with each of the nineteen others, won against
  those placed below, and moves опит by how they went against how they were expected to by the two's опит (a gap of
  1000: ten to one), at most 100 a match (200 in the first 12); the server's players show the опит they play at, 1500
  in the middle. Everyone starts at 1500 (all started again then); coming where one is expected to holds it, so it
  measures how well, not how much, one plays: about 1700 for the average person, 2300 for third or fourth on average,
  4000 hardly ever. Time away takes nothing; 30 days without a match take a player off the boards until the next.
  Leaving a started match counts as the last place of those still in. A player's face is a number no
  other player has. Declined there: a crown, levels, leagues, a collection, sharing, a tutorial, a weekly board,
  friends playing now, reactions, music under a question.

## Questions

- **The real bank is private** (`almanac-bg/almanac-questions`, in `private/`): answers that leak make cheating and
  copies. Only `bank/sample` is public.
- **The bank grows by the day's runway** (how many days each place of the day has left), chapters kept equal in size.
- **Balance by adding, never by retiring.** A question is retired only for a real flaw (wrong, stale, weak, a twin that
  gives another away), never to make room.
- **Rules are code** (`bank lint`), so a later change of a rule is a query, not a pass over 14 000 questions.

## How it looks and speaks

- **The stage** (owner, 2026-12-09, replacing „a bright almanac“): the Арена's look brought to the whole game, from the
  prototype the owner approved (v7); built place by place, Днес and the run first. Two materials, a lit stage and warm
  paper on a hard shadow; colour as intensity, the day's ten climbing blue, pink, fire and black; lime only for right,
  yellow only for the player, red only for the clock; the display face italic and heavy. `web/DESIGN.md`, „The
  stage“, holds the rules.
- **Every player has a face of their own** (owner, 2026-12-09, in the same prototype, replacing the animals): the
  Арена's faces, bold shapes on a dark disc, everywhere a player shows, no two players alike. A new player is given
  the first free one; a tap on it on the Алманах's title page gives another free one, as many times as they like. Nothing on a face,
  ever (no seal).
- **A drawn name reads as a person's nickname** (2026-12-10, the v7 clean-up: an animal and a number, „ЕЛЕН 891“ in
  the month's capitals, read as a bot): two Bulgarian words, a likeness and a thing of the land or the sky („Тиха
  река“, „Мъдро перо“), never an animal, a person or an English word; a number only once the pairs run short. The
  animals drawn before are drawn again as the server starts (never chosen, so nobody loses a name; the face stays).
  A drawn tag is „n“ and digits, no word; one drawn before stays (someone may have written it down).
- **The day after play** (owner, 2026-12-09, the same prototype, replacing the day's board): the result is the cover
  played, on the stage (black, the climb's top, for 7 right or more; else blue: the v7 mockup): the masthead, and the score in the middle of the issue's dial,
  its ten round it as they went. Beside it „Днешните съперници“: each friend who played, by first name and face, the
  player's score against theirs („7:9“) and who won, decided by right answers, then the closer number
  (still equal, a draw), the first opened to the ten side by side; then „Средно за България днес: 6,2“, and one line,
  „В България: 312-о място от 2418“, said whatever the place (the owner's prototype says a low one too). No board of
  everyone, no tabs, no spread: the day is played against friends and beside the country. The v7 mockup (2026-12-10)
  adds, under the dial, „Знаеш 8. Другите 2 са в молив…“ and the streak; a grade risen on paper; the day's card as it
  goes, with „Изпрати“; the friends who haven't played („Деси и Тодор още не са играли.“, „Прати им въпроса“); and one
  ask at a time at the foot (a group come by its link first).
- **Art never changes the rules.** Asked for pictures, draw pictures; a drawing doesn't change what the game gives
  because it exists (#234, undone in #236).
- **The mark is the rosette, leaning** (owner, 2026-12-09: its four petals at 45°, the upper right gold): abstract, not a
  letter, no gradients. Ask before changing the mark itself.
- **Bulgarian for players, English for code and URLs; never Bulgarian in Latin letters** (`/daily`, not `/dnes`).

## Phones

- **No app for phones** (owner, 2026-11-20): the game is the website only, played in the phone's browser. An app (a
  shell around the site, with notifications through Apple and Google) was built and removed; don't propose it again.
