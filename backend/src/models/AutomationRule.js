import mongoose from "mongoose";

const automationRuleSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: true },
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 160 },
  description: { type: String, default: "", trim: true, maxlength: 2000 },
  triggerEvent: {
    type: String,
    enum: ["task.created", "task.completed", "task.overdue", "approval.approved", "approval.rejected", "workflow.completed"],
    required: true,
  },
  conditions: [{
    field: { type: String, required: true, maxlength: 80 },
    operator: { type: String, enum: ["equals", "not_equals", "greater_than", "less_than", "contains"], required: true },
    value: { type: mongoose.Schema.Types.Mixed, default: null },
  }],
  actions: [{
    type: { type: String, enum: ["create_task", "update_task_status", "assign_task", "notify", "start_workflow"], required: true },
    config: { type: mongoose.Schema.Types.Mixed, required: true },
  }],
  enabled: { type: Boolean, default: false, required: true },
  createdByMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", required: true },
  updatedByMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", required: true },
}, { timestamps: true, versionKey: false });

automationRuleSchema.index({ organizationId:  1, departmentId: 1, enabled: 1, triggerEvent: 1 });

export const AutomationRule = mongoose.models.AutomationRule
  || mongoose.model("AutomationRule", automationRuleSchema);
