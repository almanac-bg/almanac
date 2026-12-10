-- Duels and chapter games went (the owner, 2026-12-09, v7): the game keeps the day's ten, Повторение, the Алманах,
-- friends and the Арена. The duels go with everything they kept (the pairs' records with them); their runs stay, as
-- the chapter games' do, under their kinds ('duel', 'chapter': runs' CHECK keeps them valid), for the facts they
-- wrote in the players' books. Nothing plays them on, and nothing makes new ones. A push of a duel still queued
-- would open a page there no longer is.
-- drops: duels, duels_a, duels_b, duels_a_run, duels_b_run, duels_due
DROP TABLE duels;
DELETE FROM push_queue WHERE json_extract(message, '$.url') LIKE '/duel/%';
