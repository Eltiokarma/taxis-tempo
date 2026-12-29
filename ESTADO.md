# Estado del modo despacho

Rama `claude/modo-despacho-1`. Cómo verlo, en internet o en Windows: `DEMO.md`.

Código de origen: `Prototipo-Celular-Rastreo-01`, commit `9304daf`, con su
historial. Son dos copias: un arreglo hecho allá hay que traerlo a mano.

| Parte | Estado |
|---|---|
| Usuarios e interesados (`USUARIOS.md`) | Escrito, sin entrevistas |
| Bloque 1: tipo de empresa, carreras, central, conductor, demo | Hecho, con pruebas |
| Bloque 2: pasar sola y frenarla, reasignar, cada conductor lo suyo, el día y su hoja, tipo en el panel del creador | Hecho, con pruebas (25 unidades, dos operadoras) |
| Demo en internet con un solo servicio | Lista para desplegar, sin desplegar. Variables en `DEMO.md` |
| Marca y página web | Sin empezar: el encargo las dejaba fuera |
| Pantalla en la app nativa | Sin empezar: el encargo la dejaba fuera |

**Pruebas propias:** `carreras`, `carreras-turno`, `carreras-ui` y `demo-web`.

**Lo que ninguna prueba cubre:** un teléfono de verdad (sonido, vibración,
pantalla prendida, sol), una persona usándola, HTTPS, y las calles del mapa: el
fondo de las pruebas es liso porque aquí no hay clave del proveedor.
