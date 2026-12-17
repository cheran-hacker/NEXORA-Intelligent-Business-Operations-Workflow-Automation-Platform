import { HttpError } from "../../middleware/errors.js";

const PROFILE_FIELDS = new Set(["name", "type", "timeZone", "locale"]);

function publicOrganization(organization) {
  return {
    id: String(organization._id),
    name: organization.name,
    slug: organization.slug,
    type: organization.type,
    onboardingState: organization.onboardingState,
    settings: {
      timeZone: organization.settings?.timeZone || "UTC",
      locale: organization.settings?.locale || "en",
    },
  };
}

export function createOrganizationService({ OrganizationModel }) {
  async function getCurrent(organizationId) {
    const organization = await OrganizationModel.findOne({ _id: organizationId }).lean();
    if (!organization) throw new HttpError(404, "ORGANIZATION_NOT_FOUND", "Organization not found.");
    return publicOrganization(organization);
  }

  async function updateProfile(organizationId, changes, onboardingState) {
    const update = {};
    if (changes.name !== undefined) update.name = changes.name.trim();
    if (changes.type !== undefined) update.type = changes.type;
    if (changes.timeZone !== undefined) update["settings.timeZone"] = changes.timeZone;
    if (changes.locale !== undefined) update["settings.locale"] = changes.locale;
    if (onboardingState !== "complete") update.onboardingState = "in_progress";

    const organization = await OrganizationModel.findOneAndUpdate(
      { _id: organizationId },
      { $set: update },
      { new: true, runValidators: true },
    ).lean();
    if (!organization) throw new HttpError(404, "ORGANIZATION_NOT_FOUND", "Organization not found.");
    return publicOrganization(organization);
  }

  async function completeOnboarding(organizationId, confirmation) {
    if (confirmation !== true) {
      throw new HttpError(400, "ONBOARDING_CONFIRMATION_REQUIRED", "Confirm the organization details before finishing setup.");
    }

    const organization = await OrganizationModel.findOneAndUpdate(
      {
        _id: organizationId,
        name: { $type: "string", $ne: "" },
        type: { $in: ["company", "college"] },
      },
      { $set: { onboardingState: "complete" } },
      { new: true, runValidators: true },
    ).lean();
    if (!organization) {
      throw new HttpError(409, "ONBOARDING_INCOMPLETE", "Add valid organization details before completing setup.");
    }
    return publicOrganization(organization);
  }

  return { getCurrent, updateProfile, completeOnboarding };
}

export function validateProfileFields(body) {
  const keys = Object.keys(body);
  if (!keys.length || keys.some((key) => !PROFILE_FIELDS.has(key))) {
    throw new HttpError(400, "INVALID_PROFILE_FIELDS", "Provide only name, type, timeZone, or locale.");
  }
}

