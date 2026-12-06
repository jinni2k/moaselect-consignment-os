import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { getMediaMirrorDir } from './adapters/mediaMirror.js';
import {
  CHANNEL_FEE_PROFILES,
  CONSIGNMENT_EXCEPTION_PLAYBOOK,
  SELLER_MANUAL_RULES,
  WINNING_NICHE_PRESETS,
  buildMarketplaceBulkExportCsv,
  buildPublicChannelBadges,
  calculateMarginBreakdown,
  channelSyncRequestSchema,
  compareMultiChannelMargins,
  createClaimSchema,
  createCsTicketSchema,
  createOrderSchema,
  emoneyTopupSchema,
  enrichChannelListingPlanTruth,
  hashAdminPassword,
  integrationConfigUpdateSchema,
  isExportableMarketplaceChannel,
  issueAdminSessionToken,
  marginPolicyPatchSchema,
  marginSimulateSchema,
  marketRadarAnalyzeSchema,
  marketRadarImportSchema,
  normalizeBuyerOriginCountry,
  orderSimulationSchema,
  productDetailRebuildSchema,
  sanitizeBuyerFacingText,
  sanitizeConfigForViewer,
  simulatorShockSchema,
  solveBestShippingAndPrice,
  sourcingCsvImportSchema,
  sourcingRunSchema,
  stripHtmlTags,
  validateAdminPassword,
  validateAdminUsername,
  verifyAdminPassword,
  verifyAdminSessionToken,
  type AdminAccountRecord,
  type AdminAuthStatus,
  type PlatformIntegrationConfig,
  type StoreProduct,
  type SupplierSource,
} from '../../shared/src/index.js';
import { MarketplaceChannelAdapter } from './adapters/channelAdapters.js';
import { DomeggookAdapter } from './adapters/domeggookAdapter.js';
import { ResilientAdapterRegistry } from './adapters/resilientAdapterRegistry.js';
import { ConsignmentDatabase } from './db/database.js';
import { AutopilotService } from './services/autopilotService.js';
import { renderProductSvg } from './services/productSvgGenerator.js';

export interface AppRuntime {
  app: express.Express;
  db: ConsignmentDatabase;
  domeggook: DomeggookAdapter;
  channels: MarketplaceChannelAdapter;
  registry: ResilientAdapterRegistry;
  autopilot: AutopilotService;
  adminApiKey: string;
}

function timingSafeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createApp(options?: {
  dbPath?: string;
  adminApiKey?: string;
  enableRateLimit?: boolean;
}): AppRuntime {
  const dbPath =
    options?.dbPath ??
    process.env.DATABASE_PATH ??
    path.resolve(process.cwd(), 'data', 'consignment.db');
  const adminApiKey =
    options?.adminApiKey ??
    process.env.ADMIN_API_KEY ??
    'moaselect-admin-2026-local-key';

  const db = new ConsignmentDatabase(dbPath);
  const domeggook = new DomeggookAdapter();
  const channels = new MarketplaceChannelAdapter();
  const registry = new ResilientAdapterRegistry(db);
  const autopilot = new AutopilotService(db, domeggook, channels);

  const allowedOrigins = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      frameguard: { action: 'deny' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: false,
    }),
  );
  app.use(compression());
  app.use(express.json({ limit: '1mb' }));

  if (options?.enableRateLimit !== false) {
    app.use(
      '/api/',
      rateLimit({
        windowMs: 60 * 1000,
        max: 300,
        standardHeaders: true,
        legacyHeaders: false,
      }),
    );
    app.use(
      '/api/admin/auth/login',
      rateLimit({
        windowMs: 5 * 60 * 1000,
        max: 25,
        standardHeaders: true,
        legacyHeaders: false,
      }),
    );
  }

  const extractBearerToken = (req: Request): string => {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      return authHeader.slice(7).trim();
    }
    if (typeof req.headers['x-admin-token'] === 'string' && req.headers['x-admin-token'].trim()) {
      return req.headers['x-admin-token'].trim();
    }
    if (typeof req.query.adminToken === 'string' && req.query.adminToken.trim()) {
      return req.query.adminToken.trim();
    }
    return '';
  };

  const resolveAdminAuth = async (req: Request): Promise<AdminAuthStatus> => {
    const account = db.getAdminAccount();
    const providedKey =
      (typeof req.headers['x-admin-key'] === 'string' ? req.headers['x-admin-key'] : '') ||
      (typeof req.query.adminKey === 'string' ? req.query.adminKey : '');

    if (providedKey && timingSafeCompare(providedKey, adminApiKey)) {
      return {
        accountExists: Boolean(account),
        username: account?.username ?? 'api-key',
        authenticated: true,
        authMethod: 'API_KEY',
        sessionExpiresAt: null,
      };
    }

    const token = extractBearerToken(req);
    if (token && account) {
      const verified = await verifyAdminSessionToken({ token, account, secret: adminApiKey });
      if (verified.valid) {
        return {
          accountExists: true,
          username: verified.username,
          authenticated: true,
          authMethod: 'SESSION',
          sessionExpiresAt: verified.expiresAt,
        };
      }
    }

    return {
      accountExists: Boolean(account),
      username: null,
      authenticated: false,
      authMethod: 'NONE',
      sessionExpiresAt: null,
    };
  };

  // Protects all write/mutation endpoints and customer PII/API-config endpoints
  const requireAdmin = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const auth = await resolveAdminAuth(req);
      if (!auth.authenticated) {
        res.status(401).json({
          error: 'UNAUTHORIZED_ADMIN',
          accountExists: auth.accountExists,
          message: auth.accountExists
            ? '어드민 계정 로그인이 필요합니다.'
            : '최초 어드민 계정을 생성한 뒤 수정·실행할 수 있습니다.',
        });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };

  const requireApiKeyOnly = (req: Request, res: Response, next: NextFunction): void => {
    const providedKey =
      typeof req.headers['x-admin-key'] === 'string' ? req.headers['x-admin-key'] : '';
    if (!providedKey || !timingSafeCompare(providedKey, adminApiKey)) {
      res.status(401).json({ error: 'UNAUTHORIZED_ADMIN', message: '서버 간 동기화 키가 필요합니다.' });
      return;
    }
    next();
  };

  // =========================================================================
  // HEALTH & STUDIO PRODUCT SVG ASSET ENDPOINT
  // =========================================================================
  app.get('/api/health', (_req, res) => {
    const cfg = db.getIntegrationConfig();
    res.json({
      status: 'ok',
      service: 'moaselect-autonomous-consignment',
      mode: cfg.mode,
      publishedProducts: db.listProducts({ status: 'PUBLISHED' }).length,
      timestamp: new Date().toISOString(),
    });
  });

  app.use(
    '/api/media',
    express.static(getMediaMirrorDir(), {
      maxAge: '365d',
      immutable: true,
      fallthrough: false,
    }),
  );

  app.get('/api/assets/product/:itemNo.svg', (req, res) => {
    const rawItemNo = String(req.params.itemNo ?? '').replace(/[^a-zA-Z0-9_-]/g, '');
    const product = db.getProductById(rawItemNo);
    const svg = renderProductSvg({
      itemNo: rawItemNo || '000000',
      title: product?.title ?? `위탁 큐레이션 상품 ${rawItemNo}`,
      categoryName: product?.categoryName ?? '주방·생활용품',
      catalogCode: product?.catalogCode ?? `ITEM ${rawItemNo.slice(-4)}`,
    });
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(svg);
  });

  // =========================================================================
  // PUBLIC CUSTOMER STOREFRONT API
  // =========================================================================
  const toPublicStoreProduct = (p: StoreProduct, cfg: PlatformIntegrationConfig) => ({
    id: p.id,
    catalogCode: p.catalogCode,
    supplierSource: p.supplierSource,
    supplierItemNo: p.supplierItemNo,
    title: p.title,
    categoryName: p.categoryName,
    sellingPriceKrw: p.sellingPriceKrw,
    marketReferencePriceKrw: p.marketReferencePriceKrw,
    customerShippingFeeKrw: p.customerShippingFeeKrw,
    returnShippingFeeKrw: p.returnShippingFeeKrw,
    remoteAreaShippingFeeKrw: p.remoteAreaShippingFeeKrw,
    stockQty: p.stockQty,
    originCountry: normalizeBuyerOriginCountry(p.originCountry),
    kcCertNumber: p.kcCertNumber,
    avgDispatchDays: p.avgDispatchDays,
    thumbnailUrl: p.thumbnailUrl,
    imageUrls: p.imageUrls,
    detailImageUrls: p.detailImageUrls ?? [],
    videoUrls: p.videoUrls ?? [],
    detailHtml: p.detailHtml ? sanitizeBuyerFacingText(p.detailHtml) : p.detailHtml,
    pageBlueprint: p.pageBlueprint,
    description: sanitizeBuyerFacingText(p.description),
    legalNotice: sanitizeBuyerFacingText(stripHtmlTags(p.legalNotice)),
    options: p.options.map((o) => ({
      optionCode: o.optionCode,
      optionName: sanitizeBuyerFacingText(o.optionName),
      sellingDeltaKrw: o.sellingDeltaKrw,
      stockQty: o.stockQty,
      active: o.active,
    })),
    keywords: p.keywords,
    salesCount: p.salesCount,
    channelBadges: buildPublicChannelBadges(p, cfg),
  });

  app.get('/api/store/products', (req, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const search = typeof req.query.q === 'string' ? req.query.q : undefined;
    const products = db.listProducts({ status: 'PUBLISHED', category, search });
    const policy = db.getMarginPolicy();
    const cfg = db.getIntegrationConfig();
    const categories = Array.from(
      new Set(db.listProducts({ status: 'PUBLISHED' }).map((p) => p.categoryName)),
    );

    res.json({
      products: products.map((p) => toPublicStoreProduct(p, cfg)),
      categories,
      shippingPolicy: {
        baseShippingFeeKrw: policy.customerShippingFeeKrw,
        freeShippingThresholdKrw: policy.freeShippingThresholdKrw,
        remoteAreaSurchargeKrw: policy.remoteAreaSurchargeKrw,
      },
    });
  });

  app.get('/api/store/products/:id', (req, res) => {
    const product = db.getProductById(String(req.params.id));
    if (!product || product.status !== 'PUBLISHED') {
      res.status(404).json({ error: 'NOT_FOUND', message: '상품을 찾을 수 없거나 판매 중지 상태입니다.' });
      return;
    }
    const cfg = db.getIntegrationConfig();
    res.json({
      product: toPublicStoreProduct(product, cfg),
    });
  });

  app.post('/api/store/orders', async (req, res, next) => {
    try {
      const parsed = createOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const result = await autopilot.createOrderAndAutoDispatch(parsed.data);
      res.status(201).json({
        order: result.order,
        phantomStockoutClaim: result.phantomStockoutClaim ?? null,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/store/orders/lookup', (req, res) => {
    const orderNumber = typeof req.query.orderNumber === 'string' ? req.query.orderNumber.trim() : '';
    const phone = typeof req.query.phone === 'string' ? req.query.phone.trim() : '';

    if (orderNumber) {
      const order = db.getOrderByNumber(orderNumber);
      if (!order) {
        res.status(404).json({ error: 'NOT_FOUND', message: '해당 주문번호를 찾을 수 없습니다.' });
        return;
      }
      if (phone && order.customerPhone.replace(/\D/g, '') !== phone.replace(/\D/g, '')) {
        res.status(403).json({ error: 'PHONE_MISMATCH', message: '주문자 연락처가 일치하지 않습니다.' });
        return;
      }
      const claims = db.listClaims().filter((c) => c.orderNumber === order.orderNumber);
      res.json({ orders: [order], claims });
      return;
    }

    if (phone) {
      const digits = phone.replace(/\D/g, '');
      if (digits.length < 8) {
        res.status(400).json({ error: 'INVALID_PHONE', message: '유효한 연락처(숫자 8자리 이상)를 입력하세요.' });
        return;
      }
      const orders = db.listOrders({ phone });
      const claims = db
        .listClaims()
        .filter((c) => orders.some((o) => o.orderNumber === c.orderNumber));
      res.json({ orders, claims });
      return;
    }

    res.status(400).json({ error: 'MISSING_QUERY', message: '주문번호 또는 연락처를 입력하세요.' });
  });

  app.post('/api/store/claims', async (req, res, next) => {
    try {
      const parsed = createClaimSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const claim = await autopilot.submitCustomerClaim(parsed.data);
      res.status(201).json({ claim });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/store/cs', async (req, res, next) => {
    try {
      const parsed = createCsTicketSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const ticket = await autopilot.submitCsTicket(parsed.data);
      res.status(201).json({ ticket });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // OPERATOR AUTONOMOUS CONTROL CENTER API (/api/admin/*)
  // Full private internal OS: all data & mutation endpoints require Admin Account or API key.
  // =========================================================================
  app.get('/api/admin/bootstrap-info', (_req, res) => {
    const account = db.getAdminAccount();
    res.json({
      requiresKey: false,
      accountExists: Boolean(account),
      username: null,
      defaultLocalHint:
        process.env.NODE_ENV === 'production'
          ? '본 사이트는 내부 전용 관제 OS입니다. 어드민 계정 로그인 후 전체 데이터를 조회·제어할 수 있습니다.'
          : '로컬 기본 키가 설정되어 있습니다.',
      localDemoKey: process.env.NODE_ENV === 'production' ? null : adminApiKey,
    });
  });

  app.get('/api/admin/auth/status', async (req, res, next) => {
    try {
      const auth = await resolveAdminAuth(req);
      res.json({ auth });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/auth/setup', async (req, res, next) => {
    try {
      if (db.getAdminAccount()) {
        res.status(409).json({
          error: 'ACCOUNT_ALREADY_EXISTS',
          message: '이미 어드민 계정이 생성되어 있습니다. 로그인 화면을 이용하세요.',
        });
        return;
      }
      const userCheck = validateAdminUsername(String(req.body?.username ?? ''));
      if (!userCheck.ok) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: userCheck.message });
        return;
      }
      const passCheck = validateAdminPassword(String(req.body?.password ?? ''));
      if (!passCheck.ok) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: passCheck.message });
        return;
      }
      const now = new Date().toISOString();
      const passwordHash = await hashAdminPassword(String(req.body?.password ?? ''));
      const account: AdminAccountRecord = {
        username: userCheck.normalized,
        passwordHash,
        createdAt: now,
        updatedAt: now,
      };
      db.saveAdminAccount(account);
      const { token, expiresAt } = await issueAdminSessionToken({
        username: account.username,
        passwordHash: account.passwordHash,
        secret: adminApiKey,
      });
      autopilot.emitEvent(
        'SYSTEM',
        'SUCCESS',
        `최초 어드민 계정 생성 완료 (${account.username})`,
        'PBKDF2-SHA256 해시로 운영자 계정을 등록하고 7일 서명 세션을 발급했습니다.',
      );
      res.status(201).json({
        token,
        expiresAt,
        auth: {
          accountExists: true,
          username: account.username,
          authenticated: true,
          authMethod: 'SESSION',
          sessionExpiresAt: expiresAt,
        } satisfies AdminAuthStatus,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/auth/login', async (req, res, next) => {
    try {
      const account = db.getAdminAccount();
      if (!account) {
        res.status(404).json({
          error: 'ACCOUNT_NOT_SETUP',
          message: '등록된 어드민 계정이 없습니다. 먼저 최초 어드민 계정을 생성하세요.',
        });
        return;
      }
      const username = String(req.body?.username ?? '').trim();
      const password = String(req.body?.password ?? '');
      const validUser = username === account.username;
      const validPass = await verifyAdminPassword(password, account.passwordHash);
      if (!validUser || !validPass) {
        res.status(401).json({
          error: 'INVALID_CREDENTIALS',
          message: '어드민 아이디 또는 비밀번호가 일치하지 않습니다.',
        });
        return;
      }
      const { token, expiresAt } = await issueAdminSessionToken({
        username: account.username,
        passwordHash: account.passwordHash,
        secret: adminApiKey,
      });
      res.json({
        token,
        expiresAt,
        auth: {
          accountExists: true,
          username: account.username,
          authenticated: true,
          authMethod: 'SESSION',
          sessionExpiresAt: expiresAt,
        } satisfies AdminAuthStatus,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/auth/logout', (_req, res) => {
    res.json({ ok: true });
  });

  app.put('/api/admin/auth/password', requireAdmin, async (req, res, next) => {
    try {
      const auth = await resolveAdminAuth(req);
      const account = db.getAdminAccount();
      if (!account) {
        res.status(404).json({ error: 'ACCOUNT_NOT_SETUP', message: '먼저 최초 어드민 계정을 생성하세요.' });
        return;
      }
      if (auth.authMethod === 'SESSION') {
        const currentPw = String(req.body?.currentPassword ?? '');
        const match = await verifyAdminPassword(currentPw, account.passwordHash);
        if (!match) {
          res.status(403).json({
            error: 'INVALID_CURRENT_PASSWORD',
            message: '현재 비밀번호가 일치하지 않습니다.',
          });
          return;
        }
      }
      const newPassword = String(req.body?.newPassword ?? '');
      const passCheck = validateAdminPassword(newPassword);
      if (!passCheck.ok) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: passCheck.message });
        return;
      }
      const nextAccount: AdminAccountRecord = {
        ...account,
        passwordHash: await hashAdminPassword(newPassword),
        updatedAt: new Date().toISOString(),
      };
      db.saveAdminAccount(nextAccount);
      const { token, expiresAt } = await issueAdminSessionToken({
        username: nextAccount.username,
        passwordHash: nextAccount.passwordHash,
        secret: adminApiKey,
      });
      autopilot.emitEvent(
        'SYSTEM',
        'INFO',
        `어드민 비밀번호 변경 완료 (${nextAccount.username})`,
        '이전 세션을 모두 무효화하고 새 서명 세션을 발급했습니다.',
      );
      res.json({
        token,
        expiresAt,
        auth: {
          accountExists: true,
          username: nextAccount.username,
          authenticated: true,
          authMethod: 'SESSION',
          sessionExpiresAt: expiresAt,
        } satisfies AdminAuthStatus,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/auth/account-hash', requireApiKeyOnly, (_req, res) => {
    res.json({ account: db.getAdminAccount() });
  });

  app.put('/api/admin/auth/mirror', requireApiKeyOnly, (req, res) => {
    const username = String(req.body?.username ?? '').trim();
    const passwordHash = String(req.body?.passwordHash ?? '').trim();
    if (!validateAdminUsername(username).ok || !passwordHash.startsWith('pbkdf2_sha256$')) {
      res.status(400).json({ error: 'INVALID_MIRROR_PAYLOAD', message: '유효하지 않은 계정 해시입니다.' });
      return;
    }
    const now = new Date().toISOString();
    const mirrored: AdminAccountRecord = {
      username,
      passwordHash,
      createdAt: String(req.body?.createdAt ?? now),
      updatedAt: String(req.body?.updatedAt ?? now),
    };
    db.saveAdminAccount(mirrored);
    res.json({ ok: true, username: mirrored.username });
  });

  app.get('/api/admin/dashboard', requireAdmin, async (req, res, next) => {
    try {
      const auth = await resolveAdminAuth(req);
      const analytics = autopilot.getDashboardAnalytics();
      const policy = db.getMarginPolicy();
      const rawConfig = db.getIntegrationConfig();
      const config = auth.authenticated ? rawConfig : sanitizeConfigForViewer(rawConfig);
      const recentEvents = db.listAutopilotEvents(30);
      res.json({
        ...analytics,
        policy,
        config,
        recentEvents,
        channelProfiles: CHANNEL_FEE_PROFILES,
        auth,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/products', requireAdmin, (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const search = typeof req.query.q === 'string' ? req.query.q : undefined;
    const cfg = db.getIntegrationConfig();
    res.json({
      products: db.listProducts({ status, category, search }).map((p) => ({
        ...p,
        channelPlans: p.channelPlans.map((cp) => enrichChannelListingPlanTruth(cp, cfg, p.status)),
      })),
    });
  });

  app.patch('/api/admin/products/:id/status', requireAdmin, (req, res) => {
    const product = db.getProductById(String(req.params.id));
    if (!product) {
      res.status(404).json({ error: 'NOT_FOUND', message: '상품을 찾을 수 없습니다.' });
      return;
    }
    const nextStatus = String(req.body?.status ?? '');
    if (
      !['PUBLISHED', 'REVIEW_QUEUE', 'PAUSED_MARGIN_BREACH', 'OUT_OF_STOCK', 'RETIRED'].includes(
        nextStatus,
      )
    ) {
      res.status(400).json({ error: 'INVALID_STATUS', message: '유효하지 않은 상태입니다.' });
      return;
    }
    product.status = nextStatus as typeof product.status;
    product.statusReason = String(req.body?.reason ?? '운영자 수동 상태 변경');
    product.updatedAt = new Date().toISOString();
    db.upsertProduct(product);
    res.json({ product });
  });

  app.patch('/api/admin/products/:id/market-price', requireAdmin, async (req, res, next) => {
    try {
      const marketReferencePriceKrw = Number(req.body?.marketReferencePriceKrw);
      if (!Number.isFinite(marketReferencePriceKrw) || marketReferencePriceKrw < 1000) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: '유효한 실시장가(1,000원 이상)를 입력하세요.',
        });
        return;
      }
      const result = await autopilot.applyVerifiedMarketPriceAndSync({
        productId: String(req.params.id),
        marketReferencePriceKrw,
        pushLiveChannels: Boolean(req.body?.pushLiveChannels),
        autoPauseIfBreached:
          typeof req.body?.autoPauseIfBreached === 'boolean'
            ? req.body.autoPauseIfBreached
            : true,
        reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/sourcing/audits', requireAdmin, (_req, res) => {
    res.json({
      audits: db.listSourcingAudits(80),
      suppliers: autopilot.getSupplierDirectory(),
      winningPresets: WINNING_NICHE_PRESETS,
    });
  });

  app.post('/api/admin/sourcing/run', requireAdmin, async (req, res, next) => {
    try {
      const parsed = sourcingRunSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const result = await autopilot.runAutoSourcing(parsed.data);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/sourcing/import-csv', requireAdmin, (req, res, next) => {
    try {
      const parsed = sourcingCsvImportSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const result = autopilot.importSupplierCatalogCsv(parsed.data);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/market-radar/presets', requireAdmin, (_req, res) => {
    res.json(autopilot.getMarketRadarPresets());
  });

  app.post('/api/admin/market-radar/analyze', requireAdmin, async (req, res, next) => {
    try {
      const parsed = marketRadarAnalyzeSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const result = await autopilot.analyzeMarketRadar(parsed.data);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/market-radar/import', requireAdmin, async (req, res, next) => {
    try {
      const parsed = marketRadarImportSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const result = await autopilot.importMarketRadarCandidate(parsed.data);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/margin/simulate', requireAdmin, (req, res) => {
    const parsed = marginSimulateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    const policy = db.getMarginPolicy();
    const d = parsed.data;
    const multiChannel = compareMultiChannelMargins({
      supplyPriceKrw: d.supplyPriceKrw,
      supplierShippingFeeKrw: d.supplierShippingFeeKrw,
      marketReferencePriceKrw: d.marketReferencePriceKrw,
      taxInvoiceAvailable: d.taxInvoiceAvailable,
      categoryName: d.categoryName,
      policy,
    });

    const selectedSolved = solveBestShippingAndPrice({
      supplyPriceKrw: d.supplyPriceKrw,
      supplierShippingFeeKrw: d.supplierShippingFeeKrw,
      marketReferencePriceKrw: d.marketReferencePriceKrw,
      taxInvoiceAvailable: d.taxInvoiceAvailable,
      categoryName: d.categoryName,
      salesChannel: d.salesChannel,
      policy,
      channelFeeRateOverride: d.channelFeeRateOverride,
    });

    const customBreakdown = d.sellingPriceKrw
      ? calculateMarginBreakdown({
          sellingPriceKrw: d.sellingPriceKrw,
          customerShippingFeeKrw:
            d.customerShippingFeeKrw ?? selectedSolved.customerShippingFeeKrw,
          supplyPriceKrw: d.supplyPriceKrw,
          supplierShippingFeeKrw: d.supplierShippingFeeKrw,
          marketReferencePriceKrw: d.marketReferencePriceKrw,
          taxInvoiceAvailable: d.taxInvoiceAvailable,
          categoryName: d.categoryName,
          salesChannel: d.salesChannel,
          channelFeeRateOverride: d.channelFeeRateOverride,
          policy,
        })
      : selectedSolved.margin;

    res.json({
      recommended: selectedSolved,
      evaluated: customBreakdown,
      multiChannel,
    });
  });

  app.get('/api/admin/policy', requireAdmin, (_req, res) => {
    res.json({ policy: db.getMarginPolicy() });
  });

  app.put('/api/admin/policy', requireAdmin, async (req, res, next) => {
    try {
      const parsed = marginPolicyPatchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const nextPolicy = { ...db.getMarginPolicy(), ...parsed.data };
      db.saveMarginPolicy(nextPolicy);
      const syncResult = await autopilot.runRealTimeInventoryAndMarginSync();
      autopilot.emitEvent(
        'P2_MARGIN_GUARD',
        'INFO',
        '마진 정책 업데이트 및 전 상품 재평가 완료',
        `목표 순마진 ${(nextPolicy.targetNetMarginRate * 100).toFixed(1)}%, 절대 하한 ${(nextPolicy.hardFloorMarginRate * 100).toFixed(1)}%, 과세유형 ${nextPolicy.taxRegime}. 재가격 ${syncResult.repricedCount}건, 마진차단 ${syncResult.pausedMarginCount}건.`,
      );
      res.json({ policy: nextPolicy, syncResult });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/orders', requireAdmin, (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    res.json({ orders: db.listOrders({ status }) });
  });

  app.post('/api/admin/orders/:id/dispatch', requireAdmin, async (req, res, next) => {
    try {
      const result = await autopilot.dispatchOrderToSupplier(String(req.params.id));
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/claims', requireAdmin, (_req, res) => {
    res.json({ claims: db.listClaims() });
  });

  app.get('/api/admin/cs', requireAdmin, (_req, res) => {
    res.json({ tickets: db.listCsTickets() });
  });

  app.patch('/api/admin/cs/:id', requireAdmin, (req, res) => {
    const tickets = db.listCsTickets();
    const target = tickets.find((t) => t.id === String(req.params.id));
    if (!target) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'CS 문의를 찾을 수 없습니다.' });
      return;
    }
    target.autoReply = String(req.body?.reply ?? target.autoReply ?? '');
    target.status = 'CLOSED';
    target.respondedAt = new Date().toISOString();
    target.updatedAt = target.respondedAt;
    db.saveCsTicket(target);
    res.json({ ticket: target });
  });

  app.get('/api/admin/ledger', requireAdmin, (_req, res) => {
    res.json({
      entries: db.listLedgerEntries(300),
      analytics: autopilot.getDashboardAnalytics().kpi,
    });
  });

  app.get('/api/admin/ledger/export.csv', requireAdmin, (_req, res) => {
    const csv = autopilot.exportVatLedgerCsv();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="moaselect-vat-ledger-${new Date().toISOString().slice(0, 10)}.csv"`,
    );
    res.send(csv);
  });

  // =========================================================================
  // EXECUTABLE SELLER MANUALS & CHANNEL COMPLIANCE CENTER
  // =========================================================================
  app.get('/api/admin/manuals', requireAdmin, (_req, res) => {
    const products = db.listProducts({ status: 'PUBLISHED' });
    const ruleStats = SELLER_MANUAL_RULES.map((rule) => {
      let checked = 0;
      let passed = 0;
      let failed = 0;
      for (const product of products) {
        for (const plan of product.channelPlans) {
          for (const check of plan.manualChecks) {
            if (check.ruleId === rule.ruleId) {
              checked += 1;
              if (check.passed) passed += 1;
              else failed += 1;
            }
          }
        }
      }
      return {
        ...rule,
        liveStats: {
          checked,
          passed,
          failed,
          complianceRate: checked > 0 ? Number((passed / checked).toFixed(4)) : 1,
        },
      };
    });

    res.json({
      rules: ruleStats,
      exceptions: CONSIGNMENT_EXCEPTION_PLAYBOOK,
      channelProfiles: CHANNEL_FEE_PROFILES,
      adaptation: registry.getState(),
      scorecard: autopilot.getDashboardAnalytics().scorecard,
    });
  });

  // EX-13: 0-second IP / Legal / Supplier Emergency Kill-Switch across all 7 channels
  app.post('/api/admin/exceptions/ip-killswitch', requireAdmin, (req, res) => {
    const keyword = String(req.body?.keyword ?? '').trim().toLowerCase();
    const supplierId = String(req.body?.supplierId ?? '').trim();
    if (!keyword && !supplierId) {
      res.status(400).json({ error: 'MISSING_FILTER', message: '차단할 키워드 또는 공급사 ID를 입력하세요.' });
      return;
    }

    const targets = db.listProducts().filter((p) => {
      if (p.status === 'RETIRED') return false;
      const hitKeyword =
        keyword &&
        (p.title.toLowerCase().includes(keyword) ||
          p.originalTitle.toLowerCase().includes(keyword) ||
          p.keywords.some((k) => k.toLowerCase().includes(keyword)));
      const hitSupplier = supplierId && p.supplierId === supplierId;
      return Boolean(hitKeyword || hitSupplier);
    });

    const now = new Date().toISOString();
    for (const prd of targets) {
      prd.status = 'RETIRED';
      prd.statusReason = `[EX-13 긴급 킬스위치] 지재권/법규 위험 차단 (${keyword || supplierId}) → 7대 채널 즉시 판매종료`;
      prd.channelPlans = prd.channelPlans.map((cp) => ({ ...cp, status: 'PAUSED' }));
      prd.updatedAt = now;
      db.upsertProduct(prd);
    }

    autopilot.emitEvent(
      'P10_CATALOG_PRUNE',
      'CRITICAL',
      `[EX-13 지재권·법규 긴급 킬스위치] ${targets.length}개 상품 7대 채널 일괄 내림`,
      `대상 조건("${keyword || supplierId}")에 해당하는 전 상품을 0초 만에 판매 종료 처리했습니다.`,
    );

    res.json({ retiredCount: targets.length, retiredIds: targets.map((t) => t.id) });
  });

  app.post('/api/admin/orders/poll-channels', requireAdmin, async (req, res, next) => {
    try {
      const hoursBackRaw = Number(req.body?.hoursBack ?? 24);
      const hoursBack = Number.isFinite(hoursBackRaw) ? Math.min(168, Math.max(1, hoursBackRaw)) : 24;
      const autoDispatch =
        typeof req.body?.autoDispatch === 'boolean' ? req.body.autoDispatch : undefined;
      const result = await autopilot.pollAndIngestMarketplaceOrders({
        hoursBack,
        autoDispatch,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/notifications/test', requireAdmin, async (_req, res, next) => {
    try {
      const result = await autopilot.sendTestNotification();
      res.status(result.ok ? 200 : result.configured ? 502 : 400).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/admin/products/mirror', requireApiKeyOnly, (req, res) => {
    const product = req.body?.product;
    if (!product || typeof product !== 'object' || !product.id || !product.supplierItemNo) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: '유효한 상품 객체가 필요합니다.' });
      return;
    }
    db.upsertProduct(product);
    res.json({ ok: true, id: product.id, status: product.status });
  });

  app.get('/api/admin/channels/export/:channel', requireAdmin, (req, res) => {
    const rawChannel = String(req.params.channel ?? '').trim().toUpperCase();
    if (!isExportableMarketplaceChannel(rawChannel)) {
      res.status(400).json({
        error: 'INVALID_CHANNEL',
        message: '지원하지 않는 판매 채널입니다. (ELEVEN_ST, GMARKET_AUCTION, KAKAO_TALKSTORE, LOTTE_ON, COUPANG_WING, NAVER_SMARTSTORE)',
      });
      return;
    }
    const includeReviewQueue = req.query.includeReview === 'true' || req.query.includeReview === '1';
    const exported = buildMarketplaceBulkExportCsv({
      channel: rawChannel,
      products: db.listProducts(),
      includeReviewQueue,
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.setHeader('X-Export-Row-Count', String(exported.rowCount));
    res.send(exported.csv);
  });

  app.post('/api/admin/channels/sync', requireAdmin, async (req, res, next) => {
    try {
      const parsed = channelSyncRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      // If Cloudflare Pages relays a newly sourced product not yet present in GCP SQLite, mirror it first
      const relayedProduct = req.body?.product;
      if (
        relayedProduct &&
        typeof relayedProduct === 'object' &&
        relayedProduct.id &&
        relayedProduct.supplierItemNo &&
        !db.getProductById(String(relayedProduct.id))
      ) {
        db.upsertProduct(relayedProduct);
      }
      const result = await autopilot.syncChannelPayloads(parsed.data);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // RESILIENT SCHEMA DRIFT & CHANNEL RULE HOT-PATCH API
  // =========================================================================
  app.get('/api/admin/adaptation', requireAdmin, (_req, res) => {
    res.json({ adaptation: registry.getState() });
  });

  app.put('/api/admin/adaptation/supplier/:source', requireAdmin, (req, res) => {
    const source = String(req.params.source) as SupplierSource;
    const updated = registry.updateSupplierMapping(source, req.body ?? {});
    autopilot.emitEvent(
      'SYSTEM',
      'INFO',
      `[변경 대응 핫패치] ${source} 스키마·셀렉터 매핑 갱신`,
      '외부 사이트/API 구조 변경에 대응하여 동적 필드 매핑 프로파일을 무중단 업데이트했습니다.',
    );
    res.json({ adaptation: updated });
  });

  app.post('/api/admin/adaptation/drift-test/:source', requireAdmin, (req, res) => {
    const source = String(req.params.source) as SupplierSource;
    const sample = (req.body?.samplePayload ?? {
      title: '변경된 API 구조 테스트 상품',
      price: { supply: 11200 },
      stockQty: 85,
      shippingFee: 2500,
    }) as Record<string, unknown>;
    const result = registry.testDriftRecovery(source, sample);
    res.json({ result, adaptation: registry.getState() });
  });

  // =========================================================================
  // AUTOPILOT TRIGGERS, MARKET SHOCK SIMULATOR & INTEGRATION CONFIG
  // =========================================================================
  app.post('/api/admin/autopilot/tick', requireAdmin, async (req, res, next) => {
    try {
      const forceConfirm = Boolean(req.body?.forceConfirmDelivered);
      const marketplaceOrders = await autopilot.pollAndIngestMarketplaceOrders().catch(() => undefined);
      const sync = await autopilot.runRealTimeInventoryAndMarginSync();
      const fulfillment = await autopilot.runTrackingAndFulfillmentSync(forceConfirm);
      const pruning = autopilot.runCatalogPruning();
      res.json({ marketplaceOrders, sync, fulfillment, pruning });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/simulator/shock', requireAdmin, async (req, res, next) => {
    try {
      const parsed = simulatorShockSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const shocked = domeggook.applyMarketShock(parsed.data);
      if (!shocked) {
        res.status(404).json({ error: 'NOT_FOUND', message: '시뮬레이션 대상 상품번호가 없습니다.' });
        return;
      }
      const syncResult =
        parsed.data.action === 'PHANTOM_STOCKOUT'
          ? null
          : await autopilot.runRealTimeInventoryAndMarginSync();

      if (parsed.data.action === 'PHANTOM_STOCKOUT') {
        autopilot.emitEvent(
          'P2_MARGIN_GUARD',
          'WARN',
          `[유령재고 시나리오 무장] ${parsed.data.supplierItemNo}`,
          '온라인 재고는 유지되지만 공급사 창고 실재고가 없는 상태로 설정되었습니다. 해당 상품 주문 시 0원 무료환불 및 7채널 즉시 품절이 자동 발동됩니다.',
        );
      }
      res.json({ shockedItem: shocked, syncResult });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/emoney/topup', requireAdmin, async (req, res, next) => {
    try {
      const parsed = emoneyTopupSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const cfg = db.getIntegrationConfig();
      cfg.emoneyBalanceKrw += parsed.data.amountKrw;
      db.saveIntegrationConfig(cfg);
      db.insertLedgerEntry({
        id: `ldg_${crypto.randomBytes(6).toString('hex')}`,
        orderId: 'EMONEY',
        orderNumber: 'EMONEY-TOPUP',
        salesChannel: 'OWN_MALL',
        entryType: 'EMONEY_TOPUP',
        grossRevenueKrw: 0,
        supplyCostKrw: 0,
        shippingCostKrw: 0,
        pgFeeKrw: 0,
        channelFeeKrw: 0,
        vatPayableKrw: 0,
        claimLossKrw: 0,
        netProfitKrw: 0,
        taxInvoiceStatus: 'NOT_APPLICABLE',
        settled: true,
        memo: `${parsed.data.memo} (+${parsed.data.amountKrw.toLocaleString()}원)`,
        createdAt: new Date().toISOString(),
      });
      const fulfillment = await autopilot.runTrackingAndFulfillmentSync(false);
      autopilot.emitEvent(
        'P3_AUTO_DISPATCH',
        'SUCCESS',
        `도매꾹 e-money 충전 (+${parsed.data.amountKrw.toLocaleString()}원)`,
        `현재 잔액 ${cfg.emoneyBalanceKrw.toLocaleString()}원. 대기 중이던 주문 ${fulfillment.dispatchedRetried}건을 즉시 자동 발주했습니다.`,
      );
      res.json({ config: cfg, fulfillment });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/emoney/sync', requireAdmin, async (_req, res, next) => {
    try {
      const result = await autopilot.syncLiveEmoneyBalance();
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/integrations', requireAdmin, async (_req, res) => {
    const config = db.getIntegrationConfig();
    const [health, coupangHealth, naverHealth, extendedHealth] = await Promise.all([
      domeggook.healthCheck(autopilot.getDomeggookCredentials()),
      channels.checkCoupangHealth(autopilot.getCoupangCredentials()),
      channels.checkNaverHealth(autopilot.getNaverCredentials()),
      autopilot.checkExtendedIntegrationsHealth(),
    ]);
    res.json({
      config,
      health,
      coupangHealth,
      naverHealth,
      extendedHealth,
      suppliers: autopilot.getSupplierDirectory(),
    });
  });

  app.post('/api/admin/integrations/test', requireAdmin, async (_req, res, next) => {
    try {
      const cfg = db.getIntegrationConfig();
      const [health, coupangHealth, naverHealth, extendedHealth] = await Promise.all([
        domeggook.healthCheck(autopilot.getDomeggookCredentials()),
        channels.checkCoupangHealth(autopilot.getCoupangCredentials()),
        channels.checkNaverHealth(autopilot.getNaverCredentials()),
        autopilot.checkExtendedIntegrationsHealth(),
      ]);
      // Auto-populate real Coupang outbound/return codes if still blank or placeholder
      if (coupangHealth.ok) {
        let updated = false;
        if (
          coupangHealth.defaultOutboundCode &&
          (!cfg.coupangOutboundCode || cfg.coupangOutboundCode === 'OUT-KR-SEOUL-01')
        ) {
          cfg.coupangOutboundCode = coupangHealth.defaultOutboundCode;
          updated = true;
        }
        if (
          coupangHealth.defaultReturnCenterCode &&
          (!cfg.coupangReturnCenterCode || cfg.coupangReturnCenterCode === 'RET-KR-SEOUL-01')
        ) {
          cfg.coupangReturnCenterCode = coupangHealth.defaultReturnCenterCode;
          updated = true;
        }
        if (updated) {
          db.saveIntegrationConfig(cfg);
        }
      }
      res.json({
        config: cfg,
        health,
        coupangHealth,
        naverHealth,
        extendedHealth,
        suppliers: autopilot.getSupplierDirectory(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/admin/integrations', requireAdmin, async (req, res, next) => {
    try {
      const parsed = integrationConfigUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const d = parsed.data;
      const cfg = db.getIntegrationConfig();
      const secrets = db.getSecrets();

      if (d.mode !== undefined) cfg.mode = d.mode;
      if (d.endpoint !== undefined) cfg.endpoint = d.endpoint;
      if (d.market !== undefined) cfg.market = d.market;
      if (d.userId !== undefined) cfg.userId = d.userId;

      // Additional 4 Wholesale Suppliers
      if (d.ownerclanEnabled !== undefined) cfg.ownerclanEnabled = d.ownerclanEnabled;
      if (d.ownerclanUserId !== undefined) cfg.ownerclanUserId = d.ownerclanUserId;
      if (d.onchannelEnabled !== undefined) cfg.onchannelEnabled = d.onchannelEnabled;
      if (d.onchannelUserId !== undefined) cfg.onchannelUserId = d.onchannelUserId;
      if (d.dometopiaEnabled !== undefined) cfg.dometopiaEnabled = d.dometopiaEnabled;
      if (d.dometopiaUserId !== undefined) cfg.dometopiaUserId = d.dometopiaUserId;
      if (d.zentradeEnabled !== undefined) cfg.zentradeEnabled = d.zentradeEnabled;
      if (d.zentradeUserId !== undefined) cfg.zentradeUserId = d.zentradeUserId;

      // Primary 2 External Sales Channels
      if (d.coupangWingEnabled !== undefined) cfg.coupangWingEnabled = d.coupangWingEnabled;
      if (d.coupangVendorId !== undefined) cfg.coupangVendorId = d.coupangVendorId;
      if (d.coupangOutboundCode !== undefined) cfg.coupangOutboundCode = d.coupangOutboundCode;
      if (d.coupangReturnCenterCode !== undefined) cfg.coupangReturnCenterCode = d.coupangReturnCenterCode;
      if (d.naverSmartStoreEnabled !== undefined) cfg.naverSmartStoreEnabled = d.naverSmartStoreEnabled;

      // Additional 4 External Sales Channels
      if (d.elevenStEnabled !== undefined) cfg.elevenStEnabled = d.elevenStEnabled;
      if (d.gmarketAuctionEnabled !== undefined) cfg.gmarketAuctionEnabled = d.gmarketAuctionEnabled;
      if (d.esmMasterId !== undefined) cfg.esmMasterId = d.esmMasterId;
      if (d.kakaoTalkStoreEnabled !== undefined) cfg.kakaoTalkStoreEnabled = d.kakaoTalkStoreEnabled;
      if (d.kakaoSellerId !== undefined) cfg.kakaoSellerId = d.kakaoSellerId;
      if (d.lotteOnEnabled !== undefined) cfg.lotteOnEnabled = d.lotteOnEnabled;
      if (d.lotteOnSellerId !== undefined) cfg.lotteOnSellerId = d.lotteOnSellerId;

      if (d.autopilotEnabled !== undefined) cfg.autopilotEnabled = d.autopilotEnabled;
      if (d.autopilotIntervalSec !== undefined) cfg.autopilotIntervalSec = d.autopilotIntervalSec;

      // Persist secret tokens/keys only into StoredSecrets (never returned by GET)
      if (d.apiKey !== undefined && d.apiKey.trim()) {
        secrets.domeggookApiKey = d.apiKey.trim();
        cfg.apiKeyConfigured = true;
      }
      if (d.userPw !== undefined && d.userPw.trim()) {
        secrets.domeggookUserPw = d.userPw.trim();
        cfg.hasPassword = true;
      }
      if (d.ownerclanApiToken !== undefined && d.ownerclanApiToken.trim()) {
        secrets.ownerclanApiToken = d.ownerclanApiToken.trim();
        cfg.ownerclanTokenConfigured = true;
      }
      if (d.onchannelApiKey !== undefined && d.onchannelApiKey.trim()) {
        secrets.onchannelApiKey = d.onchannelApiKey.trim();
        cfg.onchannelApiKeyConfigured = true;
      }
      if (d.dometopiaApiKey !== undefined && d.dometopiaApiKey.trim()) {
        secrets.dometopiaApiKey = d.dometopiaApiKey.trim();
        cfg.dometopiaApiKeyConfigured = true;
      }
      if (d.zentradeApiKey !== undefined && d.zentradeApiKey.trim()) {
        secrets.zentradeApiKey = d.zentradeApiKey.trim();
        cfg.zentradeApiKeyConfigured = true;
      }
      if (d.coupangAccessKey !== undefined && d.coupangAccessKey.trim()) {
        secrets.coupangAccessKey = d.coupangAccessKey.trim();
        cfg.coupangAccessKeyConfigured = true;
      }
      if (d.coupangSecretKey !== undefined && d.coupangSecretKey.trim()) {
        secrets.coupangSecretKey = d.coupangSecretKey.trim();
      }
      if (d.naverClientId !== undefined && d.naverClientId.trim()) {
        secrets.naverClientId = d.naverClientId.trim();
        cfg.naverClientIdConfigured = true;
      }
      if (d.naverClientSecret !== undefined && d.naverClientSecret.trim()) {
        secrets.naverClientSecret = d.naverClientSecret.trim();
      }
      if (d.elevenStApiKey !== undefined && d.elevenStApiKey.trim()) {
        secrets.elevenStApiKey = d.elevenStApiKey.trim();
        cfg.elevenStApiKeyConfigured = true;
      }
      if (d.esmApiKey !== undefined && d.esmApiKey.trim()) {
        secrets.esmApiKey = d.esmApiKey.trim();
      }
      if (d.esmSecretKey !== undefined && d.esmSecretKey.trim()) {
        secrets.esmSecretKey = d.esmSecretKey.trim();
      }
      if (secrets.esmApiKey.trim() && secrets.esmSecretKey.trim()) {
        cfg.esmApiKeyConfigured = true;
      }
      if (d.kakaoApiKey !== undefined && d.kakaoApiKey.trim()) {
        secrets.kakaoApiKey = d.kakaoApiKey.trim();
        cfg.kakaoApiKeyConfigured = true;
      }
      if (d.lotteOnApiKey !== undefined && d.lotteOnApiKey.trim()) {
        secrets.lotteOnApiKey = d.lotteOnApiKey.trim();
        cfg.lotteOnApiKeyConfigured = true;
      }

      db.saveSecrets(secrets);
      db.saveIntegrationConfig(cfg);

      const [health, coupangHealth, naverHealth, extendedHealth] = await Promise.all([
        domeggook.healthCheck(autopilot.getDomeggookCredentials()),
        channels.checkCoupangHealth(autopilot.getCoupangCredentials()),
        channels.checkNaverHealth(autopilot.getNaverCredentials()),
        autopilot.checkExtendedIntegrationsHealth(),
      ]);

      if (coupangHealth.ok) {
        if (
          coupangHealth.defaultOutboundCode &&
          (!cfg.coupangOutboundCode || cfg.coupangOutboundCode === 'OUT-KR-SEOUL-01')
        ) {
          cfg.coupangOutboundCode = coupangHealth.defaultOutboundCode;
        }
        if (
          coupangHealth.defaultReturnCenterCode &&
          (!cfg.coupangReturnCenterCode || cfg.coupangReturnCenterCode === 'RET-KR-SEOUL-01')
        ) {
          cfg.coupangReturnCenterCode = coupangHealth.defaultReturnCenterCode;
        }
      }

      cfg.lastHealthCheckAt = new Date().toISOString();
      cfg.lastHealthStatus = health.ok ? 'OK' : 'DEGRADED';
      db.saveIntegrationConfig(cfg);

      if (cfg.autopilotEnabled) {
        autopilot.startScheduler();
      } else {
        autopilot.stopScheduler();
      }

      res.json({
        config: cfg,
        health,
        coupangHealth,
        naverHealth,
        extendedHealth,
        suppliers: autopilot.getSupplierDirectory(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/products/:id/rebuild-detail', requireAdmin, async (req, res, next) => {
    try {
      const parsed = productDetailRebuildSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const result = await autopilot.rebuildProductDetailPage(String(req.params.id), parsed.data);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/simulation/order-lifecycle', requireAdmin, async (req, res, next) => {
    try {
      const parsed = orderSimulationSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const report = await autopilot.runOrderLifecycleSimulation({
        ...parsed.data,
        stepDelayMs: 0,
      });
      res.json({ report });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/simulation/order-lifecycle/stream', requireAdmin, async (req, res) => {
    const parsed = orderSimulationSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (eventName: string, payload: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      const report = await autopilot.runOrderLifecycleSimulation(
        parsed.data,
        (stageEvent) => {
          writeEvent('stage', stageEvent);
        },
      );
      writeEvent('complete', { report });
    } catch (err) {
      writeEvent('error', {
        message: err instanceof Error ? err.message : '실시간 시뮬레이션 실행 오류',
      });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  app.get('/api/admin/events', requireAdmin, (_req, res) => {
    res.json({ events: db.listAutopilotEvents(100) });
  });

  app.get('/api/admin/events/stream', requireAdmin, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Stream-Mode', 'live');
    res.flushHeaders?.();

    const onEvent = (evt: unknown) => {
      res.write(`data: ${JSON.stringify(evt)}\n\n`);
    };

    autopilot.events.on('autopilot_event', onEvent);
    const keepalive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 20000);

    req.on('close', () => {
      clearInterval(keepalive);
      autopilot.events.off('autopilot_event', onEvent);
    });
  });

  // Serve built client SPA when dist/client exists
  const clientDistDir = path.resolve(process.cwd(), 'dist', 'client');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  // Centralized error handler (never leaks raw stack traces in production)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : '요청 처리 중 내부 오류가 발생했습니다.';
    const status = message.includes('찾을 수 없습니다')
      ? 404
      : message.includes('일치하지 않습니다')
        ? 403
        : message.includes('재고가 부족') || message.includes('판매 중이 아닌')
          ? 409
          : 500;
    res.status(status).json({ error: 'REQUEST_ERROR', message });
  });

  return { app, db, domeggook, channels, registry, autopilot, adminApiKey };
}
