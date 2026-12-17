import { apiClient } from "../../api/client.js";

function tenantConfig(organizationId, params = {}) {
  return { params, headers: { "X-Organization-Id": organizationId } };
}

export const automationApi = {
  async list(organizationId, params = {}) {
    const response = await apiClient.get("/automations", tenantConfig(organizationId, params));
    return response.data.data;
  },
  async create(organizationId, values) {
    const response = await apiClient.post("/automations", values, tenantConfig(organizationId));
    return response.data.data.rule;
  },
  async update(organizationId, ruleId, values) {
    const response = await apiClient.put(`/automations/${ruleId}`, values, tenantConfig(organizationId));
    return response.data.data.rule;
  },
  async setEnabled(organizationId, ruleId, enabled) {
    const response = await apiClient.patch(`/automations/${ruleId}/enabled`, { enabled }, tenantConfig(organizationId));
    return response.data.data.rule;
  },
  async logs(organizationId, ruleId, params = {}) {
    const response = await apiClient.get(`/automations/${ruleId}/logs`, tenantConfig(organizationId, params));
    return response.data.data;
  },
  async retry(organizationId, logId) {
    const response = await apiClient.post(`/automations/logs/${logId}/retry`, {}, tenantConfig(organizationId));
    return response.data.data.log;
  },
  async dispatchOverdue(organizationId) {
    const response = await apiClient.post("/automations/overdue/dispatch", {}, tenantConfig(organizationId));
    return response.data.data;
  },
};
