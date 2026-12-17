import mongoose from "mongoose";

const invitationSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
  roleId: { type: mongoose.Schema.Types.ObjectId, ref: "Role", required: true },
  departmentIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Department" }],
  createdByMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", required: true },
  acceptedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  tokenHash: { type: String, required: true, select: false, unique: true },
  status: { type: String, enum: ["pending", "accepted", "revoked"], default: "pending", required: true },
  expiresAt: { type: Date, required: true },
  acceptedAt: { type: Date, default: null },
}, { timestamps: true });

invitationSchema.index({ organizationId: 1, email: 1, status: 1 });
invitationSchema.index({ organizationId: 1, departmentIds: 1, status: 1 });
invitationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Invitation = mongoose.models.Invitation || mongoose.model("Invitation", invitationSchema);

