import { api, clp, esc } from '../api.js';
import { iniciarPagina, tarjetaProducto, tarjetasEsqueleto } from '../ui.js';

iniciarPagina({ activo: 'inicio' });

// Portada: fotos de los destacados que van rotando
function montarPortada(productos) {
  const piezas = productos.filter((p) => p.imagen);
  if (!piezas.length) return;
  const arco = document.querySelector('[data-hero]');
  const fotos = arco.querySelector('[data-hero-fotos]');
  const controles = arco.querySelector('[data-hero-controles]');
  fotos.innerHTML = piezas.map((p, i) => `<img src="${esc(p.imagen)}" alt="${esc(p.nombre)}" width="800" height="1200"${i ? ' loading="lazy"' : ' class="activa"'}>`).join('');
  const quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let actual = 0;
  let pausado = quieto;
  let encima = false;

  const mostrar = (i) => {
    actual = (i + piezas.length) % piezas.length;
    const p = piezas[actual];
    fotos.querySelectorAll('img').forEach((img, n) => img.classList.toggle('activa', n === actual));
    arco.querySelector('[data-hero-nombre]').textContent = p.nombre;
    arco.querySelector('[data-hero-precio]').textContent = clp(p.precio);
    arco.querySelector('[data-hero-enlace]').href = `/producto?p=${encodeURIComponent(p.slug)}`;
    controles.querySelectorAll('[data-ir]').forEach((b) => b.setAttribute('aria-current', String(Number(b.dataset.ir) === actual)));
  };

  if (piezas.length > 1) {
    controles.innerHTML = piezas.map((p, i) => `<button type="button" data-ir="${i}" aria-label="Ver ${esc(p.nombre)}"></button>`).join('')
      + '<button type="button" class="hero__pausa" data-pausa></button>';
    controles.hidden = false;
    const boton = controles.querySelector('[data-pausa]');
    const rotular = () => {
      boton.textContent = pausado ? '▶' : '❚❚';
      boton.setAttribute('aria-label', pausado ? 'Reanudar la rotación' : 'Pausar la rotación');
    };
    rotular();
    controles.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.ir) mostrar(Number(b.dataset.ir));
      else { pausado = !pausado; rotular(); }
    });
    arco.addEventListener('mouseenter', () => { encima = true; });
    arco.addEventListener('mouseleave', () => { encima = false; });
    setInterval(() => { if (!pausado && !encima && !document.hidden) mostrar(actual + 1); }, 4500);
  }
  mostrar(0);
}

// Categorías: solo las que tienen prendas, con la foto de una de ellas
api('/productos?por_pagina=24')
  .then(({ productos }) => {
    const porCategoria = new Map();
    for (const p of productos) if (p.imagen && !porCategoria.has(p.categoria.slug)) porCategoria.set(p.categoria.slug, p);
    if (!porCategoria.size) return;
    document.querySelector('[data-categorias]').innerHTML = [...porCategoria.values()].map((p) => `
      <a class="tile tile--foto" href="/coleccion?categoria=${encodeURIComponent(p.categoria.slug)}">
        <span class="tile__img"><img src="${esc(p.imagen)}" alt="" loading="lazy" width="800" height="1200"></span>
        <span class="tile__nombre">${esc(p.categoria.nombre)}</span>
      </a>`).join('');
  })
  .catch(() => { /* quedan las categorías fijas del HTML */ });

// Las secciones aparecen suavemente al bajar
if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const vigia = new IntersectionObserver((entradas) => {
    for (const e of entradas) if (e.isIntersecting) { e.target.classList.add('visible'); vigia.unobserve(e.target); }
  }, { rootMargin: '0px 0px -10% 0px' });
  document.querySelectorAll('main > section:not(.hero)').forEach((s) => { s.classList.add('aparece'); vigia.observe(s); });
}

// Productos destacados desde MySQL
const grilla = document.querySelector('[data-destacados]');
grilla.innerHTML = tarjetasEsqueleto(4);
api('/productos/destacados')
  .then(({ productos }) => {
    grilla.innerHTML = productos.map(tarjetaProducto).join('');
    montarPortada(productos);
  })
  .catch((err) => {
    grilla.innerHTML = `<p class="resultado">${esc(err.message)}</p>`;
  });

// Newsletter "Mantente cerca"
const form = document.querySelector('[data-newsletter]');
const msg = document.querySelector('[data-newsletter-msg]');
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = form.email.value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    msg.textContent = 'Ingresa un correo válido.';
    form.email.focus();
    return;
  }
  const btn = form.querySelector('button');
  btn.setAttribute('aria-busy', 'true');
  try {
    const r = await api('/newsletter', { metodo: 'POST', cuerpo: { email } });
    msg.textContent = r.mensaje;
    form.reset();
  } catch (err) {
    msg.textContent = err.message;
  } finally {
    btn.removeAttribute('aria-busy');
  }
});
