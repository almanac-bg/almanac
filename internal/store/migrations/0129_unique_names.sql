-- A player's name is theirs alone (the owner, 9 Dec 2026: ten „Ицо Иванов“ are fakes): name_key is the name as two
-- names are told apart (account.NameKey: case, spaces and dashes, and letters that look alike set aside), one player's
-- only. NULL for the names kept from before, until the server keys them as it starts (account.KeyNames), which gives
-- a name a player before had a number, or draws it again if it was drawn.
ALTER TABLE users ADD COLUMN name_key TEXT;
CREATE UNIQUE INDEX users_name_key ON users (name_key);
