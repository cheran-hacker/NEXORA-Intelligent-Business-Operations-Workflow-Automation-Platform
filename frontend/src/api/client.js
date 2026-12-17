import axios from "axios";

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "http://localhost:5001/api/v1",
  timeout: 15000,
  withCredentials: true,
  headers: { "Content-Type": "application/json" },
});

let refreshRequest;

apiClient.interceptors.response.use(undefined, async (error) => {
  const request = error.config;
  const url = request?.url || "";
  const isAuthRequest = url.startsWith("/auth/");
  if (error.response?.status !== 401 || !request || request._sessionRetry || isAuthRequest) {
    return Promise.reject(error);
  }

  request._sessionRetry = true;
  refreshRequest ||= apiClient.post("/auth/refresh")
    .finally(() => { refreshRequest = null; });

  try {
    await refreshRequest;
    return apiClient(request);
  } catch {
    return Promise.reject(error);
  }
});

export function getApiError(error) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.error?.message
      || (error.code === "ECONNABORTED"
        ? "The request timed out. Please try again."
        : "The service could not be reached. Please try again.");
  }
  return error instanceof Error ? error.message : "An unexpected error occurred.";
}

