/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        emerald: { 950: '#04271d', 900: '#073d2e', 800: '#0b5d45', 700: '#0e7356', 600: '#12a174', 500: '#27b98a', 50: '#ecfdf5' },
        mint: { 50: '#f4fbf7', 100: '#e6f6ef', 200: '#cdeede', 300: '#a6dfc6' },
        navy: { 950: '#08121f', 900: '#0e1b2e', 700: '#2b3a52', 500: '#5b6b82', 300: '#a7b2c2' },
        surface: { warm: '#fafbf9', subtle: '#f2f5f3', card: '#ffffff' },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans Variable"', '"Noto Sans Bengali"', 'system-ui', 'sans-serif'],
        display: ['"Fraunces Variable"', '"Noto Sans Bengali"', 'Georgia', 'serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(14,27,46,.04), 0 8px 24px -14px rgba(14,27,46,.12)',
        soft: '0 4px 20px -6px rgba(11,93,69,.10), 0 1px 3px rgba(14,27,46,.04)',
        elevated: '0 20px 45px -18px rgba(7,61,46,.16), 0 4px 12px -4px rgba(14,27,46,.06)',
      },
      keyframes: {
        rise: { '0%': { opacity: 0, transform: 'translateY(10px)' }, '100%': { opacity: 1, transform: 'none' } },
        fadeIn: { '0%': { opacity: 0 }, '100%': { opacity: 1 } },
        shimmer: { '0%': { backgroundPosition: '-200% 0' }, '100%': { backgroundPosition: '200% 0' } },
        float: { '0%, 100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-5px)' } },
        scanline: { '0%': { transform: 'translateY(0%)' }, '50%': { transform: 'translateY(calc(100% - 3px))' }, '100%': { transform: 'translateY(0%)' } },
      },
      animation: {
        rise: 'rise .45s cubic-bezier(.16,1,.3,1) both',
        fade: 'fadeIn .25s ease-out both',
        shimmer: 'shimmer 1.6s linear infinite',
        float: 'float 6s ease-in-out infinite',
        scanline: 'scanline 2.4s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
