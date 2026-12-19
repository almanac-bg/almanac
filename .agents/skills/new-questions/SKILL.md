---
name: new-questions
description: Add a batch of new questions to АЛМАНАХ's bank, start to finish — the plan from the day's runway, a writer and an independent checker per category on pinned models, a cross-check, the bank check, the commit and the questions live on the server. Run as /new-questions [questions per category] [focus].
argument-hint: "[брой на тема, 30] [насока]"
disable-model-invocation: true
model: opus
effort: high
---

# A batch of new questions

**From Claude Code or Codex, the same.** Its agents are started by `.agents/runner/run.mjs`, each as a process of its
own (`claude -p` or `codex exec`) on its role's pinned model, whichever agent runs this skill: see „Running the
agents“ below. Never imitate a run with other agents or models: the pinned models and their independence are what the
bank's checks rely on.

`/new-questions` adds a batch to the bank and puts it live, then looks after the bank (players' reports, a sample
checked again: step 10): 30 questions a category by default (300 in all), or the number
given first (`/new-questions 50`). Any words after it are the owner's focus for the writers („повече за България след
2015“). Run it through without asking: the plan, the models and every check are fixed here, and the owner reads the
report at the end. Stop and say why only when a step below says to.

The rules for every question are the `questions` skill (`.agents/skills/questions/SKILL.md`); this skill is how a batch
gets made by them. It changes the bank only through `almanac bank add`, never by hand.

## The models

Fixed for every batch, never a session's default, and the same whichever agent runs it. Two lineups (the owner's
choice of 19 Dec 2026): **`claude`**, the default, needs Claude only; **`mixed`** puts the blind answerers on an
OpenAI model, and runs only when the owner asks for it (`ALMANAC_LINEUP=mixed`). Never choose `mixed` yourself.

| Who | Model | Why |
| --- | --- | --- |
| This session (plan, merge, report) | the agent that runs the skill: in Claude Code Claude Opus 5.5 (`model: opus` above), in Codex its own model | |
| Writers, one per category | Claude Opus 5.5 (`claude-opus-5-5`, effort high) | strong writer, half Fable's price for the longest stage |
| Checkers, one per category, and the cross-check | Claude Fable 5.2 (`claude-fable-5-2`, effort high) | the most capable Claude model, on the gate that matters, and not the writers' model: a mistake one model is prone to doesn't pass its own blind spot |
| Blind answerers, after the checkers | Claude Sonnet 5.5 (`claude-sonnet-5-5`, effort medium; no web); in `mixed`, GPT-6.3-Astra (`gpt-6.3-astra` in Codex; no web, no network) | a third model answers the checked questions without the key: it is wrong where the other two aren't (in `mixed`, a model of another maker); where it's sure of something else, the cross-check settles it from sources |

They are pinned in `.agents/runner/lineup.mjs`, per role, so neither the agent that runs the skill nor its settings
change them. The runner asks every model a line before the first agent starts, and stops the run if a model is
missing or an agent was answered by another. Then stop and tell the owner; never run the batch on a weaker model
instead, and never change the lineup to get past it.

## Running the agents

`batch.js` here, and `fix.js`, `blind.js` and `sample.js` of `/fix-questions`, are run by `.agents/runner/run.mjs`. It
needs `claude` installed and signed in on this computer, and for `mixed` `codex` as well (`node
<repo>/.agents/runner/run.mjs check` asks every model of the lineup a line; `ALMANAC_LINEUP=mixed` before it checks
that lineup, and so for a run). A run:

```bash
node <repo>/.agents/runner/run.mjs <script> --args <args.json> --run <run folder>
```

- **In Claude Code:** run it with Bash in the background (`run_in_background`) and wait for its notification; don't
  poll. If Claude Code's sandbox is on, run it with the sandbox off: the agents need their models and the web.
- **In Codex:** add `--detach`, and run it outside the sandbox (approve the command to run with full access: inside
  the sandbox its agents would reach neither their models nor the web, and `run.mjs` refuses to start). Then run
  `node <repo>/.agents/runner/run.mjs wait <run folder>` again each time it exits 3 (it waits up to 9 minutes).
- **What it says** (its exit, and its last line, the script's result as JSON): 0, done; 2, finished but not done (an
  agent failed, a category is missing, the final batch didn't pass): run the same command again to resume: an agent
  whose result is kept isn't started again; 1, stopped: read why in `<run folder>/run.log`. A model missing or
  replaced is the owner's to settle.
- Everything of a run stays in its folder: `status.json` (where each agent is), `run.log`, `result.json`, and per agent
  `agents/<label>/` (its prompt, its transcript, its result). A new run, as opposed to a resume, takes a new folder:
  the runner keeps an agent's result by its prompt.

## Steps

`<repo>` is the checkout you're in (`git rev-parse --show-toplevel`). `<bank>` is the private bank: `<repo>/private`, or
in a worktree the main checkout's (`$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/private`).
`<batch>` is `<repo>/work/batch-<date>` (`work/` is outside git, and the same place for either agent). Run the
`almanac` commands as `go run ./cmd/almanac …` from `<repo>`.

**Whenever you stop before the end** (a step below says to, or something fails), first put things back: `<bank>` as
it was (`git -C <bank> checkout -- . && git -C <bank> clean -fd -- images`, unless the batch is committed already),
and the lock removed. A lock left behind holds the next batch up for a day.

1. **Make sure the bank is ready.** Stop and say why if any of these fails:
   - no other batch runs: `<bank>/.git/new-questions.lock` doesn't exist (if it does and is over a day old, it was
     left behind: remove it). Then write the lock: the date, this session's folder;
   - `git -C <bank> status --porcelain` is empty, then `git -C <bank> pull --ff-only`;
   - `bank check <bank>` has no errors;
   - `<repo>` has the rules as they are now: `git -C <repo> fetch origin main`, and `git -C <repo> log --oneline
     HEAD..origin/main -- internal/bank cmd/almanac .agents/skills` prints nothing (else the batch would be checked by
     old rules, and the server, which has the new ones, would refuse it at the end: update the checkout first).
2. **Fetch the days' questions** from the server, so that the runway counts what the days have left, not the whole
   bank (only question ids and the last day drawn come back, nothing of a player's):
   `ssh -i ~/.ssh/hetzner -o BatchMode=yes root@2.31.121.12 systemd-run --pipe --wait --collect -p User=almanac -p EnvironmentFile=/etc/almanac/env /usr/local/bin/almanac bank used > <batch>/used.txt`.
   Its second line is `# through <the last day drawn>`, its third `# today <the day> <its questions, each with the
   version the day keeps of it>` (what a bank put live that day must not change: `bank check -used` warns, and warns
   too when the list is of another day than the one it is read on, or was read in a day's first minute, before the
   server kept its questions); if the command fails, say so and plan without
   `-used` (the runway then counts the whole bank and overstates it).
3. **Plan.** `bank plan -n <N> -json -used <batch>/used.txt <bank> > <batch>/plan.json` (N = the number given, else
   30), and add the owner's focus to it as `"focus"` if one was given. Show the owner the text plan (the same without
   `-json`) in a few lines: how many, which places of the day, the runway before → after with the day the shortest
   runs out on, how many about Bulgaria, and the themes each chapter writes into (the plan's `themes`: the ones
   furthest short of their targets, the Bulgarian ones first). Don't wait for an answer.
4. **Write and check.** Write the run's arguments, `<batch>/args.json`:
   `jq -n --slurpfile plan <batch>/plan.json --arg batch <batch> --arg repo <repo> --arg bank <bank> --arg skill
   <repo>/.agents/skills/new-questions '{plan: $plan[0], batch: $batch, repo: $repo, bank: $bank, skill: $skill}'`.
   Then run `<repo>/.agents/skills/new-questions/batch.js` with `--args <batch>/args.json --run <batch>/run`, as
   „Running the agents“ says. It runs ten writers, each category's checker as soon as its writer is done, then the
   blind answers, then the cross-check over all ten. If it ends not done (an agent died, a category missing, or the
   final batch didn't pass), run the same command again: what finished is kept. Two failed resumes: stop and tell the
   owner.
5. **Read what came back:** the cross-check's result and `<batch>/final/REPORT.md`. Every category adds the same
   number; if it's less than N, the report says why, and you say so to the owner. If more than a fifth of the batch was
   dropped, read the checkers' `verify/<cat>.md` for a pattern (a writer that guessed, a misread rule) and say it.
   A question the report left out as a true exception to a rule (no agent of the batch waives one) is yours to
   judge: if the exception is true, it goes in after the batch by the `questions` skill, in a batch of its own with
   its `waivers.json` (`bank add -waivers`).
6. **Add it.** `bank add -checked-by "new-questions fable-5.2" <batch>/final <bank>` (the checkers' model: change it
   with `.agents/runner/lineup.mjs`; never `-waivers`: without it `bank add` refuses a batch with a `waivers.json`, which here is an
   agent's mistake, a question let past a rule that nobody judged), then `bank fmt <bank>` and `bank check -used
   <batch>/used.txt <bank>`: no errors, the
   categories within 2% of their mean, and no place of the day's runway shorter than in the plan's `days`. If anything fails,
   `git -C <bank> checkout -- . && git -C <bank> clean -fd -- images` and stop. Read the chapters' themes in the
   check's report: each theme the plan wrote into is closer to its target than before.
7. **Fix what the batch found in the bank.** For the problems in REPORT.md about questions already in the bank: check
   each yourself from a source, and fix the real ones by the `questions` skill (set `updated`; a change in what a
   question asks retires it, and its replacement goes in the same cell). Keep these in a commit of their own.
8. **Report.** Write `<bank>/reports/<date>-<slug>.md` in Bulgarian, in the form of the newest report there: a title,
   a short paragraph (what the batch is for, how many, the runway before → after, live per category), one line on the
   process with the models (писатели: Claude Opus 5.5; проверка и обща проверка: Claude Fable 5.2; слепи отговори:
   Claude Sonnet 5.5, или GPT-6.3-Astra в `mixed`) and how many were
   fixed and dropped; then by category, each question: id · kind/difficulty · flags (дата, България, с картинка) — text →
   answer, and its fact in italics.
   Keep the batch's record beside it: `<batch>/plan.json`, `final/REPORT.md` and the checkers' `verify/<cat>.md` into
   `<bank>/reports/<date>-<slug>/` (each question's sources are in the question itself).
9. **Commit and put it live.** In `<bank>`: `git add -A`, commit `feat: <count> questions …` (what they are for, the
   bank's size per category after; the body lists the ids by category), `git push`. Then on the server:
   `ssh -i ~/.ssh/hetzner -o BatchMode=yes root@2.31.121.12 almanac-bank`. Its first line must be the bank's count
   (`…: N questions (M live)`, M the new live total), its second the problems counted (`…: 0 errors, W warnings
   (by rule)`: anything but 0 errors stops it before the bank on the server moves, with the errors), and its last `live: <your commit>` (the server confirmed it plays it). If the push
   or the server step fails, say so; the batch is safe in the commit. `almanac-bank` and a deploy of the game share one
   lock: if a deploy is under way it says so and waits for it, by itself. Let it wait; never reload the bank another
   way (a reload during a deploy's health watch sent a healthy release back, 23 Nov 2026).
10. **Look after the bank, in the same run.** One command is all the owner keeps the bank with,
   so a batch also does what keeps the questions already live good, by `/fix-questions`' SKILL.md (read it; its
   scripts, models and steps, with `<work>` = `<batch>/fix`):
   - **The players' reports:** its „The upkeep“, all three steps (the reports resolved on the server at the end). If
     `bank reports` and `bank suspects` give nothing, there is nothing to do.
   - **The batch's sample:** its „The sample“ on the batch just added: `sample.py draw … --since <the batch's added
     date> --size 90 --seed <today as YYYYMMDD>`, then sample.js on its three sheets (its run folder
     `<batch>/fix/run-sample`). A fault it finds is fixed like an
     upkeep item (`--judge signals`), and goes into the batch's report with the count („90 от новите, проверени
     наново: N грешни, M недостатъка“). More than one wrong in 90: say so first, and read the checkers' notes for why.
11. **Tell the owner,** in a few lines: how many went in, the runway before → after, how many the checks dropped and
   the worst they caught, what was fixed in older questions and how many players' reports, the sample's count, a
   handful of the new questions (question → answer), and the report's path.
12. **Clean up:** remove the lock and `<batch>` (its record is in the bank's commit now), and anything else of yours.

## When it goes wrong

- **The bank changed under the batch** (another session committed to it): `bank add` refuses ids that aren't the
  next free ones (an id the bank has now reads as a change to that question, refused with "or, as a new question,
  it takes the next free id"). Renumber the final files from the new `firstId`s (the ids aren't used anywhere yet) and add again.
- **`bank add` says „its kind changed“:** a question keeps its kind for good. Retire the old one (`retire.json`:
  `{"id", "why", "by"}`) and add the new one with a new id.
- **`bank add` says „added is …: a new question is added today“:** the batch took more than 7 days from its plan. Set
  `added` and `updated` of its questions to today and add again.
- **`almanac-bank` says „not taken: … has errors“ with an unknown field or „no such rule“,** while `bank check` passes
  here: the server's program is older than this checkout (a field or a rule it doesn't know yet). Nothing moved on
  the server and the game plays the bank it had. Get the game's release live first (`https://almanac.bg/api/health` shows the version it runs), then run
  `almanac-bank` again. Never the other way round: the server never goes back to a program older than its bank
  (`almanac-deploy` refuses one that can't read it).
- **A writer or checker ran out of web search:** the brief tells them to fetch pages directly; what they couldn't
  confirm is dropped, and the cross-check fills from spares. A category far short: resume, or run that category again.
- **Never** skip the checkers or the cross-check, relax a rule to keep a question, or put a dropped question back
  without a source.
