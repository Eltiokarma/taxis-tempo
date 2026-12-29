# Estado del modo despacho

Rama `claude/modo-despacho-1`. Cómo verlo, en internet o en Windows: `DEMO.md`.

Código de origen: `Prototipo-Celular-Rastreo-01`, commit `9304daf`, con su
historial. Son dos copias: un arreglo hecho allá hay que traerlo a mano.

| Parte | Estado |
|---|---|
| Usuarios e interesados (`USUARIOS.md`) | Escrito, sin entrevistas |
| Bloque 1: tipo de empresa, carreras, central, conductor, demo | Hecho, con pruebas |
| Bloque 2: pasar sola y frenarla, reasignar, cada conductor lo suyo, el día y su hoja, tipo en el panel del creador | Hecho, con pruebas (25 unidades, dos operadoras) |
| Conductor completo: puerta, pasos de la carrera, SOS, mensajes, ausente, noche, ayuda, letrero de techo, mapa entero, sus horas y carreras de 7 y 30 días, ajustes en filas | Hecho, con pruebas |
| Central completa: carreras agrupadas, buscar unidad, mensajes, SOS con alarma, lugares, programadas, historial con filtros, atajos, noche | Hecho, con pruebas |
| Gerencia (`empresa.html`): números, unidades, conductores, marca, reglas; orden de llegada como opción | Hecho, con pruebas. Falta: quitar una unidad, mover un conductor de unidad y la planilla (el servidor ya sabe las dos últimas) |
| Demo en internet con un solo servicio | Publicada aparte; se actualiza con cada push a esta rama. Variables en `DEMO.md` |
| Marca | Logotipo en las puertas y nombre al instalarla en el celular. Íconos y página web propios: sin empezar |
| Pantalla en la app nativa | Sin empezar: el encargo la dejaba fuera |

**Pruebas propias:** `carreras`, `carreras-turno`, `carreras-ui` y `demo-web`.

**Lo que ninguna prueba cubre:** un teléfono de verdad (sonido, vibración,
pantalla prendida, sol), una persona usándola, HTTPS, y las calles del mapa: el
fondo de las pruebas es liso porque aquí no hay clave del proveedor.
