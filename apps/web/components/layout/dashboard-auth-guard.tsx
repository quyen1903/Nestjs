"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import { useAuth } from "@/hooks/use-auth";

export function DashboardAuthGuard({ children }: { children: React.ReactNode }) {
  const { session, isRestoring } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const canAccessDashboard = session?.role === "SHOP" || session?.role === "ADMIN";

  useEffect(() => {
    if (!isRestoring && !canAccessDashboard) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [canAccessDashboard, isRestoring, pathname, router]);

  if (!canAccessDashboard) {
    return null;
  }

  return <>{children}</>;
}
