import { apiConfig } from "@/api/config";
import { apiRequest } from "@/api/http";
import { mockCart, mockProducts, setMockCart } from "@/api/mock-data";
import { slugify } from "@/lib/utils";
import type { Cart, CartItem } from "@/types/domain";

const FALLBACK_IMAGE =
  "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=1400&q=82";

/** One row of GET /cart. `productId` is the SKU id; `spuId` identifies the product page. */
type CartItemResponse = {
  cartId: string;
  productId: string;
  spuId: string | null;
  shopId: string;
  name: string;
  productName: string;
  image: string | null;
  price: number;
  quantity: number;
  stock: number;
  isAvailable: boolean;
};

export type AddCartItemInput = {
  productId: string;
  variantId: string;
  quantity: number;
};

export async function getCart(token?: string): Promise<Cart> {
  if (apiConfig.mode === "live") {
    const rows = await apiRequest<CartItemResponse[]>("/cart", { token });
    return priceCart({ id: rows[0]?.cartId ?? "", items: rows.map(toCartItem) });
  }

  return simulate(mockCart);
}

export async function addCartItem(input: AddCartItemInput, token?: string): Promise<void> {
  if (apiConfig.mode === "live") {
    // The API identifies cart items by SKU and reads name, price, and shop from its own database.
    await apiRequest("/cart", {
      method: "POST",
      token,
      body: { product: { productId: input.variantId, quantity: input.quantity } }
    });
    return;
  }

  const product = mockProducts.find((item) => item.id === input.productId);
  const variant = product?.variants.find((item) => item.id === input.variantId);
  if (!product || !variant) throw new Error("Product is not available");

  const id = `${product.id}:${variant.id}`;
  const exists = mockCart.items.some((item) => item.id === id);
  const items = exists
    ? mockCart.items.map((item) => (item.id === id ? { ...item, quantity: item.quantity + input.quantity } : item))
    : [
        ...mockCart.items,
        {
          id,
          productId: product.id,
          productSlug: product.slug,
          variantId: variant.id,
          shopId: product.shopId,
          name: product.name,
          variantName: variant.name,
          image: variant.image ?? product.images[0],
          unitPrice: variant.price,
          quantity: input.quantity,
          currency: product.currency,
          stock: variant.stockEstimate,
          isAvailable: true
        }
      ];
  await saveMockItems(items);
}

export async function updateCartItemQuantity(item: CartItem, quantity: number, token?: string): Promise<void> {
  if (apiConfig.mode === "live") {
    await postCartQuantities([{ ...item, quantity }], token);
    return;
  }

  await saveMockItems(mockCart.items.map((current) => (current.id === item.id ? { ...current, quantity } : current)));
}

export async function removeCartItem(item: CartItem, token?: string): Promise<void> {
  if (apiConfig.mode === "live") {
    await apiRequest("/cart", { method: "DELETE", token, body: { productId: item.variantId } });
    return;
  }

  await saveMockItems(mockCart.items.filter((current) => current.id !== item.id));
}

export async function clearCart(items: CartItem[], token?: string): Promise<void> {
  if (apiConfig.mode === "live") {
    // Quantity 0 removes an item, and the API applies the whole request in one transaction.
    await postCartQuantities(
      items.map((item) => ({ ...item, quantity: 0 })),
      token
    );
    return;
  }

  await saveMockItems([]);
}

/** Recalculates the displayed totals. Only the demo cart invents discount, shipping, and tax. */
export function priceCart(cart: Pick<Cart, "id" | "items">): Cart {
  const subtotal = cart.items.reduce((sum, item) => (item.isAvailable ? sum + item.unitPrice * item.quantity : sum), 0);
  const base = { subtotal, currency: "USD", estimateOnly: true } as const;
  if (apiConfig.mode === "live") {
    return { ...cart, totals: { ...base, totalEstimate: subtotal } };
  }

  const discount = subtotal > 400 ? subtotal * 0.08 : 0;
  const shippingEstimate = subtotal > 150 || subtotal === 0 ? 0 : 12;
  const taxEstimate = subtotal * 0.0825;
  return {
    ...cart,
    totals: {
      ...base,
      discount,
      taxEstimate,
      shippingEstimate,
      totalEstimate: subtotal - discount + taxEstimate + shippingEstimate
    }
  };
}

async function postCartQuantities(items: CartItem[], token?: string) {
  const shops = new Map<string, { productId: string; quantity: number }[]>();
  items.forEach((item) => {
    const rows = shops.get(item.shopId) ?? [];
    rows.push({ productId: item.variantId, quantity: item.quantity });
    shops.set(item.shopId, rows);
  });

  await apiRequest("/cart/update", {
    method: "POST",
    token,
    keepalive: true,
    body: {
      // The API requires a version but does not use it yet.
      shopOrderIds: Array.from(shops, ([shopId, itemProducts]) => ({ shopId, itemProducts, version: 0 }))
    }
  });
}

function toCartItem(row: CartItemResponse): CartItem {
  return {
    id: row.productId,
    productId: row.spuId ?? row.productId,
    productSlug: row.spuId ? `${slugify(row.productName)}-${row.spuId}` : undefined,
    variantId: row.productId,
    shopId: row.shopId,
    name: row.productName,
    variantName: row.name === row.productName ? "" : row.name,
    image: row.image ?? FALLBACK_IMAGE,
    unitPrice: row.price,
    quantity: row.quantity,
    currency: "USD",
    stock: row.stock,
    isAvailable: row.isAvailable
  };
}

function saveMockItems(items: CartItem[]): Promise<void> {
  setMockCart(priceCart({ id: mockCart.id, items }));
  return simulate(undefined);
}

function simulate<T>(value: T): Promise<T> {
  return new Promise((resolve) => {
    window.setTimeout(() => resolve(value), 140);
  });
}
