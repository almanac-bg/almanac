export const meta = {
  name: 'blind-answers',
  description: "Answer АЛМАНАХ's bank without its key, a sheet per agent, on a third model, to find what the key gets wrong",
  whenToUse: 'Run by the /fix-questions skill through .agents/runner/run.mjs, after blind.py sheets.',
  // A third model, neither the writers' nor the checkers', so it doesn't share their blind spots: the blind role of
  // .agents/runner/lineup.mjs.
  roles: ['blind'],
  phases: [{ title: 'Answer', detail: 'one answerer per sheet', role: 'blind' }],
}

export default async function run({ args, agent, parallel, log }) {
  const { sheets, work, skill } = args ?? {}
  if (!sheets?.length || !work || !skill) throw new Error('args: {sheets, work, skill}: the sheet numbers, and absolute paths')

  const ANSWERED = {
    type: 'object',
    properties: { answered: { type: 'integer' }, sure: { type: 'integer' } },
    required: ['answered', 'sure'],
  }
  const results = await parallel(
    sheets.map((n) => () =>
      agent(
        `Answer the sheet ${work}/blind/sheets/${n}.json into ${work}/blind/answers/${n}.json. Read ${skill}/ANSWER.md and follow it exactly.\n\n` +
          `Keep every scratch file (a script that writes your answers, notes) in ${work}/tmp/answer-${n}/, never in the scratchpad or /tmp: other answerers work beside you and use the same file names.`,
        { role: 'blind', label: `answer:${n}`, phase: 'Answer', schema: ANSWERED },
      ).then((r) => r && { sheet: n, ...r }),
    ),
  )
  const missing = sheets.filter((n, i) => !results[i])
  if (missing.length) log(`not answered: ${missing.join(', ')}; resume this run to finish them`)
  return { done: missing.length === 0, missing, results: results.filter(Boolean) }
}
