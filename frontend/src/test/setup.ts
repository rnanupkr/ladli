import "@testing-library/jest-dom/vitest";

// Tests are written against the English text; the app itself defaults to Hindi.
localStorage.setItem("le_lang", "en");
window.scrollTo = (() => {}) as any;
