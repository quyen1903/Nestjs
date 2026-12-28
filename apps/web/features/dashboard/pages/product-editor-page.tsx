"use client";

import { useRouter } from "next/navigation";

import { ProductForm } from "@/components/dashboard/product-form";
import { EmptyState } from "@/components/state/empty-state";
import { ErrorState } from "@/components/state/error-state";
import { LoadingState } from "@/components/state/loading-state";
import {
  useCreateMerchantProduct,
  useMerchantProducts,
  useUpdateMerchantProduct
} from "@/features/dashboard/api/dashboard.queries";
import { useBrands, useCategories } from "@/features/products/api/product.queries";
import type { ProductFormValues } from "@/features/products/schemas/product.schema";
import { useOrganization } from "@/hooks/use-organization";

type ProductEditorPageProps = {
  mode: "create" | "edit";
  productId?: string;
};

export function ProductEditorPage({ mode, productId }: ProductEditorPageProps) {
  const router = useRouter();
  const { tenant } = useOrganization();
  const products = useMerchantProducts(tenant);
  const createProduct = useCreateMerchantProduct(tenant);
  const updateProduct = useUpdateMerchantProduct(tenant);
  const brands = useBrands();
  const categories = useCategories();
  const product = products.data?.find((item) => item.id === productId);

  if (brands.isLoading || categories.isLoading || (mode === "edit" && products.isLoading)) {
    return <LoadingState label="Loading product form" />;
  }

  if (mode === "edit" && products.isError) {
    return <ErrorState onRetry={() => void products.refetch()} />;
  }

  if (!brands.data || !categories.data) {
    return (
      <ErrorState
        description="Brands and categories could not be loaded."
        onRetry={() => {
          void brands.refetch();
          void categories.refetch();
        }}
      />
    );
  }

  if (mode === "edit" && !product) {
    return <EmptyState title="Product not found" description="This product is not visible in the current organization." />;
  }

  const defaultValues = product
    ? {
        name: product.name,
        intro: product.intro,
        description: product.description,
        brandId: product.brandId ?? "",
        brand: product.brand,
        categoryId: product.categoryId ?? "",
        category: product.category,
        price: product.price,
        stock: product.stockEstimate,
        image: product.images[0],
        isPublished: product.isPublished
      }
    : undefined;
  const saveError = createProduct.error ?? updateProduct.error;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <p className="text-sm font-medium text-primary">Catalog</p>
        <h1 className="text-3xl font-semibold tracking-normal">
          {mode === "create" ? "New Product" : "Edit Product"}
        </h1>
      </div>
      <ProductForm
        title={mode === "create" ? "Create Product" : "Product Details"}
        brands={brands.data}
        categories={categories.data}
        defaultValues={defaultValues}
        isPending={createProduct.isPending || updateProduct.isPending}
        onSubmit={(values: ProductFormValues) => {
          const onSuccess = () => router.push("/dashboard/products");
          if (product) {
            updateProduct.mutate({ current: product, input: values }, { onSuccess });
          } else {
            createProduct.mutate(values, { onSuccess });
          }
        }}
      />
      {saveError ? <ErrorState title="Save failed" description={saveError.message} /> : null}
    </div>
  );
}
