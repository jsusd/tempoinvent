/**
 * Tempo Inventario — Configuración Lista para Producción (Vercel / Netlify)
 * Generada automáticamente con tus credenciales de Supabase para acceso en vivo.
 */
window.TEMPO_CONFIG = {
  SUPABASE_URL: "https://fsepngbjybzuykwlnerd.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_gjw9obc2VJCNFaVUfFVafQ_JcQtXbNe",
  DEFAULT_SETTINGS: {
  "storeName": "Tempo Inventario",
  "storeTagline": "Catálogo Oficial Cubitt & Momentop",
  "whatsappPhone": "",
  "adminPin": "tempo2026",
  "sellerCanSeeCost": true,
  "clientShowOutOfStock": false,
  "clientShowStockQty": false,
  "warehouses": [
    {
      "id": "barquisimeto_trinitarias",
      "name": "Bqto Trinitarias",
      "color": "#0d9488",
      "active": true,
      "shortName": "Trinitarias"
    },
    {
      "id": "barquisimeto_tmania",
      "name": "Bqto T-Mania",
      "color": "#2563eb",
      "active": true,
      "shortName": "T-Mania"
    },
    {
      "id": "maracay_la_morita",
      "name": "Maracay La Morita",
      "color": "#7c3aed",
      "active": true,
      "shortName": "La Morita"
    }
  ]
},
  STORAGE_KEYS: {
  "PRODUCTS": "tempo_inv_products_v1",
  "MOVEMENTS": "tempo_inv_movements_v1",
  "SETTINGS": "tempo_inv_settings_v1",
  "CART": "tempo_inv_cart_v1",
  "SUPABASE_URL": "tempo_inv_supabase_url_v1",
  "SUPABASE_KEY": "tempo_inv_supabase_key_v1",
  "ADMIN_AUTH": "tempo_inv_admin_session_v1",
  "LAST_SYNC": "tempo_inv_last_sync_v1"
},
  SUPABASE_SQL_SCHEMA: "-- ============================================================\n-- TEMPO INVENTARIO — Esquema Oficial de Base de Datos Supabase\n-- Copia y ejecuta este script una sola vez en:\n-- Supabase Dashboard → SQL Editor → New Query → Run\n-- ============================================================\n\n-- 1. Tabla de Productos e Inventario Multi-Almacén\nCREATE TABLE IF NOT EXISTS public.tempo_products (\n  code TEXT PRIMARY KEY,\n  id BIGINT,\n  upc TEXT DEFAULT '',\n  brand TEXT NOT NULL DEFAULT 'CUBITT',\n  description TEXT NOT NULL,\n  category TEXT NOT NULL DEFAULT 'GENERAL',\n  sub_category TEXT DEFAULT '',\n  product_line TEXT DEFAULT '',\n  model TEXT DEFAULT '',\n  color TEXT DEFAULT '',\n  color_full TEXT DEFAULT '',\n  status TEXT NOT NULL DEFAULT 'DISPONIBLE',\n  mayor NUMERIC(12, 2) NOT NULL DEFAULT 0,\n  pvp NUMERIC(12, 2) NOT NULL DEFAULT 0,\n  min_stock INTEGER NOT NULL DEFAULT 3,\n  stock INTEGER NOT NULL DEFAULT 0,\n  stock_by_warehouse JSONB NOT NULL DEFAULT '{}'::jsonb,\n  image TEXT DEFAULT 'images/placeholder.svg',\n  images JSONB NOT NULL DEFAULT '[]'::jsonb,\n  notes TEXT DEFAULT '',\n  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()\n);\n\n-- 2. Tabla de Kardex / Movimientos de Inventario\nCREATE TABLE IF NOT EXISTS public.tempo_movements (\n  id TEXT PRIMARY KEY,\n  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),\n  type TEXT NOT NULL,\n  product_code TEXT NOT NULL,\n  product_name TEXT NOT NULL DEFAULT '',\n  warehouse_from TEXT DEFAULT '',\n  warehouse_to TEXT DEFAULT '',\n  quantity INTEGER NOT NULL DEFAULT 0,\n  prev_stock INTEGER NOT NULL DEFAULT 0,\n  new_stock INTEGER NOT NULL DEFAULT 0,\n  note TEXT DEFAULT '',\n  actor TEXT DEFAULT 'Admin'\n);\n\n-- 3. Tabla de Configuración General y Almacenes\nCREATE TABLE IF NOT EXISTS public.tempo_settings (\n  id TEXT PRIMARY KEY DEFAULT 'default',\n  data JSONB NOT NULL DEFAULT '{}'::jsonb,\n  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()\n);\n\n-- Índices para búsquedas ultrarrápidas\nCREATE INDEX IF NOT EXISTS idx_tempo_products_brand ON public.tempo_products (brand);\nCREATE INDEX IF NOT EXISTS idx_tempo_products_category ON public.tempo_products (category);\nCREATE INDEX IF NOT EXISTS idx_tempo_products_status ON public.tempo_products (status);\nCREATE INDEX IF NOT EXISTS idx_tempo_movements_created ON public.tempo_movements (created_at DESC);\n\n-- Habilitar RLS con acceso abierto para sincronización directa desde la app\n-- (Nota: la protección de edición en la interfaz se gestiona con tu clave Admin)\nALTER TABLE public.tempo_products ENABLE ROW LEVEL SECURITY;\nALTER TABLE public.tempo_movements ENABLE ROW LEVEL SECURITY;\nALTER TABLE public.tempo_settings ENABLE ROW LEVEL SECURITY;\n\nDROP POLICY IF EXISTS \"tempo_products_public_all\" ON public.tempo_products;\nCREATE POLICY \"tempo_products_public_all\"\n  ON public.tempo_products FOR ALL\n  USING (true) WITH CHECK (true);\n\nDROP POLICY IF EXISTS \"tempo_movements_public_all\" ON public.tempo_movements;\nCREATE POLICY \"tempo_movements_public_all\"\n  ON public.tempo_movements FOR ALL\n  USING (true) WITH CHECK (true);\n\nDROP POLICY IF EXISTS \"tempo_settings_public_all\" ON public.tempo_settings;\nCREATE POLICY \"tempo_settings_public_all\"\n  ON public.tempo_settings FOR ALL\n  USING (true) WITH CHECK (true);\n\n-- Activar Realtime para actualizaciones en vivo en clientes y vendedores\nDO $$\nBEGIN\n  IF NOT EXISTS (\n    SELECT 1 FROM pg_publication_tables\n    WHERE pubname = 'supabase_realtime' AND tablename = 'tempo_products'\n  ) THEN\n    ALTER PUBLICATION supabase_realtime ADD TABLE public.tempo_products;\n  END IF;\n  IF NOT EXISTS (\n    SELECT 1 FROM pg_publication_tables\n    WHERE pubname = 'supabase_realtime' AND tablename = 'tempo_movements'\n  ) THEN\n    ALTER PUBLICATION supabase_realtime ADD TABLE public.tempo_movements;\n  END IF;\n  IF NOT EXISTS (\n    SELECT 1 FROM pg_publication_tables\n    WHERE pubname = 'supabase_realtime' AND tablename = 'tempo_settings'\n  ) THEN\n    ALTER PUBLICATION supabase_realtime ADD TABLE public.tempo_settings;\n  END IF;\nEND $$;\n"
};
