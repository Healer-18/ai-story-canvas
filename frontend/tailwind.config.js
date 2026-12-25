/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#07080c',
        panel: '#0e1017',
        surface: '#141720',
        surfaceHover: '#1c202c',
        line: 'rgba(255,255,255,0.08)',
        lineLight: 'rgba(255,255,255,0.16)',
      },
      boxShadow: {
        glow: '0 0 28px -6px rgba(56, 189, 248, 0.35)',
        card: '0 10px 30px -12px rgba(0, 0, 0, 0.65)',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        modalIn: {
          '0%': { opacity: '0', transform: 'scale(0.96) translateY(8px)' },
          '100%': { opacity: '1', transform: 'scale(1) translateY(0)' },
        },
      },
      animation: {
        fadeIn: 'fadeIn 0.22s ease-out',
        modalIn: 'modalIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
      },
    },
  },
  plugins: [],
}
