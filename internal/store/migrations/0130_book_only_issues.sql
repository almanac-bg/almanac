-- Only the issues write the book (the owner, 2026-12-11: DECISIONS.md „Only the issues write the book“): a fact met in
-- a chapter's game or a duel is no longer in the Алманах. The books are written again from the answers by the rule
-- (play.factsRule, for every player at once): a question met first elsewhere and later in an issue is written by the
-- issue, in grey. Ink is as it was (right in an issue at the first meeting), and so ranks are; a fact in ink that the
-- Арена served before goes grey again (play.arenaMetRule).
DELETE FROM facts;

INSERT INTO facts (user_id, question_id, ink, at, run_id)
WITH met AS (
    SELECT r.user_id, a.question_id, min(a.at) AS at FROM answers a JOIN runs r ON r.id = a.run_id
    GROUP BY r.user_id, a.question_id),
  meets AS (
    SELECT r.user_id, a.question_id, a.at, a.run_id, a.is_right AND NOT r.pencil AND a.at = m.at AS ink
    FROM answers a JOIN runs r ON r.id = a.run_id
      JOIN met m ON m.user_id = r.user_id AND m.question_id = a.question_id
    WHERE r.kind = 'day' AND r.shadow <> 1 AND NOT coalesce(json_extract(r.questions, '$[' || a.n || '].void'), 0)),
  ranked AS (
    SELECT *, row_number() OVER (PARTITION BY user_id, question_id ORDER BY ink DESC, at, run_id) AS k FROM meets)
SELECT user_id, question_id, ink, at, run_id FROM ranked WHERE k = 1;

UPDATE facts SET ink = 0 WHERE ink AND EXISTS (SELECT 1
    FROM arena_matches m JOIN arena_answers x ON x.match_id = m.id
    WHERE m.user_id = facts.user_id AND x.question_id = facts.question_id AND x.at < facts.at);
