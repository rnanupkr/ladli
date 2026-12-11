import ProductCard from "../../components/ProductCard";
import { EmptyState, PageHeader, Spinner } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";

export default function Products() {
  const { products, ready } = useConfig();
  return (
    <div className="mx-auto max-w-6xl px-3 py-5 sm:px-4 sm:py-10">
      <PageHeader title="Our water and prices" subtitle="Price is for one 20 litre can." />
      {!ready ? <Spinner /> : products.length === 0 ? <EmptyState title="No water to show yet" hint="Please call us." /> : (
        <div className="grid gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">{products.map((p) => <ProductCard key={p.id} product={p} />)}</div>
      )}
    </div>
  );
}
