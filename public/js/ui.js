/**
 * Interfaz común a todas las páginas: cabecera con navegación e ícono de cuenta,
 * buscador, menú móvil, carrito lateral, avisos (toasts) y pie de página.
 */
import { api, clp, esc, icono } from './api.js';
import * as carrito from './carrito.js';
import * as favs from './favoritos.js';

let sesionPromesa = null;
let configPromesa = null;

/** Sesión actual (se consulta una sola vez por página). */
export function obtenerSesion(refrescar = false) {
  if (!sesionPromesa || refrescar) {
    sesionPromesa = api('/auth/yo').then((r) => r.usuario).catch(() => null);
  }
  return sesionPromesa;
}

export function obtenerConfig() {
  configPromesa ||= api('/checkout/config').catch(() => ({ envio: { gratisDesde: 60000, rm: 3990 } }));
  return configPromesa;
}

// ---------- Toasts ----------
export function toast(mensaje, tipo = 'ok') {
  let cont = document.querySelector('.toasts');
  if (!cont) {
    cont = document.createElement('div');
    cont.className = 'toasts';
    cont.setAttribute('role', 'status');
    cont.setAttribute('aria-live', 'polite');
    document.body.append(cont);
  }
  const el = document.createElement('div');
  el.className = `toast${tipo === 'error' ? ' toast--error' : ''}`;
  el.innerHTML = `${icono(tipo === 'error' ? 'alerta' : 'check')}<span>${esc(mensaje)}</span>`;
  cont.append(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; }, 3200);
  setTimeout(() => el.remove(), 3600);
}

// ---------- Paneles laterales ----------
let velo;
let panelAbierto = null;
let ultimoFoco = null;

function abrirPanel(panel) {
  if (panelAbierto) cerrarPanel(panelAbierto, false);
  ultimoFoco = document.activeElement;
  velo ||= Object.assign(document.createElement('div'), { className: 'velo' });
  velo.hidden = false;
  velo.onclick = () => cerrarPanel(panel);
  document.body.append(velo);
  panel.hidden = false;
  requestAnimationFrame(() => { velo.classList.add('abierto'); panel.classList.add('abierto'); });
  document.body.style.overflow = 'hidden';
  panelAbierto = panel;
  setTimeout(() => panel.querySelector('[data-cerrar]')?.focus(), 60);
}

function cerrarPanel(panel, devolverFoco = true) {
  panel.classList.remove('abierto');
  velo?.classList.remove('abierto');
  document.body.style.overflow = '';
  panelAbierto = null;
  setTimeout(() => { panel.hidden = true; if (velo && !panelAbierto) velo.hidden = true; }, 320);
  if (devolverFoco) ultimoFoco?.focus?.();
}

document.addEventListener('keydown', (e) => {
  if (!panelAbierto) return;
  if (e.key === 'Escape') cerrarPanel(panelAbierto);
  if (e.key === 'Tab') {
    const focos = [...panelAbierto.querySelectorAll('a[href], button:not([disabled]), input, select')].filter((el) => el.offsetParent !== null);
    if (!focos.length) return;
    const [primero, ultimo] = [focos[0], focos[focos.length - 1]];
    if (e.shiftKey && document.activeElement === primero) { e.preventDefault(); ultimo.focus(); }
    else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero.focus(); }
  }
});

// ---------- Cabecera ----------
const ENLACES = [
  { id: 'inicio', texto: 'Inicio', href: '/' },
  { id: 'coleccion', texto: 'Colección', href: '/coleccion' },
  { id: 'nosotras', texto: 'Nosotras', href: '/#nosotras' },
  { id: 'contacto', texto: 'Contacto', href: '#contacto' },
];

const logo = (version = 'verde') => `<a class="logo" href="/" aria-label="Vaelia, ir al inicio"><img class="logo__imagen" src="/img/marca/logo-vaelia-${version}.png" alt="Vaelia" width="203" height="245"></a>`;

function htmlCabecera(activo) {
  return `
  <a class="saltar" href="#contenido">Saltar al contenido</a>
  <div class="contenedor cabecera__barra">
    <button class="icono-btn solo-movil" type="button" data-abrir-menu aria-label="Abrir menú">${icono('menu')}</button>
    ${logo()}
    <nav class="nav" aria-label="Principal">
      ${ENLACES.map((l) => `<a href="${l.href}"${l.id === activo ? ' aria-current="page"' : ''}>${l.texto}</a>`).join('')}
    </nav>
    <div class="acciones">
      <button class="icono-btn solo-escritorio" type="button" data-buscar aria-label="Buscar" aria-expanded="false" aria-controls="buscador">${icono('buscar')}</button>
      <div class="menu-cuenta">
        <a class="icono-btn" href="/cuenta" data-cuenta aria-label="Iniciar sesión o crear cuenta">${icono('usuario')}<span class="punto-sesion" hidden></span></a>
        <div class="menu-cuenta__panel" id="menu-cuenta" hidden></div>
      </div>
      <button class="icono-btn" type="button" data-abrir-favoritos aria-label="Abrir favoritos">${icono('corazon')}<span class="burbuja" data-contador-fav></span></button>
      <button class="icono-btn" type="button" data-abrir-carrito aria-label="Abrir carrito">${icono('bolsa')}<span class="burbuja" data-contador></span></button>
    </div>
  </div>
  <div class="buscador" id="buscador" hidden>
    <form class="contenedor" action="/coleccion" method="get" role="search">
      ${icono('buscar')}
      <input type="search" name="q" placeholder="Busca blazers, vestidos, lino…" aria-label="Buscar productos" autocomplete="off" maxlength="60">
      <button class="icono-btn" type="button" data-cerrar-buscador aria-label="Cerrar búsqueda">${icono('cerrar')}</button>
    </form>
  </div>`;
}

function htmlMenuMovil() {
  return `
  <aside class="panel panel--izq menu-movil" id="menu-movil" role="dialog" aria-modal="true" aria-label="Menú" hidden>
    <div class="panel__cabecera">${logo('dorado')}<button class="icono-btn" type="button" data-cerrar aria-label="Cerrar menú">${icono('cerrar')}</button></div>
    <form class="menu-movil__buscar" action="/coleccion" method="get" role="search">
      ${icono('buscar')}<input class="control" type="search" name="q" placeholder="Buscar en la colección" aria-label="Buscar productos" maxlength="60">
    </form>
    <nav aria-label="Menú móvil">
      ${ENLACES.map((l) => `<a href="${l.href}" data-cerrar-al-ir>${l.texto}${icono('chevron-der')}</a>`).join('')}
    </nav>
    <div class="menu-movil__extra">
      <a href="/cuenta" data-enlace-cuenta-movil>${icono('usuario')}<span>Mi cuenta</span></a>
      <a href="#" data-abrir-carrito-movil>${icono('bolsa')}<span>Carrito (<span data-contador-num>0</span>)</span></a>
    </div>
  </aside>`;
}

function htmlCarrito() {
  return `
  <aside class="panel panel--der" id="panel-carrito" role="dialog" aria-modal="true" aria-labelledby="titulo-carrito" hidden>
    <div class="panel__cabecera">
      <h2 class="panel__titulo" id="titulo-carrito">Tu carrito (<span data-contador-num>0</span>)</h2>
      <button class="icono-btn" type="button" data-cerrar aria-label="Cerrar carrito">${icono('cerrar')}</button>
    </div>
    <div class="panel__cuerpo" data-items></div>
    <div class="panel__pie" data-pie></div>
  </aside>`;
}

function htmlFavoritos() {
  return `
  <aside class="panel panel--der" id="panel-favoritos" role="dialog" aria-modal="true" aria-labelledby="titulo-favoritos" hidden>
    <div class="panel__cabecera">
      <h2 class="panel__titulo" id="titulo-favoritos">Tus favoritos</h2>
      <button class="icono-btn" type="button" data-cerrar aria-label="Cerrar favoritos">${icono('cerrar')}</button>
    </div>
    <div class="panel__cuerpo" data-favoritos aria-live="polite"></div>
  </aside>`;
}

function htmlPie() {
  const anio = new Date().getFullYear();
  return `
  <div class="contenedor">
    <div class="pie__grid">
      <div>
        ${logo('dorado')}
        <p class="pie__lema">Vístete para ti.</p>
        <p class="pie__texto">Prendas versátiles para mujeres que se eligen a sí mismas. Diseñadas en Chile para acompañarte de la oficina al evento.</p>
      </div>
      <div>
        <h3>Explora</h3>
        <ul>
          <li><a href="/coleccion">Colección</a></li>
          <li><a href="/coleccion?ocasion=oficina">Oficina</a></li>
          <li><a href="/coleccion?ocasion=evento">Evento</a></li>
          <li><a href="/#nosotras">Nosotras</a></li>
        </ul>
      </div>
      <div>
        <h3>Síguenos</h3>
        <ul>
          <li><a href="#" aria-label="Instagram de Vaelia (enlace por configurar)">Instagram</a></li>
          <li><a href="#" aria-label="TikTok de Vaelia (enlace por configurar)">TikTok</a></li>
        </ul>
      </div>
      <div id="contacto">
        <h3>Contacto</h3>
        <ul class="pie__contacto">
          <li>${icono('correo')}<a href="mailto:hola@vaelia.cl">hola@vaelia.cl</a></li>
        </ul>
      </div>
    </div>
    <div class="pie__base">
      <span>© ${anio} VAELIA. Todos los derechos reservados.</span>
      <span>${icono('candado')} Pago seguro con Webpay Plus · Transbank</span>
    </div>
  </div>`;
}

// ---------- Carrito lateral ----------
async function pintarCarrito() {
  const panel = document.getElementById('panel-carrito');
  if (!panel) return;
  const items = carrito.obtener();
  const cuerpo = panel.querySelector('[data-items]');
  const pie = panel.querySelector('[data-pie]');

  if (!items.length) {
    cuerpo.innerHTML = `
      <div class="carrito-vacio">
        ${icono('bolsa')}
        <h3>Tu carrito está vacío</h3>
        <p>Descubre prendas versátiles pensadas para cada momento de tu día.</p>
        <a class="btn btn-primario" href="/coleccion">Ver colección ${icono('flecha', 'i i-flecha')}</a>
      </div>`;
    pie.hidden = true;
    return;
  }

  cuerpo.innerHTML = items.map((it) => `
    <div class="carrito-item">
      <a href="/producto?p=${encodeURIComponent(it.slug)}&color=${encodeURIComponent(it.color_slug || '')}"><img class="carrito-item__img" src="${esc(it.imagen)}" alt="" width="84" height="105"></a>
      <div>
        <h3 class="carrito-item__nombre"><a href="/producto?p=${encodeURIComponent(it.slug)}&color=${encodeURIComponent(it.color_slug || '')}">${esc(it.nombre)}</a></h3>
        <p class="carrito-item__variante">${esc(it.color)} · Talla ${esc(it.talla)}</p>
        <div class="cantidad" role="group" aria-label="Cantidad de ${esc(it.nombre)}">
          <button type="button" data-menos="${it.variante_id}" aria-label="Quitar una unidad">${icono('menos')}</button>
          <output aria-live="polite">${it.cantidad}</output>
          <button type="button" data-mas="${it.variante_id}" aria-label="Agregar una unidad" ${it.cantidad >= Math.min(10, it.stock || 10) ? 'disabled' : ''}>${icono('mas')}</button>
        </div>
      </div>
      <div>
        <p class="carrito-item__precio">${clp(it.precio * it.cantidad)}</p>
        <button class="carrito-item__quitar" type="button" data-quitar="${it.variante_id}" aria-label="Eliminar ${esc(it.nombre)} del carrito">${icono('basura')}</button>
      </div>
    </div>`).join('');

  const sub = carrito.subtotal();
  const { envio } = await obtenerConfig();
  const falta = Math.max(0, envio.gratisDesde - sub);
  pie.hidden = false;
  const avance = Math.min(100, Math.round((sub / envio.gratisDesde) * 100));
  pie.innerHTML = `
    <div class="envio-gratis${falta ? '' : ' envio-gratis--listo'}">
      <p>${icono('camion')}<span>${falta ? `Te faltan <strong>${clp(falta)}</strong> para el envío gratis` : '¡Tienes envío gratis!'}</span></p>
      <div class="envio-gratis__riel" role="progressbar" aria-label="Avance hacia el envío gratis" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${avance}"><span style="width:${avance}%"></span></div>
    </div>
    <div class="fila-total"><span>Subtotal</span><span>${clp(sub)}</span></div>
    <div class="fila-total"><span>Envío</span><span>${falta > 0 ? `Desde ${clp(envio.rm)}` : 'Gratis'}</span></div>
    <div class="fila-total fila-total--grande"><span>Total estimado</span><strong>${clp(sub + (falta > 0 ? envio.rm : 0))}</strong></div>
    <a class="btn btn-primario btn-bloque" href="/checkout" style="margin-top:18px">Ir a pagar ${icono('flecha', 'i i-flecha')}</a>
    <p class="nota-segura">${icono('candado')} Compra segura con Webpay · Transbank</p>`;
}

function actualizarContadores() {
  const n = carrito.unidades();
  document.querySelectorAll('[data-contador]').forEach((el) => { el.textContent = n > 0 ? String(n) : ''; });
  document.querySelectorAll('[data-contador-num]').forEach((el) => { el.textContent = String(n); });
  document.querySelectorAll('[data-abrir-carrito]').forEach((el) => el.setAttribute('aria-label', `Abrir carrito, ${n} ${n === 1 ? 'producto' : 'productos'}`));
}

export function abrirCarrito() {
  const panel = document.getElementById('panel-carrito');
  if (!panel) return;
  pintarCarrito();
  abrirPanel(panel);
}

// ---------- Cuenta en la cabecera ----------
async function pintarSesion() {
  const usuario = await obtenerSesion();
  const enlace = document.querySelector('[data-cuenta]');
  const panel = document.getElementById('menu-cuenta');
  if (!enlace || !panel) return;
  const movil = document.querySelector('[data-enlace-cuenta-movil]');

  if (!usuario) {
    const volver = location.pathname === '/cuenta' ? '' : `?volver=${encodeURIComponent(location.pathname + location.search)}`;
    enlace.href = `/cuenta${volver}`;
    if (movil) movil.href = `/cuenta${volver}`;
    return;
  }
  enlace.querySelector('.punto-sesion').hidden = false;
  enlace.setAttribute('aria-label', `Mi cuenta, ${usuario.nombre}`);
  enlace.setAttribute('aria-haspopup', 'true');
  enlace.setAttribute('aria-expanded', 'false');
  if (movil) { movil.href = '/mi-cuenta'; movil.querySelector('span').textContent = `Mi cuenta · ${usuario.nombre}`; }
  panel.innerHTML = `
    <div class="menu-cuenta__hola"><strong>Hola, ${esc(usuario.nombre)}</strong><span>${esc(usuario.email)}</span></div>
    <a href="/mi-cuenta#pedidos">${icono('paquete')} Mis pedidos</a>
    <a href="/mi-cuenta#datos">${icono('usuario')} Mis datos</a>
    <a href="/mi-cuenta#direccion">${icono('pin')} Mi dirección</a>
    <button type="button" data-salir>${icono('salir')} Cerrar sesión</button>`;

  const alternar = (abrir) => {
    panel.hidden = !abrir;
    enlace.setAttribute('aria-expanded', String(abrir));
  };
  enlace.addEventListener('click', (e) => { e.preventDefault(); alternar(panel.hidden); });
  document.addEventListener('click', (e) => { if (!e.target.closest('.menu-cuenta')) alternar(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') alternar(false); });
  panel.querySelector('[data-salir]').addEventListener('click', cerrarSesion);
}

export async function cerrarSesion() {
  try { await api('/auth/logout', { metodo: 'POST' }); } catch { /* igual se redirige */ }
  location.href = '/';
}

// ---------- Favoritos ----------
export function botonFavorito(slug, nombre, clase = 'fav') {
  const activo = favs.esFavorito(slug);
  return `<button class="${clase}" type="button" data-fav="${esc(slug)}" data-nombre="${esc(nombre)}" aria-pressed="${activo}" aria-label="Guardar ${esc(nombre)} en favoritos">${icono('corazon')}</button>`;
}

function actualizarFavoritos() {
  const n = favs.favoritos().length;
  document.querySelectorAll('[data-contador-fav]').forEach((el) => { el.textContent = n > 0 ? String(n) : ''; });
  document.querySelectorAll('[data-fav]').forEach((b) => b.setAttribute('aria-pressed', String(favs.esFavorito(b.dataset.fav))));
}

let pedidoFavoritos = 0;
async function pintarFavoritos() {
  const cuerpo = document.querySelector('[data-favoritos]');
  const turno = ++pedidoFavoritos;
  if (favs.favoritos().length && !cuerpo.querySelector('.carrito-item')) cuerpo.innerHTML = '<p class="panel__aviso">Cargando…</p>';
  const productos = await favs.cargarProductos(favs.favoritos());
  if (turno !== pedidoFavoritos) return;
  if (!productos.length) {
    cuerpo.innerHTML = `
      <div class="carrito-vacio">
        ${icono('corazon')}
        <h3>${favs.favoritos().length ? 'No pudimos cargar tus favoritos' : 'Aún no tienes favoritos'}</h3>
        <p>${favs.favoritos().length ? 'Revisa tu conexión e inténtalo de nuevo.' : 'Toca el corazón de una prenda para guardarla aquí.'}</p>
        <a class="btn btn-primario" href="/coleccion">Ver colección ${icono('flecha', 'i i-flecha')}</a>
      </div>`;
    return;
  }
  cuerpo.innerHTML = productos.map((p) => `
    <div class="carrito-item">
      <a href="/producto?p=${encodeURIComponent(p.slug)}"><img class="carrito-item__img" src="${esc(p.imagen)}" alt="" width="84" height="105"></a>
      <div>
        <h3 class="carrito-item__nombre"><a href="/producto?p=${encodeURIComponent(p.slug)}">${esc(p.nombre)}</a></h3>
        <p class="carrito-item__variante">${clp(p.precio)}</p>
        ${p.agotado ? '<p class="carrito-item__variante">Agotado</p>' : `<button class="enlace-btn" type="button" data-vista="${esc(p.slug)}">Elegir talla</button>`}
      </div>
      <div>${botonFavorito(p.slug, p.nombre, 'fav fav--lista')}</div>
    </div>`).join('');
}

// ---------- Vista rápida ----------
let vista; // <dialog> reutilizado
let elegido = { producto: null, color: null, talla: null };

function pintarVista() {
  const { producto: p, color, talla } = elegido;
  const c = p.colores.find((x) => x.slug === color);
  const de = (t) => p.variantes.find((x) => x.color === color && x.talla === t);
  vista.querySelector('.modal__cuerpo').innerHTML = `
    <div class="rapida">
      <img class="rapida__img" src="${esc(c.imagen || p.imagen)}" alt="${esc(p.nombre)}" width="400" height="600">
      <div class="rapida__info">
        <h3 class="rapida__nombre">${esc(p.nombre)}</h3>
        <p class="ficha__precio">${clp(p.precio)}</p>
        <p class="opcion__titulo"><strong>Color:</strong> <span>${esc(c.nombre)}</span></p>
        <div class="colores" role="radiogroup" aria-label="Color">
          ${p.colores.map((x) => `<button type="button" class="color-btn" role="radio" style="--c:${esc(x.hex)}" data-rapida-color="${esc(x.slug)}" aria-checked="${x.slug === color}" aria-label="${esc(x.nombre)}"></button>`).join('')}
        </div>
        <p class="opcion__titulo"><strong>Talla:</strong> <span>${talla ? esc(talla) : 'Selecciona una talla'}</span></p>
        <div class="tallas" role="radiogroup" aria-label="Talla">
          ${['S', 'M', 'L', 'XL', 'XXL'].map((t) => `<button type="button" class="talla-btn" role="radio" data-rapida-talla="${t}" aria-checked="${t === talla}" ${de(t)?.stock ? '' : 'disabled'} aria-label="Talla ${t}${de(t)?.stock ? '' : ', agotada'}">${t}</button>`).join('')}
        </div>
        <button class="btn btn-primario btn-bloque" type="button" data-rapida-agregar ${talla ? '' : 'disabled'}>Agregar al carrito</button>
        <a class="enlace-flecha" href="/producto?p=${encodeURIComponent(p.slug)}">Ver detalle completo ${icono('flecha')}</a>
      </div>
    </div>`;
}

function clicVista(e) {
  if (e.target === vista || e.target.closest('[data-cerrar-vista]')) return vista.close();
  const b = e.target.closest('button');
  if (!b || b.disabled) return undefined;
  const { producto: p } = elegido;
  if (b.dataset.rapidaColor) {
    elegido.color = b.dataset.rapidaColor;
    elegido.talla = null;
    pintarVista();
    vista.querySelector(`[data-rapida-color="${elegido.color}"]`).focus();
  } else if (b.dataset.rapidaTalla) {
    elegido.talla = b.dataset.rapidaTalla;
    pintarVista();
    vista.querySelector(`[data-rapida-talla="${elegido.talla}"]`).focus();
  } else if (b.hasAttribute('data-rapida-agregar')) {
    const v = p.variantes.find((x) => x.color === elegido.color && x.talla === elegido.talla);
    const c = p.colores.find((x) => x.slug === elegido.color);
    const antes = carrito.obtener().find((i) => i.variante_id === v.id)?.cantidad || 0;
    const final = carrito.agregar({
      variante_id: v.id, producto_id: p.id, slug: p.slug, nombre: p.nombre, color: c.nombre, color_slug: c.slug,
      color_hex: c.hex, talla: v.talla, precio: p.precio, imagen: c.imagen || p.imagen, stock: v.stock,
    }, 1);
    vista.close();
    if (final === antes) toast('Ya tienes en el carrito todas las unidades disponibles de esta talla.', 'error');
    else abrirCarrito();
  }
  return undefined;
}

async function abrirVista(slug) {
  if (!vista) {
    vista = document.createElement('dialog');
    vista.className = 'modal modal--rapida';
    vista.setAttribute('aria-label', 'Vista rápida');
    vista.innerHTML = `
      <div class="modal__cabecera">
        <h2>Vista rápida</h2>
        <button class="icono-btn" type="button" data-cerrar-vista aria-label="Cerrar vista rápida">${icono('cerrar')}</button>
      </div>
      <div class="modal__cuerpo"></div>`;
    vista.addEventListener('click', clicVista);
    document.body.append(vista);
  }
  try {
    const { producto } = await api(`/productos/${encodeURIComponent(slug)}`);
    if (panelAbierto) cerrarPanel(panelAbierto, false);
    elegido = { producto, color: (producto.colores.find((c) => c.stock > 0) || producto.colores[0]).slug, talla: null };
    pintarVista();
    vista.showModal();
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ---------- Tarjeta de producto (catálogo, inicio, relacionados) ----------
export function tarjetaProducto(p) {
  const url = `/producto?p=${encodeURIComponent(p.slug)}`;
  return `
  <article class="tarjeta${p.agotado ? ' tarjeta--agotada' : ''}">
    <div class="tarjeta__media">
      <a class="tarjeta__img" href="${url}" tabindex="-1" aria-hidden="true">
        <img src="${esc(p.imagen)}" alt="" loading="lazy" width="800" height="1000">
        ${p.agotado ? '<span class="tarjeta__sello">Agotado</span>' : ''}
      </a>
      ${botonFavorito(p.slug, p.nombre)}
      ${p.agotado ? '' : `<button class="tarjeta__rapida" type="button" data-vista="${esc(p.slug)}" aria-label="Vista rápida de ${esc(p.nombre)}">${icono('ojo')}<span>Vista rápida</span></button>`}
    </div>
    <div class="tarjeta__info">
      <h3 class="tarjeta__nombre"><a href="${url}">${esc(p.nombre)}</a></h3>
      <p class="tarjeta__precio">${clp(p.precio)}</p>
      <div class="muestras">
        ${p.colores.map((c, i) => `<a class="muestra${i === 0 ? ' activa' : ''}" href="${url}&color=${encodeURIComponent(c.slug)}" style="--c:${esc(c.hex)}" data-img="${esc(c.imagen)}" title="${esc(c.nombre)}" aria-label="${esc(p.nombre)} en ${esc(c.nombre)}"></a>`).join('')}
      </div>
    </div>
  </article>`;
}

export const tarjetasEsqueleto = (n) => Array.from({ length: n }, () => `
  <div class="tarjeta esqueleto-tarjeta" aria-hidden="true">
    <div class="tarjeta__img esqueleto"></div>
    <div class="esqueleto esqueleto-linea"></div>
    <div class="esqueleto esqueleto-linea" style="width:35%"></div>
  </div>`).join('');

// Cambiar la foto de la tarjeta al pasar por un color
function cambiarMuestra(e) {
  const m = e.target.closest?.('.muestra[data-img]');
  if (!m) return;
  const tarjeta = m.closest('.tarjeta');
  const img = tarjeta?.querySelector('.tarjeta__img img');
  if (img && img.getAttribute('src') !== m.dataset.img) img.src = m.dataset.img;
  tarjeta.querySelectorAll('.muestra').forEach((x) => x.classList.toggle('activa', x === m));
}

// ---------- Inicialización ----------
/**
 * @param {{ activo?: string, cabecera?: 'completa' | 'ninguna' }} opciones
 */
export function iniciarPagina({ activo = '', cabecera = 'completa' } = {}) {
  const cab = document.getElementById('cabecera');
  if (cab && cabecera === 'completa') {
    cab.className = 'cabecera';
    cab.innerHTML = htmlCabecera(activo);
    document.body.insertAdjacentHTML('beforeend', htmlMenuMovil());
  }
  const pie = document.getElementById('pie');
  if (pie) { pie.className = 'pie'; pie.innerHTML = htmlPie(); }
  document.body.insertAdjacentHTML('beforeend', htmlCarrito() + htmlFavoritos());

  // Buscador
  const btnBuscar = document.querySelector('[data-buscar]');
  const buscador = document.getElementById('buscador');
  btnBuscar?.addEventListener('click', () => {
    const abrir = buscador.hidden;
    buscador.hidden = !abrir;
    btnBuscar.setAttribute('aria-expanded', String(abrir));
    if (abrir) buscador.querySelector('input').focus();
  });
  document.querySelector('[data-cerrar-buscador]')?.addEventListener('click', () => {
    buscador.hidden = true;
    btnBuscar.setAttribute('aria-expanded', 'false');
    btnBuscar.focus();
  });

  // Menú móvil
  const menu = document.getElementById('menu-movil');
  document.querySelector('[data-abrir-menu]')?.addEventListener('click', () => abrirPanel(menu));
  menu?.querySelector('[data-cerrar]').addEventListener('click', () => cerrarPanel(menu));
  menu?.querySelectorAll('[data-cerrar-al-ir]').forEach((a) => a.addEventListener('click', () => cerrarPanel(menu, false)));
  menu?.querySelector('[data-abrir-carrito-movil]')?.addEventListener('click', (e) => { e.preventDefault(); abrirCarrito(); });

  // Carrito
  const panel = document.getElementById('panel-carrito');
  document.querySelectorAll('[data-abrir-carrito]').forEach((b) => b.addEventListener('click', abrirCarrito));
  panel.querySelector('[data-cerrar]').addEventListener('click', () => cerrarPanel(panel));
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const items = carrito.obtener();
    if (b.dataset.mas) {
      const it = items.find((i) => i.variante_id === Number(b.dataset.mas));
      if (it) carrito.cambiarCantidad(it.variante_id, it.cantidad + 1);
    } else if (b.dataset.menos) {
      const it = items.find((i) => i.variante_id === Number(b.dataset.menos));
      if (it) carrito.cambiarCantidad(it.variante_id, it.cantidad - 1);
    } else if (b.dataset.quitar) {
      carrito.quitar(Number(b.dataset.quitar));
      toast('Producto eliminado del carrito.');
    }
  });
  window.addEventListener('carrito:cambio', () => {
    actualizarContadores();
    if (!panel.hidden) pintarCarrito();
  });
  actualizarContadores();

  // Favoritos y vista rápida (delegado: sirve para tarjetas que llegan después)
  const panelFav = document.getElementById('panel-favoritos');
  document.querySelector('[data-abrir-favoritos]')?.addEventListener('click', () => { pintarFavoritos(); abrirPanel(panelFav); });
  panelFav.querySelector('[data-cerrar]').addEventListener('click', () => cerrarPanel(panelFav));
  document.addEventListener('click', (e) => {
    const fav = e.target.closest('[data-fav]');
    if (fav) {
      const quedo = favs.alternarFavorito(fav.dataset.fav);
      toast(quedo ? 'Guardado en favoritos.' : 'Quitado de favoritos.');
      if (!panelFav.hidden) pintarFavoritos();
      return;
    }
    const ver = e.target.closest('[data-vista]');
    if (ver) abrirVista(ver.dataset.vista);
  });
  window.addEventListener('favoritos:cambio', actualizarFavoritos);
  actualizarFavoritos();

  // Muestras de color en tarjetas
  document.addEventListener('mouseover', cambiarMuestra);
  document.addEventListener('focusin', cambiarMuestra);

  if (cabecera === 'completa') pintarSesion();
}
