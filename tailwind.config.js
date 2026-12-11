/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Nunito', 'system-ui', 'sans-serif'],
        rounded: ['Nunito', '"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
      },
      colors: {
        bodega: {
          bg: '#FAF8F5', green: '#0F9D76', greenDark: '#0B7E5E', greenSoft: '#E8F7F2',
          coral: '#FF7A59', coralSoft: '#FFF1ED', ink: '#17231F', muted: '#5D6E68', border: '#ECE8E1',
        },
      },
      boxShadow: {
        card: '0 4px 16px rgba(15, 35, 30, 0.05)',
        float: '0 10px 28px rgba(15, 157, 118, 0.24)',
      },
    },
  },
  plugins: [],
}
