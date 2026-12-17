import mongoose from "mongoose";

const decisionSimulationSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: true },
  workflowId: { type: mongoose.Schema.Types.ObjectId, ref: "Workflow", required: true },
  workflowVersionId: { type: mongoose.Schema.Types.ObjectId, ref: "WorkflowVersion", required: true },
  createdByMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", required: true },
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
  assumptions: {
    taskTimeReductionPercent: { type: Number, min: 0, max: 50, required: true },
    approvalWaitReductionHours: { type: Number, min: 0, max: 24, required: true },
    expectedWeeklyRuns: { type: Number, min: 1, max: 10000, required: true },
  },
  baseline: {
    observedExecutionCount: { type: Number, min: 0, required: true },
    measuredExecutionCount: { type: Number, min: 0, required: true },
    averageCycleTimeMs: { type: Number, min: 0, required: true },
    averageTaskTimeMs: { type: Number, min: 0, required: true },
    averageApprovalWaitMs: { type: Number, min: 0, required: true },
    failureRatePercent: { type: Number, min: 0, max: 100, required: true },
  },
  projection: {
    estimatedCycleTimeMs: { type: Number, min: 0, required: true },
    estimatedTimeSavedPerRunMs: { type: Number, min: 0, required: true },
    estimatedWeeklyHoursSaved: { type: Number, min: 0, required: true },
  },
}, { timestamps: true, versionKey: false });

decisionSimulationSchema.index({ organizationId: 1, departmentId: 1, createdAt: -1 });
decisionSimulationSchema.index({ organizationId: 1, workflowId: 1, createdAt: -1 });
decisionSimulationSchema.index({ organizationId: 1, createdByMembershipId: 1, createdAt: -1 });

export const DecisionSimulation = mongoose.models.DecisionSimulation
  || mongoose.model("DecisionSimulation", decisionSimulationSchema);
