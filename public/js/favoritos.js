/**
 * Favoritos y vistos recientemente: se guardan solo en este navegador (slugs).
 * Precio, fotos y stock se piden siempre al servidor al mostrarlos.
 */
import { api } from './api.js';

const CLAVE_FAV = 'vaelia_favoritos';
const CLAVE_VISTOS = 'vaelia_vistos';
const memoria = {}; // respaldo si el navegador bloquea localStorage

function leer(clave) {
  try {
    const d = JSON.parse(localStorage.getItem(clave) || '[]');
    return Array.isArray(d) ? d.filter((x) => typeof x === 'string') : [];
  } catch {
    return memoria[clave] || [];
  }
}

function guardar(clave, lista) {
  memoria[clave] = lista;
  try { localStorage.setItem(clave, JSON.stringify(lista)); } catch { /* modo privado */ }
}

const avisar = () => window.dispatchEvent(new CustomEvent('favoritos:cambio'));

export const favoritos = () => leer(CLAVE_FAV);
export const esFavorito = (slug) => favoritos().includes(slug);

/** Marca o desmarca. Devuelve true si quedó como favorito. */
export function alternarFavorito(slug) {
  const lista = favoritos();
  const estaba = lista.includes(slug);
  guardar(CLAVE_FAV, estaba ? lista.filter((s) => s !== slug) : [slug, ...lista].slice(0, 24));
  avisar();
  return !estaba;
}

export function registrarVisto(slug) {
  guardar(CLAVE_VISTOS, [slug, ...leer(CLAVE_VISTOS).filter((s) => s !== slug)].slice(0, 8));
}
export const vistos = () => leer(CLAVE_VISTOS);

/** Trae los productos vigentes; omite (y olvida) los que ya no existen. */
export async function cargarProductos(slugs) {
  const res = await Promise.all(slugs.map((s) => api(`/productos/${encodeURIComponent(s)}`)
    .then((r) => r.producto)
    .catch((err) => {
      if (err.status === 404) {
        guardar(CLAVE_FAV, favoritos().filter((x) => x !== s));
        guardar(CLAVE_VISTOS, vistos().filter((x) => x !== s));
        avisar();
      }
      return null;
    })));
  return res.filter(Boolean);
}

window.addEventListener('storage', (e) => { if (e.key === CLAVE_FAV) avisar(); });
