import mongoose from "mongoose";

const workflowSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: true },
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 160 },
  description: { type: String, default: "", trim: true, maxlength: 2000 },
  status: { type: String, enum: ["draft", "published", "archived"], default: "draft", required: true },
  versionCounter: { type: Number, min: 1, default: 1, required: true },
  draftVersionId: { type: mongoose.Schema.Types.ObjectId, ref: "WorkflowVersion", default: null },
  currentPublishedVersion: { type: Number, default: null },
  currentPublishedVersionId: { type: mongoose.Schema.Types.ObjectId, ref: "WorkflowVersion", default: null },
  createdByMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", required: true },
  updatedByMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", required: true },
  archivedAt: { type: Date, default: null },
}, { timestamps: true });

workflowSchema.index({ organizationId: 1, departmentId: 1, status: 1, updatedAt: -1 });
workflowSchema.index({ organizationId: 1, archivedAt: 1, createdAt: -1 });

export const Workflow = mongoose.models.Workflow || mongoose.model("Workflow", workflowSchema);
