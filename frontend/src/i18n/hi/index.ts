import { admin } from "./admin";
import { areas } from "./areas";
import { common } from "./common";
import { customer } from "./customer";
import { employee } from "./employee";
import { employees } from "./employees";
import { help } from "./help";
import { hr, hrPatterns } from "./hr";
import { public_ as publicHi, publicPatterns } from "./public";
import { notificationPatterns, notifications } from "./notifications";
import { reports } from "./reports";
import { instant } from "./instant";
import { server, serverPatterns } from "./server";
import { track } from "./track";

export const hi: Record<string, string> = { ...instant, ...server, ...notifications, ...reports, ...common, ...publicHi, ...customer, ...admin, ...employee, ...areas, ...employees, ...track, ...help, ...hr };
export const hiPatterns: [RegExp, string][] = [...hrPatterns, ...serverPatterns, ...notificationPatterns, ...publicPatterns];
