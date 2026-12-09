# Felices 10 meses mi vida ❤️

Experiencia web cinematográfica e interactiva, **mobile-first (9:16)**, hecha para abrirse desde un QR en el móvil.

Construida con **Next.js 15 · React 19 · TypeScript · Tailwind · Framer Motion · GSAP · Three.js · React Three Fiber · PWA**.

## ▶️ Cómo ejecutar

```bash
npm install
npm run dev
```

Abre `http://localhost:3000` (mejor en móvil o con las DevTools en modo responsive 9:16).

Para producción:

```bash
npm run build
npm start
```

## 🔑 Acceso
La pregunta de entrada es **"¿Cuántos meses cumplimos hoy?"** y la respuesta es **10**.

## ✍️ Personalización rápida
Casi todo el contenido vive en **`src/lib/content.ts`**:

- Textos de cada capítulo y escena.
- Lista de estrellas/recuerdos del Capítulo 2.
- Lista de sueños del árbol (Capítulo 3).
- Fecha del contador (`startDate`, actualmente `2025-08-18`).
- **La carta**: edita el array `LETTER.placeholder` (y `LETTER.signature`) cuando la tengas lista. No hay que tocar nada más.

### Fotos
Pon tus fotos en `public/memories/` y pasa la ruta al componente `PhotoFrame` (`src="/memories/tu-foto.jpg"`) en `src/components/scenes/Chapter1Nosotros.tsx`. Mientras tanto se muestran marcos temporales.

### Música (opcional)
Coloca una pista en `public/audio/ambient.mp3`. Se activa con el botón 🔊 (no hay autoplay porque los móviles lo bloquean).

### Iconos PWA
Añade `public/icons/icon-192.png` y `public/icons/icon-512.png` para que se pueda "instalar" en la pantalla de inicio.

## 🗺️ Flujo
Intro → Acceso → Cap.1 Nosotros → Cap.2 Constelación (8 estrellas, incluidas Primer beso y La playa) → Cap.3 Árbol de sueños → Contador en tiempo real → Minijuego (unir estrellas · llave · cerradura · sobre) → Carta → Final (partículas que forman "Adrián ♥ Erika").

### Mensajes ocultos
- 🌙 **Luna** (Cap.2): "Gracias por aparecer en mi vida".
- ✦ **Estrella secreta** (escena Playa): "Aquí escondí un beso".
- ⏳ **Contador**: "Y volvería a elegirte cada uno de esos días."
- 🍃 **Hoja secreta** (Árbol): "Algún día veremos juntos una aurora boreal en Laponia".

---

## ⚡ Chispa Quiz (`quiz-app/`)
Juego de preguntas en directo que genera los cuestionarios con IA a partir de un tema o de un temario subido. Instrucciones en [`quiz-app/README.md`](quiz-app/README.md).
