import mongoose from "mongoose";

const projectSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: true },
  createdByMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", required: true },
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 160 },
  description: { type: String, default: "", trim: true, maxlength: 2000 },
  status: { type: String, enum: ["planned", "in_progress", "on_hold", "completed"], default: "planned", required: true },
  startDate: { type: Date, default: null },
  dueDate: { type: Date, default: null },
  archivedAt: { type: Date, default: null },
}, { timestamps: true });

projectSchema.index({ organizationId: 1, departmentId: 1, status: 1, updatedAt: -1 });
projectSchema.index({ organizationId: 1, archivedAt: 1, createdAt: -1 });

export const Project = mongoose.models.Project || mongoose.model("Project", projectSchema);
