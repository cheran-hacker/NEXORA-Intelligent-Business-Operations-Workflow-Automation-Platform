import mongoose from "mongoose";

const actionLogSchema = new mongoose.Schema({
  actionIndex: { type: Number, required: true, min: 0 },
  actionType: { type: String, required: true, maxlength: 40 },
  status: { type: String, enum: ["pending", "running", "completed", "failed"], required: true },
  result: { type: mongoose.Schema.Types.Mixed, default: null },
  error: { type: String, default: null, maxlength: 300 },
  completedAt: { type: Date, default: null },
}, { _id: false });

const automationLogSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: true },
  ruleId: { type: mongoose.Schema.Types.ObjectId, ref: "AutomationRule", required: true },
  triggerEvent: { type: String, required: true, maxlength: 40 },
  resourceType: { type: String, enum: ["task", "approval", "workflow"], required: true },
  resourceId: { type: mongoose.Schema.Types.ObjectId, required: true },
  idempotencyKey: { type: String, required: true, maxlength: 180 },
  executionStatus: { type: String, enum: ["pending", "running", "completed", "failed"], default: "pending", required: true },
  attempt: { type: Number, min: 1, default: 1, required: true },
  actionHistory: { type: [actionLogSchema], default: [] },
  triggerSnapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
  errorDetails: { type: String, default: null, maxlength: 300 },
  startedAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });

automationLogSchema.index({ organizationId: 1, ruleId: 1, idempotencyKey: 1 }, { unique: true });
automationLogSchema.index({ organizationId: 1, departmentId: 1, executionStatus: 1, createdAt: -1 });
automationLogSchema.index({ organizationId: 1, ruleId: 1, createdAt: -1 });

export const AutomationLog = mongoose.models.AutomationLog
  || mongoose.model("AutomationLog", automationLogSchema);
