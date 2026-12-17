import { apiClient } from "../../api/client.js";

function tenantConfig(organizationId, params = {}) {
  return {
    params,
    headers: { "X-Organization-Id": organizationId },
  };
}

export const workflowApi = {
  async list(organizationId, params) {
    const response = await apiClient.get("/workflows", tenantConfig(organizationId, params));
    return response.data.data;
  },
  async create(organizationId, values) {
    const response = await apiClient.post("/workflows", values, tenantConfig(organizationId));
    return response.data.data;
  },
  async get(organizationId, workflowId) {
    const response = await apiClient.get(`/workflows/${workflowId}`, tenantConfig(organizationId));
    return response.data.data;
  },
  async saveDraft(organizationId, workflowId, values) {
    const response = await apiClient.put(`/workflows/${workflowId}/draft`, values, tenantConfig(organizationId));
    return response.data.data;
  },
  async validate(organizationId, workflowId) {
    const response = await apiClient.post(`/workflows/${workflowId}/validate`, {}, tenantConfig(organizationId));
    return response.data.data.validation;
  },
  async publish(organizationId, workflowId) {
    const response = await apiClient.post(`/workflows/${workflowId}/publish`, {}, tenantConfig(organizationId));
    return response.data.data;
  },
  async versions(organizationId, workflowId, params) {
    const response = await apiClient.get(`/workflows/${workflowId}/versions`, tenantConfig(organizationId, params));
    return response.data.data;
  },
  async archive(organizationId, workflowId) {
    const response = await apiClient.delete(`/workflows/${workflowId}`, tenantConfig(organizationId));
    return response.data.data.workflow;
  },
  async execute(organizationId, workflowId, values, idempotencyKey) {
    const response = await apiClient.post(`/workflows/${workflowId}/execute`, values, {
      ...tenantConfig(organizationId),
      headers: { "X-Organization-Id": organizationId, "Idempotency-Key": idempotencyKey },
    });
    return response.data.data.execution;
  },
  async executions(organizationId, workflowId, params) {
    const response = await apiClient.get(`/workflows/${workflowId}/executions`, tenantConfig(organizationId, params));
    return response.data.data;
  },
  async getExecution(organizationId, executionId) {
    const response = await apiClient.get(`/workflows/executions/${executionId}`, tenantConfig(organizationId));
    return response.data.data.execution;
  },
  async retryExecution(organizationId, executionId) {
    const response = await apiClient.post(`/workflows/executions/${executionId}/retry`, {}, tenantConfig(organizationId));
    return response.data.data.execution;
  },
};

export function getWorkflowValidationErrors(error) {
  return error?.response?.data?.error?.details?.errors || [];
}

export function createIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `nexora-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
}
