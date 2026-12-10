/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          50: '#f0f4fa',
          100: '#dce6f3',
          200: '#b9cde8',
          300: '#8aabda',
          400: '#5783c6',
          500: '#3561ad',
          600: '#1e3a6d',
          700: '#162d56',
          800: '#0f2040',
          900: '#0a162d',
          950: '#060d1c'
        }
      },
      boxShadow: {
        card: '0 1px 3px 0 rgb(10 22 45 / 0.06), 0 1px 2px -1px rgb(10 22 45 / 0.04)',
        'card-hover': '0 4px 12px -2px rgb(10 22 45 / 0.08), 0 2px 4px -2px rgb(10 22 45 / 0.04)'
      }
    }
  },
  plugins: []
};
