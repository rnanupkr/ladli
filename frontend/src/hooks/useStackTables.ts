import { useEffect } from "react";

/**
 * Phone layout helper: tables with class "stack" turn into cards (see index.css).  Each cell needs its
 * column title in `data-label`; this fills it in from the <th> text so pages keep plain, accessible tables.
 */
export function labelStackTables(root: ParentNode = document) {
  root.querySelectorAll<HTMLTableElement>("table.stack").forEach((table) => {
    const heads = Array.from(table.querySelectorAll("thead th")).map((th) => (th.textContent || "").trim());
    table.querySelectorAll("tbody tr, tfoot tr").forEach((tr) => {
      Array.from(tr.children).forEach((cell, i) => {
        if (!(cell instanceof HTMLElement) || cell.tagName !== "TD") return;
        const label = heads[i] ?? "";
        if (cell.getAttribute("data-label") !== label) cell.setAttribute("data-label", label);
        // a cell that only holds buttons / links is an action row
        const onlyActions = !!cell.querySelector("button, a") && !(cell.textContent || "").replace(/\s+/g, "").match(/[0-9]/) && /action/i.test(label);
        cell.classList.toggle("stack-actions", onlyActions);
      });
    });
  });
}

export function useStackTables() {
  useEffect(() => {
    let frame = 0;
    const run = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => labelStackTables()); };
    run();
    const mo = new MutationObserver(run);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { mo.disconnect(); cancelAnimationFrame(frame); };
  }, []);
}
