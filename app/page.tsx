import App from '@/components/App';
import * as db from '@/lib/datos';
import { generarConsejos } from '@/lib/consejos';
import { asegurarEsquema } from '@/lib/esquema';
import { exigirSesionPagina } from '@/lib/guardia';
import { hoyEnColombia, mesClave } from '@/lib/fechas';
import { retos as cargarRetos } from '@/lib/retos';

export const dynamic = 'force-dynamic';

export default async function Page({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  await asegurarEsquema();
  const mes = db.mesValido((await searchParams).mes);
  const esActual = mes === mesClave();
  // La foto de hoy del patrimonio se guarda antes de leer la curva, pero sin hacer esperar a lo demás
  const patrimonioAlDia = (esActual ? db.registrarPatrimonio().catch(() => {}) : Promise.resolve()).then(() => db.historialPatrimonio(180));

  // Todo va en una sola tanda: lo que tarda la página es la consulta más lenta, no la suma de todas.
  // La sesión se revisa a la vez; si no hay, se redirige sin mostrar nada (el middleware ya frenó a quien no trae cookie firmada).
  const [, categoriasPropias, prestamos, debes, resumen, gastos, ingresos, deudas, fijos, porDia, historial, movCredito, cuentas, metas, transferencias, hormiga, suscripciones, patrimonio, meses, retos, avisos] =
    await Promise.all([
      exigirSesionPagina(),
      db.categoriasPropias(),
      db.prestamos(),
      db.deudasPersonas(),
      db.resumen(mes),
      db.gastosDelMes(mes),
      db.ingresosDelMes(mes),
      db.deudas(mes),
      db.fijos(mes),
      db.gastosPorDia(mes),
      db.historial(6, mes),
      db.movimientosCredito(),
      db.cuentas(),
      db.metas(mes),
      db.transferenciasDelMes(mes),
      db.gastosHormiga(mes),
      db.suscripciones(),
      patrimonioAlDia,
      db.mesesConDatos(),
      cargarRetos(),
      esActual ? db.avisosDudosos() : [],
    ]);

  return (
    <App
      mes={mes}
      meses={meses}
      categorias={categoriasPropias}
      prestamos={prestamos}
      debes={debes}
      resumen={resumen}
      gastos={gastos}
      ingresos={ingresos}
      deudas={deudas}
      fijos={fijos}
      porDia={porDia}
      historial={historial}
      movCredito={movCredito}
      cuentas={cuentas}
      metas={metas}
      transferencias={transferencias}
      hormiga={hormiga}
      suscripciones={suscripciones}
      patrimonio={patrimonio}
      retos={retos}
      avisos={avisos}
      consejos={generarConsejos(resumen, deudas, fijos, { metas, hormiga, suscripciones })}
      hoy={hoyEnColombia()}
    />
  );
}
