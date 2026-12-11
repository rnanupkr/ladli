import { useCallback, useEffect, useState } from "react";
import { get } from "../services/api";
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
      setError("Could not load available delivery times. Please refresh.");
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
  if (date < s.min_date) return "That date has already passed";
  if (date > s.max_date) return `Bookings are open up to ${s.booking_horizon_days} days ahead`;
  if (date === s.min_date && time < s.default_time) return `The earliest available time is ${fmtTime(s.default_time)} (${s.lead_time_minutes / 60} hours from now)`;
  return null;
}
