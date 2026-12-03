-- Repair the unambiguous legacy case: managers assigned only the default
-- employee role (or no roles). Leave custom role configurations untouched.
INSERT INTO "UserRole" ("userId", "roleId")
SELECT u."id", manager_role."id"
FROM "User" u
JOIN "AppRole" manager_role ON manager_role."name" = 'MANAGER'
WHERE u."role" = 'MANAGER'
  AND NOT EXISTS (
    SELECT 1 FROM "UserRole" ur
    JOIN "AppRole" assigned ON assigned."id" = ur."roleId"
    WHERE ur."userId" = u."id" AND assigned."name" <> 'EMPLOYEE'
  )
ON CONFLICT ("userId", "roleId") DO NOTHING;
