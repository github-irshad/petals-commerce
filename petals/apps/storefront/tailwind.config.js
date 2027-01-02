const path = require("path")

/** A token that also works see-through: `bg-ink/30` for a dimmed page. A plain variable gives no colour at all there. */
const withAlpha = (token) => ({ opacityValue }) =>
  /^[\d.]+$/.test(opacityValue ?? "") ? `color-mix(in srgb, var(${token}) ${Number(opacityValue) * 100}%, transparent)` : `var(${token})`

module.exports = {
  darkMode: "class",
  presets: [require("@medusajs/ui-preset")],
  content: [
    "./src/app/**/*.{js,ts,jsx,tsx}",
    "./src/pages/**/*.{js,ts,jsx,tsx}",
    "./src/components/**/*.{js,ts,jsx,tsx}",
    "./src/modules/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      transitionProperty: {
        width: "width margin",
        height: "height",
        bg: "background-color",
        display: "display opacity",
        visibility: "visibility",
        padding: "padding-top padding-right padding-bottom padding-left",
      },
      // Selected by Mike design tokens (docs/frontend-guidelines.md §2).
      // Values live in src/styles/globals.css as CSS variables.
      colors: {
        "surface-0": "var(--surface-0)",
        "surface-100": withAlpha("--surface-100"),
        "surface-200": "var(--surface-200)",
        "photo-bg": "var(--photo-bg)",
        line: "var(--line)",
        "line-strong": "var(--line-strong)",
        ink: withAlpha("--ink"),
        "ink-muted": "var(--ink-muted)",
        band: "var(--band)",
        "band-ink": "var(--band-ink)",
        "band-muted": "var(--band-muted)",
        cognac: "var(--cognac)",
        success: "var(--success)",
        error: "var(--error)",
        grey: {
          0: "#FFFFFF",
          5: "#F9FAFB",
          10: "#F3F4F6",
          20: "#E5E7EB",
          30: "#D1D5DB",
          40: "#9CA3AF",
          50: "#6B7280",
          60: "#4B5563",
          70: "#374151",
          80: "#1F2937",
          90: "#111827",
        },
      },
      borderRadius: {
        none: "0px",
        soft: "2px",
        base: "4px",
        rounded: "8px",
        large: "16px",
        circle: "9999px",
      },
      maxWidth: {
        "8xl": "100rem",
      },
      boxShadow: {
        overlay: "0 12px 40px rgba(26, 23, 20, 0.12)",
      },
      screens: {
        // Design breakpoints, mobile first (frontend-guidelines §3.1)
        sm: "600px",
        md: "768px",
        lg: "1024px",
        xl: "1440px",
        "2xsmall": "320px",
        xsmall: "512px",
        small: "1024px",
        medium: "1280px",
        large: "1440px",
        xlarge: "1680px",
        "2xlarge": "1920px",
      },
      fontSize: {
        "3xl": "2rem",
        "display-xl": ["72px", { lineHeight: "72px", letterSpacing: "-0.01em", fontWeight: "600" }],
        "display-xl-phone": ["44px", { lineHeight: "48px", letterSpacing: "-0.01em", fontWeight: "600" }],
        "display-l": ["48px", { lineHeight: "52px", fontWeight: "600" }],
        "display-l-phone": ["34px", { lineHeight: "40px", fontWeight: "600" }],
        heading: ["32px", { lineHeight: "38px", fontWeight: "600" }],
        "heading-s": ["24px", { lineHeight: "30px", fontWeight: "600" }],
        "body-l": ["17px", { lineHeight: "28px" }],
        body: ["15px", { lineHeight: "24px" }],
        "body-s": ["13px", { lineHeight: "20px" }],
        label: ["11px", { lineHeight: "16px", letterSpacing: "0.16em", fontWeight: "600" }],
        price: ["15px", { lineHeight: "20px", fontWeight: "500" }],
        button: ["12px", { lineHeight: "16px", letterSpacing: "0.12em", fontWeight: "600" }],
        signature: ["28px", { lineHeight: "28px", fontWeight: "700" }],
      },
      fontFamily: {
        display: ["var(--font-display)", "Georgia", "Times New Roman", "serif"],
        script: ["var(--font-script)", "Segoe Script", "cursive"],
        sans: [
          "var(--font-rupee)",
          "var(--font-sans)",
          "Inter",
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Roboto",
          "Helvetica Neue",
          "Ubuntu",
          "sans-serif",
        ],
      },
      keyframes: {
        "page-loading": {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(250%)" },
        },
        ring: {
          "0%": { transform: "rotate(0deg)" },
          "100%": { transform: "rotate(360deg)" },
        },
        "fade-in-right": {
          "0%": {
            opacity: "0",
            transform: "translateX(10px)",
          },
          "100%": {
            opacity: "1",
            transform: "translateX(0)",
          },
        },
        "fade-in-top": {
          "0%": {
            opacity: "0",
            transform: "translateY(-10px)",
          },
          "100%": {
            opacity: "1",
            transform: "translateY(0)",
          },
        },
        "fade-out-top": {
          "0%": {
            height: "100%",
          },
          "99%": {
            height: "0",
          },
          "100%": {
            visibility: "hidden",
          },
        },
        "accordion-slide-up": {
          "0%": {
            height: "var(--radix-accordion-content-height)",
            opacity: "1",
          },
          "100%": {
            height: "0",
            opacity: "0",
          },
        },
        "accordion-slide-down": {
          "0%": {
            "min-height": "0",
            "max-height": "0",
            opacity: "0",
          },
          "100%": {
            "min-height": "var(--radix-accordion-content-height)",
            "max-height": "none",
            opacity: "1",
          },
        },
        enter: {
          "0%": { transform: "scale(0.9)", opacity: 0 },
          "100%": { transform: "scale(1)", opacity: 1 },
        },
        leave: {
          "0%": { transform: "scale(1)", opacity: 1 },
          "100%": { transform: "scale(0.9)", opacity: 0 },
        },
        "slide-in": {
          "0%": { transform: "translateY(-100%)" },
          "100%": { transform: "translateY(0)" },
        },
      },
      animation: {
        "page-loading": "page-loading 1.1s ease-in-out infinite",
        ring: "ring 2.2s cubic-bezier(0.5, 0, 0.5, 1) infinite",
        "fade-in-right":
          "fade-in-right 0.3s cubic-bezier(0.5, 0, 0.5, 1) forwards",
        "fade-in-top": "fade-in-top 0.2s cubic-bezier(0.5, 0, 0.5, 1) forwards",
        "fade-out-top":
          "fade-out-top 0.2s cubic-bezier(0.5, 0, 0.5, 1) forwards",
        "accordion-open":
          "accordion-slide-down 300ms cubic-bezier(0.87, 0, 0.13, 1) forwards",
        "accordion-close":
          "accordion-slide-up 300ms cubic-bezier(0.87, 0, 0.13, 1) forwards",
        enter: "enter 200ms ease-out",
        "slide-in": "slide-in 1.2s cubic-bezier(.41,.73,.51,1.02)",
        leave: "leave 150ms ease-in forwards",
      },
    },
  },
  plugins: [require("tailwindcss-radix")()],
}
