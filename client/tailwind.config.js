/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      colors: {
        navy: {
          950: '#060b19',
          900: '#0b1224',
          800: '#111a33',
          700: '#192547',
        },
      },
      boxShadow: {
        glow: '0 0 24px -4px rgba(124, 58, 237, 0.25)',
      },
    },
  },
  plugins: [],
};
