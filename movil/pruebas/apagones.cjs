// Mata la app de golpe mientras anota y revisa que abra bien y que no falte nada de lo que ya estaba confirmado:
//   npm run movil && node movil/pruebas/apagones.cjs [veces]
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert/strict');
const APP = path.join(__dirname, '../../android/app/src/main/assets/app');
const TIPOS = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm' };
const VECES = Number(process.argv[2] ?? 12);
const servidor = http.createServer((q, r) => {
  const f = path.join(APP, q.url.replace(/\/$/, '/index.html'));
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': TIPOS[path.extname(f)] ?? 'application/octet-stream' });
  r.end(fs.readFileSync(f));
});
const falso = () => {
  window.__cola = []; window.__leidas = [];
  window.PilasApp = {
    estado: () => '{}', cola: () => JSON.stringify(window.__cola), avisar() {}, fallo(id) { console.error('fallo ' + id); }, lista() {}, hecho() {}, oscuro: () => false, pintar() {},
    leida(id) { window.__leidas.push(id); window.__cola = window.__cola.filter((x) => x.id !== id); },
    guardarRespaldo(j) { window.__respaldo = j; return true; }, leerRespaldo: () => '', infoRespaldo: () => '0', puedeAvisar: () => true, sitioAnterior: () => '',
  };
};
(async () => {
  await new Promise((r) => servidor.listen(0, r));
  const url = `http://localhost:${servidor.address().port}/`;
  const una = async (serie) => {
    const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'pilas-corte-'));
    let confirmadas = 0, enviadas = 0;
    for (let v = 0; v <= VECES / 3; v++) {
      const c = await chromium.launchPersistentContext(perfil, { args: ['--remote-debugging-port=0'] });
      const p = await c.newPage();
      p.on('pageerror', (e) => console.log('error de página', e.message));
      await p.addInitScript(falso);
      await p.addInitScript(() => localStorage.setItem('pilas-lista', '1'));
      await p.goto(url);
      await p.waitForFunction(() => window.PilasLocal);
      if (v === 0) await p.evaluate(async () => { await window.PilasLocal.cola(); });
      // 1. ¿Está todo lo que se había confirmado antes del corte?
      await p.evaluate(async () => { window.__cola = [{ id: 'nada' + Math.random(), texto: 'Nequi: Pagaste $1 en X', app: 'Nequi', paquete: 'com.nequi.MobileApp', cuando: Date.now() }]; await window.PilasLocal.cola(); await window.PilasLocal.copiar(); });
      const r = JSON.parse(await p.evaluate(() => window.__respaldo ?? '{"tablas":{"gastos":[]}}'));
      const hay = r.tablas.gastos.filter((g) => /CORTE/i.test(g.concepto)).length;
      assert.ok(hay >= confirmadas && hay <= enviadas, `serie ${serie}, corte ${v}: hay ${hay}, confirmadas ${confirmadas}, enviadas ${enviadas}`);
      if (v + 1 > VECES / 3) { await c.close(); break; }
      confirmadas = hay; enviadas = hay;
      // 2. Muchas compras seguidas, y se mata el navegador en cualquier momento
      const salida = new Promise((ok) => { p.on('console', (m) => { if (m.text().startsWith('ok ')) confirmadas++; if (m.text().startsWith('va ')) enviadas++; }); p.on('close', ok); });
      p.evaluate(async ([s, corte]) => {
        const orig = window.PilasApp.leida;
        window.PilasApp.leida = (id, estado) => { orig(id); if (estado === 'registrado') console.log('ok ' + id); };
        for (let i = 0; ; i++) {
          const id = `c${s}-${corte}-${i}`;
          console.log('va ' + id);
          window.__cola = [{ id, texto: `Nequi: Pagaste $${2000 + corte * 100 + i} en CORTE ${s}${corte}${i}`, app: 'Nequi', paquete: 'com.nequi.MobileApp', cuando: Date.now() }];
          await window.PilasLocal.cola();
        }
      }, [serie, v]).catch(() => {});
      await new Promise((ok) => setTimeout(ok, 300 + Math.random() * 1700));
      execFileSync('pkill', ['-9', '-f', '--', `--user-data-dir=${perfil}`]);
      await Promise.race([salida, new Promise((ok) => setTimeout(ok, 3000))]);
      await c.close().catch(() => {});
      for (const x of ['SingletonLock', 'SingletonSocket', 'SingletonCookie']) fs.rmSync(path.join(perfil, x), { force: true });
    }
    fs.rmSync(perfil, { recursive: true, force: true });
    return confirmadas;
  };
  const r = await Promise.allSettled([una(1), una(2), una(3)]);
  servidor.close();
  for (const x of r) console.log(x.status === 'fulfilled' ? `✓ serie completa, ${x.value} compras confirmadas y ninguna perdida` : `✗ ${x.reason.message}`);
  process.exit(r.every((x) => x.status === 'fulfilled') ? 0 : 1);
})();
