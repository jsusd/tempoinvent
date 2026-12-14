# Tempo Inventario — Catálogo Online & Control Multi-Almacén

Aplicación web independiente de gestión de inventario y catálogo compartible en línea, construida con los **374 productos** (301 Cubitt + 73 Momentop) y todas las imágenes locales (`images/`) y galerías oficiales importadas de `appjdpcubitt.vercel.app`.

## Características Principales

### 1. Vista Clientes (`?modo=clientes`)
- Catálogo visual limpio para compartir con clientes por WhatsApp, Instagram o link directo.
- Filtros instantáneos por marca (**Cubitt / Momentop**), categoría, disponibilidad, precio y búsqueda por nombre/SKU/color/modelo.
- Galería multi-ángulo con vista ampliada (lightbox) y enlaces compartibles por producto (`?producto=CTBLT-1`).
- **Carrito / Cotización por WhatsApp**: el cliente arma su pedido y lo envía formateado directo a tu número de WhatsApp.
- Oculta costos mayoristas y el desglose interno de almacenes.

### 2. Portal Vendedores (`?modo=vendedores`)
- Muestra **stock real por sede** (**Bqto Trinitarias**, **Bqto T-Mania**, **Maracay La Morita** — editables).
- Filtro rápido por sede con existencia disponible y selector entre vista de tarjetas o tabla compacta.
- Opción para mostrar/ocultar costo mayorista y margen (controlado desde Ajustes Admin).
- Botón **Copiar Ficha** (lista para WhatsApp), **Link directo** y **Link Clientes (con el filtro actual)**.

### 3. Panel Administrador (`?modo=admin`)
- Protegido por clave de acceso (clave inicial por defecto: `tempo2026`, personalizable en **Almacenes y Ajustes**).
- **Inventario y Stock**: edición rápida en línea de stock por almacén (`-` / `+` / cantidad), PVP, costo mayorista y estado; creación y edición de productos con gestor multi-foto (subida de imágenes o URLs).
- **Traslados entre Almacenes**: mueve unidades entre sedes validando existencias y registrando cada movimiento.
- **Kardex**: historial auditable de todas las entradas, salidas, ajustes y traslados, exportable a CSV.
- **Excel / CSV & JSON**: exporta e importa el inventario en Excel (`.xlsx`), CSV o respaldo completo JSON.
- **Nube en Línea (Supabase)**: sincronización en tiempo real para que clientes y vendedores vean el stock actualizado al instante.

## Cómo Activar la Sincronización en Línea (Supabase) y Publicar en Vercel

1. Abre `index.html` en tu navegador y entra a **⚙️ Admin** (clave: `tempo2026`) → **☁️ Nube en Línea**.
2. Crea un proyecto gratuito en [supabase.com](https://supabase.com), copia el **SQL de Tablas + Realtime** desde la app y ejecútalo en **SQL Editor → New Query → Run**.
3. En Supabase ve a **Project Settings → API**, copia tu **Project URL** y **anon public key**, pégalos en la app y haz clic en **Guardar y Conectar**.
4. Haz clic en **⬆️ Subir Catálogo Completo a la Nube** para cargar los 374 productos.
5. Haz clic en **📄 Descargar js/config.js listo para Producción** y reemplaza el archivo `js/config.js` en esta carpeta.
6. Sube esta carpeta a **Vercel** (o GitHub + Vercel) — al incluir `js/config.js`, cualquier cliente o vendedor que abra tu enlace se conectará automáticamente al inventario en vivo.
