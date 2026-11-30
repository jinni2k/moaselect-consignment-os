import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_MARGIN_POLICY,
  type AdminAccountRecord,
  type AutopilotEventRecord,
  type ClaimRecord,
  type CsTicketRecord,
  type LedgerEntryRecord,
  type MarginPolicy,
  type OrderItem,
  type OrderRecord,
  type PlatformIntegrationConfig,
  type SelectionEvaluation,
  type StoreProduct,
  type SupplierItemRaw,
} from '../../../shared/src/index.js';

export interface StoredSecrets {
  domeggookApiKey: string;
  domeggookUserPw: string;
  ownerclanApiToken: string;
  onchannelApiKey: string;
  dometopiaApiKey: string;
  zentradeApiKey: string;
  coupangAccessKey: string;
  coupangSecretKey: string;
  naverClientId: string;
  naverClientSecret: string;
  elevenStApiKey: string;
  esmApiKey: string;
  esmSecretKey: string;
  kakaoApiKey: string;
  lotteOnApiKey: string;
}

export interface SourcingAuditRow {
  id: string;
  supplierItemNo: string;
  title: string;
  categoryName: string;
  supplyPriceKrw: number;
  recommendedSellingPriceKrw: number;
  netProfitKrw: number;
  netMarginRate: number;
  totalScore: number;
  verdict: 'PUBLISHED' | 'REVIEW_QUEUE' | 'REJECTED';
  summaryReason: string;
  evaluation: SelectionEvaluation;
  rawItem: SupplierItemRaw;
  evaluatedAt: string;
}

export class ConsignmentDatabase {
  public readonly db: DatabaseSync;

  constructor(dbFilePath: string) {
    if (dbFilePath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
    }
    this.db = new DatabaseSync(dbFilePath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
    this.ensureDefaultSettings();
  }

  public close(): void {
    this.db.close();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS kv_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,
        catalog_code TEXT UNIQUE NOT NULL,
        supplier_item_no TEXT UNIQUE NOT NULL,
        status TEXT NOT NULL,
        category_name TEXT NOT NULL,
        selling_price_krw INTEGER NOT NULL,
        net_margin_rate REAL NOT NULL,
        selection_score INTEGER NOT NULL,
        data_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sourcing_audits (
        id TEXT PRIMARY KEY,
        supplier_item_no TEXT NOT NULL,
        verdict TEXT NOT NULL,
        total_score INTEGER NOT NULL,
        data_json TEXT NOT NULL,
        evaluated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        order_number TEXT UNIQUE NOT NULL,
        idempotency_key TEXT UNIQUE NOT NULL,
        status TEXT NOT NULL,
        customer_phone TEXT NOT NULL,
        supplier_order_no TEXT,
        data_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS order_items (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        data_json TEXT NOT NULL,
        FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS claims (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        order_number TEXT NOT NULL,
        status TEXT NOT NULL,
        data_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cs_tickets (
        id TEXT PRIMARY KEY,
        order_number TEXT,
        status TEXT NOT NULL,
        data_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ledger_entries (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        order_number TEXT NOT NULL,
        entry_type TEXT NOT NULL,
        data_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS autopilot_events (
        id TEXT PRIMARY KEY,
        procedure_code TEXT NOT NULL,
        severity TEXT NOT NULL,
        data_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);
      CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
      CREATE INDEX IF NOT EXISTS idx_claims_order ON claims(order_number);
      CREATE INDEX IF NOT EXISTS idx_events_created ON autopilot_events(created_at DESC);
    `);
  }

  private ensureDefaultSettings(): void {
    const now = new Date().toISOString();
    if (!this.getKv<MarginPolicy>('margin_policy')) {
      this.setKv('margin_policy', DEFAULT_MARGIN_POLICY, now);
    }
    if (!this.getKv<PlatformIntegrationConfig>('integration_config')) {
      const isLiveMode = process.env.DOMEGGOOK_MODE === 'LIVE';
      const defaultTickMs = isLiveMode ? 1800000 : 30000;
      const initialConfig: PlatformIntegrationConfig = {
        mode: isLiveMode ? 'LIVE' : 'SANDBOX',
        endpoint: process.env.DOMEGGOOK_API_ENDPOINT || 'https://www.domeggook.com/ssl/api/',
        market: process.env.DOMEGGOOK_MARKET === 'dome' ? 'dome' : 'supply',
        apiKeyConfigured: Boolean(process.env.DOMEGGOOK_API_KEY),
        userId: process.env.DOMEGGOOK_USER_ID || '',
        hasPassword: Boolean(process.env.DOMEGGOOK_USER_PW),
        domeggookPrivateApiApproved: false,
        emoneyBalanceKrw: isLiveMode ? 0 : 1200000,
        ownerclanEnabled: Boolean(process.env.OWNERCLAN_API_TOKEN),
        ownerclanUserId: process.env.OWNERCLAN_USER_ID || '',
        ownerclanTokenConfigured: Boolean(process.env.OWNERCLAN_API_TOKEN),
        onchannelEnabled: Boolean(process.env.ONCHANNEL_API_KEY),
        onchannelUserId: process.env.ONCHANNEL_USER_ID || '',
        onchannelApiKeyConfigured: Boolean(process.env.ONCHANNEL_API_KEY),
        dometopiaEnabled: Boolean(process.env.DOMETOPIA_API_KEY),
        dometopiaUserId: process.env.DOMETOPIA_USER_ID || '',
        dometopiaApiKeyConfigured: Boolean(process.env.DOMETOPIA_API_KEY),
        zentradeEnabled: Boolean(process.env.ZENTRADE_API_KEY),
        zentradeUserId: process.env.ZENTRADE_USER_ID || '',
        zentradeApiKeyConfigured: Boolean(process.env.ZENTRADE_API_KEY),
        coupangWingEnabled: true,
        coupangVendorId: process.env.COUPANG_VENDOR_ID || (isLiveMode ? '' : 'A00881234'),
        coupangAccessKeyConfigured: Boolean(process.env.COUPANG_ACCESS_KEY),
        coupangOutboundCode: process.env.COUPANG_OUTBOUND_CODE || (isLiveMode ? '' : 'OUT-KR-SEOUL-01'),
        coupangReturnCenterCode: process.env.COUPANG_RETURN_CENTER_CODE || (isLiveMode ? '' : 'RET-KR-SEOUL-01'),
        naverSmartStoreEnabled: true,
        naverClientIdConfigured: Boolean(process.env.NAVER_CLIENT_ID),
        elevenStEnabled: Boolean(process.env.ELEVEN_ST_API_KEY),
        elevenStApiKeyConfigured: Boolean(process.env.ELEVEN_ST_API_KEY),
        gmarketAuctionEnabled: Boolean(process.env.ESM_API_KEY && process.env.ESM_SECRET_KEY),
        esmMasterId: process.env.ESM_MASTER_ID || '',
        esmApiKeyConfigured: Boolean(process.env.ESM_API_KEY && process.env.ESM_SECRET_KEY),
        kakaoTalkStoreEnabled: Boolean(process.env.KAKAO_STORE_API_KEY),
        kakaoSellerId: process.env.KAKAO_SELLER_ID || '',
        kakaoApiKeyConfigured: Boolean(process.env.KAKAO_STORE_API_KEY),
        lotteOnEnabled: Boolean(process.env.LOTTE_ON_API_KEY),
        lotteOnSellerId: process.env.LOTTE_ON_SELLER_ID || '',
        lotteOnApiKeyConfigured: Boolean(process.env.LOTTE_ON_API_KEY),
        autopilotEnabled: process.env.AUTOPILOT_ENABLED !== 'false',
        autopilotIntervalSec: Math.max(10, Math.round(Number(process.env.AUTOPILOT_TICK_MS || defaultTickMs) / 1000)),
        lastHealthCheckAt: now,
        lastHealthStatus: 'OK',
      };
      this.setKv('integration_config', initialConfig, now);
    }
    if (!this.getKv<StoredSecrets>('integration_secrets')) {
      this.setKv<StoredSecrets>(
        'integration_secrets',
        {
          domeggookApiKey: process.env.DOMEGGOOK_API_KEY || '',
          domeggookUserPw: process.env.DOMEGGOOK_USER_PW || '',
          ownerclanApiToken: process.env.OWNERCLAN_API_TOKEN || '',
          onchannelApiKey: process.env.ONCHANNEL_API_KEY || '',
          dometopiaApiKey: process.env.DOMETOPIA_API_KEY || '',
          zentradeApiKey: process.env.ZENTRADE_API_KEY || '',
          coupangAccessKey: process.env.COUPANG_ACCESS_KEY || '',
          coupangSecretKey: process.env.COUPANG_SECRET_KEY || '',
          naverClientId: process.env.NAVER_CLIENT_ID || '',
          naverClientSecret: process.env.NAVER_CLIENT_SECRET || '',
          elevenStApiKey: process.env.ELEVEN_ST_API_KEY || '',
          esmApiKey: process.env.ESM_API_KEY || '',
          esmSecretKey: process.env.ESM_SECRET_KEY || '',
          kakaoApiKey: process.env.KAKAO_STORE_API_KEY || '',
          lotteOnApiKey: process.env.LOTTE_ON_API_KEY || '',
        },
        now,
      );
    }

    // Sync newly supplied .env secrets into existing DB without clobbering manual overrides
    const existingCfg = this.getIntegrationConfig();
    const existingSecrets = this.getSecrets();
    if (existingCfg && existingSecrets) {
      let changed = false;
      if (process.env.DOMEGGOOK_API_KEY && !existingSecrets.domeggookApiKey) {
        existingSecrets.domeggookApiKey = process.env.DOMEGGOOK_API_KEY.trim();
        existingCfg.apiKeyConfigured = true;
        if (process.env.DOMEGGOOK_MODE === 'LIVE') existingCfg.mode = 'LIVE';
        changed = true;
      }
      if (process.env.DOMEGGOOK_USER_ID && !existingCfg.userId) {
        existingCfg.userId = process.env.DOMEGGOOK_USER_ID.trim();
        changed = true;
      }
      if (process.env.DOMEGGOOK_USER_PW && !existingSecrets.domeggookUserPw) {
        existingSecrets.domeggookUserPw = process.env.DOMEGGOOK_USER_PW.trim();
        existingCfg.hasPassword = true;
        changed = true;
      }
      if (process.env.OWNERCLAN_API_TOKEN && !existingSecrets.ownerclanApiToken) {
        existingSecrets.ownerclanApiToken = process.env.OWNERCLAN_API_TOKEN.trim();
        existingCfg.ownerclanTokenConfigured = true;
        existingCfg.ownerclanEnabled = true;
        changed = true;
      }
      if (process.env.ONCHANNEL_API_KEY && !existingSecrets.onchannelApiKey) {
        existingSecrets.onchannelApiKey = process.env.ONCHANNEL_API_KEY.trim();
        existingCfg.onchannelApiKeyConfigured = true;
        existingCfg.onchannelEnabled = true;
        changed = true;
      }
      if (process.env.DOMETOPIA_API_KEY && !existingSecrets.dometopiaApiKey) {
        existingSecrets.dometopiaApiKey = process.env.DOMETOPIA_API_KEY.trim();
        existingCfg.dometopiaApiKeyConfigured = true;
        existingCfg.dometopiaEnabled = true;
        changed = true;
      }
      if (process.env.ZENTRADE_API_KEY && !existingSecrets.zentradeApiKey) {
        existingSecrets.zentradeApiKey = process.env.ZENTRADE_API_KEY.trim();
        existingCfg.zentradeApiKeyConfigured = true;
        existingCfg.zentradeEnabled = true;
        changed = true;
      }
      if (process.env.COUPANG_VENDOR_ID && (!existingCfg.coupangVendorId || existingCfg.coupangVendorId === 'A00881234')) {
        existingCfg.coupangVendorId = process.env.COUPANG_VENDOR_ID.trim();
        changed = true;
      }
      if (process.env.COUPANG_OUTBOUND_CODE && (!existingCfg.coupangOutboundCode || existingCfg.coupangOutboundCode === 'OUT-KR-SEOUL-01')) {
        existingCfg.coupangOutboundCode = process.env.COUPANG_OUTBOUND_CODE.trim();
        changed = true;
      }
      if (process.env.COUPANG_RETURN_CENTER_CODE && (!existingCfg.coupangReturnCenterCode || existingCfg.coupangReturnCenterCode === 'RET-KR-SEOUL-01')) {
        existingCfg.coupangReturnCenterCode = process.env.COUPANG_RETURN_CENTER_CODE.trim();
        changed = true;
      }
      if (process.env.COUPANG_ACCESS_KEY && !existingSecrets.coupangAccessKey) {
        existingSecrets.coupangAccessKey = process.env.COUPANG_ACCESS_KEY.trim();
        existingCfg.coupangAccessKeyConfigured = true;
        changed = true;
      }
      if (process.env.COUPANG_SECRET_KEY && !existingSecrets.coupangSecretKey) {
        existingSecrets.coupangSecretKey = process.env.COUPANG_SECRET_KEY.trim();
        changed = true;
      }
      if (process.env.NAVER_CLIENT_ID && !existingSecrets.naverClientId) {
        existingSecrets.naverClientId = process.env.NAVER_CLIENT_ID.trim();
        existingCfg.naverClientIdConfigured = true;
        changed = true;
      }
      if (process.env.NAVER_CLIENT_SECRET && !existingSecrets.naverClientSecret) {
        existingSecrets.naverClientSecret = process.env.NAVER_CLIENT_SECRET.trim();
        changed = true;
      }
      if (process.env.ELEVEN_ST_API_KEY && !existingSecrets.elevenStApiKey) {
        existingSecrets.elevenStApiKey = process.env.ELEVEN_ST_API_KEY.trim();
        existingCfg.elevenStApiKeyConfigured = true;
        existingCfg.elevenStEnabled = true;
        changed = true;
      }
      if (process.env.ESM_API_KEY && !existingSecrets.esmApiKey) {
        existingSecrets.esmApiKey = process.env.ESM_API_KEY.trim();
        changed = true;
      }
      if (process.env.ESM_SECRET_KEY && !existingSecrets.esmSecretKey) {
        existingSecrets.esmSecretKey = process.env.ESM_SECRET_KEY.trim();
        changed = true;
      }
      if (existingSecrets.esmApiKey && existingSecrets.esmSecretKey && !existingCfg.esmApiKeyConfigured) {
        existingCfg.esmApiKeyConfigured = true;
        changed = true;
      }
      if (process.env.KAKAO_STORE_API_KEY && !existingSecrets.kakaoApiKey) {
        existingSecrets.kakaoApiKey = process.env.KAKAO_STORE_API_KEY.trim();
        existingCfg.kakaoApiKeyConfigured = true;
        existingCfg.kakaoTalkStoreEnabled = true;
        changed = true;
      }
      if (process.env.LOTTE_ON_API_KEY && !existingSecrets.lotteOnApiKey) {
        existingSecrets.lotteOnApiKey = process.env.LOTTE_ON_API_KEY.trim();
        existingCfg.lotteOnApiKeyConfigured = true;
        existingCfg.lotteOnEnabled = true;
        changed = true;
      }
      if (changed) {
        this.setKv('integration_secrets', existingSecrets, now);
        this.setKv('integration_config', existingCfg, now);
      }
    }
  }

  public getKv<T>(key: string): T | null {
    const row = this.db
      .prepare('SELECT value_json FROM kv_settings WHERE key = ?')
      .get(key) as { value_json?: string } | undefined;
    if (!row?.value_json) {
      return null;
    }
    return JSON.parse(row.value_json) as T;
  }

  public setKv<T>(key: string, value: T, now = new Date().toISOString()): void {
    this.db
      .prepare(
        `INSERT INTO kv_settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .run(key, JSON.stringify(value), now);
  }

  public getMarginPolicy(): MarginPolicy {
    return this.getKv<MarginPolicy>('margin_policy') ?? DEFAULT_MARGIN_POLICY;
  }

  public saveMarginPolicy(policy: MarginPolicy): MarginPolicy {
    this.setKv('margin_policy', policy);
    return policy;
  }

  public getIntegrationConfig(): PlatformIntegrationConfig {
    const raw = this.getKv<PlatformIntegrationConfig>('integration_config')!;
    return {
      ...raw,
      domeggookPrivateApiApproved: Boolean(raw.domeggookPrivateApiApproved),
      ownerclanEnabled: Boolean(raw.ownerclanEnabled),
      ownerclanUserId: raw.ownerclanUserId ?? '',
      ownerclanTokenConfigured: Boolean(raw.ownerclanTokenConfigured),
      onchannelEnabled: Boolean(raw.onchannelEnabled),
      onchannelUserId: raw.onchannelUserId ?? '',
      onchannelApiKeyConfigured: Boolean(raw.onchannelApiKeyConfigured),
      dometopiaEnabled: Boolean(raw.dometopiaEnabled),
      dometopiaUserId: raw.dometopiaUserId ?? '',
      dometopiaApiKeyConfigured: Boolean(raw.dometopiaApiKeyConfigured),
      zentradeEnabled: Boolean(raw.zentradeEnabled),
      zentradeUserId: raw.zentradeUserId ?? '',
      zentradeApiKeyConfigured: Boolean(raw.zentradeApiKeyConfigured),
      elevenStEnabled: Boolean(raw.elevenStEnabled),
      elevenStApiKeyConfigured: Boolean(raw.elevenStApiKeyConfigured),
      gmarketAuctionEnabled: Boolean(raw.gmarketAuctionEnabled),
      esmMasterId: raw.esmMasterId ?? '',
      esmApiKeyConfigured: Boolean(raw.esmApiKeyConfigured),
      kakaoTalkStoreEnabled: Boolean(raw.kakaoTalkStoreEnabled),
      kakaoSellerId: raw.kakaoSellerId ?? '',
      kakaoApiKeyConfigured: Boolean(raw.kakaoApiKeyConfigured),
      lotteOnEnabled: Boolean(raw.lotteOnEnabled),
      lotteOnSellerId: raw.lotteOnSellerId ?? '',
      lotteOnApiKeyConfigured: Boolean(raw.lotteOnApiKeyConfigured),
    };
  }

  public saveIntegrationConfig(config: PlatformIntegrationConfig): PlatformIntegrationConfig {
    this.setKv('integration_config', config);
    return config;
  }

  public getSecrets(): StoredSecrets {
    const raw = this.getKv<Partial<StoredSecrets>>('integration_secrets') ?? {};
    return {
      domeggookApiKey: raw.domeggookApiKey ?? '',
      domeggookUserPw: raw.domeggookUserPw ?? '',
      ownerclanApiToken: raw.ownerclanApiToken ?? '',
      onchannelApiKey: raw.onchannelApiKey ?? '',
      dometopiaApiKey: raw.dometopiaApiKey ?? '',
      zentradeApiKey: raw.zentradeApiKey ?? '',
      coupangAccessKey: raw.coupangAccessKey ?? '',
      coupangSecretKey: raw.coupangSecretKey ?? '',
      naverClientId: raw.naverClientId ?? '',
      naverClientSecret: raw.naverClientSecret ?? '',
      elevenStApiKey: raw.elevenStApiKey ?? '',
      esmApiKey: raw.esmApiKey ?? '',
      esmSecretKey: raw.esmSecretKey ?? '',
      kakaoApiKey: raw.kakaoApiKey ?? '',
      lotteOnApiKey: raw.lotteOnApiKey ?? '',
    };
  }

  public saveSecrets(secrets: StoredSecrets): void {
    this.setKv('integration_secrets', secrets);
  }

  public getAdminAccount(): AdminAccountRecord | null {
    return this.getKv<AdminAccountRecord>('admin_account');
  }

  public saveAdminAccount(account: AdminAccountRecord): AdminAccountRecord {
    this.setKv('admin_account', account);
    return account;
  }

  public nextCatalogCode(): string {
    const rows = this.db.prepare('SELECT catalog_code FROM products').all() as Array<{ catalog_code?: string }>;
    let maxNum = 0;
    for (const row of rows) {
      const match = String(row.catalog_code ?? '').match(/(\d+)/);
      if (match) {
        const num = Number(match[1]);
        if (Number.isFinite(num) && num > maxNum) {
          maxNum = num;
        }
      }
    }
    return `NO. ${String(maxNum + 1).padStart(3, '0')}`;
  }

  public upsertProduct(product: StoreProduct): StoreProduct {
    this.db
      .prepare(
        `INSERT INTO products (id, catalog_code, supplier_item_no, status, category_name, selling_price_krw, net_margin_rate, selection_score, data_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(supplier_item_no) DO UPDATE SET
           status = excluded.status,
           category_name = excluded.category_name,
           selling_price_krw = excluded.selling_price_krw,
           net_margin_rate = excluded.net_margin_rate,
           selection_score = excluded.selection_score,
           data_json = excluded.data_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        product.id,
        product.catalogCode,
        product.supplierItemNo,
        product.status,
        product.categoryName,
        product.sellingPriceKrw,
        product.netMarginRate,
        product.selectionScore,
        JSON.stringify(product),
        product.createdAt,
        product.updatedAt,
      );
    return product;
  }

  public listProducts(filters?: { status?: string; category?: string; search?: string }): StoreProduct[] {
    const rows = this.db
      .prepare('SELECT data_json FROM products ORDER BY selection_score DESC, created_at DESC')
      .all() as { data_json: string }[];
    let products = rows.map((r) => JSON.parse(r.data_json) as StoreProduct);

    if (filters?.status && filters.status !== 'ALL') {
      products = products.filter((p) => p.status === filters.status);
    }
    if (filters?.category && filters.category !== 'ALL') {
      products = products.filter((p) => p.categoryName === filters.category);
    }
    if (filters?.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      products = products.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.catalogCode.toLowerCase().includes(q) ||
          p.supplierItemNo.toLowerCase().includes(q) ||
          p.categoryName.toLowerCase().includes(q) ||
          p.keywords.some((k) => k.toLowerCase().includes(q)),
      );
    }
    return products;
  }

  public getProductById(idOrItemNo: string): StoreProduct | null {
    const row = this.db
      .prepare('SELECT data_json FROM products WHERE id = ? OR supplier_item_no = ? OR catalog_code = ?')
      .get(idOrItemNo, idOrItemNo, idOrItemNo) as { data_json?: string } | undefined;
    return row?.data_json ? (JSON.parse(row.data_json) as StoreProduct) : null;
  }

  public insertSourcingAudit(audit: SourcingAuditRow): void {
    this.db
      .prepare(
        `INSERT INTO sourcing_audits (id, supplier_item_no, verdict, total_score, data_json, evaluated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        audit.id,
        audit.supplierItemNo,
        audit.verdict,
        audit.totalScore,
        JSON.stringify(audit),
        audit.evaluatedAt,
      );
  }

  public listSourcingAudits(limit = 60): SourcingAuditRow[] {
    const rows = this.db
      .prepare('SELECT data_json FROM sourcing_audits ORDER BY evaluated_at DESC LIMIT ?')
      .all(limit) as { data_json: string }[];
    return rows.map((r) => JSON.parse(r.data_json) as SourcingAuditRow);
  }

  public saveOrder(order: OrderRecord): OrderRecord {
    const existing = this.db
      .prepare('SELECT id FROM orders WHERE id = ?')
      .get(order.id) as { id?: string } | undefined;

    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO orders (id, order_number, idempotency_key, status, customer_phone, supplier_order_no, data_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          order.id,
          order.orderNumber,
          order.idempotencyKey,
          order.status,
          order.customerPhone,
          order.supplierOrderNo,
          JSON.stringify(order),
          order.createdAt,
          order.updatedAt,
        );

      const insertItem = this.db.prepare(
        'INSERT INTO order_items (id, order_id, product_id, data_json) VALUES (?, ?, ?, ?)',
      );
      for (const item of order.items) {
        insertItem.run(item.id, order.id, item.productId, JSON.stringify(item));
      }
    } else {
      this.db
        .prepare(
          `UPDATE orders SET status = ?, supplier_order_no = ?, data_json = ?, updated_at = ? WHERE id = ?`,
        )
        .run(
          order.status,
          order.supplierOrderNo,
          JSON.stringify(order),
          order.updatedAt,
          order.id,
        );
    }

    return order;
  }

  public getOrderById(id: string): OrderRecord | null {
    const row = this.db
      .prepare('SELECT data_json FROM orders WHERE id = ?')
      .get(id) as { data_json?: string } | undefined;
    return row?.data_json ? (JSON.parse(row.data_json) as OrderRecord) : null;
  }

  public getOrderByNumber(orderNumber: string): OrderRecord | null {
    const row = this.db
      .prepare('SELECT data_json FROM orders WHERE order_number = ?')
      .get(orderNumber) as { data_json?: string } | undefined;
    return row?.data_json ? (JSON.parse(row.data_json) as OrderRecord) : null;
  }

  public getOrderByIdempotencyKey(key: string): OrderRecord | null {
    const row = this.db
      .prepare('SELECT data_json FROM orders WHERE idempotency_key = ?')
      .get(key) as { data_json?: string } | undefined;
    return row?.data_json ? (JSON.parse(row.data_json) as OrderRecord) : null;
  }

  public listOrders(filters?: { status?: string; phone?: string }): OrderRecord[] {
    const rows = this.db
      .prepare('SELECT data_json FROM orders ORDER BY created_at DESC')
      .all() as { data_json: string }[];
    let orders = rows.map((r) => JSON.parse(r.data_json) as OrderRecord);
    if (filters?.status && filters.status !== 'ALL') {
      orders = orders.filter((o) => o.status === filters.status);
    }
    if (filters?.phone?.trim()) {
      const normalized = filters.phone.replace(/\D/g, '');
      orders = orders.filter((o) => o.customerPhone.replace(/\D/g, '') === normalized);
    }
    return orders;
  }

  public saveClaim(claim: ClaimRecord): ClaimRecord {
    this.db
      .prepare(
        `INSERT INTO claims (id, order_id, order_number, status, data_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET status = excluded.status, data_json = excluded.data_json, updated_at = excluded.updated_at`,
      )
      .run(
        claim.id,
        claim.orderId,
        claim.orderNumber,
        claim.status,
        JSON.stringify(claim),
        claim.createdAt,
        claim.updatedAt,
      );
    return claim;
  }

  public listClaims(): ClaimRecord[] {
    const rows = this.db
      .prepare('SELECT data_json FROM claims ORDER BY created_at DESC')
      .all() as { data_json: string }[];
    return rows.map((r) => JSON.parse(r.data_json) as ClaimRecord);
  }

  public saveCsTicket(ticket: CsTicketRecord): CsTicketRecord {
    this.db
      .prepare(
        `INSERT INTO cs_tickets (id, order_number, status, data_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET status = excluded.status, data_json = excluded.data_json, updated_at = excluded.updated_at`,
      )
      .run(
        ticket.id,
        ticket.orderNumber,
        ticket.status,
        JSON.stringify(ticket),
        ticket.createdAt,
        ticket.updatedAt,
      );
    return ticket;
  }

  public listCsTickets(): CsTicketRecord[] {
    const rows = this.db
      .prepare('SELECT data_json FROM cs_tickets ORDER BY created_at DESC')
      .all() as { data_json: string }[];
    return rows.map((r) => JSON.parse(r.data_json) as CsTicketRecord);
  }

  public insertLedgerEntry(entry: LedgerEntryRecord): LedgerEntryRecord {
    this.db
      .prepare(
        `INSERT INTO ledger_entries (id, order_id, order_number, entry_type, data_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.id,
        entry.orderId,
        entry.orderNumber,
        entry.entryType,
        JSON.stringify(entry),
        entry.createdAt,
      );
    return entry;
  }

  public markLedgerSettledForOrder(orderId: string): void {
    const rows = this.db
      .prepare('SELECT id, data_json FROM ledger_entries WHERE order_id = ?')
      .all(orderId) as { id: string; data_json: string }[];
    const update = this.db.prepare('UPDATE ledger_entries SET data_json = ? WHERE id = ?');
    for (const row of rows) {
      const parsed = JSON.parse(row.data_json) as LedgerEntryRecord;
      parsed.settled = true;
      update.run(JSON.stringify(parsed), row.id);
    }
  }

  public listLedgerEntries(limit = 200): LedgerEntryRecord[] {
    const rows = this.db
      .prepare('SELECT data_json FROM ledger_entries ORDER BY created_at DESC LIMIT ?')
      .all(limit) as { data_json: string }[];
    return rows.map((r) => JSON.parse(r.data_json) as LedgerEntryRecord);
  }

  public insertAutopilotEvent(event: AutopilotEventRecord): AutopilotEventRecord {
    this.db
      .prepare(
        `INSERT INTO autopilot_events (id, procedure_code, severity, data_json, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        event.id,
        event.procedureCode,
        event.severity,
        JSON.stringify(event),
        event.createdAt,
      );
    return event;
  }

  public listAutopilotEvents(limit = 100): AutopilotEventRecord[] {
    const rows = this.db
      .prepare('SELECT data_json FROM autopilot_events ORDER BY created_at DESC LIMIT ?')
      .all(limit) as { data_json: string }[];
    return rows.map((r) => JSON.parse(r.data_json) as AutopilotEventRecord);
  }

  public countOrderItemsForProduct(productId: string): number {
    const rows = this.db
      .prepare('SELECT data_json FROM order_items WHERE product_id = ?')
      .all(productId) as { data_json: string }[];
    return rows.reduce((sum, r) => sum + (JSON.parse(r.data_json) as OrderItem).quantity, 0);
  }
}
