// Antes de pintar: el tema elegido (para que no parpadee) y los ajustes que el resto del código lee como process.env
globalThis.__PILAS_ENV = {};
/** Pone el tema elegido o, en Automático, el del celular (la página de una app no siempre se entera sola). */
globalThis.__pilasTema = function () {
  var t = localStorage.getItem('tema');
  if (t !== 'light' && t !== 'dark') t = window.PilasApp && PilasApp.oscuro ? (PilasApp.oscuro() ? 'dark' : 'light') : '';
  if (t) document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  // La barra de arriba toma el color cuando la página termina de cambiar
  if (window.PilasApp && PilasApp.pintar) setTimeout(function () { PilasApp.pintar(); }, 400);
};
try { __pilasTema(); } catch (e) {}
try {
  if (localStorage.getItem('privado') === '1') document.documentElement.dataset.privado = '1';
  globalThis.__PILAS_ENV = JSON.parse(localStorage.getItem('pilas-ajustes') || '{}');
} catch (e) {}
