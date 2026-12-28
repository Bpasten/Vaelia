import { api } from '../api.js';
import { iniciarPagina, tarjetaProducto } from '../ui.js';

iniciarPagina();

// Página 404: sugerir prendas para no dejar a la visitante sin camino
const sugeridos = document.querySelector('[data-sugeridos]');
if (sugeridos) {
  api('/productos/destacados')
    .then(({ productos }) => {
      if (!productos.length) return;
      sugeridos.querySelector('[data-grilla-sugeridos]').innerHTML = productos.map(tarjetaProducto).join('');
      sugeridos.hidden = false;
    })
    .catch(() => { /* la página funciona sin sugerencias */ });
}
