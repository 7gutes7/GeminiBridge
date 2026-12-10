/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Plus Jakarta Sans', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        display: ['Montserrat', 'Inter', 'Plus Jakarta Sans', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace']
      },
      colors: {
        background: '#0b0c10',
        surface: 'rgba(255, 255, 255, 0.06)',
        'surface-border': 'rgba(255, 255, 255, 0.10)',
        'glass-hover': 'rgba(255, 255, 255, 0.10)',
        accent: {
          primary: '#aa8bfb',
          gold: '#d9b963',
          data: '#80b8ff',
          blue: '#80b8ff',
          purple: '#aa8bfb',
          emerald: '#10b981',
          rose: '#f43f5e'
        }
      },
      backdropBlur: {
        lg: '18px',
        xl: '18px',
        '2xl': '20px'
      },
      borderRadius: {
        glass: '16px'
      }
    },
  },
  plugins: [],
}
