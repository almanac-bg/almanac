-- „България“ is no longer a way to play: its games, ten questions about Bulgaria from every topic,
-- are kept as games of every topic (play.MixTopic), which a duel may take as a recording.
UPDATE runs SET category = 'mix' WHERE kind = 'topic' AND category = 'bulgaria';
