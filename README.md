# VisorCTC

**VisorCTC** es una aplicación web para la visualización y operación de sistemas videográficos de enclavamientos ferroviarios. Incluye un pequeña aplicación de back-end para Control de Tráfico Centralizado.

## Sistema Videográfico

* Interfaz web desarrollada con React.
* Panel videográfico basado en un SVG interactivo creado con Inkscape.
* Extensiones de Inkscape para generación de tramos de vía, agujas y cruzamientos.
* Posibilidad de introducir órdenes por medio de teclado o ratón.
* Vista previa de rutas: con un mando de ruta a medio introducir (`I`, `R` o `M` y la señal de inicio), los destinos posibles se enmarcan (verde para itinerario y rebase, azul para maniobra) y, al pasar el ratón sobre uno, se colorean las secciones de su ruta.
* Opciones de usuario (botón *Opciones*, guardadas en el navegador): *Marcar rutas posibles* activa la vista previa de rutas, y *Requerir confirmación mandos* exige confirmar el mando (Intro, clic derecho o *Ejecutar*); desactivada, el mando se envía al pulsar su última parte (los mandos `I`, `R`, `M` y `ER` tienen dos partes: señal de inicio y destino; el resto, una). Ambas están activadas por defecto.
* Uso en móviles: las barras se adaptan a pantallas pequeñas y el videográfico empieza ajustado al alto del panel. Se desplaza con un dedo y se amplía con dos (también en *Opciones*); la pulsación larga sobre un elemento abre su menú de mandos, y un toque sobre una zona, el suyo. El registro muestra solo la última línea; al tocarlo se despliega. Con el móvil apaisado, la barra de mandos queda oculta debajo del videográfico: aparece al deslizar hacia arriba, o por sí sola si hay un mando especial pendiente de confirmar. Mientras está oculta, una tira muestra el mando a medio introducir y, durante unos segundos, el último mensaje del registro; al tocarla aparece la barra.
* Modificación dinámica del SVG del panel en función del estado de cada componente del enclavamiento.

## Control de Tráfico Centralizado
* Backend desarrollado en Node.js
* Front-end de comunicaciones con Remotas de enclavamientos
* Servidor web para sistema videográfico (archivos estáticos y WebSocket de comunicación)
* Numerador de trenes (en desarrollo)
* Enrutador: establecimiento automático de rutas según el número de tren

## Normativa

El diseño y funcionamiento del panel videográfico siguen las especificaciones establecidas por **Adif**, conforme a las siguientes normas:

* **NAS816** – Sistemas videográficos para enclavamientos y telemandos.
* **NAS831** – Catálogo estándar de indicaciones para las comunicaciones entre CTC y enclavamiento de Adif mediante uso de protocolos TCP/IP.

## Instalación

Clonar el repositorio:

```bash
git clone https://github.com/cesarBLG/VisorCTC.git
cd VisorCTC
```

Instalar las dependencias:

```bash
npm install
```

## Ejecución en desarrollo

Iniciar el servidor de desarrollo:

```bash
npm run dev
```

Una vez iniciado, la aplicación estará disponible en la dirección indicada por Vite (habitualmente `http://localhost:5173`).

Para usar un fichero de configuración distinto de `config/ctc.json`, se le pasa tras `--`:

```bash
npm run dev -- config/mi_ctc.json
```

Con bandas de regulación, la banda que se muestra se elige con el selector de la barra superior, a la derecha del botón de usuario.

## Generación de la versión de producción

Compilar la aplicación del sistema videográfico:

```bash
npm run build
```

Iniciar el backend del CTC:
```bash
node server.js
```

## Configuración (config/ctc.json)

El servidor lee su configuración desde **`config/ctc.json`** por defecto. Si se quiere usar otra, se puede pasar la ruta al archivo como primer argumento:

```bash
node server.js config/mi_ctc.json
```

### Campos del fichero de configuración

| Campo | Descripción | Valor por defecto (si falta) |
| --- | --- | --- |
| `MQTT.Host` | URL del broker MQTT al que conectarse, con el protocolo incluido. | `mqtt://localhost:1883` |
| `Layout` | Ruta del SVG del panel videográfico de la banda `principal` (nombre visible *Principal*), que regula todas las dependencias. Se recarga automáticamente cuando cambia en disco. | `config/layout.svg` si no hay `Bandas`; si las hay, no hay banda `principal` |
| `Bandas` | Bandas de regulación. Cada clave es el nombre de la banda (letras, dígitos, `-` o `_`; no `api` ni `assets`, ni `principal` si hay `Layout`) y su valor indica el SVG de la banda en `Layout`, su nombre visible en `Nombre` (pestaña del navegador `CTC - <Nombre>` y selector de bandas; por defecto, la clave) y, en `Dependencias`, los IDs de las dependencias (estaciones) que regula. | Sin bandas |
| `Zonas` | Zonas de control que se asignan a los operadores (ver más abajo). | Sin zonas: cualquier puesto puede mandar sobre todo |
| `Usuarios` | Ruta del fichero de usuarios (ver *Usuarios y roles*). | `usuarios.txt` en la carpeta del fichero de configuración |
| `RolInvitado` | Rol de los usuarios invitados: `Espectador`, `Operador` o `Supervisor`. | `Espectador` |
| `Numerador` | Activa el numerador de trenes del CTC. | Desactivado |
| `Enrutador` | Ruta del fichero JSON del enrutador (ver *Enrutador*). Requiere `Numerador`. | Sin enrutador |
| `ENCEs` | Array con las rutas de los ficheros JSON de configuración de topología de cada enclavamiento. | Vacío (`[]`) |

### Ejemplo

```json
{
  "MQTT": {
    "Host": "mqtt://localhost:1883"
  },
  "Layout": "config/layout.svg",
  "ENCEs": [
    "config/config_MY.json",
    "config/config_MT.json",
    "config/config_MA.json",
    "config/config_DP.json",
    "config/config_BP.json"
  ]
}
```

### Bandas de regulación

Para dividir el CTC en varias bandas de regulación, cada una con su propio panel:

```json
{
  "MQTT": {
    "Host": "mqtt://localhost:1883"
  },
  "Bandas": {
    "norte": { "Layout": "config/norte.svg", "Dependencias": ["MY", "MT"] },
    "sur": { "Layout": "config/sur.svg", "Dependencias": ["MA", "DP", "BP"] }
  },
  "ENCEs": [
    "config/config_MY.json",
    "config/config_MT.json"
  ]
}
```

El cliente se sirve en la raíz (`http://<servidor>:8080/`) y la banda mostrada se elige con el selector de la barra superior, a la derecha del botón de usuario (si solo hay una banda, no aparece). La banda elegida queda en la dirección (`/?banda=<nombre>`, para guardarla como marcador) y el navegador la recuerda para la próxima vez. Las direcciones antiguas `/<nombre>/` redirigen a `/?banda=<nombre>`.

La API de cada banda (SVG, listas de CVs, contadores de ejes y rutas) está en `/api/bandas/<nombre>/`, y la lista de bandas en `/api/bandas`. El WebSocket es `/api?banda=<nombre>`.

Cada banda muestra solo los CVs y contadores de ejes de sus `Dependencias`: un contador de ejes aparece si lo usa algún CV de esas dependencias. Una banda sin `Dependencias` (o la banda `principal`) muestra los de todas. Si una dependencia de la lista no aparece en ningún fichero de `ENCEs`, se avisa al arrancar. Todas las bandas comparten la conexión MQTT, el estado de las remotas y el numerador de trenes.

### Zonas de control

Las órdenes y la numeración manual solo se aceptan del usuario que controla la zona del elemento, desde un puesto (cliente) cuya banda contiene la zona:

```json
"Zonas": {
  "OR": {},
  "GZ": { "Dependencias": ["GZ", "BS"] },
  "X": { "Nombre": "XXX", "Elementos": ["CL:A1", "CL:S2"] }
}
```

* Una zona sin `Dependencias` ni `Elementos` controla la dependencia con su mismo ID.
* `Dependencias`: dependencias completas de la zona. `Elementos`: elementos sueltos (`"DEP:ID"`: agujas, bloqueos, señales…), que pertenecen a esa zona aunque su dependencia esté en otra.
* `Nombre`: mnemónico del indicador (por defecto, el ID de la zona).
* Los elementos que no pertenecen a ninguna zona no tienen restricción.

Una banda contiene las zonas que tocan alguna de sus dependencias. El control de las zonas es de los usuarios (ver *Usuarios y roles*), no de los puestos:

* Al entrar un puesto de un `Supervisor` u `Operador`, toma todas las zonas de su banda libres u ofrecidas a todos o a su usuario.
* Con el botón derecho sobre el indicador de una zona:
  * **Tomar zona**: una zona libre, u ofrecida a todos o a este usuario.
  * **Ceder zona** / **Ceder a ▸ *supervisor***: un `Operador` ofrece una zona propia a todos o a un `Supervisor` activo concreto.
  * **Ofrecer a todos** / **Ofrecer a ▸ *usuario***: un `Supervisor` ofrece una zona propia a todos o a un `Operador` o `Supervisor` activo concreto.
  * Un usuario está activo si tiene algún puesto conectado en una banda que contiene la zona.
  * **Retirar zona**: un `Supervisor` toma por la fuerza una zona controlada por otro usuario (incluso otro `Supervisor`).
  * **Anular oferta**: quien controla la zona retira la oferta.
* Quien ofrece una zona la sigue controlando hasta que un destinatario la toma.
* Un mismo usuario puede abrir puestos en distintas bandas; controla sus zonas desde cualquiera de sus puestos cuya banda las contenga. Cuando no le queda ningún puesto conectado en una banda que contenga la zona, la zona queda libre.

Indicadores en la parte superior de la ventana:

* Fondo: negro, no controlada por este usuario; rojo, controlada; azul, cedida por este usuario, que aún la controla; naranja, ofrecida a este usuario (o a todos).
* El menú y la descripción emergente de la zona indican quién la controla y a quién está ofrecida.
* Mnemónico amarillo intermitente: sin comunicación con algún enclavamiento de la zona (`DEP_DAT` ≠ 1).
* Barra superior, numeración: verde si `Numerador` está activado y negro si no. Barra inferior, enrutamiento: verde con el enrutador activo en la zona y negro si no (manual).

Las respuestas de órdenes (mando especial pendiente) solo llegan a los puestos que controlan la zona.

### Enrutador

El enrutador pide rutas automáticamente cuando un tren ocupa un CV *disparador*, según el número de tren que le da el numerador:

```json
{
  "Disparadores": [
    {
      "CVs": ["HM:CV120", "BS:CV100", "BS:CVE'2", "BS:CV06"],
      "Reglas": [
        { "Tren": "18\\d\\d[02468]", "Rutas": ["I BS E2 AR2"] },
        { "Tren": "\\d*[02468]", "Sentido": "Par", "Rutas": ["I BS E2 GZ2", "I BS E2 AR2"] }
      ]
    }
  ]
}
```

* `CVs`: un CV (`"DEP:CV"`) o una lista; todos disparan las mismas reglas.
* `Reglas`: se toma la primera que coincide con el tren. `Tren` es una expresión regular que debe abarcar el número completo; `Sentido`, `Par` o `Impar`. Sin ninguno de los dos, la regla vale para cualquier tren.
* `Condiciones` (opcional): lista de condiciones de horario que deben cumplirse antes de pedir la ruta: `{ "Tipo": "Llegada" | "Salida" | "Aproximación" | "HoraSalida", "Estación": "BS", "Tren": "18001" }` (sin `Tren`, el propio tren). Aún no hay seguimiento de horarios, así que por ahora son siempre falsas. Una vez cumplidas, la petición sigue aunque dejen de cumplirse.
* `Rutas`: mandos de ruta por orden de prioridad. Se pide cada uno hasta que el enclavamiento lo acepta, lo rechaza o pasan 5 s sin respuesta; si no se acepta ninguno, se vuelve a empezar a los 10 s. Si la ruta necesita mando especial, se anula (`BL`) y cuenta como rechazada.
* Aceptada una ruta, no se pide otra para ese tren aunque pase a otro CV del disparador. Si el tren sale de todos los CVs del disparador, sus peticiones se cancelan.
* Si dos trenes pueden pedir el mismo destino, tiene prioridad el que entró antes en el disparador: el otro no pide ese destino hasta que el primero tenga ruta.

En cada zona en la que empieza alguna ruta del enrutador, este está activo al arrancar (barra inferior verde) y quien controla la zona puede desactivarlo y activarlo desde el menú de la zona. Con la zona desactivada, sus rutas no se piden. Las rutas que no pertenecen a ninguna zona (o si no hay zonas) se piden siempre. Las órdenes del enrutador no dependen de qué usuario controle la zona, y sus respuestas no se muestran en los puestos; las rutas aceptadas y los trenes sin ruta aparecen en el registro.

### Usuarios y roles

Cada puesto actúa como un usuario con uno de estos roles:

* `Supervisor`: manda y numera en sus zonas, ofrece las suyas a todos o a usuarios concretos y retira zonas a cualquiera.
* `Operador`: manda y numera en sus zonas, toma zonas libres u ofrecidas y cede las suyas (a todos o a un `Supervisor`).
* `Espectador`: solo visualización; no puede tomar zonas, enviar órdenes ni numerar trenes.

Al conectarse sin sesión, cada puesto recibe un usuario invitado temporal distinto (`Invitado 1`, `Invitado 2`…) con el rol `RolInvitado` (por defecto `Espectador`). El usuario y su rol se muestran en la barra superior; pulsando sobre ellos se abre un menú con:

* *Cambiar de usuario*: entrar como otro usuario con su contraseña.
* *Cambiar contraseña* (usuarios registrados): pide la contraseña actual. Cierra las demás sesiones del usuario (no sus puestos ya conectados).
* *Gestionar operadores* (`Supervisor`): lista los usuarios `Operador`, permite crear otros nuevos y eliminarlos. Los puestos conectados de un operador eliminado pasan a ser invitados y sus zonas quedan libres.
* *Cerrar sesión* (usuarios registrados): volver a invitado.

Los usuarios registrados se guardan en el fichero `Usuarios` (por defecto `config/usuarios.txt`), una línea por usuario `nombre:Rol:salt:hash` (contraseña con *scrypt* y sal aleatoria). El fichero se lee en cada entrada y conexión, así que los cambios se aplican sin reiniciar el servidor. Se gestiona con:

```bash
node usuarios.js alta <usuario> <Supervisor|Operador|Espectador> [fichero]   # añadir o cambiar contraseña/rol
node usuarios.js baja <usuario> [fichero]
node usuarios.js lista [fichero]
```

La contraseña se pide por teclado (o se lee de la entrada estándar). Al entrar, el servidor guarda una cookie de sesión firmada, válida 12 horas y común a todas las bandas, para no tener que volver a identificarse. La clave de firma se crea en `sesiones.key`, junto al fichero de usuarios; borrarla cierra todas las sesiones. Cambiar la contraseña de un usuario o darlo de baja cierra también sus sesiones.

El puerto del servidor (8080 por defecto) se puede cambiar con la variable de entorno `PORT`.
