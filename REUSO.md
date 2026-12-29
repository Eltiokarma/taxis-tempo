# Qué viene de Micros Tempo y qué no

La vara es `manual/`. Lo que allá ya está probado en la calle se reusa; lo que
depende de una ruta fija no tiene sentido en taxi ni mototaxi.

| En Micros Tempo | En taxi y mototaxi | Dónde |
|---|---|---|
| Ingreso, sesión, claves, bloqueo por intentos | Se reusa igual | servidor |
| Puerta antes del turno | Se adapta: unidad, señal, ubicación y probar el sonido | `conductor.html` |
| Presencia: en ruta, ausente, fuera | Se reusa; «ausente» no recibe carreras | servidor |
| SOS deslizable, «qué pasó», «no salió», atendido | Se reusa el servidor; la pantalla es nueva con las mismas reglas | ambas |
| Chat y voz con la central | Se reusa el servidor; en el conductor queda un solo hilo, no tres pestañas | ambas |
| Teléfonos de emergencia, marca y logo | Se reusa (`/marca`) | ambas |
| Día y noche | Se adapta: se copian los colores y se agrega «automática» | `carreras-comun.*` |
| Mapa propio de la ciudad, claro y oscuro | Se reusa | `carreras-comun.js` |
| Lista de unidades, ficha, chat por unidad | Se adapta: la lista dice qué hace cada una con su carrera | `carreras.html` |
| Registro de unidades y personas | Se reusa el servidor; la pantalla es nueva | `empresa.html` |
| Alta desde una planilla | El servidor ya sirve; falta el botón | — |
| Resumen del día y hoja para Excel | Se adapta: carreras en vez de vueltas | `carreras.html` |
| Brechas, «apura» y «espera» | Se descarta: no hay fila | — |
| Vueltas, trazados, variantes, paraderos | Se descarta: no hay ruta | — |
| Cobrador, relevo de cobrador | Se descarta | — |
| Fotos en el chat | Todavía no: manejando nadie saca una foto. Si llega una, se avisa | — |
| App nativa | Todavía no | — |
