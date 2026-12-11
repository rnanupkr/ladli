/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: { 50: "#eff9ff", 100: "#d9f0ff", 200: "#bce5ff", 300: "#8ed6ff", 400: "#59bdff", 500: "#2e9fff", 600: "#1580f5", 700: "#0e68e1", 800: "#1253b6", 900: "#144a8f", 950: "#0b2f5e" },
        aqua: { 50: "#effefb", 100: "#c8fff4", 200: "#92ffe9", 300: "#53f6dc", 400: "#20e0c6", 500: "#08c4ad", 600: "#039d8d", 700: "#077d73", 800: "#0b635d", 900: "#0e524d" },
      },
      fontFamily: { sans: ["Inter", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"] },
      boxShadow: { card: "0 1px 3px rgba(11,47,94,.06), 0 4px 14px rgba(11,47,94,.06)" },
    },
  },
  plugins: [],
};
