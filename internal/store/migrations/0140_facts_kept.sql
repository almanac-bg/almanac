-- A fact in ink a sign-in's merge kept from either book (play.Merge, inkKept): the rule over the two players' games
-- together may say pencil (the account met the question before the guest got it right), but the book after a merge
-- is the two books (review 2026-12-10: 93 facts in ink came out 90), and a rewrite of it leaves the fact as it is.
ALTER TABLE facts ADD COLUMN kept INTEGER NOT NULL DEFAULT 0;
