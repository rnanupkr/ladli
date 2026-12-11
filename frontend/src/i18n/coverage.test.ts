import { describe, expect, it } from "vitest";
import { translate } from ".";
import { hi } from "./hi";

// Every English text the screens pass to t() or to the self-translating props of shared components must have Hindi.
const sources = import.meta.glob(["../**/*.tsx", "../**/*.ts", "!../**/*.test.tsx", "!../**/*.test.ts", "!./**", "!../test/**"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const PATTERNS = [
  /\b(?:t|translate)\(\s*"((?:[^"\\]|\\.)+)"/g,
  /\btoast\.(?:success|error|info)\(\s*"([^"]+)"/g,
  /\b(?:setErr|setError)\(\s*"([^"]+)"\s*\)/g,
  /\bmessage(?:=|:)\s*"([^"]+)"/g,
  /\breturn\s+"([A-Z][^"]+)"/g,
  /\b(?:label|title|subtitle|hint|confirmLabel|short)=\s*"([^"]+)"/g,
  /\b(?:label|title|subtitle|hint|confirmLabel|short):\s*"([^"]+)"/g,
];
// Props of those names that are not screen text.
const IGNORE = new Set(["View", "Main", "Sidebar"]);

describe("Hindi translations", () => {
  it("cover every screen text", () => {
    const missing = new Map<string, string>();
    for (const [file, src] of Object.entries(sources)) {
      // Validation messages in the form rules are shown on screen through Field.
      const pats = file.endsWith("schemas.ts") ? [...PATTERNS, /"([A-Z][^"]*\s[^"]*)"/g] : PATTERNS;
      for (const re of pats) {
        for (const m of src.matchAll(re)) {
          const key = m[1].replace(/\\"/g, '"');
          if (!/[A-Za-z]{2}/.test(key) || IGNORE.has(key) || /[\u0900-\u097F]/.test(key)) continue;
          if (hi[key] === undefined && translate(key, undefined, "hi") === key) missing.set(key, file.replace("../", ""));
        }
      }
    }
    const list = [...missing].map(([k, f]) => `${f}: ${k}`).sort();
    expect(list, `Missing Hindi for:\n${list.join("\n")}`).toEqual([]);
  });

  it("keeps the same {placeholders} in Hindi as in English", () => {
    const bad = Object.entries(hi).filter(([en, h]) => {
      const names = (s: string) => (s.match(/\{\w+\}/g) || []).sort().join(",");
      return names(en) !== names(h);
    });
    expect(bad).toEqual([]);
  });

  it("falls back to English and fills placeholders", () => {
    expect(translate("{n} cans", { n: 3 }, "en")).toBe("3 cans");
    expect(translate("{n} cans", { n: 3 }, "hi")).toBe("3 कैन");
    expect(translate("Some text nobody translated", undefined, "hi")).toBe("Some text nobody translated");
  });
});
