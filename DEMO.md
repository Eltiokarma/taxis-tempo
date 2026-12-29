# Demo del modo despacho (taxi y mototaxi)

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
