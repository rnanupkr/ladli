import { Link } from "react-router-dom";
import ProductCard from "../../components/ProductCard";
import { EmptyState, PageHeader, Spinner } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";

export default function Products() {
  const { products, ready } = useConfig();
  return (
    <div className="mx-auto max-w-6xl px-3 py-5 sm:px-4 sm:py-10">
      <PageHeader title="Our water qualities" subtitle="Prices are per can. You choose the quantity of each quality when ordering." actions={<Link to="/order" className="btn-primary hidden sm:inline-flex">Place an order</Link>} />
      {!ready ? <Spinner /> : products.length === 0 ? <EmptyState title="No products yet" hint="Please check back soon." /> : (
        <div className="grid gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">{products.map((p) => <ProductCard key={p.id} product={p} />)}</div>
      )}
    </div>
  );
}
