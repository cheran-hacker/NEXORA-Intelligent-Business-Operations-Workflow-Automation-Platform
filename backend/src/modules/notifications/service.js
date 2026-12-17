import mongoose from "mongoose";
import { HttpError } from "../../middleware/errors.js";
import { pageResult, parsePage } from "../shared/query.js";

export async function createNotification(models, notification) {
  return models.Notification.create({
    organizationId: notification.organizationId,
    recipientMembershipId: notification.recipientMembershipId,
    actorMembershipId: notification.actorMembershipId || null,
    type: notification.type,
    title: notification.title,
    message: notification.message,
    resourceType: notification.resourceType,
    resourceId: notification.resourceId,
  });
}

export function createNotificationService({ models }) {
  async function list(tenant, query) {
    const { page, limit, skip } = parsePage(query);
    const filter = {
      organizationId: tenant.organizationId,
      recipientMembershipId: tenant.membership._id,
    };
    if (query.unread === "true") filter.readAt = null;
    if (query.unread !== undefined && !["true", "false"].includes(query.unread)) {
      throw new HttpError(400, "INVALID_FILTER", "Unread filter must be true or false.");
    }

    const [items, total, unread] = await Promise.all([
      models.Notification.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      models.Notification.countDocuments(filter),
      models.Notification.countDocuments({
        organizationId: tenant.organizationId,
        recipientMembershipId: tenant.membership._id,
        readAt: null,
      }),
    ]);
    return { ...pageResult(items, total, page, limit), unread };
  }

  async function markRead(tenant, notificationId) {
    if (!mongoose.isValidObjectId(notificationId)) throw new HttpError(400, "INVALID_ID", "Notification ID is invalid.");
    const notification = await models.Notification.findOneAndUpdate({
      _id: notificationId,
      organizationId: tenant.organizationId,
      recipientMembershipId: tenant.membership._id,
    }, { $set: { readAt: new Date() } }, { new: true }).lean();
    if (!notification) throw new HttpError(404, "NOTIFICATION_NOT_FOUND", "Notification not found.");
    return notification;
  }

  async function markAllRead(tenant) {
    const result = await models.Notification.updateMany({
      organizationId: tenant.organizationId,
      recipientMembershipId: tenant.membership._id,
      readAt: null,
    }, { $set: { readAt: new Date() } });
    return { updated: result.modifiedCount };
  }

  return { list, markRead, markAllRead };
}

