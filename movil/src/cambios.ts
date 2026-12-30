/** Aviso de "algo cambió en la base": la pantalla se vuelve a leer y se prepara la copia de seguridad. */
const oyentes = new Set<() => void>();
export const alCambiar = (f: () => void) => {
  oyentes.add(f);
  return () => { oyentes.delete(f); };
};
export const avisarCambio = () => { for (const f of oyentes) f(); };
