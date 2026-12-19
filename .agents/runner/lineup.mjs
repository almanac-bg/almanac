// Who does what in /new-questions and /fix-questions: one model per role, pinned here for every run, whichever agent
// (Claude Code, Codex) starts it. The owner chose this lineup on 19 Dec 2026 (sketches „А и 2“); change it only on
// the owner's word.
//
// The rule: the writer, the checker and the blind answerer are three different models, so that a mistake one model is
// prone to doesn't pass its own blind spot; and no run goes on with a weaker model when one is missing: run.mjs checks
// every model before the first agent starts and stops the run when an agent ran on another model.
//
// - writer: writes new questions (WRITE.md) and fixes old ones (FIX.md). A strong writer at half Fable's price, for the
//   longest stage.
// - checker: checks each writer's or fixer's work (VERIFY.md, CHECK.md), makes the final batch (CROSS.md) and audits
//   the sample (sample.js). The most capable Claude model, on the gate that matters. `bank add -checked-by` names it.
// - blind: answers the checked questions without the key (ANSWER.md). A model of another maker than the writer's and
//   the checker's, so that it is wrong where they are not; where it is sure of something else, the checker settles it
//   from sources. It gets no web and no network: it answers from what it knows.
//
// cli: the program that runs the agent, `claude` (claude -p) or `codex` (codex exec). effort: Claude's --effort, or
// Codex's model_reasoning_effort. web: whether the agent may read the web (a Claude agent's WebFetch and WebSearch; a
// Codex agent's --search and network).
//
// A role moved to Codex reads its instructions as they are: WRITE.md, VERIFY.md, CROSS.md, FIX.md and CHECK.md name
// Claude Code's tools (WebFetch, Read), so read them through for that agent first.
export const LINEUP = {
  writer: { cli: "claude", model: "claude-opus-5-5", effort: "high", web: true, name: "Claude Opus 5.5" },
  checker: { cli: "claude", model: "claude-fable-5-2", effort: "high", web: true, name: "Claude Fable 5.2" },
  blind: { cli: "codex", model: "gpt-6.3-astra", effort: "medium", web: false, name: "GPT-6.3-Astra" },
};
