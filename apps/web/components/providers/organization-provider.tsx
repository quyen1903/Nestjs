"use client";

import { createContext, useContext, useMemo, useState } from "react";

import { apiConfig } from "@/api/config";
import { mockOrganizations } from "@/api/mock-data";
import { useAuth } from "@/hooks/use-auth";
import type { Organization, TenantContext } from "@/types/domain";

type OrganizationContextValue = {
  organizations: Organization[];
  organization: Organization;
  tenant: TenantContext;
  setOrganizationId: (organizationId: string) => void;
};

const OrganizationContext = createContext<OrganizationContextValue | null>(null);

export function OrganizationProvider({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  const sessionShopId = session?.organizationId;
  const sessionShopName = session?.displayName;
  // A live shop account is its own organization; the switcher only has several entries in mock mode.
  const organizations = useMemo<Organization[]>(
    () =>
      apiConfig.mode === "live" && sessionShopId
        ? [{ id: sessionShopId, name: sessionShopName ?? "Shop", role: "Owner" }]
        : mockOrganizations,
    [sessionShopId, sessionShopName]
  );
  const [organizationId, setOrganizationId] = useState(sessionShopId);
  const organization = organizations.find((item) => item.id === organizationId) ?? organizations[0];

  const value = useMemo<OrganizationContextValue>(
    () => ({
      organizations,
      organization,
      tenant: {
        organizationId: organization.id,
        actorType: "shop",
        accessToken: session?.accessToken
      },
      setOrganizationId
    }),
    [organization, organizations, session?.accessToken]
  );

  return <OrganizationContext.Provider value={value}>{children}</OrganizationContext.Provider>;
}

export function useOrganization() {
  const value = useContext(OrganizationContext);
  if (!value) {
    throw new Error("useOrganization must be used inside OrganizationProvider");
  }
  return value;
}
