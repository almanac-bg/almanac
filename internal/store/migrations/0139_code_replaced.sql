-- A browser's sign-in code, replaced by a newer one it asked for, works no more; but mails come in any order, and a
-- player who puts in the first one's code is told it was replaced by a newer one, not that it's wrong (review
-- 2026-12-10; account.Accounts.Verify): the hash of the code a code replaced, while that one's time wasn't out.
ALTER TABLE sign_in_codes ADD COLUMN replaced BLOB;
