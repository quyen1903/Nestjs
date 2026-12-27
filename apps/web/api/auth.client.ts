import { apiConfig } from "@/api/config";
import { ApiError, apiRequest } from "@/api/http";
import type { ActorRole, AuthSession } from "@/types/domain";

type LoginInput = {
  email: string;
  password: string;
  role: "user" | "shop";
};

type RegisterInput = LoginInput & {
  name: string;
  businessName?: string;
  businessType?: string;
};

export async function login(input: LoginInput): Promise<AuthSession> {
  if (apiConfig.mode === "live") {
    const endpoint = input.role === "shop" ? "/auth/shop/login" : "/auth/user/loginManual";
    const payload = await apiRequest<Record<string, any>>(endpoint, {
      method: "POST",
      withCredentials: true,
      body: {
        email: input.email,
        password: input.password,
        deviceName: "Next.js web",
        deviceId: `web-${crypto.randomUUID()}`
      }
    });
    return toSession(payload, input.role === "shop" ? "SHOP" : "USER", input.email);
  }

  return simulate({
    actorId: input.role === "shop" ? "shop-northstar" : "user-demo",
    role: input.role === "shop" ? "SHOP" : "USER",
    email: input.email,
    displayName: input.role === "shop" ? "Northstar Supply" : "Demo Customer",
    organizationId: input.role === "shop" ? "shop-northstar" : undefined
  });
}

export async function register(input: RegisterInput): Promise<AuthSession> {
  if (apiConfig.mode === "live") {
    const endpoint = input.role === "shop" ? "/auth/shop/register" : "/user/registerManual";
    const body =
      input.role === "shop"
        ? {
            email: input.email,
            password: input.password,
            name: input.name,
            businessName: input.businessName ?? input.name,
            businessType: input.businessType ?? "Retail",
            currency: "USD",
            theme: "light",
            language: "en"
          }
        : {
            email: input.email,
            password: input.password,
            name: input.name,
            currency: "USD",
            theme: "light",
            language: "en"
          };
    const payload = await apiRequest<Record<string, any>>(endpoint, { method: "POST", body, withCredentials: true });
    return toSession(payload, input.role === "shop" ? "SHOP" : "USER", input.email);
  }

  return simulate({
    actorId: input.role === "shop" ? "shop-northstar" : "user-demo",
    role: input.role === "shop" ? "SHOP" : "USER",
    email: input.email,
    displayName: input.name,
    organizationId: input.role === "shop" ? "shop-northstar" : undefined
  });
}

export async function logout(session: AuthSession | null): Promise<void> {
  if (apiConfig.mode === "live" && session?.accessToken) {
    const endpoint = session.role === "SHOP" ? "/auth/shop/logout" : "/auth/user/logout";
    const send = (token?: string) => apiRequest(endpoint, { method: "POST", token, withCredentials: true });
    try {
      await send(session.accessToken);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
      // The access token expired: renew it once, otherwise the refresh cookie would outlive the logout.
      const renewed = await restoreSession();
      if (renewed) await send(renewed.accessToken);
    }
  }
}

let pendingRestore: Promise<AuthSession | null> | null = null;

/**
 * Exchanges the HttpOnly refresh cookie for a new session. Returns null when there is none.
 * Refresh tokens are single-use, so calls are shared within a tab and serialized across tabs;
 * sending the same token twice would look like theft and revoke every session.
 */
export function restoreSession(): Promise<AuthSession | null> {
  if (apiConfig.mode !== "live") return Promise.resolve(null);
  pendingRestore ??= (
    navigator.locks ? navigator.locks.request("auth-refresh", requestRefresh) : requestRefresh()
  ).finally(() => {
    pendingRestore = null;
  });
  return pendingRestore;
}

async function requestRefresh(): Promise<AuthSession | null> {
  try {
    const payload = await apiRequest<Record<string, any>>("/auth/refresh", {
      method: "POST",
      withCredentials: true,
      keepalive: true
    });
    return toSession(payload, payload.role);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return null;
    throw error;
  }
}

/** Milliseconds until the access token should be renewed (one minute before it expires). */
export function msUntilRefresh(accessToken: string): number {
  const payload = accessToken.split(".")[1]?.replace(/-/g, "+").replace(/_/g, "/") ?? "";
  const { exp } = JSON.parse(atob(payload)) as { exp: number };
  return Math.max(exp * 1000 - Date.now() - 60_000, 0);
}

function toSession(payload: Record<string, any>, fallbackRole: ActorRole, email = ""): AuthSession {
  const account = payload.user ?? payload.shop ?? payload.account ?? {};
  return {
    actorId: String(account.id ?? payload.userId ?? payload.shopId ?? payload.accountId ?? ""),
    role: (payload.role ?? fallbackRole) as ActorRole,
    email: String(payload.email ?? account.email ?? email),
    displayName: String(account.name ?? payload.shopName ?? payload.name ?? "Account"),
    organizationId: fallbackRole === "SHOP" ? String(account.id ?? payload.shopId ?? payload.accountId ?? "") : undefined,
    accessToken: payload.accessToken
  };
}

function simulate<T>(value: T): Promise<T> {
  return new Promise((resolve) => {
    window.setTimeout(() => resolve(value), 180);
  });
}
