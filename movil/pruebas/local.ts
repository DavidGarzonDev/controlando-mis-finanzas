// Corre una batería de pruebas del servidor contra la base del celular (en memoria):
//   npx tsx movil/pruebas/local.ts casos-duplicados     (o casos-avisos, o respaldo)
import { PGlite } from '@electric-sql/pglite';
import { usarBase } from '../../lib/db';
import { comoNeon } from '../src/base';

async function main() {
  process.env.NEON_LOCAL_ENDPOINT = 'http://localhost/en-memoria';
  process.env.AUTH_SECRET = 'solo-para-la-prueba-local';
  usarBase(comoNeon(await PGlite.create()));
  await import(process.argv[2] === 'respaldo' ? './respaldo.ts' : `../../scripts/${process.argv[2]}.ts`);
}
main();
