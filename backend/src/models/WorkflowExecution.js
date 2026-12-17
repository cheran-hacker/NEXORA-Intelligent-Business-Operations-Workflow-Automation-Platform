import mongoose from "mongoose";

const nodeExecutionSchema = new mongoose.Schema({
  nodeId: { type: String, required: true, maxlength: 80 },
  nodeType: { type: String, enum: ["start", "task", "approval", "condition", "end"], required: true },
  attempt: { type: Number, min: 1, default: 1, required: true },
  status: { type: String, enum: ["pending", "running", "completed", "failed", "skipped"], required: true },
  startedAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
  result: { type: mongoose.Schema.Types.Mixed, default: null },
  error: {
    code: { type: String, default: null, maxlength: 80 },
    message: { type: String, default: null, maxlength: 300 },
  },
}, { _id: false });

const workflowExecutionSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
  workflowId: { type: mongoose.Schema.Types.ObjectId, ref: "Workflow", required: true },
  workflowVersionId: { type: mongoose.Schema.Types.ObjectId, ref: "WorkflowVersion", required: true },
  executionStatus: { type: String, enum: ["pending", "running", "completed", "failed", "cancelled"], default: "pending", required: true },
  currentNodeId: { type: String, default: null, maxlength: 80 },
  startedAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
  triggeredByMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", required: true },
  idempotencyKey: { type: String, required: true, trim: true, minlength: 8, maxlength: 128 },
  context: { type: mongoose.Schema.Types.Mixed, default: {} },
  automationDepth: { type: Number, min: 0, max: 1, default: 0 },
  nodeExecutionHistory: { type: [nodeExecutionSchema], default: [] },
  errorDetails: {
    nodeId: { type: String, default: null, maxlength: 80 },
    code: { type: String, default: null, maxlength: 80 },
    message: { type: String, default: null, maxlength: 300 },
    retryable: { type: Boolean, default: false },
  },
}, { timestamps: true, versionKey: false });

workflowExecutionSchema.index(
  { organizationId: 1, triggeredByMembershipId: 1, idempotencyKey: 1 },
  { unique: true },
);
workflowExecutionSchema.index({ organizationId: 1, workflowId: 1, createdAt: -1 });
workflowExecutionSchema.index({ organizationId: 1, executionStatus: 1, createdAt: -1 });
workflowExecutionSchema.index({ organizationId: 1, workflowVersionId: 1, createdAt: -1 });

export const WorkflowExecution = mongoose.models.WorkflowExecution
  || mongoose.model("WorkflowExecution", workflowExecutionSchema);
