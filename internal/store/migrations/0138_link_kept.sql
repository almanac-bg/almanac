-- A day's run dealt by a shared link keeps the link's code (runs.via): only the sharer whose link it was hears that a
-- friend answered the question it carries (play.Answered), never another who shared the same question.
-- A share is counted as sent once „Изпрати“ is used (shares.sent, ms), not as its link is made for the result's card
-- (/admin's count of days shared). Every share made before this was made by sharing it: sent when it was made.
ALTER TABLE runs ADD COLUMN via TEXT;
ALTER TABLE shares ADD COLUMN sent INTEGER;
UPDATE shares SET sent = created_at;
