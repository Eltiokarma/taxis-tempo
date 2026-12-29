// Lo común de las dos pantallas del modo despacho (carreras.html y
// conductor.html): la sesión, los pedidos, el mapa y los dibujos. JavaScript
// directo: esto lo abre un celular barato, y Babel en el teléfono cuesta.
//
// Las diferencias entre taxi y mototaxi llegan del servidor, en `modalidad`
// (server/modalidades.js). Acá se leen; no se pregunta por el nombre del tipo.
(function () {
  'use strict';

  // Abierta sin red, config.js no llega (nunca se cachea) y realtime.js se iría
  // al servidor que trae escrito. Estas pantallas hablan sólo con el suyo; por
  // eso este archivo se carga ANTES que realtime.js.
  if (!window.REALTIME_SERVER_URL) window.REALTIME_SERVER_URL = location.origin.replace(/^http/, 'ws');

  const JULIACA = [-15.4950, -70.1330];

  // ─── Pedidos ───────────────────────────────────────────────
  // `e.status` 0 es que no hubo respuesta: puede haber llegado o no
  async function api(metodo, ruta, token, cuerpo, ms = 8000) {
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), ms);
    let res;
    try {
      res = await fetch(ruta, {
        method: metodo, signal: corte.signal, cache: 'no-store',
        headers: { ...(cuerpo ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      });
      const datos = await res.json().catch(() => null);
      if (!res.ok) throw Object.assign(new Error((datos && datos.error) || 'No se pudo'), { status: res.status, datos });
      if (!datos) throw Object.assign(new Error('Respuesta incompleta'), { status: 0 });
      return datos;
    } catch (e) {
      if (e.status !== undefined) throw e;
      throw Object.assign(new Error('Sin conexión con el servidor'), { status: 0 });
    } finally { clearTimeout(reloj); }
  }

  // Un enlace puede traer con quién entrar (`?usuario=U-01`): llena la puerta, y
  // la sesión guardada de otra cuenta no se le adelanta.
  const PEDIDO = (new URLSearchParams(location.search).get('usuario') || '').trim().toUpperCase().slice(0, 40);
  const sesion = (clave) => ({
    leer() { try { const d = JSON.parse(localStorage.getItem(clave) || 'null'); return PEDIDO && d && d.unitId !== PEDIDO ? null : d; } catch { return null; } },
    guardar(d) { try { localStorage.setItem(clave, JSON.stringify(d)); } catch {} },
    borrar() { try { localStorage.removeItem(clave); } catch {} },
  });

  // La puerta. `alEntrar` recibe lo que contestó el login, y puede tirar un
  // Error con el texto que se muestra.
  function ingreso(caja, { titulo, alEntrar, aviso }) {
    caja.innerHTML = `<form novalidate>
      <h1 class="titular"></h1>
      <label>Usuario <input name="usuario" autocomplete="username" autocapitalize="characters" spellcheck="false"></label>
      <label>Contraseña <input name="clave" type="password" autocomplete="current-password"></label>
      <div class="error" role="alert" hidden></div>
      <button class="primario">Entrar</button></form>`;
    const f = caja.querySelector('form'), error = caja.querySelector('.error'), boton = caja.querySelector('button');
    caja.querySelector('h1').textContent = titulo;
    if (PEDIDO) f.usuario.value = PEDIDO;
    const decir = (t) => { error.textContent = t || ''; error.hidden = !t; };
    decir(aviso);
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (boton.disabled) return;
      decir(''); boton.disabled = true; boton.textContent = 'Entrando…';
      try { await alEntrar(await api('POST', '/auth/login', null, { user: f.usuario.value.trim(), password: f.clave.value })); }
      catch (e) { if (e instanceof TypeError || e instanceof ReferenceError) console.error(e); decir(e.message); }
      finally { boton.disabled = false; boton.textContent = 'Entrar'; }
    });
  }

  // ─── Dibujos ───────────────────────────────────────────────
  const trazo = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  // `modalidad.icono` elige uno de estos
  const VEHICULOS = {
    auto: trazo('<path d="M3 16v-3l2-1 2-5h9l3 5 2 1v3h-2M9 16h6M3 16h2"/><circle cx="7" cy="16.5" r="2"/><circle cx="17" cy="16.5" r="2"/>'),
    mototaxi: trazo('<path d="M8 17V6h9q3 4 3 9M8 6 4 13M4 15l0-2h4M8 12h12"/><circle cx="4.5" cy="17.5" r="2"/><circle cx="18" cy="17.5" r="2"/><path d="M8 17h8"/>'),
  };
  const DIBUJO = {
    persona: trazo('<circle cx="12" cy="7" r="4" fill="currentColor"/><path d="M4 21q0-8 8-8t8 8z" fill="currentColor"/>'),
    pausa: trazo('<path d="M8 5v14M16 5v14" stroke-width="4"/>'),
    duda: trazo('<path d="M8 9q0-4 4-4t4 4q0 3-4 4v2M12 19v.2" stroke-width="2.8"/>'),
    altavoz: trazo('<path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path d="M16.5 8.5q3 3.5 0 7M19 6q5 6 0 12"/>'),
    microfono: trazo('<rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5 11q0 7 7 7t7-7M12 18v3"/>'),
  };
  const ESTADOS = {
    libre: { uno: 'libre', varios: 'libres' }, ocupada: { uno: 'ocupada', varios: 'ocupadas', dibujo: 'persona' },
    ausente: { uno: 'ausente', varios: 'ausentes', dibujo: 'pausa' }, sinsenal: { uno: 'sin señal', varios: 'sin señal', dibujo: 'duda' },
  };
  // Lo que no se sabe pesa más que lo que se supo: sin señal, ni «libre» vale
  const estadoDe = (u) => u.sinSenal ? 'sinsenal' : u.presencia === 'ausente' ? 'ausente' : u.libre === false ? 'ocupada' : 'libre';
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fichaUnidad = (estado, texto, modalidad, extra = '') =>
    `<span class="uni ${estado} ${extra}">${ESTADOS[estado].dibujo ? DIBUJO[ESTADOS[estado].dibujo] : (VEHICULOS[modalidad.icono] || VEHICULOS.auto)}<span>${esc(texto)}</span></span>`;
  const distancia = (m) => m == null ? '' : m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;

  // ─── El mapa ───────────────────────────────────────────────
  // La misma cascada que Prototipo.html (`CapaCascada`): donde hay mapa propio
  // sale de este servidor, y si una cuadra falla la cubre el proveedor.
  const ZONAS = window.TILES_ZONAS || {};
  function zonaDe(c) {
    const n = 2 ** c.z, lon = (c.x + 0.5) / n * 360 - 180;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (c.y + 0.5) / n))) * 180 / Math.PI;
    return Object.keys(ZONAS).find(id => {
      const z = ZONAS[id];
      return c.z >= z.zooms[0] && c.z <= z.zooms[1] && lon >= z.bbox[0] && lon <= z.bbox[2] && lat >= z.bbox[1] && lat <= z.bbox[3];
    }) || null;
  }
  function crearMapa(caja, opciones = {}) {
    const mapa = L.map(caja, { center: JULIACA, zoom: 15, zoomControl: false, ...opciones });
    mapa.attributionControl.setPrefix(false);
    const Cascada = L.TileLayer.extend({
      getTileUrl(c) {
        const id = zonaDe(c);
        if (!id) return L.TileLayer.prototype.getTileUrl.call(this, c);
        const v = ZONAS[id].versiones && ZONAS[id].versiones.claro;
        return `/tiles/xyz/${id}/claro${v ? '/v' + v : ''}/${c.z}/${c.x}/${c.y}.png`;
      },
      createTile(c, listo) {
        const t = L.TileLayer.prototype.createTile.call(this, c, listo);
        if (zonaDe(c)) {
          const socorro = L.TileLayer.prototype.getTileUrl.call(this, c), alFallar = t.onerror;
          t.onerror = function (e) { if (t.src === socorro) return alFallar && alFallar.call(this, e); t.src = socorro; };
        }
        return t;
      },
    });
    new Cascada(`https://maps.geoapify.com/v1/tile/positron/{z}/{x}/{y}{r}.png?apiKey=${window.TILES_KEY || ''}`, {
      maxZoom: 19,
      attribution: '<a href="https://www.geoapify.com/">Geoapify</a> · © OpenMapTiles · © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(mapa);
    return mapa;
  }
  const marcaCliente = (donde) => L.marker(donde, {
    zIndexOffset: 2000, keyboard: false, interactive: false,
    icon: L.divIcon({ className: 'marca-cliente', iconSize: [38, 48], iconAnchor: [19, 46],
      html: '<svg width="38" height="48" viewBox="0 0 38 48"><path d="M19 46Q3 29 3 19a16 16 0 0 1 32 0q0 10-16 27z" fill="#1668C4" stroke="#fff" stroke-width="3"/><circle cx="19" cy="15" r="4.5" fill="#fff"/><path d="M10.5 27q0-7 8.5-7t8.5 7z" fill="#fff"/></svg>' }),
  });
  const marcaUnidad = (donde, html) => L.marker(donde, { keyboard: false, interactive: false,
    icon: L.divIcon({ className: 'marca-unidad', html }) });

  // El plazo lo dice el servidor en milisegundos que RESTAN; acá se cuenta con
  // el reloj monótono, que no salta si el teléfono corrige la hora.
  const plazo = (restanMs, esperaMs) => {
    const fin = performance.now() + restanMs;
    return { restan: () => Math.max(0, fin - performance.now()), parte: () => Math.max(0, Math.min(1, (fin - performance.now()) / esperaMs)) };
  };

  // Abre rápido y sin red. Si falla, la página anda igual.
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/service-worker.js').catch(() => {}));

  window.Carreras = { api, sesion, ingreso, VEHICULOS, DIBUJO, ESTADOS, estadoDe, esc, fichaUnidad, distancia, crearMapa, marcaCliente, marcaUnidad, plazo };
})();
