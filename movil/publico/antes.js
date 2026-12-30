// Antes de pintar: el tema elegido (para que no parpadee) y los ajustes que el resto del código lee como process.env
globalThis.__PILAS_ENV = {};
try {
  var t = localStorage.getItem('tema');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  if (localStorage.getItem('privado') === '1') document.documentElement.dataset.privado = '1';
  globalThis.__PILAS_ENV = JSON.parse(localStorage.getItem('pilas-ajustes') || '{}');
} catch (e) {}
