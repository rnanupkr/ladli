import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { get } from "../services/api";

export interface PublicSettings {
  business_name: string;
  business_address: string;
  contact_number: string;
  whatsapp_number: string;
  payment_instructions: string;
  logo_file_id?: string | null;
  lead_time_minutes: number;
  booking_horizon_days: number;
  max_quantity_per_item: number;
  upi_configured?: boolean;
  /** "password" while no SMS/OTP service is configured, otherwise "otp". */
  customer_login?: "password" | "otp";
  customer_password_min_length?: number;
}
export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  unit: string;
  available: boolean;
  display_order: number;
  image_file_id?: string | null;
}

interface ConfigState {
  settings: PublicSettings;
  products: Product[];
  ready: boolean;
  error: string | null;
  reload: () => void;
}

const defaults: PublicSettings = {
  business_name: "Laadli Enterprises",
  business_address: "Jaipur, Rajasthan",
  contact_number: "",
  whatsapp_number: "",
  payment_instructions: "",
  lead_time_minutes: 240,
  booking_horizon_days: 30,
  max_quantity_per_item: 100,
};

const Ctx = createContext<ConfigState>({ settings: defaults, products: [], ready: false, error: null, reload() {} });

export function ConfigProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<PublicSettings>(defaults);
  const [products, setProducts] = useState<Product[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [c, p] = await Promise.all([get("/settings"), get<Product[]>("/products")]);
        if (!alive) return;
        setSettings({ ...defaults, ...c.data });
        setProducts(p.data);
        setError(null);
      } catch (e: any) {
        if (alive) setError("Could not load business information. Please refresh the page.");
      } finally {
        if (alive) setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [tick]);

  return <Ctx.Provider value={{ settings, products, ready, error, reload: () => setTick((t) => t + 1) }}>{children}</Ctx.Provider>;
}
export const useConfig = () => useContext(Ctx);
