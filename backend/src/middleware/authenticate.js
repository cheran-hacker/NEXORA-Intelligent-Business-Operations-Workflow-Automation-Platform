import jwt from "jsonwebtoken";
import { HttpError } from "./errors.js";

export const ACCESS_COOKIE = "nexora_access";
export const REFRESH_COOKIE = "nexora_refresh";

export function authenticate({ secret, UserModel, SessionModel }) {
  if (!UserModel || !SessionModel) {
    throw new Error("authenticate middleware requires valid UserModel and SessionModel.");
  }
  return async (req, _res, next) => {
    try {
      const token = req.cookies?.[ACCESS_COOKIE];
      if (!token) throw new HttpError(401, "AUTH_REQUIRED", "Sign in to continue.");

      let payload;
      try {
        payload = jwt.verify(token, secret, { algorithms: ["HS256"], issuer: "nexora" });
      } catch {
        throw new HttpError(401, "INVALID_SESSION", "Your session is invalid or expired.");
      }

      const user = await UserModel.findOne({
        _id: payload.sub,
        status: "active",
        tokenVersion: payload.ver,
      }).select("_id email displayName preferences status tokenVersion");
      if (!user) throw new HttpError(401, "INVALID_SESSION", "Your session is invalid or expired.");
      const session = await SessionModel.exists({
        _id: payload.sid,
        userId: user._id,
        expiresAt: { $gt: new Date() },
      });
      if (!session) throw new HttpError(401, "INVALID_SESSION", "Your session is invalid or expired.");

      req.auth = { user, sessionId: payload.sid };
      next();
    } catch (error) {
      next(error);
    }
  };
}

