-- A chapter's seal is a teacher's grade now (play/rank.go): level 1 Среден 3 from 5 facts in ink, 2 Добър 4 from 20,
-- 3 Много добър 5 from 50, 4 Отличен 6 from 150, and none under 5. Each kept rank is set to the grade its kept ink
-- makes, as told already (a new ladder is no news), and a chapter under the first grade keeps no row.
UPDATE ranks SET level = CASE
    WHEN ink >= 150 THEN 4
    WHEN ink >= 50 THEN 3
    WHEN ink >= 20 THEN 2
    WHEN ink >= 5 THEN 1
    ELSE 0
  END;
UPDATE ranks SET told = level;
DELETE FROM ranks WHERE level = 0;
