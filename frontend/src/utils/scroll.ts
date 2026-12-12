/**
 * After a form refuses to continue, bring the first problem into the middle of the screen.
 * Without this the message can sit under the fixed bottom bar or off-screen and the person thinks "nothing happens".
 */
export function scrollToFirstError() {
  window.setTimeout(() => {
    const el = document.querySelector<HTMLElement>("main [role=alert], main [aria-invalid=true], main .input-error");
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    // On a phone, focusing a box opens the keyboard and hides the very message we scrolled to.
    if (window.matchMedia?.("(pointer: coarse)").matches) return;
    const field = el.matches("input, select, textarea") ? el : el.closest("div")?.querySelector<HTMLElement>("input, select, textarea");
    field?.focus({ preventScroll: true });
  }, 60);
}
