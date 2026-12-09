# ⚡ Chispa Quiz

Juego de preguntas multijugador en tiempo real (tipo concurso de clase) que **crea los cuestionarios solo**:
escribes un tema o subes tu temario y la IA (Claude) genera las preguntas. Los jugadores entran desde el móvil con un PIN o escaneando un QR.

## Qué hace

- **Generación automática** a partir de:
  - un **tema** escrito («Verbos irregulares en inglés», «Tema 4: la célula»…), o
  - un **temario**: PDF, Word (.docx), TXT/MD o **una foto de los apuntes**.
- Eliges nº de preguntas (5–30), dificultad, tiempo por pregunta e idioma.
- **Editor** para revisar antes de jugar: cambiar textos, marcar la correcta, añadir/borrar/reordenar preguntas.
- Los cuestionarios se **guardan** en el navegador («Mis cuestionarios») y se pueden **exportar/importar** en JSON.
- **Partida en directo**: pantalla grande para el anfitrión (PIN + QR, sala de espera, pregunta con cuenta atrás,
  reparto de respuestas, explicación, clasificación y podio) y mando en el móvil para cada jugador.
- Puntuación por acierto + rapidez (500–1000) y bonus por **racha** 🔥.
- Si alguien recarga o se le bloquea el móvil, **vuelve a entrar** en la partida automáticamente (y el anfitrión también).

## Cómo ejecutarlo

Necesitas Node.js 20 o superior y acceso a la API de Claude.

```bash
cd quiz-app
npm install
export ANTHROPIC_API_KEY=sk-ant-...   # o inicia sesión con `ant auth login`
npm start
```

Abre <http://localhost:3000>. Para que otros móviles entren, deben estar en la misma red y usar la IP de tu ordenador
(p. ej. `http://192.168.1.20:3000`), o despliega la app en internet (abajo).

Variables opcionales:

| Variable | Para qué |
|---|---|
| `PORT` | Puerto (por defecto 3000) |
| `CLAUDE_MODEL` | Modelo de Claude (por defecto `claude-opus-5-5`) |

## Desplegar en internet

Funciona en cualquier servicio que ejecute Node con WebSockets (Render, Railway, Fly.io…):

- **Directorio raíz:** `quiz-app`
- **Build:** `npm install`
- **Start:** `npm start`
- **Variable de entorno:** `ANTHROPIC_API_KEY`

Las partidas se guardan en memoria: usa **una sola instancia** del servidor.

## Estructura

```
quiz-app/
├── server.js       # Express + Socket.IO: API de generación, QR y lógica de la partida
├── generator.js    # Llamada a Claude (salida estructurada) y lectura de PDF/DOCX/imágenes
└── public/
    ├── index.html  # Portada (crear o unirse)
    ├── host.html/js  # Crear, editar y dirigir la partida
    ├── play.html/js  # Pantalla del jugador en el móvil
    ├── common.js
    └── styles.css
```
