// La demo del despacho en internet: un solo servicio, con las variables que
// llevaría en Railway y sin volumen. Que se arme sola, que la central y el
// conductor sirvan de punta a punta entrando por la página de enlaces, que se
// rearme si el despliegue borra la base, que la clave no salga por ningún lado,
// y que sin la variable no cambie nada.
const RAIZ = require('path').join(__dirname, '..');
const S = __dirname;
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const { chromium } = require('playwright-core');
const DB = S + '/demo-web-test.db', P = 3199, API = `http://localhost:${P}`;
const CLAVE = 'solo-para-esta-prueba';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fallas = 0;
const ok = (n, c, e) => { if (c !== true) fallas++; console.log((c === true ? '  ok   ' : '  FALLA') + '  ' + n + (e !== undefined && c !== true ? '  → ' + JSON.stringify(e) : '')); };
async function hasta(cond, ms = 40000) { const fin = Date.now() + ms; while (Date.now() < fin) { if (await cond()) return true; await sleep(200); } return false; }
const pedir = (m, r, t, c) => fetch(API + r, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: c ? JSON.stringify(c) : undefined })
  .then(async x => { const s = await x.text(); let b = s; try { b = JSON.parse(s); } catch {} return { s: x.status, b }; });
const entrar = async (user, password = CLAVE) => (await pedir('POST', '/auth/login', null, { user, password })).b;
const borrar = () => { for (const f of ['', '-wal', '-shm']) fs.rmSync(DB + f, { force: true }); };
const flotas = () => { try { return execFileSync('pgrep', ['-f', `flota-despacho.js .*localhost:${P}`]).toString().trim().split('\n').length; } catch { return 0; } };

let srv, bitacora = '';
async function arrancar(mas) {
  // Sólo lo que habría en Railway: nada heredado de esta máquina
  const { PATH, HOME } = process.env;
  srv = spawn('node', [RAIZ + '/server/index.js'], { cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'], env: { PATH, HOME, PORT: String(P), DB_FILE: DB,
    RAILWAY_ENVIRONMENT: 'production', RAILWAY_PUBLIC_DOMAIN: 'demo.example', MODO: 'demo', ...mas } });
  for (const x of [srv.stdout, srv.stderr]) x.on('data', d => { bitacora += d; });
  await hasta(async () => fetch(API + '/ping').then(r => r.ok, () => false), 20000);
}
const apagar = (senal) => new Promise(r => { srv.once('exit', r); srv.kill(senal); });
// Todas las unidades de una central, listas para recibir
async function lista(central, conductor) {
  const c = await entrar(central);
  if (!c.token || !(await entrar(conductor)).token) return false;
  const r = await pedir('POST', '/admin/carreras', c.token, { lat: -15.4958, lng: -70.1322, referencia: 'plaza' });
  if (r.s !== 200 && r.s !== 201) return false;
  const n = (await pedir('GET', `/admin/carreras/${r.b.carrera.id}/cercanos`, c.token)).b.libres;
  await pedir('POST', `/admin/carreras/${r.b.carrera.id}/cancelar`, c.token, {});
  return n >= 8;
}

(async () => {
  borrar();
  // ── sin la variable, nada ──
  await arrancar({ DISPATCH_PASSWORD: 'despacho99' });
  ok('sin DEMO_DESPACHO la raíz sigue siendo la app', /Prototipo\.html/.test((await pedir('GET', '/')).b) && !/DEMO_DESPACHO/.test((await pedir('GET', '/config.js')).b));
  await sleep(1500);
  ok('y no se prende ninguna flota', flotas() === 0);
  await apagar('SIGTERM'); borrar();

  // ── sin la clave lo dice ──
  await arrancar({ DEMO_DESPACHO: '1' });
  ok('sin DEMO_CLAVE la página dice qué falta', /Falta la variable DEMO_CLAVE/.test((await pedir('GET', '/')).b) && flotas() === 0);
  await apagar('SIGTERM'); borrar();

  // ── como en Railway ──
  bitacora = '';
  const t0 = Date.now();
  await arrancar({ DEMO_DESPACHO: '1', DEMO_CLAVE: CLAVE, OPEN_REGISTRATION: '1' });
  ok('el chequeo de salud del despliegue da 200 sin volumen', (await pedir('GET', '/salud')).s === 200);
  // Se espera el aviso de cada flota: preguntar antes con un login que falla
  // bloquea la cuenta, como a cualquiera que insiste
  const avisos = () => bitacora.split('Ctrl+C para parar').length - 1;
  const armada = async (n) => await hasta(() => avisos() >= n) && hasta(async () => await lista('DEMO-TAXI-CENTRAL', 'U-01') && await lista('DEMO-MOTO-CENTRAL', 'M-01'), 15000);
  ok('se arman solas la de taxi y la de mototaxi', await armada(2));
  console.log(`         lista en ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  ok('nadie se da de alta solo, ni toma la cuenta que administra', !(await entrar('INVENTADO')).token && !(await entrar('DESPACHO')).token);
  const pag = (await pedir('GET', '/')).b;
  ok('la página da los cuatro usuarios y no la clave', ['DEMO-TAXI-CENTRAL', 'DEMO-MOTO-CENTRAL', 'U-01', 'M-01'].every(u => pag.includes(u)) && !pag.includes(CLAVE));

  // ── de punta a punta, con el dedo ──
  const nav = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
    .catch(() => chromium.launch());
  const errores = [];
  const abrir = async (ancho, alto) => {
    // Sin permiso de ubicación: la demo no lo necesita
    const p = await (await nav.newContext({ viewport: { width: ancho, height: alto }, locale: 'es-PE', serviceWorkers: 'block' })).newPage();
    p.on('pageerror', e => errores.push(e.message));
    await p.goto(API + '/', { waitUntil: 'domcontentloaded' });
    return p;
  };
  fs.mkdirSync(S + '/shots/demo-web', { recursive: true });
  for (const [i, tipo] of [[0, 'taxi'], [1, 'mototaxi']]) {
    const u = ['U-01', 'M-01'][i];
    const k = await abrir(1366, 768), c = await abrir(390, 800);
    if (!i) { await k.screenshot({ path: S + '/shots/demo-web/entrada-1366.png' }); await c.screenshot({ path: S + '/shots/demo-web/entrada-390.png', fullPage: true }); }
    await k.locator('a.ir:not(.otra)').nth(i).click(); await k.waitForSelector('[name=clave]');
    await c.locator('a.ir.otra:not(.gerencia)').nth(i).click(); await c.waitForSelector('[name=clave]');
    ok(`${tipo}: el usuario ya viene puesto`, await c.inputValue('[name=usuario]') === u);
    for (const p of [k, c]) { await p.fill('[name=clave]', CLAVE); await p.click('form button'); }
    await c.click('#empezar');
    ok(`${tipo}: sin dar la ubicación, el conductor queda LIBRE en Juliaca`, await hasta(async () => /^LIBRE$/.test(await c.innerText('#t-titulo')), 15000), await c.innerText('#turno'));
    const t = (await entrar(['DEMO-TAXI-CENTRAL', 'DEMO-MOTO-CENTRAL'][i])).token;
    const id = (await pedir('POST', '/admin/carreras', t, { lat: -15.4958, lng: -70.1322, referencia: 'plaza' })).b.carrera.id;
    ok(`${tipo}: es la más cercana`, await hasta(async () => (await pedir('GET', `/admin/carreras/${id}/cercanos`, t)).b.unidades[0]?.vehicleId === u, 15000));
    await k.locator(`[data-abre="${id}"]`).click();
    await k.locator(`.mandar[data-manda="${u}"]`).click();
    await c.waitForSelector('#oferta:not([hidden])', { timeout: 10000 });
    await c.focus('#oferta'); await c.keyboard.press('ArrowRight');
    ok(`${tipo}: la toma, y la central lo ve`, await hasta(async () => await c.isVisible('#tomada') && (await pedir('GET', '/admin/carreras', t)).b.carreras.find(x => x.id === id)?.estado === 'tomada', 10000));
    await k.screenshot({ path: S + `/shots/demo-web/${tipo}-central.png` });
    for (let i = 0; i < 3; i++) { await c.waitForTimeout(1400); await c.click('#avanzar'); }
    ok(`${tipo}: y la termina`, await hasta(async () => !(await pedir('GET', '/admin/carreras', t)).b.carreras.some(x => x.id === id), 10000));
    // Las que contestan solas, de verdad contestan
    const otra = (await pedir('POST', '/admin/carreras', t, { lat: -15.4958, lng: -70.1322, referencia: 'plaza' })).b.carrera.id;
    const cerca = (await pedir('GET', `/admin/carreras/${otra}/cercanos`, t)).b.unidades.find(x => x.vehicleId !== u);
    await pedir('POST', `/admin/carreras/${otra}/ofrecer`, t, { vehicleId: cerca.vehicleId, sola: true });
    ok(`${tipo}: las inventadas contestan solas`, await hasta(async () => { const x = (await pedir('GET', '/admin/carreras', t)).b.carreras.find(y => y.id === otra); return !x || x.estado === 'tomada' || x.intentos.length > 0; }, 25000));
    await k.context().close(); await c.context().close();
  }
  ok('sin errores en las pantallas', errores.length === 0, errores);
  await nav.close();

  // ── la flota se cae, y el despliegue borra la base ──
  execFileSync('pkill', ['-9', '-f', `flota-despacho.js --tipo taxi .*localhost:${P}`]);
  ok('una flota caída vuelve sola', await hasta(() => flotas() === 2, 25000));
  await apagar('SIGKILL');
  execFileSync('pkill', ['-9', '-f', `flota-despacho.js .*localhost:${P}`]);   // en Railway muere el contenedor entero
  borrar(); const antes = bitacora; bitacora = '';
  await arrancar({ DEMO_DESPACHO: '1', DEMO_CLAVE: CLAVE });
  ok('con la base borrada se arma otra vez', await armada(2));
  await apagar('SIGTERM');
  ok('al apagar el servidor se apagan las flotas', await hasta(() => flotas() === 0, 5000), flotas());
  bitacora = antes + bitacora; const van = avisos();
  // Con la base de antes y otra clave: la nueva es la que vale
  await arrancar({ DEMO_DESPACHO: '1', DEMO_CLAVE: CLAVE + '-2' });
  ok('cambiar DEMO_CLAVE cambia la clave de todos', await hasta(() => avisos() >= van + 2) && await hasta(async () => !!(await entrar('U-01', CLAVE + '-2')).token && !!(await entrar('DEMO-MOTO-CENTRAL', CLAVE + '-2')).token));
  ok('la clave no sale en los registros', !bitacora.includes(CLAVE), bitacora.split('\n').find(l => l.includes(CLAVE)));
  await apagar('SIGTERM'); await sleep(500); borrar();
  console.log(fallas ? `\n=== ${fallas} FALLA(S) ===` : '\n=== TODO OK ===');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLA', e, bitacora.slice(-1500)); if (srv) srv.kill(); process.exit(1); });
