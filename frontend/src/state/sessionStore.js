import { create } from "zustand";
import { authApi } from "../features/auth/authApi.js";

function sessionSnapshot(data) {
  const organizations = data.organizations || [];
  return {
    user: data.user,
    organizations,
    activeOrganizationId: organizations[0]?.id || null,
    status: "authenticated",
    error: null,
  };
}

export const useSessionStore = create((set, get) => ({
  user: null,
  organizations: [],
  activeOrganizationId: null,
  status: "unknown",
  error: null,
  async hydrate() {
    set({ status: "loading", error: null });
    try {
      set(sessionSnapshot(await authApi.session()));
    } catch (error) {
      if (error?.response?.status === 401) {
        set({ user: null, organizations: [], activeOrganizationId: null, status: "unauthenticated", error: null });
        return;
      }
      set({ status: "error", error });
    }
  },
  async login(credentials) {
    set({ status: "loading", error: null });
    try {
      await authApi.login(credentials);
      set(sessionSnapshot(await authApi.session()));
    } catch (error) {
      set({ status: "unauthenticated", user: null, organizations: [], activeOrganizationId: null, error });
      throw error;
    }
  },
  async register(details) {
    set({ status: "loading", error: null });
    try {
      const { user, organization, membership } = await authApi.register(details);
      set({
        user,
        organizations: [{
          ...organization,
          membershipId: membership.id,
          role: membership.role,
          permissions: membership.permissions || [],
          onboardingState: "not_started",
        }],
        activeOrganizationId: organization.id,
        status: "authenticated",
        error: null,
      });
    } catch (error) {
      set({ status: "unauthenticated", user: null, organizations: [], activeOrganizationId: null, error });
      throw error;
    }
  },
  async acceptInvitation(details) {
    set({ status: "loading", error: null });
    try {
      const { user, organization, membership } = await authApi.acceptInvitation(details);
      set({
        user,
        organizations: [{
          ...organization,
          membershipId: membership.id,
          role: membership.role,
          permissions: membership.permissions || [],
          onboardingState: organization.onboardingState,
        }],
        activeOrganizationId: organization.id,
        status: "authenticated",
        error: null,
      });
    } catch (error) {
      set({ status: "unauthenticated", user: null, organizations: [], activeOrganizationId: null, error });
      throw error;
    }
  },
  setActiveOrganization(id) {
    if (get().organizations.some((organization) => organization.id === id)) {
      set({ activeOrganizationId: id });
    }
  },
  setUser(user) {
    set({ user });
  },
  async logout() {
    try {
      await authApi.logout();
    } finally {
      set({ user: null, organizations: [], activeOrganizationId: null, status: "unauthenticated", error: null });
    }
  },
}));

