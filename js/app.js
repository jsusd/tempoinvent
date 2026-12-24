/**
 * Tempo Inventario — Aplicación Principal
 * 3 Modos: Clientes (Catálogo Público + WhatsApp) · Vendedores (Stock por Sede) · Admin (Multi-Almacén + Nube Supabase)
 */
(function () {
  const CFG = window.TEMPO_CONFIG;
  const KEYS = CFG.STORAGE_KEYS;

  // ==========================================================================
  // APPLICATION STATE
  // ==========================================================================
  const state = {
    mode: 'clientes', // 'clientes' | 'vendedores' | 'admin'
    adminUnlocked: false,
    adminTab: 'inventory', // 'inventory' | 'transfers' | 'kardex' | 'settings' | 'cloud'

    products: [],
    movements: [],
    settings: JSON.parse(JSON.stringify(CFG.DEFAULT_SETTINGS)),
    cart: [], // [{ code, qty }]

    // Catalog filters (Clientes & Vendedores)
    search: '',
    brand: 'ALL',
    category: 'ALL',
    sort: 'featured',
    onlyAvailable: true,
    sellerWarehouseFilter: 'ALL', // 'ALL' | warehouse.id
    sellerShowCost: false,
    sellerLayout: 'cards', // 'cards' | 'table'
    catalogPage: 1,
    catalogPerPage: 48,

    // Admin filters
    adminPage: 1,
    adminPerPage: 50,

    // Product editor temporary photos list
    editorPhotos: [],

    // Active detail modal product code
    detailProductCode: null,
    detailImageIdx: 0
  };
  window.tempoState = state;

  // ==========================================================================
  // UTILITIES
  // ==========================================================================
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatMoney(val) {
    const num = Number(val || 0);
    return '$' + num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function formatDate(iso) {
    if (!iso) return '-';
    try {
      const d = new Date(iso);
      return d.toLocaleString('es-VE', {
        day: '2-digit', month: '2-digit', year: '2-digit',
        hour: '2-digit', minute: '2-digit'
      });
    } catch {
      return iso;
    }
  }

  function getActiveWarehouses() {
    const list = (state.settings && Array.isArray(state.settings.warehouses))
      ? state.settings.warehouses
      : CFG.DEFAULT_SETTINGS.warehouses;
    const active = list.filter((w) => w.active !== false);
    return active.length > 0 ? active : list;
  }

  function getWarehouseById(id) {
    const list = state.settings.warehouses || [];
    return list.find((w) => w.id === id) || { id, name: id, shortName: id, color: '#64748b' };
  }

  function computeTotalStock(product) {
    const whs = getActiveWarehouses();
    const map = product.stockByWarehouse || {};
    let total = 0;
    for (const w of whs) {
      total += Math.max(0, parseInt(map[w.id] || 0, 10) || 0);
    }
    return total;
  }

  function normalizeProduct(p) {
    const whs = getActiveWarehouses();
    const map = (p.stockByWarehouse && typeof p.stockByWarehouse === 'object') ? { ...p.stockByWarehouse } : {};
    for (const w of whs) {
      if (map[w.id] === undefined || isNaN(Number(map[w.id]))) {
        map[w.id] = 0;
      } else {
        map[w.id] = Math.max(0, parseInt(map[w.id], 10));
      }
    }
    const total = whs.reduce((acc, w) => acc + (map[w.id] || 0), 0);
    const images = Array.isArray(p.images) && p.images.length > 0
      ? p.images.filter(Boolean)
      : [p.image || 'images/placeholder.svg'];

    const brand = (p.brand || ((p.category || '').toUpperCase().includes('MOMENTOP') ? 'MOMENTOP' : 'CUBITT')).toUpperCase();
    const status = (p.status || (total > 0 ? 'DISPONIBLE' : 'AGOTADO')).toUpperCase();

    return {
      id: p.id || Date.now() + Math.floor(Math.random() * 1000),
      code: String(p.code || '').trim(),
      upc: String(p.upc || '').trim(),
      brand,
      description: String(p.description || p.code || 'Producto').trim(),
      category: String(p.category || 'GENERAL').trim(),
      subCategory: String(p.subCategory || '').trim(),
      productLine: String(p.productLine || '').trim(),
      model: String(p.model || '').trim(),
      color: String(p.color || '').trim(),
      colorFull: String(p.colorFull || '').trim(),
      status,
      mayor: Math.max(0, Number(p.mayor || 0)),
      pvp: Math.max(0, Number(p.pvp ?? p.pvpActual ?? p.pvpTienda ?? 0)),
      minStock: Math.max(0, parseInt(p.minStock ?? 3, 10) || 0),
      stockByWarehouse: map,
      stock: total,
      image: images[0] || 'images/placeholder.svg',
      images,
      notes: String(p.notes || ''),
      updatedAt: p.updatedAt || new Date().toISOString()
    };
  }

  function findProduct(code) {
    const key = String(code || '').trim().toUpperCase();
    return state.products.find((p) => p.code.toUpperCase() === key) || null;
  }

  function isProductAvailable(p) {
    if (p.status === 'BAJO_PEDIDO') return true;
    return p.stock > 0 && p.status !== 'AGOTADO';
  }

  function getProductStatusInfo(p) {
    if (p.status === 'BAJO_PEDIDO') {
      return { cls: 'pedido', label: 'Bajo pedido' };
    }
    if (p.stock > 0 && p.status !== 'AGOTADO') {
      if (p.stock <= (p.minStock || 3)) {
        return { cls: 'bajo', label: state.mode === 'clientes' && !state.settings.clientShowStockQty ? 'Últimas uds' : `Bajo (${p.stock})` };
      }
      return {
        cls: 'disponible',
        label: state.mode === 'clientes'
          ? (state.settings.clientShowStockQty ? `Disponible (${p.stock})` : 'Disponible')
          : `${p.stock} uds`
      };
    }
    return { cls: 'agotado', label: 'Agotado' };
  }

  function showToast(msg, type = 'info') {
    const stack = document.getElementById('toastStack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = 'all 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 3200);
  }

  function copyToClipboard(text, successMsg = 'Copiado al portapapeles') {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(() => showToast(successMsg, 'success')).catch(() => fallbackCopy(text, successMsg));
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(successMsg, 'success');
    } catch {
      showToast('No se pudo copiar automáticamente.', 'warning');
    }
    ta.remove();
  }

  // ==========================================================================
  // PERSISTENCE (LOCALSTORAGE + SUPABASE)
  // ==========================================================================
  function normalizeSearchText(str) {
    return String(str ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function matchesProductQuery(p, rawQuery) {
    const q = normalizeSearchText(rawQuery).trim();
    if (!q) return true;
    const hay = normalizeSearchText(`${p.code} ${p.description} ${p.category} ${p.brand} ${p.color} ${p.colorFull} ${p.model} ${p.upc}`);
    if (hay.includes(q)) return true;
    const compactQ = q.replace(/[-\s]+/g, '');
    const compactCode = normalizeSearchText(p.code).replace(/[-\s]+/g, '');
    return compactQ.length > 0 && compactCode.includes(compactQ);
  }

  // ==========================================================================
  // CLASIFICACIÓN Y ORDENAMIENTO NATURAL POR TIPO / FAMILIA / CÓDIGO SKU
  // ==========================================================================
  const BRAND_SORT_ORDER = { CUBITT: 1, MOMENTOP: 2 };
  const CATEGORY_SORT_ORDER = [
    'RELOJ INTELIGENTE C/ CONEXIÓN BLUETOOTH',
    'AUDÍFONO INALAMBRICO',
    'BOCINA C/ CONEXIÓN BLUETOOTH',
    'TERMO PARA AGUA',
    'TERMO PARA CAFÉ',
    'BOLSOS CUBITT',
    'TOTE BAG',
    'SPORTBELT',
    'GORRA',
    'BÁSCULA DIGITAL CORPORAL',
    'BÁSCULA DIGITAL COCINA',
    'BANDA DE RESISTENCIA',
    'CORREA CUBITT DE SILICON P/RELOJ',
    'CARGADOR PARA RELOJ',
    'PROTECTOR DE PANTALLA P/RELOJ',
    'TERMO PARA AGUA - WATER BOTTLE MOMENTOP',
    'TERMO PARA AGUA - TUMBLER MOMENTOP',
    'CAVAS Y COOLERS MOMENTOP',
    'BOLSOS CUBITT - SOFT COOLER MOMENTOP'
  ];

  function getCategoryRank(cat) {
    const norm = normalizeSearchText(cat).trim();
    const idx = CATEGORY_SORT_ORDER.findIndex((c) => normalizeSearchText(c) === norm);
    return idx >= 0 ? idx : 999;
  }

  function getSkuFamilyKey(p) {
    const code = String(p.code || '').trim().toUpperCase();
    // Para Momentop agrupamos primero por modelo (40 OZ, 32 OZ, 22 OZ, 20 OZ, 12 OZ...) y luego por código
    if (p.brand === 'MOMENTOP' && p.model) {
      return normalizeSearchText(p.model);
    }
    // Para Cubitt extraemos la familia del código (ej: CTHB, CTBJ, CT-MUG, CT-TUMB, CTBPK, CTBLT, CTDUF, CTHR, CT-AURA)
    const clean = code.replace(/^CT-?/, 'CT');
    const prefix = clean.replace(/[0-9].*$/, '').replace(/-+$/, '');
    return prefix || code;
  }

  function compareProductsByTypeAndCode(a, b) {
    // 1) Marca (Cubitt primero, luego Momentop, luego otras)
    const brandA = BRAND_SORT_ORDER[a.brand] || 99;
    const brandB = BRAND_SORT_ORDER[b.brand] || 99;
    if (brandA !== brandB) return brandA - brandB;

    // 2) Categoría / Tipo de producto
    const catRankA = getCategoryRank(a.category);
    const catRankB = getCategoryRank(b.category);
    if (catRankA !== catRankB) return catRankA - catRankB;
    const catCmp = String(a.category || '').localeCompare(String(b.category || ''), 'es', { sensitivity: 'base' });
    if (catCmp !== 0) return catCmp;

    // 3) Sub-familia por prefijo de código o modelo (ej. todos los Hydro CTHB juntos, todos los Backpack CTBPK juntos)
    const famCmp = getSkuFamilyKey(a).localeCompare(getSkuFamilyKey(b), 'es', { numeric: true, sensitivity: 'base' });
    if (famCmp !== 0) return famCmp;

    // 4) Código SKU en orden natural numérico (CTBPK-1, CTBPK-2 ... CTBPK-9, CTBPK-9E)
    return String(a.code || '').localeCompare(String(b.code || ''), 'es', { numeric: true, sensitivity: 'base' });
  }

  function sortProductsInPlace() {
    state.products.sort(compareProductsByTypeAndCode);
  }

  function mergeOfficialCatalogUpdates() {
    if (!Array.isArray(window.TEMPO_INITIAL_PRODUCTS)) return false;
    const officialByCode = new Map(
      window.TEMPO_INITIAL_PRODUCTS.map((p) => [String(p.code || '').toUpperCase(), p])
    );
    const existingCodes = new Set(state.products.map((p) => p.code.toUpperCase()));
    let changed = false;

    state.products.forEach((p) => {
      const off = officialByCode.get(p.code.toUpperCase());
      if (!off || !Array.isArray(off.images) || off.images.length === 0) return;
      const hasCustomUploaded = Array.isArray(p.images) && p.images.some((u) => typeof u === 'string' && u.startsWith('data:image'));
      if (!hasCustomUploaded && (p.images.length < off.images.length || p.image !== off.image)) {
        p.image = off.image;
        p.images = [...off.images];
        changed = true;
      }
    });

    window.TEMPO_INITIAL_PRODUCTS.forEach((off) => {
      const codeKey = String(off.code || '').toUpperCase();
      if (codeKey && !existingCodes.has(codeKey)) {
        state.products.unshift(normalizeProduct(off));
        existingCodes.add(codeKey);
        changed = true;
      }
    });

    return changed;
  }

  function loadLocalData() {
    try {
      const savedSettings = localStorage.getItem(KEYS.SETTINGS);
      if (savedSettings) {
        state.settings = { ...CFG.DEFAULT_SETTINGS, ...JSON.parse(savedSettings) };
      }
    } catch (e) {
      console.warn('Settings load error:', e);
    }

    try {
      const savedProducts = localStorage.getItem(KEYS.PRODUCTS);
      if (savedProducts) {
        const parsed = JSON.parse(savedProducts);
        if (Array.isArray(parsed) && parsed.length > 0) {
          state.products = parsed.map(normalizeProduct);
        }
      }
    } catch (e) {
      console.warn('Products load error:', e);
    }

    if (state.products.length === 0 && Array.isArray(window.TEMPO_INITIAL_PRODUCTS)) {
      state.products = window.TEMPO_INITIAL_PRODUCTS.map(normalizeProduct);
      sortProductsInPlace();
      saveProductsLocal();
    } else if (mergeOfficialCatalogUpdates()) {
      sortProductsInPlace();
      saveProductsLocal();
    } else {
      sortProductsInPlace();
    }

    try {
      const savedMov = localStorage.getItem(KEYS.MOVEMENTS);
      if (savedMov) state.movements = JSON.parse(savedMov) || [];
    } catch (e) {
      state.movements = [];
    }

    try {
      const savedCart = localStorage.getItem(KEYS.CART);
      if (savedCart) state.cart = JSON.parse(savedCart) || [];
    } catch (e) {
      state.cart = [];
    }

    state.adminUnlocked = sessionStorage.getItem(KEYS.ADMIN_AUTH) === '1';
    state.onlyAvailable = !state.settings.clientShowOutOfStock;
  }

  function saveProductsLocal() {
    try {
      localStorage.setItem(KEYS.PRODUCTS, JSON.stringify(state.products));
    } catch (e) {
      console.error('LocalStorage quota warning:', e);
      showToast('Memoria local casi llena. Conecta Supabase o reduce fotos pesadas.', 'warning');
    }
  }

  function saveMovementsLocal() {
    try {
      localStorage.setItem(KEYS.MOVEMENTS, JSON.stringify(state.movements.slice(0, 800)));
    } catch (e) {
      console.warn('Movements save warning:', e);
    }
  }

  function saveSettingsLocal() {
    try {
      localStorage.setItem(KEYS.SETTINGS, JSON.stringify(state.settings));
    } catch (e) {
      console.warn('Settings save warning:', e);
    }
  }

  function saveCartLocal() {
    try {
      localStorage.setItem(KEYS.CART, JSON.stringify(state.cart));
    } catch (e) {
      // ignore
    }
  }

  function recordMovement(mov) {
    const entry = {
      id: 'MOV-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase(),
      createdAt: new Date().toISOString(),
      type: mov.type || 'AJUSTE',
      productCode: mov.productCode || '',
      productName: mov.productName || '',
      warehouseFrom: mov.warehouseFrom || '',
      warehouseTo: mov.warehouseTo || '',
      quantity: Number(mov.quantity || 0),
      prevStock: Number(mov.prevStock || 0),
      newStock: Number(mov.newStock || 0),
      note: mov.note || '',
      actor: mov.actor || getOperatorName()
    };
    state.movements.unshift(entry);
    saveMovementsLocal();
    if (window.TempoSync && window.TempoSync.connected) {
      window.TempoSync.insertMovement(entry);
    }
    return entry;
  }

  // ==========================================================================
  // SUPABASE REAL-TIME INTEGRATION (CON COLA DE ESCRITURA + REINTENTOS)
  // ==========================================================================
  const pendingWrites = new Map(); // codeUpper -> product snapshot
  const recentLocalEdits = new Map(); // codeUpper -> timestamp ms
  let inflightWritesCount = 0;

  function isUserEditingField() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = (el.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  async function flushPendingWrites(showSuccessToast = false) {
    if (!window.TempoSync || !window.TempoSync.connected || pendingWrites.size === 0) return true;
    const entries = [...pendingWrites.entries()];
    let allOk = true;
    for (const [codeKey, prod] of entries) {
      inflightWritesCount++;
      updateSyncStatusUI();
      const res = await window.TempoSync.upsertProduct(prod, 2);
      inflightWritesCount = Math.max(0, inflightWritesCount - 1);
      if (res.ok) {
        // Only remove if no newer local edit replaced it while in flight
        if (pendingWrites.get(codeKey) === prod) {
          pendingWrites.delete(codeKey);
        }
      } else {
        allOk = false;
      }
    }
    updateSyncStatusUI();
    if (allOk && showSuccessToast && entries.length > 0) {
      showToast(`☁️ ${entries.length} cambio(s) sincronizados en la nube`, 'success');
    }
    return allOk;
  }

  async function pullFreshFromCloud(showFeedback = false) {
    if (!window.TempoSync || !window.TempoSync.connected || window.TempoSync.syncing) return false;
    // 1) Siempre enviar primero cualquier cambio local pendiente antes de descargar
    if (pendingWrites.size > 0) {
      await flushPendingWrites(false);
    }
    if (inflightWritesCount > 0) return false;

    const res = await window.TempoSync.pullAll();
    if (res.ok) {
      if (res.settings && typeof res.settings === 'object') {
        state.settings = { ...CFG.DEFAULT_SETTINGS, ...res.settings };
        saveSettingsLocal();
      }
      if (Array.isArray(res.products) && res.products.length > 0) {
        const now = Date.now();
        const localByCode = new Map(state.products.map((p) => [p.code.toUpperCase(), p]));
        const remoteList = res.products.map((rp) => {
          const norm = normalizeProduct(rp);
          const key = norm.code.toUpperCase();
          // Nunca sobreescribir un producto que tiene un guardado pendiente o fue editado hace < 5s
          const recentTs = recentLocalEdits.get(key) || 0;
          if (pendingWrites.has(key) || (now - recentTs < 5000)) {
            return localByCode.get(key) || norm;
          }
          return norm;
        });
        state.products = remoteList;
        mergeOfficialCatalogUpdates();
        sortProductsInPlace();
        saveProductsLocal();
      }
      if (Array.isArray(res.movements)) {
        state.movements = res.movements;
        saveMovementsLocal();
      }
      applyBranding();
      // Evitar perder el foco del teclado si el admin está escribiendo en un input
      if (!isUserEditingField() || showFeedback) {
        renderCurrentView();
      }
      updateSyncStatusUI();
      if (showFeedback) {
        showToast(`🔄 Inventario actualizado en vivo (${state.products.length} SKUs)`, 'success');
      }
      return true;
    } else if (showFeedback) {
      showToast(`⚠️ Error sincronizando con la nube: ${res.error || 'sin conexión'}`, 'warning');
    }
    return false;
  }

  async function initCloudSync() {
    if (!window.TempoSync) return;
    const ok = window.TempoSync.init(handleRemoteSupabaseEvent);
    updateSyncStatusUI();
    if (ok) {
      await pullFreshFromCloud(false);

      // En teléfonos (iOS/Android) los WebSockets se pausan en segundo plano o bfcache:
      // refrescar automáticamente al volver, recuperar red, enfocar y periódicamente.
      if (!window._tempoCloudListenersBound) {
        window._tempoCloudListenersBound = true;
        const triggerSync = () => {
          if (!document.hidden && window.TempoSync && window.TempoSync.connected) {
            pullFreshFromCloud(false);
          }
        };
        document.addEventListener('visibilitychange', triggerSync);
        window.addEventListener('focus', triggerSync);
        window.addEventListener('pageshow', triggerSync);
        window.addEventListener('online', () => {
          if (window.TempoSync && window.TempoSync.connected) {
            flushPendingWrites(true).then(() => pullFreshFromCloud(false));
          }
        });
        setInterval(() => {
          if (document.hidden || !window.TempoSync || !window.TempoSync.connected) return;
          if (pendingWrites.size > 0) {
            flushPendingWrites(false);
            return;
          }
          if (!isUserEditingField()) {
            pullFreshFromCloud(false);
          }
        }, 10000);
      }
    }
  }

  function handleRemoteSupabaseEvent(table, payload) {
    if (table === 'status') {
      updateSyncStatusUI();
      return;
    }
    if (table === 'products' && payload) {
      if (payload.eventType === 'DELETE' && payload.old && payload.old.code) {
        const delCode = String(payload.old.code).toUpperCase();
        if (!pendingWrites.has(delCode)) {
          state.products = state.products.filter((p) => p.code.toUpperCase() !== delCode);
        }
      } else if (payload.new && payload.new.code) {
        const updated = normalizeProduct(window.TempoSync.fromDbProduct(payload.new));
        const key = updated.code.toUpperCase();
        const recentTs = recentLocalEdits.get(key) || 0;
        if (pendingWrites.has(key) || (Date.now() - recentTs < 3000)) return;
        const idx = state.products.findIndex((p) => p.code.toUpperCase() === key);
        if (idx >= 0) state.products[idx] = updated;
        else state.products.push(updated);
      }
      sortProductsInPlace();
      saveProductsLocal();
      if (!isUserEditingField()) renderCurrentView();
    } else if (table === 'movements' && payload && payload.new) {
      const mov = window.TempoSync.fromDbMovement(payload.new);
      if (!state.movements.some((m) => m.id === mov.id)) {
        state.movements.unshift(mov);
        saveMovementsLocal();
        if (state.mode === 'admin' && state.adminTab === 'kardex') renderKardexTable();
      }
    } else if (table === 'settings' && payload && payload.new && payload.new.data) {
      state.settings = { ...CFG.DEFAULT_SETTINGS, ...payload.new.data };
      saveSettingsLocal();
      applyBranding();
      if (!isUserEditingField()) renderCurrentView();
    }
  }

  function updateSyncStatusUI() {
    const pill = document.getElementById('syncStatusPill');
    const label = document.getElementById('syncStatusLabel');
    const banner = document.getElementById('cloudStatusBanner');
    const isLive = window.TempoSync && window.TempoSync.connected;

    if (pill && label) {
      pill.classList.toggle('live', Boolean(isLive && pendingWrites.size === 0));
      pill.classList.toggle('local', !isLive || pendingWrites.size > 0);
      if (!isLive) {
        label.textContent = 'Local';
      } else if (inflightWritesCount > 0) {
        label.textContent = 'Guardando...';
      } else if (pendingWrites.size > 0) {
        label.textContent = `Pendiente (${pendingWrites.size})`;
      } else {
        label.textContent = 'En Vivo ↻';
      }
    }
    if (banner) {
      if (isLive) {
        const lastErrNote = window.TempoSync.lastError
          ? `<div style="margin-top:6px;color:var(--danger);font-size:0.78rem;">Último aviso: ${esc(window.TempoSync.lastError)}</div>`
          : '';
        banner.style.background = 'var(--success-soft)';
        banner.style.borderColor = '#a7f3d0';
        banner.innerHTML = `<strong>🟢 Conectado en Tiempo Real a Supabase:</strong> Cualquier cambio en productos, precios o stock se sincroniza automáticamente con clientes, vendedores y otros dispositivos (refresco automático cada 10 s + al volver a la pestaña).${lastErrNote}`;
      } else {
        banner.style.background = 'var(--warning-soft)';
        banner.style.borderColor = '#fde68a';
        banner.innerHTML = `<strong>🟡 Modo Local (Offline):</strong> Los datos están guardados en este navegador. Conecta Supabase abajo para compartir el inventario en vivo por internet.`;
      }
    }
  }

  // ==========================================================================
  // URL ROUTING & MODE SWITCHING
  // ==========================================================================
  function parseUrlParams() {
    const params = new URLSearchParams(window.location.search);
    const modo = (params.get('modo') || '').toLowerCase();
    if (modo === 'clientes' || modo === 'vendedores' || modo === 'admin') {
      state.mode = modo;
    }
    const marca = (params.get('marca') || '').toUpperCase();
    if (marca === 'CUBITT' || marca === 'MOMENTOP') {
      state.brand = marca;
    }
    const cat = params.get('cat');
    if (cat) state.category = cat;
    const q = params.get('q');
    if (q) state.search = q;
    const alm = params.get('almacen');
    if (alm) state.sellerWarehouseFilter = alm;

    const prod = params.get('producto');
    if (prod) {
      setTimeout(() => {
        const found = findProduct(prod);
        if (found) openProductDetailModal(found.code);
      }, 150);
    }
  }

  function syncUrlWithMode() {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('modo', state.mode);
      window.history.replaceState({}, '', url.toString());
    } catch {
      // file:// protocol fallback
    }
  }

  window.setMode = function (mode) {
    if (!['clientes', 'vendedores', 'admin'].includes(mode)) return;
    state.mode = mode;
    state.catalogPage = 1;

    if (mode === 'vendedores') {
      state.onlyAvailable = false;
    } else if (mode === 'clientes') {
      state.onlyAvailable = !state.settings.clientShowOutOfStock;
      state.sellerWarehouseFilter = 'ALL';
      state.sellerLayout = 'cards';
    }

    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });

    const catSec = document.getElementById('catalogSection');
    const admSec = document.getElementById('adminSection');
    if (mode === 'admin') {
      catSec.classList.add('hidden');
      admSec.classList.remove('hidden');
      renderAdminView();
    } else {
      admSec.classList.add('hidden');
      catSec.classList.remove('hidden');
      renderCatalogView();
    }

    syncUrlWithMode();
    if (window.TempoSync && window.TempoSync.connected) {
      pullFreshFromCloud(false);
    }
  };

  window.handleManualRefresh = async function () {
    const topBtn = document.getElementById('topRefreshBtn');
    const admBtn = document.getElementById('adminRefreshBtn');
    if (topBtn) topBtn.classList.add('spinning');
    if (admBtn) admBtn.disabled = true;

    try {
      if (!window.TempoSync || !window.TempoSync.connected) {
        if (window.TempoSync) window.TempoSync.init(handleRemoteSupabaseEvent);
      }
      if (!window.TempoSync || !window.TempoSync.connected) {
        showToast('Modo local activo: conecta Supabase en Admin → Nube en Línea para sincronizar.', 'warning');
        return;
      }
      // Flush any debounced writes first
      if (writeDebounceTimers.size > 0) {
        for (const [k, t] of writeDebounceTimers.entries()) {
          clearTimeout(t);
          writeDebounceTimers.delete(k);
        }
      }
      if (pendingWrites.size > 0) {
        await flushPendingWrites(false);
      }
      const ok = await pullFreshFromCloud(false);
      if (ok) {
        const totalUnits = state.products.reduce((s, p) => s + p.stock, 0);
        const hhmm = new Date().toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });
        showToast(`✅ Actualizado (${hhmm}) · ${totalUnits} uds en stock`, 'success');
      } else {
        showToast('⚠️ No se pudo actualizar desde Supabase. Revisa tu conexión.', 'warning');
      }
    } finally {
      if (topBtn) topBtn.classList.remove('spinning');
      if (admBtn) admBtn.disabled = false;
    }
  };

  window.handleSyncPillClick = function () {
    if (window.TempoSync && window.TempoSync.connected) {
      window.handleManualRefresh();
      return;
    }
    setMode('admin');
    if (state.adminUnlocked) {
      switchAdminTab('cloud');
    } else {
      showToast('Desbloquea el Panel Admin para configurar la sincronización en línea.', 'info');
    }
  };

  function applyBranding() {
    const titleEl = document.getElementById('headerStoreName');
    const subEl = document.getElementById('headerStoreTagline');
    const rawName = (state.settings.storeName || 'tempo').trim();
    const rawTag = (state.settings.storeTagline || 'VIVE EN MOVIMIENTO').trim();
    const displayName = rawName === 'Tempo Inventario' ? 'tempo' : rawName;
    const displayTag = rawTag === 'Catálogo Oficial Cubitt & Momentop' ? 'VIVE EN MOVIMIENTO' : rawTag;
    if (titleEl) titleEl.textContent = displayName;
    if (subEl) subEl.textContent = displayTag;
    document.title = `${displayName} — Catálogo & Inventario`;
  }

  function renderCurrentView() {
    if (state.mode === 'admin') renderAdminView();
    else renderCatalogView();
    updateCartBadge();
  }

  // ==========================================================================
  // CATALOG VIEW (CLIENTES & VENDEDORES)
  // ==========================================================================
  function getFilteredCatalogProducts() {
    const q = state.search.trim().toLowerCase();
    const whFilter = state.mode === 'vendedores' ? state.sellerWarehouseFilter : 'ALL';

    let list = state.products.filter((p) => {
      if (state.brand !== 'ALL' && p.brand !== state.brand) return false;
      if (state.category !== 'ALL' && p.category !== state.category) return false;
      if (state.onlyAvailable && !isProductAvailable(p)) return false;
      if (whFilter !== 'ALL') {
        const whQty = (p.stockByWarehouse && p.stockByWarehouse[whFilter]) || 0;
        if (whQty <= 0) return false;
      }
      if (q && !matchesProductQuery(p, q)) return false;
      return true;
    });

    switch (state.sort) {
      case 'price_asc':
        list.sort((a, b) => a.pvp - b.pvp);
        break;
      case 'price_desc':
        list.sort((a, b) => b.pvp - a.pvp);
        break;
      case 'stock_desc':
        list.sort((a, b) => b.stock - a.stock || a.description.localeCompare(b.description));
        break;
      case 'name_asc':
        list.sort((a, b) => a.description.localeCompare(b.description));
        break;
      default:
        // Orden oficial por tipo de producto, sub-familia y código SKU (ej: Hydro con Hydro, Bolsos con Bolsos)
        list.sort(compareProductsByTypeAndCode);
    }
    return list;
  }

  function renderCatalogView() {
    const isSeller = state.mode === 'vendedores';

    // Sync controls UI
    const searchInput = document.getElementById('catalogSearchInput');
    if (searchInput && searchInput.value !== state.search) searchInput.value = state.search;
    document.getElementById('catalogSearchClear').classList.toggle('hidden', !state.search);

    document.querySelectorAll('.brand-pills [data-brand]').forEach((b) => {
      b.classList.toggle('active', b.dataset.brand === state.brand);
    });
    document.querySelectorAll('.brands-strip [data-brand-strip]').forEach((b) => {
      b.classList.toggle('active', b.dataset.brandStrip === state.brand);
    });
    document.getElementById('catalogSortSelect').value = state.sort;
    document.getElementById('onlyAvailableToggle').checked = state.onlyAvailable;
    document.getElementById('onlyAvailableChip').classList.toggle('active', state.onlyAvailable);

    // Hero Banner copy & metrics
    const eyebrow = document.getElementById('heroEyebrow');
    const heroTitle = document.getElementById('heroTitle');
    const heroDesc = document.getElementById('heroDesc');
    const heroMetrics = document.getElementById('heroMetrics');

    const totalAvail = state.products.filter(isProductAvailable).length;
    const totalUnits = state.products.reduce((s, p) => s + p.stock, 0);
    const whs = getActiveWarehouses();

    if (isSeller) {
      eyebrow.textContent = '🤝 Portal de Vendedores — Stock en Tiempo Real';
      heroTitle.textContent = 'Disponibilidad por almacén y cotización rápida';
      heroDesc.textContent = 'Consulta el stock exacto en cada sede, copia fichas listas para WhatsApp y comparte enlaces filtrados a tus clientes.';
      heroMetrics.innerHTML = whs.map((w) => {
        const sum = state.products.reduce((acc, p) => acc + ((p.stockByWarehouse && p.stockByWarehouse[w.id]) || 0), 0);
        const skus = state.products.filter((p) => ((p.stockByWarehouse && p.stockByWarehouse[w.id]) || 0) > 0).length;
        return `
          <div class="hero-stat">
            <div class="hero-stat-label">${esc(w.shortName || w.name)}</div>
            <div class="hero-stat-val tabular">${sum} <span style="font-size:0.74rem;font-weight:600;color:#94a3b8;">uds</span></div>
            <div style="font-size:0.68rem;color:#5eead4;">${skus} SKUs</div>
          </div>
        `;
      }).join('');
    } else {
      eyebrow.textContent = '✨ Catálogo Oficial en Línea';
      heroTitle.textContent = `${state.settings.storeName || 'Tempo Inventario'} — Cubitt & Momentop`;
      heroDesc.textContent = 'Explora todas las colecciones con fotos reales, precios actualizados y envía tu pedido directo por WhatsApp.';
      const catsCount = new Set(state.products.map((p) => p.category)).size;
      heroMetrics.innerHTML = `
        <div class="hero-stat">
          <div class="hero-stat-label">Disponibles</div>
          <div class="hero-stat-val tabular">${totalAvail}</div>
        </div>
        <div class="hero-stat">
          <div class="hero-stat-label">Categorías</div>
          <div class="hero-stat-val tabular">${catsCount}</div>
        </div>
        <div class="hero-stat">
          <div class="hero-stat-label">Catálogo</div>
          <div class="hero-stat-val tabular">${state.products.length}</div>
        </div>
      `;
    }

    // Seller extra toolbar
    const sellerBar = document.getElementById('sellerExtraToolbar');
    sellerBar.classList.toggle('hidden', !isSeller);
    if (isSeller) {
      const whPills = document.getElementById('sellerWarehousePills');
      whPills.innerHTML = `
        <button type="button" class="wh-filter-btn ${state.sellerWarehouseFilter === 'ALL' ? 'active' : ''}" onclick="setSellerWarehouseFilter('ALL')">
          Todas las sedes (${totalUnits} uds)
        </button>
        ${whs.map((w) => {
          const cnt = state.products.filter((p) => ((p.stockByWarehouse && p.stockByWarehouse[w.id]) || 0) > 0).length;
          return `
            <button type="button" class="wh-filter-btn ${state.sellerWarehouseFilter === w.id ? 'active' : ''}" onclick="setSellerWarehouseFilter('${esc(w.id)}')">
              <span class="wh-dot" style="background:${esc(w.color || '#0d9488')}"></span>
              ${esc(w.shortName || w.name)} (${cnt})
            </button>
          `;
        }).join('')}
      `;

      const costChip = document.getElementById('sellerShowCostChip');
      costChip.classList.toggle('hidden', !state.settings.sellerCanSeeCost);
      if (!state.settings.sellerCanSeeCost) state.sellerShowCost = false;
      document.getElementById('sellerShowCostToggle').checked = state.sellerShowCost;
      costChip.classList.toggle('active', state.sellerShowCost);

      document.getElementById('sellerViewCardsBtn').classList.toggle('active', state.sellerLayout === 'cards');
      document.getElementById('sellerViewTableBtn').classList.toggle('active', state.sellerLayout === 'table');
    }

    // Category Chips (reflecting current brand filter)
    renderCategoryChips();

    // Filtered products & Pagination
    const filtered = getFilteredCatalogProducts();
    const totalPages = Math.max(1, Math.ceil(filtered.length / state.catalogPerPage));
    if (state.catalogPage > totalPages) state.catalogPage = totalPages;
    const start = (state.catalogPage - 1) * state.catalogPerPage;
    const pageItems = filtered.slice(start, start + state.catalogPerPage);

    const hasFilters = state.search || state.brand !== 'ALL' || state.category !== 'ALL' || state.sellerWarehouseFilter !== 'ALL';
    document.getElementById('resetFiltersBtn').classList.toggle('hidden', !hasFilters);
    document.getElementById('catalogResultsMeta').innerHTML =
      `Mostrando <strong>${pageItems.length}</strong> de <strong>${filtered.length}</strong> productos` +
      (state.category !== 'ALL' ? ` en <strong>${esc(state.category)}</strong>` : '');

    const grid = document.getElementById('productGrid');
    const tableWrap = document.getElementById('sellerTableWrapper');
    const emptyEl = document.getElementById('catalogEmptyState');

    if (filtered.length === 0) {
      grid.classList.add('hidden');
      tableWrap.classList.add('hidden');
      emptyEl.classList.remove('hidden');
      document.getElementById('catalogPagination').innerHTML = '';
      return;
    }

    emptyEl.classList.add('hidden');

    if (isSeller && state.sellerLayout === 'table') {
      grid.classList.add('hidden');
      tableWrap.classList.remove('hidden');
      renderSellerCompactTable(pageItems);
    } else {
      tableWrap.classList.add('hidden');
      grid.classList.remove('hidden');
      grid.innerHTML = pageItems.map((p) => buildProductCardHtml(p, isSeller)).join('');
    }

    renderPagination('catalogPagination', state.catalogPage, totalPages, (newPage) => {
      state.catalogPage = newPage;
      renderCatalogView();
      window.scrollTo({ top: 180, behavior: 'smooth' });
    });
  }

  function renderCategoryChips() {
    const strip = document.getElementById('categoryChipsStrip');
    const counts = {};
    let totalInBrand = 0;
    for (const p of state.products) {
      if (state.brand !== 'ALL' && p.brand !== state.brand) continue;
      if (state.onlyAvailable && !isProductAvailable(p)) continue;
      totalInBrand++;
      counts[p.category] = (counts[p.category] || 0) + 1;
    }
    const cats = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);

    strip.innerHTML = `
      <button type="button" class="cat-chip ${state.category === 'ALL' ? 'active' : ''}" onclick="setCategoryFilter('ALL')">
        Todas <span class="chip-count">(${totalInBrand})</span>
      </button>
      ${cats.map((cat) => `
        <button type="button" class="cat-chip ${state.category === cat ? 'active' : ''}" onclick="setCategoryFilter('${esc(cat)}')">
          ${esc(cat)} <span class="chip-count">(${counts[cat]})</span>
        </button>
      `).join('')}
    `;
  }

  function buildProductCardHtml(p, isSeller) {
    const st = getProductStatusInfo(p);
    const isOut = !isProductAvailable(p);
    const whs = getActiveWarehouses();
    const margin = p.pvp - p.mayor;
    const galleryDots = p.images.length > 1
      ? `<div class="card-gallery-dots" onclick="event.stopPropagation()">
          ${p.images.slice(0, 5).map((img, i) => `
            <button type="button" class="gallery-dot ${i === 0 ? 'active' : ''}" title="Foto ${i + 1}"
              onclick="previewCardImage(this, '${esc(img)}')"></button>
          `).join('')}
        </div>`
      : '';

    const sellerWhSection = isSeller
      ? `<div class="wh-stock-list">
          ${whs.map((w) => {
            const qty = (p.stockByWarehouse && p.stockByWarehouse[w.id]) || 0;
            return `<span class="wh-chip ${qty > 0 ? 'has-stock' : ''}" title="${esc(w.name)}">
              <span class="wh-dot" style="background:${esc(w.color || '#0d9488')}"></span>
              ${esc(w.shortName || w.name)}: <strong class="tabular">${qty}</strong>
            </span>`;
          }).join('')}
        </div>`
      : '';

    const costInfo = isSeller && state.sellerShowCost && state.settings.sellerCanSeeCost
      ? `<span class="card-cost-pill tabular" title="Costo Mayorista / Margen">Costo ${formatMoney(p.mayor)} · +${formatMoney(margin)}</span>`
      : '';

    const actionsHtml = isSeller
      ? `<div class="card-actions">
          <button type="button" class="btn btn-accent btn-sm" onclick="addToCart('${esc(p.code)}')">+ Cotizar</button>
          <button type="button" class="btn btn-outline btn-sm btn-icon-only" title="Copiar ficha para WhatsApp" onclick="copyProductPitch('${esc(p.code)}')">📋</button>
          <button type="button" class="btn btn-outline btn-sm btn-icon-only" title="Compartir link directo" onclick="copyProductLink('${esc(p.code)}')">🔗</button>
        </div>`
      : `<div class="card-actions">
          <button type="button" class="btn ${isOut ? 'btn-outline' : 'btn-primary'} btn-sm" onclick="addToCart('${esc(p.code)}')">
            ${isOut ? 'Consultar' : '+ Agregar'}
          </button>
          <button type="button" class="btn btn-outline btn-sm btn-icon-only" title="Ver fotos y detalles" onclick="openProductDetailModal('${esc(p.code)}')">👁️</button>
        </div>`;

    return `
      <article class="product-card ${isOut ? 'is-out' : ''}">
        <div class="card-media" onclick="openProductDetailModal('${esc(p.code)}')">
          <img src="${esc(p.image)}" alt="${esc(p.description)}" loading="lazy" onerror="this.src='images/placeholder.svg'" />
          <div class="card-badges-top">
            <span class="brand-tag ${p.brand === 'MOMENTOP' ? 'momentop' : ''}">${esc(p.brand)}</span>
            <span class="status-badge ${st.cls}">${esc(st.label)}</span>
          </div>
          ${galleryDots}
        </div>
        <div class="card-body">
          <div class="card-sku-row">
            <span class="card-sku">${esc(p.code)}</span>
            <span>${p.images.length} ${p.images.length === 1 ? 'foto' : 'fotos'}</span>
          </div>
          <h3 class="card-title" onclick="openProductDetailModal('${esc(p.code)}')">${esc(p.description)}</h3>
          <div class="card-category">${esc(p.category)}</div>
          <div class="card-price-row">
            <span class="card-price tabular">${formatMoney(p.pvp)}</span>
            ${costInfo}
          </div>
          ${sellerWhSection}
          ${actionsHtml}
        </div>
      </article>
    `;
  }

  function renderSellerCompactTable(items) {
    const whs = getActiveWarehouses();
    const showCost = state.sellerShowCost && state.settings.sellerCanSeeCost;
    const thead = document.getElementById('sellerTableHead');
    const tbody = document.getElementById('sellerTableBody');

    thead.innerHTML = `
      <tr>
        <th>Producto</th>
        <th>Marca / Categoría</th>
        <th>PVP</th>
        ${showCost ? '<th>Mayor / Margen</th>' : ''}
        ${whs.map((w) => `<th>${esc(w.shortName || w.name)}</th>`).join('')}
        <th>Total</th>
        <th>Acciones</th>
      </tr>
    `;

    tbody.innerHTML = items.map((p) => {
      const st = getProductStatusInfo(p);
      return `
        <tr>
          <td>
            <div class="table-prod-cell">
              <img class="table-thumb" src="${esc(p.image)}" alt="${esc(p.description)}" loading="lazy" onerror="this.src='images/placeholder.svg'" onclick="openProductDetailModal('${esc(p.code)}')" />
              <div>
                <div style="font-weight:700;cursor:pointer;" onclick="openProductDetailModal('${esc(p.code)}')">${esc(p.description)}</div>
                <div style="font-size:0.75rem;color:var(--text-muted);">${esc(p.code)} ${p.color ? '· ' + esc(p.color) : ''}</div>
              </div>
            </div>
          </td>
          <td>
            <span class="brand-tag ${p.brand === 'MOMENTOP' ? 'momentop' : ''}">${esc(p.brand)}</span>
            <div style="font-size:0.74rem;color:var(--text-secondary);margin-top:3px;">${esc(p.category)}</div>
          </td>
          <td class="tabular" style="font-weight:800;">${formatMoney(p.pvp)}</td>
          ${showCost ? `<td class="tabular" style="font-size:0.78rem;">${formatMoney(p.mayor)}<div style="color:var(--success);font-weight:700;">+${formatMoney(p.pvp - p.mayor)}</div></td>` : ''}
          ${whs.map((w) => {
            const qty = (p.stockByWarehouse && p.stockByWarehouse[w.id]) || 0;
            return `<td class="tabular" style="font-weight:700;color:${qty > 0 ? 'var(--success)' : 'var(--text-muted)'};">${qty}</td>`;
          }).join('')}
          <td><span class="status-badge ${st.cls}">${esc(st.label)}</span></td>
          <td>
            <div style="display:flex;gap:5px;">
              <button type="button" class="btn btn-accent btn-xs" onclick="addToCart('${esc(p.code)}')">+ Cotizar</button>
              <button type="button" class="btn btn-outline btn-xs" onclick="copyProductPitch('${esc(p.code)}')" title="Copiar ficha">📋</button>
              <button type="button" class="btn btn-outline btn-xs" onclick="copyProductLink('${esc(p.code)}')" title="Copiar enlace">🔗</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  window.previewCardImage = function (dotBtn, imgUrl) {
    const media = dotBtn.closest('.card-media');
    if (!media) return;
    const img = media.querySelector('img');
    if (img) img.src = imgUrl;
    media.querySelectorAll('.gallery-dot').forEach((d) => d.classList.remove('active'));
    dotBtn.classList.add('active');
  };

  window.handleCatalogSearch = function (val) {
    state.search = val;
    state.catalogPage = 1;
    renderCatalogView();
  };

  window.clearCatalogSearch = function () {
    state.search = '';
    state.catalogPage = 1;
    renderCatalogView();
  };

  window.setBrandFilter = function (brand) {
    state.brand = brand;
    state.category = 'ALL';
    state.catalogPage = 1;
    renderCatalogView();
  };

  window.setCategoryFilter = function (cat) {
    state.category = cat;
    state.catalogPage = 1;
    renderCatalogView();
  };

  window.setSortFilter = function (sort) {
    state.sort = sort;
    state.catalogPage = 1;
    renderCatalogView();
  };

  window.toggleOnlyAvailable = function (checked) {
    state.onlyAvailable = Boolean(checked);
    state.catalogPage = 1;
    renderCatalogView();
  };

  window.setSellerWarehouseFilter = function (whId) {
    state.sellerWarehouseFilter = whId;
    state.catalogPage = 1;
    renderCatalogView();
  };

  window.toggleSellerCostView = function (checked) {
    state.sellerShowCost = Boolean(checked);
    renderCatalogView();
  };

  window.setSellerLayout = function (layout) {
    state.sellerLayout = layout;
    renderCatalogView();
  };

  window.resetCatalogFilters = function () {
    state.search = '';
    state.brand = 'ALL';
    state.category = 'ALL';
    state.sellerWarehouseFilter = 'ALL';
    state.sort = 'featured';
    state.catalogPage = 1;
    renderCatalogView();
  };

  // ==========================================================================
  // PRODUCT DETAIL LIGHTBOX MODAL
  // ==========================================================================
  window.openProductDetailModal = function (code) {
    const p = findProduct(code);
    if (!p) return;
    state.detailProductCode = p.code;
    state.detailImageIdx = 0;

    const modal = document.getElementById('productDetailModal');
    const brandTag = document.getElementById('detailBrandTag');
    brandTag.textContent = p.brand;
    brandTag.className = `brand-tag ${p.brand === 'MOMENTOP' ? 'momentop' : ''}`;
    document.getElementById('detailModalTitle').textContent = p.code;

    renderDetailModalBody(p);
    modal.classList.remove('hidden');
  };

  function renderDetailModalBody(p) {
    const st = getProductStatusInfo(p);
    const isSellerOrAdmin = state.mode === 'vendedores' || state.mode === 'admin';
    const whs = getActiveWarehouses();
    const activeImg = p.images[state.detailImageIdx] || p.image || 'images/placeholder.svg';

    const thumbsHtml = p.images.length > 1
      ? `<div class="detail-thumbs">
          ${p.images.map((img, i) => `
            <button type="button" class="detail-thumb ${i === state.detailImageIdx ? 'active' : ''}" onclick="selectDetailImage(${i})">
              <img src="${esc(img)}" alt="Vista ${i + 1}" onerror="this.src='images/placeholder.svg'" />
            </button>
          `).join('')}
        </div>`
      : '';

    const warehouseBox = isSellerOrAdmin
      ? `<div style="background:#f8fafc;border:1px solid var(--border);border-radius:var(--radius-sm);padding:0.85rem;">
          <div style="font-size:0.74rem;font-weight:700;text-transform:uppercase;color:var(--text-secondary);margin-bottom:0.5rem;">Stock por Almacén (Total: ${p.stock} uds)</div>
          <div class="wh-stock-list" style="border:none;padding:0;">
            ${whs.map((w) => {
              const qty = (p.stockByWarehouse && p.stockByWarehouse[w.id]) || 0;
              return `<span class="wh-chip ${qty > 0 ? 'has-stock' : ''}">
                <span class="wh-dot" style="background:${esc(w.color || '#0d9488')}"></span>
                ${esc(w.name)}: <strong class="tabular">${qty}</strong>
              </span>`;
            }).join('')}
          </div>
        </div>`
      : '';

    const costLine = isSellerOrAdmin && (state.mode === 'admin' || (state.sellerShowCost && state.settings.sellerCanSeeCost))
      ? `<div style="font-size:0.82rem;color:var(--text-secondary);">Costo Mayor: <strong class="tabular">${formatMoney(p.mayor)}</strong> · Margen: <strong class="tabular" style="color:var(--success);">${formatMoney(p.pvp - p.mayor)}</strong></div>`
      : '';

    document.getElementById('productDetailBody').innerHTML = `
      <div class="detail-layout">
        <div>
          <div class="detail-stage">
            <img id="detailMainImg" src="${esc(activeImg)}" alt="${esc(p.description)}" onerror="this.src='images/placeholder.svg'" />
          </div>
          ${thumbsHtml}
        </div>
        <div class="detail-info">
          <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
            <span class="status-badge ${st.cls}">${esc(st.label)}</span>
            <span style="font-size:0.78rem;color:var(--text-muted);">${esc(p.category)}</span>
          </div>
          <h2 style="font-family:var(--font-display);font-size:1.35rem;line-height:1.25;">${esc(p.description)}</h2>

          <div class="detail-price-box">
            <div>
              <div style="font-size:0.72rem;font-weight:700;text-transform:uppercase;color:var(--text-muted);">Precio PVP</div>
              <div class="detail-price tabular">${formatMoney(p.pvp)}</div>
              ${costLine}
            </div>
          </div>

          ${warehouseBox}

          <div class="specs-grid">
            <div class="spec-item"><div class="spec-label">SKU</div><div class="spec-val">${esc(p.code)}</div></div>
            <div class="spec-item"><div class="spec-label">Marca</div><div class="spec-val">${esc(p.brand)}</div></div>
            ${p.colorFull || p.color ? `<div class="spec-item"><div class="spec-label">Color</div><div class="spec-val">${esc(p.colorFull || p.color)}</div></div>` : ''}
            ${p.model ? `<div class="spec-item"><div class="spec-label">Modelo</div><div class="spec-val">${esc(p.model)}</div></div>` : ''}
            ${p.upc ? `<div class="spec-item"><div class="spec-label">UPC</div><div class="spec-val">${esc(p.upc)}</div></div>` : ''}
          </div>

          ${p.notes ? `<div style="font-size:0.84rem;color:var(--text-secondary);background:#f8fafc;padding:0.75rem;border-radius:8px;border:1px solid var(--border);">${esc(p.notes)}</div>` : ''}

          <div style="display:flex;gap:0.55rem;flex-wrap:wrap;margin-top:auto;padding-top:0.5rem;">
            <button type="button" class="btn btn-accent" style="flex:1;" onclick="addToCart('${esc(p.code)}'); closeProductDetailModal(); openCartDrawer();">
              + Agregar al Pedido
            </button>
            <button type="button" class="btn btn-whatsapp" onclick="inquireSingleProductWhatsApp('${esc(p.code)}')">
              💬 WhatsApp
            </button>
            <button type="button" class="btn btn-outline" onclick="copyProductLink('${esc(p.code)}')" title="Copiar link del producto">
              🔗 Link
            </button>
            ${state.mode === 'vendedores' ? `<button type="button" class="btn btn-outline" onclick="copyProductPitch('${esc(p.code)}')">📋 Ficha</button>` : ''}
            ${state.mode === 'admin' ? `<button type="button" class="btn btn-primary" onclick="closeProductDetailModal(); openProductEditor('${esc(p.code)}')">✏️ Editar</button>` : ''}
          </div>
        </div>
      </div>
    `;
  }

  window.selectDetailImage = function (idx) {
    const p = findProduct(state.detailProductCode);
    if (!p) return;
    state.detailImageIdx = idx;
    renderDetailModalBody(p);
  };

  window.closeProductDetailModal = function () {
    document.getElementById('productDetailModal').classList.add('hidden');
    state.detailProductCode = null;
  };

  // ==========================================================================
  // CART / WHATSAPP QUOTE BUILDER
  // ==========================================================================
  window.addToCart = function (code) {
    const p = findProduct(code);
    if (!p) return;
    const existing = state.cart.find((item) => item.code.toUpperCase() === p.code.toUpperCase());
    if (existing) existing.qty += 1;
    else state.cart.push({ code: p.code, qty: 1 });
    saveCartLocal();
    updateCartBadge();
    showToast(`Agregado: ${p.description}`, 'success');
  };

  window.updateCartQty = function (code, delta) {
    const idx = state.cart.findIndex((i) => i.code.toUpperCase() === code.toUpperCase());
    if (idx < 0) return;
    state.cart[idx].qty += delta;
    if (state.cart[idx].qty <= 0) state.cart.splice(idx, 1);
    saveCartLocal();
    updateCartBadge();
    renderCartDrawer();
  };

  window.clearCart = function () {
    state.cart = [];
    saveCartLocal();
    updateCartBadge();
    renderCartDrawer();
  };

  function updateCartBadge() {
    const totalQty = state.cart.reduce((s, i) => s + i.qty, 0);
    const badge = document.getElementById('cartCountBadge');
    if (badge) badge.textContent = totalQty;
  }

  window.openCartDrawer = function () {
    renderCartDrawer();
    document.getElementById('cartDrawer').classList.remove('hidden');
  };

  window.closeCartDrawer = function () {
    document.getElementById('cartDrawer').classList.add('hidden');
  };

  function renderCartDrawer() {
    const listEl = document.getElementById('cartItemsList');
    const subEl = document.getElementById('cartDrawerSubtitle');
    const totEl = document.getElementById('cartTotalAmount');

    const resolved = state.cart
      .map((item) => ({ item, product: findProduct(item.code) }))
      .filter((x) => x.product);

    const totalItems = resolved.reduce((s, x) => s + x.item.qty, 0);
    const totalAmount = resolved.reduce((s, x) => s + x.item.qty * x.product.pvp, 0);

    subEl.textContent = `${totalItems} ${totalItems === 1 ? 'artículo' : 'artículos'} seleccionados`;
    totEl.textContent = formatMoney(totalAmount);

    if (resolved.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state" style="margin-top:2rem;">
          <p style="font-weight:600;color:var(--text-primary);margin-bottom:0.3rem;">Tu lista está vacía</p>
          <p style="font-size:0.82rem;">Agrega productos del catálogo para armar tu pedido o cotización y enviarla por WhatsApp.</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = resolved.map(({ item, product }) => `
      <div class="cart-item">
        <img src="${esc(product.image)}" alt="${esc(product.description)}" onerror="this.src='images/placeholder.svg'" />
        <div style="flex:1;min-width:0;">
          <div style="font-size:0.83rem;font-weight:700;line-height:1.25;">${esc(product.description)}</div>
          <div style="font-size:0.73rem;color:var(--text-muted);margin:2px 0 6px;">${esc(product.code)} · ${formatMoney(product.pvp)} c/u</div>
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <div class="stock-stepper">
              <button type="button" onclick="updateCartQty('${esc(product.code)}', -1)">−</button>
              <input type="text" value="${item.qty}" readonly />
              <button type="button" onclick="updateCartQty('${esc(product.code)}', 1)">+</button>
            </div>
            <strong class="tabular" style="font-size:0.9rem;">${formatMoney(product.pvp * item.qty)}</strong>
          </div>
        </div>
      </div>
    `).join('');
  }

  function buildCartMessageText() {
    const resolved = state.cart
      .map((item) => ({ item, product: findProduct(item.code) }))
      .filter((x) => x.product);
    if (resolved.length === 0) return '';

    const name = (document.getElementById('cartCustomerName')?.value || '').trim();
    const city = (document.getElementById('cartCustomerCity')?.value || '').trim();
    const total = resolved.reduce((s, x) => s + x.item.qty * x.product.pvp, 0);

    const lines = [
      `Hola! Quiero consultar/confirmar el siguiente pedido de *${state.settings.storeName || 'Tempo Inventario'}*:`,
      ''
    ];
    resolved.forEach(({ item, product }, idx) => {
      lines.push(`${idx + 1}. *${product.description}* (${product.code})`);
      lines.push(`   Cant: ${item.qty} × ${formatMoney(product.pvp)} = *${formatMoney(product.pvp * item.qty)}*`);
    });
    lines.push('');
    lines.push(`*Total estimado: ${formatMoney(total)}*`);
    if (name) lines.push(`Cliente: ${name}`);
    if (city) lines.push(`Ciudad / Sede: ${city}`);
    return lines.join('\n');
  }

  window.sendCartToWhatsApp = function () {
    const text = buildCartMessageText();
    if (!text) {
      showToast('Agrega al menos un producto primero.', 'warning');
      return;
    }
    const phone = (state.settings.whatsappPhone || '').replace(/\D/g, '');
    const url = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener');
  };

  window.copyCartQuoteText = function () {
    const text = buildCartMessageText();
    if (!text) {
      showToast('Tu lista está vacía.', 'warning');
      return;
    }
    copyToClipboard(text, 'Cotización copiada lista para pegar en WhatsApp');
  };

  window.inquireSingleProductWhatsApp = function (code) {
    const p = findProduct(code);
    if (!p) return;
    const link = buildAppUrl({ modo: 'clientes', producto: p.code });
    const text = `Hola! Me interesa este producto de *${state.settings.storeName}*:\n• *${p.description}* (${p.code})\n• Precio PVP: *${formatMoney(p.pvp)}*\n${link}`;
    const phone = (state.settings.whatsappPhone || '').replace(/\D/g, '');
    const url = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener');
  };

  // ==========================================================================
  // SHAREABLE LINKS & SELLER PITCH HELPERS
  // ==========================================================================
  function buildAppUrl(paramsObj) {
    const base = window.location.href.split('?')[0].split('#')[0];
    const params = new URLSearchParams();
    Object.entries(paramsObj || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '' && v !== 'ALL') {
        params.set(k, v);
      }
    });
    const qs = params.toString();
    return qs ? `${base}?${qs}` : base;
  }

  window.openShareModal = function () {
    document.getElementById('shareLinkClients').value = buildAppUrl({ modo: 'clientes' });
    document.getElementById('shareLinkSellers').value = buildAppUrl({ modo: 'vendedores' });
    document.getElementById('shareLinkAdmin').value = buildAppUrl({ modo: 'admin' });
    document.getElementById('shareModal').classList.remove('hidden');
  };

  window.closeShareModal = function () {
    document.getElementById('shareModal').classList.add('hidden');
  };

  window.copyInputLink = function (inputId) {
    const el = document.getElementById(inputId);
    if (el) copyToClipboard(el.value, 'Enlace copiado');
  };

  window.shareCatalogOnWhatsApp = function (targetMode) {
    const link = buildAppUrl({ modo: targetMode });
    const text = targetMode === 'vendedores'
      ? `🤝 *Portal de Vendedores — ${state.settings.storeName}*\nConsulta el inventario y stock actualizado por sede aquí:\n${link}`
      : `✨ *Catálogo en Línea — ${state.settings.storeName}*\nMira nuestros productos Cubitt y Momentop disponibles aquí:\n${link}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };

  window.copyProductLink = function (code) {
    const link = buildAppUrl({ modo: 'clientes', producto: code });
    copyToClipboard(link, `Enlace de ${code} copiado`);
  };

  window.copyProductPitch = function (code) {
    const p = findProduct(code);
    if (!p) return;
    const link = buildAppUrl({ modo: 'clientes', producto: p.code });
    const text = [
      `✨ *${p.description}*`,
      `🏷️ Marca: ${p.brand} | Código: ${p.code}`,
      `💵 Precio: *${formatMoney(p.pvp)}*`,
      `📦 Estado: ${isProductAvailable(p) ? 'Disponible ✅' : 'Agotado ❌'}`,
      `🔗 Ver fotos: ${link}`
    ].join('\n');
    copyToClipboard(text, `Ficha de ${p.code} copiada para WhatsApp`);
  };

  window.copyFilteredClientLink = function () {
    const link = buildAppUrl({
      modo: 'clientes',
      marca: state.brand,
      cat: state.category,
      q: state.search
    });
    copyToClipboard(link, 'Enlace del catálogo filtrado copiado para clientes');
  };

  // ==========================================================================
  // ADMIN PANEL: AUTH, TABS & KPI DASHBOARD
  // ==========================================================================
  window.handleAdminLogin = function (e) {
    e.preventDefault();
    const input = document.getElementById('adminPinInput');
    const val = (input.value || '').trim();
    const expected = String(state.settings.adminPin || 'tempo2026').trim();
    if (val === expected) {
      state.adminUnlocked = true;
      sessionStorage.setItem(KEYS.ADMIN_AUTH, '1');
      input.value = '';
      renderAdminView();
      showToast('Panel Administrador desbloqueado', 'success');
    } else {
      showToast('Clave incorrecta. Intenta de nuevo.', 'error');
      input.select();
    }
  };

  window.handleAdminLogout = function () {
    state.adminUnlocked = false;
    sessionStorage.removeItem(KEYS.ADMIN_AUTH);
    renderAdminView();
    showToast('Sesión de administrador cerrada', 'info');
  };

  window.switchAdminTab = function (tab) {
    state.adminTab = tab;
    document.querySelectorAll('.admin-tab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.admintab === tab);
    });
    ['inventory', 'transfers', 'kardex', 'settings', 'cloud'].forEach((t) => {
      document.getElementById(`adminTab-${t}`).classList.toggle('hidden', t !== tab);
    });
    renderActiveAdminTab();
  };

  function renderAdminView() {
    document.getElementById('adminLockScreen').classList.toggle('hidden', state.adminUnlocked);
    document.getElementById('adminWorkspace').classList.toggle('hidden', !state.adminUnlocked);
    if (state.adminUnlocked) {
      updateOperatorPillUI();
      renderActiveAdminTab();
    }
  }

  function renderActiveAdminTab() {
    if (state.adminTab === 'inventory') renderAdminInventory();
    else if (state.adminTab === 'transfers') renderTransfersTab();
    else if (state.adminTab === 'kardex') renderKardexTable();
    else if (state.adminTab === 'settings') renderSettingsTab();
    else if (state.adminTab === 'cloud') renderCloudTab();
  }

  window.selectAdminBrandScope = function (brand) {
    const sel = document.getElementById('adminBrandFilter');
    if (sel) sel.value = brand || 'ALL';
    const catSel = document.getElementById('adminCategoryFilter');
    if (catSel) catSel.value = 'ALL';
    state.adminPage = 1;
    renderAdminInventory();
  };

  function computeBrandValuationStats(productsList, whs) {
    const skus = productsList.length;
    const skusWithStock = productsList.filter((p) => p.stock > 0).length;
    const units = productsList.reduce((s, p) => s + p.stock, 0);
    const costVal = productsList.reduce((s, p) => s + p.stock * p.mayor, 0);
    const pvpVal = productsList.reduce((s, p) => s + p.stock * p.pvp, 0);
    const profit = pvpVal - costVal;
    const marginPct = pvpVal > 0 ? (profit / pvpVal) * 100 : 0;
    const roiPct = costVal > 0 ? (profit / costVal) * 100 : 0;
    const lowStock = productsList.filter((p) => p.stock > 0 && p.stock <= (p.minStock || 3)).length;
    const outOfStock = productsList.filter((p) => !isProductAvailable(p)).length;
    const whBreakdown = whs.map((w) => {
      const u = productsList.reduce((acc, p) => acc + ((p.stockByWarehouse && p.stockByWarehouse[w.id]) || 0), 0);
      const c = productsList.reduce((acc, p) => acc + ((p.stockByWarehouse && p.stockByWarehouse[w.id]) || 0) * p.mayor, 0);
      const v = productsList.reduce((acc, p) => acc + ((p.stockByWarehouse && p.stockByWarehouse[w.id]) || 0) * p.pvp, 0);
      return { wh: w, units: u, cost: c, pvp: v };
    });
    return { skus, skusWithStock, units, costVal, pvpVal, profit, marginPct, roiPct, lowStock, outOfStock, whBreakdown };
  }

  function renderAdminInventory() {
    const whs = getActiveWarehouses();
    const brandSelect = document.getElementById('adminBrandFilter');
    const activeBrand = brandSelect ? (brandSelect.value || 'ALL') : 'ALL';

    // Sync top brand scope pills & badge
    document.querySelectorAll('[data-admin-brand-pill]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.adminBrandPill === activeBrand);
    });
    const scopeBadge = document.getElementById('adminBrandScopeBadge');
    if (scopeBadge) {
      if (activeBrand === 'CUBITT') {
        scopeBadge.className = 'ownership-pill propio';
        scopeBadge.textContent = 'Enfoque: Cubitt (Inventario Propio)';
      } else if (activeBrand === 'MOMENTOP') {
        scopeBadge.className = 'ownership-pill tercero';
        scopeBadge.textContent = 'Enfoque: Momentop (Tercero / Consignación)';
      } else {
        scopeBadge.className = 'ownership-pill propio';
        scopeBadge.textContent = 'Vista: Comparativo Independiente por Marca';
      }
    }

    // Independent Brand Valuation Cards (Cubitt Propio vs Momentop Tercero)
    const brandValGrid = document.getElementById('adminBrandValuationGrid');
    if (brandValGrid) {
      const cubittStats = computeBrandValuationStats(state.products.filter((p) => p.brand === 'CUBITT'), whs);
      const momentopStats = computeBrandValuationStats(state.products.filter((p) => p.brand === 'MOMENTOP'), whs);

      const renderBrandCard = (brandCode, title, pillCls, pillText, stats) => {
        const isActive = activeBrand === brandCode;
        const activeCls = isActive ? (brandCode === 'CUBITT' ? 'active-cubitt' : 'active-momentop') : '';
        const whLine = stats.whBreakdown.map((b) => `${esc(b.wh.shortName || b.wh.name)}: <strong>${b.units}</strong>`).join(' · ');
        return `
          <div class="brand-val-card ${activeCls}" onclick="selectAdminBrandScope('${isActive ? 'ALL' : brandCode}')" title="Clic para filtrar solo ${title}">
            <div class="brand-val-top">
              <div style="display:flex;align-items:center;gap:0.55rem;flex-wrap:wrap;">
                <span class="brand-tag ${brandCode === 'MOMENTOP' ? 'momentop' : ''}">${esc(title)}</span>
                <span class="ownership-pill ${pillCls}">${esc(pillText)}</span>
              </div>
              <div style="font-size:0.82rem;color:var(--text-secondary);font-weight:700;" class="tabular">
                <strong style="color:var(--text-primary);font-size:0.95rem;">${stats.units.toLocaleString('es-VE')} uds</strong> · ${stats.skusWithStock}/${stats.skus} SKUs
              </div>
            </div>
            <div class="brand-val-metrics">
              <div class="brand-val-metric">
                <div class="brand-val-metric-label">Precio Compra</div>
                <div class="brand-val-metric-val tabular" style="color:var(--blue);">${formatMoney(stats.costVal)}</div>
              </div>
              <div class="brand-val-metric">
                <div class="brand-val-metric-label">Precio Venta (PVP)</div>
                <div class="brand-val-metric-val tabular" style="color:var(--bg-dark);">${formatMoney(stats.pvpVal)}</div>
              </div>
              <div class="brand-val-metric">
                <div class="brand-val-metric-label">Ganancia Est.</div>
                <div class="brand-val-metric-val tabular" style="color:var(--success);">+${formatMoney(stats.profit)}</div>
                <div style="font-size:0.68rem;color:var(--text-secondary);font-weight:600;">Margen ${stats.marginPct.toFixed(1)}%</div>
              </div>
            </div>
            <div class="brand-val-wh">
              <span>${whLine}</span>
              <span style="color:var(--accent-hover);font-weight:700;">${isActive ? '✓ Filtrado (clic para ver todas)' : 'Ver solo ' + title + ' →'}</span>
            </div>
          </div>
        `;
      };

      brandValGrid.innerHTML =
        renderBrandCard('CUBITT', 'CUBITT', 'propio', 'Inventario Propio', cubittStats) +
        renderBrandCard('MOMENTOP', 'MOMENTOP', 'tercero', 'Tercero / Consignación', momentopStats);
    }

    // Scope the 5 detailed KPI cards to the active brand (or combined when ALL)
    const scopedProducts = activeBrand === 'ALL'
      ? state.products
      : state.products.filter((p) => p.brand === activeBrand);
    const kpi = computeBrandValuationStats(scopedProducts, whs);
    const scopeLabel = activeBrand === 'CUBITT'
      ? ' (Cubitt)'
      : activeBrand === 'MOMENTOP'
        ? ' (Momentop)'
        : ' (Total)';

    const whSummaryLine = kpi.whBreakdown.map((b) => `${esc(b.wh.shortName || b.wh.name)}: <strong>${b.units}</strong>`).join(' · ');
    const whCostLine = kpi.whBreakdown.map((b) => `${esc(b.wh.shortName || b.wh.name)}: <strong class="tabular">${formatMoney(b.cost)}</strong>`).join(' · ');
    const whPvpLine = kpi.whBreakdown.map((b) => `${esc(b.wh.shortName || b.wh.name)}: <strong class="tabular">${formatMoney(b.pvp)}</strong>`).join(' · ');

    document.getElementById('adminKpiGrid').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Unidades en Stock${scopeLabel}</div>
        <div class="kpi-value tabular" style="color:var(--accent-hover);">${kpi.units.toLocaleString('es-VE')} <span style="font-size:0.82rem;color:var(--text-muted);font-weight:600;">uds</span></div>
        <div class="kpi-sub">${whSummaryLine}</div>
      </div>
      <div class="kpi-card kpi-buy">
        <div class="kpi-label">Valorizado · Compra${scopeLabel}</div>
        <div class="kpi-value tabular" style="color:var(--blue);">${formatMoney(kpi.costVal)}</div>
        <div class="kpi-sub">${whCostLine}</div>
      </div>
      <div class="kpi-card kpi-sell">
        <div class="kpi-label">Valorizado · Venta${scopeLabel}</div>
        <div class="kpi-value tabular" style="color:var(--text-primary);">${formatMoney(kpi.pvpVal)}</div>
        <div class="kpi-sub">${whPvpLine}</div>
      </div>
      <div class="kpi-card kpi-profit">
        <div class="kpi-label">Ganancia Proyectada${scopeLabel}</div>
        <div class="kpi-value tabular" style="color:var(--success);">+${formatMoney(kpi.profit)}</div>
        <div class="kpi-sub">Margen: <strong>${kpi.marginPct.toFixed(1)}%</strong> · Retorno: <strong>+${kpi.roiPct.toFixed(0)}%</strong></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Catálogo y Alertas${scopeLabel}</div>
        <div class="kpi-value tabular">${kpi.skus} <span style="font-size:0.82rem;color:var(--text-muted);font-weight:600;">SKUs</span></div>
        <div class="kpi-sub"><strong style="color:${kpi.lowStock > 0 ? 'var(--warning)' : 'var(--success)'};">${kpi.lowStock} bajos</strong> · ${kpi.outOfStock} agotados</div>
      </div>
    `;

    // Populate category dropdown scoped to active brand
    const catSelect = document.getElementById('adminCategoryFilter');
    const prevCat = catSelect.value || 'ALL';
    const cats = [...new Set(scopedProducts.map((p) => p.category))].sort();
    const resolvedCat = cats.includes(prevCat) ? prevCat : 'ALL';
    catSelect.innerHTML = `<option value="ALL">Todas las categorías (${cats.length})</option>` +
      cats.map((c) => `<option value="${esc(c)}" ${c === resolvedCat ? 'selected' : ''}>${esc(c)}</option>`).join('');

    // Filter products
    const q = (document.getElementById('adminSearchInput').value || '').trim().toLowerCase();
    const brandF = document.getElementById('adminBrandFilter').value;
    const catF = catSelect.value;
    const statusF = document.getElementById('adminStatusFilter').value;

    const filtered = state.products.filter((p) => {
      if (brandF !== 'ALL' && p.brand !== brandF) return false;
      if (catF !== 'ALL' && p.category !== catF) return false;
      if (statusF === 'DISPONIBLE' && !isProductAvailable(p)) return false;
      if (statusF === 'STOCK_POSITIVE' && p.stock <= 0) return false;
      if (statusF === 'BAJO' && !(p.stock > 0 && p.stock <= (p.minStock || 3))) return false;
      if (statusF === 'AGOTADO' && isProductAvailable(p)) return false;
      if (q && !matchesProductQuery(p, q)) return false;
      return true;
    }).sort(compareProductsByTypeAndCode);

    const totalPages = Math.max(1, Math.ceil(filtered.length / state.adminPerPage));
    if (state.adminPage > totalPages) state.adminPage = totalPages;
    const start = (state.adminPage - 1) * state.adminPerPage;
    const pageRows = filtered.slice(start, start + state.adminPerPage);

    const filtUnits = filtered.reduce((s, p) => s + p.stock, 0);
    const filtCost = filtered.reduce((s, p) => s + p.stock * p.mayor, 0);
    const filtPvp = filtered.reduce((s, p) => s + p.stock * p.pvp, 0);
    const isFiltered = Boolean(q || brandF !== 'ALL' || catF !== 'ALL' || statusF !== 'ALL');
    const resetAdminBtn = document.getElementById('adminResetFiltersBtn');
    if (resetAdminBtn) resetAdminBtn.classList.toggle('hidden', !isFiltered);

    document.getElementById('adminResultsMeta').innerHTML =
      `Mostrando <strong>${pageRows.length}</strong> de <strong>${filtered.length}</strong> productos` +
      (isFiltered
        ? ` · <strong>${filtUnits} uds</strong> · Compra: <strong class="tabular" style="color:var(--blue);">${formatMoney(filtCost)}</strong> · Venta: <strong class="tabular" style="color:var(--accent-hover);">${formatMoney(filtPvp)}</strong>`
        : '');

    document.getElementById('adminTableHead').innerHTML = `
      <tr>
        <th>Producto</th>
        <th>Estado</th>
        <th>Costo ($)</th>
        <th>PVP ($)</th>
        ${whs.map((w) => `<th><span style="display:inline-flex;align-items:center;gap:5px;"><span class="wh-dot" style="background:${esc(w.color || '#0d9488')}"></span>${esc(w.shortName || w.name)}</span></th>`).join('')}
        <th>Total</th>
        <th>Acciones</th>
      </tr>
    `;

    document.getElementById('adminTableBody').innerHTML = pageRows.map((p) => `
      <tr>
        <td>
          <div class="table-prod-cell">
            <img class="table-thumb" src="${esc(p.image)}" alt="${esc(p.description)}" loading="lazy" onerror="this.src='images/placeholder.svg'" onclick="openProductDetailModal('${esc(p.code)}')" />
            <div>
              <div style="font-weight:700;line-height:1.25;">${esc(p.description)}</div>
              <div style="font-size:0.74rem;color:var(--text-muted);display:flex;gap:6px;align-items:center;margin-top:2px;">
                <span class="card-sku">${esc(p.code)}</span>
                <span>${esc(p.brand)}</span>
                <span>· ${esc(p.category)}</span>
              </div>
            </div>
          </div>
        </td>
        <td>
          <select class="select-control" style="height:30px;font-size:0.75rem;padding:0 6px;" onchange="inlineUpdateStatus('${esc(p.code)}', this.value)">
            <option value="DISPONIBLE" ${p.status === 'DISPONIBLE' ? 'selected' : ''}>🟢 Disponible</option>
            <option value="BAJO_PEDIDO" ${p.status === 'BAJO_PEDIDO' ? 'selected' : ''}>🔵 Bajo pedido</option>
            <option value="AGOTADO" ${p.status === 'AGOTADO' ? 'selected' : ''}>🔴 Agotado</option>
          </select>
        </td>
        <td>
          <input type="number" step="0.01" min="0" class="inline-price-input tabular" value="${p.mayor}" onchange="inlineUpdatePrice('${esc(p.code)}', 'mayor', this.value)" />
        </td>
        <td>
          <input type="number" step="0.01" min="0" class="inline-price-input tabular" value="${p.pvp}" onchange="inlineUpdatePrice('${esc(p.code)}', 'pvp', this.value)" />
        </td>
        ${whs.map((w) => {
          const qty = (p.stockByWarehouse && p.stockByWarehouse[w.id]) || 0;
          return `
            <td>
              <div class="stock-stepper">
                <button type="button" onclick="inlineStepStock('${esc(p.code)}', '${esc(w.id)}', -1)">−</button>
                <input type="number" min="0" class="tabular" value="${qty}" oninput="inlineStockInputDraft('${esc(p.code)}', '${esc(w.id)}', this.value)" onchange="inlineSetStock('${esc(p.code)}', '${esc(w.id)}', this.value)" />
                <button type="button" onclick="inlineStepStock('${esc(p.code)}', '${esc(w.id)}', 1)">+</button>
              </div>
            </td>
          `;
        }).join('')}
        <td class="tabular" style="font-weight:800;font-size:0.92rem;color:${p.stock > 0 ? 'var(--success)' : 'var(--text-muted)'};">${p.stock}</td>
        <td>
          <div style="display:flex;gap:4px;">
            <button type="button" class="btn btn-primary btn-xs" onclick="openQuickAdjustModal('${esc(p.code)}')" title="Registrar movimiento (venta, préstamo, pago, entrada)">📝</button>
            <button type="button" class="btn btn-outline btn-xs" onclick="openProductEditor('${esc(p.code)}')" title="Editar producto y fotos">✏️</button>
            <button type="button" class="btn btn-danger btn-xs" onclick="deleteProductAdmin('${esc(p.code)}')" title="Eliminar">🗑️</button>
          </div>
        </td>
      </tr>
    `).join('');

    renderPagination('adminPagination', state.adminPage, totalPages, (newPage) => {
      state.adminPage = newPage;
      renderAdminInventory();
    });
  }

  window.handleAdminFilterChange = function () {
    state.adminPage = 1;
    renderAdminInventory();
  };

  window.resetAdminFilters = function () {
    const s = document.getElementById('adminSearchInput');
    const b = document.getElementById('adminBrandFilter');
    const c = document.getElementById('adminCategoryFilter');
    const st = document.getElementById('adminStatusFilter');
    if (s) s.value = '';
    if (b) b.value = 'ALL';
    if (c) c.value = 'ALL';
    if (st) st.value = 'ALL';
    state.adminPage = 1;
    renderAdminInventory();
  };

  const writeDebounceTimers = new Map(); // codeKey -> timeoutId
  const inputDraftTimers = new Map(); // codeKey::whId -> timeoutId

  function persistProductChange(p) {
    p.stock = computeTotalStock(p);
    p.updatedAt = new Date().toISOString();
    saveProductsLocal();

    const codeKey = p.code.toUpperCase();
    recentLocalEdits.set(codeKey, Date.now());

    if (window.TempoSync && window.TempoSync.connected) {
      const snapshot = JSON.parse(JSON.stringify(p));
      pendingWrites.set(codeKey, snapshot);
      updateSyncStatusUI();

      // Debounce de 220 ms por SKU para serializar clics rápidos (- - - o + + +) y evitar que un envío anterior pise al último
      if (writeDebounceTimers.has(codeKey)) {
        clearTimeout(writeDebounceTimers.get(codeKey));
      }
      writeDebounceTimers.set(codeKey, setTimeout(() => {
        writeDebounceTimers.delete(codeKey);
        const latest = pendingWrites.get(codeKey);
        if (!latest) return;
        inflightWritesCount++;
        updateSyncStatusUI();
        window.TempoSync.upsertProduct(latest, 2).then((res) => {
          inflightWritesCount = Math.max(0, inflightWritesCount - 1);
          if (res.ok) {
            if (pendingWrites.get(codeKey) === latest) {
              pendingWrites.delete(codeKey);
            }
            updateSyncStatusUI();
          } else {
            updateSyncStatusUI();
            showToast(`⚠️ Error guardando ${latest.code} en la nube: ${res.error || 'sin red'}. Se reintentará.`, 'error');
          }
        });
      }, 220));
    }
  }

  window.inlineStockInputDraft = function (code, whId, rawVal) {
    if (rawVal === '' || rawVal === null || rawVal === undefined) return;
    const key = `${String(code).toUpperCase()}::${whId}`;
    if (inputDraftTimers.has(key)) clearTimeout(inputDraftTimers.get(key));
    inputDraftTimers.set(key, setTimeout(() => {
      inputDraftTimers.delete(key);
      window.inlineSetStock(code, whId, rawVal, true);
    }, 450));
  };

  window.inlineStepStock = function (code, whId, delta) {
    const p = findProduct(code);
    if (!p) return;
    const prev = (p.stockByWarehouse && p.stockByWarehouse[whId]) || 0;
    const next = Math.max(0, prev + delta);
    if (next === prev) return;
    p.stockByWarehouse[whId] = next;
    const newTotal = computeTotalStock(p);
    p.status = newTotal > 0 ? 'DISPONIBLE' : 'AGOTADO';
    persistProductChange(p);
    recordMovement({
      type: delta > 0 ? 'ENTRADA' : 'SALIDA',
      productCode: p.code,
      productName: p.description,
      warehouseFrom: delta < 0 ? whId : '',
      warehouseTo: delta > 0 ? whId : '',
      quantity: Math.abs(delta),
      prevStock: prev,
      newStock: next,
      note: 'Ajuste rápido en tabla'
    });
    renderAdminInventory();
  };

  window.inlineSetStock = function (code, whId, rawVal, silentRender = false) {
    const draftKey = `${String(code).toUpperCase()}::${whId}`;
    if (inputDraftTimers.has(draftKey)) {
      clearTimeout(inputDraftTimers.get(draftKey));
      inputDraftTimers.delete(draftKey);
    }
    const p = findProduct(code);
    if (!p) return;
    const prev = (p.stockByWarehouse && p.stockByWarehouse[whId]) || 0;
    const next = Math.max(0, parseInt(rawVal, 10) || 0);
    if (next === prev) return;
    p.stockByWarehouse[whId] = next;
    const newTotal = computeTotalStock(p);
    p.status = newTotal > 0 ? 'DISPONIBLE' : 'AGOTADO';
    persistProductChange(p);
    recordMovement({
      type: 'AJUSTE',
      productCode: p.code,
      productName: p.description,
      warehouseTo: whId,
      quantity: Math.abs(next - prev),
      prevStock: prev,
      newStock: next,
      note: 'Edición directa en tabla'
    });
    if (!silentRender) renderAdminInventory();
    showToast(`Stock de ${p.code}: ${next} uds (${p.status})`, 'success');
  };

  window.inlineUpdatePrice = function (code, field, rawVal) {
    const p = findProduct(code);
    if (!p) return;
    const val = Math.max(0, parseFloat(rawVal) || 0);
    p[field] = Math.round(val * 100) / 100;
    persistProductChange(p);
    renderAdminInventory();
    showToast(`${field === 'pvp' ? 'PVP' : 'Costo'} de ${p.code} actualizado a ${formatMoney(p[field])}`, 'success');
  };

  window.inlineUpdateStatus = function (code, newStatus) {
    const p = findProduct(code);
    if (!p) return;
    p.status = newStatus;
    persistProductChange(p);
    showToast(`Estado de ${p.code}: ${newStatus}`, 'success');
  };

  window.deleteProductAdmin = function (code) {
    const p = findProduct(code);
    if (!p) return;
    if (!confirm(`¿Seguro que deseas eliminar "${p.description}" (${p.code}) del inventario?`)) return;
    state.products = state.products.filter((x) => x.code.toUpperCase() !== p.code.toUpperCase());
    saveProductsLocal();
    if (window.TempoSync && window.TempoSync.connected) {
      window.TempoSync.deleteProduct(p.code);
    }
    renderAdminInventory();
    showToast(`Producto ${p.code} eliminado`, 'warning');
  };

  // ==========================================================================
  // PRODUCT EDITOR MODAL (CREATE / EDIT + MULTI-PHOTO MANAGER)
  // ==========================================================================
  window.openProductEditor = function (code = null) {
    const p = code ? findProduct(code) : null;
    document.getElementById('editorModalTitle').textContent = p ? `Editar Producto: ${p.code}` : 'Nuevo Producto';
    document.getElementById('editOriginalCode').value = p ? p.code : '';
    document.getElementById('editCode').value = p ? p.code : '';
    document.getElementById('editBrand').value = p ? p.brand : 'CUBITT';
    document.getElementById('editDescription').value = p ? p.description : '';
    document.getElementById('editCategory').value = p ? p.category : '';
    document.getElementById('editStatus').value = p ? p.status : 'DISPONIBLE';
    document.getElementById('editPvp').value = p ? p.pvp : '';
    document.getElementById('editMayor').value = p ? p.mayor : 0;
    document.getElementById('editColor').value = p ? (p.colorFull || p.color || '') : '';
    document.getElementById('editModel').value = p ? (p.model || '') : '';
    document.getElementById('editUpc').value = p ? (p.upc || '') : '';
    document.getElementById('editMinStock').value = p ? (p.minStock ?? 3) : 3;
    document.getElementById('editNotes').value = p ? (p.notes || '') : '';

    // Populate category suggestions
    const cats = [...new Set(state.products.map((x) => x.category))].sort();
    document.getElementById('categoriesDatalist').innerHTML = cats.map((c) => `<option value="${esc(c)}"></option>`).join('');

    // Render warehouse stock inputs
    const whs = getActiveWarehouses();
    document.getElementById('editorWarehouseStocks').innerHTML = whs.map((w) => {
      const qty = p && p.stockByWarehouse ? (p.stockByWarehouse[w.id] || 0) : 0;
      return `
        <div class="form-group">
          <label class="form-label">${esc(w.name)}</label>
          <input type="number" min="0" class="form-control editor-wh-input" data-whid="${esc(w.id)}" value="${qty}" />
        </div>
      `;
    }).join('');

    state.editorPhotos = p && Array.isArray(p.images)
      ? p.images.filter((img) => img && img !== 'images/placeholder.svg')
      : [];
    renderEditorPhotoSlots();

    document.getElementById('productEditorModal').classList.remove('hidden');
  };

  window.closeProductEditor = function () {
    document.getElementById('productEditorModal').classList.add('hidden');
  };

  function renderEditorPhotoSlots() {
    const container = document.getElementById('editorPhotoSlots');
    if (state.editorPhotos.length === 0) {
      container.innerHTML = `<div style="grid-column:1/-1;font-size:0.82rem;color:var(--text-muted);padding:0.5rem 0;">Sin fotos aún. Sube una imagen desde tu dispositivo o agrega una URL.</div>`;
      return;
    }
    container.innerHTML = state.editorPhotos.map((src, idx) => `
      <div class="photo-slot-card">
        <img src="${esc(src)}" alt="Foto ${idx + 1}" onerror="this.src='images/placeholder.svg'" />
        <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
          ${idx === 0
            ? `<span style="font-size:0.68rem;font-weight:700;color:var(--accent-hover);">★ Portada</span>`
            : `<button type="button" class="btn btn-outline btn-xs" onclick="setEditorPrimaryPhoto(${idx})" title="Hacer portada">★</button>`}
          <button type="button" class="btn btn-danger btn-xs" onclick="removeEditorPhoto(${idx})" title="Quitar">✕</button>
        </div>
      </div>
    `).join('');
  }

  window.setEditorPrimaryPhoto = function (idx) {
    if (idx <= 0 || idx >= state.editorPhotos.length) return;
    const [picked] = state.editorPhotos.splice(idx, 1);
    state.editorPhotos.unshift(picked);
    renderEditorPhotoSlots();
  };

  window.removeEditorPhoto = function (idx) {
    state.editorPhotos.splice(idx, 1);
    renderEditorPhotoSlots();
  };

  window.handleEditorAddPhotoUrl = function () {
    const url = prompt('Pega la URL de la imagen (https://... o images/archivo.webp):');
    if (url && url.trim()) {
      state.editorPhotos.push(url.trim());
      renderEditorPhotoSlots();
    }
  };

  window.handleEditorPhotoUpload = function (e) {
    const files = Array.from(e.target.files || []);
    files.forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        compressDataUrl(reader.result, 900, 0.78).then((compressed) => {
          state.editorPhotos.push(compressed);
          renderEditorPhotoSlots();
        });
      };
      reader.readAsDataURL(file);
    });
    e.target.value = '';
  };

  function compressDataUrl(dataUrl, maxDim = 900, quality = 0.78) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) { h = Math.round((h * maxDim) / w); w = maxDim; }
          else { w = Math.round((w * maxDim) / h); h = maxDim; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/webp', quality));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }

  window.handleSaveProductEditor = function (e) {
    e.preventDefault();
    const originalCode = document.getElementById('editOriginalCode').value.trim();
    const code = document.getElementById('editCode').value.trim().toUpperCase();
    if (!code) return;

    const existing = findProduct(code);
    if (!originalCode && existing) {
      showToast(`Ya existe un producto con el código ${code}.`, 'error');
      return;
    }

    const stockByWarehouse = {};
    document.querySelectorAll('.editor-wh-input').forEach((inp) => {
      stockByWarehouse[inp.dataset.whid] = Math.max(0, parseInt(inp.value, 10) || 0);
    });

    const images = state.editorPhotos.length > 0 ? [...state.editorPhotos] : ['images/placeholder.svg'];

    const totalEditedStock = Object.values(stockByWarehouse).reduce((s, v) => s + (parseInt(v, 10) || 0), 0);
    const chosenStatus = document.getElementById('editStatus').value;
    const resolvedStatus = chosenStatus === 'BAJO_PEDIDO'
      ? 'BAJO_PEDIDO'
      : (totalEditedStock > 0 ? 'DISPONIBLE' : 'AGOTADO');

    const rawObj = {
      id: originalCode && findProduct(originalCode) ? findProduct(originalCode).id : Date.now(),
      code,
      brand: document.getElementById('editBrand').value,
      description: document.getElementById('editDescription').value.trim(),
      category: document.getElementById('editCategory').value.trim(),
      status: resolvedStatus,
      pvp: parseFloat(document.getElementById('editPvp').value) || 0,
      mayor: parseFloat(document.getElementById('editMayor').value) || 0,
      color: document.getElementById('editColor').value.trim(),
      colorFull: document.getElementById('editColor').value.trim(),
      model: document.getElementById('editModel').value.trim(),
      upc: document.getElementById('editUpc').value.trim(),
      minStock: parseInt(document.getElementById('editMinStock').value, 10) || 3,
      notes: document.getElementById('editNotes').value.trim(),
      stockByWarehouse,
      image: images[0],
      images
    };

    const normalized = normalizeProduct(rawObj);

    if (originalCode) {
      const idx = state.products.findIndex((x) => x.code.toUpperCase() === originalCode.toUpperCase());
      if (idx >= 0) state.products[idx] = normalized;
      else state.products.push(normalized);
      if (originalCode.toUpperCase() !== code && window.TempoSync && window.TempoSync.connected) {
        window.TempoSync.deleteProduct(originalCode);
      }
    } else {
      state.products.push(normalized);
      recordMovement({
        type: 'ENTRADA',
        productCode: normalized.code,
        productName: normalized.description,
        warehouseTo: getActiveWarehouses()[0]?.id || '',
        quantity: normalized.stock,
        prevStock: 0,
        newStock: normalized.stock,
        note: 'Creación de producto'
      });
    }

    sortProductsInPlace();
    persistProductChange(normalized);
    closeProductEditor();
    renderAdminInventory();
    showToast(`Producto ${normalized.code} guardado correctamente`, 'success');
  };

  // ==========================================================================
  // OPERADOR ACTIVO & METADATA ESTRUCTURADA DE MOVIMIENTOS (TRAZABILIDAD)
  // ==========================================================================
  const OPERATOR_STORAGE_KEY = 'tempo_inv_operator_name_v1';
  const MOVEMENT_REASONS = {
    SALIDA: [
      { value: 'Venta', label: '🛍️ Venta' },
      { value: 'Préstamo de mercancía', label: '🤝 Préstamo' },
      { value: 'Pago con mercancía', label: '💳 Pago' },
      { value: 'Garantía / Cambio', label: '🎁 Garantía / Cambio' },
      { value: 'Uso interno / Muestra', label: '📦 Uso interno' },
      { value: 'Otro', label: '✏️ Otro' }
    ],
    ENTRADA: [
      { value: 'Compra / Reposición', label: '📥 Compra / Reposición' },
      { value: 'Devolución de préstamo', label: '↩️ Dev. préstamo' },
      { value: 'Devolución de cliente', label: '🔄 Dev. cliente' },
      { value: 'Otro', label: '✏️ Otro' }
    ],
    AJUSTE: [
      { value: 'Conteo físico', label: '📋 Conteo físico' },
      { value: 'Corrección de error', label: '🔧 Corrección' },
      { value: 'Otro', label: '✏️ Otro' }
    ]
  };

  function getOperatorName() {
    return (localStorage.getItem(OPERATOR_STORAGE_KEY) || '').trim() || 'Admin';
  }

  function setOperatorName(name) {
    const clean = String(name || '').trim();
    if (clean) localStorage.setItem(OPERATOR_STORAGE_KEY, clean);
    updateOperatorPillUI();
  }

  function updateOperatorPillUI() {
    const el = document.getElementById('adminOperatorName');
    if (el) el.textContent = getOperatorName();
  }

  window.promptChangeOperator = function () {
    const current = getOperatorName();
    const entered = prompt('¿Cuál es tu nombre? (Quedará guardado en cada movimiento de inventario para trazabilidad del equipo):', current === 'Admin' ? '' : current);
    if (entered !== null && entered.trim()) {
      setOperatorName(entered.trim());
      showToast(`Operador activo: ${entered.trim()}`, 'success');
    }
  };

  function encodeMovementNote({ reason, counterparty, reference, details }) {
    const parts = [];
    if (reason) parts.push(`Motivo: ${reason}`);
    if (counterparty) parts.push(`Destino: ${counterparty}`);
    if (reference) parts.push(`Ref: ${reference}`);
    const meta = parts.length > 0 ? `[${parts.join(' | ')}]` : '';
    const cleanDetails = String(details || '').trim();
    return meta && cleanDetails ? `${meta} ${cleanDetails}` : (meta || cleanDetails);
  }

  function parseMovementMeta(rawNote) {
    const text = String(rawNote || '').trim();
    const out = { reason: '', counterparty: '', reference: '', details: text };
    const m = text.match(/^\[([^\]]+)\]\s*(.*)$/);
    if (!m) return out;
    const pairs = m[1].split('|').map((s) => s.trim());
    pairs.forEach((pair) => {
      const idx = pair.indexOf(':');
      if (idx < 0) return;
      const k = pair.slice(0, idx).trim().toLowerCase();
      const v = pair.slice(idx + 1).trim();
      if (k === 'motivo') out.reason = v;
      else if (k === 'destino' || k === 'cliente') out.counterparty = v;
      else if (k === 'ref' || k === 'referencia') out.reference = v;
    });
    out.details = (m[2] || '').trim();
    return out;
  }

  function toLocalDateTimeInputValue(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function timeAgoEs(iso) {
    const ms = Date.now() - new Date(iso).getTime();
    if (isNaN(ms) || ms < 0) return 'ahora';
    const min = Math.floor(ms / 60000);
    if (min < 1) return 'hace segundos';
    if (min < 60) return `hace ${min} min`;
    const hrs = Math.floor(min / 60);
    if (hrs < 24) return `hace ${hrs} h`;
    return formatDate(iso);
  }

  // ==========================================================================
  // MODAL REGISTRAR MOVIMIENTO (CON STOCK EN VIVO + PROTECCIÓN ANTI-DUPLICADOS)
  // ==========================================================================
  let adjustSubmitting = false;
  let adjustKeepOpenAfterSave = false;
  let adjustPendingOverride = null; // Stores validated payload awaiting explicit duplicate override

  window.openQuickAdjustModal = function (code = null) {
    adjustPendingOverride = null;
    adjustKeepOpenAfterSave = false;
    hideDuplicateAlert();

    // Populate datalist for product search
    const dl = document.getElementById('adjustProductDatalist');
    if (dl) {
      dl.innerHTML = state.products.map((p) => `<option value="${esc(p.code)} — ${esc(p.description)}"></option>`).join('');
    }

    const searchInput = document.getElementById('adjustProductSearch');
    const pickerWrap = document.getElementById('adjustProductPickerWrap');
    const headerBox = document.getElementById('adjustProductHeader');

    document.getElementById('adjustDateTime').value = toLocalDateTimeInputValue(new Date());
    document.getElementById('adjustActor').value = getOperatorName() === 'Admin' ? '' : getOperatorName();
    document.getElementById('adjustQty').value = 1;
    document.getElementById('adjustCounterparty').value = '';
    document.getElementById('adjustReference').value = '';
    document.getElementById('adjustNote').value = '';

    setAdjustMovementType('SALIDA');

    if (code) {
      const p = findProduct(code);
      if (p) {
        if (searchInput) searchInput.value = `${p.code} — ${p.description}`;
        if (pickerWrap) pickerWrap.classList.add('hidden');
        selectAdjustProduct(p);
      }
    } else {
      document.getElementById('adjustProductCode').value = '';
      if (searchInput) searchInput.value = '';
      if (pickerWrap) pickerWrap.classList.remove('hidden');
      if (headerBox) headerBox.classList.add('hidden');
      populateAdjustWarehouses(null);
      loadAdjustRecentFeed(null);
    }

    document.getElementById('quickAdjustModal').classList.remove('hidden');
    if (!code && searchInput) setTimeout(() => searchInput.focus(), 60);
  };

  function selectAdjustProduct(p) {
    if (!p) return;
    document.getElementById('adjustProductCode').value = p.code;
    const headerBox = document.getElementById('adjustProductHeader');
    headerBox.classList.remove('hidden');
    headerBox.innerHTML = `
      <div style="display:flex;align-items:center;gap:0.75rem;min-width:0;">
        <img src="${esc(p.image)}" class="table-thumb" alt="${esc(p.description)}" onerror="this.src='images/placeholder.svg'" />
        <div style="min-width:0;">
          <div style="font-weight:700;font-size:0.9rem;line-height:1.25;">${esc(p.description)}</div>
          <div style="font-size:0.76rem;color:var(--text-secondary);" id="adjustLiveStockLine">
            <span class="card-sku">${esc(p.code)}</span> · Stock total: <strong>${p.stock}</strong>
          </div>
        </div>
      </div>
      <button type="button" class="btn btn-outline btn-xs" onclick="unlockAdjustProductPicker()">Cambiar</button>
    `;
    populateAdjustWarehouses(p);
    loadAdjustRecentFeed(p.code);

    // Consultar stock fresquísimo en vivo desde Supabase para que nadie trabaje con datos viejos
    if (window.TempoSync && window.TempoSync.connected) {
      window.TempoSync.fetchProductByCode(p.code).then((res) => {
        if (res.ok && res.product && document.getElementById('adjustProductCode').value.toUpperCase() === p.code.toUpperCase()) {
          const fresh = normalizeProduct(res.product);
          const idx = state.products.findIndex((x) => x.code.toUpperCase() === fresh.code.toUpperCase());
          if (idx >= 0) state.products[idx] = fresh;
          const liveLine = document.getElementById('adjustLiveStockLine');
          if (liveLine) {
            liveLine.innerHTML = `<span class="card-sku">${esc(fresh.code)}</span> · Stock en vivo: <strong style="color:var(--success);">${fresh.stock} uds</strong>`;
          }
          populateAdjustWarehouses(fresh);
        }
      });
    }
  }

  window.unlockAdjustProductPicker = function () {
    const pickerWrap = document.getElementById('adjustProductPickerWrap');
    const searchInput = document.getElementById('adjustProductSearch');
    if (pickerWrap) pickerWrap.classList.remove('hidden');
    if (searchInput) {
      searchInput.select();
      searchInput.focus();
    }
  };

  window.handleAdjustProductSearchInput = function (rawVal) {
    hideDuplicateAlert();
    const raw = String(rawVal || '').trim();
    if (!raw) return;
    const codePart = raw.split('—')[0].trim();
    const found = findProduct(codePart) || state.products.find((p) => p.description.toLowerCase() === raw.toLowerCase());
    if (found) {
      selectAdjustProduct(found);
    }
  };

  function populateAdjustWarehouses(p) {
    const whSel = document.getElementById('adjustWarehouse');
    if (!whSel) return;
    const prevVal = whSel.value;
    const whs = getActiveWarehouses();
    whSel.innerHTML = whs.map((w) => {
      const q = p && p.stockByWarehouse ? (p.stockByWarehouse[w.id] || 0) : 0;
      return `<option value="${esc(w.id)}">${esc(w.name)}${p ? ` (stock: ${q})` : ''}</option>`;
    }).join('');
    if (prevVal && whs.some((w) => w.id === prevVal)) {
      whSel.value = prevVal;
    } else if (p) {
      const whWithStock = whs.find((w) => ((p.stockByWarehouse && p.stockByWarehouse[w.id]) || 0) > 0);
      if (whWithStock) whSel.value = whWithStock.id;
    }
  }

  window.setAdjustMovementType = function (type) {
    hideDuplicateAlert();
    document.getElementById('adjustType').value = type;
    document.querySelectorAll('.mov-type-btn').forEach((btn) => {
      btn.classList.remove('active-salida', 'active-entrada', 'active-ajuste');
      if (btn.dataset.movtype === type) {
        btn.classList.add(type === 'SALIDA' ? 'active-salida' : (type === 'ENTRADA' ? 'active-entrada' : 'active-ajuste'));
      }
    });

    const qtyInput = document.getElementById('adjustQty');
    const qtyLabel = document.getElementById('adjustQtyLabel');
    const cpLabel = document.getElementById('adjustCounterpartyLabel');
    if (type === 'AJUSTE') {
      qtyInput.min = '0';
      qtyLabel.textContent = 'Nuevo Stock Exacto *';
      cpLabel.textContent = 'Área / Motivo del Conteo';
    } else {
      qtyInput.min = '1';
      if (Number(qtyInput.value) < 1) qtyInput.value = 1;
      qtyLabel.textContent = type === 'SALIDA' ? 'Cantidad que Sale *' : 'Cantidad que Entra *';
      cpLabel.textContent = type === 'SALIDA' ? 'Cliente / Beneficiario / Destino' : 'Proveedor / Quien Devuelve';
    }

    const reasons = MOVEMENT_REASONS[type] || MOVEMENT_REASONS.SALIDA;
    const defaultReason = reasons[0].value;
    document.getElementById('adjustReason').value = defaultReason;
    renderAdjustReasonChips(type, defaultReason);
  };

  function renderAdjustReasonChips(type, activeReason) {
    const wrap = document.getElementById('adjustReasonChips');
    const reasons = MOVEMENT_REASONS[type] || MOVEMENT_REASONS.SALIDA;
    wrap.innerHTML = reasons.map((r) => `
      <button type="button" class="reason-chip ${r.value === activeReason ? 'active' : ''}" onclick="setAdjustReason('${esc(r.value)}')">
        ${esc(r.label)}
      </button>
    `).join('');
  }

  window.setAdjustReason = function (reasonVal) {
    hideDuplicateAlert();
    document.getElementById('adjustReason').value = reasonVal;
    const type = document.getElementById('adjustType').value;
    renderAdjustReasonChips(type, reasonVal);
  };

  async function loadAdjustRecentFeed(code) {
    const feedEl = document.getElementById('adjustRecentFeed');
    if (!feedEl) return;
    let list = [];
    if (window.TempoSync && window.TempoSync.connected) {
      const res = code
        ? await window.TempoSync.fetchRecentMovementsForProduct(code, 5)
        : await window.TempoSync.fetchLatestMovements(5);
      if (res.ok && Array.isArray(res.movements)) list = res.movements;
    }
    if (list.length === 0) {
      list = (code
        ? state.movements.filter((m) => m.productCode.toUpperCase() === code.toUpperCase())
        : state.movements
      ).slice(0, 5);
    }

    if (list.length === 0) {
      feedEl.classList.add('hidden');
      return;
    }

    feedEl.classList.remove('hidden');
    feedEl.innerHTML = `
      <div style="font-weight:700;color:var(--bg-dark);margin-bottom:0.35rem;display:flex;justify-content:space-between;">
        <span>🕒 ${code ? 'Últimos movimientos de ' + esc(code) : 'Actividad reciente del equipo'}</span>
        <span style="font-weight:500;color:var(--text-muted);">Verifica antes de duplicar</span>
      </div>
      ${list.map((m) => {
        const meta = parseMovementMeta(m.note);
        const icon = m.type === 'SALIDA' ? '➖' : (m.type === 'ENTRADA' ? '➕' : (m.type === 'TRASLADO' ? '🔄' : '🎯'));
        const summary = [meta.reason, meta.counterparty, meta.reference ? `Ref: ${meta.reference}` : ''].filter(Boolean).join(' · ');
        return `
          <div class="recent-mov-item">
            <div style="min-width:0;">
              <strong>${icon} ${esc(m.type)} ${m.quantity}</strong> · ${esc(m.productCode)}
              ${summary ? `<span style="color:var(--text-secondary);">(${esc(summary)})</span>` : ''}
            </div>
            <div style="white-space:nowrap;color:var(--text-muted);">
              <strong>${esc(m.actor || 'Admin')}</strong> · ${esc(timeAgoEs(m.createdAt))}
            </div>
          </div>
        `;
      }).join('')}
    `;
  }

  function hideDuplicateAlert() {
    adjustPendingOverride = null;
    const box = document.getElementById('movDuplicateAlert');
    if (box) {
      box.classList.add('hidden');
      box.innerHTML = '';
    }
  }

  function detectPotentialDuplicate(recentList, draft) {
    const nowMs = Date.now();
    const draftRef = normalizeSearchText(draft.reference).trim();
    const draftCode = draft.code.toUpperCase();
    const draftWh = draft.whId;

    for (const m of recentList) {
      if (String(m.productCode || '').toUpperCase() !== draftCode) continue;
      if (m.type !== draft.type) continue;
      const meta = parseMovementMeta(m.note);

      // 1) Coincidencia EXACTA de N° Referencia / Factura para el mismo SKU y tipo (en cualquier momento)
      if (draftRef && meta.reference && normalizeSearchText(meta.reference).trim() === draftRef) {
        return {
          level: 'exact',
          existing: m,
          meta,
          message: `La referencia <strong>${esc(draft.reference)}</strong> ya fue registrada para <strong>${esc(draft.code)}</strong> por <strong>${esc(m.actor || 'otro usuario')}</strong> (${esc(timeAgoEs(m.createdAt))}).`
        };
      }

      // 2) Mismo producto + mismo tipo + mismo almacén en los últimos 15 minutos
      const ageMin = (nowMs - new Date(m.createdAt).getTime()) / 60000;
      const mWh = m.type === 'SALIDA' ? m.warehouseFrom : m.warehouseTo;
      if (ageMin >= -2 && ageMin <= 15 && (!mWh || mWh === draftWh)) {
        const sameQty = Number(m.quantity) === Number(draft.qty);
        const sameReason = meta.reason && normalizeSearchText(meta.reason) === normalizeSearchText(draft.reason);
        const sameClient = draft.counterparty && meta.counterparty && normalizeSearchText(meta.counterparty) === normalizeSearchText(draft.counterparty);
        if (sameQty || sameReason || sameClient) {
          return {
            level: 'recent',
            existing: m,
            meta,
            message: `<strong>${esc(m.actor || 'Un miembro del equipo')}</strong> ya registró una <strong>${esc(m.type)}</strong> de <strong>${m.quantity} × ${esc(draft.code)}</strong> (${esc(meta.reason || 'sin motivo')}${meta.counterparty ? ' · ' + esc(meta.counterparty) : ''}) <strong>${esc(timeAgoEs(m.createdAt))}</strong>.`
          };
        }
      }
    }
    return null;
  }

  window.closeQuickAdjustModal = function () {
    hideDuplicateAlert();
    document.getElementById('quickAdjustModal').classList.add('hidden');
  };

  window.submitQuickAdjustWithMode = function (keepOpen) {
    adjustKeepOpenAfterSave = Boolean(keepOpen);
    const form = document.querySelector('#quickAdjustModal form');
    if (form) form.requestSubmit();
  };

  window.confirmDuplicateOverride = function () {
    if (!adjustPendingOverride) return;
    const payload = adjustPendingOverride;
    hideDuplicateAlert();
    executeVerifiedMovement(payload, true);
  };

  window.handleConfirmQuickAdjust = async function (e) {
    e.preventDefault();
    if (adjustSubmitting) return;

    const code = (document.getElementById('adjustProductCode').value || '').trim();
    if (!code) {
      showToast('Selecciona un producto de la lista primero.', 'warning');
      return;
    }
    const whId = document.getElementById('adjustWarehouse').value;
    const type = document.getElementById('adjustType').value;
    const reason = document.getElementById('adjustReason').value || 'Otro';
    const qty = Math.max(0, parseInt(document.getElementById('adjustQty').value, 10) || 0);
    const actor = (document.getElementById('adjustActor').value || '').trim();
    const dateTimeVal = document.getElementById('adjustDateTime').value;
    const counterparty = (document.getElementById('adjustCounterparty').value || '').trim();
    const reference = (document.getElementById('adjustReference').value || '').trim();
    const details = (document.getElementById('adjustNote').value || '').trim();

    if (!actor) {
      showToast('Indica tu nombre en "Quién registra" para la trazabilidad.', 'warning');
      document.getElementById('adjustActor').focus();
      return;
    }
    if (type !== 'AJUSTE' && qty <= 0) {
      showToast('La cantidad debe ser mayor a 0.', 'warning');
      return;
    }

    // Recordar el nombre del operador en este dispositivo
    setOperatorName(actor);

    const payload = {
      code,
      whId,
      type,
      reason,
      qty,
      actor,
      movementIso: dateTimeVal ? new Date(dateTimeVal).toISOString() : new Date().toISOString(),
      counterparty,
      reference,
      details,
      keepOpen: adjustKeepOpenAfterSave
    };
    adjustKeepOpenAfterSave = false;

    await executeVerifiedMovement(payload, false);
  };

  async function executeVerifiedMovement(draft, skipDuplicateCheck = false) {
    if (adjustSubmitting) return;
    adjustSubmitting = true;
    const btnMain = document.getElementById('btnConfirmQuickAdjust');
    const btnAnother = document.getElementById('btnSaveAndAnother');
    if (btnMain) { btnMain.disabled = true; btnMain.textContent = 'Verificando en vivo...'; }
    if (btnAnother) btnAnother.disabled = true;

    try {
      // 1) Consultar movimientos recientes EN VIVO en Supabase para bloquear salidas/entradas dobles entre usuarios
      let recentMovs = state.movements.filter((m) => m.productCode.toUpperCase() === draft.code.toUpperCase()).slice(0, 25);
      if (window.TempoSync && window.TempoSync.connected) {
        const movRes = await window.TempoSync.fetchRecentMovementsForProduct(draft.code, 25);
        if (movRes.ok && Array.isArray(movRes.movements)) {
          recentMovs = movRes.movements;
        }
      }

      if (!skipDuplicateCheck) {
        const dup = detectPotentialDuplicate(recentMovs, draft);
        if (dup) {
          adjustPendingOverride = draft;
          const box = document.getElementById('movDuplicateAlert');
          box.className = `duplicate-alert-box ${dup.level === 'exact' ? 'is-exact' : ''}`;
          box.classList.remove('hidden');
          box.innerHTML = `
            <div style="font-weight:800;margin-bottom:4px;">🚨 ${dup.level === 'exact' ? 'Referencia duplicada detectada' : 'Posible doble registro detectado'}</div>
            <div style="margin-bottom:0.65rem;">${dup.message}</div>
            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
              <button type="button" class="btn btn-primary btn-xs" onclick="closeQuickAdjustModal()">Cancelar (evitar duplicado)</button>
              <button type="button" class="btn btn-outline btn-xs" onclick="confirmDuplicateOverride()">Sí, es otro movimiento distinto</button>
            </div>
          `;
          box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          return;
        }
      }

      // 2) Leer el stock MÁS RECIENTE EN VIVO desde Supabase antes de sumar/restar (evita que 2 usuarios se pisen el conteo)
      let p = findProduct(draft.code);
      if (!p) {
        showToast('Producto no encontrado.', 'error');
        return;
      }

      if (window.TempoSync && window.TempoSync.connected) {
        const liveRes = await window.TempoSync.fetchProductByCode(draft.code);
        if (liveRes.ok && liveRes.product) {
          const fresh = normalizeProduct(liveRes.product);
          const idx = state.products.findIndex((x) => x.code.toUpperCase() === fresh.code.toUpperCase());
          if (idx >= 0) state.products[idx] = fresh;
          p = fresh;
        }
      }

      const prev = (p.stockByWarehouse && p.stockByWarehouse[draft.whId]) || 0;
      if (draft.type === 'SALIDA' && prev < draft.qty) {
        populateAdjustWarehouses(p);
        showToast(`⚠️ Stock insuficiente en vivo en ${getWarehouseById(draft.whId).shortName}: solo quedan ${prev} uds.`, 'error');
        return;
      }

      let next = prev;
      if (draft.type === 'ENTRADA') next = prev + draft.qty;
      else if (draft.type === 'SALIDA') next = Math.max(0, prev - draft.qty);
      else next = draft.qty;

      p.stockByWarehouse[draft.whId] = next;
      p.stock = computeTotalStock(p);
      p.status = p.stock > 0 ? 'DISPONIBLE' : 'AGOTADO';
      p.updatedAt = new Date().toISOString();
      saveProductsLocal();

      const encodedNote = encodeMovementNote({
        reason: draft.reason,
        counterparty: draft.counterparty,
        reference: draft.reference,
        details: draft.details
      });

      const movEntry = {
        id: 'MOV-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase(),
        createdAt: draft.movementIso || new Date().toISOString(),
        type: draft.type,
        productCode: p.code,
        productName: p.description,
        warehouseFrom: draft.type === 'SALIDA' ? draft.whId : '',
        warehouseTo: draft.type !== 'SALIDA' ? draft.whId : '',
        quantity: draft.type === 'AJUSTE' ? Math.abs(next - prev) : draft.qty,
        prevStock: prev,
        newStock: next,
        note: encodedNote || draft.reason,
        actor: draft.actor
      };

      state.movements.unshift(movEntry);
      saveMovementsLocal();

      // 3) Guardar inmediatamente en Supabase (esperando confirmación real)
      const codeKey = p.code.toUpperCase();
      recentLocalEdits.set(codeKey, Date.now());
      if (window.TempoSync && window.TempoSync.connected) {
        const [prodSave, movSave] = await Promise.all([
          window.TempoSync.upsertProduct(p, 2),
          window.TempoSync.insertMovement(movEntry, 2)
        ]);
        if (!prodSave.ok || !movSave.ok) {
          pendingWrites.set(codeKey, JSON.parse(JSON.stringify(p)));
          showToast(`⚠️ Guardado local, pero falló sincronizar en nube: ${prodSave.error || movSave.error}`, 'warning');
        }
      }

      renderActiveAdminTab();
      showToast(`✅ ${draft.type} registrada (${draft.reason}): ${p.code} ${prev} → ${next} uds`, 'success');

      if (draft.keepOpen) {
        document.getElementById('adjustProductCode').value = '';
        document.getElementById('adjustProductSearch').value = '';
        document.getElementById('adjustProductPickerWrap').classList.remove('hidden');
        document.getElementById('adjustProductHeader').classList.add('hidden');
        document.getElementById('adjustQty').value = 1;
        document.getElementById('adjustDateTime').value = toLocalDateTimeInputValue(new Date());
        document.getElementById('adjustProductSearch').focus();
        loadAdjustRecentFeed(null);
      } else {
        closeQuickAdjustModal();
      }
    } finally {
      adjustSubmitting = false;
      if (btnMain) { btnMain.disabled = false; btnMain.textContent = 'Confirmar Movimiento'; }
      if (btnAnother) btnAnother.disabled = false;
    }
  }

  // ==========================================================================
  // TRANSFERS BETWEEN WAREHOUSES
  // ==========================================================================
  function renderTransfersTab() {
    const whs = getActiveWarehouses();
    const dl = document.getElementById('transferProductDatalist');
    dl.innerHTML = state.products.map((p) => `<option value="${esc(p.code)} — ${esc(p.description)}"></option>`).join('');

    const fromSel = document.getElementById('transferFromWh');
    const toSel = document.getElementById('transferToWh');
    const prevFrom = fromSel.value;
    const prevTo = toSel.value;
    fromSel.innerHTML = whs.map((w) => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join('');
    toSel.innerHTML = whs.map((w) => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join('');
    if (prevFrom && whs.some((w) => w.id === prevFrom)) fromSel.value = prevFrom;
    if (prevTo && whs.some((w) => w.id === prevTo)) toSel.value = prevTo;
    else if (whs.length > 1) toSel.value = whs[1].id;

    // Warehouse Summary cards (separated by Cubitt Propio vs Momentop Tercero)
    const summaryEl = document.getElementById('transferWarehouseSummary');
    summaryEl.innerHTML = whs.map((w) => {
      const calcWh = (list) => ({
        units: list.reduce((acc, p) => acc + ((p.stockByWarehouse && p.stockByWarehouse[w.id]) || 0), 0),
        cost: list.reduce((acc, p) => acc + ((p.stockByWarehouse && p.stockByWarehouse[w.id]) || 0) * p.mayor, 0),
        pvp: list.reduce((acc, p) => acc + ((p.stockByWarehouse && p.stockByWarehouse[w.id]) || 0) * p.pvp, 0)
      });
      const cub = calcWh(state.products.filter((p) => p.brand === 'CUBITT'));
      const mom = calcWh(state.products.filter((p) => p.brand === 'MOMENTOP'));
      return `
        <div style="padding:0.9rem 1rem;border:1px solid var(--border);border-radius:var(--radius-sm);background:#f8fafc;display:flex;flex-direction:column;gap:0.55rem;">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <div style="display:flex;align-items:center;gap:9px;">
              <span style="width:11px;height:11px;border-radius:50%;background:${esc(w.color || '#0e9aa0')};"></span>
              <span style="font-weight:700;font-size:0.94rem;">${esc(w.name)}</span>
            </div>
            <span class="tabular" style="font-size:0.78rem;color:var(--text-secondary);font-weight:600;">Total: <strong>${cub.units + mom.units} uds</strong></span>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.5rem;font-size:0.76rem;">
            <div style="background:#ffffff;border:1px solid var(--border);border-radius:8px;padding:0.5rem 0.65rem;">
              <div style="font-weight:800;color:var(--bg-dark);margin-bottom:2px;">CUBITT (Propio) · ${cub.units} uds</div>
              <div class="tabular" style="color:var(--blue);font-weight:700;">Compra: ${formatMoney(cub.cost)}</div>
              <div class="tabular" style="color:var(--bg-dark);font-weight:700;">Venta: ${formatMoney(cub.pvp)}</div>
            </div>
            <div style="background:#ffffff;border:1px solid var(--border);border-radius:8px;padding:0.5rem 0.65rem;">
              <div style="font-weight:800;color:var(--accent-hover);margin-bottom:2px;">MOMENTOP (Tercero) · ${mom.units} uds</div>
              <div class="tabular" style="color:var(--blue);font-weight:700;">Compra: ${formatMoney(mom.cost)}</div>
              <div class="tabular" style="color:var(--accent-hover);font-weight:700;">Venta: ${formatMoney(mom.pvp)}</div>
            </div>
          </div>
        </div>
      `;
    }).join('');
    updateTransferStockPreview();
  }

  function extractTransferProduct() {
    const raw = (document.getElementById('transferProductSearch').value || '').trim();
    if (!raw) return null;
    const codePart = raw.split('—')[0].trim();
    return findProduct(codePart) || state.products.find((p) => p.description.toLowerCase() === raw.toLowerCase()) || null;
  }

  window.updateTransferStockPreview = function () {
    const preview = document.getElementById('transferStockPreview');
    const p = extractTransferProduct();
    if (!p) {
      preview.textContent = '';
      return;
    }
    const whs = getActiveWarehouses();
    preview.innerHTML = 'Stock actual: ' + whs.map((w) => {
      const q = (p.stockByWarehouse && p.stockByWarehouse[w.id]) || 0;
      return `<strong>${esc(w.shortName || w.name)}:</strong> ${q}`;
    }).join(' · ');
  };

  let transferSubmitting = false;

  window.handleSubmitTransfer = async function (e) {
    e.preventDefault();
    if (transferSubmitting) return;
    let p = extractTransferProduct();
    if (!p) {
      showToast('Selecciona un producto válido de la lista.', 'error');
      return;
    }
    const fromId = document.getElementById('transferFromWh').value;
    const toId = document.getElementById('transferToWh').value;
    const qty = Math.max(1, parseInt(document.getElementById('transferQty').value, 10) || 0);
    const actor = (document.getElementById('transferActor').value || getOperatorName()).trim();
    const note = (document.getElementById('transferNote').value || '').trim();

    if (fromId === toId) {
      showToast('El almacén de origen y destino deben ser diferentes.', 'warning');
      return;
    }

    transferSubmitting = true;
    try {
      setOperatorName(actor);

      // Verificar stock y posibles traslados duplicados EN VIVO desde Supabase
      if (window.TempoSync && window.TempoSync.connected) {
        const [liveRes, recentRes] = await Promise.all([
          window.TempoSync.fetchProductByCode(p.code),
          window.TempoSync.fetchRecentMovementsForProduct(p.code, 15)
        ]);
        if (liveRes.ok && liveRes.product) {
          const fresh = normalizeProduct(liveRes.product);
          const idx = state.products.findIndex((x) => x.code.toUpperCase() === fresh.code.toUpperCase());
          if (idx >= 0) state.products[idx] = fresh;
          p = fresh;
        }
        if (recentRes.ok && Array.isArray(recentRes.movements)) {
          const dupTransfer = recentRes.movements.find((m) =>
            m.type === 'TRASLADO' &&
            m.warehouseFrom === fromId &&
            m.warehouseTo === toId &&
            Number(m.quantity) === qty &&
            (Date.now() - new Date(m.createdAt).getTime()) < 10 * 60000
          );
          if (dupTransfer) {
            const okOverride = confirm(`⚠️ Posible traslado duplicado: ${dupTransfer.actor} ya trasladó ${qty} × ${p.code} de ${getWarehouseById(fromId).shortName} a ${getWarehouseById(toId).shortName} (${timeAgoEs(dupTransfer.createdAt)}).\n\n¿Seguro que deseas registrar otro traslado distinto?`);
            if (!okOverride) return;
          }
        }
      }

      const avail = (p.stockByWarehouse && p.stockByWarehouse[fromId]) || 0;
      if (avail < qty) {
        showToast(`Stock insuficiente en vivo en ${getWarehouseById(fromId).name} (disponible: ${avail}).`, 'error');
        renderTransfersTab();
        return;
      }

      p.stockByWarehouse[fromId] = avail - qty;
      p.stockByWarehouse[toId] = ((p.stockByWarehouse && p.stockByWarehouse[toId]) || 0) + qty;
      p.stock = computeTotalStock(p);
      p.updatedAt = new Date().toISOString();
      saveProductsLocal();

      const movEntry = recordMovement({
        type: 'TRASLADO',
        productCode: p.code,
        productName: p.description,
        warehouseFrom: fromId,
        warehouseTo: toId,
        quantity: qty,
        prevStock: avail,
        newStock: p.stockByWarehouse[fromId],
        note: encodeMovementNote({
          reason: 'Traslado entre sedes',
          counterparty: getWarehouseById(toId).name,
          reference: '',
          details: note || `Traslado ${getWarehouseById(fromId).shortName} → ${getWarehouseById(toId).shortName}`
        }),
        actor
      });

      const codeKey = p.code.toUpperCase();
      recentLocalEdits.set(codeKey, Date.now());
      if (window.TempoSync && window.TempoSync.connected) {
        await window.TempoSync.upsertProduct(p, 2);
      }

      document.getElementById('transferQty').value = 1;
      document.getElementById('transferNote').value = '';
      renderTransfersTab();
      showToast(`✅ Trasladadas ${qty} uds de ${p.code} hacia ${getWarehouseById(toId).shortName}`, 'success');
    } finally {
      transferSubmitting = false;
    }
  };

  // ==========================================================================
  // KARDEX Y TRAZABILIDAD DE MOVIMIENTOS
  // ==========================================================================
  window.renderKardexTable = function () {
    const q = normalizeSearchText(document.getElementById('kardexSearchInput')?.value || '').trim();
    const typeF = document.getElementById('kardexTypeFilter')?.value || 'ALL';
    const reasonF = document.getElementById('kardexReasonFilter')?.value || 'ALL';
    const dateF = document.getElementById('kardexDateFilter')?.value || 'ALL';

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const weekAgo = now.getTime() - 7 * 86400000;
    const monthAgo = now.getTime() - 30 * 86400000;

    const filtered = state.movements.filter((m) => {
      if (typeF !== 'ALL' && m.type !== typeF) return false;
      const meta = parseMovementMeta(m.note);
      if (reasonF !== 'ALL' && normalizeSearchText(meta.reason) !== normalizeSearchText(reasonF)) return false;
      if (dateF !== 'ALL') {
        const ts = new Date(m.createdAt).getTime();
        if (dateF === 'TODAY' && ts < startOfToday) return false;
        if (dateF === 'WEEK' && ts < weekAgo) return false;
        if (dateF === 'MONTH' && ts < monthAgo) return false;
      }
      if (q) {
        const hay = normalizeSearchText(`${m.productCode} ${m.productName} ${m.note} ${m.actor} ${m.type} ${meta.reason} ${meta.counterparty} ${meta.reference}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // KPI Resumen de Trazabilidad
    const kpiEl = document.getElementById('kardexKpiGrid');
    if (kpiEl) {
      const salidas = filtered.filter((m) => m.type === 'SALIDA');
      const entradas = filtered.filter((m) => m.type === 'ENTRADA');
      const traslados = filtered.filter((m) => m.type === 'TRASLADO');
      const sumQty = (arr) => arr.reduce((s, x) => s + Number(x.quantity || 0), 0);

      const ventasQty = sumQty(salidas.filter((m) => parseMovementMeta(m.note).reason === 'Venta'));
      const prestamosQty = sumQty(salidas.filter((m) => parseMovementMeta(m.note).reason === 'Préstamo de mercancía'));
      const pagosQty = sumQty(salidas.filter((m) => parseMovementMeta(m.note).reason === 'Pago con mercancía'));

      kpiEl.innerHTML = `
        <div class="kpi-card">
          <div class="kpi-label">Movimientos Registrados</div>
          <div class="kpi-value tabular">${filtered.length}</div>
          <div class="kpi-sub">Con trazabilidad de usuario y hora</div>
        </div>
        <div class="kpi-card" style="border-top:3px solid var(--danger);">
          <div class="kpi-label">Total Salidas</div>
          <div class="kpi-value tabular" style="color:var(--danger);">${sumQty(salidas)} <span style="font-size:0.82rem;color:var(--text-muted);font-weight:600;">uds</span></div>
          <div class="kpi-sub">Ventas: <strong>${ventasQty}</strong> · Préstamos: <strong>${prestamosQty}</strong> · Pagos: <strong>${pagosQty}</strong></div>
        </div>
        <div class="kpi-card" style="border-top:3px solid var(--success);">
          <div class="kpi-label">Total Entradas</div>
          <div class="kpi-value tabular" style="color:var(--success);">${sumQty(entradas)} <span style="font-size:0.82rem;color:var(--text-muted);font-weight:600;">uds</span></div>
          <div class="kpi-sub">${entradas.length} registros de ingreso</div>
        </div>
        <div class="kpi-card" style="border-top:3px solid var(--blue);">
          <div class="kpi-label">Traslados entre Sedes</div>
          <div class="kpi-value tabular" style="color:var(--blue);">${sumQty(traslados)} <span style="font-size:0.82rem;color:var(--text-muted);font-weight:600;">uds</span></div>
          <div class="kpi-sub">${traslados.length} traslados auditados</div>
        </div>
      `;
    }

    const metaEl = document.getElementById('kardexResultsMeta');
    if (metaEl) metaEl.innerHTML = `Mostrando <strong>${Math.min(filtered.length, 250)}</strong> de <strong>${filtered.length}</strong> movimientos`;

    const list = filtered.slice(0, 250);
    const tbody = document.getElementById('kardexTableBody');
    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:2rem;color:var(--text-muted);">No hay movimientos que coincidan con esos filtros. Usa «📝 Registrar Movimiento» para llevar trazabilidad de ventas, préstamos, pagos o ingresos.</td></tr>`;
      return;
    }

    const typeBadge = (t) => {
      if (t === 'ENTRADA') return `<span class="status-badge disponible">➕ Entrada</span>`;
      if (t === 'SALIDA') return `<span class="status-badge agotado">➖ Salida</span>`;
      if (t === 'TRASLADO') return `<span class="status-badge pedido">🔄 Traslado</span>`;
      return `<span class="status-badge bajo">🎯 Ajuste</span>`;
    };

    tbody.innerHTML = list.map((m) => {
      const meta = parseMovementMeta(m.note);
      let whLabel = '-';
      if (m.type === 'TRASLADO') {
        whLabel = `${esc(getWarehouseById(m.warehouseFrom).shortName)} → ${esc(getWarehouseById(m.warehouseTo).shortName)}`;
      } else if (m.warehouseTo) {
        whLabel = esc(getWarehouseById(m.warehouseTo).shortName);
      } else if (m.warehouseFrom) {
        whLabel = esc(getWarehouseById(m.warehouseFrom).shortName);
      }

      const respaldoLines = [];
      if (meta.counterparty) respaldoLines.push(`<strong>Destino/Cliente:</strong> ${esc(meta.counterparty)}`);
      if (meta.reference) respaldoLines.push(`<span class="card-sku">Ref: ${esc(meta.reference)}</span>`);
      if (meta.details) respaldoLines.push(`<div style="color:var(--text-secondary);margin-top:2px;">${esc(meta.details)}</div>`);

      const canRevert = (m.type === 'SALIDA' || m.type === 'ENTRADA') && meta.reason !== 'Anulación / Reverso' && Number(m.quantity) > 0;

      return `
        <tr>
          <td class="tabular" style="white-space:nowrap;font-size:0.78rem;color:var(--text-secondary);">
            <div>${esc(formatDate(m.createdAt))}</div>
            <div style="font-size:0.69rem;color:var(--text-muted);">${esc(timeAgoEs(m.createdAt))}</div>
          </td>
          <td>
            ${typeBadge(m.type)}
            ${meta.reason ? `<div><span class="reason-badge">${esc(meta.reason)}</span></div>` : ''}
          </td>
          <td>
            <div style="font-weight:700;">${esc(m.productName || m.productCode)}</div>
            <div style="font-size:0.73rem;color:var(--text-muted);">${esc(m.productCode)}</div>
          </td>
          <td style="font-weight:600;">${whLabel}</td>
          <td class="tabular">
            <div style="font-weight:800;font-size:0.9rem;">${m.type === 'SALIDA' ? '−' : (m.type === 'ENTRADA' ? '+' : '')}${m.quantity}</div>
            <div style="font-size:0.74rem;color:var(--text-secondary);">${m.prevStock} → <strong>${m.newStock}</strong></div>
          </td>
          <td style="font-size:0.8rem;max-width:260px;">${respaldoLines.length ? respaldoLines.join(' ') : '<span style="color:var(--text-muted);">—</span>'}</td>
          <td><span style="font-weight:700;font-size:0.8rem;color:var(--bg-dark);">👤 ${esc(m.actor || 'Admin')}</span></td>
          <td>
            ${canRevert
              ? `<button type="button" class="btn btn-outline btn-xs" onclick="revertMovement('${esc(m.id)}')" title="Crear contra-movimiento para anular un doble registro">↩️ Revertir</button>`
              : '<span style="font-size:0.72rem;color:var(--text-muted);">—</span>'}
          </td>
        </tr>
      `;
    }).join('');
  };

  window.revertMovement = async function (movId) {
    const m = state.movements.find((x) => x.id === movId);
    if (!m) return;
    const inverseType = m.type === 'SALIDA' ? 'ENTRADA' : 'SALIDA';
    const whId = m.type === 'SALIDA' ? m.warehouseFrom : m.warehouseTo;
    if (!whId) {
      showToast('Este movimiento no tiene sede asociada para revertir automáticamente.', 'warning');
      return;
    }
    if (!confirm(`¿Revertir esta ${m.type} de ${m.quantity} × ${m.productCode}?\n\nSe registrará una ${inverseType} de anulación dejando trazabilidad completa en el Kardex.`)) return;

    const actor = getOperatorName();
    await executeVerifiedMovement({
      code: m.productCode,
      whId,
      type: inverseType,
      reason: 'Anulación / Reverso',
      qty: Number(m.quantity || 0),
      actor,
      movementIso: new Date().toISOString(),
      counterparty: `Reverso de ${m.actor || 'Admin'}`,
      reference: m.id,
      details: `Anulación de ${m.type} registrada el ${formatDate(m.createdAt)}`,
      keepOpen: false
    }, true);
  };

  window.exportKardexCsv = function () {
    const headers = ['Fecha', 'Tipo', 'Motivo', 'SKU', 'Producto', 'Origen', 'Destino', 'Cantidad', 'Stock Anterior', 'Stock Nuevo', 'Cliente/Destino', 'Referencia', 'Responsable', 'Observacion'];
    const rows = state.movements.map((m) => {
      const meta = parseMovementMeta(m.note);
      return [
        m.createdAt, m.type, meta.reason, m.productCode, m.productName,
        m.warehouseFrom ? getWarehouseById(m.warehouseFrom).name : '',
        m.warehouseTo ? getWarehouseById(m.warehouseTo).name : '',
        m.quantity, m.prevStock, m.newStock,
        meta.counterparty, meta.reference, m.actor, meta.details
      ];
    });
    const csv = [headers, ...rows].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadTextFile('\uFEFF' + csv, `tempo-kardex-trazabilidad-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8');
    showToast('Kardex con trazabilidad exportado a CSV', 'success');
  };

  // ==========================================================================
  // SETTINGS & WAREHOUSE MANAGEMENT
  // ==========================================================================
  function renderSettingsTab() {
    document.getElementById('settingStoreName').value = state.settings.storeName || 'Tempo Inventario';
    document.getElementById('settingStoreTagline').value = state.settings.storeTagline || '';
    document.getElementById('settingWhatsapp').value = state.settings.whatsappPhone || '';
    document.getElementById('settingAdminPin').value = state.settings.adminPin || 'tempo2026';
    document.getElementById('settingSellerCost').checked = Boolean(state.settings.sellerCanSeeCost);
    document.getElementById('settingClientOutOfStock').checked = Boolean(state.settings.clientShowOutOfStock);
    document.getElementById('settingClientStockQty').checked = Boolean(state.settings.clientShowStockQty);

    const listEl = document.getElementById('warehousesSettingsList');
    const whs = state.settings.warehouses || [];
    listEl.innerHTML = whs.map((w, idx) => `
      <div style="display:flex;align-items:center;gap:0.5rem;padding:0.65rem;border:1px solid var(--border);border-radius:var(--radius-sm);background:#f8fafc;">
        <input type="color" value="${esc(w.color || '#0d9488')}" onchange="updateWarehouseProp(${idx}, 'color', this.value)" style="width:32px;height:32px;border:none;background:none;cursor:pointer;" />
        <input type="text" class="form-control" value="${esc(w.name)}" onchange="updateWarehouseProp(${idx}, 'name', this.value)" style="flex:1;padding:0.38rem 0.6rem;font-size:0.84rem;" />
        <input type="text" class="form-control" value="${esc(w.shortName || w.name)}" onchange="updateWarehouseProp(${idx}, 'shortName', this.value)" placeholder="Corto" style="width:110px;padding:0.38rem 0.6rem;font-size:0.82rem;" />
        ${whs.length > 1
          ? `<button type="button" class="btn btn-danger btn-xs" onclick="removeWarehouse(${idx})" title="Desactivar / quitar">✕</button>`
          : ''}
      </div>
    `).join('');
  }

  window.handleSaveSettings = function (e) {
    e.preventDefault();
    state.settings.storeName = document.getElementById('settingStoreName').value.trim() || 'Tempo Inventario';
    state.settings.storeTagline = document.getElementById('settingStoreTagline').value.trim();
    state.settings.whatsappPhone = document.getElementById('settingWhatsapp').value.replace(/\D/g, '');
    state.settings.adminPin = document.getElementById('settingAdminPin').value.trim() || 'tempo2026';
    state.settings.sellerCanSeeCost = document.getElementById('settingSellerCost').checked;
    state.settings.clientShowOutOfStock = document.getElementById('settingClientOutOfStock').checked;
    state.settings.clientShowStockQty = document.getElementById('settingClientStockQty').checked;

    saveSettingsLocal();
    applyBranding();
    if (window.TempoSync && window.TempoSync.connected) {
      window.TempoSync.saveSettings(state.settings);
    }
    showToast('Configuración guardada correctamente', 'success');
  };

  window.updateWarehouseProp = function (idx, prop, val) {
    if (!state.settings.warehouses[idx]) return;
    state.settings.warehouses[idx][prop] = val.trim ? val.trim() : val;
    saveSettingsLocal();
    if (window.TempoSync && window.TempoSync.connected) {
      window.TempoSync.saveSettings(state.settings);
    }
    showToast('Almacén actualizado', 'success');
  };

  window.handleAddWarehouse = function (e) {
    e.preventDefault();
    const nameInput = document.getElementById('newWarehouseName');
    const colorInput = document.getElementById('newWarehouseColor');
    const name = nameInput.value.trim();
    if (!name) return;
    const id = 'wh_' + name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') + '_' + Date.now().toString().slice(-3);
    state.settings.warehouses.push({
      id,
      name,
      shortName: name.split(' ').slice(-1)[0] || name,
      color: colorInput.value || '#0ea5e9',
      active: true
    });
    state.products.forEach((p) => {
      if (!p.stockByWarehouse) p.stockByWarehouse = {};
      p.stockByWarehouse[id] = 0;
    });
    nameInput.value = '';
    saveSettingsLocal();
    saveProductsLocal();
    if (window.TempoSync && window.TempoSync.connected) {
      window.TempoSync.saveSettings(state.settings);
    }
    renderSettingsTab();
    showToast(`Almacén "${name}" agregado`, 'success');
  };

  window.removeWarehouse = function (idx) {
    const wh = state.settings.warehouses[idx];
    if (!wh || state.settings.warehouses.length <= 1) return;
    if (!confirm(`¿Quitar el almacén "${wh.name}"?`)) return;
    state.settings.warehouses.splice(idx, 1);
    state.products.forEach((p) => {
      p.stock = computeTotalStock(p);
    });
    saveSettingsLocal();
    saveProductsLocal();
    if (window.TempoSync && window.TempoSync.connected) {
      window.TempoSync.saveSettings(state.settings);
    }
    renderSettingsTab();
    showToast(`Almacén "${wh.name}" eliminado`, 'warning');
  };

  window.resetCatalogToInitial = function () {
    if (!confirm('¿Restaurar los 374 productos originales de appjdpcubitt.vercel.app? Esto reemplazará los cambios locales en el catálogo.')) return;
    state.products = (window.TEMPO_INITIAL_PRODUCTS || []).map(normalizeProduct);
    saveProductsLocal();
    renderAdminInventory();
    showToast(`Catálogo base restaurado (${state.products.length} productos)`, 'success');
  };

  // ==========================================================================
  // CLOUD SYNC TAB (SUPABASE)
  // ==========================================================================
  function renderCloudTab() {
    const creds = window.TempoSync.getCredentials();
    document.getElementById('supabaseUrlInput').value = creds.url || '';
    document.getElementById('supabaseKeyInput').value = creds.anonKey || '';
    document.getElementById('supabaseSqlTextarea').value = CFG.SUPABASE_SQL_SCHEMA;
    updateSyncStatusUI();
  }

  window.handleSaveSupabaseConfig = async function (e) {
    e.preventDefault();
    const url = document.getElementById('supabaseUrlInput').value.trim();
    const key = document.getElementById('supabaseKeyInput').value.trim();
    if (!url || !key) {
      showToast('Completa Project URL y Anon Key.', 'warning');
      return;
    }
    window.TempoSync.saveCredentials(url, key);
    updateSyncStatusUI();
    const test = await window.TempoSync.testConnection();
    showToast(test.message, test.ok ? 'success' : 'warning');
    updateSyncStatusUI();
  };

  window.handleTestSupabase = async function () {
    const res = await window.TempoSync.testConnection();
    showToast(res.message, res.ok ? 'success' : 'error');
    updateSyncStatusUI();
  };

  window.handleDisconnectSupabase = function () {
    window.TempoSync.saveCredentials('', '');
    document.getElementById('supabaseUrlInput').value = '';
    document.getElementById('supabaseKeyInput').value = '';
    updateSyncStatusUI();
    showToast('Desconectado de Supabase (Modo Local activo)', 'info');
  };

  window.handlePushAllToCloud = async function () {
    if (!window.TempoSync.connected) {
      showToast('Conecta primero tus credenciales de Supabase.', 'warning');
      return;
    }
    const prog = document.getElementById('cloudSyncProgress');
    prog.textContent = `Subiendo ${state.products.length} productos a Supabase...`;
    await window.TempoSync.saveSettings(state.settings);
    const res = await window.TempoSync.pushAllProducts(state.products, (done, total) => {
      prog.textContent = `Subiendo catálogo: ${done} / ${total} productos...`;
    });
    if (res.ok) {
      prog.textContent = `✅ ¡Listo! ${res.uploaded} productos sincronizados en Supabase (${formatDate(new Date().toISOString())}).`;
      showToast(`${res.uploaded} productos subidos a la nube`, 'success');
    } else {
      prog.textContent = `❌ Error: ${res.error}`;
      showToast(`Error subiendo a la nube: ${res.error}`, 'error');
    }
  };

  window.handlePullFromCloud = async function () {
    if (!window.TempoSync.connected) {
      showToast('Conecta primero tus credenciales de Supabase.', 'warning');
      return;
    }
    const prog = document.getElementById('cloudSyncProgress');
    prog.textContent = 'Descargando inventario desde Supabase...';
    const res = await window.TempoSync.pullAll();
    if (res.ok) {
      if (res.settings) {
        state.settings = { ...CFG.DEFAULT_SETTINGS, ...res.settings };
        saveSettingsLocal();
        applyBranding();
      }
      if (res.products && res.products.length > 0) {
        state.products = res.products.map(normalizeProduct);
        mergeOfficialCatalogUpdates();
        sortProductsInPlace();
        saveProductsLocal();
      }
      if (res.movements) {
        state.movements = res.movements;
        saveMovementsLocal();
      }
      prog.textContent = `✅ Descargados ${res.products.length} productos desde la nube.`;
      showToast(`Sincronizado: ${res.products.length} productos`, 'success');
    } else {
      prog.textContent = `❌ Error: ${res.error}`;
      showToast(`Error descargando: ${res.error}`, 'error');
    }
  };

  window.copySupabaseSql = function () {
    copyToClipboard(CFG.SUPABASE_SQL_SCHEMA, 'SQL de instalación copiado al portapapeles');
  };

  window.downloadProductionConfigJs = function () {
    const creds = window.TempoSync.getCredentials();
    if (!creds.url || !creds.anonKey) {
      showToast('Primero guarda tu Supabase URL y Anon Key.', 'warning');
      return;
    }
    const content = window.TempoSync.generateDeployConfigJs(state.settings);
    downloadTextFile(content, 'config.js', 'application/javascript;charset=utf-8');
    showToast('Archivo js/config.js descargado. Reemplázalo antes de subir a Vercel.', 'success');
  };

  // ==========================================================================
  // EXCEL / CSV / JSON EXPORT & IMPORT
  // ==========================================================================
  window.exportInventoryExcel = function () {
    const whs = getActiveWarehouses();
    const rows = state.products.map((p) => {
      const base = {
        SKU: p.code,
        Marca: p.brand,
        Descripcion: p.description,
        Categoria: p.category,
        Color: p.colorFull || p.color || '',
        Modelo: p.model || '',
        UPC: p.upc || '',
        Estado: p.status,
        Costo_Mayor: p.mayor,
        PVP: p.pvp
      };
      whs.forEach((w) => {
        base[`Stock_${w.shortName || w.name}`] = (p.stockByWarehouse && p.stockByWarehouse[w.id]) || 0;
      });
      base.Stock_Total = p.stock;
      base.Valor_Compra = Math.round(p.stock * p.mayor * 100) / 100;
      base.Valor_Venta_PVP = Math.round(p.stock * p.pvp * 100) / 100;
      base.Ganancia_Proyectada = Math.round(p.stock * (p.pvp - p.mayor) * 100) / 100;
      base.Imagen = p.image;
      return base;
    });

    if (window.XLSX) {
      const ws = window.XLSX.utils.json_to_sheet(rows);
      const brands = [...new Set(state.products.map((p) => p.brand))].sort();
      const summaryRows = brands.map((b) => {
        const st = computeBrandValuationStats(state.products.filter((p) => p.brand === b), whs);
        return {
          Marca: b,
          Tipo_Inventario: b === 'CUBITT' ? 'Propio' : (b === 'MOMENTOP' ? 'Tercero / Consignación' : 'Otro'),
          SKUs_Totales: st.skus,
          SKUs_Con_Stock: st.skusWithStock,
          Unidades_Stock: st.units,
          Valor_Compra_USD: Math.round(st.costVal * 100) / 100,
          Valor_Venta_PVP_USD: Math.round(st.pvpVal * 100) / 100,
          Ganancia_Proyectada_USD: Math.round(st.profit * 100) / 100,
          Margen_Porcentaje: Number(st.marginPct.toFixed(1))
        };
      });
      const totSt = computeBrandValuationStats(state.products, whs);
      summaryRows.push({
        Marca: 'TOTAL COMBINADO',
        Tipo_Inventario: 'Todas las marcas',
        SKUs_Totales: totSt.skus,
        SKUs_Con_Stock: totSt.skusWithStock,
        Unidades_Stock: totSt.units,
        Valor_Compra_USD: Math.round(totSt.costVal * 100) / 100,
        Valor_Venta_PVP_USD: Math.round(totSt.pvpVal * 100) / 100,
        Ganancia_Proyectada_USD: Math.round(totSt.profit * 100) / 100,
        Margen_Porcentaje: Number(totSt.marginPct.toFixed(1))
      });
      const wsSummary = window.XLSX.utils.json_to_sheet(summaryRows);
      const wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumen_Por_Marca');
      window.XLSX.utils.book_append_sheet(wb, ws, 'Inventario_Detalle');
      window.XLSX.writeFile(wb, `tempo-inventario-${new Date().toISOString().slice(0, 10)}.xlsx`);
      showToast('Excel exportado con resumen independiente por marca (.xlsx)', 'success');
    } else {
      const headers = Object.keys(rows[0] || {});
      const csv = [headers, ...rows.map((r) => headers.map((h) => r[h]))]
        .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
      downloadTextFile('\uFEFF' + csv, `tempo-inventario-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8');
      showToast('Inventario exportado a CSV', 'success');
    }
  };

  window.handleImportExcel = function (e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!window.XLSX) {
      showToast('Librería Excel no disponible sin conexión.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const wb = window.XLSX.read(ev.target.result, { type: 'array' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const rows = window.XLSX.utils.sheet_to_json(sheet);
        const whs = getActiveWarehouses();
        let updated = 0;
        let created = 0;

        rows.forEach((r) => {
          const code = String(r.SKU || r.sku || r.code || r.Codigo || '').trim().toUpperCase();
          if (!code) return;
          const existing = findProduct(code);
          const stockMap = existing ? { ...existing.stockByWarehouse } : {};
          whs.forEach((w) => {
            const key1 = `Stock_${w.shortName || w.name}`;
            const key2 = w.name;
            if (r[key1] !== undefined) stockMap[w.id] = Math.max(0, parseInt(r[key1], 10) || 0);
            else if (r[key2] !== undefined) stockMap[w.id] = Math.max(0, parseInt(r[key2], 10) || 0);
          });

          if (existing) {
            if (r.PVP !== undefined) existing.pvp = Number(r.PVP) || existing.pvp;
            if (r.Costo_Mayor !== undefined) existing.mayor = Number(r.Costo_Mayor) || existing.mayor;
            if (r.Estado) existing.status = String(r.Estado).toUpperCase();
            if (r.Descripcion) existing.description = String(r.Descripcion).trim();
            existing.stockByWarehouse = stockMap;
            existing.stock = computeTotalStock(existing);
            updated++;
          } else {
            const np = normalizeProduct({
              code,
              brand: r.Marca || 'CUBITT',
              description: r.Descripcion || code,
              category: r.Categoria || 'GENERAL',
              color: r.Color || '',
              model: r.Modelo || '',
              upc: r.UPC || '',
              status: r.Estado || 'DISPONIBLE',
              mayor: Number(r.Costo_Mayor || 0),
              pvp: Number(r.PVP || 0),
              stockByWarehouse: stockMap,
              image: r.Imagen || 'images/placeholder.svg'
            });
            state.products.push(np);
            created++;
          }
        });

        sortProductsInPlace();
        saveProductsLocal();
        renderAdminInventory();
        if (window.TempoSync && window.TempoSync.connected) {
          showToast(`Importado (${updated} act., ${created} nuevos). Sincronizando con la nube...`, 'info');
          window.TempoSync.pushAllProducts(state.products).then((res) => {
            if (res.ok) showToast(`☁️ Excel sincronizado en vivo para todos los dispositivos (${res.uploaded} SKUs)`, 'success');
            else showToast(`Importado local, pero falló envío a nube: ${res.error}`, 'warning');
          });
        } else {
          showToast(`Importado solo en este navegador (${updated} act., ${created} nuevos). Conecta Supabase en ☁️ Nube en Línea para verlo en tu teléfono.`, 'warning');
        }
      } catch (err) {
        console.error(err);
        showToast('No se pudo leer el archivo Excel/CSV.', 'error');
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  window.exportJsonBackup = function () {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'Tempo Inventario',
      settings: state.settings,
      products: state.products,
      movements: state.movements
    };
    downloadTextFile(JSON.stringify(payload, null, 2), `tempo-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
    showToast('Respaldo JSON descargado', 'success');
  };

  window.handleImportJson = function (e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (Array.isArray(data.products)) {
          state.products = data.products.map(normalizeProduct);
          mergeOfficialCatalogUpdates();
          sortProductsInPlace();
          saveProductsLocal();
        }
        if (data.settings) {
          state.settings = { ...CFG.DEFAULT_SETTINGS, ...data.settings };
          saveSettingsLocal();
          applyBranding();
        }
        if (Array.isArray(data.movements)) {
          state.movements = data.movements;
          saveMovementsLocal();
        }
        renderAdminInventory();
        if (window.TempoSync && window.TempoSync.connected) {
          showToast(`Respaldo cargado (${state.products.length} productos). Subiendo a la nube...`, 'info');
          Promise.all([
            window.TempoSync.saveSettings(state.settings),
            window.TempoSync.pushAllProducts(state.products)
          ]).then(([, prodRes]) => {
            if (prodRes && prodRes.ok) {
              showToast(`☁️ Respaldo sincronizado en vivo (${prodRes.uploaded} SKUs). Ya se actualiza en tu teléfono y clientes.`, 'success');
            } else {
              showToast(`Respaldo local listo, pero error subiendo a la nube: ${prodRes?.error || 'desconocido'}`, 'warning');
            }
          });
        } else {
          showToast(`Respaldo cargado solo en este navegador (${state.products.length} SKUs). Para verlo en tu teléfono, conecta Supabase en ☁️ Nube en Línea.`, 'warning');
        }
      } catch {
        showToast('Archivo JSON inválido.', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  function downloadTextFile(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ==========================================================================
  // PAGINATION COMPONENT
  // ==========================================================================
  function renderPagination(containerId, current, total, onPage) {
    const el = document.getElementById(containerId);
    if (!el) return;
    if (total <= 1) {
      el.innerHTML = '';
      return;
    }

    const pages = [];
    for (let i = 1; i <= total; i++) {
      if (i === 1 || i === total || Math.abs(i - current) <= 1) {
        pages.push(i);
      } else if (pages[pages.length - 1] !== '...') {
        pages.push('...');
      }
    }

    el.innerHTML = '';
    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'btn btn-outline btn-sm';
    prevBtn.textContent = '← Anterior';
    prevBtn.disabled = current <= 1;
    prevBtn.onclick = () => onPage(current - 1);
    el.appendChild(prevBtn);

    pages.forEach((p) => {
      if (p === '...') {
        const sp = document.createElement('span');
        sp.textContent = '…';
        sp.style.padding = '0 6px';
        sp.style.color = 'var(--text-muted)';
        el.appendChild(sp);
      } else {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn btn-sm ${p === current ? 'btn-primary' : 'btn-outline'}`;
        b.textContent = p;
        b.onclick = () => onPage(p);
        el.appendChild(b);
      }
    });

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'btn btn-outline btn-sm';
    nextBtn.textContent = 'Siguiente →';
    nextBtn.disabled = current >= total;
    nextBtn.onclick = () => onPage(current + 1);
    el.appendChild(nextBtn);
  }

  // ==========================================================================
  // BOOTSTRAP
  // ==========================================================================
  document.addEventListener('DOMContentLoaded', () => {
    loadLocalData();
    parseUrlParams();
    applyBranding();
    updateCartBadge();
    setMode(state.mode);
    initCloudSync();

    // Close modals on Escape key
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeProductDetailModal();
        closeProductEditor();
        closeQuickAdjustModal();
        closeShareModal();
        closeCartDrawer();
      }
    });
  });
})();
