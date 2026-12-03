INSERT INTO "Permission" ("key", "description")
VALUES (
  'module.employee-management.view',
  'View the Employee Management module'
)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "AppRole" ("name", "description")
VALUES ('MANAGER', 'Manager role')
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT role."id", permission."id"
FROM "AppRole" role
JOIN "Permission" permission
  ON permission."key" = 'module.employee-management.view'
WHERE role."name" = 'MANAGER'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
