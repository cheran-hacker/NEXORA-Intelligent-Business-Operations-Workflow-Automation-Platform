import { hasPermission } from "../auth/permissions.js";

export function isOrganizationAdministrator(tenant) {
  return hasPermission(tenant?.role, "organization:manage");
}

export function visibleDepartmentIds(tenant) {
  if (isOrganizationAdministrator(tenant)) return null;
  return (tenant?.membership?.departmentIds || []).map(String);
}

export function scopedByDepartments(tenant, field = "departmentIds") {
  const departmentIds = visibleDepartmentIds(tenant);
  if (departmentIds === null) return {};
  if (field === "_id") return { _id: { $in: departmentIds } };
  return { [field]: { $in: departmentIds } };
}

