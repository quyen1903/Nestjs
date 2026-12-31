"use client";

import { skipToken, useMutation, useQuery } from "@tanstack/react-query";

import { reviewCheckout, submitCheckout, type CheckoutInput } from "@/api/checkout.client";
import { queryKeys } from "@/api/query-keys";
import type { Cart } from "@/types/domain";

export function useCheckoutReview(cart?: Cart) {
  return useQuery({
    queryKey: queryKeys.checkoutReview(cart),
    queryFn: cart ? () => reviewCheckout(cart) : skipToken
  });
}

export function useSubmitCheckout() {
  return useMutation({
    mutationFn: (input: CheckoutInput) => submitCheckout(input)
  });
}
