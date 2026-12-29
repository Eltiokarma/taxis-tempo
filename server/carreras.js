// El modo despacho: la central le manda una carrera a la unidad más cercana y
// el conductor la toma o la deja (taxi y mototaxi, ver modalidades.js).
//
// Módulo propio, como central.js: tablas, reglas y endpoints viven acá, e
// index.js sólo lo engancha y le presta lo suyo (la flota viva, quién tiene el
// mando de cada unidad, los sockets).
//
// ═══ LAS REGLAS QUE NO SE NEGOCIAN ═══
//   1. Una sola oferta viva por carrera y una sola por unidad. Se decide en
//      una transacción, y la base la sostiene con dos índices únicos.
//   2. El vencimiento lo decide el servidor. Los relojes de las pantallas sólo
//      dibujan la barra: por eso viaja `restanMs` y no se compara una hora
//      con la del teléfono.
//   3. Repetir una respuesta no repite nada: el teléfono con mala señal
//      reintenta, y el segundo intento recibe lo que ya pasó.
//   4. La voz va sólo a la unidad que recibe la oferta. Ni a las otras, ni de
//      vuelta a la central.
//   5. Lo de otra empresa no existe: 404. Y para una empresa de ruta no existe
//      nada de esto.
'use strict';

const { modalidadDe, ajustesValidos } = require('./modalidades');

const AUDIO_MAX = 700_000;       // caracteres del data-URL; el JSON entero admite 1 MB
const REFERENCIA_MAX = 140;
const AUDIO_GUARDA_MS = Number(process.env.CARRERA_AUDIO_MS || 24 * 3600_000);
const PROGRAMAR_MAX_MS = 48 * 3600_000;
const LUGARES_MAX = 60;
const DESHACER_MS = 10 * 60_000;
const VIVAS = ['pendiente', 'ofrecida', 'tomada'];

const MOTIVO = {
  toma: 'Esta carrera ya la tomaste', deja: 'Esta carrera ya la dejaste',
  vencida: 'Se acabó el tiempo para responder', cancelada: 'La central canceló la carrera',
  retirada: 'La carrera se retiró porque la unidad dejó de estar en turno',
  reasignada: 'La central le dio esta carrera a otra unidad',
  soltada: 'Devolviste esta carrera a la central',
};
// Los tramos de una carrera tomada. No son estados nuevos: para todo lo demás
// la carrera sigue tomada. Se ponen y se deshacen con el mismo endpoint.
const PASOS = ['voy', 'llegue', 'abordo'];
const MOTIVOS_SOLTAR = { mecanica: 'Falla mecánica', lejos: 'Está muy lejos', otro: 'No puede ir' };

function montarCarreras(app, {
  db, audit, requireDispatch, rutaObjetivo, companyOf, routeOf, vehicleOf, usuarioDe, nombreDe,
  metrosEntre, coordenadaValida, medioValido, csvLinea, fechaHora,
  units, duenoDe, horasDe, tieneOtroElMando, avisarPaneles, enviarAlMando, emitirEstado,
}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS carreras (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      companyId TEXT NOT NULL,
      routeId TEXT NOT NULL,
      creadaPor TEXT NOT NULL,
      creadaEn INTEGER NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      referencia TEXT,
      audio TEXT,
      estado TEXT NOT NULL DEFAULT 'pendiente',   -- pendiente | ofrecida | tomada | terminada | cancelada
      vehicleId TEXT,
      conductorId TEXT,
      tomadaEn INTEGER,
      cerradaEn INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_carreras_empresa ON carreras (companyId, estado);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_carreras_unidad ON carreras (vehicleId) WHERE estado = 'tomada';
    CREATE TABLE IF NOT EXISTS carrera_ofertas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      carreraId INTEGER NOT NULL,
      vehicleId TEXT NOT NULL,
      personId TEXT NOT NULL,
      distanciaM INTEGER,
      ofrecidaEn INTEGER NOT NULL,
      venceEn INTEGER NOT NULL,
      recibidaEn INTEGER,
      respondidaEn INTEGER,
      respuesta TEXT                              -- NULL = viva | toma | deja | vencida | cancelada | retirada | reasignada
    );
    CREATE INDEX IF NOT EXISTS idx_ofertas_carrera ON carrera_ofertas (carreraId);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_oferta_viva_carrera ON carrera_ofertas (carreraId) WHERE respuesta IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_oferta_viva_unidad ON carrera_ofertas (vehicleId) WHERE respuesta IS NULL;
    -- La unidad que su conductor marcó ocupada (subió a alguien en la calle).
    -- En tabla propia y no en vehicles: la de las combis no cambia, y así
    -- sobrevive a un reinicio.
    CREATE TABLE IF NOT EXISTS carrera_ocupadas (vehicleId TEXT PRIMARY KEY, desde INTEGER NOT NULL);
    -- Desde cuándo espera cada unidad, para la empresa que reparte por orden
    -- de llegada. Se lleva siempre: así elegirlo a media tarde ya vale.
    CREATE TABLE IF NOT EXISTS carrera_cola (vehicleId TEXT PRIMARY KEY, desde INTEGER NOT NULL);
  `);
  // `sola`: si la dejan o vence, el servidor la pasa a la siguiente.
  // `rev`: sube con cada cambio. El socket y las respuestas HTTP llegan
  // desordenados, y la pantalla se queda con la de número más alto. La suben
  // los disparadores: así ningún camino nuevo se la puede olvidar.
  const columnas = db.prepare('PRAGMA table_info(carreras)').all().map(c => c.name);
  if (!columnas.includes('sola')) db.exec('ALTER TABLE carreras ADD COLUMN sola INTEGER NOT NULL DEFAULT 0');
  if (!columnas.includes('rev')) db.exec('ALTER TABLE carreras ADD COLUMN rev INTEGER NOT NULL DEFAULT 0');
  // Cuándo llegó por el cliente y cuándo subió; y si terminó porque no apareció
  if (!columnas.includes('llegoEn')) db.exec('ALTER TABLE carreras ADD COLUMN llegoEn INTEGER');
  if (!columnas.includes('abordoEn')) db.exec('ALTER TABLE carreras ADD COLUMN abordoEn INTEGER');
  // Programada: para qué hora la pidieron. Nadie la manda sola: a la central le
  // avisa cuando falta poco
  if (!columnas.includes('paraEn')) db.exec('ALTER TABLE carreras ADD COLUMN paraEn INTEGER');
  db.exec(`
    CREATE TABLE IF NOT EXISTS carrera_lugares (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      companyId TEXT NOT NULL,
      nombre TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      UNIQUE (companyId, nombre)
    );
    -- Lo que la gerencia cambió de su modalidad; lo que no está, de fábrica
    CREATE TABLE IF NOT EXISTS carrera_ajustes (companyId TEXT PRIMARY KEY, ajustes TEXT NOT NULL);
  `);
  if (!columnas.includes('sinCliente')) db.exec('ALTER TABLE carreras ADD COLUMN sinCliente INTEGER NOT NULL DEFAULT 0');
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS carreras_rev_paso AFTER UPDATE OF llegoEn, abordoEn ON carreras
      WHEN OLD.estado = NEW.estado
      BEGIN UPDATE carreras SET rev = rev + 1 WHERE id = NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS carreras_rev AFTER UPDATE OF estado, sola ON carreras
      BEGIN UPDATE carreras SET rev = rev + 1 WHERE id = NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS carreras_rev_oferta AFTER INSERT ON carrera_ofertas
      BEGIN UPDATE carreras SET rev = rev + 1 WHERE id = NEW.carreraId; END;
    CREATE TRIGGER IF NOT EXISTS carreras_rev_respuesta AFTER UPDATE ON carrera_ofertas
      BEGIN UPDATE carreras SET rev = rev + 1 WHERE id = NEW.carreraId; END;
    CREATE INDEX IF NOT EXISTS idx_carreras_dia ON carreras (companyId, creadaEn);
  `);

  const q = {
    carrera: db.prepare('SELECT * FROM carreras WHERE id = ?'),
    abiertas: db.prepare(`SELECT * FROM carreras WHERE companyId = ? AND estado IN ('pendiente','ofrecida','tomada') ORDER BY id DESC`),
    tomadaDe: db.prepare(`SELECT * FROM carreras WHERE vehicleId = ? AND estado = 'tomada'`),
    crear: db.prepare(`INSERT INTO carreras (companyId, routeId, creadaPor, creadaEn, lat, lng, referencia, audio, paraEn)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    lugares: db.prepare('SELECT id, nombre, lat, lng FROM carrera_lugares WHERE companyId = ? ORDER BY nombre COLLATE NOCASE'),
    lugar: db.prepare('INSERT INTO carrera_lugares (companyId, nombre, lat, lng) VALUES (?, ?, ?, ?) ON CONFLICT (companyId, nombre) DO UPDATE SET lat = excluded.lat, lng = excluded.lng'),
    borrarLugar: db.prepare('DELETE FROM carrera_lugares WHERE id = ? AND companyId = ?'),
    ajustes: db.prepare('SELECT ajustes FROM carrera_ajustes WHERE companyId = ?'),
    guardarAjustes: db.prepare('INSERT INTO carrera_ajustes (companyId, ajustes) VALUES (?, ?) ON CONFLICT (companyId) DO UPDATE SET ajustes = excluded.ajustes'),
    aPendiente: db.prepare(`UPDATE carreras SET estado = 'pendiente' WHERE id = ? AND estado = 'ofrecida'`),
    aOfrecida: db.prepare(`UPDATE carreras SET estado = 'ofrecida' WHERE id = ? AND estado = 'pendiente'`),
    aTomada: db.prepare(`UPDATE carreras SET estado = 'tomada', vehicleId = ?, conductorId = ?, tomadaEn = ? WHERE id = ? AND estado = 'ofrecida'`),
    sola: db.prepare('UPDATE carreras SET sola = ? WHERE id = ? AND sola <> ?'),
    // Cancelar se deshace por un rato: vuelve a la lista, sin unidad
    reabrir: db.prepare(`UPDATE carreras SET estado = 'pendiente', cerradaEn = NULL, vehicleId = NULL, conductorId = NULL, tomadaEn = NULL, llegoEn = NULL, abordoEn = NULL, sola = 0 WHERE id = ? AND estado = 'cancelada' AND cerradaEn > ?`),
    soltarTomada: db.prepare(`UPDATE carreras SET estado = 'pendiente', vehicleId = NULL, conductorId = NULL, tomadaEn = NULL, llegoEn = NULL, abordoEn = NULL, sola = 0 WHERE id = ? AND estado = 'tomada'`),
    paso: db.prepare(`UPDATE carreras SET llegoEn = ?, abordoEn = ? WHERE id = ? AND estado = 'tomada'`),
    sinCliente: db.prepare('UPDATE carreras SET sinCliente = 1 WHERE id = ?'),
    deLaPersona: db.prepare('SELECT * FROM carreras WHERE conductorId = ? AND companyId = ? AND tomadaEn >= ? ORDER BY tomadaEn DESC'),
    reasignada: db.prepare(`UPDATE carrera_ofertas SET respuesta = ? WHERE carreraId = ? AND respuesta = 'toma'`),
    delDia: db.prepare('SELECT * FROM carreras WHERE companyId = ? AND creadaEn >= ? AND creadaEn < ? ORDER BY id'),
    ofertasDePersona: db.prepare('SELECT respuesta, COUNT(*) n FROM carrera_ofertas WHERE personId = ? AND ofrecidaEn >= ? GROUP BY respuesta'),
    ofertasDelDia: db.prepare('SELECT o.* FROM carrera_ofertas o JOIN carreras c ON c.id = o.carreraId WHERE c.companyId = ? AND c.creadaEn >= ? AND c.creadaEn < ? ORDER BY o.id'),
    cerrar: db.prepare('UPDATE carreras SET estado = ?, cerradaEn = ? WHERE id = ? AND cerradaEn IS NULL'),
    oferta: db.prepare('SELECT * FROM carrera_ofertas WHERE id = ?'),
    ofertasDe: db.prepare('SELECT * FROM carrera_ofertas WHERE carreraId = ? ORDER BY id'),
    vivaDeCarrera: db.prepare('SELECT * FROM carrera_ofertas WHERE carreraId = ? AND respuesta IS NULL'),
    vivaDeUnidad: db.prepare('SELECT * FROM carrera_ofertas WHERE vehicleId = ? AND respuesta IS NULL'),
    vivas: db.prepare('SELECT * FROM carrera_ofertas WHERE respuesta IS NULL'),
    ofrecer: db.prepare('INSERT INTO carrera_ofertas (carreraId, vehicleId, personId, distanciaM, ofrecidaEn, venceEn) VALUES (?, ?, ?, ?, ?, ?)'),
    recibir: db.prepare('UPDATE carrera_ofertas SET recibidaEn = ? WHERE id = ? AND recibidaEn IS NULL'),
    responder: db.prepare('UPDATE carrera_ofertas SET respuesta = ?, respondidaEn = ? WHERE id = ? AND respuesta IS NULL'),
    marcada: db.prepare('SELECT 1 FROM carrera_ocupadas WHERE vehicleId = ?'),
    marcar: db.prepare('INSERT OR IGNORE INTO carrera_ocupadas (vehicleId, desde) VALUES (?, ?)'),
    desmarcar: db.prepare('DELETE FROM carrera_ocupadas WHERE vehicleId = ?'),
    enCola: db.prepare('SELECT desde FROM carrera_cola WHERE vehicleId = ?'),
    entrarACola: db.prepare('INSERT OR IGNORE INTO carrera_cola (vehicleId, desde) VALUES (?, ?)'),
    alFinal: db.prepare('INSERT OR REPLACE INTO carrera_cola (vehicleId, desde) VALUES (?, ?)'),
    dejarCola: db.prepare('DELETE FROM carrera_cola WHERE vehicleId = ?'),
    limpiarAudio: db.prepare('UPDATE carreras SET audio = NULL WHERE audio IS NOT NULL AND cerradaEn <= ?'),
  };

  // Por qué se soltó, para que la central lo lea junto al aviso. En memoria: la
  // Actividad guarda el registro
  const motivoDeSoltar = new Map();
  const modalidadDeEmpresa = (companyId) => {
    const m = modalidadDe(companyOf(companyId)?.tipo);
    return m.despacha ? { ...m, ...ajustesDe(companyId) } : m;
  };
  function ajustesDe(companyId) {
    try { return ajustesValidos(JSON.parse(q.ajustes.get(companyId)?.ajustes || '{}')).ajustes; } catch { return {}; }
  }
  const ocupada = (vehicleId) => !!q.marcada.get(vehicleId) || !!q.tomadaDe.get(vehicleId);
  const nombreDeUnidad = (vehicleId, personId) => units.get(vehicleId)?.driverName || nombreDe(personId) || vehicleId;

  // ─── LO QUE SE CUENTA ──────────────────────────────────────
  // A la central: todo menos la voz. Que tiene voz, sí.
  function paraLaCentral(c) {
    const ahora = Date.now();
    const ofertas = q.ofertasDe.all(c.id);
    const viva = ofertas.find(o => !o.respuesta);
    return {
      id: c.id, routeId: c.routeId, creadaPor: c.creadaPor, creadaEn: c.creadaEn,
      lat: c.lat, lng: c.lng, referencia: c.referencia, tieneAudio: !!c.audio, estado: c.estado, rev: c.rev, sola: !!c.sola, paraEn: c.paraEn,
      vehicleId: c.vehicleId, conductor: c.vehicleId ? nombreDeUnidad(c.vehicleId, c.conductorId) : null,
      tomadaEn: c.tomadaEn, llegoEn: c.llegoEn, abordoEn: c.abordoEn, sinCliente: !!c.sinCliente, cerradaEn: c.cerradaEn,
      oferta: viva ? {
        ofertaId: viva.id, vehicleId: viva.vehicleId, conductor: nombreDeUnidad(viva.vehicleId, viva.personId),
        distanciaM: viva.distanciaM, recibidaEn: viva.recibidaEn,
        restanMs: Math.max(0, viva.venceEn - ahora), esperaMs: viva.venceEn - viva.ofrecidaEn,
      } : null,
      motivoSoltada: c.estado === 'pendiente' ? motivoDeSoltar.get(c.id) || null : null,
      intentos: ofertas.filter(o => o.respuesta)
        .map(o => ({ vehicleId: o.vehicleId, respuesta: o.respuesta, respondidaEn: o.respondidaEn })),
    };
  }
  // Al conductor que la recibe: con la voz
  const paraElConductor = (c) => ({
    carreraId: c.id, lat: c.lat, lng: c.lng, referencia: c.referencia, audio: c.audio, tomadaEn: c.tomadaEn,
    llegoEn: c.llegoEn, abordoEn: c.abordoEn,
  });
  const ofertaParaElConductor = (o, c) => ({
    ofertaId: o.id, ...paraElConductor(c), distanciaM: o.distanciaM,
    restanMs: Math.max(0, o.venceEn - Date.now()), esperaMs: o.venceEn - o.ofrecidaEn,
  });

  function avisarCentral(carreraId) {
    const c = q.carrera.get(carreraId);
    if (c) avisarPaneles(c.routeId, { type: 'carrera_cambio', carrera: paraLaCentral(c) });
  }
  const anotar = (accion, actor, c, detalle) =>
    audit(actor, accion, detalle || null, `carrera ${c.id}`, c.routeId, c.companyId);

  // ─── EL VENCIMIENTO ────────────────────────────────────────
  // Una alarma por oferta. Es la que avisa a tiempo, no la que decide: cada
  // respuesta vuelve a mirar `venceEn`, por si la alarma llegó tarde.
  const alarmas = new Map();   // ofertaId → timeout
  function apagarAlarma(ofertaId) { clearTimeout(alarmas.get(ofertaId)); alarmas.delete(ofertaId); }
  function ponerAlarma(o) {
    apagarAlarma(o.id);
    const t = setTimeout(() => {
      try { vencerSiToca(o.id); } catch (e) { console.error('Carreras: no se pudo vencer una oferta:', e.message); }
    }, Math.max(0, o.venceEn - Date.now()));
    t.unref();
    alarmas.set(o.id, t);
  }

  // Cierra una oferta viva sin que la haya tomado nadie, y la carrera vuelve
  // a pendiente. Devuelve si esta llamada fue la que la cerró.
  const soltarOferta = db.transaction((o, respuesta) => {
    if (!q.responder.run(respuesta, Date.now(), o.id).changes) return false;
    q.aPendiente.run(o.carreraId);
    return true;
  });
  function soltar(o, respuesta, { actor = 'sistema', avisar = true } = {}) {
    if (!soltarOferta(o, respuesta)) return false;
    apagarAlarma(o.id);
    // Dejarla o no contestar cuesta el turno: si no, el primero de la cola la frena
    if (respuesta === 'deja' || respuesta === 'vencida') q.alFinal.run(o.vehicleId, Date.now());
    const c = q.carrera.get(o.carreraId);
    anotar({ deja: 'carrera_dejada', vencida: 'carrera_vencida' }[respuesta] || 'carrera_retirada', actor, c, o.vehicleId);
    if (avisar) enviarAlMando(o.vehicleId, o.personId, { type: 'carrera_retirada', ofertaId: o.id, carreraId: o.carreraId, motivo: respuesta });
    if (!pasarALaSiguiente(o.carreraId)) avisarCentral(o.carreraId);
    return true;
  }
  function vencerSiToca(ofertaId) {
    const o = q.oferta.get(ofertaId);
    if (!o || o.respuesta) { apagarAlarma(ofertaId); return; }
    if (Date.now() < o.venceEn) { ponerAlarma(o); return; }   // el reloj saltó un milisegundo antes
    soltar(o, 'vencida');
  }

  // ─── LA PUERTA DE CADA LADO ────────────────────────────────
  const NO_EXISTE = { error: 'No existe' };
  // La central. Una empresa de ruta recibe lo mismo que si esto no existiera.
  function central(req, res, next) {
    requireDispatch(req, res, () => {
      req.modalidad = modalidadDeEmpresa(req.empresa);
      if (!req.modalidad.despacha) return res.status(404).json(NO_EXISTE);
      next();
    });
  }
  // La carrera del pedido, si es de esta empresa y de la ruta que esta cuenta ve
  function carreraDe(req, res) {
    const id = Number(req.params.id);
    const c = Number.isSafeInteger(id) ? q.carrera.get(id) : null;
    if (!c || c.companyId !== req.empresa || (req.scope && c.routeId !== req.scope)) {
      res.status(404).json({ error: 'Esa carrera no existe' });
      return null;
    }
    return c;
  }
  function conductor(req, res, next) {
    const user = usuarioDe(req);
    if (!user) return res.status(401).json({ error: 'Sesión inválida o expirada' });
    req.modalidad = modalidadDeEmpresa(user.companyId);
    if (!req.modalidad.despacha) return res.status(404).json(NO_EXISTE);
    if (user.role !== 'driver') return res.status(403).json({ error: 'Esto es del conductor' });
    req.conductor = user;
    req.unidad = user.vehicleId || user.unitId;
    next();
  }
  // ¿Tiene esta persona, en este aparato, el mando de su unidad? Si no hay
  // nadie anotado (el servidor recién arrancó), vale el que ya estaba a cargo:
  // `aCargo` sale de la base o de la última posición.
  function tieneElMando(req, aCargo) {
    if (tieneOtroElMando(req, req.unidad, req.conductor.unitId)) return false;
    const dueno = duenoDe.get(req.unidad);
    return (dueno ? dueno.personId : aCargo) === req.conductor.unitId;
  }
  const SIN_MANDO = 'Tú no tienes el mando de esta unidad ahora. Empieza turno para manejarla.';

  // Por qué no se le puede ofrecer a esta unidad, o null si se puede
  function impedimento(vehicleId) {
    const u = units.get(vehicleId);
    if (!u) return 'no está en turno';
    if (u.presencia === 'ausente') return 'está ausente';
    if (u.lat == null || u.sinSenal) return 'está sin señal';
    if (ocupada(vehicleId)) return 'está ocupada';
    if (q.vivaDeUnidad.get(vehicleId)) return 'está viendo otra carrera';
    return null;
  }

  // ─── LA CENTRAL ────────────────────────────────────────────
  app.post('/admin/carreras', central, (req, res) => {
    const { lat, lng, audio } = req.body || {};
    if (typeof lat !== 'number' || typeof lng !== 'number' || !coordenadaValida(lat, lng)) {
      return res.status(400).json({ error: 'Falta el lugar del cliente en el mapa' });
    }
    const referencia = (typeof req.body.referencia === 'string' && req.body.referencia.trim()) || null;
    if (referencia && referencia.length > REFERENCIA_MAX) {
      return res.status(400).json({ error: `La referencia admite hasta ${REFERENCIA_MAX} letras` });
    }
    let voz = null;
    if (audio != null) {
      if (typeof audio === 'string' && audio.length > AUDIO_MAX) {
        return res.status(413).json({ error: 'La nota de voz es muy larga. Graba una de hasta 15 segundos.' });
      }
      voz = medioValido(audio, 'data:audio', AUDIO_MAX);
      if (!voz) return res.status(400).json({ error: 'La nota de voz no llegó bien. Grábala de nuevo.' });
    }
    if (!voz && !referencia) return res.status(400).json({ error: 'Falta la voz o una referencia para el conductor' });
    const paraEn = req.body.paraEn == null ? null : Number(req.body.paraEn);
    if (paraEn !== null && !(paraEn > Date.now() - 60_000 && paraEn < Date.now() + PROGRAMAR_MAX_MS)) {
      return res.status(400).json({ error: 'La hora de la carrera va desde ahora hasta dentro de dos días' });
    }
    const routeId = rutaObjetivo(req);
    if (!routeId) return res.status(400).json({ error: 'La empresa todavía no tiene su grupo de unidades' });
    const id = Number(q.crear.run(req.empresa, routeId, req.dispatchUser.unitId, Date.now(), lat, lng, referencia, voz, paraEn).lastInsertRowid);
    const c = q.carrera.get(id);
    anotar('carrera_creada', req.dispatchUser.unitId, c);
    avisarCentral(id);
    res.status(201).json({ ok: true, carrera: paraLaCentral(c) });
  });

  app.get('/admin/carreras', central, (req, res) => {
    const filas = q.abiertas.all(req.empresa).filter(c => !req.scope || c.routeId === req.scope);
    res.json({ modalidad: req.modalidad, carreras: filas.map(paraLaCentral) });
  });

  // Los lugares a los que se vuelve todos los días: el hospital, el terminal
  app.get('/admin/lugares', central, (req, res) => res.json({ lugares: q.lugares.all(req.empresa) }));
  app.post('/admin/lugares', central, (req, res) => {
    const { lat, lng } = req.body || {};
    const nombre = typeof req.body?.nombre === 'string' ? req.body.nombre.trim().replace(/\s+/g, ' ') : '';
    if (!nombre || nombre.length > 40) return res.status(400).json({ error: 'El nombre del lugar lleva de 1 a 40 letras' });
    if (typeof lat !== 'number' || typeof lng !== 'number' || !coordenadaValida(lat, lng)) return res.status(400).json({ error: 'Falta el lugar en el mapa' });
    const ya = q.lugares.all(req.empresa);
    if (ya.length >= LUGARES_MAX && !ya.some(l => l.nombre === nombre)) return res.status(409).json({ error: `Se guardan hasta ${LUGARES_MAX} lugares. Borra uno primero.` });
    q.lugar.run(req.empresa, nombre, lat, lng);
    audit(req.dispatchUser.unitId, 'lugar_guardado', nombre, null, null, req.empresa);
    res.json({ ok: true, lugares: q.lugares.all(req.empresa) });
  });
  app.delete('/admin/lugares/:id', central, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || !q.borrarLugar.run(id, req.empresa).changes) return res.status(404).json({ error: 'Ese lugar no existe' });
    audit(req.dispatchUser.unitId, 'lugar_borrado', String(id), null, null, req.empresa);
    res.json({ ok: true, lugares: q.lugares.all(req.empresa) });
  });

  // Cómo trabaja esta empresa. Lo mira cualquiera de la central; lo cambia la
  // gerencia de toda la empresa. Rige desde la próxima oferta.
  app.get('/admin/carreras/ajustes', central, (req, res) => res.json({ modalidad: req.modalidad, propios: ajustesDe(req.empresa), puedeEditar: !!req.esGerente && !req.scope }));
  app.post('/admin/carreras/ajustes', central, (req, res) => {
    if (!req.esGerente || req.scope) return res.status(403).json({ error: 'Esto lo cambia la gerencia de toda la empresa' });
    const r = ajustesValidos(req.body || {});
    if (r.error) return res.status(400).json({ error: r.error });
    q.guardarAjustes.run(req.empresa, JSON.stringify(r.ajustes));
    audit(req.dispatchUser.unitId, 'carrera_ajustes', req.empresa, JSON.stringify(r.ajustes).slice(0, 200), null, req.empresa);
    res.json({ ok: true, modalidad: modalidadDeEmpresa(req.empresa), propios: r.ajustes });
  });

  // Libres y con señal, por distancia recta. Las que ya la dejaron o no
  // contestaron ESTA carrera van al final: la que sigue queda arriba.
  function cercanas(c, modalidad) {
    const yaFue = new Map(q.ofertasDe.all(c.id).filter(o => o.respuesta).map(o => [o.vehicleId, o.respuesta]));
    return [...units.values()]
      .filter(u => u.routeId === c.routeId && !impedimento(u.unitId))
      .map(u => {
        const distanciaM = Math.round(metrosEntre(c.lat, c.lng, u.lat, u.lng));
        return { vehicleId: u.unitId, conductor: u.driverName, distanciaM, esperaDesde: q.enCola.get(u.unitId)?.desde ?? null,
          lejos: distanciaM > modalidad.radioM, respuesta: yaFue.get(u.unitId) || null };
      })
      .sort((a, b) => (!!a.respuesta - !!b.respuesta)
        // Por orden de llegada, pero entre las de cerca: el primero de la cola
        // al otro lado de la ciudad no le sirve al cliente
        || (modalidad.orden === 'llegada' && ((a.lejos - b.lejos) || (!a.lejos && (a.esperaDesde ?? Infinity) !== (b.esperaDesde ?? Infinity) && (a.esperaDesde ?? Infinity) - (b.esperaDesde ?? Infinity))))
        || (a.distanciaM - b.distanciaM));
  }
  app.get('/admin/carreras/:id/cercanos', central, (req, res) => {
    const c = carreraDe(req, res);
    if (!c) return;
    const unidades = cercanas(c, req.modalidad);
    res.json({ unidades: unidades.slice(0, req.modalidad.sugeridos), libres: unidades.length, orden: req.modalidad.orden });
  });

  const ofrecer = db.transaction((c, vehicleId, personId, distanciaM, esperaMs) => {
    if (!q.aOfrecida.run(c.id).changes) return null;
    const ahora = Date.now();
    return Number(q.ofrecer.run(c.id, vehicleId, personId, distanciaM, ahora, ahora + esperaMs).lastInsertRowid);
  });
  app.post('/admin/carreras/:id/ofrecer', central, (req, res) => {
    let c = carreraDe(req, res);
    if (!c) return;
    const vehicleId = typeof req.body?.vehicleId === 'string' ? req.body.vehicleId.trim() : '';
    const veh = vehicleOf(vehicleId);
    if (!veh || veh.companyId !== req.empresa || (req.scope && veh.routeId !== req.scope)) {
      return res.status(404).json({ error: 'Esa unidad no existe' });
    }
    // Una oferta que ya venció y cuya alarma todavía no sonó no bloquea
    for (const o of [q.vivaDeCarrera.get(c.id), q.vivaDeUnidad.get(vehicleId)]) if (o) vencerSiToca(o.id);
    c = q.carrera.get(c.id);
    if (c.estado !== 'pendiente') {
      const o = q.vivaDeCarrera.get(c.id);
      const error = o ? `Esta carrera ya está sonando en ${o.vehicleId}`
        : c.estado === 'tomada' ? `Esta carrera ya la tomó ${c.vehicleId}`
        : `Esta carrera ya está ${c.estado}`;
      return res.status(409).json({ error, motivo: c.estado, carrera: paraLaCentral(c) });
    }
    const porQue = impedimento(vehicleId);
    if (porQue) return res.status(409).json({ error: `${vehicleId} ${porQue}`, motivo: 'unidad' });
    if (typeof req.body.sola === 'boolean') q.sola.run(req.body.sola ? 1 : 0, c.id, req.body.sola ? 1 : 0);
    const r = mandar(c, vehicleId, req.modalidad, req.dispatchUser.unitId);
    if (r.error) return res.status(409).json(r);
    res.json({ ok: true, carrera: paraLaCentral(q.carrera.get(c.id)) });
  });

  // La oferta de verdad, venga de la operadora o de pasar sola
  function mandar(c, vehicleId, modalidad, actor) {
    const u = units.get(vehicleId);
    const personId = duenoDe.get(vehicleId)?.personId || u.choferId;
    if (!personId) return { error: `${vehicleId} no está en turno`, motivo: 'unidad' };
    const distanciaM = Math.round(metrosEntre(c.lat, c.lng, u.lat, u.lng));
    const ofertaId = ofrecer(c, vehicleId, personId, distanciaM, modalidad.esperaSeg * 1000);
    if (!ofertaId) return { error: 'Otra persona de la central acaba de mandarla', motivo: 'ofrecida' };
    const o = q.oferta.get(ofertaId);
    ponerAlarma(o);
    anotar('carrera_ofrecida', actor, c, vehicleId);
    enviarAlMando(vehicleId, personId, { type: 'carrera_oferta', ...ofertaParaElConductor(o, c) });
    avisarCentral(c.id);
    return { ok: true };
  }

  // Nadie la tomó: a la siguiente. Sólo a las de cerca que no la vieron, y
  // hasta `intentos` veces; después vuelve a la operadora, que decide. No
  // insiste con quien ya dijo que no.
  function pasarALaSiguiente(carreraId) {
    const c = q.carrera.get(carreraId);
    if (!c.sola || c.estado !== 'pendiente') return false;
    const modalidad = modalidadDeEmpresa(c.companyId);
    const sigue = q.ofertasDe.all(c.id).length < modalidad.intentos
      && cercanas(c, modalidad).find(u => !u.respuesta && !u.lejos);
    if (sigue && mandar(c, sigue.vehicleId, modalidad, 'sistema').ok) return true;
    q.sola.run(0, c.id, 0);
    return false;
  }
  // El freno: la que está sonando termina de sonar, y ahí se queda
  app.post('/admin/carreras/:id/sola', central, (req, res) => {
    if (typeof req.body?.sola !== 'boolean') return res.status(400).json({ error: 'Falta decir si pasa sola' });
    const c = carreraDe(req, res);
    if (!c) return;
    if (c.estado !== 'ofrecida') return res.status(409).json({ error: 'Esta carrera ya no está sonando', motivo: c.estado, carrera: paraLaCentral(c) });
    const v = req.body.sola ? 1 : 0;
    if (q.sola.run(v, c.id, v).changes) { anotar(v ? 'carrera_sigue_sola' : 'carrera_frenada', req.dispatchUser.unitId, c); avisarCentral(c.id); }
    res.json({ ok: true, carrera: paraLaCentral(q.carrera.get(c.id)) });
  });

  // El que la tomó no puede ir (se le pinchó una llanta): vuelve a la lista
  // con su historia, y la misma voz.
  const soltarTomada = db.transaction((c, respuesta) => {
    if (!q.soltarTomada.run(c.id).changes) return false;
    q.reasignada.run(respuesta, c.id);
    return true;
  });
  app.post('/admin/carreras/:id/reasignar', central, (req, res) => {
    const c = carreraDe(req, res);
    if (!c) return;
    if (!soltarTomada(c, 'reasignada')) return res.status(409).json({ error: 'Sólo se reasigna una carrera que alguien tomó', motivo: c.estado, carrera: paraLaCentral(c) });
    anotar('carrera_reasignada', req.dispatchUser.unitId, c, c.vehicleId);
    enviarAlMando(c.vehicleId, duenoDe.get(c.vehicleId)?.personId || c.conductorId, { type: 'carrera_retirada', ofertaId: null, carreraId: c.id, motivo: 'reasignada' });
    emitirEstado(c.routeId);
    avisarCentral(c.id);
    res.json({ ok: true, carrera: paraLaCentral(q.carrera.get(c.id)) });
  });

  const cancelar = db.transaction((c, viva) => {
    if (viva) q.responder.run('cancelada', Date.now(), viva.id);
    return q.cerrar.run('cancelada', Date.now(), c.id).changes > 0;
  });
  app.post('/admin/carreras/:id/cancelar', central, (req, res) => {
    const c = carreraDe(req, res);
    if (!c) return;
    if (c.estado === 'cancelada') return res.json({ ok: true, repetida: true, carrera: paraLaCentral(c) });
    if (!VIVAS.includes(c.estado)) return res.status(409).json({ error: `Esta carrera ya está ${c.estado}`, motivo: c.estado });
    const viva = q.vivaDeCarrera.get(c.id);
    cancelar(c, viva);
    if (viva) apagarAlarma(viva.id);
    anotar('carrera_cancelada', req.dispatchUser.unitId, c, viva ? viva.vehicleId : c.vehicleId);
    const aviso = { type: 'carrera_retirada', ofertaId: viva ? viva.id : null, carreraId: c.id, motivo: 'cancelada' };
    if (viva) enviarAlMando(viva.vehicleId, viva.personId, aviso);
    else if (c.vehicleId) {
      enviarAlMando(c.vehicleId, duenoDe.get(c.vehicleId)?.personId || c.conductorId, aviso);
      emitirEstado(c.routeId);   // la unidad vuelve a estar libre
    }
    avisarCentral(c.id);
    res.json({ ok: true, carrera: paraLaCentral(q.carrera.get(c.id)) });
  });

  // Se le fue el dedo: la misma carrera, con su voz y su historia, vuelve a
  // esperar que la manden. A la unidad que la tenía ya se le avisó que no va.
  app.post('/admin/carreras/:id/deshacer', central, (req, res) => {
    const c = carreraDe(req, res);
    if (!c) return;
    if (c.estado === 'pendiente') return res.json({ ok: true, repetida: true, carrera: paraLaCentral(c) });
    if (!q.reabrir.run(c.id, Date.now() - DESHACER_MS).changes) return res.status(409).json({ error: c.estado === 'cancelada' ? 'Ya pasó mucho rato: hazla de nuevo' : 'Esa carrera no está cancelada', motivo: c.estado });
    anotar('carrera_reabierta', req.dispatchUser.unitId, c, null);
    avisarCentral(c.id);
    res.json({ ok: true, carrera: paraLaCentral(q.carrera.get(c.id)) });
  });

  // ─── EL DÍA, PARA EL DUEÑO ─────────────────────────────────
  // «Tardó en ser tomada» se cuenta desde que la operadora la creó: es lo que
  // esperó el cliente, no lo que sonó el último teléfono.
  function resumenDelDia(req, res) {
    const dia = String(req.query.dia || '');
    const [a, m, d] = dia.split('-').map(Number);
    const desde = dia ? new Date(a, m - 1, d) : new Date(new Date().setHours(0, 0, 0, 0));
    if (dia && (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || desde.getMonth() !== m - 1)) { res.status(400).json({ error: 'El día va como 2026-12-31' }); return null; }
    const hasta = new Date(desde); hasta.setDate(hasta.getDate() + 1);
    const rango = [req.empresa, desde.getTime(), hasta.getTime()];
    const ofertas = new Map();
    for (const o of q.ofertasDelDia.all(...rango)) ofertas.set(o.carreraId, [...(ofertas.get(o.carreraId) || []), o]);
    const carreras = q.delDia.all(...rango).filter(c => !req.scope || c.routeId === req.scope).map(c => {
      const of = ofertas.get(c.id) || [], toma = of.find(o => o.respuesta === 'toma');
      return { id: c.id, creadaEn: c.creadaEn, creadaPor: c.creadaPor, referencia: c.referencia, estado: c.estado, sinCliente: !!c.sinCliente,
        vehicleId: c.vehicleId, conductor: c.conductorId ? nombreDe(c.conductorId) || c.conductorId : null,
        tomadaEnSeg: c.tomadaEn && !c.paraEn ? Math.round((c.tomadaEn - c.creadaEn) / 1000) : null,
        duroMin: c.tomadaEn && c.cerradaEn ? Math.round((c.cerradaEn - c.tomadaEn) / 60_000) : null,
        distanciaM: toma ? toma.distanciaM : null, ofertas: of.length };
    });
    const tiempos = carreras.map(c => c.tomadaEnSeg).filter(t => t != null).sort((x, y) => x - y);
    const porUnidad = new Map();
    const fila = (v) => porUnidad.get(v) || porUnidad.set(v, { vehicleId: v, terminadas: 0, dejadas: 0, sinContestar: 0, soltadas: 0 }).get(v);
    for (const c of carreras) {
      if (c.estado === 'terminada') fila(c.vehicleId).terminadas++;
      for (const o of ofertas.get(c.id) || []) {
        if (o.respuesta === 'deja') fila(o.vehicleId).dejadas++;
        if (o.respuesta === 'vencida') fila(o.vehicleId).sinContestar++;
        if (o.respuesta === 'soltada') fila(o.vehicleId).soltadas++;
      }
    }
    const n = (e) => carreras.filter(c => c.estado === e).length;
    const p2 = (x) => String(x).padStart(2, '0');
    return { dia: `${desde.getFullYear()}-${p2(desde.getMonth() + 1)}-${p2(desde.getDate())}`,
      total: carreras.length, terminadas: n('terminada'), canceladas: n('cancelada'), sinCliente: carreras.filter(c => c.sinCliente).length, abiertas: carreras.length - n('terminada') - n('cancelada'),
      // La del medio y no el promedio: una carrera olvidada una hora no la mueve
      tomadaEnSegMediana: tiempos.length ? tiempos[Math.floor((tiempos.length - 1) / 2)] : null,
      unidades: [...porUnidad.values()].sort((x, y) => y.terminadas - x.terminadas || x.vehicleId.localeCompare(y.vehicleId)), carreras };
  }
  app.get('/admin/carreras/dia', central, (req, res) => { const r = resumenDelDia(req, res); if (r) res.json(r); });
  // Los últimos días juntos, para la gerencia
  app.get('/admin/carreras/periodo', central, (req, res) => {
    const dias = Number(req.query.dias || 7);
    if (![1, 7, 30].includes(dias)) return res.status(400).json({ error: 'El periodo es de 1, 7 o 30 días' });
    const p2 = (x) => String(x).padStart(2, '0');
    const inicio = new Date(new Date().setHours(0, 0, 0, 0)); inicio.setDate(inicio.getDate() - dias + 1);
    const fin = new Date(new Date().setHours(0, 0, 0, 0)); fin.setDate(fin.getDate() + 1);
    const porDia = [], horas = Array(24).fill(0), quien = new Map(), esperas = [];
    for (const d = new Date(inicio); d < fin; d.setDate(d.getDate() + 1)) porDia.push({ dia: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`, total: 0, terminadas: 0, canceladas: 0, sinCliente: 0 });
    const filaDe = new Map(porDia.map(f => [f.dia, f]));
    for (const c of q.delDia.all(req.empresa, inicio.getTime(), fin.getTime())) {
      if (req.scope && c.routeId !== req.scope) continue;
      const d = new Date(c.creadaEn), f = filaDe.get(`${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`);
      f.total++; horas[d.getHours()]++;
      if (c.sinCliente) f.sinCliente++; else if (c.estado === 'terminada') f.terminadas++;
      if (c.estado === 'cancelada') f.canceladas++;
      if (c.tomadaEn && !c.paraEn) esperas.push((c.tomadaEn - c.creadaEn) / 1000);
      if (c.estado === 'terminada' && !c.sinCliente && c.conductorId) {
        const x = quien.get(c.conductorId) || quien.set(c.conductorId, { nombre: nombreDe(c.conductorId) || c.conductorId, unidades: new Set(), terminadas: 0 }).get(c.conductorId);
        x.terminadas++; x.unidades.add(c.vehicleId);
      }
    }
    esperas.sort((x, y) => x - y);
    const suma = (k) => porDia.reduce((n, f) => n + f[k], 0);
    res.json({ dias: porDia, horas, total: suma('total'), terminadas: suma('terminadas'), canceladas: suma('canceladas'), sinCliente: suma('sinCliente'),
      tomadaEnSegMediana: esperas.length ? Math.round(esperas[Math.floor((esperas.length - 1) / 2)]) : null,
      conductores: [...quien.values()].map(x => ({ ...x, unidades: [...x.unidades] })).sort((x, y) => y.terminadas - x.terminadas || x.nombre.localeCompare(y.nombre)) });
  });
  // Quitar una unidad de la flota. Lo que hizo se queda: las carreras guardan
  // su código. Con alguien asignado no se puede, porque quedaría sin unidad y
  // sin saber por qué: primero se lo pasa a otra o se le da de baja.
  app.delete('/admin/carreras/unidades/:vehicleId', central, (req, res) => {
    if (!req.esGerente) return res.status(403).json({ error: 'Esto lo hace la cuenta de gerencia' });
    const id = String(req.params.vehicleId), v = vehicleOf(id);
    if (!v || v.companyId !== req.empresa || (req.scope && v.routeId !== req.scope)) return res.status(404).json({ error: 'Esa unidad no existe' });
    const gente = db.prepare('SELECT unitId FROM users WHERE vehicleId = @id UNION SELECT personId FROM habilitaciones WHERE vehicleId = @id').all({ id }).map(p => nombreDe(p.unitId)).filter(Boolean);
    if (gente.length) return res.status(409).json({ error: `Todavía la maneja ${gente.join(', ')}. Cámbialo de unidad o dale de baja primero.`, motivo: 'gente' });
    if (q.tomadaDe.get(id) || q.vivaDeUnidad.get(id)) return res.status(409).json({ error: 'Tiene una carrera en curso. Espera a que termine.', motivo: 'carrera' });
    db.transaction(() => {
      db.prepare('DELETE FROM carrera_cola WHERE vehicleId = ?').run(id);
      q.desmarcar.run(id);
      db.prepare('DELETE FROM vehicles WHERE vehicleId = ?').run(id);
    })();
    units.delete(id); emitirEstado(v.routeId);
    audit(req.dispatchUser.unitId, 'baja_vehiculo', id, v.label || null, v.routeId, req.empresa);
    res.json({ ok: true });
  });
  const empresaDespacha = (empresa) => !!modalidadDeEmpresa(empresa).despacha;
  const llevandoDe = (vehicleId) => q.tomadaDe.get(vehicleId)?.conductorId || null;
  const soloLetras = (t) => String(t || '').normalize('NFD').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const esTituloDeUnidad = (empresa, titulo) => ['taxi', 'mototaxi', 'moto', 'auto', 'codigo', soloLetras(modalidadDeEmpresa(empresa).unidad)].includes(titulo);
  const codigoAjeno = (vehicleId, empresa) => !!db.prepare(`SELECT 1 FROM carreras c WHERE c.companyId <> @empresa
    AND (c.vehicleId = @vehicleId OR EXISTS (SELECT 1 FROM carrera_ofertas o WHERE o.carreraId = c.id AND o.vehicleId = @vehicleId)) LIMIT 1`).get({ vehicleId, empresa });

  app.get('/admin/carreras/dia.csv', central, (req, res) => {
    const r = resumenDelDia(req, res);
    if (!r) return;
    const lineas = [['Carrera', 'Creada', 'Operadora', 'Referencia', 'Estado', 'Unidad', 'Conductor', 'Segundos hasta que la tomaron', 'Minutos hasta terminar', 'Metros al cliente (línea recta)', 'A cuántas se ofreció', 'El cliente no apareció'],
      ...r.carreras.map(c => [c.id, fechaHora(c.creadaEn), c.creadaPor, c.referencia, c.estado, c.vehicleId, c.conductor, c.tomadaEnSeg, c.duroMin, c.distanciaM, c.ofertas, c.sinCliente ? 'sí' : ''])];
    audit(req.dispatchUser.unitId, 'informe_carreras', r.dia, `${r.total} carreras`, null, req.empresa);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="carreras-${r.dia}.csv"`);
    res.send('\ufeff' + lineas.map(csvLinea).join('\r\n'));
  });

  // ─── EL CONDUCTOR ──────────────────────────────────────────
  // Lo que su pantalla tiene que mostrar ahora. Es lo que pide al abrirse y
  // cada vez que le vuelve la señal: lo que diga acá manda sobre lo que creía.
  app.get('/mi-carrera', conductor, (req, res) => {
    const v = req.unidad;
    const pendiente = q.vivaDeUnidad.get(v);
    if (pendiente) vencerSiToca(pendiente.id);
    const o = q.vivaDeUnidad.get(v);
    const c = q.tomadaDe.get(v);
    const u = units.get(v);
    const mando = tieneElMando(req, (c && c.conductorId) || (o && o.personId) || (u && u.choferId));
    res.json({
      modalidad: req.modalidad, vehicleId: v, mando,
      ausente: !!u && u.presencia === 'ausente',
      enTurno: mando && !!u && u.presencia !== 'ausente', libre: !ocupada(v),
      oferta: mando && o ? ofertaParaElConductor(o, q.carrera.get(o.carreraId)) : null,
      carrera: mando && c ? paraElConductor(c) : null,
    });
  });

  // La oferta de la que habla el teléfono, si es de su unidad y tiene el mando
  function ofertaDelPedido(req, res) {
    const id = Number(req.body?.ofertaId);
    const o = Number.isSafeInteger(id) ? q.oferta.get(id) : null;
    if (!o || o.vehicleId !== req.unidad) { res.status(404).json({ error: 'Esa carrera no existe' }); return null; }
    if (!tieneElMando(req, o.personId)) { res.status(409).json({ error: SIN_MANDO, motivo: 'mando' }); return null; }
    return o;
  }

  app.post('/mi-carrera/recibida', conductor, (req, res) => {
    const o = ofertaDelPedido(req, res);
    if (!o) return;
    if (!o.respuesta && q.recibir.run(Date.now(), o.id).changes) avisarCentral(o.carreraId);
    res.json({ ok: true });
  });

  const tomar = db.transaction((o, personId) => {
    const ahora = Date.now();
    if (!q.responder.run('toma', ahora, o.id).changes) return false;
    q.aTomada.run(o.vehicleId, personId, ahora, o.carreraId);
    return true;
  });
  app.post('/mi-carrera/responder', conductor, (req, res) => {
    if (typeof req.body?.toma !== 'boolean') return res.status(400).json({ error: 'Falta decir si la tomas o la dejas' });
    let o = ofertaDelPedido(req, res);
    if (!o) return;
    const quiere = req.body.toma ? 'toma' : 'deja';
    if (!o.respuesta) { vencerSiToca(o.id); o = q.oferta.get(o.id); }
    if (o.respuesta) {
      if (o.respuesta !== quiere) return res.status(409).json({ error: MOTIVO[o.respuesta], motivo: o.respuesta });
      // El mismo deslizar que llegó dos veces: se le contesta lo que ya pasó
      const c = q.carrera.get(o.carreraId);
      const sigue = c.estado === 'tomada' && c.vehicleId === o.vehicleId;
      if (quiere === 'toma' && !sigue) return res.status(409).json({ error: `Esta carrera ya está ${c.estado}`, motivo: c.estado });
      return res.json({ ok: true, repetida: true, tomada: sigue, carrera: sigue ? paraElConductor(c) : null });
    }
    if (quiere === 'deja') {
      soltar(o, 'deja', { actor: req.conductor.unitId, avisar: false });
      return res.json({ ok: true, tomada: false, carrera: null });
    }
    tomar(o, req.conductor.unitId);
    motivoDeSoltar.delete(o.carreraId);
    apagarAlarma(o.id);
    const c = q.carrera.get(o.carreraId);
    anotar('carrera_tomada', req.conductor.unitId, c, o.vehicleId);
    avisarCentral(c.id);
    emitirEstado(c.routeId);
    res.json({ ok: true, tomada: true, carrera: paraElConductor(c) });
  });

  // La que tiene tomada, para los dos pedidos que siguen
  function tomadaDelPedido(req, res) {
    const id = Number(req.body?.carreraId);
    const c = Number.isSafeInteger(id) ? q.carrera.get(id) : null;
    if (!c || c.companyId !== req.conductor.companyId) { res.status(404).json({ error: 'Esa carrera no existe' }); return null; }
    if (c.estado !== 'tomada' || c.vehicleId !== req.unidad) { res.status(409).json({ error: 'Esa carrera ya no la llevas tú', motivo: c.estado }); return null; }
    if (!tieneElMando(req, c.conductorId)) { res.status(409).json({ error: SIN_MANDO, motivo: 'mando' }); return null; }
    return c;
  }

  // «Voy», «llegué», «cliente a bordo». Se pide adónde quedar y no «el que
  // sigue»: así repetirlo no avanza dos veces, y deshacer es pedir el anterior.
  app.post('/mi-carrera/paso', conductor, (req, res) => {
    const paso = req.body?.paso;
    if (!PASOS.includes(paso)) return res.status(400).json({ error: 'Ese paso no existe' });
    const c = tomadaDelPedido(req, res);
    if (!c) return;
    const ahora = Date.now();
    const llegoEn = paso === 'voy' ? null : c.llegoEn || ahora;
    const abordoEn = paso === 'abordo' ? c.abordoEn || ahora : null;
    if (llegoEn !== c.llegoEn || abordoEn !== c.abordoEn) {
      q.paso.run(llegoEn, abordoEn, c.id);
      anotar('carrera_paso', req.conductor.unitId, c, `${c.vehicleId}: ${paso}`);
      avisarCentral(c.id);
    }
    res.json({ ok: true, carrera: paraElConductor(q.carrera.get(c.id)) });
  });

  // «No puedo ir»: vuelve a la central con el motivo. Con el cliente arriba no
  // se suelta: eso se termina o se habla con la central.
  app.post('/mi-carrera/soltar', conductor, (req, res) => {
    const motivo = req.body?.motivo;
    if (typeof motivo !== 'string' || !Object.hasOwn(MOTIVOS_SOLTAR, motivo)) return res.status(400).json({ error: 'Falta el motivo' });
    const c = tomadaDelPedido(req, res);
    if (!c) return;
    if (c.abordoEn) return res.status(409).json({ error: 'Con el cliente a bordo no se puede dejar. Avísale a la central.', motivo: 'abordo' });
    if (!soltarTomada(c, 'soltada')) return res.status(409).json({ error: 'Esa carrera ya no la llevas tú', motivo: 'cambio' });
    anotar('carrera_soltada', req.conductor.unitId, c, `${c.vehicleId}: ${MOTIVOS_SOLTAR[motivo]}`);
    q.alFinal.run(req.unidad, Date.now());
    if (motivo === 'mecanica') { q.marcar.run(req.unidad, Date.now()); q.dejarCola.run(req.unidad); }   // malograda no queda libre
    motivoDeSoltar.set(c.id, MOTIVOS_SOLTAR[motivo]);
    emitirEstado(c.routeId);
    avisarCentral(c.id);
    res.json({ ok: true, libre: !ocupada(req.unidad) });
  });

  // Lo suyo de hoy: las que hizo, con sus horas. Sin mapa: dónde vive un
  // cliente no es para mirarlo después.
  app.get('/mi-carrera/hoy', conductor, (req, res) => {
    const filas = q.deLaPersona.all(req.conductor.unitId, req.conductor.companyId, new Date().setHours(0, 0, 0, 0));
    res.json({ segundos: horasDe(req.conductor.unitId, new Date().setHours(0, 0, 0, 0)),
      terminadas: filas.filter(c => c.estado === 'terminada' && !c.sinCliente).length,
      carreras: filas.map(c => ({ id: c.id, estado: c.estado, sinCliente: !!c.sinCliente, vehicleId: c.vehicleId, referencia: c.referencia,
        tomadaEn: c.tomadaEn, llegoEn: c.llegoEn, abordoEn: c.abordoEn, cerradaEn: c.cerradaEn })),
    });
  });

  // Su semana o su mes: horas de turno (la misma cuenta que el resto del
  // servidor) y carreras, día por día. Sólo lo suyo, maneje la unidad que maneje.
  app.get('/mi-carrera/periodo', conductor, (req, res) => {
    const dias = Number(req.query.dias || 7);
    if (![7, 30].includes(dias)) return res.status(400).json({ error: 'El periodo es de 7 o 30 días' });
    const yo = req.conductor.unitId, p2 = (x) => String(x).padStart(2, '0'), ahora = Date.now();
    const clave = (t) => { const d = new Date(t); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
    const inicio = new Date(new Date().setHours(0, 0, 0, 0)); inicio.setDate(inicio.getDate() - dias + 1);
    const porDia = [];
    for (let i = 0; i < dias; i++) {
      const a = new Date(inicio), b = new Date(inicio); a.setDate(a.getDate() + i); b.setDate(b.getDate() + i + 1);
      porDia.push({ dia: clave(a), segundos: Math.max(0, Math.round(horasDe(yo, a.getTime(), Math.min(b.getTime(), ahora)))), terminadas: 0 });
    }
    const filaDe = new Map(porDia.map(f => [f.dia, f]));
    let sinCliente = 0;
    for (const c of q.deLaPersona.all(yo, req.conductor.companyId, inicio.getTime())) {
      if (c.sinCliente) sinCliente++;
      else if (c.estado === 'terminada') { const f = filaDe.get(clave(c.tomadaEn)); if (f) f.terminadas++; }
    }
    const n = Object.fromEntries(q.ofertasDePersona.all(yo, inicio.getTime()).map(f => [f.respuesta, f.n]));
    const suma = (k) => porDia.reduce((s, f) => s + f[k], 0);
    res.json({ dias: porDia, segundos: suma('segundos'), terminadas: suma('terminadas'), sinCliente,
      dejadas: n.deja || 0, sinContestar: n.vencida || 0, soltadas: n.soltada || 0,
      nombre: req.conductor.name, alias: req.conductor.alias || null });
  });

  app.post('/mi-carrera/terminar', conductor, (req, res) => {
    const pedida = req.body?.carreraId == null ? null : Number(req.body.carreraId);
    if (pedida !== null) {
      const c = Number.isSafeInteger(pedida) ? q.carrera.get(pedida) : null;
      if (!c || c.vehicleId !== req.unidad) return res.status(404).json({ error: 'Esa carrera no existe' });
      if (c.estado === 'terminada') return res.json({ ok: true, repetida: true, libre: !ocupada(req.unidad) });
      if (c.estado !== 'tomada') return res.status(409).json({ error: MOTIVO[c.estado] || `Esta carrera ya está ${c.estado}`, motivo: c.estado });
    }
    const c = q.tomadaDe.get(req.unidad);
    if (!c) return res.status(409).json({ error: 'No tienes ninguna carrera en curso', motivo: 'ninguna' });
    if (!tieneElMando(req, c.conductorId)) return res.status(409).json({ error: SIN_MANDO, motivo: 'mando' });
    if (req.body?.sinCliente === true && !c.abordoEn) q.sinCliente.run(c.id);
    q.cerrar.run('terminada', Date.now(), c.id);
    q.desmarcar.run(req.unidad);
    q.alFinal.run(req.unidad, Date.now());
    anotar('carrera_terminada', req.conductor.unitId, c, req.unidad);
    avisarCentral(c.id);
    emitirEstado(c.routeId);
    res.json({ ok: true, libre: true });
  });

  app.post('/disponible', conductor, (req, res) => {
    if (typeof req.body?.libre !== 'boolean') return res.status(400).json({ error: 'Falta decir si estás libre' });
    const u = units.get(req.unidad);
    if (!tieneElMando(req, u && u.choferId)) return res.status(409).json({ error: SIN_MANDO, motivo: 'mando' });
    if (req.body.libre) {
      if (q.tomadaDe.get(req.unidad)) return res.status(409).json({ error: 'Primero termina la carrera que tomaste', motivo: 'tomada' });
      q.desmarcar.run(req.unidad); q.entrarACola.run(req.unidad, Date.now());
    } else { q.marcar.run(req.unidad, Date.now()); if (!q.tomadaDe.get(req.unidad)) q.dejarCola.run(req.unidad); }
    if (u) emitirEstado(u.routeId);
    res.json({ ok: true, libre: req.body.libre });
  });

  // ─── LO QUE USA index.js ───────────────────────────────────
  // La unidad salió de turno (o a almorzar): la carrera que le estaba sonando
  // vuelve a la central sin esperar a que venza. Y «ocupada» no pasa de un
  // turno a otro. La carrera TOMADA no se toca: hay un cliente esperando, y la
  // central la ve y la cancela.
  function alCambiarPresencia(vehicleId, estado) {
    if (estado === 'ruta') { if (despacha(vehicleOf(vehicleId)?.routeId)) q.entrarACola.run(vehicleId, Date.now()); return; }
    const o = q.vivaDeUnidad.get(vehicleId);
    if (o) soltar(o, 'retirada');
    q.dejarCola.run(vehicleId);
    if (estado === 'fuera') q.desmarcar.run(vehicleId);
  }

  // Las unidades del `state`, con `libre`. Para una empresa de ruta devuelve
  // la MISMA lista: su estado no lleva ni un campo de más.
  function conLibre(routeId, unidades) {
    if (!modalidadDeEmpresa(routeOf(routeId)?.companyId).despacha) return unidades;
    return unidades.map(u => ({ ...u, libre: !ocupada(u.unitId) }));
  }

  const despacha = (routeId) => modalidadDeEmpresa(routeOf(routeId)?.companyId).despacha;
  // Dónde anda cada compañero no es asunto del conductor: su pantalla recibe
  // sólo su unidad. La central, todas. En una empresa de ruta no cambia nada:
  // ahí la app del chofer vive de ver a las de adelante y atrás.
  function estadoPara(perfil, estado) {
    if (!despacha(estado.routeId) || perfil?.role === 'dispatch' || perfil?.role === 'manager') return estado;
    const mia = perfil?.vehicleId;
    return { ...estado, units: estado.units.filter(u => u.unitId === mia), gaps: {} };
  }

  // Al arrancar: lo que venció con el servidor apagado se cierra, y lo que
  // sigue en plazo recupera su alarma.
  for (const o of q.vivas.all()) {
    if (o.venceEn > Date.now()) ponerAlarma(o);
    else if (soltarOferta(o, 'vencida') && (q.sola.run(0, o.carreraId, 0), true)) anotar('carrera_vencida', 'sistema', q.carrera.get(o.carreraId), o.vehicleId);
  }

  // La voz de un cliente no se guarda más de lo que hace falta
  const limpiarAudio = () => {
    try { q.limpiarAudio.run(Date.now() - AUDIO_GUARDA_MS); }
    catch (e) { console.error('Carreras: no se pudo borrar la voz vencida:', e.message); }
  };
  limpiarAudio();
  setInterval(limpiarAudio, Math.min(10 * 60_000, Math.max(1000, AUDIO_GUARDA_MS))).unref();

  return { modalidadDeEmpresa, alCambiarPresencia, conLibre, despacha, estadoPara, codigoAjeno, llevandoDe, esTituloDeUnidad, empresaDespacha };
}

module.exports = { montarCarreras, AUDIO_MAX, REFERENCIA_MAX };
