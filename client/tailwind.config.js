/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: '#09090b',
        surface: 'rgba(255, 255, 255, 0.04)',
        'surface-border': 'rgba(255, 255, 255, 0.08)',
        'glass-hover': 'rgba(255, 255, 255, 0.08)',
        accent: {
          blue: '#3b82f6',
          purple: '#8b5cf6',
          emerald: '#10b981',
          rose: '#f43f5e'
        }
      },
      backdropBlur: {
        xl: '20px',
        '2xl': '40px'
      }
    },
  },
  plugins: [],
}
