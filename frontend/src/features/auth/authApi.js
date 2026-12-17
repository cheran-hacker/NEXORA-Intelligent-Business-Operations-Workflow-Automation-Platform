import { apiClient } from "../../api/client.js";

export const authApi = {
  async login(credentials) {
    const response = await apiClient.post("/auth/login", credentials);
    return response.data.data.user;
  },
  async register(details) {
    const response = await apiClient.post("/auth/register", details);
    return response.data.data;
  },
  async acceptInvitation(details) {
    const response = await apiClient.post("/auth/accept-invitation", details);
    return response.data.data;
  },
  async session() {
    const response = await apiClient.get("/auth/session");
    return response.data.data;
  },
  async profile() {
    const response = await apiClient.get("/auth/profile");
    return response.data.data.user;
  },
  async updateProfile(changes) {
    const response = await apiClient.patch("/auth/profile", changes);
    return response.data.data.user;
  },
  async logout() {
    await apiClient.post("/auth/logout");
  },
};

