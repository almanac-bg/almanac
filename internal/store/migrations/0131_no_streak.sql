-- No streak (the owner's call, 2026-12-13: DECISIONS.md): the game no longer counts days played in a row, so what
-- was kept for it goes. The mails sent when a streak ended (streak_mails) and the switch for them (mail_prefs, kind
-- 'streak'; a link to stop them in a mail sent before still answers, with nothing to stop); what Днес had told a
-- player of their streak (users.streak_told).
-- drops: streak_mails, users.streak_told
DROP TABLE streak_mails;
DELETE FROM mail_prefs WHERE kind = 'streak';
ALTER TABLE users DROP COLUMN streak_told;
