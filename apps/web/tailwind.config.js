/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: { 950: '#071230', 900: '#0A1A3F', 800: '#102756', 700: '#183570' },
        electric: { DEFAULT: '#1F5BFF', 600: '#1A4DE0', 100: '#E4ECFF' },
        cyan: { DEFAULT: '#18C6E6', 600: '#0EA5C4', 100: '#DDF7FC' },
        mist: '#F3F6FB',
        line: '#DCE3EF',
        slate: { body: '#3A4560' },
      },
      fontFamily: {
        display: ['"Bricolage Grotesque"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        sans: ['Figtree', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      borderRadius: { xl2: '1.25rem' },
    },
  },
  plugins: [],
};
