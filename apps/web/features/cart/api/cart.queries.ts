"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import {
  addCartItem,
  clearCart,
  getCart,
  priceCart,
  removeCartItem,
  updateCartItemQuantity,
  type AddCartItemInput
} from "@/api/cart.client";
import { apiConfig } from "@/api/config";
import { queryKeys } from "@/api/query-keys";
import {
  applyDrafts,
  discardDrafts,
  listDrafts,
  saveDraft,
  takeDraft,
  type QuantityDraft
} from "@/features/cart/api/quantity-drafts";
import { useAuth } from "@/hooks/use-auth";
import type { Cart, CartItem } from "@/types/domain";

/** The API keeps carts for customer accounts only, so guests and shops cannot have one. */
export type CartAccess = "ready" | "restoring" | "signed-out" | "wrong-account";

export function useCartAccess(): CartAccess {
  const { session, isRestoring } = useAuth();
  if (apiConfig.mode === "mock" || session?.role === "USER") return "ready";
  if (session) return "wrong-account";
  return isRestoring ? "restoring" : "signed-out";
}

export function useCart() {
  const { session } = useAuth();
  const access = useCartAccess();
  return useQuery({
    queryKey: queryKeys.cart(session?.actorId),
    queryFn: async () => {
      const cart = await getCart(session?.accessToken);
      return priceCart({ ...cart, items: applyDrafts(cart.items) });
    },
    enabled: access === "ready"
  });
}

export function useCartCount() {
  const { data } = useCart();
  return data?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
}

/** Cart requests run one at a time, so quick clicks reach the API in the order they were made. */
const cartMutation = { mutationKey: ["cart"], scope: { id: "cart" } };

/** Reloads the cart after the last queued change; reloading earlier would undo optimistic updates. */
function refreshCart(queryClient: QueryClient, queryKey: readonly unknown[]) {
  if (queryClient.isMutating({ mutationKey: cartMutation.mutationKey }) === 1) {
    void queryClient.invalidateQueries({ queryKey });
  }
}

export function useAddToCart() {
  const { session } = useAuth();
  const access = useCartAccess();
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const queryKey = queryKeys.cart(session?.actorId);
  const [accessError, setAccessError] = useState<string>();
  const mutation = useMutation({
    ...cartMutation,
    mutationFn: (input: AddCartItemInput) => addCartItem(input, session?.accessToken),
    onSettled: () => refreshCart(queryClient, queryKey)
  });

  return {
    add: (input: AddCartItemInput) => {
      if (access === "signed-out") {
        router.push(`/login?next=${encodeURIComponent(pathname)}`);
        return;
      }
      if (access === "wrong-account") {
        setAccessError("Sign in with a customer account to shop.");
        return;
      }
      setAccessError(undefined);
      mutation.mutate(input);
    },
    isPending: mutation.isPending || access === "restoring",
    isAdded: mutation.isSuccess,
    error: accessError ?? mutation.error?.message
  };
}

/** Applies `change` to the cached cart at once and restores the previous cart if the request fails. */
function useCartItemsMutation<TInput>(
  request: (input: TInput, token?: string) => Promise<void>,
  change: (items: CartItem[], input: TInput) => CartItem[],
  touched: (input: TInput) => CartItem[]
) {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const queryKey = queryKeys.cart(session?.actorId);
  return useMutation({
    ...cartMutation,
    mutationFn: (input: TInput) => request(input, session?.accessToken),
    onMutate: async (input) => {
      discardDrafts(touched(input));
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<Cart>(queryKey);
      if (previous) {
        queryClient.setQueryData<Cart>(queryKey, priceCart({ ...previous, items: change(previous.items, input) }));
      }
      return { previous };
    },
    onError: (_error, _input, context) => {
      if (context?.previous) queryClient.setQueryData(queryKey, context.previous);
    },
    onSettled: () => refreshCart(queryClient, queryKey)
  });
}

const QUANTITY_DELAY_MS = 400;

/**
 * Shows a new quantity at once and sends only the last one after the clicks stop.
 * Unsent quantities are sent immediately when the component unmounts or the page closes.
 */
export function useUpdateCartItem() {
  const { session } = useAuth();
  const token = session?.accessToken;
  const queryClient = useQueryClient();
  const queryKey = queryKeys.cart(session?.actorId);

  const showQuantity = (id: string, quantity: number) =>
    queryClient.setQueryData<Cart>(
      queryKey,
      (cart) =>
        cart && priceCart({ ...cart, items: cart.items.map((item) => (item.id === id ? { ...item, quantity } : item)) })
    );

  const { mutate, error, reset } = useMutation({
    ...cartMutation,
    // Runs when earlier cart requests are done, so clicks made while waiting are included.
    mutationFn: async (draft: QuantityDraft) => {
      if (!takeDraft(draft) || draft.quantity === draft.savedQuantity) return;
      await updateCartItemQuantity(draft.item, draft.quantity, token);
    },
    onError: (_error, draft) => {
      const hasNewerChange = listDrafts().some(({ item }) => item.id === draft.item.id);
      if (!hasNewerChange) showQuantity(draft.item.id, draft.savedQuantity);
    },
    onSettled: () => refreshCart(queryClient, queryKey)
  });

  useEffect(() => () => listDrafts().forEach((draft) => mutate(draft)), [mutate]);

  useEffect(() => {
    // A closing page cannot wait for the request queue.
    const sendNow = () =>
      listDrafts()
        .filter(takeDraft)
        .forEach((draft) => void updateCartItemQuantity(draft.item, draft.quantity, token).catch(() => undefined));
    window.addEventListener("pagehide", sendNow);
    return () => window.removeEventListener("pagehide", sendNow);
  }, [token]);

  return {
    change: async (item: CartItem, quantity: number) => {
      const draft = saveDraft(item, quantity);
      window.clearTimeout(draft.timer);
      draft.timer = window.setTimeout(() => mutate(draft), QUANTITY_DELAY_MS);
      // A reload already in progress would overwrite the new quantity.
      await queryClient.cancelQueries({ queryKey });
      showQuantity(item.id, draft.quantity);
    },
    error,
    reset
  };
}

export function useRemoveCartItem() {
  return useCartItemsMutation<CartItem>(
    removeCartItem,
    (items, item) => items.filter((current) => current.id !== item.id),
    (item) => [item]
  );
}

export function useClearCart() {
  return useCartItemsMutation<CartItem[]>(
    clearCart,
    () => [],
    (items) => items
  );
}
