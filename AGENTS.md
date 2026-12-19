# АЛМАНАХ: notes for coding agents

These notes hold for every agent that works in this repository (Codex, Claude Code or another): nothing here assumes
one. How to run the game and the checks CI runs is in [README.md](README.md) (Разработка): read it first.

## Before anything else

- **Is main red?** Run `.agents/hooks/main-red.sh` (Codex and Claude Code run it for you as a session starts, once
  their hooks are allowed). It prints a failed check or deploy on main, and Dependabot pull requests ready to merge;
  nothing when all is well. A red main is fixed first, by whoever sees it.
- **Which checkout are you in?** Several agents share this machine, and one may switch the branch of the main
  checkout while another works in it. Do long work in a worktree of its own, and check the branch after a pause.

## The questions

The questions are the game: a wrong answer is the worst bug АЛМАНАХ can ship. Before any change to them (new ones,
facts, wording, difficulty, a reported question) read `.agents/skills/questions/SKILL.md` and follow it. The real
bank is a private repository cloned into `private/`; without it the game runs on the sample in `bank/sample`.

## Skills

The skills are in `.agents/skills/` (`.claude/skills` links to it, for Claude Code):

| Skill | What it is | Where it runs |
| --- | --- | --- |
| `questions` | the rules for every question, fact and picture | any agent |
| `new-questions` | a whole batch of new questions: writers, checkers, blind answerers on pinned models | any agent, with `claude` installed |
| `fix-questions` | fixes by the bank's rules, the same way | the same |

`new-questions` and `fix-questions` run many agents through `.agents/runner/run.mjs`, each a `claude -p` or `codex
exec` process on the model its role has in `.agents/runner/lineup.mjs` (writers Claude Opus 5.5, checkers Claude
Fable 5.2, blind answerers Claude Sonnet 5.5), whichever agent runs the skill. That default needs Claude only; the
`mixed` lineup (blind answerers on GPT-6.3-Astra, through `codex`) runs only when the owner asks for it. How to run it from Claude Code and from
Codex: `new-questions`' „Running the agents“. Never imitate a run with whatever agents or models you have.

## Formatting and commits

CI fails on anything gofmt or Biome would change, and on any Biome warning. `.agents/hooks/format.sh` formats each
file an agent edits and stops a commit whose files aren't formatted; Claude Code runs it from `.claude/settings.json`,
Codex from `.codex/hooks.json`. Where no hook runs, format the files you changed yourself before committing:
`gofmt -w <file>` for Go, `npx biome check --write <file>` for the client (`web/`, `e2e/`, JSON).

Never put `[skip ci]` or the like in a commit message: no check and no deploy would run on it.

## Privacy

Never send personal data anywhere: no names or email addresses in search queries, URLs or User-Agent headers.
