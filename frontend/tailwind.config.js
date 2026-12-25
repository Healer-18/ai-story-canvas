/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#05060a',
        panel: '#0b0d14',
        surface: '#11141e',
        surfaceHover: '#191e2c',
        line: 'rgba(255,255,255,0.08)',
        lineLight: 'rgba(255,255,255,0.16)',
      },
      boxShadow: {
        glow: '0 0 32px -6px rgba(56, 189, 248, 0.42)',
        aurora: '0 8px 28px -6px rgba(59, 130, 246, 0.45), 0 0 0 1px rgba(255,255,255,0.12) inset',
        card: '0 16px 40px -18px rgba(0, 0, 0, 0.85), 0 1px 0 rgba(255,255,255,0.06) inset',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        modalIn: {
          '0%': { opacity: '0', transform: 'scale(0.96) translateY(10px)' },
          '100%': { opacity: '1', transform: 'scale(1) translateY(0)' },
        },
      },
      animation: {
        fadeIn: 'fadeIn 0.26s cubic-bezier(0.16, 1, 0.3, 1)',
        modalIn: 'modalIn 0.22s cubic-bezier(0.16, 1, 0.3, 1)',
      },
    },
  },
  plugins: [],
}
