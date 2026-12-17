import { HttpError } from "./errors.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function verifyRequestOrigin(allowedOrigins) {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }

    const origin = req.get("Origin");
    const hasCookies = Boolean(req.headers.cookie);
    if ((hasCookies && !origin) || (origin && !allowedOrigins.includes(origin))) {
      next(new HttpError(403, "ORIGIN_REJECTED", "The request origin is not allowed."));
      return;
    }
    next();
  };
}

