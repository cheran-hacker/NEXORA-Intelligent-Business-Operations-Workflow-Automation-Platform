import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
  recipientMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", required: true },
  actorMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", default: null },
  type: {
    type: String,
    required: true,
    enum: [
      "member_added", "invitation_accepted", "task_assigned", "task_updated",
      "approval_submitted", "approval_action_required", "approval_updated", "automation_notification",
    ],
  },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  message: { type: String, required: true, trim: true, maxlength: 500 },
  resourceType: { type: String, enum: ["membership", "task", "approval", "automation"], required: true },
  resourceId: { type: mongoose.Schema.Types.ObjectId, required: true },
  readAt: { type: Date, default: null },
}, { timestamps: true });

notificationSchema.index({ organizationId: 1, recipientMembershipId: 1, createdAt: -1 });
notificationSchema.index({ organizationId: 1, recipientMembershipId: 1, readAt: 1 });

export const Notification = mongoose.models.Notification || mongoose.model("Notification", notificationSchema);

