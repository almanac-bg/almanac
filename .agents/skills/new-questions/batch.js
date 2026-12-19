export const meta = {
  name: 'new-questions',
  description: "A batch of new questions for АЛМАНАХ's bank: a writer and an independent checker per category, then one cross-check of all ten",
  whenToUse: 'Run by the /new-questions skill through .agents/runner/run.mjs, with the plan from `almanac bank plan -json`.',
  // Each role's model is pinned in .agents/runner/lineup.mjs, for every run whichever agent starts it: writers,
  // checkers (and the cross-check), and the blind answerers who answer the checked questions without the key, three
  // different models. Where the blind answerer is sure of something else, the cross-check finds out who is right.
  roles: ['writer', 'checker', 'blind'],
  phases: [
    { title: 'Write', detail: 'one writer per category, by the plan', role: 'writer' },
    { title: 'Verify', detail: 'one independent checker per category, on another model', role: 'checker' },
    { title: 'Blind', detail: 'the checked questions answered without the key, on a third model', role: 'blind' },
    { title: 'Cross', detail: 'pairs across the categories, the sizes, the final batch', role: 'checker' },
  ],
}

export default async function run({ args, agent, parallel, pipeline, phase, log, sh }) {
  const { plan, batch, repo, bank, skill } = args ?? {}
  if (!plan?.categories?.length || !batch || !repo || !bank || !skill) {
    throw new Error('args: {plan, batch, repo, bank, skill}: the plan from `almanac bank plan -json` and absolute paths')
  }
  // Each agent gets a folder of its own for scratch files: the agents of a run work side by side, and in /fix-questions
  // a fixer once ran another agent's build.py, left in a scratchpad they shared under the same name.
  const where = (scratch) =>
    `<skill> = ${skill}\n<repo> = ${repo}\n<bank> = ${bank}\n<batch> = ${batch}\n\n` +
    `Keep every scratch file (scripts, downloaded pages, notes) in ${batch}/tmp/${scratch}/, never in the scratchpad or /tmp: other agents work beside you and use the same file names.`
  const focus = plan.focus ? `\n\nThe owner's focus for this batch: ${plan.focus}` : ''

  const WRITTEN = {
    type: 'object',
    properties: {
      written: { type: 'integer', description: 'questions written, spares included' },
      byCell: { type: 'string', description: 'how many in each cell of the plan' },
      datesSkipped: { type: 'array', items: { type: 'string' }, description: 'dates not written for, with why' },
      unconfirmed: { type: 'array', items: { type: 'string' }, description: 'ids not fully confirmed, with what' },
      bankProblems: { type: 'array', items: { type: 'string' }, description: 'faults in questions already in the bank: id, what, source' },
    },
    required: ['written', 'byCell', 'datesSkipped', 'unconfirmed', 'bankProblems'],
  }
  const CHECKED = {
    type: 'object',
    properties: {
      ok: { type: 'integer' },
      fix: { type: 'integer' },
      drop: { type: 'integer' },
      keptByCell: { type: 'string', description: 'how many kept in each cell of the plan' },
      worst: { type: 'string', description: 'the worst problem found' },
    },
    required: ['ok', 'fix', 'drop', 'keptByCell', 'worst'],
  }
  const CROSSED = {
    type: 'object',
    properties: {
      each: { type: 'integer', description: 'how many questions every category adds in final/' },
      pairs: { type: 'integer', description: 'pairs across categories resolved' },
      dropped: { type: 'integer', description: 'questions dropped in all, checkers and cross-check' },
      passes: { type: 'boolean', description: 'bank add -check passed on final/, the categories within 2% of their mean' },
      worst: { type: 'array', items: { type: 'string' }, description: 'the three worst problems the batch caught' },
    },
    required: ['each', 'pairs', 'dropped', 'passes', 'worst'],
  }

  // Each category goes on to its checker as soon as its writer is done.
  const categories = await pipeline(
    plan.categories,
    (c) =>
      agent(
        `You write the "${c.id}" (${c.name}) part of a batch of new questions. Read ${skill}/WRITE.md and follow it exactly.\n\n${where(`write-${c.id}`)}${focus}`,
        { role: 'writer', label: `write:${c.id}`, phase: 'Write', schema: WRITTEN },
      ),
    (written, c) => {
      if (!written) throw new Error(`no writer's result for ${c.id}`)
      const doubts = written.unconfirmed.length
        ? `\n\nThe writer wasn't fully sure of: ${written.unconfirmed.join('; ')}. Treat those as unconfirmed until you've read a source.`
        : ''
      return agent(
        `You check the "${c.id}" (${c.name}) part of a batch of new questions. Read ${skill}/VERIFY.md and follow it exactly.\n\n${where(`verify-${c.id}`)}${doubts}`,
        { role: 'checker', label: `verify:${c.id}`, phase: 'Verify', schema: CHECKED },
      ).then((checked) => ({ id: c.id, written, checked }))
    },
  )

  const missing = plan.categories.filter((c, i) => !categories[i]?.checked).map((c) => c.id)
  if (missing.length) {
    log(`not done: ${missing.join(', ')}; resume this run to finish them (the rest is kept)`)
    return { done: false, missing, categories: categories.filter(Boolean) }
  }

  phase('Blind')
  const fix = `${repo}/.agents/skills/fix-questions`
  // The runner makes the sheets itself, with no agent: no answerer ever runs what reads the key.
  const made = await sh('python3', ['-I', `${fix}/blind.py`, 'sheets', bank, batch, '--from', `${batch}/verify`, '--size', '150'], {
    label: 'blind-sheets',
  })
  const count = Number(/on (\d+) sheets/.exec(made)?.[1])
  if (!count) {
    log('the blind sheets were not made; resume this run')
    return { done: false, missing: ['blind'], categories }
  }
  const sheets = Array.from({ length: count }, (_, i) => i + 1)
  const answered = await parallel(
    sheets.map((n) => () =>
      agent(
        `Answer the sheet ${batch}/blind/sheets/${n}.json into ${batch}/blind/answers/${n}.json. Read ${fix}/ANSWER.md and follow it exactly.\n\n` +
          `Keep every scratch file (a script that writes your answers, notes) in ${batch}/tmp/answer-${n}/, never in the scratchpad or /tmp: other answerers work beside you and use the same file names.`,
        { role: 'blind', label: `blind:${n}`, phase: 'Blind', schema: { type: 'object', properties: { answered: { type: 'integer' }, sure: { type: 'integer' } }, required: ['answered', 'sure'] } },
      ),
    ),
  )
  if (answered.some((r) => !r)) {
    log('a blind sheet was not answered; resume this run')
    return { done: false, missing: ['blind'], categories }
  }

  phase('Cross')
  const bankProblems = categories.flatMap((t) => t.written.bankProblems.map((p) => `${t.id}: ${p}`))
  const crossed = await agent(
    `You make the final batch. Read ${skill}/CROSS.md and follow it exactly.\n\n${where('cross')}\n<fix> = ${fix}` +
      (bankProblems.length ? `\n\nThe writers found these in questions already in the bank:\n- ${bankProblems.join('\n- ')}` : ''),
    { role: 'checker', label: 'cross', phase: 'Cross', schema: CROSSED },
  )
  return { done: Boolean(crossed?.passes), categories, crossed }
}
