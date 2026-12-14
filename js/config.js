/**
 * Tempo Inventario — Configuración Global y Esquema Supabase
 *
 * Para desplegar en línea (Vercel / Netlify) con sincronización automática para
 * todos tus clientes y vendedores: pega aquí tu SUPABASE_URL y SUPABASE_ANON_KEY
 * (también puedes generar este archivo automáticamente desde Admin → Nube en Línea).
 */
window.TEMPO_CONFIG = {
  // === CREDENCIALES SUPABASE (opcional aquí; también configurables desde el Panel Admin) ===
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',

  // === IDENTIDAD Y AJUSTES POR DEFECTO ===
  DEFAULT_SETTINGS: {
    storeName: 'tempo',
    storeTagline: 'VIVE EN MOVIMIENTO',
    whatsappPhone: '', // Ej: 584121234567 (código de país + número sin + ni espacios)
    adminPin: 'tempo2026',
    sellerCanSeeCost: true,
    clientShowOutOfStock: false,
    clientShowStockQty: false,
    warehouses: [
      { id: 'barquisimeto_trinitarias', name: 'Bqto Trinitarias', shortName: 'Trinitarias', color: '#0d9488', active: true },
      { id: 'barquisimeto_tmania', name: 'Bqto T-Mania', shortName: 'T-Mania', color: '#2563eb', active: true },
      { id: 'maracay_la_morita', name: 'Maracay La Morita', shortName: 'La Morita', color: '#7c3aed', active: true }
    ]
  },

  // === CLAVES DE ALMACENAMIENTO LOCAL ===
  STORAGE_KEYS: {
    PRODUCTS: 'tempo_inv_products_v1',
    MOVEMENTS: 'tempo_inv_movements_v1',
    SETTINGS: 'tempo_inv_settings_v1',
    CART: 'tempo_inv_cart_v1',
    SUPABASE_URL: 'tempo_inv_supabase_url_v1',
    SUPABASE_KEY: 'tempo_inv_supabase_key_v1',
    ADMIN_AUTH: 'tempo_inv_admin_session_v1',
    LAST_SYNC: 'tempo_inv_last_sync_v1'
  },

  // === SQL DE INSTALACIÓN RÁPIDA EN SUPABASE (SQL Editor) ===
  SUPABASE_SQL_SCHEMA: `-- ============================================================
-- TEMPO INVENTARIO — Esquema Oficial de Base de Datos Supabase
-- Copia y ejecuta este script una sola vez en:
-- Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================

-- 1. Tabla de Productos e Inventario Multi-Almacén
CREATE TABLE IF NOT EXISTS public.tempo_products (
  code TEXT PRIMARY KEY,
  id BIGINT,
  upc TEXT DEFAULT '',
  brand TEXT NOT NULL DEFAULT 'CUBITT',
  description TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'GENERAL',
  sub_category TEXT DEFAULT '',
  product_line TEXT DEFAULT '',
  model TEXT DEFAULT '',
  color TEXT DEFAULT '',
  color_full TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'DISPONIBLE',
  mayor NUMERIC(12, 2) NOT NULL DEFAULT 0,
  pvp NUMERIC(12, 2) NOT NULL DEFAULT 0,
  min_stock INTEGER NOT NULL DEFAULT 3,
  stock INTEGER NOT NULL DEFAULT 0,
  stock_by_warehouse JSONB NOT NULL DEFAULT '{}'::jsonb,
  image TEXT DEFAULT 'images/placeholder.svg',
  images JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Tabla de Kardex / Movimientos de Inventario
CREATE TABLE IF NOT EXISTS public.tempo_movements (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  type TEXT NOT NULL,
  product_code TEXT NOT NULL,
  product_name TEXT NOT NULL DEFAULT '',
  warehouse_from TEXT DEFAULT '',
  warehouse_to TEXT DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 0,
  prev_stock INTEGER NOT NULL DEFAULT 0,
  new_stock INTEGER NOT NULL DEFAULT 0,
  note TEXT DEFAULT '',
  actor TEXT DEFAULT 'Admin'
);

-- 3. Tabla de Configuración General y Almacenes
CREATE TABLE IF NOT EXISTS public.tempo_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Índices para búsquedas ultrarrápidas
CREATE INDEX IF NOT EXISTS idx_tempo_products_brand ON public.tempo_products (brand);
CREATE INDEX IF NOT EXISTS idx_tempo_products_category ON public.tempo_products (category);
CREATE INDEX IF NOT EXISTS idx_tempo_products_status ON public.tempo_products (status);
CREATE INDEX IF NOT EXISTS idx_tempo_movements_created ON public.tempo_movements (created_at DESC);

-- Habilitar RLS con acceso abierto para sincronización directa desde la app
-- (Nota: la protección de edición en la interfaz se gestiona con tu clave Admin)
ALTER TABLE public.tempo_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tempo_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tempo_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tempo_products_public_all" ON public.tempo_products;
CREATE POLICY "tempo_products_public_all"
  ON public.tempo_products FOR ALL
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "tempo_movements_public_all" ON public.tempo_movements;
CREATE POLICY "tempo_movements_public_all"
  ON public.tempo_movements FOR ALL
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "tempo_settings_public_all" ON public.tempo_settings;
CREATE POLICY "tempo_settings_public_all"
  ON public.tempo_settings FOR ALL
  USING (true) WITH CHECK (true);

-- Activar Realtime para actualizaciones en vivo en clientes y vendedores
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'tempo_products'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.tempo_products;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'tempo_movements'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.tempo_movements;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'tempo_settings'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.tempo_settings;
  END IF;
END $$;
`
};
