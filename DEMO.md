# Demo del modo despacho (taxi y mototaxi)

Se puede ver de dos maneras: en una dirección de internet, sin instalar nada, o
en tu computadora.

## En internet, con Railway

Un solo servicio que se arma solo: el servidor y, a su lado, las dos flotas
inventadas. Al abrir la dirección sale una página con los enlaces.

- **Repositorio y rama:** este, rama `claude/modo-despacho-1`.
- **Root Directory:** la raíz, vacío. El arranque ya está en `railway.json`.
- **Volumen:** no hace falta. En cada despliegue la demo empieza de cero.
- **Un servicio aparte.** Nunca el de una empresa de verdad.

| Variable | Valor |
|---|---|
| `MODO` | `demo` |
| `DEMO_DESPACHO` | `1` |
| `DEMO_CLAVE` | La clave de todas las cuentas de la demo, de 8 letras o más. Invéntala ahí; no la escribas en el repositorio |
| `GEOAPIFY_API_KEY` | La clave del mapa. Sin ella todo funciona, pero sin calles |

Nada más: `PORT` la pone Railway, y la hora de Perú ya viene puesta. Después, en
Settings → Networking, «Generate Domain» da la dirección. Tarda unos segundos en
llenarse de unidades.

| | Central | Conductor | Gerencia |
|---|---|---|---|
| Taxi | `DEMO-TAXI-CENTRAL` | `U-01` | `DEMO-TAXI-GERENTE` |
| Mototaxi | `DEMO-MOTO-CENTRAL` | `M-01` | `DEMO-MOTO-GERENTE` |

Ahí el conductor aparece quieto en Juliaca, estés donde estés, y no pide la
ubicación. En Vercel no puede ir: el servidor mantiene conexiones abiertas y una
base en disco.

## En tu computadora

Una central con doce unidades inventadas que se mueven por Juliaca y contestan
solas. Corre entera en tu computadora, con una base aparte. Necesita
[Node 22](https://nodejs.org). Los comandos son para **CMD de Windows**.

**Una sola vez**, en la carpeta del proyecto:

```bat
cd server
npm ci
cd ..
```

**Ventana 1, el servidor.** Cambia `una-clave-larga` por otra. La clave del mapa
es gratis en myprojects.geoapify.com; sin ella el fondo sale gris y lo demás
funciona igual.

```bat
set MODO=demo
set TZ=America/Lima
set DB_FILE=%CD%\demo.db
set DISPATCH_PASSWORD=una-clave-larga
set GEOAPIFY_API_KEY=tu-clave-del-mapa
node server\index.js
```

**Ventana 2, la flota.** Desde la misma carpeta y con la misma base. Al arrancar
muestra los usuarios y la clave.

```bat
set DB_FILE=%CD%\demo.db
node herramientas\flota-despacho.js --telefono U-01
```

Para mototaxis, agrega `--tipo mototaxi`: la unidad reservada pasa a ser `M-01`.
Las dos flotas pueden correr a la vez, cada una en su ventana. Para que la clave
no cambie en cada corrida, agrega `--clave la-que-quieras`.

**Abre las dos pantallas** en Chrome:

- La central: http://localhost:3001/carreras.html
- El conductor: http://localhost:3001/conductor.html, con el usuario `U-01`
- La gerencia: http://localhost:3001/empresa.html

**Pruébalo así.** En el conductor, toca «Empezar turno». En la central, toca el
mapa, mantén apretado el botón, habla y suelta, y manda la carrera. De las que
contestan solas, unas la toman, otras la dejan y alguna no contesta.

El conductor aparece donde esté tu computadora. Si estás lejos de Juliaca, en
Chrome abre F12 → los tres puntos → More tools → Sensors, y escribe
-15.4950, -70.1330.

## En un celular Android de verdad

El micrófono y el GPS sólo funcionan con HTTPS o en `localhost`. Con el celular
por USB, la depuración USB activada y `adb` instalado:

```bat
adb reverse tcp:3001 tcp:3001
```

Después abre http://localhost:3001/conductor.html en el Chrome del celular.

## Para terminar

Ctrl+C en las dos ventanas. Para empezar de cero, borra `demo.db`, `demo.db-wal`
y `demo.db-shm`.
