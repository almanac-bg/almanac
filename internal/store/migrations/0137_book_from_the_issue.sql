-- The book holds the day's issue and Повторение alone (the owner, 2026-12-10: the facts met in a chapter's game or a
-- duel, games that went, are no part of it): every fact written by a game of another kind goes, so that it neither
-- shows in a chapter nor comes back in Повторение. They were all in pencil (ink is the issue's and Повторение's only:
-- play/ink.go), so no chapter's ink or grade changes. play.factsRule writes nothing from such a game again.
DELETE FROM facts WHERE run_id IN (SELECT id FROM runs WHERE kind NOT IN ('day', 'recall'));
