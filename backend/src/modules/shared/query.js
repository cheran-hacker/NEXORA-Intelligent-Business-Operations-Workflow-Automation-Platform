import { HttpError } from "../../middleware/errors.js";

export function parsePage(query) {
  const page = Number.parseInt(query.page || "1", 10);
  const limit = Number.parseInt(query.limit || "20", 10);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new HttpError(400, "INVALID_PAGINATION", "Page must be positive and limit must be between 1 and 100.");
  }
  return { page, limit, skip: (page - 1) * limit };
}

export function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function parseSearch(value) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string") throw new HttpError(400, "INVALID_SEARCH", "Search must be a single text value.");
  return value.trim().slice(0, 100);
}

export function pageResult(items, total, page, limit) {
  return {
    items,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
}

