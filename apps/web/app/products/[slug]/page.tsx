import { ProductDetailPage } from "@/features/storefront/pages/product-detail-page";

export default async function ProductDetail({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ProductDetailPage slug={slug} />;
}
