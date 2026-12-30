import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * Pilas con todo en el celular: las mismas pantallas y la misma lógica de la carpeta principal,
 * con la base de datos adentro. Lo que era del servidor (sesiones, Telegram, Vercel) se cambia por
 * las piezas de src/ y de reemplazos/. El resultado va dentro del APK (android/app/src/main/assets/app).
 */
const raiz = fileURLToPath(new URL('..', import.meta.url));
const aqui = (f: string) => fileURLToPath(new URL(f, import.meta.url));

/** import de lib/<x> escrito como './x', '../lib/x' o '@/lib/x'. */
const deLib = (nombre: string) => new RegExp(`^(\\.|\\.\\./lib|@/lib)/${nombre}$`);

export default defineConfig({
  root: aqui('.'),
  base: '/',
  publicDir: aqui('./publico'),
  plugins: [react()],
  define: { 'process.env': 'globalThis.__PILAS_ENV' },
  resolve: {
    alias: [
      { find: deLib('esquema'), replacement: aqui('./src/motor.ts') },
      { find: deLib('guardia'), replacement: aqui('./reemplazos/guardia.ts') },
      { find: deLib('lugar'), replacement: aqui('./src/lugar.ts') },
      { find: deLib('(acceso|llaves|push|dueno|sesion)'), replacement: aqui('./reemplazos/servidor.ts') },
      { find: /^\.\/ia\/(claude|openai)$/, replacement: aqui('./reemplazos/ia.ts') },
      { find: '@/app/entrar/acciones', replacement: aqui('./reemplazos/servidor.ts') },
      { find: './Conexiones', replacement: aqui('./reemplazos/nada.tsx') },
      { find: './Sincronizar', replacement: aqui('./reemplazos/nada.tsx') },
      { find: './Extras', replacement: aqui('./src/Extras.tsx') },
      { find: 'next/navigation', replacement: aqui('./reemplazos/navegacion.ts') },
      { find: 'next/cache', replacement: aqui('./reemplazos/navegacion.ts') },
      { find: 'next/headers', replacement: aqui('./reemplazos/servidor.ts') },
      { find: 'next/og', replacement: aqui('./reemplazos/servidor.ts') },
      { find: 'next/dynamic', replacement: aqui('./reemplazos/dynamic.tsx') },
      { find: '@neondatabase/serverless', replacement: aqui('./reemplazos/servidor.ts') },
      { find: /^@\//, replacement: raiz },
    ],
  },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  build: {
    outDir: aqui('../android/app/src/main/assets/app'),
    emptyOutDir: true,
    target: 'chrome111',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 2000,
  },
  server: { fs: { allow: [raiz] } },
});
