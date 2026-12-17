import mongoose from "mongoose";

const roleSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  permissions: { type: [String], default: [] },
  builtIn: { type: Boolean, default: true },
}, { timestamps: true });

roleSchema.index({ organizationId: 1, name: 1 }, { unique: true });

export const Role = mongoose.models.Role || mongoose.model("Role", roleSchema);

