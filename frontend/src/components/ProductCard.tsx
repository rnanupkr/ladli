import { Droplets } from "lucide-react";
import { Link } from "react-router-dom";
import { Product, priceRange, useConfig } from "../context/ConfigContext";
import { fileUrl } from "../services/api";
import { useT } from "../i18n";
import { inr } from "../utils/format";

/** "Rs 40" or, when areas have different prices, "Rs 40 - 45" with a short note. */
export function PriceText({ product, big }: { product: Product; big?: boolean }) {
  const { t } = useT();
  const { areas } = useConfig();
  const [lo, hi] = priceRange(product, areas);
  return (
    <span className="block">
      <span className={`${big ? "text-2xl" : "text-lg"} font-extrabold text-brand-700`}>{lo === hi ? inr(lo) : `${inr(lo)} - ${inr(hi)}`}</span>{" "}
      <span className="text-sm font-normal text-slate-500">{t("per can")}</span>
      {lo !== hi && <span className="block text-sm font-normal text-slate-500">{t("Price depends on your area")}</span>}
    </span>
  );
}

export default function ProductCard({ product }: { product: Product }) {
  const { t } = useT();
  const img = fileUrl(product.image_file_id);
  return (
    <article className="card overflow-hidden">
      <div className="flex h-32 items-center sm:h-40 justify-center bg-gradient-to-br from-brand-50 to-aqua-50">
        {img ? <img src={img} alt={product.name} className="h-full w-full object-cover" loading="lazy" /> : <Droplets size={64} className="text-brand-400" aria-hidden />}
      </div>
      <div className="p-4 sm:p-5">
        <h3 className="text-lg font-bold">{product.name}</h3>
        <p className="mt-1 sm:min-h-[2.5rem] text-sm text-slate-500" data-raw>{product.description}</p>
        <div className="mt-3 flex items-center justify-between gap-3 sm:mt-4">
          <PriceText product={product} big />
          {product.available ? <Link to="/order" className="btn-primary">{t("Order now")}</Link> : <span className="text-sm font-semibold text-rose-600">{t("not available now")}</span>}
        </div>
      </div>
    </article>
  );
}
