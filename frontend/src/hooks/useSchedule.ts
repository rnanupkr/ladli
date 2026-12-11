import { useCallback, useEffect, useState } from "react";
import { get } from "../services/api";
import { translate } from "../i18n";
import { fmtTime } from "../utils/format";

export interface Schedule {
  default_date: string;
  default_time: string;
  min_date: string;
  max_date: string;
  lead_time_minutes: number;
  booking_horizon_days: number;
}

/** Server computed scheduling window (default = now + lead time, exactly). */
export function useSchedule() {
  const [sched, setSched] = useState<Schedule | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    try {
      const r = await get<Schedule>("/public/scheduling");
      setSched(r.data);
      setError(null);
      return r.data;
    } catch {
      setError("Could not load delivery times. Please open the page again.");
      return null;
    }
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  return { sched, error, refresh };
}

export function slotError(date: string, time: string, s: Schedule | null): string | null {
  if (!s) return null;
  if (!date) return "Choose a delivery date";
  if (!time) return "Choose a delivery time";
  if (date < s.min_date) return "That date has already gone";
  if (date > s.max_date) return translate("You can book only up to {n} days ahead", { n: s.booking_horizon_days });
  if (date === s.min_date && time < s.default_time) return translate("Earliest time is {time} ({h} hours from now)", { time: fmtTime(s.default_time), h: s.lead_time_minutes / 60 });
  return null;
}
