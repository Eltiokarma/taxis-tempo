// El modo despacho en un turno lleno: 25 unidades por HTTP y WebSocket y dos
// operadoras mandando a la vez. Y lo que hace falta para un turno de verdad:
// que la carrera pase sola, frenarla, dársela a otro, el resumen del dueño, y
// que cada conductor reciba sólo lo suyo.
const RAIZ = require('path').join(__dirname, '..');
const S = __dirname;
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const WebSocket = require(RAIZ + '/server/node_modules/ws');
const Database = require(RAIZ + '/server/node_modules/better-sqlite3');
const DB = S + '/carreras-turno-test.db', P = 3198, API = `http://localhost:${P}`, CLAVE = 'clave-de-prueba';
const ENV = { ...process.env, PORT: String(P), DB_FILE: DB, DISPATCH_PASSWORD: 'despacho99', MODO: 'demo', STATE_INTERVAL_MS: '300', SIN_SENAL_MS: '20000' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fallas = 0;
const ok = (n, c, e) => { if (c !== true) fallas++; console.log((c === true ? '  ok   ' : '  FALLA') + '  ' + n + (e !== undefined && c !== true ? '  → ' + JSON.stringify(e) : '')); };
async function hasta(cond, ms = 5000) { const fin = Date.now() + ms; while (Date.now() < fin) { if (await cond()) return true; await sleep(50); } return false; }
const pedir = (m, r, t, c) => fetch(API + r, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: c ? JSON.stringify(c) : undefined })
  .then(async x => { const s = await x.text(); let b = s; try { b = JSON.parse(s); } catch {} return { s: x.status, b }; });
const login = async (user) => (await pedir('POST', '/auth/login', null, { user, password: CLAVE })).b.token;
const consola = (...a) => execFileSync('node', [RAIZ + '/server/empresa.js', ...a], { env: ENV, stdio: ['ignore', 'pipe', 'pipe'] });
async function pantalla(token) {
  const ws = new WebSocket(API.replace('http', 'ws')), m = [];
  await new Promise(r => ws.on('open', r));
  ws.on('message', d => { const x = JSON.parse(d); m.push(x); if (ws.alLlegar) ws.alLlegar(x); });
  ws.send(JSON.stringify({ type: 'identify', token }));
  await hasta(() => m.some(x => x.type === 'state'));
  return { ws, m, de: t => m.filter(x => x.type === t) };
}

(async () => {
  for (const f of ['', '-wal', '-shm']) fs.rmSync(DB + f, { force: true });
  const srv = spawn('node', [RAIZ + '/server/index.js'], { env: ENV, stdio: ['ignore', 'ignore', 'pipe'] });
  srv.stderr.on('data', d => { if (/Error|at /.test(d)) process.stderr.write('[srv] ' + d); });
  for (let i = 0; i < 80; i++) { await sleep(150); try { await fetch(API + '/ping'); break; } catch {} }
  consola('alta', 'TT', 'Turno', '--ruta', 'TT-F', '--despacho', 'OP1', '--clave', CLAVE, '--tipo', 'taxi');
  consola('despacho', 'TT', 'OP2', CLAVE); consola('gerencia', 'TT', 'TT-G', CLAVE);
  const g = await login('TT-G'), op1 = await login('OP1'), op2 = await login('OP2');
  const CLI = { lat: -15.4950, lng: -70.1330 }, u = [];
  for (let i = 1; i <= 25; i++) {
    const v = 'X-' + String(i).padStart(2, '0');
    await pedir('POST', '/admin/vehicles', g, { vehicleId: v });
    await pedir('POST', '/admin/users', g, { unitId: v, name: 'Conductor ' + i, password: CLAVE, vehicleId: v });
    u.push({ v, i, t: await login(v) });
  }
  const gps = (x) => pedir('POST', '/gps', x.t, { posiciones: [{ lat: CLI.lat + x.i * 100 / 111320, lng: CLI.lng, speed: 10, timestamp: Date.now() }], presencia: 'ruta' });
  await Promise.all(u.map(async x => { x.p = await pantalla(x.t); await pedir('POST', '/presencia', x.t, { estado: 'ruta' }); await gps(x); }));
  const c1 = await pantalla(op1), c2 = await pantalla(op2);
  await sleep(500);
  const crear = (t = op1) => pedir('POST', '/admin/carreras', t, { ...CLI, referencia: 'mercado' }).then(r => r.b.carrera.id);
  const mandar = (id, v, sola, t = op1) => pedir('POST', `/admin/carreras/${id}/ofrecer`, t, { vehicleId: v, sola });
  const oferta = async (x) => (await pedir('GET', '/mi-carrera', x.t)).b.oferta;
  const contesta = async (x, toma) => pedir('POST', '/mi-carrera/responder', x.t, { ofertaId: (await oferta(x)).ofertaId, toma });
  const laDe = async (id) => (await pedir('GET', '/admin/carreras', op1)).b.carreras.find(c => c.id === id);

  // ── cada uno lo suyo ──
  const st = u[0].p.de('state').at(-1);
  ok('el conductor recibe sólo su unidad, nunca la flota', u[0].p.de('state').every(s => s.units.every(x => x.unitId === 'X-01')) && st.units.length === 1 && !JSON.stringify(st).includes('X-02'), st.units.map(x => x.unitId));
  ok('la central, las 25', c1.de('state').at(-1).units.length === 25, c1.de('state').at(-1).units.length);

  // ── pasa sola ──
  let id = await crear();
  await mandar(id, 'X-01', true);
  await contesta(u[0], false);
  let c = await laDe(id);
  ok('la dejan: pasa sola a la siguiente más cercana', c.oferta?.vehicleId === 'X-02' && c.sola === true, c);
  await contesta(u[1], false);
  let r = await pedir('POST', `/admin/carreras/${id}/sola`, op2, { sola: false });
  ok('la otra operadora la puede frenar mientras suena', r.s === 200 && r.b.carrera.sola === false && r.b.carrera.oferta.vehicleId === 'X-03', r);
  await contesta(u[2], false);
  c = await laDe(id);
  ok('frenada: vuelve a la central y no sigue', c.estado === 'pendiente' && c.intentos.length === 3, c);
  ok('cada cambio sube el número de la carrera', (() => { const v = c1.de('carrera_cambio').filter(x => x.carrera.id === id).map(x => x.carrera.rev); return v.every((n, i) => !i || n > v[i - 1]); })());
  await mandar(id, 'X-04', true); await contesta(u[3], false);
  await contesta(u[4], false);
  c = await laDe(id);
  ok('a las cinco se detiene sola y decide la operadora', c.estado === 'pendiente' && c.intentos.length === 5 && !c.sola, c);

  // ── dársela a otro ──
  await mandar(id, 'X-06', false); await contesta(u[5], true);
  r = await pedir('POST', `/admin/carreras/${id}/reasignar`, op1, {});
  ok('reasignar una tomada: vuelve a la lista', r.s === 200 && r.b.carrera.estado === 'pendiente' && r.b.carrera.vehicleId === null, r);
  ok('al que la tenía se le avisa y queda libre', await hasta(() => u[5].p.de('carrera_retirada').some(m => m.motivo === 'reasignada')) && (await pedir('GET', '/mi-carrera', u[5].t)).b.libre === true);
  ok('y ya no la puede terminar', (await pedir('POST', '/mi-carrera/terminar', u[5].t, { carreraId: id })).s === 404);
  ok('reasignar dos veces: 409', (await pedir('POST', `/admin/carreras/${id}/reasignar`, op2, {})).s === 409);
  await mandar(id, 'X-07', false); await contesta(u[6], true);
  await pedir('POST', '/mi-carrera/terminar', u[6].t, { carreraId: id });

  // ── las dos operadoras, treinta carreras, y contestan todas ──
  const pares = [], dobles = [];
  for (const x of u) x.p.ws.alLlegar = (m) => {
    if (m.type !== 'carrera_oferta') return;
    if (x.sonando) dobles.push(x.v);
    x.sonando = m.ofertaId;
    setTimeout(async () => {
      const toma = (m.ofertaId * 7 + x.i) % 4 !== 0;
      x.sonando = null;
      const z = await pedir('POST', '/mi-carrera/responder', x.t, { ofertaId: m.ofertaId, toma });
      if (z.s === 200 && toma) { pares.push([m.carreraId, x.v]); setTimeout(() => pedir('POST', '/mi-carrera/terminar', x.t, { carreraId: m.carreraId }), 150); }
    }, 40 + (m.ofertaId * 37) % 160);
  };
  const lote = async (t, n) => {
    for (let k = 0; k < n; k++) {
      const mia = await crear(t);
      for (let vez = 0; vez < 60; vez++) {
        const e = (await pedir('GET', '/admin/carreras', t)).b.carreras.find(q => q.id === mia);
        if (!e || e.estado === 'tomada') break;
        if (e.estado === 'pendiente') { const cerca = (await pedir('GET', `/admin/carreras/${mia}/cercanos`, t)).b.unidades[0]; if (cerca) await mandar(mia, cerca.vehicleId, true, t); }
        await sleep(60);
      }
    }
  };
  const t0 = Date.now();
  await Promise.all([lote(op1, 15), lote(op2, 15)]);
  await hasta(async () => (await pedir('GET', '/admin/carreras', op1)).b.carreras.length === 0);
  console.log(`         treinta carreras en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  ok('las treinta terminan, cada una con un solo conductor', pares.length === 30 && new Set(pares.map(p => p[0])).size === 30, pares.length);
  ok('a ninguna unidad le sonaron dos a la vez', dobles.length === 0, dobles);
  ok('las dos centrales quedan iguales', JSON.stringify((await pedir('GET', '/admin/carreras', op1)).b) === JSON.stringify((await pedir('GET', '/admin/carreras', op2)).b));

  // ── el resumen ──
  r = await pedir('GET', '/admin/carreras/dia', g);
  const db = new Database(DB, { readonly: true });
  const cuantas = db.prepare("SELECT COUNT(*) n FROM carreras WHERE estado = 'terminada'").get().n;
  db.close();
  ok('el dueño ve el día completo', r.b.total === 31 && r.b.terminadas === cuantas && r.b.unidades.reduce((s, x) => s + x.terminadas, 0) === cuantas, { ...r.b, carreras: undefined });
  const una = r.b.carreras.find(x => x.id === id);
  ok('con quién la hizo y cuánto tardó en ser tomada', una.vehicleId === 'X-07' && una.conductor === 'Conductor 7' && una.tomadaEnSeg >= 0 && una.ofertas === 7, una);
  const csv = await pedir('GET', '/admin/carreras/dia.csv', g);
  ok('la hoja para Excel trae una fila por carrera', csv.s === 200 && csv.b.trim().split('\r\n').length === 32 && csv.b.includes('Segundos hasta que la tomaron'), String(csv.b).slice(0, 200));
  ok('un día sin carreras da cero, y uno mal escrito 400', (await pedir('GET', '/admin/carreras/dia?dia=2020-01-01', g)).b.total === 0 && (await pedir('GET', '/admin/carreras/dia?dia=2020-02-31', g)).s === 400);
  ok('un conductor no lo ve', (await pedir('GET', '/admin/carreras/dia', u[0].t)).s === 403);

  srv.kill(); await new Promise(r => srv.once('exit', r));
  for (const f of ['', '-wal', '-shm']) fs.rmSync(DB + f, { force: true });
  console.log(fallas ? `\n=== ${fallas} FALLA(S) ===` : '\n=== TODO OK ===');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLA', e); process.exit(1); });
