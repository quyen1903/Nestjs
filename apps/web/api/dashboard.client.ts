import { mockId, normalizeProduct } from "@/api/catalog.client";
import { apiConfig } from "@/api/config";
import { apiRequest } from "@/api/http";
import {
  buildDashboardSummary,
  mockCustomers,
  mockInventory,
  mockOrders,
  mockProducts,
  mockRevenue,
  mockSettings
} from "@/api/mock-data";
import { slugify } from "@/lib/utils";
import type {
  Customer,
  DashboardSummary,
  InventoryItem,
  MerchantSettings,
  Order,
  Product,
  RevenuePoint,
  TenantContext
} from "@/types/domain";

export async function getDashboardSummary(context: TenantContext): Promise<DashboardSummary> {
  return simulate(buildDashboardSummary(context.organizationId));
}

export async function getRevenueSeries(context: TenantContext): Promise<RevenuePoint[]> {
  const multiplier = context.organizationId === "shop-northstar" ? 1 : 0.78;
  return simulate(
    mockRevenue.map((point) => ({
      ...point,
      revenue: Math.round(point.revenue * multiplier)
    }))
  );
}

export async function listMerchantProducts(context: TenantContext): Promise<Product[]> {
  if (apiConfig.mode === "live") {
    const [published, drafts] = await Promise.all([
      fetchAllMerchantProducts("/product/published/all", context.accessToken),
      fetchAllMerchantProducts("/product/drafts/all", context.accessToken)
    ]);
    return [...published, ...drafts].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  return simulate(
    mockProducts
      .filter((product) => product.shopId === context.organizationId)
      .map((product) => ({
        ...product,
        brandId: mockId("brand", product.brand),
        categoryId: mockId("cat", product.category)
      }))
  );
}

async function fetchAllMerchantProducts(path: string, token?: string): Promise<Product[]> {
  const pageSize = 100;
  const products: Product[] = [];
  for (let skip = 0; ; skip += pageSize) {
    const page = await apiRequest<unknown[]>(`${path}?take=${pageSize}&skip=${skip}`, { token });
    products.push(...page.map(normalizeProduct).filter((product): product is Product => product !== null));
    if (page.length < pageSize) return products;
  }
}

export async function listMerchantOrders(context: TenantContext): Promise<Order[]> {
  return simulate(mockOrders.filter((order) => order.shopId === context.organizationId));
}

export async function listMerchantCustomers(context: TenantContext): Promise<Customer[]> {
  return simulate(mockCustomers.filter((customer) => customer.shopId === context.organizationId));
}

export async function listMerchantInventory(context: TenantContext): Promise<InventoryItem[]> {
  return simulate(mockInventory.filter((item) => item.shopId === context.organizationId));
}

export async function getMerchantSettings(context: TenantContext): Promise<MerchantSettings> {
  return simulate(
    mockSettings.find((settings) => settings.organizationId === context.organizationId) ?? mockSettings[0]
  );
}

export async function updateMerchantSettings(
  context: TenantContext,
  input: MerchantSettings
): Promise<MerchantSettings> {
  return simulate({ ...input, organizationId: context.organizationId });
}

export type ProductMutationInput = {
  name: string;
  intro: string;
  description: string;
  brandId: string;
  brand: string;
  categoryId: string;
  category: string;
  price: number;
  stock: number;
  image: string;
  isPublished: boolean;
};

export async function createMerchantProduct(context: TenantContext, input: ProductMutationInput): Promise<void> {
  if (apiConfig.mode === "live") {
    await apiRequest("/product/create_product", {
      method: "POST",
      token: context.accessToken,
      body: toBackendProductPayload(input)
    });
    return;
  }

  await simulate(toMockProduct(context.organizationId, input));
}

export async function updateMerchantProduct(
  context: TenantContext,
  current: Product,
  input: ProductMutationInput
): Promise<void> {
  if (apiConfig.mode === "live") {
    await apiRequest(`/product/${current.id}`, {
      method: "PATCH",
      token: context.accessToken,
      body: {
        name: input.name,
        intro: input.intro,
        content: input.description,
        brandId: input.brandId,
        brandName: input.brand,
        categoryId: input.categoryId,
        price: input.price,
        // Orders may have changed the stock since the form was opened, so send it only when edited.
        ...(input.stock !== current.stockEstimate && { stock: input.stock }),
        ...(input.image !== current.images[0] && { image: input.image, images: [input.image] })
      }
    });
    if (input.isPublished !== current.isPublished) {
      await apiRequest(`/product/${input.isPublished ? "publish" : "unpublish"}/${current.id}`, {
        method: "POST",
        token: context.accessToken
      });
    }
    return;
  }

  await simulate(toMockProduct(context.organizationId, input, current.id));
}

function toBackendProductPayload(input: ProductMutationInput) {
  return {
    spu: {
      name: input.name,
      intro: input.intro,
      brandId: input.brandId,
      categoryId: input.categoryId,
      images: [input.image],
      content: input.description,
      isMarketable: input.isPublished,
      status: input.isPublished ? 1 : 0
    },
    sku: {
      name: `${input.name} - Standard`,
      price: input.price,
      stock: input.stock,
      image: input.image,
      images: [input.image],
      brandName: input.brand,
      attributes: "{}",
      // The product's own status decides visibility; an inactive SKU could never be bought after publishing.
      status: 1
    }
  };
}

function toMockProduct(shopId: string, input: ProductMutationInput, id = `prod-${slugify(input.name)}`): Product {
  return {
    id,
    slug: slugify(input.name),
    name: input.name,
    intro: input.intro,
    description: input.description,
    brand: input.brand,
    category: input.category,
    categorySlug: slugify(input.category),
    shopId,
    shopName: shopId === "shop-northstar" ? "Northstar Supply" : "Studio Lane Goods",
    images: [input.image],
    price: input.price,
    currency: "USD",
    rating: 0,
    reviewCount: 0,
    stockEstimate: input.stock,
    stockStatus: input.stock === 0 ? "out_of_stock" : input.stock < 12 ? "low_stock" : "in_stock",
    tags: input.isPublished ? ["Draft ready"] : ["Draft"],
    variants: [
      {
        id: `${id}-standard`,
        name: "Standard",
        price: input.price,
        stockEstimate: input.stock,
        image: input.image,
        attributes: {}
      }
    ],
    isPublished: input.isPublished,
    createdAt: new Date().toISOString()
  };
}

function simulate<T>(value: T): Promise<T> {
  return new Promise((resolve) => {
    window.setTimeout(() => resolve(value), 180);
  });
}
