import { apiClient } from "../../api/client.js";

function tenantConfig(organizationId, params = {}) {
  return { params, headers: { "X-Organization-Id": organizationId } };
}

export const approvalsApi = {
  async list(organizationId, params) {
    const response = await apiClient.get("/approvals", tenantConfig(organizationId, params));
    return response.data.data;
  },
  async get(organizationId, requestId) {
    const response = await apiClient.get(`/approvals/${requestId}`, tenantConfig(organizationId));
    return response.data.data;
  },
  async create(organizationId, values) {
    const response = await apiClient.post("/approvals", values, tenantConfig(organizationId));
    return response.data.data.request;
  },
  async decide(organizationId, requestId, decision, comments) {
    const response = await apiClient.post(`/approvals/${requestId}/${decision}`, { comments }, tenantConfig(organizationId));
    return response.data.data.request;
  },
  async resubmit(organizationId, requestId, comments) {
    const response = await apiClient.post(`/approvals/${requestId}/resubmit`, { comments }, tenantConfig(organizationId));
    return response.data.data.request;
  },
  async cancel(organizationId, requestId, comments = "") {
    const response = await apiClient.post(`/approvals/${requestId}/cancel`, { comments }, tenantConfig(organizationId));
    return response.data.data.request;
  },
}
