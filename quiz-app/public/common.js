// Utilidades compartidas por anfitrión y jugador.
export const SHAPES = ["★", "⬢", "☾", "♥"];

export const $ = (sel, root = document) => root.querySelector(sel);

/** Crea un elemento con atributos e hijos. Los textos siempre van como texto (nunca HTML). */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k === "style") node.style.cssText = v;
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export function show(id, screens) {
  for (const s of screens) document.getElementById(s).classList.toggle("hidden", s !== id);
  window.scrollTo(0, 0);
}

export const store = {
  get(key, fallback = null) {
    try {
      const v = localStorage.getItem(key);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  },
};

export const session = {
  get(key) {
    try {
      return JSON.parse(sessionStorage.getItem(key));
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      sessionStorage.setItem(key, JSON.stringify(value));
    } catch {}
  },
  del(key) {
    try {
      sessionStorage.removeItem(key);
    } catch {}
  },
};

/** Cuenta atrás que llama a onTick(segundosRestantes, fracción) cada 100 ms. */
export function countdown(seconds, onTick) {
  const end = Date.now() + seconds * 1000;
  const total = seconds;
  let id;
  const tick = () => {
    const left = Math.max(0, (end - Date.now()) / 1000);
    onTick(Math.ceil(left), total > 0 ? left / total : 0);
    if (left <= 0) clearInterval(id);
  };
  tick();
  id = setInterval(tick, 100);
  return () => clearInterval(id);
}
