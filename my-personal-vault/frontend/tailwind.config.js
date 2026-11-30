export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'], darkMode: 'class',
  theme: { extend: {
    colors: { navy: { DEFAULT: '#0B1F4D', 700: '#12307A', 100: '#E4EAF7', 50: '#F2F5FB' } },
    fontFamily: { sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'] },
    keyframes: { slideUp: { from: { transform: 'translateY(100%)' }, to: { transform: 'none' } }, fade: { from: { opacity: 0, transform: 'translateY(6px)' }, to: { opacity: 1, transform: 'none' } } },
    animation: { 'slide-up': 'slideUp .25s ease-out', fade: 'fade .2s ease-out' } } },
}
