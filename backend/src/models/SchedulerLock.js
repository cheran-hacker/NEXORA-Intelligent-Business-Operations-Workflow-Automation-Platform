import mongoose from "mongoose";

const schedulerLockSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  ownerId: { type: String, required: true, maxlength: 120 },
  lockedUntil: { type: Date, required: true },
  lastRunAt: { type: Date, default: null },
  lastCompletedAt: { type: Date, default: null },
  lastError: { type: String, default: null, maxlength: 300 },
}, { timestamps: true, versionKey: false });

schedulerLockSchema.index({ name: 1 }, { unique: true });

export const SchedulerLock = mongoose.models.SchedulerLock
  || mongoose.model("SchedulerLock", schedulerLockSchema);
