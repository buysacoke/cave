import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Served by GitHub Pages at https://buysacoke.com/cave/
export default defineConfig({
  base: '/cave/',
  plugins: [react(), tailwindcss()],
})
