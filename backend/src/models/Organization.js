import mongoose from "mongoose";

const organizationSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  slug: { type: String, required: true, lowercase: true, trim: true, maxlength: 80 },
  type: { type: String, enum: ["company", "college"], required: true },
  onboardingState: { type: String, enum: ["not_started", "in_progress", "complete"], default: "not_started" },
  settings: {
    timeZone: { type: String, default: "UTC", maxlength: 64 },
    locale: { type: String, default: "en", maxlength: 16 },
  },
}, { timestamps: true });

organizationSchema.index({ slug: 1 }, { unique: true });

export const Organization = mongoose.models.Organization || mongoose.model("Organization", organizationSchema);

