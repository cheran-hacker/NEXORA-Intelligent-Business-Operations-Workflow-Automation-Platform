import mongoose from "mongoose";

const userSchema = new mongoose.Schema({
  email: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
    maxlength: 254,
  },
  passwordHash: { type: String, required: true, select: false },
  displayName: { type: String, required: true, trim: true, maxlength: 120 },
  preferences: {
    theme: { type: String, enum: ["dark", "light", "purple"], default: "dark" },
  },
  status: { type: String, enum: ["active", "disabled"], default: "active", required: true },
  tokenVersion: { type: Number, default: 0, required: true, min: 0 },
}, { timestamps: true });

userSchema.index({ email: 1 }, { unique: true });

export const User = mongoose.models.User || mongoose.model("User", userSchema);

