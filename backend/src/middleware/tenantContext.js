import mongoose from "mongoose";
import { HttpError } from "./errors.js";
import { effectivePermissions } from "../modules/auth/permissions.js";

export function tenantContext({ MembershipModel }) {
  if (!MembershipModel) {
    throw new Error("tenantContext middleware requires a valid MembershipModel.");
  }
  return async (req, _res, next) => {
    try {
      const organizationId = req.get("X-Organization-Id");
      if (!organizationId || !mongoose.isValidObjectId(organizationId)) {
        throw new HttpError(400, "ORGANIZATION_CONTEXT_REQUIRED", "Provide a valid organization context.");
      }

      const membership = await MembershipModel.findOne({
        organizationId,
        userId: req.auth.user._id,
        status: "active",
      })
        .populate({ path: "organizationId", select: "name slug type onboardingState" })
        .populate({ path: "roleId", select: "name permissions builtIn" });

      if (!membership || !membership.organizationId) {
        throw new HttpError(404, "MEMBERSHIP_NOT_FOUND", "No active membership exists for this organization.");
      }

      req.tenant = {
        organizationId: membership.organizationId._id,
        organization: membership.organizationId,
        membership,
        role: membership.roleId
          ? {
            ...(membership.roleId.toObject?.() || membership.roleId),
            permissions: effectivePermissions(membership.roleId),
          }
          : membership.roleId,
      };
      next();
    } catch (error) {
      next(error);
    }
  };
}

