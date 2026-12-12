-- Points (the owner's call, 2026-12-11: DECISIONS.md, „Points“): every answer is worth 0 to 100 points (a hundred
-- times its score, answers.score), a right one 100 whatever its kind, and a game's score is its points. A board ranks
-- by them, equal points sharing a place, and a duel goes to the more points, equal ones a draw: the hard number's
-- closeness, which broke a tie between the same right answers, is in the points now, and no longer kept apart
-- (runs.closeness: derived from the answers, which keep it). The games played so far get their points from their
-- answers as they were graded then (an order, a match and a split all or nothing); a question that counts for nobody
-- (play/day.go) is in none.
-- drops: runs.closeness
ALTER TABLE runs ADD COLUMN points INTEGER NOT NULL DEFAULT 0;

UPDATE runs SET points = coalesce((SELECT sum(CAST(round(100 * a.score) AS INTEGER)) FROM answers a
  WHERE a.run_id = runs.id AND NOT coalesce(json_extract(runs.questions, '$[' || a.n || '].void'), 0)), 0);

DROP INDEX runs_board;
ALTER TABLE runs DROP COLUMN closeness;
CREATE INDEX runs_board ON runs (day, points DESC) WHERE kind = 'day' AND finished_at IS NOT NULL;
