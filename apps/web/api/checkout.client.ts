import { apiConfig } from "@/api/config";
import { mockCart } from "@/api/mock-data";
import type { Cart, CheckoutReview, Order } from "@/types/domain";

export type CheckoutInput = {
  fullName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  country: string;
  shippingMethod: "standard" | "express";
  paymentMethod: "placeholder";
};

export async function reviewCheckout(cart: Cart): Promise<CheckoutReview> {
  return simulate({
    cartId: cart.id,
    items: cart.items,
    totals: cart.totals,
    warnings: ["Final price, discount, tax, shipping, inventory, and order placement require backend confirmation."],
    paymentPlaceholder: true
  });
}

export async function submitCheckout(input: CheckoutInput): Promise<Order> {
  if (apiConfig.mode === "live") {
    // TODO: call POST /checkout/create_order once payment is wired; it reserves stock and empties the cart.
    throw new Error("Online ordering is not available yet. Your cart has not changed.");
  }

  return simulate({
    id: `ORD-${Math.floor(1100 + Math.random() * 200)}`,
    shopId: mockCart.items[0]?.shopId ?? "shop-northstar",
    customerName: input.fullName,
    customerEmail: input.email,
    status: "PENDING_PAYMENT",
    itemCount: mockCart.items.reduce((sum, item) => sum + item.quantity, 0),
    total: mockCart.totals.totalEstimate,
    currency: mockCart.totals.currency,
    createdAt: new Date().toISOString(),
    fulfillment: "Unfulfilled"
  });
}

function simulate<T>(value: T): Promise<T> {
  return new Promise((resolve) => {
    window.setTimeout(() => resolve(value), 220);
  });
}
