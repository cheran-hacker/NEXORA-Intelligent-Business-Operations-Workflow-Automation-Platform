export const PERMISSIONS = Object.freeze([
  "organization:read",
  "organization:manage",
  "members:read",
  "members:manage",
  "roles:manage",
  "departments:read",
  "departments:manage",
  "departments:create",
  "departments:delete",
  "notifications:read",
  "projects:read",
  "projects:manage",
  "tasks:read",
  "tasks:manage",
  "workflows:read",
  "workflows:manage",
  "workflows:execute",
  "approvals:read",
  "approvals:decide",
  "approvals:manage",
  "automations:manage",
  "intelligence:read",
]);

export const BUILT_IN_ROLES = Object.freeze({
  "Organization Admin": PERMISSIONS,
  "Manager / HOD": [
    "organization:read", "members:read", "members:manage", "departments:read", "departments:manage",
    "notifications:read", "projects:read", "projects:manage", "tasks:read", "tasks:manage",
    "workflows:read", "workflows:manage", "workflows:execute", "approvals:read", "approvals:decide", "approvals:manage",
    "automations:manage", "intelligence:read",
  ],
  "Employee / Faculty": [
    "organization:read", "members:read", "departments:read", "notifications:read", "projects:read", "tasks:read",
    "tasks:manage", "workflows:read", "workflows:execute", "approvals:read",
  ],
});

export function hasPermission(role, permission) {
  return Boolean(role && Array.isArray(role.permissions) && role.permissions.includes(permission));
}

export function effectivePermissions(role) {
  if (role?.builtIn && BUILT_IN_ROLES[role.name]) return [...BUILT_IN_ROLES[role.name]];
  return Array.isArray(role?.permissions) ? role.permissions : [];
}

