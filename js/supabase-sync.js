/**
 * Tempo Inventario — Motor de Sincronización en Tiempo Real con Supabase
 * Permite compartir el inventario actualizado al instante con clientes y vendedores.
 */
(function () {
  const Sync = {
    client: null,
    channel: null,
    connected: false,
    realtimeSubscribed: false,
    syncing: false,
    lastSyncAt: null,
    lastError: null,
    onRemoteChange: null,

    normalizeUrl(rawUrl) {
      const s = (rawUrl || '').trim();
      if (!s) return '';
      try {
        const u = new URL(s);
        return u.origin;
      } catch {
        return s.replace(/\/(rest|auth|storage|realtime)\/v1.*$/i, '').replace(/\/+$/, '');
      }
    },

    getCredentials() {
      const keys = window.TEMPO_CONFIG.STORAGE_KEYS;
      const savedUrl = (localStorage.getItem(keys.SUPABASE_URL) || '').trim();
      const savedKey = (localStorage.getItem(keys.SUPABASE_KEY) || '').trim();
      const url = this.normalizeUrl(savedUrl || (window.TEMPO_CONFIG.SUPABASE_URL || '').trim());
      const anonKey = savedKey || (window.TEMPO_CONFIG.SUPABASE_ANON_KEY || '').trim();
      return { url, anonKey };
    },

    saveCredentials(url, anonKey) {
      const keys = window.TEMPO_CONFIG.STORAGE_KEYS;
      const cleanUrl = this.normalizeUrl(url);
      const cleanKey = (anonKey || '').trim();
      if (cleanUrl && cleanKey) {
        localStorage.setItem(keys.SUPABASE_URL, cleanUrl);
        localStorage.setItem(keys.SUPABASE_KEY, cleanKey);
      } else {
        localStorage.removeItem(keys.SUPABASE_URL);
        localStorage.removeItem(keys.SUPABASE_KEY);
      }
      return this.init(this.onRemoteChange);
    },

    isConfigured() {
      const { url, anonKey } = this.getCredentials();
      return Boolean(url && anonKey && /^https:\/\/.+\.supabase\.co/i.test(url));
    },

    init(onRemoteChange) {
      if (typeof onRemoteChange === 'function') {
        this.onRemoteChange = onRemoteChange;
      }
      this.disconnectRealtime();
      this.client = null;
      this.connected = false;

      const { url, anonKey } = this.getCredentials();
      if (!url || !anonKey) return false;
      if (!window.supabase || typeof window.supabase.createClient !== 'function') {
        console.warn('[TempoSync] Supabase SDK no cargado (modo offline).');
        return false;
      }

      try {
        this.client = window.supabase.createClient(url, anonKey, {
          auth: { persistSession: false },
          global: {
            fetch: (input, init = {}) => fetch(input, { ...init, cache: 'no-store' })
          }
        });
        this.connected = true;
        this.realtimeSubscribed = false;
        this.subscribeRealtime();
        return true;
      } catch (err) {
        console.error('[TempoSync] Error inicializando cliente Supabase:', err);
        this.client = null;
        this.connected = false;
        this.realtimeSubscribed = false;
        return false;
      }
    },

    disconnectRealtime() {
      if (this.channel && this.client) {
        try {
          this.client.removeChannel(this.channel);
        } catch (e) {
          // ignore
        }
      }
      this.channel = null;
      this.realtimeSubscribed = false;
    },

    subscribeRealtime() {
      if (!this.client) return;
      this.disconnectRealtime();

      this.channel = this.client
        .channel('tempo-inventory-live-' + Math.random().toString(36).slice(2, 7))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tempo_products' }, (payload) => {
          if (typeof this.onRemoteChange === 'function') {
            this.onRemoteChange('products', payload);
          }
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tempo_movements' }, (payload) => {
          if (typeof this.onRemoteChange === 'function') {
            this.onRemoteChange('movements', payload);
          }
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tempo_settings' }, (payload) => {
          if (typeof this.onRemoteChange === 'function') {
            this.onRemoteChange('settings', payload);
          }
        })
        .subscribe((status) => {
          this.realtimeSubscribed = status === 'SUBSCRIBED';
          if (status === 'SUBSCRIBED') {
            this.connected = true;
          }
          if (typeof this.onRemoteChange === 'function') {
            this.onRemoteChange('status', { connected: this.connected, realtime: this.realtimeSubscribed });
          }
        });
    },

    toDbProduct(p) {
      return {
        code: String(p.code || '').trim(),
        id: p.id || null,
        upc: String(p.upc || ''),
        brand: String(p.brand || 'CUBITT').toUpperCase(),
        description: String(p.description || p.code || ''),
        category: String(p.category || 'GENERAL'),
        sub_category: String(p.subCategory || ''),
        product_line: String(p.productLine || ''),
        model: String(p.model || ''),
        color: String(p.color || ''),
        color_full: String(p.colorFull || ''),
        status: String(p.status || 'DISPONIBLE').toUpperCase(),
        mayor: Number(p.mayor || 0),
        pvp: Number(p.pvp || 0),
        min_stock: Number(p.minStock ?? 3),
        stock: Number(p.stock || 0),
        stock_by_warehouse: p.stockByWarehouse || {},
        image: String(p.image || 'images/placeholder.svg'),
        images: Array.isArray(p.images) ? p.images : [p.image || 'images/placeholder.svg'],
        notes: String(p.notes || ''),
        updated_at: new Date().toISOString()
      };
    },

    fromDbProduct(row) {
      const images = Array.isArray(row.images) && row.images.length > 0
        ? row.images
        : [row.image || 'images/placeholder.svg'];
      return {
        id: row.id || Date.now(),
        code: String(row.code || '').trim(),
        upc: row.upc || '',
        brand: (row.brand || 'CUBITT').toUpperCase(),
        description: row.description || row.code,
        category: row.category || 'GENERAL',
        subCategory: row.sub_category || '',
        productLine: row.product_line || '',
        model: row.model || '',
        color: row.color || '',
        colorFull: row.color_full || '',
        status: (row.status || 'DISPONIBLE').toUpperCase(),
        mayor: Number(row.mayor || 0),
        pvp: Number(row.pvp || 0),
        minStock: Number(row.min_stock ?? 3),
        stock: Number(row.stock || 0),
        stockByWarehouse: (row.stock_by_warehouse && typeof row.stock_by_warehouse === 'object')
          ? row.stock_by_warehouse
          : {},
        image: row.image || images[0] || 'images/placeholder.svg',
        images,
        notes: row.notes || '',
        updatedAt: row.updated_at || new Date().toISOString()
      };
    },

    toDbMovement(m) {
      return {
        id: String(m.id),
        created_at: m.createdAt || new Date().toISOString(),
        type: String(m.type || 'AJUSTE'),
        product_code: String(m.productCode || ''),
        product_name: String(m.productName || ''),
        warehouse_from: String(m.warehouseFrom || ''),
        warehouse_to: String(m.warehouseTo || ''),
        quantity: Number(m.quantity || 0),
        prev_stock: Number(m.prevStock || 0),
        new_stock: Number(m.newStock || 0),
        note: String(m.note || ''),
        actor: String(m.actor || 'Admin')
      };
    },

    fromDbMovement(row) {
      return {
        id: row.id,
        createdAt: row.created_at,
        type: row.type,
        productCode: row.product_code,
        productName: row.product_name,
        warehouseFrom: row.warehouse_from || '',
        warehouseTo: row.warehouse_to || '',
        quantity: Number(row.quantity || 0),
        prevStock: Number(row.prev_stock || 0),
        newStock: Number(row.new_stock || 0),
        note: row.note || '',
        actor: row.actor || 'Admin'
      };
    },

    async testConnection() {
      if (!this.client) {
        return { ok: false, message: 'Ingresa primero tu Project URL y Anon Key de Supabase.' };
      }
      try {
        const { count, error } = await this.client
          .from('tempo_products')
          .select('code', { count: 'exact' })
          .limit(1);
        if (error) {
          if (error.code === '42P01' || (error.message || '').includes('does not exist')) {
            return {
              ok: false,
              message: 'Conectado a Supabase, pero faltan las tablas. Copia y ejecuta el SQL de instalación en SQL Editor.'
            };
          }
          if (error.code === '42501') {
            return {
              ok: false,
              message: 'Faltan permisos GRANT en Supabase. Ejecuta los GRANT TO anon, authenticated en SQL Editor.'
            };
          }
          return { ok: false, message: `Error de Supabase (${error.code || 'API'}): ${error.message || 'Sin detalle'}` };
        }
        this.connected = true;
        return {
          ok: true,
          count: count || 0,
          message: `Conexión exitosa con Supabase (${count || 0} productos en la nube).`
        };
      } catch (err) {
        return { ok: false, message: `No se pudo conectar: ${err.message || err}` };
      }
    },

    async pullAll() {
      if (!this.client) return { ok: false, error: 'Sin conexión configurada.' };
      this.syncing = true;
      try {
        const [prodRes, movRes, setRes] = await Promise.all([
          this.client.from('tempo_products').select('*').order('code', { ascending: true }).range(0, 1999),
          this.client.from('tempo_movements').select('*').order('created_at', { ascending: false }).limit(500),
          this.client.from('tempo_settings').select('*').eq('id', 'default').maybeSingle()
        ]);

        if (prodRes.error) throw prodRes.error;

        const products = (prodRes.data || []).map((r) => this.fromDbProduct(r));
        const movements = (!movRes.error && movRes.data)
          ? movRes.data.map((r) => this.fromDbMovement(r))
          : null;
        const settings = (!setRes.error && setRes.data && setRes.data.data)
          ? setRes.data.data
          : null;

        this.lastSyncAt = new Date().toISOString();
        this.lastError = null;
        localStorage.setItem(window.TEMPO_CONFIG.STORAGE_KEYS.LAST_SYNC, this.lastSyncAt);
        return { ok: true, products, movements, settings };
      } catch (err) {
        this.lastError = err.message || String(err);
        console.error('[TempoSync] Error descargando de Supabase:', err);
        return { ok: false, error: this.lastError };
      } finally {
        this.syncing = false;
      }
    },

    async pushAllProducts(products, onProgress) {
      if (!this.client) return { ok: false, error: 'Supabase no está configurado.' };
      this.syncing = true;
      try {
        const rows = products.map((p) => this.toDbProduct(p));
        const chunkSize = 50;
        let uploaded = 0;

        for (let i = 0; i < rows.length; i += chunkSize) {
          const chunk = rows.slice(i, i + chunkSize);
          const { error } = await this.client
            .from('tempo_products')
            .upsert(chunk, { onConflict: 'code' });
          if (error) throw error;
          uploaded += chunk.length;
          if (typeof onProgress === 'function') {
            onProgress(uploaded, rows.length);
          }
        }

        this.lastSyncAt = new Date().toISOString();
        localStorage.setItem(window.TEMPO_CONFIG.STORAGE_KEYS.LAST_SYNC, this.lastSyncAt);
        return { ok: true, uploaded };
      } catch (err) {
        console.error('[TempoSync] Error subiendo catálogo:', err);
        return { ok: false, error: err.message || String(err) };
      } finally {
        this.syncing = false;
      }
    },

    async upsertProduct(product, retries = 2) {
      if (!this.client) return { ok: false, offline: true, error: 'Sin conexión a Supabase' };
      const row = this.toDbProduct(product);
      let lastErr = null;
      for (let attempt = 0; attempt <= retries; attempt++) {
        try {
          const { error } = await this.client
            .from('tempo_products')
            .upsert([row], { onConflict: 'code' });
          if (error) throw error;
          this.lastSyncAt = new Date().toISOString();
          this.lastError = null;
          localStorage.setItem(window.TEMPO_CONFIG.STORAGE_KEYS.LAST_SYNC, this.lastSyncAt);
          return { ok: true };
        } catch (err) {
          lastErr = err;
          if (attempt < retries) {
            await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
          }
        }
      }
      this.lastError = lastErr?.message || String(lastErr);
      console.error('[TempoSync] Error guardando producto:', lastErr);
      return { ok: false, error: this.lastError };
    },

    async deleteProduct(code) {
      if (!this.client) return { ok: false, offline: true };
      try {
        const { error } = await this.client
          .from('tempo_products')
          .delete()
          .eq('code', code);
        if (error) throw error;
        return { ok: true };
      } catch (err) {
        console.error('[TempoSync] Error eliminando producto:', err);
        return { ok: false, error: err.message || String(err) };
      }
    },

    async fetchProductByCode(code) {
      if (!this.client) return { ok: false, offline: true };
      try {
        const cleanCode = String(code || '').trim();
        const { data, error } = await this.client
          .from('tempo_products')
          .select('*')
          .ilike('code', cleanCode)
          .limit(1)
          .maybeSingle();
        if (error) throw error;
        return { ok: true, product: data ? this.fromDbProduct(data) : null };
      } catch (err) {
        console.warn('[TempoSync] Error consultando producto en vivo:', err);
        return { ok: false, error: err.message || String(err) };
      }
    },

    async fetchRecentMovementsForProduct(code, limit = 25) {
      if (!this.client) return { ok: false, offline: true, movements: [] };
      try {
        const cleanCode = String(code || '').trim();
        const { data, error } = await this.client
          .from('tempo_movements')
          .select('*')
          .ilike('product_code', cleanCode)
          .order('created_at', { ascending: false })
          .limit(limit);
        if (error) throw error;
        return { ok: true, movements: (data || []).map((r) => this.fromDbMovement(r)) };
      } catch (err) {
        console.warn('[TempoSync] Error consultando movimientos recientes:', err);
        return { ok: false, error: err.message || String(err), movements: [] };
      }
    },

    async fetchLatestMovements(limit = 12) {
      if (!this.client) return { ok: false, offline: true, movements: [] };
      try {
        const { data, error } = await this.client
          .from('tempo_movements')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(limit);
        if (error) throw error;
        return { ok: true, movements: (data || []).map((r) => this.fromDbMovement(r)) };
      } catch (err) {
        return { ok: false, error: err.message || String(err), movements: [] };
      }
    },

    async insertMovement(movement, retries = 2) {
      if (!this.client) return { ok: false, offline: true };
      const row = this.toDbMovement(movement);
      let lastErr = null;
      for (let attempt = 0; attempt <= retries; attempt++) {
        try {
          const { error } = await this.client
            .from('tempo_movements')
            .upsert([row], { onConflict: 'id' });
          if (error) throw error;
          return { ok: true };
        } catch (err) {
          lastErr = err;
          if (attempt < retries) {
            await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
          }
        }
      }
      console.warn('[TempoSync] Error registrando movimiento:', lastErr);
      return { ok: false, error: lastErr?.message || String(lastErr) };
    },

    async saveSettings(settings) {
      if (!this.client) return { ok: false, offline: true };
      try {
        const { error } = await this.client
          .from('tempo_settings')
          .upsert([{ id: 'default', data: settings, updated_at: new Date().toISOString() }], { onConflict: 'id' });
        if (error) throw error;
        return { ok: true };
      } catch (err) {
        console.warn('[TempoSync] Error guardando configuración:', err);
        return { ok: false, error: err.message || String(err) };
      }
    },

    generateDeployConfigJs(settings) {
      const { url, anonKey } = this.getCredentials();
      const safeSettings = JSON.stringify(settings || window.TEMPO_CONFIG.DEFAULT_SETTINGS, null, 2);
      return `/**
 * Tempo Inventario — Configuración Lista para Producción (Vercel / Netlify)
 * Generada automáticamente con tus credenciales de Supabase para acceso en vivo.
 */
window.TEMPO_CONFIG = {
  SUPABASE_URL: ${JSON.stringify(url)},
  SUPABASE_ANON_KEY: ${JSON.stringify(anonKey)},
  DEFAULT_SETTINGS: ${safeSettings},
  STORAGE_KEYS: ${JSON.stringify(window.TEMPO_CONFIG.STORAGE_KEYS, null, 2)},
  SUPABASE_SQL_SCHEMA: ${JSON.stringify(window.TEMPO_CONFIG.SUPABASE_SQL_SCHEMA)}
};
`;
    }
  };

  window.TempoSync = Sync;
})();
