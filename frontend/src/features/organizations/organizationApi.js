import { apiClient } from "../../api/client.js";

function tenantConfig(organizationId) {
  return { headers: { "X-Organization-Id": organizationId } };
}

export const organizationApi = {
  async getCurrent(organizationId) {
    const response = await apiClient.get("/organizations/current", tenantConfig(organizationId));
    return response.data.data.organization;
  },
  async updateProfile(organizationId, profile) {
    const response = await apiClient.patch(
      "/organizations/current/profile",
      profile,
      tenantConfig(organizationId),
    );
    return response.data.data.organization;
  },
  async completeOnboarding(organizationId) {
    const response = await apiClient.post(
      "/organizations/current/onboarding/complete",
      { confirmOrganizationDetails: true },
      tenantConfig(organizationId),
    );
    return response.data.data.organization;
  },
};

