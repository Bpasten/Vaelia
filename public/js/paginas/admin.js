/**
 * Panel de administración: resumen, productos (CRUD + stock por talla) y pedidos.
 * El control de acceso real está en el servidor (/api/admin/*); esto solo muestra la interfaz.
 */
import { api, clp, fecha, esc, marcarErrores } from '../api.js';
import { toast, cerrarSesion } from '../ui.js';

const vista = document.querySelector('[data-admin-vista]');
const menu = document.querySelector('[data-admin-menu]');
const TALLAS = ['S', 'M', 'L', 'XL', 'XXL'];

const ESTADO_NOMBRE = {
  pendiente_pago: 'Pendiente de pago', pagado: 'Pagado', en_preparacion: 'En preparación',
  despachado: 'Despachado', entregado: 'Entregado', pago_rechazado: 'Pago rechazado', cancelado: 'Cancelado',
};
const OCASION_NOMBRE = { oficina: 'Oficina', reunion: 'Reunión', evento: 'Evento' };

let usuarioActual = null;
let catalogoCache = null;

// ---------- Utilidades de interfaz ----------

const cargando = () => { vista.innerHTML = '<p class="resultado">Cargando…</p>'; };

function alertaError(mensaje) {
  return `<div class="admin-alerta admin-alerta--error" role="alert">${esc(mensaje)}</div>`;
}

function mostrarError(err) {
  vista.innerHTML = `${alertaError(err.message || 'Ocurrió un problema. Intenta nuevamente.')}
    <p><a class="admin-link" href="#resumen">Volver al resumen</a></p>`;
}

const badge = (estado, nombre) => `<span class="estado estado--${esc(estado)}">${esc(nombre || ESTADO_NOMBRE[estado] || estado)}</span>`;

function marcarMenu(seccion) {
  menu.querySelectorAll('[data-seccion]').forEach((a) => {
    if (a.dataset.seccion === seccion) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

async function catalogo() {
  if (!catalogoCache) catalogoCache = await api('/admin/catalogo');
  return catalogoCache;
}

// ---------- Acceso ----------

function pantallaSinAcceso(titulo, texto, accion) {
  vista.innerHTML = `<div class="admin-caja" style="max-width:620px;margin:40px auto">
    <p class="eyebrow">Panel de administración</p>
    <h1 style="font-size:40px;margin:10px 0 12px">${esc(titulo)}</h1>
    <p>${esc(texto)}</p>
    <p style="margin-top:22px">${accion}</p></div>`;
  menu.hidden = true;
}

async function iniciar() {
  let usuario = null;
  try { ({ usuario } = await api('/auth/yo')); } catch { /* sin conexión: se pide iniciar sesión */ }
  if (!usuario) {
    menu.hidden = true;
    return pantallaSinAcceso('Inicia sesión', 'Entra con tu cuenta de administradora para continuar.',
      '<a class="btn btn-primario" href="/cuenta?volver=%2Fadmin">Iniciar sesión</a>');
  }
  if (usuario.rol !== 'admin') {
    menu.hidden = true;
    return pantallaSinAcceso('Acceso restringido', 'Tu cuenta no tiene permisos de administración.',
      '<a class="btn btn-borde" href="/">Volver a la tienda</a>');
  }
  usuarioActual = usuario;
  document.querySelector('[data-admin-nombre]').textContent = usuario.nombre;
  document.querySelector('[data-salir]').addEventListener('click', () => cerrarSesion());
  window.addEventListener('hashchange', enrutar);
  enrutar();
}

// ---------- Rutas ----------

function enrutar() {
  const ruta = decodeURIComponent(location.hash.replace(/^#\/?/, '').split('?')[0]);
  const [seccion = 'resumen', arg] = ruta.split('/');
  marcarMenu(seccion === 'productos' ? 'productos' : seccion === 'pedidos' ? 'pedidos' : 'resumen');
  cargando();
  const accion = async () => {
    if (seccion === 'productos' && arg === 'nuevo') return formularioProducto(null);
    if (seccion === 'productos' && /^\d+$/.test(arg || '')) return formularioProducto(Number(arg));
    if (seccion === 'productos') return listaProductos();
    if (seccion === 'pedidos' && arg) return detallePedido(arg);
    if (seccion === 'pedidos') return listaPedidos();
    return resumen();
  };
  accion().catch(mostrarError);
}

// ---------- Resumen ----------

function kpi(titulo, valor, detalle, enlace = null, alerta = false) {
  const contenido = `<span class="admin-kpi__titulo">${esc(titulo)}</span>
    <span class="admin-kpi__valor">${esc(valor)}</span>
    <span class="admin-kpi__detalle">${esc(detalle)}</span>`;
  const clase = `admin-kpi${alerta ? ' admin-kpi--alerta' : ''}`;
  return enlace ? `<a class="${clase}" href="${esc(enlace)}">${contenido}</a>` : `<div class="${clase}">${contenido}</div>`;
}

async function resumen() {
  const { kpis, ultimos_pedidos } = await api('/admin/resumen');
  vista.innerHTML = `
    <header class="admin__encabezado">
      <div>
        <p class="eyebrow">Resumen</p>
        <h1>Hola, ${esc(usuarioActual.nombre)}</h1>
        <p>Así va la tienda hoy.</p>
      </div>
      <div class="admin__acciones">
        <a class="btn btn-primario" href="#productos/nuevo">+ Nuevo producto</a>
        <a class="btn btn-borde" href="#pedidos">Ver pedidos</a>
      </div>
    </header>
    <div class="admin-kpis">
      ${kpi('Por preparar', kpis.por_preparar, 'Pedidos pagados que aún no despachas', '#pedidos?estado=pagado', kpis.por_preparar > 0)}
      ${kpi('Compras 24 h', kpis.pedidos_24h, 'Pedidos nuevos en el último día', '#pedidos')}
      ${kpi('Ingresos 30 días', clp(kpis.ingresos_30d), 'Suma de pedidos pagados')}
      ${kpi('Productos activos', kpis.productos_activos, 'Visibles en la tienda', '#productos')}
      ${kpi('Stock bajo', kpis.stock_bajo, 'Tallas con 3 unidades o menos', '#productos', kpis.stock_bajo > 0)}
    </div>
    <section class="admin-caja">
      <h2>Pedidos recientes</h2>
      ${tablaPedidos(ultimos_pedidos)}
    </section>`;
}

function tablaPedidos(lista) {
  if (!lista.length) return '<p class="admin-muted">Todavía no hay pedidos.</p>';
  return `<div class="admin-tabla"><table class="tabla">
    <thead><tr><th>Código</th><th>Cliente</th><th>Total</th><th>Estado</th><th>Fecha</th></tr></thead>
    <tbody>${lista.map((p) => `<tr>
      <td><a class="admin-link" href="#pedidos/${esc(p.codigo)}">${esc(p.codigo)}</a></td>
      <td>${esc(p.nombre)} ${esc(p.apellido)}</td>
      <td>${clp(p.total)}</td>
      <td>${badge(p.estado, p.estado_nombre)}</td>
      <td>${esc(fecha(p.created_at))}</td></tr>`).join('')}</tbody></table></div>`;
}

// ---------- Productos: lista ----------

async function listaProductos() {
  vista.innerHTML = `
    <header class="admin__encabezado">
      <div>
        <p class="eyebrow">Catálogo</p>
        <h1>Productos y stock</h1>
        <p>Crea prendas, cambia precios y controla cuántas unidades quedan por talla.</p>
      </div>
      <div class="admin__acciones"><a class="btn btn-primario" href="#productos/nuevo">+ Nuevo producto</a></div>
    </header>
    <div class="admin-filtros">
      <label class="sr-only" for="buscar-producto">Buscar producto</label>
      <input class="control" id="buscar-producto" type="search" placeholder="Buscar por nombre…" data-buscar>
      <label class="sr-only" for="filtro-estado">Estado</label>
      <select class="control" id="filtro-estado" data-estado>
        <option value="">Todos</option><option value="activo">Activos</option><option value="inactivo">Inactivos</option>
      </select>
    </div>
    <div data-tabla><p class="resultado">Cargando productos…</p></div>`;

  const tabla = vista.querySelector('[data-tabla]');
  const cargarTabla = async () => {
    const q = vista.querySelector('[data-buscar]').value.trim();
    const estado = vista.querySelector('[data-estado]').value;
    const { productos } = await api(`/admin/productos?q=${encodeURIComponent(q)}&estado=${encodeURIComponent(estado)}`);
    if (!productos.length) {
      tabla.innerHTML = '<p class="admin-muted">No encontramos productos con esos filtros.</p>';
      return;
    }
    tabla.innerHTML = `<div class="admin-tabla"><table class="tabla">
      <thead><tr><th>Producto</th><th>Precio</th><th>Stock</th><th>Estado</th><th><span class="sr-only">Acciones</span></th></tr></thead>
      <tbody>${productos.map((p) => `<tr>
        <td><div style="display:flex;gap:14px;align-items:center">
          ${p.imagen ? `<img class="admin-foto" src="${esc(p.imagen)}" alt="" width="46" height="58" loading="lazy">` : '<span class="admin-sin-foto">Sin foto</span>'}
          <span><span style="display:block">${esc(p.nombre)}</span><span class="admin-muted">${esc(p.categoria)} · ${esc(OCASION_NOMBRE[p.ocasion] || p.ocasion)}${p.destacado ? ' · Destacado' : ''}</span></span>
        </div></td>
        <td>${clp(p.precio)}</td>
        <td class="${p.stock <= 3 ? 'admin-bajo' : ''}">${p.stock} u.</td>
        <td>${p.activo ? badge('pagado', 'Activo') : badge('cancelado', 'Inactivo')}</td>
        <td><a class="admin-link" href="#productos/${p.id}">Editar</a></td>
      </tr>`).join('')}</tbody></table></div>`;
  };

  let timer = null;
  vista.querySelector('[data-buscar]').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => cargarTabla().catch((e) => toast(e.message, 'error')), 300);
  });
  vista.querySelector('[data-estado]').addEventListener('change', () => cargarTabla().catch((e) => toast(e.message, 'error')));
  await cargarTabla();
}

// ---------- Productos: formulario (crear / editar) ----------

const selectColor = (colores, seleccion, { todos = false } = {}) =>
  (todos ? '<option value="">Todos los colores</option>' : '<option value="">Elige un color</option>') +
  colores.map((c) => `<option value="${c.id}"${String(c.id) === String(seleccion) ? ' selected' : ''}>${esc(c.nombre)}</option>`).join('');

const selectTalla = (seleccion) => `<option value="">Elige</option>` +
  TALLAS.map((t) => `<option value="${t}"${t === seleccion ? ' selected' : ''}>${t}</option>`).join('');

function filaVariante(c, v = {}) {
  const bloqueada = Boolean(v.con_pedidos);
  return `<div class="fila-editor" data-variante data-id="${esc(v.id || '')}">
    <label class="campo"><span>Color</span><select class="control" data-f="color_id">${selectColor(c.colores, v.color_id)}</select></label>
    <label class="campo"><span>Talla</span><select class="control" data-f="talla">${selectTalla(v.talla)}</select></label>
    <label class="campo"><span>Stock (unidades)</span><input class="control" type="number" inputmode="numeric" min="0" max="9999" step="1" data-f="stock" value="${esc(v.stock ?? 0)}"></label>
    <button type="button" class="btn-quitar" data-quitar-fila ${bloqueada ? 'disabled title="Tiene pedidos: déjala con stock 0"' : ''}>Quitar</button>
  </div>`;
}

function filaImagen(c, im = {}) {
  return `<div class="fila-editor fila-editor--imagen" data-imagen>
    <label class="campo"><span>Color</span><select class="control" data-f="color_id">${selectColor(c.colores, im.color_id, { todos: true })}</select></label>
    <label class="campo"><span>Dirección de la foto</span><input class="control" type="text" data-f="url" maxlength="255" placeholder="https://… o /img/…" value="${esc(im.url || '')}"></label>
    <label class="campo"><span>Descripción (accesibilidad)</span><input class="control" type="text" data-f="alt" maxlength="160" value="${esc(im.alt || '')}"></label>
    <button type="button" class="btn-quitar" data-quitar-fila>Quitar</button>
  </div>`;
}

async function formularioProducto(id) {
  const c = await catalogo();
  const p = id ? (await api(`/admin/productos/${id}`)).producto : {
    nombre: '', descripcion: '', materiales: '', cuidados: '', precio: '', categoria_id: '', ocasion: 'oficina',
    destacado: false, activo: true, variantes: [], imagenes: [],
  };
  const titulo = id ? 'Editar producto' : 'Nuevo producto';

  vista.innerHTML = `
    <header class="admin__encabezado">
      <div>
        <p class="eyebrow"><a href="#productos">← Productos</a></p>
        <h1>${esc(titulo)}</h1>
        ${id ? `<p>Vista en tienda: <a class="admin-link" href="/producto?p=${encodeURIComponent(p.slug)}" target="_blank" rel="noopener">abrir ficha</a></p>` : '<p>Completa los datos, las fotos y las tallas con su stock.</p>'}
      </div>
    </header>
    <div data-alerta-form></div>
    <form class="admin-caja" data-form-producto novalidate>
      <section>
        <h3 style="font-size:24px;margin-bottom:14px">1 · Datos de la prenda</h3>
        <div class="admin-form-grid">
          <div class="campo"><label for="f-nombre">Nombre</label><input class="control" id="f-nombre" name="nombre" maxlength="80" required value="${esc(p.nombre)}"><p class="error-campo" data-para="nombre" hidden></p></div>
          <div class="campo"><label for="f-categoria">Categoría</label>
            <select class="control" id="f-categoria" name="categoria_id" required>
              <option value="">Elige una categoría</option>
              ${c.categorias.map((cat) => `<option value="${cat.id}"${String(cat.id) === String(p.categoria_id) ? ' selected' : ''}>${esc(cat.nombre)}</option>`).join('')}
            </select><p class="error-campo" data-para="categoria_id" hidden></p></div>
          <div class="campo"><label for="f-precio">Precio (CLP)</label><input class="control" id="f-precio" name="precio" type="number" inputmode="numeric" min="1000" step="1" required value="${esc(p.precio)}"><p class="error-campo" data-para="precio" hidden></p></div>
          <div class="campo"><label for="f-ocasion">Ocasión</label>
            <select class="control" id="f-ocasion" name="ocasion" required>
              ${c.ocasiones.map((o) => `<option value="${esc(o.slug)}"${o.slug === p.ocasion ? ' selected' : ''}>${esc(o.nombre)}</option>`).join('')}
            </select><p class="error-campo" data-para="ocasion" hidden></p></div>
          <div class="campo campo--ancho"><label for="f-descripcion">Descripción</label><textarea class="control" id="f-descripcion" name="descripcion" rows="4" maxlength="2000" required>${esc(p.descripcion)}</textarea><p class="error-campo" data-para="descripcion" hidden></p></div>
          <div class="campo"><label for="f-materiales">Materiales</label><input class="control" id="f-materiales" name="materiales" maxlength="255" required value="${esc(p.materiales)}"><p class="error-campo" data-para="materiales" hidden></p></div>
          <div class="campo"><label for="f-cuidados">Cuidados</label><input class="control" id="f-cuidados" name="cuidados" maxlength="255" required value="${esc(p.cuidados)}"><p class="error-campo" data-para="cuidados" hidden></p></div>
        </div>
        <div class="admin-checks">
          <label><input type="checkbox" name="activo" ${p.activo ? 'checked' : ''}> Visible en la tienda</label>
          <label><input type="checkbox" name="destacado" ${p.destacado ? 'checked' : ''}> Destacado en la portada</label>
        </div>
      </section>

      <section class="admin-seccion-form">
        <h3>2 · Tallas y stock</h3>
        <p>Cada fila es un color y una talla, con las unidades que tienes disponibles. Stock 0 = agotado.</p>
        <div data-variantes>${p.variantes.map((v) => filaVariante(c, v)).join('')}</div>
        <button type="button" class="btn btn-borde" data-agregar="variante">+ Agregar talla</button>
        <p class="admin-ayuda">Si una talla ya tiene pedidos no se puede quitar, pero sí puedes dejarla con stock 0.</p>
      </section>

      <section class="admin-seccion-form">
        <h3>3 · Fotos</h3>
        <p>Pega la dirección de la foto. Si eliges un color, la foto aparece al seleccionarlo en la ficha.</p>
        <div data-imagenes>${p.imagenes.map((im) => filaImagen(c, im)).join('')}</div>
        <button type="button" class="btn btn-borde" data-agregar="imagen">+ Agregar foto</button>
      </section>

      <div class="admin-barra">
        <div class="admin-barra__izq">
          ${id ? '<button type="button" class="btn btn-borde" data-eliminar style="color:var(--error);border-color:#E7C6BF">Eliminar producto</button>' : ''}
        </div>
        <div class="admin-barra__der">
          <a class="btn btn-borde" href="#productos">Cancelar</a>
          <button class="btn btn-primario" type="submit" data-guardar>${id ? 'Guardar cambios' : 'Crear producto'}</button>
        </div>
      </div>
    </form>`;

  const form = vista.querySelector('[data-form-producto]');
  const alertaForm = vista.querySelector('[data-alerta-form]');

  form.addEventListener('click', (e) => {
    const quitar = e.target.closest('[data-quitar-fila]');
    if (quitar && !quitar.disabled) { quitar.closest('[data-variante], [data-imagen]').remove(); return; }
    const agregar = e.target.closest('[data-agregar]');
    if (agregar) {
      if (agregar.dataset.agregar === 'variante') vista.querySelector('[data-variantes]').insertAdjacentHTML('beforeend', filaVariante(c));
      else vista.querySelector('[data-imagenes]').insertAdjacentHTML('beforeend', filaImagen(c));
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    alertaForm.innerHTML = '';
    const leer = (fila, campo) => fila.querySelector(`[data-f="${campo}"]`).value;
    const cuerpo = {
      nombre: form.nombre.value,
      categoria_id: form.categoria_id.value,
      ocasion: form.ocasion.value,
      precio: form.precio.value,
      descripcion: form.descripcion.value,
      materiales: form.materiales.value,
      cuidados: form.cuidados.value,
      activo: form.activo.checked,
      destacado: form.destacado.checked,
      variantes: [...form.querySelectorAll('[data-variante]')].map((f) => ({
        id: f.dataset.id ? Number(f.dataset.id) : null,
        color_id: leer(f, 'color_id'),
        talla: leer(f, 'talla'),
        stock: leer(f, 'stock'),
      })),
      imagenes: [...form.querySelectorAll('[data-imagen]')].map((f) => ({
        color_id: leer(f, 'color_id') || null,
        url: leer(f, 'url').trim(),
        alt: leer(f, 'alt'),
      })).filter((im) => im.url),
    };

    const boton = form.querySelector('[data-guardar]');
    boton.disabled = true;
    boton.textContent = 'Guardando…';
    try {
      const r = id
        ? await api(`/admin/productos/${id}`, { metodo: 'PUT', cuerpo })
        : await api('/admin/productos', { metodo: 'POST', cuerpo });
      catalogoCache = null;
      toast(id ? 'Cambios guardados' : 'Producto creado');
      if (!id) location.hash = `#productos/${r.producto.id}`;
      else formularioProducto(id).catch(mostrarError);
    } catch (err) {
      boton.disabled = false;
      boton.textContent = id ? 'Guardar cambios' : 'Crear producto';
      const campos = err.campos || {};
      const { variantes, imagenes, ...porCampo } = campos;
      marcarErrores(form, porCampo);
      const avisos = [err.message, variantes, imagenes].filter(Boolean);
      if (avisos.length) alertaForm.innerHTML = alertaError(avisos.join(' '));
      alertaForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });

  vista.querySelector('[data-eliminar]')?.addEventListener('click', async () => {
    if (!confirm('¿Eliminar este producto? Si ya tiene pedidos, se desactivará para conservar el historial.')) return;
    try {
      const { accion } = await api(`/admin/productos/${id}`, { metodo: 'DELETE' });
      catalogoCache = null;
      toast(accion === 'eliminado' ? 'Producto eliminado' : 'Producto desactivado: tenía pedidos, así que se conserva su historial');
      location.hash = '#productos';
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ---------- Pedidos ----------

async function listaPedidos() {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  vista.innerHTML = `
    <header class="admin__encabezado">
      <div>
        <p class="eyebrow">Seguimiento</p>
        <h1>Pedidos</h1>
        <p>Avanza cada pedido cuando cambie de etapa. Cada cambio queda registrado.</p>
      </div>
    </header>
    <div class="admin-filtros">
      <label class="sr-only" for="buscar-pedido">Buscar pedido</label>
      <input class="control" id="buscar-pedido" type="search" placeholder="Buscar por código, apellido o correo…" data-buscar>
      <label class="sr-only" for="filtro-pedido">Estado</label>
      <select class="control" id="filtro-pedido" data-estado>
        <option value="">Todos los estados</option>
        ${Object.entries(ESTADO_NOMBRE).map(([k, n]) => `<option value="${k}"${params.get('estado') === k ? ' selected' : ''}>${esc(n)}</option>`).join('')}
      </select>
    </div>
    <div data-tabla><p class="resultado">Cargando pedidos…</p></div>`;

  const tabla = vista.querySelector('[data-tabla]');
  const cargarTabla = async () => {
    const q = vista.querySelector('[data-buscar]').value.trim();
    const estado = vista.querySelector('[data-estado]').value;
    const { pedidos } = await api(`/admin/pedidos?q=${encodeURIComponent(q)}&estado=${encodeURIComponent(estado)}`);
    if (!pedidos.length) { tabla.innerHTML = '<p class="admin-muted">No hay pedidos con esos filtros.</p>'; return; }
    tabla.innerHTML = `<div class="admin-tabla"><table class="tabla">
      <thead><tr><th>Código</th><th>Cliente</th><th>Unidades</th><th>Total</th><th>Estado</th><th>Fecha</th></tr></thead>
      <tbody>${pedidos.map((p) => `<tr>
        <td><a class="admin-link" href="#pedidos/${esc(p.codigo)}">${esc(p.codigo)}</a></td>
        <td>${esc(p.nombre)} ${esc(p.apellido)}<br><span class="admin-muted">${esc(p.email)}</span></td>
        <td>${p.unidades}</td>
        <td>${clp(p.total)}</td>
        <td>${badge(p.estado, p.estado_nombre)}${p.siguiente ? `<br><span class="admin-muted">Siguiente: ${esc(ESTADO_NOMBRE[p.siguiente])}</span>` : ''}</td>
        <td>${esc(fecha(p.created_at))}</td></tr>`).join('')}</tbody></table></div>`;
  };

  let timer = null;
  vista.querySelector('[data-buscar]').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => cargarTabla().catch((e) => toast(e.message, 'error')), 300);
  });
  vista.querySelector('[data-estado]').addEventListener('change', () => cargarTabla().catch((e) => toast(e.message, 'error')));
  await cargarTabla();
}

async function detallePedido(codigo) {
  const { pedido: p } = await api(`/admin/pedidos/${encodeURIComponent(codigo)}`);
  const pago = p.pago;
  const despacho = p.despacho.tipo === 'domicilio'
    ? `${esc(p.despacho.calle)}${p.despacho.depto ? ', ' + esc(p.despacho.depto) : ''}<br>${esc(p.despacho.comuna)}, ${esc(p.despacho.region)}${p.despacho.referencia ? `<br><span class="admin-muted">Ref.: ${esc(p.despacho.referencia)}</span>` : ''}`
    : 'Retiro';

  vista.innerHTML = `
    <header class="admin__encabezado">
      <div>
        <p class="eyebrow"><a href="#pedidos">← Pedidos</a></p>
        <h1>Pedido ${esc(p.codigo)}</h1>
        <p>${esc(fecha(p.created_at))} · ${badge(p.estado, p.estado_nombre)}</p>
      </div>
    </header>

    ${p.siguiente ? `<div class="admin-accion">
      <div>
        <strong>Siguiente paso: ${esc(ESTADO_NOMBRE[p.siguiente])}</strong>
        <p>Úsalo cuando el pedido cambie de etapa. Queda registrado con la fecha y hora.</p>
      </div>
      <button class="btn btn-primario" type="button" data-avanzar>Marcar como ${esc(ESTADO_NOMBRE[p.siguiente])}</button>
    </div>` : `<p class="admin-muted" style="margin-bottom:20px">Este pedido ya no tiene pasos pendientes en el panel.</p>`}

    <div class="admin-grid-2">
      <section class="admin-caja">
        <h2>Cliente</h2>
        <dl>
          <dt>Nombre</dt><dd>${esc(p.cliente.nombre)} ${esc(p.cliente.apellido)}</dd>
          <dt>Correo</dt><dd>${esc(p.cliente.email)}</dd>
          <dt>Teléfono</dt><dd>${esc(p.cliente.telefono)}</dd>
          <dt>Cuenta</dt><dd>${p.cliente.con_cuenta ? 'Con cuenta' : 'Compra como invitada'}</dd>
        </dl>
      </section>
      <section class="admin-caja">
        <h2>Despacho</h2>
        <p style="color:var(--tinta);font-size:15px">${despacho}</p>
      </section>
      <section class="admin-caja">
        <h2>Pago</h2>
        ${pago ? `<dl>
          <dt>Estado</dt><dd>${esc(pago.estado)}</dd>
          <dt>Autorización</dt><dd>${esc(pago.authorization_code || '—')}</dd>
          <dt>Tarjeta</dt><dd>${pago.card_last4 ? '**** ' + esc(pago.card_last4) : '—'}</dd>
          <dt>Cuotas</dt><dd>${esc(pago.installments_number ?? 0)}</dd>
        </dl>` : '<p>Aún no hay un pago registrado para este pedido.</p>'}
      </section>
      <section class="admin-caja">
        <h2>Historial</h2>
        <ol class="admin-historial">
          ${p.historial.map((h) => `<li>${esc(h.estado_nombre)}${h.nota ? ` · ${esc(h.nota)}` : ''}<small>${esc(fecha(h.created_at))}</small></li>`).join('')}
        </ol>
      </section>
    </div>

    <section class="admin-caja">
      <h2>Productos</h2>
      <div class="admin-tabla"><table class="tabla">
        <thead><tr><th>Producto</th><th>Color</th><th>Talla</th><th>Cant.</th><th>Precio</th><th>Subtotal</th></tr></thead>
        <tbody>${p.items.map((i) => `<tr>
          <td>${esc(i.producto_nombre)}</td><td>${esc(i.color_nombre)}</td><td>${esc(i.talla)}</td>
          <td>${i.cantidad}</td><td>${clp(i.precio_unitario)}</td><td>${clp(i.subtotal)}</td></tr>`).join('')}</tbody>
      </table></div>
      <div class="admin-totales">
        <div><span>Subtotal</span><span>${clp(p.subtotal)}</span></div>
        <div><span>Despacho</span><span>${p.costo_envio === 0 ? 'Gratis' : clp(p.costo_envio)}</span></div>
        <div class="total"><span>Total</span><span>${clp(p.total)}</span></div>
      </div>
    </section>`;

  vista.querySelector('[data-avanzar]')?.addEventListener('click', async (e) => {
    if (!confirm(`¿Marcar el pedido ${p.codigo} como "${ESTADO_NOMBRE[p.siguiente]}"?`)) return;
    e.currentTarget.disabled = true;
    try {
      await api(`/admin/pedidos/${encodeURIComponent(codigo)}/avanzar`, { metodo: 'POST', cuerpo: {} });
      toast(`Pedido actualizado: ${ESTADO_NOMBRE[p.siguiente]}`);
      detallePedido(codigo).catch(mostrarError);
    } catch (err) {
      e.currentTarget.disabled = false;
      toast(err.message, 'error');
    }
  });
}

iniciar();
