module.exports = {
  content: ["./src/**/*.{html,ts}"], // important to scan your Angular files
  theme: {
    extend: {
      colors: {
        primary: "#1D4ED8", // custom blue
        secondary: "#F59E0B", // custom amber
      },
      fontFamily: {
        sans: ["Inter", "sans-serif"],
        heading: ["Poppins", "sans-serif"],
      },
      spacing: {
        128: "32rem",
        144: "36rem",
      },
    },
  },
  plugins: [],
};
