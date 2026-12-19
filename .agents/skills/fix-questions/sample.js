export const meta = {
  name: 'sample-audit',
  description: "Measure the bank's error rate: an independent checker judges a random sample of 300 live questions against sources, fixing nothing",
  whenToUse: 'Run by the /fix-questions skill through .agents/runner/run.mjs, after sample.py draw.',
  // The checker role of .agents/runner/lineup.mjs.
  roles: ['checker'],
  phases: [{ title: 'Audit', detail: 'one checker per 30 questions', role: 'checker' }],
}

export default async function run({ args, agent, parallel, log }) {
  const { sheets, work, repo, bank } = args ?? {}
  if (!sheets?.length || !work || !repo || !bank) throw new Error('args: {sheets, work, repo, bank}')
  const AUDITED = {
    type: 'object',
    properties: {
      ok: { type: 'integer' },
      wrong: { type: 'integer' },
      flaw: { type: 'integer' },
      worst: { type: 'string', description: 'the worst problem found, with its id, in a few sentences' },
    },
    required: ['ok', 'wrong', 'flaw', 'worst'],
  }
  const prompt = (n) => `You are an independent auditor measuring how many mistakes are left in the question bank of АЛМАНАХ, a Bulgarian quiz game, after its checks. You fix nothing: you judge, honestly and strictly. Every question was already checked by two models; your verdict tells the owner whether that checking can be trusted.

Your sheet: ${work}/sample/sheets/${n}.json — 30 live questions, drawn at random, each with its key (answer, wrong options, values, pairs, groups), its fact („Знаеше ли?“, shown after the answer) and its sources. A question's pictures are files in ${bank}/images/<file>: open each one and look at it.

What a good question is: ${repo}/.agents/skills/questions/SKILL.md (read it first).

For each question, from pages you open yourself (its own sources are a lead, not proof; check against at least one page you find; a Bulgarian name or term against Bulgarian pages such as bg.wikipedia):
- the answer is right, and no wrong option is also right or reasonably arguable; every value, order, pair and group is right;
- the text is unambiguous and reads as standard literary Bulgarian; a name is spelled as Bulgarian sources spell it;
- every claim of the fact holds: not stronger than the source, still true today;
- a picture shows what the question says.

Verdict for each: "ok"; "wrong" (the key is wrong, another option is also right, or the fact says something false: a player would be told something untrue or marked wrong for a right answer); or "flaw" (nothing false, but a real defect a careful editor would fix: a fact claiming more than its source, an ambiguous wording, a misspelled name, a picture problem). Style preferences and things you merely would have written otherwise are "ok". When unsure whether something is wrong, look further before deciding; a doubt you cannot settle is "flaw" with why.

Change no file in ${bank} and run no bank command that writes. Keep every scratch file in ${work}/tmp/audit-${n}/, never in the scratchpad or /tmp: other checkers work beside you and use the same file names. Write ${work}/sample/verdicts/${n}.json as you go (every 10 questions): {"<id>": {"verdict": "ok|wrong|flaw", "why": "<one or two lines, empty for ok>", "sources": ["<urls you read>"]}}, every id of the sheet, once. Read it back at the end and check.`
  const results = await parallel(
    sheets.map((n) => () =>
      agent(prompt(n), { role: 'checker', label: `audit:${n}`, phase: 'Audit', schema: AUDITED }).then((r) => r && { sheet: n, ...r }),
    ),
  )
  const missing = sheets.filter((n, i) => !results[i])
  if (missing.length) log(`not audited: ${missing.join(', ')}; resume this run`)
  return { done: missing.length === 0, missing, results: results.filter(Boolean) }
}
