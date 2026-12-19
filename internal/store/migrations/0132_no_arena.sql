-- Арена is out of the game again, all of it: the page, its matches and rooms, the players' опит and their line. Its
-- tables go with it, the questions it served too (no game counts them as met any more); git has the code, should it
-- come back. Children first, so that no row is left pointing at one gone.
-- drops: arena_answers, arena_matches, arena_rooms, arena_log, arena_players
DROP TABLE arena_answers;
DROP TABLE arena_matches;
DROP TABLE arena_rooms;
DROP TABLE arena_log;
DROP TABLE arena_players;
