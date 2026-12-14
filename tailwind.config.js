/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['Sora', 'Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        midnight: '#101C35', midnightLight: '#18294D',
        electric: '#326BE6', electricDark: '#2552B8', electricSoft: '#E8EFFD',
        cyan: '#35C6D9', brand: '#906AF3',
        canvas: '#F1F4F8', line: '#E2E8F0', muted: '#5B6B84',
        ok: '#10B981', warn: '#F59E0B', crit: '#DC2626', critSoft: '#FEECEC',
      },
      borderRadius: { xl2: '14px' },
      boxShadow: {
        card: '0 1px 2px rgba(16,28,53,.04), 0 4px 12px -2px rgba(16,28,53,.05)',
        float: '0 10px 24px -8px rgba(50,107,230,.45)',
      },
    },
  },
  plugins: [],
}
