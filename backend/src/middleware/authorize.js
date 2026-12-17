import { hasPermission } from "../modules/auth/permissions.js";
import { HttpError } from "./errors.js";

export function authorize(permission) {
  return (req, _res, next) => {
    if (!req.tenant || !hasPermission(req.tenant.role, permission)) {
      next(new HttpError(403, "FORBIDDEN", "You do not have permission to perform this action."));
      return;
    }
    next();
  };
}

