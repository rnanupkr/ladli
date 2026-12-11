import { Droplets } from "lucide-react";
import { Link } from "react-router-dom";
import { Product } from "../context/ConfigContext";
import { fileUrl } from "../services/api";
import { useT } from "../i18n";
import { inr } from "../utils/format";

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
          <p><span className="text-2xl font-extrabold text-brand-700">{inr(product.price)}</span> <span className="text-sm text-slate-500">{t("per can")}</span></p>
          {product.available ? <Link to="/order" className="btn-primary">{t("Order now")}</Link> : <span className="text-sm font-semibold text-rose-600">{t("not available now")}</span>}
        </div>
      </div>
    </article>
  );
}
