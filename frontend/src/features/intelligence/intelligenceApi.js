import { apiClient } from "../../api/client.js";

export const intelligenceApi = {
  async overview(organizationId) {
    const response = await apiClient.get("/intelligence/overview", {
      headers: { "X-Organization-Id": organizationId },
    });
    return response.data.data;
  },
  async report(organizationId) {
    const response = await apiClient.get("/intelligence/reports", {
      headers: { "X-Organization-Id": organizationId },
    });
    return response.data.data.report;
  },
  async askAssistant(organizationId, question) {
    const response = await apiClient.post("/intelligence/assistant", { question }, {
      headers: { "X-Organization-Id": organizationId },
    });
    return response.data.data.response;
  },
  async digitalTwin(organizationId, workflowId) {
    const response = await apiClient.get(`/intelligence/digital-twin/${workflowId}`, {
      headers: { "X-Organization-Id": organizationId },
    });
    return response.data.data.digitalTwin;
  },
  async listSimulations(organizationId, params = {}) {
    const response = await apiClient.get("/intelligence/simulations", {
      params,
      headers: { "X-Organization-Id": organizationId },
    });
    return response.data.data;
  },
  async simulate(organizationId, values) {
    const response = await apiClient.post("/intelligence/simulations", values, {
      headers: { "X-Organization-Id": organizationId },
    });
    return response.data.data.simulation;
  },
  async processMiningOverview(organizationId, params = {}) {
    const response = await apiClient.get("/intelligence/process-mining/overview", {
      params,
      headers: { "X-Organization-Id": organizationId },
    });
    return response.data.data;
  },
  async processMiningDiscovery(organizationId, params = {}) {
    const response = await apiClient.get("/intelligence/process-mining/discovery", {
      params,
      headers: { "X-Organization-Id": organizationId },
    });
    return response.data.data;
  },
  async processMiningVariants(organizationId, params = {}) {
    const response = await apiClient.get("/intelligence/process-mining/variants", {
      params,
      headers: { "X-Organization-Id": organizationId },
    });
    return response.data.data;
  },
  async processMiningBottlenecks(organizationId, params = {}) {
    const response = await apiClient.get("/intelligence/process-mining/bottlenecks", {
      params,
      headers: { "X-Organization-Id": organizationId },
    });
    return response.data.data;
  },
  async processMiningConformance(organizationId, params = {}) {
    const response = await apiClient.get("/intelligence/process-mining/conformance", {
      params,
      headers: { "X-Organization-Id": organizationId },
    });
    return response.data.data;
  },
  async processMiningExecutions(organizationId, params = {}) {
    const response = await apiClient.get("/intelligence/process-mining/executions", {
      params,
      headers: { "X-Organization-Id": organizationId },
    });
    return response.data.data;
  },
  async processMiningRecommendations(organizationId, params = {}) {
    const response = await apiClient.get("/intelligence/process-mining/recommendations", {
      params,
      headers: { "X-Organization-Id": organizationId },
    });
    return response.data.data;
  },
  async dependencyGraph(organizationId, params = {}) {
    const response = await apiClient.get("/intelligence/dependency-graph", {
      params,
      headers: { "X-Organization-Id": organizationId },
    });
    return response.data.data;
  },
  async dependencyImpact(organizationId, nodeId) {
    const response = await apiClient.get(`/intelligence/dependency-graph/impact/${encodeURIComponent(nodeId)}`, {
      headers: { "X-Organization-Id": organizationId },
    });
    return response.data.data;
  },
};
