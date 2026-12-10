-- A shared link is a question (the owner, 2026-12-09, v7; play/share.go): the link carries one of the day's ten its
-- sharer got right, the one the fewest got right in the issue as it was made, by its place in the issue (from 0). A
-- link made before, or of a day with nothing right, has none, and opens the cover as it did.
ALTER TABLE shares ADD COLUMN question INTEGER;

-- A day's run begun by such a link deals its question first, then the other nine in the issue's order (play/runs.go):
-- that question's place in the issue. None: the issue's order. Its answers keep their places in the issue (answers.n).
ALTER TABLE runs ADD COLUMN first INTEGER;
