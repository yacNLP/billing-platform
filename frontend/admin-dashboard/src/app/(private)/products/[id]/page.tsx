import { InvalidId } from "@/components/admin/invalid-id";
import { ProductDetails } from "@/features/products/components/product-details";

type ProductDetailsPageProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function ProductDetailsPage({
  params,
}: ProductDetailsPageProps) {
  const id = Number((await params).id);

  if (!Number.isInteger(id) || id <= 0) {
    return (
      <InvalidId
        eyebrow="Products"
        message="Invalid product id."
        title="Product details"
      />
    );
  }

  return <ProductDetails id={id} />;
}
