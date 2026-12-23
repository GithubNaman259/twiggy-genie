import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        twiggy: {
          orange: "#F47721",
          "orange-hover": "#DE6515",
          "orange-soft": "#FFF4EC",
        },
        genie: {
          purple: "#6941C6",
          "purple-hover": "#5833B0",
          soft: "#F3EEFF",
          dark: "#3E287A",
        },
        ink: "#252536",
        body: "#666875",
        muted: "#9294A0",
        canvas: "#FFFFFF",
        "soft-canvas": "#F7F7F9",
        borderline: "#E8E8ED",
        success: "#218653",
        warning: "#D97706",
        danger: "#D64545",
      },
      fontFamily: {
        sans: ["var(--font-plus-jakarta-sans)", "system-ui", "sans-serif"],
      },
      borderRadius: {
        card: "16px",
        input: "12px",
        btn: "10px",
      },
      boxShadow: {
        soft: "0 4px 20px rgba(37, 37, 54, 0.06)",
        card: "0 2px 10px rgba(37, 37, 54, 0.04)",
      },
      maxWidth: {
        shell: "1280px",
      },
    },
  },
  plugins: [],
};

export default config;
