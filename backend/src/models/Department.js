import mongoose from "mongoose";

const departmentSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  code: { type: String, required: true, uppercase: true, trim: true, match: /^[A-Z0-9][A-Z0-9_-]{1,19}$/ },
  description: { type: String, default: "", trim: true, maxlength: 500 },
  parentDepartmentId: { type: mongoose.Schema.Types.ObjectId, ref: "Department", default: null },
  managerMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", default: null },
}, { timestamps: true });

departmentSchema.index({ organizationId:  1, code: 1 }, { unique: true });
departmentSchema.index({ organizationId: 1, name: 1 });
departmentSchema.index({ organizationId: 1, parentDepartmentId: 1 });

export const Department = mongoose.models.Department || mongoose.model("Department", departmentSchema);

