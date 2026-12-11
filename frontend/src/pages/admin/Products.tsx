import { zodResolver } from "@hookform/resolvers/zod";
import { Droplets, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useToast } from "../../components/Toast";
import { ErrorBox, Field, Modal, PageHeader, Spinner, StatusBadge } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";
import { useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { fileUrl, get, http, parseError, post, put } from "../../services/api";
import { inr } from "../../utils/format";
import { productSchema } from "../../utils/schemas";

function ProductForm({ product, open, onClose, onDone }: { product?: any; open: boolean; onClose: () => void; onDone: () => void }) {
  const { t } = useT();
  return <Modal open={open} onClose={onClose} title={product ? t("Change {name}", { name: product.name }) : "Add water type"}><ProductFormBody product={product} onClose={onClose} onDone={onDone} /></Modal>;
}

// Mounted only while open so defaults are applied once and never wipe typed input.
function ProductFormBody({ product, onClose, onDone }: { product?: any; onClose: () => void; onDone: () => void }) {
  const { t } = useT();
  const toast = useToast();
  const [imageId, setImageId] = useState<string | null>(product?.image_file_id || null);
  const [uploading, setUploading] = useState(false);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<any>({
    resolver: zodResolver(productSchema) as any,
    defaultValues: product ? { name: product.name, description: product.description || "", price: product.price, display_order: product.display_order, available: product.available } : { name: "", description: "", price: "", display_order: 1, available: true },
  });
  async function upload(file?: File) {
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) { toast.error("Photo must be smaller than 3 MB"); return; }
    setUploading(true);
    try {
      const fd = new FormData(); fd.append("file", file); fd.append("purpose", "product_image");
      const r = await http.post("/admin/uploads", fd);
      setImageId(r.data.data.file_id);
    } catch (e) { toast.error(parseError(e).message); } finally { setUploading(false); }
  }
  async function submit(v: any) {
    const body = { ...v, description: v.description || "", image_file_id: imageId };
    try {
      if (product) await put(`/admin/products/${product.id}`, body); else await post("/admin/products", body);
      toast.success(product ? "Saved. The new price is for new orders only." : "Water type added"); onDone(); onClose();
    } catch (e) { toast.error(parseError(e).message); }
  }
  const err = (k: string) => errors[k]?.message as string | undefined;
  return (
    <form className="space-y-3" onSubmit={handleSubmit(submit)} noValidate>
      <Field label="Name" required error={err("name")}><input className="input" {...register("name")} /></Field>
      <Field label="About this water" hint="Optional" error={err("description")}><textarea className="input" rows={2} {...register("description")} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Price per can (Rs)" required error={err("price")}><input className="input" inputMode="decimal" {...register("price")} /></Field>
        <Field label="Place in list" hint="1 shows first" error={err("display_order")}><input className="input" inputMode="numeric" {...register("display_order")} /></Field>
      </div>
      <Field label="Photo" hint="Optional. JPG, PNG or WebP, up to 3 MB"><div className="flex items-center gap-3">{imageId && <img src={fileUrl(imageId)!} alt="" className="h-14 w-14 rounded-lg object-cover" />}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => upload(e.target.files?.[0])} className="text-sm" />{uploading && <span className="text-xs text-slate-500">{t("Uploading...")}</span>}</div></Field>
      <label className="flex min-h-[44px] items-center gap-3 text-base"><input type="checkbox" className="h-5 w-5" {...register("available")} /> {t("Customers can order this now")}</label>
      <div className="flex justify-end gap-2 pt-2"><button type="button" className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" disabled={isSubmitting || uploading}>{t("Save")}</button></div>
    </form>
  );
}

export default function Products() {
  const { t } = useT();
  const { data, loading, error, reload } = useFetch<any[]>(() => get("/admin/products"), []);
  const cfg = useConfig();
  const [form, setForm] = useState<{ open: boolean; product?: any }>({ open: false });
  const done = () => { reload(); cfg.reload(); };
  return (
    <div>
      <PageHeader title="Water and prices" subtitle="The water you sell and its price. A new price is used for new orders only." actions={<button className="btn-primary btn-sm" onClick={() => setForm({ open: true })}><Plus size={14} /> {t("Add water type")}</button>} />
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data?.map((p) => (
            <div key={p.id} className="card overflow-hidden">
              <div className="flex h-32 items-center justify-center bg-gradient-to-br from-brand-50 to-aqua-50">{p.image_file_id ? <img src={fileUrl(p.image_file_id)!} alt={p.name} className="h-full w-full object-cover" /> : <Droplets size={48} className="text-brand-400" />}</div>
              <div className="p-4">
                <div className="flex items-start justify-between gap-2"><h3 className="text-lg font-bold">{p.name}</h3><StatusBadge status={p.available ? "ACTIVE" : "INACTIVE"} label={p.available ? "Available" : "Not available"} /></div>
                <p className="mt-1 min-h-[2.5rem] text-sm text-slate-500">{p.description}</p>
                <div className="mt-3 flex items-center justify-between"><span className="text-2xl font-extrabold text-brand-700">{inr(p.price)} <span className="text-sm font-medium text-slate-500">{t("per can")}</span></span><button className="btn-secondary btn-sm" onClick={() => setForm({ open: true, product: p })}><Pencil size={14} /> {t("Edit")}</button></div>
              </div>
            </div>
          ))}
        </div>
      )}
      <ProductForm open={form.open} product={form.product} onClose={() => setForm({ open: false })} onDone={done} />
    </div>
  );
}
