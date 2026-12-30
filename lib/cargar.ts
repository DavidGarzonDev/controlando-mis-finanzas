import * as db from './datos';
import { generarConsejos } from './consejos';
import { hoyEnColombia, mesClave } from './fechas';
import { retos as cargarRetos } from './retos';

/** Todo lo que muestra Pilas para un mes (lo usan la página web y la app con todo en el celular). */
export async function cargarTodo(mesPedido?: string) {
  const mes = db.mesValido(mesPedido);
  const esActual = mes === mesClave();
  // La foto de hoy del patrimonio se guarda antes de leer la curva, pero sin hacer esperar a lo demás
  const patrimonioAlDia = (esActual ? db.registrarPatrimonio().catch(() => {}) : Promise.resolve()).then(() => db.historialPatrimonio(180));

  // Todo va en una sola tanda: lo que tarda la página es la consulta más lenta, no la suma de todas.
  const [categorias, prestamos, debes, resumen, gastos, ingresos, deudas, fijos, porDia, historial, movCredito, cuentas, metas, transferencias, hormiga, suscripciones, patrimonio, meses, retos, avisos] =
    await Promise.all([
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

  return {
    mes, meses, categorias, prestamos, debes, resumen, gastos, ingresos, deudas, fijos, porDia, historial, movCredito, cuentas,
    metas, transferencias, hormiga, suscripciones, patrimonio, retos, avisos,
    consejos: generarConsejos(resumen, deudas, fijos, { metas, hormiga, suscripciones }),
    hoy: hoyEnColombia(),
  };
}
