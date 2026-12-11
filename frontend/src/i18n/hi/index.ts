import { admin } from "./admin";
import { areas } from "./areas";
import { common } from "./common";
import { customer } from "./customer";
import { employee } from "./employee";
import { help } from "./help";
import { public_ as publicHi, publicPatterns } from "./public";
import { notificationPatterns, notifications } from "./notifications";
import { reports } from "./reports";
import { server, serverPatterns } from "./server";

export const hi: Record<string, string> = { ...server, ...notifications, ...reports, ...common, ...publicHi, ...customer, ...admin, ...employee, ...areas, ...help };
export const hiPatterns: [RegExp, string][] = [...serverPatterns, ...notificationPatterns, ...publicPatterns];
