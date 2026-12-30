// Crea la base de datos vacía (con todas las tablas) que viaja dentro de la app: npm run movil la llama antes de armar.
import { mkdirSync, writeFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { usarBase } from '../lib/db';
import { asegurarEsquema } from '../lib/esquema';
import { comoNeon } from './src/base';
import { crearTablasLocales } from './src/tablas';

async function main() {
  // El diario de cambios en archivos de 1 MB (de fábrica son 16): en el celular se reescribe en cada guardado
  const pg = await PGlite.create({ initDbStartParams: ['--wal-segsize=1'] });
  usarBase(comoNeon(pg));
  await asegurarEsquema();
  await crearTablasLocales();
  await pg.exec('CHECKPOINT');
  const b = await pg.dumpDataDir('gzip');
  mkdirSync('movil/publico', { recursive: true });
  writeFileSync('movil/publico/base.bin', Buffer.from(await b.arrayBuffer()));
  console.log(`base inicial: ${(b.size / 1e6).toFixed(1)} MB`);
  await pg.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
