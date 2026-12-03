INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT role."id", permission."id"
FROM "AppRole" role
JOIN "Permission" permission
  ON permission."key" = 'module.employee-management.view'
WHERE role."name" = 'Shamika Jadhav'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
