import mongoose from "mongoose";

const taskHistorySchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
  taskId: { type: mongoose.Schema.Types.ObjectId, ref: "Task", required: true },
  actorMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", required: true },
  action: { type: String, enum: ["created", "updated", "status_changed", "assignment_changed", "deleted"], required: true },
  changes: [{
    _id: false,
    field: { type: String, required: true },
    from: { type: mongoose.Schema.Types.Mixed, default: null },
    to: { type: mongoose.Schema.Types.Mixed, default: null },
  }],
}, { timestamps: true, versionKey: false });

taskHistorySchema.index({ organizationId: 1, taskId: 1, createdAt: -1 });

export const TaskHistory = mongoose.models.TaskHistory || mongoose.model("TaskHistory", taskHistorySchema);
