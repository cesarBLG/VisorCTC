# VisorCTC

**VisorCTC** es una aplicación web para la visualización y operación de sistemas videográficos de enclavamientos ferroviarios. Incluye un pequeña aplicación de back-end para Control de Tráfico Centralizado.

## Sistema Videográfico

* Interfaz web desarrollada con React.
* Panel videográfico basado en un SVG interactivo creado con Inkscape.
* Extensiones de Inkscape para generación de tramos de vía, agujas y cruzamientos.
* Posibilidad de introducir órdenes por medio de teclado o ratón.
* Vista previa de rutas: con un mando de ruta a medio introducir (`I`, `R` o `M` y la señal de inicio), los destinos posibles se enmarcan (verde para itinerario y rebase, azul para maniobra) y, al pasar el ratón sobre uno, se colorean las secciones de su ruta.
* Opciones de usuario (botón *Opciones*, guardadas en el navegador): *Marcar rutas posibles* activa la vista previa de rutas, y *Requerir confirmación mandos* exige confirmar el mando (Intro, clic derecho o *Ejecutar*); desactivada, el mando se envía al pulsar su última parte (los mandos `I`, `R`, `M` y `ER` tienen dos partes: señal de inicio y destino; el resto, una). Ambas están activadas por defecto.
* Modificación dinámica del SVG del panel en función del estado de cada componente del enclavamiento.

## Control de Tráfico Centralizado
* Backend desarrollado en Node.js
* Front-end de comunicaciones con Remotas de enclavamientos
* Servidor web para sistema videográfico (archivos estáticos y WebSocket de comunicación)
* Numerador de trenes (en desarrollo)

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

Con bandas de regulación, cada banda está en `http://localhost:5173/<nombre>/`.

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
| `Layout` | Ruta del SVG del panel videográfico servido en la raíz (`/`). Se recarga automáticamente cuando cambia en disco. | `config/layout.svg` si no hay `Bandas`; si las hay, no se sirve panel en la raíz |
| `Bandas` | Bandas de regulación. Cada clave es el nombre de la banda (letras, dígitos, `-` o `_`; no `api` ni `assets`) y su valor indica el SVG de la banda en `Layout`, su nombre visible en `Nombre` (pestaña del navegador `CTC - <Nombre>` y lista de bandas; por defecto, la clave) y, en `Dependencias`, los IDs de las dependencias (estaciones) que regula. Cada banda se sirve en `/<nombre>/`. | Sin bandas |
| `Zonas` | Zonas de control que se asignan a los operadores (ver más abajo). | Sin zonas: cualquier puesto puede mandar sobre todo |
| `Numerador` | Activa el numerador de trenes del CTC. | Desactivado |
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

Cada banda tiene su cliente en `http://<servidor>:8080/<nombre>/`, y su API (SVG, listas de CVs, contadores de ejes y rutas, WebSocket) en `/<nombre>/api`. La raíz muestra la lista de bandas.

Cada banda muestra solo los CVs y contadores de ejes de sus `Dependencias`: un contador de ejes aparece si lo usa algún CV de esas dependencias. Una banda sin `Dependencias` (o el panel de la raíz) muestra los de todas. Si una dependencia de la lista no aparece en ningún fichero de `ENCEs`, se avisa al arrancar. Todas las bandas comparten la conexión MQTT, el estado de las remotas y el numerador de trenes.

### Zonas de control

Las órdenes y la numeración manual solo se aceptan del puesto (cliente) que controla la zona del elemento:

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

Una banda contiene las zonas que tocan alguna de sus dependencias. El primer puesto que entra en una banda toma todas sus zonas libres. Con el botón derecho sobre el indicador de una zona se puede **ceder** (ofrecer) una zona propia, o **tomar** una zona libre u ofrecida. Así se recupera también una zona propia ofrecida. Al desconectarse un puesto, sus zonas quedan libres.

Indicadores en la parte superior de la ventana:

* Fondo: negro, no controlada por este puesto; rojo, controlada; azul, cedida por este puesto, que aún la controla; naranja, ofrecida por otro puesto.
* Mnemónico amarillo intermitente: sin comunicación con algún enclavamiento de la zona (`DEP_DAT` ≠ 1).
* Barra superior, numeración: verde si `Numerador` está activado y negro si no. Barra inferior, enrutamiento: siempre negro (manual).

Las respuestas de órdenes (mando especial pendiente) solo llegan al puesto que controla la zona.

El puerto del servidor (8080 por defecto) se puede cambiar con la variable de entorno `PORT`.
