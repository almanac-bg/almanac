// Who does what in /new-questions and /fix-questions: one model per role, pinned here for every run, whichever agent
// (Claude Code, Codex) starts it. Change a lineup only on the owner's word.
//
// Two lineups. `claude`, the default, needs only Claude: every role runs in `claude -p`, and nothing needs Codex or an
// OpenAI account. `mixed` puts the blind answerer on an OpenAI model in `codex exec`, for when the owner wants to try
// one; it runs only when asked for: ALMANAC_LINEUP=mixed (the owner's choice of 19 Dec 2026: Claude by default, OpenAI
// never required).
//
// The rule: the writer, the checker and the blind answerer are three different models, so that a mistake one model is
// prone to doesn't pass its own blind spot; and no run goes on with a weaker model when one is missing: run.mjs checks
// every model before the first agent starts and stops the run when an agent ran on another model.
//
// - writer: writes new questions (WRITE.md) and fixes old ones (FIX.md). A strong writer at half Fable's price, for the
//   longest stage.
// - checker: checks each writer's or fixer's work (VERIFY.md, CHECK.md), makes the final batch (CROSS.md) and audits
//   the sample (sample.js). The most capable Claude model, on the gate that matters. `bank add -checked-by` names it.
// - blind: answers the checked questions without the key (ANSWER.md). A third model, neither the writer's nor the
//   checker's, so that it is wrong where they are not (in `mixed`, of another maker too); where it is sure of something
//   else, the checker settles it from sources. It gets no web and no network: it answers from what it knows.
//
// cli: the program that runs the agent, `claude` (claude -p) or `codex` (codex exec). effort: Claude's --effort, or
// Codex's model_reasoning_effort. web: whether the agent may read the web (a Claude agent's WebFetch and WebSearch; a
// Codex agent's --search and network).
//
// A role moved to Codex reads its instructions as they are: WRITE.md, VERIFY.md, CROSS.md, FIX.md and CHECK.md name
// Claude Code's tools (WebFetch, Read), so read them through for that agent first.
const writer = { cli: "claude", model: "claude-opus-5-5", effort: "high", web: true, name: "Claude Opus 5.5" };
const checker = { cli: "claude", model: "claude-fable-5-2", effort: "high", web: true, name: "Claude Fable 5.2" };

export const LINEUPS = {
  claude: {
    writer,
    checker,
    blind: { cli: "claude", model: "claude-sonnet-5-5", effort: "medium", web: false, name: "Claude Sonnet 5.5" },
  },
  mixed: {
    writer,
    checker,
    blind: { cli: "codex", model: "gpt-6.3-astra", effort: "medium", web: false, name: "GPT-6.3-Astra" },
  },
};

// The lineup of this run: ALMANAC_LINEUP names it, `claude` when unset. A run started with --detach keeps it (the
// background process inherits the environment); resume a run with the lineup it started with, or the roles whose
// model changed run again.
export const LINEUP_NAME = process.env.ALMANAC_LINEUP || "claude";
if (!Object.hasOwn(LINEUPS, LINEUP_NAME)) {
  throw new Error(`ALMANAC_LINEUP=${LINEUP_NAME}: no such lineup (${Object.keys(LINEUPS).join(", ")})`);
}
export const LINEUP = LINEUPS[LINEUP_NAME];
