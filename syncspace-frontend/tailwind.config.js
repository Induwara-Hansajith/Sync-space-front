/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        discordBlack: '#0b0e14',
        discordOled: '#090c12',
        discordDark: '#111622',
        discordMid: '#151b27',
        discordLight: '#0b0e14',
        discordHover: '#222a38',
        discordActive: '#1b2331',
        discordBlurple: '#818cf8',
        discordGreen: '#6ee7b7',
        discordYellow: '#fcd34d',
        discordFuchsia: '#e879f9',
        discordRed: '#fb7185',
        discordText: '#dbe3ef',
        discordMuted: '#8290a5',
        discordHeader: '#f1f5f9',
      },
      fontFamily: {
        sans: [
          'gg sans',
          'Noto Sans',
          'Helvetica Neue',
          'Helvetica',
          'Arial',
          'sans-serif',
        ],
        mono: [
          'Consolas',
          'Andale Mono WT',
          'Andale Mono',
          'Lucida Console',
          'Courier New',
          'monospace',
        ],
      },
    },
  },
  plugins: [],
}
