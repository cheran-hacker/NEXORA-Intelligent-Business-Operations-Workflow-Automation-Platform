import mongoose from "mongoose";

const membershipSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  roleId: { type: mongoose.Schema.Types.ObjectId, ref: "Role", required: true },
  departmentIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Department" }],
  status: { type: String, enum: ["active", "suspended", "invited"], default: "active", required: true },
}, { timestamps: true });

membershipSchema.index({ organizationId: 1, userId: 1 }, { unique: true });
membershipSchema.index({ organizationId: 1, departmentIds: 1, status: 1 });
membershipSchema.index({ userId: 1, status: 1 });

export const Membership = mongoose.models.Membership || mongoose.model("Membership", membershipSchema);

