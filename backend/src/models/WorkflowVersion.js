import mongoose from "mongoose";

const validationErrorSchema = new mongoose.Schema({
  code: { type: String, required: true, maxlength: 80 },
  nodeId: { type: String, default: null, maxlength: 80 },
  field: { type: String, default: null, maxlength: 100 },
  message: { type: String, required: true, maxlength: 300 },
}, { _id: false });

const workflowVersionSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
  workflowId: { type: mongoose.Schema.Types.ObjectId, ref: "Workflow", required: true },
  version: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ["draft", "published"], default: "draft", required: true },
  nodes: { type: [mongoose.Schema.Types.Mixed], default: [] },
  edges: { type: [mongoose.Schema.Types.Mixed], default: [] },
  validationStatus: { type: String, enum: ["pending", "valid", "invalid"], default: "pending", required: true },
  validationErrors: { type: [validationErrorSchema], default: [] },
  publishedAt: { type: Date, default: null },
  publishedByMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", default: null },
}, { timestamps: true, versionKey: false });

workflowVersionSchema.index({ organizationId: 1, workflowId: 1, version: 1 }, { unique: true });
workflowVersionSchema.index(
  { organizationId: 1, workflowId: 1 },
  { unique: true, partialFilterExpression: { status: "draft" } },
);
workflowVersionSchema.index({ organizationId: 1, workflowId: 1, status: 1, version: -1 });

workflowVersionSchema.pre("save", async function protectPublishedVersion() {
  if (!this.isNew) {
    const stored = await this.constructor.findById(this._id).select("status");
    if (stored?.status === "published") throw new Error("Published workflow versions are immutable.");
  }
});

workflowVersionSchema.pre(["findOneAndUpdate", "updateOne", "updateMany", "replaceOne"], function requireDraftForUpdate(next) {
  if (this.getQuery().status !== "draft") {
    next(new Error("Workflow version updates must be scoped to a draft."));
    return;
  }
  next();
});

workflowVersionSchema.pre(["findOneAndDelete", "deleteOne", "deleteMany"], function requireDraftForDelete(next) {
  if (this.getQuery().status !== "draft") {
    next(new Error("Published workflow versions cannot be deleted."));
    return;
  }
  next();
});

export const WorkflowVersion = mongoose.models.WorkflowVersion
  || mongoose.model("WorkflowVersion", workflowVersionSchema);
