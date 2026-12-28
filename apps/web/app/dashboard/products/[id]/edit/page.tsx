import { ProductEditorPage } from "@/features/dashboard/pages/product-editor-page";

export default async function EditProduct({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProductEditorPage mode="edit" productId={id} />;
}
