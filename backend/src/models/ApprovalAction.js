import mongoose from "mongoose";

const approvalActionSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
  requestId: { type: mongoose.Schema.Types.ObjectId, ref: "ApprovalRequest", required: true },
  actorMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", required: true },
  action: {
    type: String,
    enum: ["submitted", "approved", "rejected", "changes_requested", "resubmitted", "cancelled"],
    required: true,
  },
  stepIndex: { type: Number, min: 0, default: null },
  revision: { type: Number, min: 1, required: true },
  comments: { type: String, default: "", maxlength: 3000 },
}, { timestamps: true, versionKey: false });

approvalActionSchema.index({ organizationId: 1, requestId: 1, createdAt: 1 });

export const ApprovalAction = mongoose.models.ApprovalAction
  || mongoose.model("ApprovalAction", approvalActionSchema);
