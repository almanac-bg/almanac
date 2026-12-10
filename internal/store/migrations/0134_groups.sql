-- Groups (play/groups.go): friends by a link sent to a chat. Whoever opens it and joins becomes a friend of everyone in
-- the group, and the group's page ranks them by the month's right answers. Its maker is kept to say whose it is (gone
-- with them: the group stays its members'). A member who leaves keeps their row, with when they left: joining again
-- befriends nobody anew (a friend removed doesn't come back by it). A group with no one left in it goes.
CREATE TABLE chat_groups (
  id      INTEGER PRIMARY KEY,
  code    TEXT NOT NULL UNIQUE,
  name    TEXT NOT NULL,
  user_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
  created INTEGER NOT NULL
) STRICT;

CREATE INDEX chat_groups_user ON chat_groups (user_id);

CREATE TABLE chat_group_members (
  group_id INTEGER NOT NULL REFERENCES chat_groups (id) ON DELETE CASCADE,
  user_id  INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  joined   INTEGER NOT NULL,
  left_at  INTEGER,
  PRIMARY KEY (group_id, user_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX chat_group_members_user ON chat_group_members (user_id);

-- A player gone (deleted, or a guest expired) takes their row; the last one in the group takes the group.
CREATE TRIGGER chat_groups_empty AFTER DELETE ON chat_group_members
WHEN NOT EXISTS (SELECT 1 FROM chat_group_members WHERE group_id = old.group_id AND left_at IS NULL)
BEGIN
  DELETE FROM chat_groups WHERE id = old.group_id;
END;
