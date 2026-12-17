import mongoose from "mongoose";

const approvalStepSchema = new mongoose.Schema({
  approverMembershipIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Membership", required: true }],
  status: { type: String, enum: ["pending", "approved"], default: "pending", required: true },
  openedAt: { type: Date, default: null },
  decidedAt: { type: Date, default: null },
}, { _id: false });

const approvalRequestSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: true },
  requesterMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", required: true },
  workflowExecutionId: { type: mongoose.Schema.Types.ObjectId, ref: "WorkflowExecution", default: null },
  workflowNodeId: { type: String, default: null, maxlength: 80 },
  title: { type: String, required: true, trim: true, minlength: 2, maxlength: 180 },
  description: { type: String, default: "", trim: true, maxlength: 3000 },
  status: {
    type: String,
    enum: ["pending", "approved", "rejected", "changes_requested", "cancelled"],
    default: "pending",
    required: true,
  },
  approverSteps: { type: [approvalStepSchema], required: true, validate: (steps) => steps.length > 0 && steps.length <= 5 },
  activeStepIndex: { type: Number, min: 0, default: 0, required: true },
  activeApproverMembershipIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Membership" }],
  automationDepth: { type: Number, min: 0, max: 1, default: 0 },
  revision: { type: Number, min: 1, default: 1, required: true },
}, { timestamps: true, versionKey: false });

approvalRequestSchema.index({ organizationId: 1, departmentId: 1, status: 1, updatedAt: -1 });
approvalRequestSchema.index({ organizationId: 1, requesterMembershipId: 1, createdAt: -1 });
approvalRequestSchema.index({ organizationId: 1, activeApproverMembershipIds: 1, status: 1, updatedAt: -1 });
approvalRequestSchema.index(
  { organizationId: 1, workflowExecutionId: 1, workflowNodeId: 1 },
  { unique: true, partialFilterExpression: { workflowExecutionId: { $type: "objectId" } } },
);

export const ApprovalRequest = mongoose.models.ApprovalRequest
  || mongoose.model("ApprovalRequest", approvalRequestSchema);
