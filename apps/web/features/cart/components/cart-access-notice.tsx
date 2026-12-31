"use client";

import { LogIn, Store } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";

import { EmptyState } from "@/components/state/empty-state";
import { LoadingState } from "@/components/state/loading-state";
import { useCartAccess } from "@/features/cart/api/cart.queries";

/** Explains why there is no cart to show. Renders nothing for accounts that can have one. */
export function CartAccessNotice() {
  const access = useCartAccess();
  const router = useRouter();
  const pathname = usePathname();

  if (access === "restoring") return <LoadingState label="Loading cart" />;
  if (access === "signed-out") {
    return (
      <EmptyState
        icon={LogIn}
        title="Login to see your cart"
        description="Your cart is saved to your customer account."
        actionLabel="Login"
        onAction={() => router.push(`/login?next=${encodeURIComponent(pathname)}`)}
      />
    );
  }
  if (access === "wrong-account") {
    return (
      <EmptyState
        icon={Store}
        title="This account cannot shop"
        description="Carts belong to customer accounts. Sign out, then login as a customer."
        actionLabel="Browse products"
        onAction={() => router.push("/products")}
      />
    );
  }
  return null;
}
