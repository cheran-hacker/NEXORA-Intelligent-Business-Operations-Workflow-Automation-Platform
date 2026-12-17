export class HttpError extends Error {
  constructor(status, code, message, details = undefined) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function notFoundHandler(req, res, next) {
  next(new HttpError(404, "NOT_FOUND", "The requested resource was not found."));
}

export function errorHandler(error, req, res, _next) {
  const status = error.type === "entity.parse.failed"
    ? 400
    : Number.isInteger(error.status) && error.status >= 400 && error.status < 600
    ? error.status
    : 500;
  const code = error.type === "entity.parse.failed"
    ? "INVALID_JSON"
    : status === 500 ? "INTERNAL_ERROR" : error.code || "REQUEST_ERROR";
  const message = status === 500
    ? "An unexpected error occurred."
    : error.type === "entity.parse.failed" ? "Request body must contain valid JSON."
    : error.message;

  if (status === 500) {
    console.error("Unhandled API error", {
      requestId: req.id,
      message: error.message,
    });
  }

  const response = {
    error: {
      code,
      message,
      requestId: req.id,
    },
  };
  if (status < 500 && error.details !== undefined) response.error.details = error.details;
  res.status(status).json(response);
}

