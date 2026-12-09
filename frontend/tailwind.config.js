/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          50: '#f0f4f9',
          100: '#d9e3f0',
          200: '#b5c8e0',
          600: '#1e3a6d',
          700: '#162d56',
          800: '#0f2040',
          900: '#0a162d'
        }
      }
    }
  },
  plugins: []
};
