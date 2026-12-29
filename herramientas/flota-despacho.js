// Una central de taxis (o mototaxis) falsa, con doce unidades que contestan solas.
//
//   node herramientas/flota-despacho.js
//   node herramientas/flota-despacho.js --tipo mototaxi --telefono U-01
//
// Hermana de `flota.js`, y con su misma decisión: entra por la puerta. Da de
// alta una empresa inventada, sus unidades y sus cuentas, hace login de verdad,
// manda posiciones por `POST /gps` y contesta las carreras por los mismos
// endpoints que usa conductor.html. Para el servidor son doce taxis.
//
//   --tipo      taxi (de fábrica) o mototaxi
//   --telefono  U-01: esa unidad la manejas tú desde conductor.html
//   --clave     la clave de las cuentas; sin esto se inventa una y se muestra
//               (con la variable DEMO_CLAVE se usa ésa y no se muestra)
//   --unidades  cuántas (12)
//   --servidor  http://localhost:3001
//
// SÓLO contra este mismo equipo: crea cuentas y ensucia la base. No hay opción
// para saltárselo. La empresa se da de alta con `server/empresa.js`, que abre
// la base del servidor: si lo arrancaste con otra DB_FILE, ponla acá también.
//
// Las unidades andan por una cuadrícula, no por las calles del mapa: alcanza
// para mirar distancias y tiempos, no para mirar recorridos.
'use strict';

const path = require('path');
const { randomInt } = require('crypto');
const { execFileSync } = require('child_process');
const { MODALIDADES } = require('../server/modalidades');

const args = process.argv.slice(2);
const opcion = (nombre, porDefecto) => {
  const i = args.indexOf('--' + nombre);
  return i >= 0 && args[i + 1] ? args[i + 1] : porDefecto;
};
const salir = (t) => { console.error('\n' + t + '\n'); process.exit(1); };

// Lo único propio de cada demo: cómo se llama y con qué letra van sus unidades
// (los códigos no se repiten en un servidor, y pueden correr las dos juntas)
const DEMOS = {
  taxi: { empresa: 'DEMO-TAXI', nombre: 'Taxis de demostración', letra: 'U', kmh: 32 },
  mototaxi: { empresa: 'DEMO-MOTO', nombre: 'Mototaxis de demostración', letra: 'M', kmh: 22 },
};
const TIPO = opcion('tipo', 'taxi').toLowerCase();
const demo = Object.hasOwn(DEMOS, TIPO) ? DEMOS[TIPO] : salir('--tipo es taxi o mototaxi.');
const m = MODALIDADES[TIPO];
const API = opcion('servidor', 'http://localhost:3001').replace(/\/+$/, '');
let destino;
try { destino = new URL(API); } catch { salir('Esa dirección de servidor no se entiende: ' + API); }
if (!['localhost', '127.0.0.1', '[::1]'].includes(destino.hostname)) {
  salir(`${destino.hostname} no es este equipo. Esta herramienta crea cuentas de mentira y sólo corre contra localhost.`);
}
const CUANTAS = Math.max(1, Math.min(40, Number(opcion('unidades', 12)) || 12));
const DE_ENTORNO = process.env.DEMO_CLAVE || '';
const CLAVE = opcion('clave', DE_ENTORNO || `demo-${randomInt(1000, 10000)}-${randomInt(1000, 10000)}`);
if (CLAVE.length < 8) salir('La clave lleva 8 letras o más.');
const codigo = (n) => `${demo.letra}-${String(n).padStart(2, '0')}`;
const pedida = opcion('telefono', '');
const TELEFONO = pedida ? codigo(Number((pedida.match(/\d+/) || [])[0])) : null;
const CENTRAL = demo.empresa + '-CENTRAL', GERENTE = demo.empresa + '-GERENTE';

const NOMBRES = ['Rufino Quispe', 'Elmer Ccama', 'Ana Colque', 'Wilber Mamani', 'Yeny Apaza', 'Justo Huanca', 'Nilda Cutipa',
  'Fredy Choquehuanca', 'Rosa Ticona', 'Edwin Larico', 'Marleny Condori', 'Saturnino Pari', 'Gladys Chambi', 'Lucio Vilca'];

const dormir = (ms) => new Promise(r => setTimeout(r, ms));
async function pedir(metodo, ruta, token, cuerpo) {
  const r = await fetch(API + ruta, { method: metodo,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  return { ok: r.ok, status: r.status, cuerpo: await r.json().catch(() => null) };
}
const entrar = async (user) => {
  const r = await pedir('POST', '/auth/login', null, { user, password: CLAVE });
  return r.ok ? r.cuerpo : null;
};
function consola(...a) {
  try { return execFileSync(process.execPath, [path.join(__dirname, '..', 'server', 'empresa.js'), ...a], { stdio: ['ignore', 'pipe', 'pipe'] }).toString(); }
  catch (e) { throw new Error(String(e.stderr || '').trim() || `empresa.js ${a[0]} falló`); }   // `e.message` trae la clave
}
const diario = (t) => console.log(`  ${new Date().toLocaleTimeString('es-PE', { hour12: false })}  ${t}`);

// ─── POR DÓNDE ANDAN ─────────────────────────────────────────
// En metros desde el centro de Juliaca, siempre por una de las dos direcciones
// de la cuadrícula: derecho hasta la esquina, y ahí se dobla.
const CENTRO = { lat: -15.4950, lng: -70.1330 };
const M_LAT = 111320, M_LNG = 111320 * Math.cos(CENTRO.lat * Math.PI / 180);
const aMetros = (p) => ({ x: (p.lng - CENTRO.lng) * M_LNG, y: (p.lat - CENTRO.lat) * M_LAT });
const aGrados = (p) => ({ lat: CENTRO.lat + p.y / M_LAT, lng: CENTRO.lng + p.x / M_LNG });
const CUADRA = 100, ALCANCE = 13;   // hasta 1.3 km del centro
const esquina = () => ({ x: randomInt(-ALCANCE, ALCANCE + 1) * CUADRA, y: randomInt(-ALCANCE, ALCANCE + 1) * CUADRA });
// Avanza `d` metros hacia `meta`, primero por un eje y después por el otro
function avanzar(p, meta, d) {
  for (const eje of ['x', 'y']) {
    const falta = meta[eje] - p[eje], paso = Math.min(Math.abs(falta), d);
    p[eje] += Math.sign(falta) * paso; d -= paso;
  }
  return Math.abs(meta.x - p.x) + Math.abs(meta.y - p.y) < 1;
}

// ─── CADA UNIDAD ─────────────────────────────────────────────
class Unidad {
  constructor(i) {
    this.i = i; this.id = codigo(i + 1); this.nombre = NOMBRES[i % NOMBRES.length];
    this.p = esquina(); this.meta = esquina(); this.carrera = null; this.fase = null; this.vista = null;
  }
  api(metodo, ruta, cuerpo) { return pedir(metodo, ruta, this.token, cuerpo); }
  async empezar() {
    await this.api('POST', '/presencia', { estado: 'ruta' });
    await this.api('POST', '/disponible', { libre: true });
    this.escuchar();
    // Para que en el mapa se vean los cuatro estados desde el comienzo
    if (this.i === CUANTAS - 1 && CUANTAS > 4) this.muda = true;
    if (this.i === CUANTAS - 2 && CUANTAS > 4) await this.api('POST', '/presencia', { estado: 'ausente', motivo: 'manual' });
    if (this.i === CUANTAS - 3 && CUANTAS > 4) await this.api('POST', '/disponible', { libre: false });
  }
  escuchar() {
    const ws = this.ws = new WebSocket(API.replace(/^http/, 'ws'));
    ws.onopen = () => { ws.send(JSON.stringify({ type: 'identify', token: this.token })); this.ponerseAlDia(); };
    ws.onmessage = (e) => {
      const d = JSON.parse(e.data);
      if (d.type === 'carrera_oferta') this.contestar(d);
      // La central le habló a él: contesta, como contestaría un conductor
      if ((d.type === 'chat' || d.type === 'voice') && d.toVehicleId === this.id && (d.senderRole === 'dispatch' || d.senderRole === 'manager')) {
        setTimeout(() => this.decir(alAzar(CONTESTA)), 2500 + Math.random() * 3000);
      }
      if (d.type === 'carrera_retirada' && this.carrera && this.carrera.carreraId === d.carreraId) {
        diario(`${this.id}: la central canceló su carrera`); this.carrera = null;
      }
    };
    ws.onclose = () => { if (!terminando) setTimeout(() => this.escuchar(), 3000); };
    ws.onerror = () => {};
  }
  decir(texto) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ type: 'chat', text: texto, privado: true, timestamp: Date.now() })); }
  async ponerseAlDia() {
    const r = await this.api('GET', '/mi-carrera').catch(() => null);
    if (!r || !r.ok) return;
    if (r.cuerpo.oferta) this.contestar(r.cuerpo.oferta);
    if (r.cuerpo.carrera && !this.carrera) this.irPor(r.cuerpo.carrera);
  }
  async contestar(o) {
    if (this.vista === o.ofertaId) return;
    this.vista = o.ofertaId;
    try {
      await dormir(400);
      await this.api('POST', '/mi-carrera/recibida', { ofertaId: o.ofertaId });
      const dado = Math.random();
      if (dado > .9) { diario(`${this.id}: le suena una carrera y no contesta`); return; }
      await dormir(2500 + Math.random() * 4500);
      const toma = dado < .75;
      const r = await this.api('POST', '/mi-carrera/responder', { ofertaId: o.ofertaId, toma });
      if (!r.ok) { diario(`${this.id}: ${r.cuerpo && r.cuerpo.error}`); return; }
      diario(`${this.id}: ${toma ? 'la toma' : 'la deja'}`);
      if (r.cuerpo.tomada) this.irPor(r.cuerpo.carrera);
    } catch (e) { diario(`${this.id}: no pudo contestar (${e.message})`); }
  }
  irPor(c) { this.carrera = c; this.fase = c.abordoEn ? 'lleva' : 'va'; this.meta = c.abordoEn ? esquina() : aMetros(c); }
  // Los mismos pasos que toca el conductor en su pantalla
  async paso(paso) { await this.api('POST', '/mi-carrera/paso', { carreraId: this.carrera.carreraId, paso }); }
  async tic(seg) {
    const quieta = this.i === CUANTAS - 2 && CUANTAS > 4;
    const kmh = Math.round(demo.kmh * (.65 + Math.random() * .7));   // nadie maneja a velocidad fija
    if (this.espera > Date.now()) { /* espera al cliente */ }
    else if (this.carrera && this.fase === 'espera') {
      if (Math.random() < .08) return this.cerrar(true);
      await this.paso('abordo'); this.fase = 'lleva'; this.meta = esquina();
    }
    else if (!quieta && avanzar(this.p, this.meta, kmh / 3.6 * seg)) {
      if (!this.carrera) this.meta = esquina();
      else if (this.fase === 'va') { await this.paso('llegue'); this.fase = 'espera'; this.espera = Date.now() + 9000 + Math.random() * 12_000; }
      else return this.cerrar(false);
    }
    if (Math.random() < .0008) this.decir(alAzar(COMENTA));
    // La muda manda una sola posición y se calla: es la «sin señal» del mapa
    if (this.muda && this.mandada) return;
    this.mandada = true;
    const r = await this.api('POST', '/gps', {
      posiciones: [{ ...aGrados(this.p), speed: this.espera > Date.now() || quieta ? 0 : kmh, timestamp: Date.now() }],
      presencia: quieta ? 'ausente' : 'ruta',
    });
    if (!r.ok) throw new Error('GPS ' + r.status);
  }
  async cerrar(sinCliente) {
    const c = this.carrera; this.carrera = null; this.fase = null; this.meta = esquina();
    await this.api('POST', '/mi-carrera/terminar', { carreraId: c.carreraId, sinCliente });
    diario(`${this.id}: ${sinCliente ? 'el cliente no apareció' : 'terminó'}`);
  }
}

// ─── LO QUE YA PASÓ Y LO QUE SIGUE PASANDO ───────────────────
// Una central vacía no se entiende. Al entrar ya hay lugares guardados, una
// mañana de carreras, mensajes, y otra operadora mandando de a poco.
const alAzar = (x) => x[randomInt(0, x.length)];
const CONTESTA = ['Entendido', 'Copiado, central', 'Ya voy saliendo', 'Listo'];
const COMENTA = ['Hay tráfico por la plaza', 'Calle cerrada, doy la vuelta', 'Estoy cargando combustible, ya vuelvo'];
const LUGARES = [['Hospital', 420, -610], ['Mercado', -380, 240], ['Plaza de Armas', 60, 40], ['Terminal', -900, 700], ['Universidad', 1100, 520]];
const REFERENCIAS = ['Portón verde', 'Frente al colegio', 'Puerta principal', 'Esquina de la farmacia', 'Al costado del grifo', 'Casa de dos pisos, reja negra', 'Paradero de la avenida'];
const enElMapa = ([, x, y]) => aGrados({ x, y });
const dondeSea = () => { const l = Math.random() < .5 && alAzar(LUGARES); return l ? { ...enElMapa(l), referencia: l[0] } : { ...aGrados(esquina()), referencia: alAzar(REFERENCIAS) }; };

async function sembrar(g, solas) {
  for (const l of LUGARES) await pedir('POST', '/admin/lugares', g, { nombre: l[0], ...enElMapa(l) });
  const ya = await pedir('GET', '/admin/carreras/dia', g);
  if (!ya.ok || ya.cuerpo.total || solas.length < 6) return;   // sólo la primera vez
  // Se hacen de verdad, por los mismos endpoints, y después se les corre la hora
  const quienes = solas.slice(0, solas.length - 3), hechas = [];
  for (const u of quienes) await u.api('POST', '/gps', { posiciones: [{ ...aGrados(u.p), speed: 0, timestamp: Date.now() }], presencia: 'ruta' });
  for (let i = 0; i < 18; i++) {
    const u = quienes[(i * 5) % quienes.length];
    const c = await pedir('POST', '/admin/carreras', g, dondeSea());
    if (!c.ok) break;
    const id = c.cuerpo.carrera.id, o = await pedir('POST', `/admin/carreras/${id}/ofrecer`, g, { vehicleId: u.id });
    if (!o.ok) { await pedir('POST', `/admin/carreras/${id}/cancelar`, g, {}); continue; }
    const ofertaId = o.cuerpo.carrera.oferta.ofertaId;
    if (i % 9 === 4) { await u.api('POST', '/mi-carrera/responder', { ofertaId, toma: false }); await pedir('POST', `/admin/carreras/${id}/cancelar`, g, {}); hechas.push(id); continue; }
    await u.api('POST', '/mi-carrera/responder', { ofertaId, toma: true });
    await u.api('POST', '/mi-carrera/paso', { carreraId: id, paso: 'llegue' });
    if (i % 9 !== 7) await u.api('POST', '/mi-carrera/paso', { carreraId: id, paso: 'abordo' });
    await u.api('POST', '/mi-carrera/terminar', { carreraId: id, sinCliente: i % 9 === 7 });
    hechas.push(id);
  }
  // La hora de lo inventado, en la base de la demo (la misma que abre empresa.js)
  const Database = require('../server/node_modules/better-sqlite3');
  const db = new Database(process.env.DB_FILE || path.join(__dirname, '..', 'server', 'r14.db'));
  try {
    const medianoche = new Date().setHours(0, 0, 0, 0), desde = Math.max(medianoche, Date.now() - 6 * 3600_000), hueco = (Date.now() - 25 * 60_000 - desde) / hechas.length;
    if (hueco > 0) hechas.forEach((id, i) => {
      const t = Math.round(desde + hueco * (i + Math.random() * .6)), toma = t + randomInt(8, 60) * 1000, llega = toma + randomInt(2, 6) * 60_000, sube = llega + randomInt(20, 150) * 1000, fin = sube + randomInt(5, 14) * 60_000;
      db.prepare(`UPDATE carreras SET creadaEn = ?, tomadaEn = CASE WHEN tomadaEn IS NULL THEN NULL ELSE ? END, llegoEn = CASE WHEN llegoEn IS NULL THEN NULL ELSE ? END,
        abordoEn = CASE WHEN abordoEn IS NULL THEN NULL ELSE ? END, cerradaEn = ? WHERE id = ? AND cerradaEn IS NOT NULL`).run(t, toma, llega, sube, fin, id);
      db.prepare('UPDATE carrera_ofertas SET ofrecidaEn = ?, venceEn = ?, respondidaEn = ? WHERE carreraId = ?').run(t + 4000, t + 24_000, toma, id);
    });
    // Y los seis días de antes, copiando las de hoy a otra hora: la gerencia
    // necesita una semana para que sus números digan algo
    const copia = db.prepare(`INSERT INTO carreras (companyId, routeId, creadaPor, creadaEn, lat, lng, referencia, estado, vehicleId, conductorId, tomadaEn, llegoEn, abordoEn, cerradaEn, sinCliente)
      SELECT companyId, routeId, creadaPor, @t, lat, lng, referencia, estado, CASE WHEN tomadaEn IS NULL THEN vehicleId ELSE @unidad END, CASE WHEN tomadaEn IS NULL THEN conductorId ELSE @quien END, @t + (tomadaEn - creadaEn), @t + (llegoEn - creadaEn), @t + (abordoEn - creadaEn), @t + (cerradaEn - creadaEn), sinCliente
      FROM carreras WHERE id = @id AND cerradaEn IS NOT NULL`);
    const HORAS = [6, 7, 7, 8, 8, 9, 11, 12, 13, 13, 14, 16, 17, 18, 18, 19, 19, 20, 21, 22];
    // y cada conductor, sus turnos: así su propia semana también dice algo
    const choferes = db.prepare(`SELECT u.unitId, u.vehicleId, u.routeId FROM users u JOIN carreras c ON c.companyId = u.companyId WHERE c.id = ? AND u.role = 'driver' AND u.vehicleId IS NOT NULL`).all(hechas[0]);
    const turno = db.prepare(`INSERT INTO shifts (personId, vehicleId, routeId, role, startedAt, lastSeenAt, endedAt) VALUES (?, ?, ?, 'driver', ?, ?, ?)`);
    if (choferes.length) for (let d = 1; d <= 6; d++) {
      const dia = new Date(medianoche); dia.setDate(dia.getDate() - d);
      const deTurno = choferes.filter((c, i) => (i + d) % 6).map(c => {
        const a = new Date(dia).setHours(randomInt(6, 12), randomInt(0, 60)), b = a + randomInt(7 * 60, 10 * 60) * 60_000;
        turno.run(c.unitId, c.vehicleId, c.routeId, a, b, b);
        return { ...c, a, b };
      });
      for (let i = 0; i < randomInt(22, 47); i++) {
        const t = new Date(dia).setHours(alAzar(HORAS), randomInt(0, 60), randomInt(0, 60)), quienes = deTurno.filter(c => t > c.a && t < c.b - 30 * 60_000);
        if (quienes.length) { const c = alAzar(quienes); copia.run({ id: alAzar(hechas), t, unidad: c.vehicleId, quien: c.unitId }); }
      }
    }
  } finally { db.close(); }
}

// Otra operadora: mantiene unas pocas carreras andando, sin tocar las que mandó
// la persona que prueba ni la unidad que maneja a mano
async function otraOperadora(g, solas) {
  const mias = new Set();
  for (;;) {
    await dormir(9000 + Math.random() * 9000);
    try {
      const r = await pedir('GET', '/admin/carreras', g);
      if (!r.ok) continue;
      for (const id of mias) if (!r.cuerpo.carreras.some(c => c.id === id)) mias.delete(id);
      const paradas = r.cuerpo.carreras.filter(c => mias.has(c.id) && c.estado === 'pendiente');
      let id = paradas[0] && paradas[0].id;
      if (!id) {
        if (mias.size >= 3) continue;
        const c = await pedir('POST', '/admin/carreras', g, dondeSea());
        if (!c.ok) continue;
        id = c.cuerpo.carrera.id; mias.add(id); await dormir(3000);
      }
      const cerca = await pedir('GET', `/admin/carreras/${id}/cercanos`, g);
      const u = cerca.ok && cerca.cuerpo.unidades.find(x => solas.some(y => y.id === x.vehicleId));
      if (u) await pedir('POST', `/admin/carreras/${id}/ofrecer`, g, { vehicleId: u.vehicleId });
      else if (paradas.length) await pedir('POST', `/admin/carreras/${id}/cancelar`, g, {});
    } catch { /* el servidor se reinició: a la próxima */ }
  }
}

// ─── ARRANQUE ────────────────────────────────────────────────
let terminando = false;
(async () => {
  if (!(await fetch(API + '/ping').then(r => r.ok, () => false))) salir(`El servidor no contesta en ${API}. Arráncalo primero (mira DEMO.md).`);

  if (!consola('listar').split('\n').some(l => l.startsWith(demo.empresa + ' '))) {
    consola('alta', demo.empresa, demo.nombre, '--ruta', demo.empresa + '-FLOTA', '--nombre-ruta', 'Todas las unidades', '--tipo', TIPO);
  }
  // Correrla dos veces no rompe nada: si la clave es otra, se cambia
  if (!await entrar(CENTRAL)) consola('despacho', demo.empresa, CENTRAL, CLAVE);
  if (!await entrar(GERENTE)) consola('gerencia', demo.empresa, GERENTE, CLAVE);
  const g = await entrar(GERENTE);
  if (!g) salir('El servidor usa otra base que `server/empresa.js`: arranca los dos con la misma DB_FILE.');

  const flota = Array.from({ length: CUANTAS }, (_, i) => new Unidad(i));
  if (TELEFONO && !flota.some(u => u.id === TELEFONO)) salir(`--telefono va de ${codigo(1)} a ${codigo(CUANTAS)}.`);
  for (const u of flota) {
    await pedir('POST', '/admin/vehicles', g.token, { vehicleId: u.id });
    let s = null;
    const alta = await pedir('POST', '/admin/users', g.token, { unitId: u.id, name: u.nombre, password: CLAVE, vehicleId: u.id });
    if (alta.ok || !(s = await entrar(u.id))) {
      if (!alta.ok) {
        const r = await pedir('POST', `/admin/users/${u.id}/password`, g.token, { password: CLAVE });
        if (!r.ok) salir(`${u.id}: ${(alta.cuerpo && alta.cuerpo.error) || alta.status}`);
      }
      s = await entrar(u.id);
    }
    if (!s) salir(`${u.id} no pudo entrar.`);
    u.token = s.token;
  }
  const solas = flota.filter(u => u.id !== TELEFONO);
  for (const u of solas) { await u.api('POST', '/presencia', { estado: 'ruta' }); await u.api('POST', '/disponible', { libre: true }); }
  await sembrar(g.token, solas);
  for (const u of solas) await u.empezar();
  setTimeout(() => { if (solas[1]) solas[1].decir('Buenos días, central. Ya estoy en turno.'); }, 1500);
  setTimeout(() => { if (solas[3]) solas[3].decir(COMENTA[0]); }, 4000);
  otraOperadora(g.token, solas);

  const muestra = CLAVE === DE_ENTORNO ? '(la de DEMO_CLAVE)' : CLAVE;
  console.log(`
  ${demo.nombre}: ${CUANTAS} ${m.unidades}

  La central      ${API}/carreras.html
                  usuario ${CENTRAL}   clave ${muestra}
${TELEFONO ? `  El conductor    ${API}/conductor.html
                  usuario ${TELEFONO}   clave ${muestra}
` : `  Para manejar una a mano, repite con  --telefono ${codigo(1)}\n`}
  Ctrl+C para parar.
`);

  process.on('SIGINT', async () => {
    if (terminando) process.exit(0);
    terminando = true;
    await Promise.race([Promise.allSettled(solas.map(u => u.api('POST', '/presencia', { estado: 'fuera' }))), dormir(2000)]);
    process.exit(0);
  });
  const CADENCIA = 3000;
  let caido = false;
  for (;;) {
    const r = await Promise.allSettled(solas.map(u => u.tic(CADENCIA / 1000)));
    const mal = r.filter(x => x.status === 'rejected');
    if ((mal.length > 0) !== caido) { caido = mal.length > 0; diario(caido ? `Hay unidades que no llegan al servidor: ${mal[0].reason.message}` : 'De nuevo todas en línea'); }
    await dormir(CADENCIA);
  }
})().catch(e => salir('Se cortó: ' + e.message));
