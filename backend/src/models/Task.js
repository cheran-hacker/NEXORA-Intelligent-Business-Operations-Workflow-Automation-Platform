import mongoose from "mongoose";

const taskSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
  projectId: { type: mongoose.Schema.Types.ObjectId, ref: "Project", required: true },
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: true },
  createdByMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", required: true },
  assignedToMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", default: null },
  dependsOnTaskIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Task" }],
  workflowExecutionId: { type: mongoose.Schema.Types.ObjectId, ref: "WorkflowExecution", default: null },
  workflowNodeId: { type: String, default: null, maxlength: 80 },
  automationLogId: { type: mongoose.Schema.Types.ObjectId, ref: "AutomationLog", default: null },
  automationActionIndex: { type: Number, min: 0, default: null },
  title: { type: String, required: true, trim: true, minlength: 2, maxlength: 180 },
  description: { type: String, default: "", trim: true, maxlength: 3000 },
  status: { type: String, enum: ["todo", "in_progress", "blocked", "done"], default: "todo", required: true },
  priority: { type: String, enum: ["low", "medium", "high", "urgent"], default: "medium", required: true },
  dueDate: { type: Date, default: null },
  completedAt: { type: Date, default: null },
  deletedAt: { type: Date, default: null },
  version: { type: Number, default: 0 },
}, { timestamps: true });

taskSchema.index({ organizationId: 1, projectId: 1, deletedAt: 1, status: 1 });
taskSchema.index({ organizationId: 1, departmentId: 1, assignedToMembershipId: 1, deletedAt: 1, dueDate: 1 });
taskSchema.index({ organizationId: 1, departmentId: 1, deletedAt: 1, dueDate: 1 });
taskSchema.index({ organizationId: 1, departmentId: 1, deletedAt: 1, updatedAt: 1 });
taskSchema.index({ organizationId: 1, dependsOnTaskIds: 1 });
taskSchema.index(
  { organizationId: 1, workflowExecutionId: 1, workflowNodeId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      workflowExecutionId: { $type: "objectId" },
      workflowNodeId: { $type: "string" },
    },
  },
);
taskSchema.index(
  { organizationId: 1, automationLogId: 1, automationActionIndex: 1 },
  {
    unique: true,
    partialFilterExpression: {
      automationLogId: { $type: "objectId" },
      automationActionIndex: { $type: "number" },
    },
  },
);

export const Task = mongoose.models.Task || mongoose.model("Task", taskSchema);
