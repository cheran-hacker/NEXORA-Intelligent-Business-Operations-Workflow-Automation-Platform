import { apiClient } from "../../api/client.js";

function tenantConfig(organizationId, params = {}) {
  return {
    params,
    headers: { "X-Organization-Id": organizationId },
  };
}

export const departmentApi = {
  async list(organizationId, params) {
    const response = await apiClient.get("/departments", tenantConfig(organizationId, params));
    return response.data.data;
  },
  async create(organizationId, values) {
    const response = await apiClient.post("/departments", values, tenantConfig(organizationId));
    return response.data.data.department;
  },
  async update(organizationId, id, values) {
    const response = await apiClient.patch(`/departments/${id}`, values, tenantConfig(organizationId));
    return response.data.data.department;
  },
  async remove(organizationId, id) {
    await apiClient.delete(`/departments/${id}`, tenantConfig(organizationId));
  },
};

export const peopleApi = {
  async list(organizationId, params) {
    const response = await apiClient.get("/people", tenantConfig(organizationId, params));
    return response.data.data;
  },
  async add(organizationId, values) {
    const response = await apiClient.post("/people", values, tenantConfig(organizationId));
    return response.data.data.membership;
  },
  async invite(organizationId, values) {
    const response = await apiClient.post("/people/invitations", values, tenantConfig(organizationId));
    return response.data.data;
  },
  async invitations(organizationId, params) {
    const response = await apiClient.get("/people/invitations", tenantConfig(organizationId, params));
    return response.data.data;
  },
  async update(organizationId, id, values) {
    const response = await apiClient.patch(`/people/${id}`, values, tenantConfig(organizationId));
    return response.data.data.membership;
  },
  async remove(organizationId, id) {
    await apiClient.delete(`/people/${id}`, tenantConfig(organizationId));
  },
  async revokeInvitation(organizationId, id) {
    await apiClient.delete(`/people/invitations/${id}`, tenantConfig(organizationId));
  },
};

export const roleApi = {
  async list(organizationId) {
    const response = await apiClient.get("/roles", tenantConfig(organizationId));
    return response.data.data.roles;
  },
  async create(organizationId, values) {
    const response = await apiClient.post("/roles", values, tenantConfig(organizationId));
    return response.data.data.role;
  },
  async update(organizationId, id, values) {
    const response = await apiClient.patch(`/roles/${id}`, values, tenantConfig(organizationId));
    return response.data.data.role;
  },
  async remove(organizationId, id) {
    await apiClient.delete(`/roles/${id}`, tenantConfig(organizationId));
  },
};

export const notificationApi = {
  async list(organizationId, params) {
    const response = await apiClient.get("/notifications", tenantConfig(organizationId, params));
    return response.data.data;
  },
  async markRead(organizationId, id) {
    const response = await apiClient.patch(`/notifications/${id}/read`, {}, tenantConfig(organizationId));
    return response.data.data.notification;
  },
  async markAllRead(organizationId) {
    const response = await apiClient.post("/notifications/read-all", {}, tenantConfig(organizationId));
    return response.data.data;
  },
};

export const projectApi = {
  async list(organizationId, params) {
    const response = await apiClient.get("/projects", tenantConfig(organizationId, params));
    return response.data.data;
  },
  async get(organizationId, id) {
    const response = await apiClient.get(`/projects/${id}`, tenantConfig(organizationId));
    return response.data.data.project;
  },
  async create(organizationId, values) {
    const response = await apiClient.post("/projects", values, tenantConfig(organizationId));
    return response.data.data.project;
  },
  async update(organizationId, id, values) {
    const response = await apiClient.patch(`/projects/${id}`, values, tenantConfig(organizationId));
    return response.data.data.project;
  },
  async archive(organizationId, id) {
    const response = await apiClient.delete(`/projects/${id}`, tenantConfig(organizationId));
    return response.data.data.project;
  },
};

export const taskApi = {
  async list(organizationId, params) {
    const response = await apiClient.get("/tasks", tenantConfig(organizationId, params));
    return response.data.data;
  },
  async get(organizationId, id, params) {
    const response = await apiClient.get(`/tasks/${id}`, tenantConfig(organizationId, params));
    return response.data.data;
  },
  async create(organizationId, values) {
    const response = await apiClient.post("/tasks", values, tenantConfig(organizationId));
    return response.data.data.task;
  },
  async update(organizationId, id, values) {
    const response = await apiClient.patch(`/tasks/${id}`, values, tenantConfig(organizationId));
    return response.data.data.task;
  },
  async archive(organizationId, id) {
    const response = await apiClient.delete(`/tasks/${id}`, tenantConfig(organizationId));
    return response.data.data.task;
  },
};

