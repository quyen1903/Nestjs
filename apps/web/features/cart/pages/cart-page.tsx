"use client";

import { Trash2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { MarketingNavbar } from "@/components/layout/marketing-navbar";
import { EmptyState } from "@/components/state/empty-state";
import { ErrorState } from "@/components/state/error-state";
import { LoadingState } from "@/components/state/loading-state";
import { CheckoutSummary } from "@/components/storefront/checkout-summary";
import { Button } from "@/components/ui/button";
import { useCart, useClearCart, useRemoveCartItem, useUpdateCartItem } from "@/features/cart/api/cart.queries";
import { CartAccessNotice } from "@/features/cart/components/cart-access-notice";
import { QuantityStepper } from "@/features/cart/components/quantity-stepper";
import { formatCurrency, isExternalImage } from "@/lib/utils";
import type { CartItem } from "@/types/domain";

export function CartPage() {
  const router = useRouter();
  const cart = useCart();
  const updateItem = useUpdateCartItem();
  const removeItem = useRemoveCartItem();
  const clear = useClearCart();
  const items = cart.data?.items ?? [];
  const actionError = updateItem.error ?? removeItem.error ?? clear.error;
  const hasProblem = items.some((item) => itemProblem(item) !== null);

  // Each action clears the errors of the others, so only the latest failure is shown.
  const resetErrors = () => {
    updateItem.reset();
    removeItem.reset();
    clear.reset();
  };

  return (
    <div className="min-h-screen bg-background">
      <MarketingNavbar />
      <main className="page-shell space-y-6 py-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-sm font-medium text-primary">Cart</p>
            <h1 className="text-3xl font-semibold tracking-normal">Review items</h1>
          </div>
          {items.length > 0 ? (
            <ConfirmDialog
              trigger={
                <Button variant="outline">
                  <Trash2 className="size-4" />
                  Clear
                </Button>
              }
              title="Clear cart"
              description="This removes all items from your cart."
              confirmLabel="Clear cart"
              onConfirm={() => {
                resetErrors();
                clear.mutate(items);
              }}
            />
          ) : null}
        </div>

        <CartAccessNotice />
        {cart.isLoading ? <LoadingState label="Loading cart" /> : null}
        {cart.isError ? <ErrorState onRetry={() => void cart.refetch()} /> : null}
        {actionError ? (
          <div role="alert">
            <ErrorState title="Cart was not updated" description={actionError.message} />
          </div>
        ) : null}
        {cart.data && items.length === 0 ? (
          <EmptyState
            title="Your cart is empty"
            description="Add products from the storefront before checkout."
            actionLabel="Browse products"
            onAction={() => router.push("/products")}
          />
        ) : null}
        {cart.data && items.length > 0 ? (
          <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
            <section className="space-y-3">
              {items.map((item) => (
                <CartRow
                  key={item.id}
                  item={item}
                  onQuantityChange={(quantity) => {
                    resetErrors();
                    void updateItem.change(item, quantity);
                  }}
                  onRemove={() => {
                    resetErrors();
                    removeItem.mutate(item);
                  }}
                />
              ))}
            </section>
            <aside className="space-y-4">
              <CheckoutSummary totals={cart.data.totals} />
              {hasProblem ? (
                <>
                  <Button className="w-full" size="lg" disabled>
                    Continue to checkout
                  </Button>
                  <p className="text-sm text-destructive">Fix the marked items before checkout.</p>
                </>
              ) : (
                <Button asChild className="w-full" size="lg">
                  <Link href="/checkout">Continue to checkout</Link>
                </Button>
              )}
            </aside>
          </div>
        ) : null}
      </main>
    </div>
  );
}

function CartRow({
  item,
  onQuantityChange,
  onRemove
}: {
  item: CartItem;
  onQuantityChange: (quantity: number) => void;
  onRemove: () => void;
}) {
  const problem = itemProblem(item);

  return (
    <article className="grid gap-4 rounded-lg border bg-card p-4 shadow-soft-sm sm:grid-cols-[96px_1fr_auto]">
      <div className="relative aspect-square overflow-hidden rounded-md bg-secondary">
        <Image
          src={item.image}
          unoptimized={isExternalImage(item.image)}
          alt={item.name}
          fill
          sizes="(min-width: 640px) 96px, 100vw"
          className="object-cover"
        />
      </div>
      <div className="min-w-0">
        <h2 className="font-semibold">
          {item.productSlug && item.isAvailable ? (
            <Link href={`/products/${item.productSlug}`} className="hover:underline">
              {item.name}
            </Link>
          ) : (
            item.name
          )}
        </h2>
        {item.variantName ? <p className="mt-1 text-sm text-muted-foreground">{item.variantName}</p> : null}
        <p className="mt-3 text-sm font-medium">{formatCurrency(item.unitPrice, item.currency)}</p>
        {problem ? <p className="mt-2 text-sm text-destructive">{problem}</p> : null}
      </div>
      <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end">
        {item.isAvailable && item.stock > 0 ? (
          <QuantityStepper value={item.quantity} max={item.stock} onChange={onQuantityChange} />
        ) : null}
        <Button variant="ghost" size="sm" aria-label={`Remove ${item.name}`} onClick={onRemove}>
          <Trash2 className="size-4" />
          Remove
        </Button>
      </div>
    </article>
  );
}

function itemProblem(item: CartItem): string | null {
  if (!item.isAvailable) return "No longer available. Remove it to continue.";
  if (item.stock <= 0) return "Out of stock. Remove it to continue.";
  if (item.quantity > item.stock) return `Only ${item.stock} left. Lower the quantity to continue.`;
  return null;
}
