import { admin } from "./admin";
import { common } from "./common";
import { customer } from "./customer";
import { employee } from "./employee";
import { public_ as publicHi } from "./public";
import { server, serverPatterns } from "./server";

export const hi: Record<string, string> = { ...server, ...common, ...publicHi, ...customer, ...admin, ...employee };
export const hiPatterns: [RegExp, string][] = serverPatterns;
