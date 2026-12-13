module.exports = {
  darkMode: "class",
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: { DEFAULT: "#0d7d78", dark: "#0f3822" },
        teal: {
          50: "#effcfa",
          100: "#d5f6f1",
          200: "#aeece4",
          300: "#76dcd2",
          400: "#3cc4bb",
          500: "#1ea8a1",
          600: "#0d7d78",
          700: "#0f6a67",
          800: "#115553",
          900: "#124745",
          950: "#062e2e",
        },
        slate: {
          50: "#f5f8f8",
          100: "#ecf1f2",
          200: "#dde5e7",
          300: "#c5d1d4",
          400: "#8fa1a7",
          500: "#5f737a",
          600: "#47595f",
          700: "#33444a",
          800: "#1e2d33",
          900: "#132026",
          950: "#0a1418",
        },
      },
    },
  },
  plugins: [],
};