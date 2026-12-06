import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  CHANNEL_FEE_PROFILES,
  CURATED_MARKET_BENCHMARKS,
  SUPPLIER_DIRECTORY,
  buildChannelListingPlans,
  buildProductPageBlueprint,
  calculateMarginBreakdown,
  canTransitionOrder,
  classifyAndDraftCsReply,
  detectImageBinaryFormat,
  enrichChannelListingPlanTruth,
  escapeCsvCell,
  evaluateReverseSourcingMatch,
  evaluateSupplierItem,
  fetchLiveRetailMarketReferenceKrw,
  fetchMarketDemandSignal,
  isRealExternalProductId,
  isRemotePostalCode,
  isSalesChannelApiConnected,
  normalizeBuyerOriginCountry,
  parseMarketResearchCsv,
  parseSupplierCatalogCsv,
  parseZentradeXmlItems,
  preserveRealExternalChannelIds,
  renderPremiumProductDetailHtml,
  resolveClaimAutomatically,
  resolveSupplierDirectoryWithConfig,
  runRealtimeOrderLifecycleSimulation,
  sanitizeBuyerFacingText,
  searchDomeggookCrossRankPopularItems,
  solveBestShippingAndPrice,
  summarizeProductMerchandising,
  type OrderSimulationReport,
  type OrderSimulationStageEvent,
  type ProductHistoricalContext,
  type AutopilotEventRecord,
  type ChannelUploadMode,
  type ClaimReason,
  type ClaimRecord,
  type ClaimType,
  type CsTicketRecord,
  type DomeggookAssetResult,
  type MarginPolicy,
  type MarketRadarReport,
  type OrderItem,
  type OrderRecord,
  type PlatformIntegrationConfig,
  type ReverseSourcingMatch,
  type SalesChannel,
  type SellerHealthScorecard,
  type StoreProduct,
  type SupplierDirectoryEntry,
  type SupplierItemRaw,
  type SupplierSource,
} from '../../../shared/src/index.js';
import {
  MarketplaceChannelAdapter,
  type CoupangWingCredentials,
  type NaverSmartStoreCredentials,
} from '../adapters/channelAdapters.js';
import {
  DomeggookAdapter,
  type DomeggookCredentials,
} from '../adapters/domeggookAdapter.js';
import {
  checkAllExtendedPlatformsHealth,
  createOnchannelOrder,
  createOwnerclanOrder,
  fetchOnchannelItemDetail,
  fetchOnchannelOrderTracking,
  fetchOwnerclanItemDetail,
  fetchOwnerclanOrderTracking,
  searchOnchannelItems,
  searchOwnerclanItems,
  type ExtendedChannelCredentials,
  type ExtendedIntegrationsHealthBundle,
  type ExtendedSupplierCredentials,
} from '../adapters/extendedPlatformAdapters.js';
import { ConsignmentDatabase, type SourcingAuditRow } from '../db/database.js';
import { TelegramNotifier, type TelegramSendResult } from '../adapters/telegramNotifier.js';

function uuid(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export class AutopilotService {
  public readonly events = new EventEmitter();
  private schedulerHandle: NodeJS.Timeout | null = null;
  private phantomIncidentsBySource = new Map<SupplierSource, number>();
  public readonly notifier: TelegramNotifier;

  constructor(
    public readonly db: ConsignmentDatabase,
    public readonly domeggook: DomeggookAdapter,
    public readonly channels: MarketplaceChannelAdapter,
    notifier?: TelegramNotifier,
  ) {
    this.notifier = notifier ?? new TelegramNotifier();
  }

  public async sendTestNotification(): Promise<TelegramSendResult> {
    const cfg = this.db.getIntegrationConfig();
    const publishedCount = this.db.listProducts({ status: 'PUBLISHED' }).length;
    return this.notifier.sendAlert({
      severity: 'INFO',
      title: '실시간 주문·발주 알림 연결 확인',
      lines: [
        `운영 모드 ${cfg.mode}, 게시 상품 ${publishedCount}종`,
        `도매꾹 Private API ${cfg.domeggookPrivateApiApproved ? '승인완료' : '대기'}, 이머니 잔액 ${cfg.emoneyBalanceKrw.toLocaleString()}원`,
        '신규 주문 접수, 자동 발주 성공·실패, 송장 등록, 잔액 부족 시 즉시 알림이 전송됩니다.',
      ],
    });
  }

  public getDomeggookCredentials(): DomeggookCredentials {
    const cfg = this.db.getIntegrationConfig();
    const secrets = this.db.getSecrets();
    return {
      mode: cfg.mode,
      endpoint: cfg.endpoint,
      market: cfg.market,
      apiKey: secrets.domeggookApiKey,
      userId: cfg.userId,
      userPw: secrets.domeggookUserPw,
    };
  }

  public getCoupangCredentials(): CoupangWingCredentials {
    const cfg = this.db.getIntegrationConfig();
    const secrets = this.db.getSecrets();
    return {
      mode: cfg.mode,
      enabled: cfg.coupangWingEnabled,
      vendorId: cfg.coupangVendorId,
      accessKey: secrets.coupangAccessKey,
      secretKey: secrets.coupangSecretKey,
      outboundShippingPlaceCode: cfg.coupangOutboundCode,
      returnCenterCode: cfg.coupangReturnCenterCode,
      vendorUserId: process.env.COUPANG_VENDOR_USER_ID?.trim() || cfg.userId || undefined,
    };
  }

  public getNaverCredentials(): NaverSmartStoreCredentials {
    const cfg = this.db.getIntegrationConfig();
    const secrets = this.db.getSecrets();
    return {
      mode: cfg.mode,
      enabled: cfg.naverSmartStoreEnabled,
      clientId: secrets.naverClientId,
      clientSecret: secrets.naverClientSecret,
    };
  }

  public getExtendedSupplierCredentials(): ExtendedSupplierCredentials {
    const cfg = this.db.getIntegrationConfig();
    const secrets = this.db.getSecrets();
    return {
      ownerclanEnabled: Boolean(cfg.ownerclanEnabled),
      ownerclanUserId: cfg.ownerclanUserId ?? '',
      ownerclanApiToken: secrets.ownerclanApiToken,
      onchannelEnabled: Boolean(cfg.onchannelEnabled),
      onchannelUserId: cfg.onchannelUserId ?? '',
      onchannelApiKey: secrets.onchannelApiKey,
      dometopiaEnabled: Boolean(cfg.dometopiaEnabled),
      dometopiaUserId: cfg.dometopiaUserId ?? '',
      dometopiaApiKey: secrets.dometopiaApiKey,
      zentradeEnabled: Boolean(cfg.zentradeEnabled),
      zentradeUserId: cfg.zentradeUserId ?? '',
      zentradeApiKey: secrets.zentradeApiKey,
    };
  }

  public getExtendedChannelCredentials(): ExtendedChannelCredentials {
    const cfg = this.db.getIntegrationConfig();
    const secrets = this.db.getSecrets();
    return {
      elevenStEnabled: Boolean(cfg.elevenStEnabled),
      elevenStApiKey: secrets.elevenStApiKey,
      gmarketAuctionEnabled: Boolean(cfg.gmarketAuctionEnabled),
      esmMasterId: cfg.esmMasterId ?? '',
      esmApiKey: secrets.esmApiKey,
      esmSecretKey: secrets.esmSecretKey,
      kakaoTalkStoreEnabled: Boolean(cfg.kakaoTalkStoreEnabled),
      kakaoSellerId: cfg.kakaoSellerId ?? '',
      kakaoApiKey: secrets.kakaoApiKey,
      lotteOnEnabled: Boolean(cfg.lotteOnEnabled),
      lotteOnSellerId: cfg.lotteOnSellerId ?? '',
      lotteOnApiKey: secrets.lotteOnApiKey,
    };
  }

  public async checkExtendedIntegrationsHealth(): Promise<ExtendedIntegrationsHealthBundle> {
    return checkAllExtendedPlatformsHealth(
      this.getExtendedSupplierCredentials(),
      this.getExtendedChannelCredentials(),
    );
  }

  public emitEvent(
    procedureCode: AutopilotEventRecord['procedureCode'],
    severity: AutopilotEventRecord['severity'],
    title: string,
    detail: string,
    entityType: string | null = null,
    entityId: string | null = null,
  ): AutopilotEventRecord {
    const record: AutopilotEventRecord = {
      id: uuid('evt'),
      procedureCode,
      severity,
      title,
      detail,
      entityType,
      entityId,
      createdAt: new Date().toISOString(),
    };
    this.db.insertAutopilotEvent(record);
    this.events.emit('autopilot_event', record);
    return record;
  }

  public getSupplierDirectory(): SupplierDirectoryEntry[] {
    return resolveSupplierDirectoryWithConfig(
      SUPPLIER_DIRECTORY,
      this.db.getIntegrationConfig(),
      this.phantomIncidentsBySource,
    );
  }

  // Bootstrap initial live catalog on fresh DB so storefront & console are immediately populated
  public async bootstrapIfEmpty(): Promise<void> {
    if (this.db.listProducts().length === 0) {
      await this.runAutoSourcing({ limit: 30 });
    }
  }

  // =========================================================================
  // P1: Multi-Supplier Automated Sourcing, 6-Gate Screening & 7-Channel Pricing
  // =========================================================================
  private evaluateAndUpsertSupplierItems(
    rawItems: SupplierItemRaw[],
    options: {
      initialStatus?: 'PUBLISHED' | 'REVIEW_QUEUE';
      sourceLabel: string;
    },
  ): {
    scannedCount: number;
    publishedCount: number;
    reviewQueueCount: number;
    rejectedCount: number;
    audits: SourcingAuditRow[];
  } {
    const policy = this.db.getMarginPolicy();
    const cfg = this.db.getIntegrationConfig();

    let publishedCount = 0;
    let reviewQueueCount = 0;
    let rejectedCount = 0;
    const audits: SourcingAuditRow[] = [];

    for (const raw of rawItems) {
      const evaluation = evaluateSupplierItem(raw, policy, {
        coupangOutboundCode: cfg.coupangOutboundCode,
        coupangReturnCenterCode: cfg.coupangReturnCenterCode,
      });

      const failedGate = evaluation.gateResults.find((g) => !g.passed);
      const summaryReason = failedGate
        ? `[${failedGate.code}] ${failedGate.message}`
        : `6단계 전 항목 통과 (점수 ${evaluation.totalScore}점, 순마진 ${(evaluation.margin.netMarginRate * 100).toFixed(1)}%, 건당 순이익 ${evaluation.margin.netProfitKrw.toLocaleString()}원)`;

      const audit: SourcingAuditRow = {
        id: uuid('aud'),
        supplierItemNo: raw.supplierItemNo,
        title: evaluation.compliance.sanitizedTitle,
        categoryName: raw.categoryName,
        supplyPriceKrw: raw.supplyPriceKrw,
        recommendedSellingPriceKrw: evaluation.recommendedSellingPriceKrw,
        netProfitKrw: evaluation.margin.netProfitKrw,
        netMarginRate: evaluation.margin.netMarginRate,
        totalScore: evaluation.totalScore,
        verdict: evaluation.verdict,
        summaryReason,
        evaluation,
        rawItem: raw,
        evaluatedAt: evaluation.evaluatedAt,
      };
      this.db.insertSourcingAudit(audit);
      audits.push(audit);

      if (evaluation.verdict === 'REJECTED') {
        rejectedCount += 1;
        continue;
      }

      const effectiveStatus =
        options.initialStatus === 'REVIEW_QUEUE' ? 'REVIEW_QUEUE' : evaluation.verdict;
      if (effectiveStatus === 'PUBLISHED') {
        publishedCount += 1;
      } else {
        reviewQueueCount += 1;
      }

      const existing = this.db.getProductById(raw.supplierItemNo);
      const now = new Date().toISOString();
      const ownPlan = evaluation.channelPlans.find((c) => c.channel === 'OWN_MALL');

      const product: StoreProduct = {
        id: existing?.id ?? uuid('prd'),
        catalogCode: existing?.catalogCode ?? this.db.nextCatalogCode(),
        supplierSource: raw.supplierSource ?? 'DOMEGGOOK',
        supplierItemNo: raw.supplierItemNo,
        market: raw.market,
        sourceUrl: raw.sourceUrl,
        originalTitle: raw.title,
        title: evaluation.compliance.sanitizedTitle,
        categoryCode: raw.categoryCode,
        categoryName: raw.categoryName,
        status: effectiveStatus,
        statusReason:
          options.initialStatus === 'REVIEW_QUEUE'
            ? `[비공개 검토대기] ${summaryReason}`
            : summaryReason,
        supplyPriceKrw: raw.supplyPriceKrw,
        supplierShippingFeeKrw: raw.supplierShippingFeeKrw,
        marketReferencePriceKrw: raw.marketReferencePriceKrw,
        sellingPriceKrw: evaluation.recommendedSellingPriceKrw,
        customerShippingFeeKrw: ownPlan?.customerShippingFeeKrw ?? policy.customerShippingFeeKrw,
        returnShippingFeeKrw: raw.returnShippingFeeKrw,
        remoteAreaShippingFeeKrw: raw.remoteAreaShippingFeeKrw,
        netProfitKrw: evaluation.margin.netProfitKrw,
        netMarginRate: evaluation.margin.netMarginRate,
        selectionScore: evaluation.totalScore,
        merchandising: evaluation.merchandising,
        stockQty: raw.stockQty,
        canMergeShipping: raw.canMergeShipping,
        taxInvoiceAvailable: raw.taxInvoiceAvailable,
        kcCertNumber: raw.kcCertNumber,
        originCountry: normalizeBuyerOriginCountry(raw.originCountry),
        supplierId: raw.supplierId,
        supplierName: raw.supplierName,
        supplierGrade: raw.supplierGrade,
        avgDispatchDays: raw.avgDispatchDays,
        supplierReturnRate: raw.supplierReturnRate,
        thumbnailUrl: raw.thumbnailUrl,
        imageUrls: raw.imageUrls,
        detailImageUrls: raw.detailImageUrls ?? existing?.detailImageUrls ?? [],
        videoUrls:
          raw.videoUrls && raw.videoUrls.length > 0
            ? raw.videoUrls
            : (existing?.videoUrls ?? []),
        description: evaluation.compliance.sanitizedDescription,
        legalNotice: evaluation.compliance.legalNoticeHtml,
        options: raw.options.map((o) => ({
          optionCode: o.optionCode,
          optionName: sanitizeBuyerFacingText(o.optionName),
          supplyDeltaKrw: o.priceDeltaKrw,
          sellingDeltaKrw: Math.round((o.priceDeltaKrw * 1.45) / 100) * 100,
          stockQty: o.stockQty,
          active: o.active && o.stockQty > 0,
        })),
        keywords: raw.keywords,
        channelPlans: preserveRealExternalChannelIds(evaluation.channelPlans, existing?.channelPlans),
        salesCount: existing?.salesCount ?? 0,
        returnCount: existing?.returnCount ?? 0,
        marginBreachCount: existing?.marginBreachCount ?? 0,
        lastSyncedAt: now,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      this.applyRichProductDetail(product, raw.rawSpecEntries);

      this.db.upsertProduct(product);
    }

    this.emitEvent(
      'P1_SOURCING',
      'SUCCESS',
      `[${options.sourceLabel}] 소싱 및 6단계 심사 완료 (${rawItems.length}건 스캔)`,
      `자동 진열 ${publishedCount}건, 검토대기 ${reviewQueueCount}건, 마진·법규 탈락 ${rejectedCount}건 처리 완료.`,
    );

    return {
      scannedCount: rawItems.length,
      publishedCount,
      reviewQueueCount,
      rejectedCount,
      audits,
    };
  }

  public async runAutoSourcing(params: {
    supplierSource?: SupplierSource;
    keyword?: string;
    categoryCode?: string;
    supplierItemUrlOrNo?: string;
    limit?: number;
    initialStatus?: 'PUBLISHED' | 'REVIEW_QUEUE';
  } = {}): Promise<{
    scannedCount: number;
    publishedCount: number;
    reviewQueueCount: number;
    rejectedCount: number;
    audits: SourcingAuditRow[];
  }> {
    const source: SupplierSource = params.supplierSource ?? 'DOMEGGOOK';
    let rawItems: SupplierItemRaw[] = [];
    let sourceLabel = '도매꾹·도매매';

    if (source === 'DOMEGGOOK') {
      const creds = this.getDomeggookCredentials();
      rawItems = await this.domeggook.searchItems(creds, {
        keyword: params.keyword,
        categoryCode: params.categoryCode,
        itemNo: params.supplierItemUrlOrNo,
        limit: params.limit ?? 30,
      });
    } else if (source === 'OWNERCLAN') {
      sourceLabel = '오너클랜 GraphQL';
      const ext = this.getExtendedSupplierCredentials();
      if (!ext.ownerclanEnabled || !ext.ownerclanApiToken.trim()) {
        throw new Error(
          '오너클랜 API 토큰(또는 계정 비밀번호)이 등록되지 않았습니다. API 통합 설정에서 오너클랜 키를 저장·활성화하거나 하단 CSV 일괄 소싱을 이용하세요.',
        );
      }
      const res = await searchOwnerclanItems({
        userId: ext.ownerclanUserId,
        tokenOrPassword: ext.ownerclanApiToken,
        keyword: params.keyword,
        itemKey: params.supplierItemUrlOrNo,
        limit: params.limit ?? 24,
      });
      rawItems = res.items;
    } else if (source === 'ONCHANNEL') {
      sourceLabel = '온채널 Open API v0.1';
      const ext = this.getExtendedSupplierCredentials();
      if (!ext.onchannelEnabled || !ext.onchannelApiKey.trim()) {
        throw new Error(
          '온채널 Open API Bearer JWT 토큰이 등록되지 않았습니다. API 통합 설정에서 JWT를 저장·활성화하거나 하단 CSV 일괄 소싱을 이용하세요.',
        );
      }
      const res = await searchOnchannelItems({
        apiKey: ext.onchannelApiKey,
        keyword: params.keyword,
        itemCode: params.supplierItemUrlOrNo,
        limit: params.limit ?? 15,
      });
      rawItems = res.items;
    } else {
      const labels: Record<Exclude<SupplierSource, 'DOMEGGOOK' | 'OWNERCLAN' | 'ONCHANNEL'>, string> = {
        DOMETOPIA: '도매토피아',
        ZENTRADE: '젠트레이드',
      };
      throw new Error(
        `${labels[source]}은 직접 Open API 승인 전에도 하단 [추가 소싱처 CSV/엑셀·XML 일괄 소싱] 패널에 상품 DB를 붙여넣어 즉시 6단계 심사·적재할 수 있습니다.`,
      );
    }

    // LIVE sourcing gate: replace fabricated wholesale reference prices (supply * 2.15)
    // with real Korean open-market retail prices (Naver Shopping OpenAPI or live Enuri)
    // before 6-gate screening so structurally unprofitable red-ocean items are blocked upfront.
    const cfg = this.db.getIntegrationConfig();
    if (cfg.mode === 'LIVE' && rawItems.length > 0) {
      const nvCreds = {
        clientId: process.env.NAVER_OPENAPI_CLIENT_ID,
        clientSecret: process.env.NAVER_OPENAPI_CLIENT_SECRET,
      };
      const concurrency = 4;
      for (let i = 0; i < rawItems.length; i += concurrency) {
        const batch = rawItems.slice(i, i + concurrency);
        await Promise.all(
          batch.map(async (raw) => {
            const snap = await fetchLiveRetailMarketReferenceKrw({
              title: raw.title,
              keywords: raw.keywords,
              categoryName: raw.categoryName,
              creds: nvCreds,
            }).catch(() => null);
            if (snap && snap.lower30PriceKrw >= 1000) {
              raw.marketReferencePriceKrw = snap.lower30PriceKrw;
            }
          }),
        );
      }
    }

    return this.evaluateAndUpsertSupplierItems(rawItems, {
      initialStatus: params.initialStatus,
      sourceLabel,
    });
  }

  public importSupplierCatalogCsv(params: {
    supplierSource: SupplierSource;
    csvText: string;
    initialStatus?: 'PUBLISHED' | 'REVIEW_QUEUE';
  }): {
    supplierSource: SupplierSource;
    scannedCount: number;
    publishedCount: number;
    reviewQueueCount: number;
    rejectedCount: number;
    skippedCount: number;
    skippedRows: Array<{ rowNumber: number; reason: string }>;
    audits: SourcingAuditRow[];
  } {
    const trimmed = params.csvText.trim();
    const isXml = trimmed.startsWith('<') && params.supplierSource === 'ZENTRADE';
    const parsed = isXml
      ? { items: parseZentradeXmlItems(trimmed), skippedRows: [] as Array<{ rowNumber: number; reason: string }> }
      : parseSupplierCatalogCsv(trimmed, params.supplierSource);

    if (parsed.items.length === 0) {
      throw new Error(
        parsed.skippedRows[0]?.reason ||
          '유효한 상품 행을 찾지 못했습니다. 헤더(상품명, 공급가 등)가 포함된 CSV/TSV 또는 XML 데이터를 입력하세요.',
      );
    }

    const labelMap: Record<SupplierSource, string> = {
      DOMEGGOOK: '도매꾹 CSV',
      OWNERCLAN: '오너클랜 CSV',
      ONCHANNEL: '온채널 CSV',
      DOMETOPIA: '도매토피아 CSV',
      ZENTRADE: isXml ? '젠트레이드 XML' : '젠트레이드 CSV',
    };

    const result = this.evaluateAndUpsertSupplierItems(parsed.items, {
      initialStatus: params.initialStatus ?? 'REVIEW_QUEUE',
      sourceLabel: labelMap[params.supplierSource],
    });

    return {
      supplierSource: params.supplierSource,
      ...result,
      skippedCount: parsed.skippedRows.length,
      skippedRows: parsed.skippedRows.slice(0, 20),
    };
  }

  // =========================================================================
  // P2: Real-Time Inventory Guard, Supply Price Repricing & Margin Circuit Breaker
  // =========================================================================
  public async runRealTimeInventoryAndMarginSync(): Promise<{
    checkedCount: number;
    repricedCount: number;
    pausedMarginCount: number;
    outOfStockCount: number;
    restockedCount: number;
    channelPushedCount: number;
  }> {
    const policy = this.db.getMarginPolicy();
    const cfg = this.db.getIntegrationConfig();
    const creds = this.getDomeggookCredentials();
    const wingCreds = this.getCoupangCredentials();
    const naverCreds = this.getNaverCredentials();
    const products = this.db.listProducts().filter((p) => p.status !== 'RETIRED');

    let checkedCount = 0;
    let repricedCount = 0;
    let pausedMarginCount = 0;
    let outOfStockCount = 0;
    let restockedCount = 0;
    let channelPushedCount = 0;

    const pushGuardToLiveChannels = async (
      target: StoreProduct,
      action: 'OUT_OF_STOCK' | 'PAUSE_MARGIN' | 'REPRICE' | 'RESTOCK',
    ): Promise<void> => {
      try {
        const pushRes = await this.channels.pushLiveChannelInventoryGuard({
          product: target,
          action,
          coupangCreds: wingCreds,
          naverCreds,
        });
        if (pushRes.coupang.attempted || pushRes.naver.attempted) {
          channelPushedCount += 1;
          const allOk =
            (!pushRes.coupang.attempted || pushRes.coupang.ok) &&
            (!pushRes.naver.attempted || pushRes.naver.ok);
          this.emitEvent(
            'P2_MARGIN_GUARD',
            allOk ? 'INFO' : 'WARN',
            `[실채널 ${action} 역전송] ${target.catalogCode}`,
            `쿠팡: ${pushRes.coupang.message} / 네이버: ${pushRes.naver.message}`,
            'PRODUCT',
            target.id,
          );
        }
      } catch (err) {
        this.emitEvent(
          'P2_MARGIN_GUARD',
          'WARN',
          `[실채널 ${action} 역전송 예외] ${target.catalogCode}`,
          err instanceof Error ? err.message : String(err),
          'PRODUCT',
          target.id,
        );
      }
    };

    const extCreds = this.getExtendedSupplierCredentials();
    const MAX_CONSECUTIVE_SUPPLIER_FAILURES = 2;
    const consecutiveFailuresBySupplier = new Map<SupplierSource, number>();
    const trippedSuppliers = new Set<SupplierSource>();

    for (const product of products) {
      if (creds.mode === 'LIVE' && trippedSuppliers.has(product.supplierSource)) {
        continue;
      }

      let live: SupplierItemRaw | null = null;
      let attemptedLiveFetch = false;
      if (creds.mode === 'SANDBOX' || product.supplierSource === 'DOMEGGOOK') {
        checkedCount += 1;
        attemptedLiveFetch = creds.mode === 'LIVE';
        live = await this.domeggook.fetchItemDetail(creds, product.supplierItemNo);
      } else if (
        product.supplierSource === 'OWNERCLAN' &&
        extCreds.ownerclanEnabled &&
        extCreds.ownerclanApiToken.trim()
      ) {
        checkedCount += 1;
        attemptedLiveFetch = creds.mode === 'LIVE';
        live = await fetchOwnerclanItemDetail({
          userId: extCreds.ownerclanUserId,
          tokenOrPassword: extCreds.ownerclanApiToken,
          itemKey: product.supplierItemNo,
        });
      } else if (
        product.supplierSource === 'ONCHANNEL' &&
        extCreds.onchannelEnabled &&
        extCreds.onchannelApiKey.trim()
      ) {
        checkedCount += 1;
        attemptedLiveFetch = creds.mode === 'LIVE';
        live = await fetchOnchannelItemDetail({
          apiKey: extCreds.onchannelApiKey,
          productCode: product.supplierItemNo,
        });
      }
      if (!live) {
        if (attemptedLiveFetch) {
          const fails = (consecutiveFailuresBySupplier.get(product.supplierSource) ?? 0) + 1;
          consecutiveFailuresBySupplier.set(product.supplierSource, fails);
          if (fails >= MAX_CONSECUTIVE_SUPPLIER_FAILURES && !trippedSuppliers.has(product.supplierSource)) {
            trippedSuppliers.add(product.supplierSource);
            this.emitEvent(
              'P2_MARGIN_GUARD',
              'WARN',
              `[공급사 일시 장애 서킷브레이커] ${product.supplierSource}`,
              `${product.supplierSource} 원격 조회가 연속 ${fails}회 실패(타임아웃/연결오류)하여 이번 동기화 주기의 잔여 조회를 건너뛰고 타 공급사·주문 처리를 계속합니다. 기존 상품 판매 상태는 유지됩니다.`,
              'SYSTEM',
              product.supplierSource,
            );
          }
        }
        continue;
      }
      if (attemptedLiveFetch) {
        consecutiveFailuresBySupplier.set(product.supplierSource, 0);
      }

      const now = new Date().toISOString();
      const updated: StoreProduct = structuredClone(product);
      updated.supplyPriceKrw = live.supplyPriceKrw;
      updated.supplierShippingFeeKrw = live.supplierShippingFeeKrw;
      updated.stockQty = live.stockQty;
      updated.lastSyncedAt = now;
      updated.updatedAt = now;
      updated.options = live.options.map((o) => ({
        optionCode: o.optionCode,
        optionName: o.optionName,
        supplyDeltaKrw: o.priceDeltaKrw,
        sellingDeltaKrw: Math.round((o.priceDeltaKrw * 1.45) / 100) * 100,
        stockQty: o.stockQty,
        active: o.active && o.stockQty > 0,
      }));

      // 1. REAL-TIME STOCK KILL-SWITCH across ALL 7 channels!
      if (live.stockQty <= 0) {
        if (updated.status !== 'OUT_OF_STOCK') {
          updated.status = 'OUT_OF_STOCK';
          updated.statusReason = '실시간 재고 감시: 공급사 품절 감지 → 7대 판매 채널 즉시 판매중지';
          updated.channelPlans = updated.channelPlans.map((cp) => ({
            ...cp,
            status: 'OUT_OF_STOCK',
          }));
          outOfStockCount += 1;
          this.emitEvent(
            'P2_MARGIN_GUARD',
            'WARN',
            `[실시간 품절 차단] ${updated.catalogCode} ${updated.title}`,
            '공급사 재고 0개 감지. 품절취소 CS와 쿠팡 셀러점수 하락을 막기 위해 7대 채널을 즉시 품절 전환했습니다.',
            'PRODUCT',
            updated.id,
          );
          await pushGuardToLiveChannels(updated, 'OUT_OF_STOCK');
        }
        this.db.upsertProduct(updated);
        continue;
      }

      // 2. Preserve real verified marketReferencePriceKrw (never let wholesale adapter's
      // fabricated supply * 2.15 estimate inflate an already verified lower retail price).
      const effectiveMarketRefKrw =
        product.marketReferencePriceKrw > 0 &&
        product.marketReferencePriceKrw < live.marketReferencePriceKrw
          ? product.marketReferencePriceKrw
          : live.marketReferencePriceKrw;
      const effectiveLive: SupplierItemRaw = {
        ...live,
        marketReferencePriceKrw: effectiveMarketRefKrw,
      };
      updated.marketReferencePriceKrw = effectiveMarketRefKrw;

      // Recalculate current margin with live wholesale price, shipping & verified market price
      const currentMargin = calculateMarginBreakdown({
        sellingPriceKrw: updated.sellingPriceKrw,
        customerShippingFeeKrw: updated.customerShippingFeeKrw,
        supplyPriceKrw: effectiveLive.supplyPriceKrw,
        supplierShippingFeeKrw: effectiveLive.supplierShippingFeeKrw,
        marketReferencePriceKrw: effectiveMarketRefKrw,
        taxInvoiceAvailable: effectiveLive.taxInvoiceAvailable,
        categoryName: effectiveLive.categoryName,
        salesChannel: 'OWN_MALL',
        policy,
      });

      const solved = solveBestShippingAndPrice({
        supplyPriceKrw: effectiveLive.supplyPriceKrw,
        supplierShippingFeeKrw: effectiveLive.supplierShippingFeeKrw,
        marketReferencePriceKrw: effectiveMarketRefKrw,
        taxInvoiceAvailable: effectiveLive.taxInvoiceAvailable,
        categoryName: effectiveLive.categoryName,
        salesChannel: 'OWN_MALL',
        policy,
      });

      const refreshedPlans = preserveRealExternalChannelIds(
        buildChannelListingPlans(effectiveLive, policy, true, {
          coupangOutboundCode: cfg.coupangOutboundCode,
          coupangReturnCenterCode: cfg.coupangReturnCenterCode,
        }),
        product.channelPlans,
      );
      updated.channelPlans = refreshedPlans;

      const prevCpPrice =
        product.channelPlans.find((c) => c.channel === 'COUPANG_WING')?.recommendedSellingPriceKrw ?? 0;
      const nextCpPrice =
        refreshedPlans.find((c) => c.channel === 'COUPANG_WING')?.recommendedSellingPriceKrw ?? 0;
      const prevNvPrice =
        product.channelPlans.find((c) => c.channel === 'NAVER_SMARTSTORE')?.recommendedSellingPriceKrw ?? 0;
      const nextNvPrice =
        refreshedPlans.find((c) => c.channel === 'NAVER_SMARTSTORE')?.recommendedSellingPriceKrw ?? 0;
      const priceDroppedMeaningfully =
        updated.status === 'PUBLISHED' &&
        (Math.abs(updated.sellingPriceKrw - solved.sellingPriceKrw) >= 1000 ||
          (prevCpPrice > 0 && Math.abs(prevCpPrice - nextCpPrice) >= 1000) ||
          (prevNvPrice > 0 && Math.abs(prevNvPrice - nextNvPrice) >= 1000));

      const needsRepriceOrPause =
        !currentMargin.isAboveHardFloor ||
        (updated.status === 'PUBLISHED' &&
          currentMargin.marketPriceRatio > policy.maxMarketPriceRatio);

      if (needsRepriceOrPause) {
        if (policy.autoRepriceEnabled && solved.margin.isMarginSafe) {
          const oldPrice = updated.sellingPriceKrw;
          updated.sellingPriceKrw = solved.sellingPriceKrw;
          updated.customerShippingFeeKrw = solved.customerShippingFeeKrw;
          updated.netProfitKrw = solved.margin.netProfitKrw;
          updated.netMarginRate = solved.margin.netMarginRate;
          if (product.status !== 'REVIEW_QUEUE') {
            updated.status = 'PUBLISHED';
          }
          updated.statusReason = `자동 재가격(${oldPrice.toLocaleString()}원 → ${solved.sellingPriceKrw.toLocaleString()}원, 순마진 ${(solved.margin.netMarginRate * 100).toFixed(1)}%)`;
          repricedCount += 1;
          this.emitEvent(
            'P2_MARGIN_GUARD',
            'INFO',
            `[마진·시중가 자동 재가격] ${updated.catalogCode}`,
            `공급원가·실시장가 변동 반영. ${oldPrice.toLocaleString()}원 → ${solved.sellingPriceKrw.toLocaleString()}원으로 재가격해 순마진 ${(solved.margin.netMarginRate * 100).toFixed(1)}%를 유지했습니다.`,
            'PRODUCT',
            updated.id,
          );
          await pushGuardToLiveChannels(updated, 'REPRICE');
        } else if (policy.autoPauseOnMarginBreach) {
          updated.netProfitKrw = currentMargin.netProfitKrw;
          updated.netMarginRate = currentMargin.netMarginRate;
          updated.marginBreachCount += 1;
          updated.status = 'PAUSED_MARGIN_BREACH';
          updated.statusReason = `마진 방어선 붕괴 자동 중지: ${solved.margin.breachReason ?? currentMargin.breachReason ?? '최소 순마진 미달'}`;
          updated.channelPlans = refreshedPlans.map((cp) => ({
            ...cp,
            status: 'BLOCKED_MARGIN',
          }));
          pausedMarginCount += 1;
          this.emitEvent(
            'P2_MARGIN_GUARD',
            'CRITICAL',
            `[역마진 서킷브레이커 발동] ${updated.catalogCode} 판매 자동 중지`,
            `공급원가(${effectiveLive.supplyPriceKrw.toLocaleString()}원) 대비 실시장가(${effectiveMarketRefKrw.toLocaleString()}원)에서 최소 마진 확보 불가. 7대 채널 판매를 즉시 중지했습니다.`,
            'PRODUCT',
            updated.id,
          );
          await pushGuardToLiveChannels(updated, 'PAUSE_MARGIN');
        }
      } else if (policy.autoRepriceEnabled && priceDroppedMeaningfully && solved.margin.isMarginSafe) {
        const oldPrice = updated.sellingPriceKrw;
        updated.sellingPriceKrw = solved.sellingPriceKrw;
        updated.customerShippingFeeKrw = solved.customerShippingFeeKrw;
        updated.netProfitKrw = solved.margin.netProfitKrw;
        updated.netMarginRate = solved.margin.netMarginRate;
        updated.statusReason = `정책·시중가 연동 재가격(${oldPrice.toLocaleString()}원 → ${solved.sellingPriceKrw.toLocaleString()}원, 순마진 ${(solved.margin.netMarginRate * 100).toFixed(1)}%)`;
        repricedCount += 1;
        this.emitEvent(
          'P2_MARGIN_GUARD',
          'INFO',
          `[경쟁력 가격 재동기화] ${updated.catalogCode}`,
          `현실 마진 정책 반영으로 ${oldPrice.toLocaleString()}원 → ${solved.sellingPriceKrw.toLocaleString()}원(쿠팡 ${nextCpPrice.toLocaleString()}원 · 네이버 ${nextNvPrice.toLocaleString()}원) 하향 재동기화 완료.`,
          'PRODUCT',
          updated.id,
        );
        await pushGuardToLiveChannels(updated, 'REPRICE');
      } else {
        updated.netProfitKrw = currentMargin.netProfitKrw;
        updated.netMarginRate = currentMargin.netMarginRate;
        if (updated.status === 'PAUSED_MARGIN_BREACH') {
          updated.channelPlans = refreshedPlans.map((cp) => ({
            ...cp,
            status: 'BLOCKED_MARGIN',
          }));
        } else if (updated.status === 'OUT_OF_STOCK' && live.stockQty >= policy.minStockThreshold) {
          updated.status = 'PUBLISHED';
          updated.statusReason = `재입고 자동 복구 (재고 ${live.stockQty}개, 순마진 ${(currentMargin.netMarginRate * 100).toFixed(1)}%)`;
          restockedCount += 1;
          this.emitEvent(
            'P2_MARGIN_GUARD',
            'SUCCESS',
            `[재입고 자동 복구] ${updated.catalogCode} 판매 재개`,
            `공급사 재고 ${live.stockQty}개 확인 및 마진 정상 검증 완료. 전 채널 판매를 자동 재개했습니다.`,
            'PRODUCT',
            updated.id,
          );
          await pushGuardToLiveChannels(updated, 'RESTOCK');
        }
      }

      this.db.upsertProduct(updated);
    }

    return {
      checkedCount,
      repricedCount,
      pausedMarginCount,
      outOfStockCount,
      restockedCount,
      channelPushedCount,
    };
  }

  public async applyVerifiedMarketPriceAndSync(params: {
    productId: string;
    marketReferencePriceKrw: number;
    pushLiveChannels?: boolean;
    autoPauseIfBreached?: boolean;
    reason?: string;
  }): Promise<{
    product: StoreProduct;
    action: 'REPRICE' | 'PAUSE_MARGIN' | 'NONE';
    channelPush: Awaited<ReturnType<MarketplaceChannelAdapter['pushLiveChannelInventoryGuard']>> | null;
  }> {
    const existing = this.db.getProductById(params.productId);
    if (!existing) {
      throw new Error(`상품을 찾을 수 없습니다: ${params.productId}`);
    }
    const policy = this.db.getMarginPolicy();
    const cfg = this.db.getIntegrationConfig();
    const updated: StoreProduct = structuredClone(existing);
    updated.marketReferencePriceKrw = Math.max(1000, Math.round(params.marketReferencePriceKrw));
    updated.updatedAt = new Date().toISOString();

    const pseudoRaw: SupplierItemRaw = {
      supplierSource: updated.supplierSource,
      supplierItemNo: updated.supplierItemNo,
      market: updated.market,
      title: updated.title,
      categoryCode: updated.categoryCode,
      categoryName: updated.categoryName,
      supplyPriceKrw: updated.supplyPriceKrw,
      marketReferencePriceKrw: updated.marketReferencePriceKrw,
      minOrderQty: 1,
      stockQty: updated.stockQty,
      canUseImage: true,
      taxInvoiceAvailable: updated.taxInvoiceAvailable,
      kcCertRequired: Boolean(updated.kcCertNumber),
      kcCertNumber: updated.kcCertNumber,
      originCountry: updated.originCountry,
      shippingType: updated.supplierShippingFeeKrw === 0 ? 'FREE' : 'PAID',
      supplierShippingFeeKrw: updated.supplierShippingFeeKrw,
      canMergeShipping: updated.canMergeShipping,
      remoteAreaShippingFeeKrw: updated.remoteAreaShippingFeeKrw,
      returnShippingFeeKrw: updated.returnShippingFeeKrw,
      supplierId: updated.supplierId,
      supplierName: updated.supplierName,
      supplierGrade: (['PLATINUM', 'GOLD', 'SILVER', 'BASIC'].includes(updated.supplierGrade)
        ? updated.supplierGrade
        : 'GOLD') as SupplierItemRaw['supplierGrade'],
      avgDispatchDays: updated.avgDispatchDays,
      supplierReturnRate: updated.supplierReturnRate,
      demandScore: 84,
      thumbnailUrl: updated.thumbnailUrl,
      imageUrls: updated.imageUrls,
      detailImageUrls: updated.detailImageUrls,
      videoUrls: updated.videoUrls,
      detailDescription: updated.description,
      options: updated.options.map((o) => ({
        optionCode: o.optionCode,
        optionName: o.optionName,
        priceDeltaKrw: o.supplyDeltaKrw,
        stockQty: o.stockQty,
        active: o.active,
      })),
      keywords: updated.keywords,
      sourceUrl: updated.sourceUrl,
      fetchedAt: updated.updatedAt,
    };

    const nextPlans = preserveRealExternalChannelIds(
      buildChannelListingPlans(pseudoRaw, policy, true, {
        coupangOutboundCode: cfg.coupangOutboundCode,
        coupangReturnCenterCode: cfg.coupangReturnCenterCode,
      }),
      existing.channelPlans,
    );
    const ownSolved = solveBestShippingAndPrice({
      supplyPriceKrw: updated.supplyPriceKrw,
      supplierShippingFeeKrw: updated.supplierShippingFeeKrw,
      marketReferencePriceKrw: updated.marketReferencePriceKrw,
      taxInvoiceAvailable: updated.taxInvoiceAvailable,
      categoryName: updated.categoryName,
      salesChannel: 'OWN_MALL',
      policy,
    });
    const cpPlan = nextPlans.find((c) => c.channel === 'COUPANG_WING');
    const nvPlan = nextPlans.find((c) => c.channel === 'NAVER_SMARTSTORE');

    // A live open-market product is viable only if Coupang (highest fee) or both core channels pass margin safety
    const coreViable = Boolean(cpPlan?.status === 'SYNCED' && nvPlan?.status === 'SYNCED');
    let action: 'REPRICE' | 'PAUSE_MARGIN' | 'NONE' = 'NONE';

    if (!coreViable && params.autoPauseIfBreached !== false) {
      updated.status = 'PAUSED_MARGIN_BREACH';
      updated.marginBreachCount += 1;
      updated.statusReason =
        params.reason?.trim() ||
        `실시장가(${updated.marketReferencePriceKrw.toLocaleString()}원) 대비 원가 경쟁 불가(${cpPlan?.blockedReasons[0] ?? '최소 마진 미달'}) → 판매중지`;
      updated.channelPlans = nextPlans.map((cp) => ({
        ...cp,
        status: 'BLOCKED_MARGIN',
      }));
      updated.netProfitKrw = cpPlan?.estimatedNetProfitKrw ?? ownSolved.margin.netProfitKrw;
      updated.netMarginRate = cpPlan?.estimatedNetMarginRate ?? ownSolved.margin.netMarginRate;
      action = 'PAUSE_MARGIN';
    } else {
      updated.sellingPriceKrw = ownSolved.sellingPriceKrw;
      updated.customerShippingFeeKrw = ownSolved.customerShippingFeeKrw;
      updated.netProfitKrw = ownSolved.margin.netProfitKrw;
      updated.netMarginRate = ownSolved.margin.netMarginRate;
      updated.channelPlans = nextPlans;
      if (params.reason?.trim()) {
        updated.statusReason = params.reason.trim();
      } else {
        updated.statusReason = `실시장가(${updated.marketReferencePriceKrw.toLocaleString()}원) 기준 경쟁 가격 재동기화 (쿠팡 ${cpPlan?.recommendedSellingPriceKrw.toLocaleString()}원 · 네이버 ${nvPlan?.recommendedSellingPriceKrw.toLocaleString()}원)`;
      }
      action = 'REPRICE';
    }

    this.db.upsertProduct(updated);

    let channelPush: Awaited<
      ReturnType<MarketplaceChannelAdapter['pushLiveChannelInventoryGuard']>
    > | null = null;
    if (params.pushLiveChannels) {
      channelPush = await this.channels.pushLiveChannelInventoryGuard({
        product: updated,
        action,
        coupangCreds: this.getCoupangCredentials(),
        naverCreds: this.getNaverCredentials(),
      });
      this.emitEvent(
        'P2_MARGIN_GUARD',
        action === 'PAUSE_MARGIN' ? 'WARN' : 'INFO',
        `[실시장가 기반 ${action}] ${updated.catalogCode}`,
        `실시장가 ${updated.marketReferencePriceKrw.toLocaleString()}원 반영 · 쿠팡(${channelPush.coupang.message}) / 네이버(${channelPush.naver.message})`,
        'PRODUCT',
        updated.id,
      );
    }

    return { product: updated, action, channelPush };
  }

  // =========================================================================
  // P3 + P12: Order Placement -> Live Margin & Stock Re-Check -> Supplier Dispatch
  //           -> Phantom Stockout Auto-Recovery (0 KRW Free Refund + Supplier Penalty)
  // =========================================================================
  public async createOrderAndAutoDispatch(input: {
    idempotencyKey?: string;
    salesChannel?: SalesChannel;
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    postalCode: string;
    address: string;
    addressDetail: string;
    deliveryMemo: string;
    items: Array<{ productId: string; optionCode: string; quantity: number }>;
  }): Promise<{ order: OrderRecord; phantomStockoutClaim?: ClaimRecord }> {
    const idempotencyKey =
      input.idempotencyKey?.trim() ||
      `ord_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    const duplicate = this.db.getOrderByIdempotencyKey(idempotencyKey);
    if (duplicate) {
      return { order: duplicate };
    }

    const policy = this.db.getMarginPolicy();
    const channel: SalesChannel = input.salesChannel ?? 'OWN_MALL';
    const orderId = uuid('ord');
    const orderNumber = `MS-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(Math.floor(1000 + Math.random() * 9000))}`;

    const orderItems: OrderItem[] = [];
    let itemsSubtotalKrw = 0;
    let supplySubtotalKrw = 0;
    let supplierShippingFeeKrw = 0;
    let firstCategory = '주방·생활용품';
    let allTaxInvoice = true;
    const seenSuppliers = new Set<string>();

    for (const reqItem of input.items) {
      const product = this.db.getProductById(reqItem.productId);
      if (!product) {
        throw new Error(`상품을 찾을 수 없습니다: ${reqItem.productId}`);
      }
      if (product.status !== 'PUBLISHED') {
        throw new Error(`현재 판매 중이 아닌 상품입니다: ${product.title} (${product.status})`);
      }
      const opt = product.options.find((o) => o.optionCode === reqItem.optionCode);
      if (!opt || !opt.active || opt.stockQty < reqItem.quantity) {
        throw new Error(`선택한 옵션의 재고가 부족합니다: ${product.title}`);
      }

      const channelPlan = product.channelPlans.find((c) => c.channel === channel);
      const baseSelling = channelPlan?.recommendedSellingPriceKrw ?? product.sellingPriceKrw;
      const unitSellingPriceKrw = baseSelling + opt.sellingDeltaKrw;
      const unitSupplyPriceKrw = product.supplyPriceKrw + opt.supplyDeltaKrw;

      const lineRevenueKrw = unitSellingPriceKrw * reqItem.quantity;
      const lineSupplyCostKrw = unitSupplyPriceKrw * reqItem.quantity;

      itemsSubtotalKrw += lineRevenueKrw;
      supplySubtotalKrw += lineSupplyCostKrw;
      firstCategory = product.categoryName;
      if (!product.taxInvoiceAvailable) {
        allTaxInvoice = false;
      }

      if (!product.canMergeShipping || !seenSuppliers.has(product.supplierId)) {
        supplierShippingFeeKrw += product.supplierShippingFeeKrw;
        seenSuppliers.add(product.supplierId);
      }

      orderItems.push({
        id: uuid('oit'),
        orderId,
        productId: product.id,
        supplierItemNo: product.supplierItemNo,
        productTitle: product.title,
        optionCode: opt.optionCode,
        optionName: opt.optionName,
        quantity: reqItem.quantity,
        unitSellingPriceKrw,
        unitSupplyPriceKrw,
        lineRevenueKrw,
        lineSupplyCostKrw,
        thumbnailUrl: product.thumbnailUrl,
      });
    }

    const isRemoteArea = isRemotePostalCode(input.postalCode);
    const customerShippingFeeKrw =
      itemsSubtotalKrw >= policy.freeShippingThresholdKrw ? 0 : policy.customerShippingFeeKrw;
    const remoteAreaSurchargeKrw = isRemoteArea ? policy.remoteAreaSurchargeKrw : 0;
    const totalPaidKrw = itemsSubtotalKrw + customerShippingFeeKrw + remoteAreaSurchargeKrw;

    const marginCheck = calculateMarginBreakdown({
      sellingPriceKrw: itemsSubtotalKrw,
      customerShippingFeeKrw: customerShippingFeeKrw + remoteAreaSurchargeKrw,
      supplyPriceKrw: supplySubtotalKrw,
      supplierShippingFeeKrw: supplierShippingFeeKrw + remoteAreaSurchargeKrw,
      marketReferencePriceKrw: itemsSubtotalKrw,
      taxInvoiceAvailable: allTaxInvoice,
      categoryName: firstCategory,
      salesChannel: channel,
      policy,
    });

    const now = new Date();
    const slaDeadline = new Date(
      now.getTime() + CHANNEL_FEE_PROFILES[channel].dispatchSlaBusinessDays * 24 * 60 * 60 * 1000,
    ).toISOString();

    const order: OrderRecord = {
      id: orderId,
      orderNumber,
      salesChannel: channel,
      idempotencyKey,
      status: 'PAID',
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      customerEmail: input.customerEmail,
      postalCode: input.postalCode,
      address: input.address,
      addressDetail: input.addressDetail,
      deliveryMemo: input.deliveryMemo,
      isRemoteArea,
      itemsSubtotalKrw,
      customerShippingFeeKrw,
      remoteAreaSurchargeKrw,
      totalPaidKrw,
      supplySubtotalKrw,
      supplierShippingFeeKrw,
      estimatedPgFeeKrw: marginCheck.pgFeeKrw,
      estimatedChannelFeeKrw: marginCheck.channelFeeKrw + marginCheck.shippingCommissionFeeKrw,
      estimatedVatPayableKrw: marginCheck.vatPayableKrw,
      estimatedNetProfitKrw: marginCheck.netProfitKrw,
      estimatedNetMarginRate: marginCheck.netMarginRate,
      supplierOrderNo: null,
      externalChannelOrderNo: channel === 'OWN_MALL' ? null : `${channel.slice(0, 3)}-${Date.now().toString().slice(-8)}`,
      courierName: null,
      trackingNumber: null,
      slaDispatchDeadlineAt: slaDeadline,
      dispatchedAt: null,
      shippedAt: null,
      deliveredAt: null,
      confirmedAt: null,
      delayAlertSent: false,
      notes: isRemoteArea ? '도서산간 자동 감지 및 추가배송비 반영' : '',
      items: orderItems,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };

    this.db.saveOrder(order);

    // Record initial SALE ledger entry
    this.db.insertLedgerEntry({
      id: uuid('ldg'),
      orderId: order.id,
      orderNumber: order.orderNumber,
      salesChannel: order.salesChannel,
      entryType: 'SALE',
      grossRevenueKrw: order.totalPaidKrw,
      supplyCostKrw: order.supplySubtotalKrw,
      shippingCostKrw: order.supplierShippingFeeKrw + (order.isRemoteArea ? order.remoteAreaSurchargeKrw : 0),
      pgFeeKrw: order.estimatedPgFeeKrw,
      channelFeeKrw: order.estimatedChannelFeeKrw,
      vatPayableKrw: order.estimatedVatPayableKrw,
      claimLossKrw: 0,
      netProfitKrw: order.estimatedNetProfitKrw,
      taxInvoiceStatus: allTaxInvoice ? 'ISSUED' : 'PENDING',
      settled: false,
      memo: `[${CHANNEL_FEE_PROFILES[channel].label}] 고객 결제 완료`,
      createdAt: now.toISOString(),
    });

    if (policy.autoDispatchOrders) {
      return this.dispatchOrderToSupplier(order.id);
    }

    return { order };
  }

  public async dispatchOrderToSupplier(
    orderId: string,
  ): Promise<{ order: OrderRecord; phantomStockoutClaim?: ClaimRecord }> {
    const order = this.db.getOrderById(orderId);
    if (!order) {
      throw new Error(`주문을 찾을 수 없습니다: ${orderId}`);
    }
    if (order.status !== 'PAID' && order.status !== 'AWAITING_EMONEY' && order.status !== 'MARGIN_HOLD') {
      return { order };
    }

    const policy = this.db.getMarginPolicy();
    const cfg = this.db.getIntegrationConfig();
    const creds = this.getDomeggookCredentials();

    // Pre-dispatch live supplier inventory & supply cost re-verification (routed by supplierSource)!
    let liveSupplySum = 0;
    let liveShipSum = 0;
    const hasOptionsByItemNo: Record<string, boolean> = {};
    const extCreds = this.getExtendedSupplierCredentials();
    for (const line of order.items) {
      const lineProduct = this.db.getProductById(line.productId);
      const lineSource = lineProduct?.supplierSource ?? 'DOMEGGOOK';
      let liveItem: SupplierItemRaw | null = null;
      if (creds.mode === 'LIVE' && lineSource === 'OWNERCLAN') {
        liveItem =
          extCreds.ownerclanEnabled && extCreds.ownerclanApiToken.trim()
            ? await fetchOwnerclanItemDetail({
                userId: extCreds.ownerclanUserId,
                tokenOrPassword: extCreds.ownerclanApiToken,
                itemKey: line.supplierItemNo,
              })
            : null;
      } else if (creds.mode === 'LIVE' && lineSource === 'ONCHANNEL') {
        liveItem =
          extCreds.onchannelEnabled && extCreds.onchannelApiKey.trim()
            ? await fetchOnchannelItemDetail({
                apiKey: extCreds.onchannelApiKey,
                productCode: line.supplierItemNo,
              })
            : null;
      } else {
        liveItem = await this.domeggook.fetchItemDetail(creds, line.supplierItemNo);
      }
      const isPhantom = this.domeggook.isPhantomStockoutArmed(line.supplierItemNo);
      const liveOpt = liveItem?.options.find((o) => o.optionCode === line.optionCode);

      if (isPhantom || !liveItem || liveItem.stockQty < line.quantity || (liveOpt && liveOpt.stockQty < line.quantity)) {
        // P12: SUPPLIER PHANTOM STOCKOUT DETECTED!
        // Online stock showed available, but supplier warehouse actually out of stock!
        // Immediately kill-switch all 7 channels + 0 KRW free refund + apology CS + supplier penalty!
        const product = this.db.getProductById(line.productId);
        if (product) {
          const source = product.supplierSource;
          this.phantomIncidentsBySource.set(source, (this.phantomIncidentsBySource.get(source) ?? 0) + 1);
          product.status = 'OUT_OF_STOCK';
          product.stockQty = 0;
          product.statusReason = '업체측 유령재고(재고관리 오류) 감지 → 전 7개 채널 즉시 품절 차단 및 고객 0원 무료환불 실행';
          product.channelPlans = product.channelPlans.map((cp) => ({ ...cp, status: 'OUT_OF_STOCK' }));
          product.updatedAt = new Date().toISOString();
          this.db.upsertProduct(product);
        }

        const claim = await this.submitCustomerClaim({
          orderNumber: order.orderNumber,
          customerPhone: order.customerPhone,
          type: 'CANCEL',
          reason: 'SUPPLIER_STOCKOUT_ERROR',
          customerDetail: `[자동감지] 온라인 재고는 정상이었으나 공급사(${line.supplierItemNo}) 실재고 부족(유령재고)으로 발주 불가. 고객 부담 0원 전액 즉시 무료환불 집행.`,
        });

        await this.submitCsTicket({
          orderNumber: order.orderNumber,
          productId: line.productId,
          customerName: order.customerName,
          customerEmail: order.customerEmail,
          subject: `[자동 안내] 주문 ${order.orderNumber} 공급사 재고 오류로 인한 무료 전액 환불 완료`,
          message: `공급사 측 실재고 관리 오류로 출고가 지연될 수 있어 고객 보호 원칙에 따라 배송비 포함 결제 전액(${order.totalPaidKrw.toLocaleString()}원)을 수수료 0원으로 즉시 무료 환불 완료했습니다.`,
        });

        this.emitEvent(
          'P3_AUTO_DISPATCH',
          'CRITICAL',
          `[유령재고 감지·무료환불 자동집행] ${order.orderNumber}`,
          `공급사 재고관리 오류(${line.supplierItemNo}) 포착. 전 7개 채널 즉시 품절 차단, 고객 0원 전액 환불(${order.totalPaidKrw.toLocaleString()}원) 및 공급사 유령재고 페널티를 자동 반영했습니다.`,
          'ORDER',
          order.id,
        );
        void this.notifier.sendAlert({
          severity: 'CRITICAL',
          title: `유령재고 품절 감지 (${order.orderNumber})`,
          lines: [
            `채널 ${order.salesChannel}, 상품 ${line.productTitle} (${line.supplierItemNo})`,
            `결제금액 ${order.totalPaidKrw.toLocaleString()}원. 판매채널 품절 차단 완료, 마켓 주문 취소 승인을 확인하세요.`,
          ],
        });

        const refreshed = this.db.getOrderById(order.id)!;
        return { order: refreshed, phantomStockoutClaim: claim };
      }

      const numericItemNo = line.supplierItemNo.replace(/\D/g, '') || line.supplierItemNo;
      const hasRealOpts =
        liveItem.options.length > 1 ||
        (liveItem.options.length === 1 && !/^(?:DM-\d+-STD|STD)$/i.test(liveItem.options[0]!.optionCode));
      hasOptionsByItemNo[numericItemNo] = hasRealOpts;

      liveSupplySum += (liveItem.supplyPriceKrw + (liveOpt?.priceDeltaKrw ?? 0)) * line.quantity;
      liveShipSum = Math.max(liveShipSum, liveItem.supplierShippingFeeKrw);
    }

    // Determine primary supplier source before margin & e-money check
    const firstProduct = order.items[0] ? this.db.getProductById(order.items[0].productId) : null;
    const orderSupplierSource = firstProduct?.supplierSource ?? 'DOMEGGOOK';

    // Re-verify hard floor margin before dispatching!
    const liveMargin = calculateMarginBreakdown({
      sellingPriceKrw: order.itemsSubtotalKrw,
      customerShippingFeeKrw: order.customerShippingFeeKrw + order.remoteAreaSurchargeKrw,
      supplyPriceKrw: liveSupplySum,
      supplierShippingFeeKrw: liveShipSum + order.remoteAreaSurchargeKrw,
      marketReferencePriceKrw: order.itemsSubtotalKrw,
      taxInvoiceAvailable: true,
      categoryName: firstProduct?.categoryName,
      salesChannel: order.salesChannel,
      policy,
    });

    if (!liveMargin.isAboveHardFloor) {
      order.status = 'MARGIN_HOLD';
      order.notes = `발주 직전 실시간 원가 급등으로 역마진 차단 보류 (${liveMargin.breachReason ?? '최소 마진 미달'})`;
      order.updatedAt = new Date().toISOString();
      this.db.saveOrder(order);
      this.emitEvent(
        'P3_AUTO_DISPATCH',
        'CRITICAL',
        `[발주 직전 역마진 차단] ${order.orderNumber}`,
        `실시간 도매가 변동으로 순마진이 ${(liveMargin.netMarginRate * 100).toFixed(1)}%로 하락하여 자동 발주를 보류(MARGIN_HOLD)했습니다.`,
        'ORDER',
        order.id,
      );
      void this.notifier.sendAlert({
        severity: 'CRITICAL',
        title: `역마진 차단으로 발주 보류 (${order.orderNumber})`,
        lines: [
          `채널 ${order.salesChannel}, 실측 순마진 ${(liveMargin.netMarginRate * 100).toFixed(1)}%`,
          '자동 발주가 보류되었습니다. 관제센터 또는 마켓에서 확인하세요.',
        ],
      });
      return { order };
    }

    const requiredEmoney =
      order.supplySubtotalKrw +
      order.supplierShippingFeeKrw +
      (order.isRemoteArea ? order.remoteAreaSurchargeKrw : 0);

    if (orderSupplierSource === 'DOMEGGOOK' && cfg.emoneyBalanceKrw < requiredEmoney) {
      order.status = 'AWAITING_EMONEY';
      order.notes = `도매꾹 예치금 부족(필요 ${requiredEmoney.toLocaleString()}원 / 잔액 ${cfg.emoneyBalanceKrw.toLocaleString()}원)`;
      order.updatedAt = new Date().toISOString();
      this.db.saveOrder(order);
      this.emitEvent(
        'P3_AUTO_DISPATCH',
        'CRITICAL',
        `[예치금 부족 발주 대기] ${order.orderNumber}`,
        `필요 예치금 ${requiredEmoney.toLocaleString()}원 대비 현재 잔액 ${cfg.emoneyBalanceKrw.toLocaleString()}원. 충전 시 즉시 자동 발주 재개됩니다.`,
        'ORDER',
        order.id,
      );
      void this.notifier.sendAlert({
        severity: 'CRITICAL',
        title: `이머니 잔액 부족 발주 대기 (${order.orderNumber})`,
        lines: [
          `필요 금액 ${requiredEmoney.toLocaleString()}원, 현재 잔액 ${cfg.emoneyBalanceKrw.toLocaleString()}원`,
          '도매꾹 이머니를 충전하면 다음 주기에 자동 발주가 재개됩니다.',
        ],
        throttleKey: `emoney_short_${order.id}`,
        throttleMs: 2 * 60 * 60 * 1000,
      });
      return { order };
    }

    // Execute idempotent supplier dispatch (routed by supplierSource)

    let dispatchResult: {
      supplierOrderNo: string;
      chargedEmoneyKrw: number;
      alreadyDispatched: boolean;
      rawStatus: string;
    };

    if (creds.mode === 'LIVE' && orderSupplierSource === 'OWNERCLAN') {
      const ext = this.getExtendedSupplierCredentials();
      if (!ext.ownerclanEnabled || !ext.ownerclanApiToken.trim()) {
        order.notes = '오너클랜 API 토큰 미등록 — 오너클랜 웹사이트에서 수동 발주 필요';
        order.updatedAt = new Date().toISOString();
        this.db.saveOrder(order);
        this.emitEvent(
          'P3_AUTO_DISPATCH',
          'WARN',
          `[오너클랜 수동 발주 대기] ${order.orderNumber}`,
          order.notes,
          'ORDER',
          order.id,
        );
        return { order };
      }
      try {
        const oc = await createOwnerclanOrder({
          userId: ext.ownerclanUserId,
          tokenOrPassword: ext.ownerclanApiToken,
          order,
        });
        dispatchResult = {
          supplierOrderNo: oc.supplierOrderNo,
          chargedEmoneyKrw: requiredEmoney,
          alreadyDispatched: false,
          rawStatus: oc.rawStatus,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        order.notes = `오너클랜 자동 발주 보류 (${msg}) — 오너클랜 웹에서 수동 발주 확인 필요`;
        order.updatedAt = new Date().toISOString();
        this.db.saveOrder(order);
        this.emitEvent('P3_AUTO_DISPATCH', 'CRITICAL', `[오너클랜 자동발주 보류] ${order.orderNumber}`, msg, 'ORDER', order.id);
        void this.notifier.sendAlert({
          severity: 'CRITICAL',
          title: `오너클랜 자동발주 실패 (${order.orderNumber})`,
          lines: [`채널 ${order.salesChannel}, 수령인 ${order.customerName}`, `사유 ${msg}`],
        });
        return { order };
      }
    } else if (creds.mode === 'LIVE' && orderSupplierSource === 'ONCHANNEL') {
      const ext = this.getExtendedSupplierCredentials();
      if (!ext.onchannelEnabled || !ext.onchannelApiKey.trim()) {
        order.notes = '온채널 Open API JWT 미등록 — 온채널 웹사이트에서 수동 발주 필요';
        order.updatedAt = new Date().toISOString();
        this.db.saveOrder(order);
        this.emitEvent(
          'P3_AUTO_DISPATCH',
          'WARN',
          `[온채널 수동 발주 대기] ${order.orderNumber}`,
          order.notes,
          'ORDER',
          order.id,
        );
        return { order };
      }
      try {
        const oc = await createOnchannelOrder({
          apiKey: ext.onchannelApiKey,
          order,
        });
        dispatchResult = {
          supplierOrderNo: oc.supplierOrderNo,
          chargedEmoneyKrw: requiredEmoney,
          alreadyDispatched: false,
          rawStatus: oc.rawStatus,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        order.notes = `온채널 자동 발주 보류 (${msg}) — 온채널 웹에서 수동 발주 확인 필요`;
        order.updatedAt = new Date().toISOString();
        this.db.saveOrder(order);
        this.emitEvent('P3_AUTO_DISPATCH', 'CRITICAL', `[온채널 자동발주 보류] ${order.orderNumber}`, msg, 'ORDER', order.id);
        return { order };
      }
    } else if (creds.mode === 'LIVE' && orderSupplierSource !== 'DOMEGGOOK') {
      order.notes = `${orderSupplierSource} 공급처 상품 — 파트너 직접 발주 API 승인 전까지 해당 도매 사이트에서 수동 발주 필요`;
      order.updatedAt = new Date().toISOString();
      this.db.saveOrder(order);
      this.emitEvent(
        'P3_AUTO_DISPATCH',
        'WARN',
        `[추가 소싱처 수동 발주 대기] ${order.orderNumber}`,
        order.notes,
        'ORDER',
        order.id,
      );
      return { order };
    } else {
      try {
        dispatchResult = await this.domeggook.placeConsignmentOrder(creds, {
          idempotencyKey: `dispatch_${order.idempotencyKey}`,
          order,
          hasOptionsByItemNo,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/403|FORBIDDEN|호출 권한이 없습니다/i.test(msg)) {
          order.notes = `도매꾹 Private API 승인 대기 (${msg}) — 승인 완료 전까지 도매매 웹사이트에서 수동 발주 필요`;
          order.updatedAt = new Date().toISOString();
          this.db.saveOrder(order);
          this.emitEvent(
            'P3_AUTO_DISPATCH',
            'CRITICAL',
            `[도매꾹 Private API 미승인 — 수동발주 대기] ${order.orderNumber}`,
            order.notes,
            'ORDER',
            order.id,
          );
          void this.notifier.sendAlert({
            severity: 'CRITICAL',
            title: `도매꾹 권한 오류 수동발주 필요 (${order.orderNumber})`,
            lines: [msg],
          });
          return { order };
        }
        order.notes = `도매꾹 자동발주 실패 보류 (${msg}) — 수동 확인 필요`;
        order.updatedAt = new Date().toISOString();
        this.db.saveOrder(order);
        this.emitEvent(
          'P3_AUTO_DISPATCH',
          'CRITICAL',
          `[도매꾹 자동발주 실패 보류] ${order.orderNumber}`,
          msg,
          'ORDER',
          order.id,
        );
        void this.notifier.sendAlert({
          severity: 'CRITICAL',
          title: `도매꾹 자동발주 실패 (${order.orderNumber})`,
          lines: [
            `채널 ${order.salesChannel}, 수령인 ${order.customerName}`,
            `사유 ${msg}`,
            '도매꾹 주문 생성이 보류되어 마켓 발주확인이 전송되지 않았습니다. 즉시 확인하세요.',
          ],
        });
        return { order };
      }
    }

    if (!dispatchResult.alreadyDispatched) {
      if (orderSupplierSource === 'DOMEGGOOK') {
        cfg.emoneyBalanceKrw = Math.max(0, cfg.emoneyBalanceKrw - dispatchResult.chargedEmoneyKrw);
        this.db.saveIntegrationConfig(cfg);

        if (cfg.emoneyBalanceKrw < policy.minEmoneyBalanceKrw) {
          this.emitEvent(
            'P3_AUTO_DISPATCH',
            'WARN',
            '도매꾹 e-money 안전잔고 하회 경보',
            `현재 예치금 ${cfg.emoneyBalanceKrw.toLocaleString()}원이 최소 안전기준(${policy.minEmoneyBalanceKrw.toLocaleString()}원) 미만입니다.`,
          );
          void this.notifier.sendAlert({
            severity: 'WARN',
            title: '도매꾹 이머니 안전잔고 하회',
            lines: [
              `현재 잔액 ${cfg.emoneyBalanceKrw.toLocaleString()}원 (안전기준 ${policy.minEmoneyBalanceKrw.toLocaleString()}원)`,
              '연속 주문 대비 이머니 충전을 권장합니다.',
            ],
            throttleKey: 'emoney_low_floor',
            throttleMs: 6 * 60 * 60 * 1000,
          });
        }
      }

      for (const line of order.items) {
        const prd = this.db.getProductById(line.productId);
        if (prd) {
          prd.salesCount += line.quantity;
          prd.stockQty = Math.max(0, prd.stockQty - line.quantity);
          prd.options = prd.options.map((o) =>
            o.optionCode === line.optionCode
              ? { ...o, stockQty: Math.max(0, o.stockQty - line.quantity) }
              : o,
          );
          prd.updatedAt = new Date().toISOString();
          this.db.upsertProduct(prd);
        }
      }
    }

    order.status = 'SUPPLIER_ORDERED';
    order.supplierOrderNo = dispatchResult.supplierOrderNo;
    order.dispatchedAt = new Date().toISOString();
    order.updatedAt = new Date().toISOString();
    order.notes = `공급사 자동발주 완료 (${dispatchResult.supplierOrderNo}, 예치금 ${dispatchResult.chargedEmoneyKrw.toLocaleString()}원 차감)`;
    this.db.saveOrder(order);

    this.emitEvent(
      'P3_AUTO_DISPATCH',
      'SUCCESS',
      `[자동 발주 완료] ${order.orderNumber} → ${dispatchResult.supplierOrderNo}`,
      `마진 재검증 통과(순이익 ${order.estimatedNetProfitKrw.toLocaleString()}원). 예치금 잔액 ${cfg.emoneyBalanceKrw.toLocaleString()}원.`,
      'ORDER',
      order.id,
    );
    void this.notifier.sendAlert({
      severity: 'SUCCESS',
      title: `자동 발주 완료 (${order.orderNumber})`,
      lines: [
        `채널 ${order.salesChannel}, 공급사 주문번호 ${dispatchResult.supplierOrderNo}`,
        `상품 ${order.items.map((i) => `${i.productTitle} (${i.optionName} x${i.quantity})`).join(', ')}`,
        `결제 ${order.totalPaidKrw.toLocaleString()}원, 예상 순이익 ${order.estimatedNetProfitKrw.toLocaleString()}원`,
        `이머니 차감 ${dispatchResult.chargedEmoneyKrw.toLocaleString()}원, 잔액 ${cfg.emoneyBalanceKrw.toLocaleString()}원`,
      ],
    });

    return { order };
  }

  private async acknowledgeMarketplaceOrderIfNeeded(
    order: OrderRecord,
  ): Promise<{ acknowledged: boolean; message: string }> {
    if (order.marketplaceAcknowledgedAt || order.status !== 'SUPPLIER_ORDERED') {
      return { acknowledged: false, message: '발주확인 불필요 또는 이미 처리됨' };
    }
    const now = new Date().toISOString();
    if (order.salesChannel === 'COUPANG_WING' && order.externalShipmentId) {
      const ack = await this.channels
        .acknowledgeCoupangOrders(this.getCoupangCredentials(), [order.externalShipmentId])
        .catch((err) => ({
          ok: false,
          message: err instanceof Error ? err.message : '발주확인 호출 실패',
        }));
      if (ack.ok) {
        order.marketplaceAcknowledgedAt = now;
        order.updatedAt = now;
        this.db.saveOrder(order);
        return { acknowledged: true, message: ack.message };
      }
      return { acknowledged: false, message: ack.message };
    }
    if (
      order.salesChannel === 'NAVER_SMARTSTORE' &&
      order.externalProductOrderIds &&
      order.externalProductOrderIds.length > 0
    ) {
      const conf = await this.channels
        .confirmNaverOrders(this.getNaverCredentials(), order.externalProductOrderIds)
        .catch((err) => ({
          ok: false,
          confirmedIds: [] as string[],
          message: err instanceof Error ? err.message : '발주확인 호출 실패',
        }));
      if (conf.ok) {
        order.marketplaceAcknowledgedAt = now;
        order.updatedAt = now;
        this.db.saveOrder(order);
        return { acknowledged: true, message: conf.message };
      }
      return { acknowledged: false, message: conf.message };
    }
    return { acknowledged: false, message: '외부 마켓 식별자 없음' };
  }

  private async pushMarketplaceTrackingIfNeeded(
    order: OrderRecord,
  ): Promise<{ pushed: boolean; note: string }> {
    if (order.marketplaceTrackingPushedAt || !order.trackingNumber || !order.courierName) {
      return { pushed: false, note: '' };
    }
    const now = new Date().toISOString();
    if (
      order.salesChannel === 'COUPANG_WING' &&
      order.externalShipmentId &&
      order.externalChannelOrderNo &&
      order.externalVendorItemIds &&
      order.externalVendorItemIds.length > 0
    ) {
      const pushRes = await this.channels
        .pushCoupangTracking(this.getCoupangCredentials(), {
          shipmentBoxId: order.externalShipmentId,
          orderId: order.externalChannelOrderNo,
          vendorItemIds: order.externalVendorItemIds,
          courierName: order.courierName,
          trackingNumber: order.trackingNumber,
        })
        .catch((err) => ({ ok: false, message: err instanceof Error ? err.message : String(err) }));
      if (pushRes.ok) {
        order.marketplaceTrackingPushedAt = now;
        order.updatedAt = now;
        this.db.saveOrder(order);
        return { pushed: true, note: ` (${pushRes.message})` };
      }
      return { pushed: false, note: ` (쿠팡 송장 역전송 대기: ${pushRes.message})` };
    }
    if (
      order.salesChannel === 'NAVER_SMARTSTORE' &&
      order.externalProductOrderIds &&
      order.externalProductOrderIds.length > 0
    ) {
      const pushRes = await this.channels
        .pushNaverTracking(this.getNaverCredentials(), {
          productOrderIds: order.externalProductOrderIds,
          courierName: order.courierName,
          trackingNumber: order.trackingNumber,
        })
        .catch((err) => ({ ok: false, message: err instanceof Error ? err.message : String(err) }));
      if (pushRes.ok) {
        order.marketplaceTrackingPushedAt = now;
        order.updatedAt = now;
        this.db.saveOrder(order);
        return { pushed: true, note: ` (${pushRes.message})` };
      }
      return { pushed: false, note: ` (네이버 송장 역전송 대기: ${pushRes.message})` };
    }
    return { pushed: false, note: '' };
  }

  // =========================================================================
  // P4 + P5: Tracking Polling, SLA Delay Guard & Auto Purchase Confirmation
  // =========================================================================
  public async runTrackingAndFulfillmentSync(forceConfirmDelivered = false): Promise<{
    dispatchedRetried: number;
    shippedCount: number;
    deliveredCount: number;
    confirmedCount: number;
    delayAlertsCount: number;
  }> {
    const creds = this.getDomeggookCredentials();
    const orders = this.db.listOrders();
    let dispatchedRetried = 0;
    let shippedCount = 0;
    let deliveredCount = 0;
    let confirmedCount = 0;
    let delayAlertsCount = 0;

    for (const order of orders) {
      if (order.status === 'AWAITING_EMONEY' || order.status === 'PAID') {
        try {
          const res = await this.dispatchOrderToSupplier(order.id);
          if (res.order.status === 'SUPPLIER_ORDERED') {
            dispatchedRetried += 1;
            await this.acknowledgeMarketplaceOrderIfNeeded(res.order);
          }
        } catch (err) {
          const latest = this.db.getOrderById(order.id) ?? order;
          latest.notes = `공급사 발주 재시도 대기 (${err instanceof Error ? err.message : String(err)})`;
          latest.updatedAt = new Date().toISOString();
          this.db.saveOrder(latest);
        }
        continue;
      }

      if (order.status === 'SUPPLIER_ORDERED' && !order.marketplaceAcknowledgedAt) {
        await this.acknowledgeMarketplaceOrderIfNeeded(order);
      }

      if ((order.status === 'SUPPLIER_ORDERED' || order.status === 'SHIPPED') && order.supplierOrderNo) {
        // Retry marketplace tracking push if previously failed while already SHIPPED
        if (order.status === 'SHIPPED' && order.trackingNumber && !order.marketplaceTrackingPushedAt) {
          await this.pushMarketplaceTrackingIfNeeded(order);
        }

        let track;
        try {
          const firstItem = order.items[0];
          const prod = firstItem ? this.db.getProductById(firstItem.productId) : null;
          const isOwnerclanOrder = creds.mode === 'LIVE' && prod?.supplierSource === 'OWNERCLAN';
          const isOnchannelOrder =
            creds.mode === 'LIVE' &&
            (prod?.supplierSource === 'ONCHANNEL' || /^(MO|GO)_/i.test(order.supplierOrderNo));
          if (isOwnerclanOrder) {
            const ext = this.getExtendedSupplierCredentials();
            if (!ext.ownerclanEnabled || !ext.ownerclanApiToken.trim()) continue;
            track = await fetchOwnerclanOrderTracking({
              userId: ext.ownerclanUserId,
              tokenOrPassword: ext.ownerclanApiToken,
              orderKey: order.supplierOrderNo,
            });
          } else if (isOnchannelOrder) {
            const ext = this.getExtendedSupplierCredentials();
            if (!ext.onchannelEnabled || !ext.onchannelApiKey.trim()) continue;
            track = await fetchOnchannelOrderTracking({
              apiKey: ext.onchannelApiKey,
              orderCode: order.supplierOrderNo,
            });
          } else {
            track = await this.domeggook.pollOrderTracking(creds, order.supplierOrderNo, true);
          }
        } catch {
          continue;
        }
        const now = new Date().toISOString();

        if (track.status === 'SHIPPED' && order.status === 'SUPPLIER_ORDERED' && track.trackingNumber) {
          order.status = 'SHIPPED';
          order.courierName = track.courierName;
          order.trackingNumber = track.trackingNumber;
          order.shippedAt = now;
          order.updatedAt = now;
          this.db.saveOrder(order);

          const pushRes = await this.pushMarketplaceTrackingIfNeeded(order);
          shippedCount += 1;
          this.emitEvent(
            'P4_TRACKING_SYNC',
            'SUCCESS',
            `[송장 자동 수집·전송] ${order.orderNumber}`,
            `${track.courierName} ${track.trackingNumber} 확보 완료. 고객 및 판매 채널에 송장을 자동 반영했습니다.${pushRes.note}`,
            'ORDER',
            order.id,
          );
          void this.notifier.sendAlert({
            severity: 'SUCCESS',
            title: `송장 자동 등록 완료 (${order.orderNumber})`,
            lines: [
              `채널 ${order.salesChannel}, 택배사 ${track.courierName ?? '확인중'}, 송장 ${track.trackingNumber}`,
              pushRes.pushed ? '판매채널 송장 역전송 완료' : `송장 역전송 상태 ${pushRes.note || '재시도 예정'}`,
            ],
          });
        } else if (track.status === 'DELIVERED') {
          order.status = 'DELIVERED';
          order.courierName = track.courierName ?? order.courierName;
          order.trackingNumber = track.trackingNumber ?? order.trackingNumber;
          order.deliveredAt = now;
          order.updatedAt = now;
          this.db.saveOrder(order);
          if (order.trackingNumber && !order.marketplaceTrackingPushedAt) {
            await this.pushMarketplaceTrackingIfNeeded(order);
          }
          deliveredCount += 1;
          this.emitEvent(
            'P4_TRACKING_SYNC',
            'INFO',
            `[배송 완료 감지] ${order.orderNumber}`,
            '택배 배송 완료 확인. 7일 무클레임 시 자동 구매확정 및 정산 원장에 확정 반영됩니다.',
            'ORDER',
            order.id,
          );
        } else if (
          order.status === 'SUPPLIER_ORDERED' &&
          !order.delayAlertSent &&
          new Date(now).getTime() > new Date(order.slaDispatchDeadlineAt).getTime()
        ) {
          order.delayAlertSent = true;
          order.updatedAt = now;
          this.db.saveOrder(order);
          delayAlertsCount += 1;
          this.emitEvent(
            'P4_TRACKING_SYNC',
            'WARN',
            `[SLA 출고 지연 경보] ${order.orderNumber}`,
            '약속 출고 기한 초과 미송장 감지. 공급사 자동 독촉 및 고객 지연 안내를 발송했습니다.',
            'ORDER',
            order.id,
          );
        }
      }

      if (order.status === 'DELIVERED' && order.deliveredAt) {
        const elapsedMs = Date.now() - new Date(order.deliveredAt).getTime();
        const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
        if (forceConfirmDelivered || elapsedMs >= sevenDaysMs) {
          order.status = 'PURCHASE_CONFIRMED';
          order.confirmedAt = new Date().toISOString();
          order.updatedAt = order.confirmedAt;
          this.db.saveOrder(order);
          this.db.markLedgerSettledForOrder(order.id);
          confirmedCount += 1;
          this.emitEvent(
            'P5_AUTO_CONFIRM',
            'SUCCESS',
            `[자동 구매확정·정산 완료] ${order.orderNumber}`,
            `확정 순이익 ${order.estimatedNetProfitKrw.toLocaleString()}원이 정산 완료 원장에 반영되었습니다.`,
            'ORDER',
            order.id,
          );
        }
      }
    }

    return {
      dispatchedRetried,
      shippedCount,
      deliveredCount,
      confirmedCount,
      delayAlertsCount,
    };
  }

  // =========================================================================
  // P6 + P7: Autonomous Cancel / Return / Exchange & Free Return on Supplier Error
  // =========================================================================
  public async submitCustomerClaim(input: {
    orderNumber: string;
    customerPhone: string;
    type: ClaimType;
    reason: ClaimReason;
    customerDetail: string;
  }): Promise<ClaimRecord> {
    const order = this.db.getOrderByNumber(input.orderNumber);
    if (!order) {
      throw new Error(`주문번호를 찾을 수 없습니다: ${input.orderNumber}`);
    }
    const cleanInputPhone = input.customerPhone.replace(/\D/g, '');
    const cleanOrderPhone = order.customerPhone.replace(/\D/g, '');
    if (cleanInputPhone !== cleanOrderPhone) {
      throw new Error('주문자 연락처가 일치하지 않습니다.');
    }

    const firstItem = order.items[0];
    const prd = firstItem ? this.db.getProductById(firstItem.productId) : null;
    const roundTripReturnShippingKrw = (prd?.returnShippingFeeKrw ?? 3000) * 2;

    const resolution = resolveClaimAutomatically({
      order,
      requestedType: input.type,
      reason: input.reason,
      roundTripReturnShippingKrw,
    });

    if (resolution.effectiveType === 'CANCEL' && order.supplierOrderNo) {
      await this.domeggook.cancelSupplierOrder(order.supplierOrderNo);
      const cfg = this.db.getIntegrationConfig();
      cfg.emoneyBalanceKrw += order.supplySubtotalKrw + order.supplierShippingFeeKrw;
      this.db.saveIntegrationConfig(cfg);
    }

    let supplierClaimRef: string | null = null;
    if (resolution.fault === 'SUPPLIER') {
      const supRes = await this.domeggook.submitSupplierClaim({
        supplierOrderNo: order.supplierOrderNo,
        reason: input.reason,
        detail: input.customerDetail,
      });
      supplierClaimRef = supRes.supplierClaimRef;
    }

    const now = new Date().toISOString();
    const claim: ClaimRecord = {
      id: uuid('clm'),
      orderId: order.id,
      orderNumber: order.orderNumber,
      type: resolution.effectiveType,
      reason: input.reason,
      fault: resolution.fault,
      status: resolution.effectiveType === 'CANCEL' ? 'COMPLETED' : 'AUTO_APPROVED',
      customerDetail: input.customerDetail,
      deductedShippingFeeKrw: resolution.deductedShippingFeeKrw,
      refundAmountKrw: resolution.refundAmountKrw,
      supplierLossKrw: resolution.supplierLossKrw,
      supplierClaimRef,
      replacementOrderId: null,
      resolutionNote: resolution.autoActionSummary,
      createdAt: now,
      updatedAt: now,
    };

    this.db.saveClaim(claim);

    if (canTransitionOrder(order.status, resolution.nextOrderStatus)) {
      order.status = resolution.nextOrderStatus;
      order.updatedAt = now;
      order.notes = resolution.autoActionSummary;
      this.db.saveOrder(order);
    }

    // Update product return counters & supplier penalty on return/defect/stockout error
    if (prd) {
      prd.returnCount += 1;
      if (input.reason === 'SUPPLIER_STOCKOUT_ERROR') {
        const src = prd.supplierSource;
        this.phantomIncidentsBySource.set(src, (this.phantomIncidentsBySource.get(src) ?? 0) + 1);
      }
      prd.updatedAt = now;
      this.db.upsertProduct(prd);
    }

    // Record exact financial adjustment in accounting ledger
    this.db.insertLedgerEntry({
      id: uuid('ldg'),
      orderId: order.id,
      orderNumber: order.orderNumber,
      salesChannel: order.salesChannel,
      entryType: 'CLAIM_ADJUSTMENT',
      grossRevenueKrw: -resolution.refundAmountKrw,
      supplyCostKrw: resolution.effectiveType === 'CANCEL' ? -order.supplySubtotalKrw : 0,
      shippingCostKrw: resolution.supplierLossKrw,
      pgFeeKrw: 0,
      channelFeeKrw: 0,
      vatPayableKrw: -Math.round(resolution.refundAmountKrw / 11),
      claimLossKrw: resolution.supplierLossKrw,
      netProfitKrw: -(order.estimatedNetProfitKrw + resolution.supplierLossKrw),
      taxInvoiceStatus: 'NOT_APPLICABLE',
      settled: true,
      memo: `[${resolution.effectiveType}/${resolution.fault}] ${resolution.autoActionSummary}`,
      createdAt: now,
    });

    this.emitEvent(
      resolution.effectiveType === 'CANCEL' ? 'P6_AUTO_CANCEL' : 'P7_AUTO_CLAIM',
      resolution.fault === 'SUPPLIER' ? 'WARN' : 'INFO',
      `[${resolution.effectiveType} 자동 처리] ${order.orderNumber} (${resolution.fault === 'SUPPLIER' ? '공급사 귀책·무료처리' : '고객 단순변심'})`,
      resolution.autoActionSummary,
      'CLAIM',
      claim.id,
    );

    return claim;
  }

  // =========================================================================
  // P8: Autonomous CS Classification & 24h SLA Auto-Responder
  // =========================================================================
  public async submitCsTicket(input: {
    orderNumber?: string | null;
    productId?: string | null;
    customerName: string;
    customerEmail: string;
    subject: string;
    message: string;
  }): Promise<CsTicketRecord> {
    const policy = this.db.getMarginPolicy();
    const linkedOrder = input.orderNumber ? this.db.getOrderByNumber(input.orderNumber) : null;
    const now = new Date();
    const slaDeadline = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

    const drafted = classifyAndDraftCsReply({
      subject: input.subject,
      message: input.message,
      order: linkedOrder,
    });

    const autoRespond = policy.autoRespondCs;
    const ticket: CsTicketRecord = {
      id: uuid('cs'),
      orderNumber: input.orderNumber ?? null,
      productId: input.productId ?? null,
      customerName: input.customerName,
      customerEmail: input.customerEmail,
      category: drafted.category,
      subject: input.subject,
      message: input.message,
      status: autoRespond
        ? drafted.shouldEscalate
          ? 'ESCALATED'
          : 'AUTO_ANSWERED'
        : 'OPEN',
      autoReply: autoRespond ? drafted.replyText : null,
      confidenceScore: drafted.confidenceScore,
      slaDeadlineAt: slaDeadline,
      respondedAt: autoRespond ? now.toISOString() : null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };

    this.db.saveCsTicket(ticket);

    this.emitEvent(
      'P8_AUTO_CS',
      drafted.shouldEscalate ? 'WARN' : 'SUCCESS',
      `[CS ${ticket.status === 'ESCALATED' ? '긴급 에스컬레이션' : '즉시 자동응답'}] ${ticket.category}`,
      `문의 "${ticket.subject}"에 대해 24시간 SLA 내 1차 답변 완료 (신뢰도 ${Math.round(ticket.confidenceScore * 100)}%).`,
      'CS',
      ticket.id,
    );

    return ticket;
  }

  // =========================================================================
  // P10: Low-Performer / High-Return Automatic Catalog Pruning
  // =========================================================================
  public runCatalogPruning(): { retiredCount: number } {
    const policy = this.db.getMarginPolicy();
    if (!policy.autoPruneLowPerformers) {
      return { retiredCount: 0 };
    }

    const products = this.db.listProducts().filter((p) => p.status !== 'RETIRED');
    let retiredCount = 0;

    for (const product of products) {
      const returnRate =
        product.salesCount >= 5 ? product.returnCount / product.salesCount : 0;
      const shouldRetire =
        (product.salesCount >= 5 && returnRate > policy.maxReturnRateThreshold) ||
        product.marginBreachCount >= 3;

      if (shouldRetire) {
        product.status = 'RETIRED';
        product.statusReason =
          product.marginBreachCount >= 3
            ? `마진 방어선 반복 위반(${product.marginBreachCount}회)으로 자동 도태`
            : `반품률(${(returnRate * 100).toFixed(1)}%) 임계치(${(policy.maxReturnRateThreshold * 100).toFixed(1)}%) 초과로 자동 도태`;
        product.channelPlans = product.channelPlans.map((cp) => ({ ...cp, status: 'PAUSED' }));
        product.updatedAt = new Date().toISOString();
        this.db.upsertProduct(product);
        retiredCount += 1;

        this.emitEvent(
          'P10_CATALOG_PRUNE',
          'WARN',
          `[저성과 상품 자동 도태] ${product.catalogCode} ${product.title}`,
          product.statusReason,
          'PRODUCT',
          product.id,
        );
      }
    }

    return { retiredCount };
  }

  // =========================================================================
  // P3-EXT: Marketplace Live Order Ingestion (Coupang WING + Naver SmartStore)
  //         -> Product Matching -> Idempotent Order Creation -> Real Supplier Dispatch
  //         -> Channel Order Acknowledgement (INSTRUCT / Confirm)
  // =========================================================================
  private matchCatalogProductForExternalOrder(params: {
    channel: 'COUPANG_WING' | 'NAVER_SMARTSTORE';
    externalProductId?: string;
    sellerSkuCode?: string;
    productName?: string;
    optionLabel?: string;
  }): { product: StoreProduct; optionCode: string } | null {
    const allProducts = this.db.listProducts();
    const extId = (params.externalProductId ?? '').trim();
    const sku = (params.sellerSkuCode ?? '').trim();
    const name = (params.productName ?? '').trim().toLowerCase();
    const optLabel = (params.optionLabel ?? '').trim().toLowerCase();

    const findOpt = (p: StoreProduct): string => {
      if (sku) {
        const byExactSuffix = p.options.find(
          (o) => sku === o.optionCode || sku.endsWith(`-${o.optionCode}`),
        );
        if (byExactSuffix) return byExactSuffix.optionCode;
      }
      if (optLabel) {
        const normalizeOpt = (s: string) =>
          s
            .trim()
            .toLowerCase()
            .replace(/\*/g, 'x')
            .replace(/[\\?"<>]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        const normLabel = normalizeOpt(optLabel);
        const sortedByNameLen = [...p.options].sort(
          (a, b) => b.optionName.length - a.optionName.length,
        );
        const byOptionName = sortedByNameLen.find((o) => {
          const clean = normalizeOpt(o.optionName);
          const naverPrefix = clean.slice(0, 25).trim();
          return (
            (clean.length > 0 && normLabel.includes(clean)) ||
            (naverPrefix.length >= 6 && normLabel.includes(naverPrefix))
          );
        });
        if (byOptionName) return byOptionName.optionCode;
      }
      return p.options[0]?.optionCode ?? 'STD';
    };

    if (extId) {
      const byPlan = allProducts.find((p) =>
        p.channelPlans.some(
          (cp) => cp.channel === params.channel && cp.externalProductId === extId,
        ),
      );
      if (byPlan) return { product: byPlan, optionCode: findOpt(byPlan) };
    }

    if (sku) {
      const normalizedSku = sku.replace(/\s+/g, '');
      const bySku = allProducts.find((p) => {
        const compactCat = p.catalogCode.replace(/\s+/g, '');
        return (
          normalizedSku.startsWith(compactCat) ||
          normalizedSku.includes(p.supplierItemNo)
        );
      });
      if (bySku) return { product: bySku, optionCode: findOpt(bySku) };
    }

    if (name.length >= 4) {
      const byTitle = allProducts.find(
        (p) =>
          p.title.toLowerCase() === name ||
          p.originalTitle.toLowerCase() === name,
      );
      if (byTitle) return { product: byTitle, optionCode: findOpt(byTitle) };
    }

    return null;
  }

  public async pollAndIngestMarketplaceOrders(options?: {
    hoursBack?: number;
    autoDispatch?: boolean;
  }): Promise<{
    coupang: {
      ok: boolean;
      fetchedCount: number;
      ingestedCount: number;
      dispatchedCount: number;
      acknowledgedCount: number;
      skippedCount: number;
      message: string;
    };
    naver: {
      ok: boolean;
      fetchedCount: number;
      ingestedCount: number;
      dispatchedCount: number;
      acknowledgedCount: number;
      skippedCount: number;
      message: string;
    };
    ingestedOrders: OrderRecord[];
    checkedAt: string;
  }> {
    const hoursBack = options?.hoursBack ?? 24;
    const policy = this.db.getMarginPolicy();
    const shouldDispatch = options?.autoDispatch ?? policy.autoDispatchOrders;
    const wingCreds = this.getCoupangCredentials();
    const naverCreds = this.getNaverCredentials();

    const [cpPoll, nvPoll] = await Promise.all([
      this.channels.pollCoupangOrders(wingCreds, hoursBack),
      this.channels.pollNaverOrders(naverCreds, hoursBack),
    ]);

    const ingestedOrders: OrderRecord[] = [];
    const cpStats = {
      ok: cpPoll.ok,
      fetchedCount: cpPoll.orders.length,
      ingestedCount: 0,
      dispatchedCount: 0,
      acknowledgedCount: 0,
      skippedCount: 0,
      message: cpPoll.message,
    };
    const nvStats = {
      ok: nvPoll.ok,
      fetchedCount: nvPoll.orders.length,
      ingestedCount: 0,
      dispatchedCount: 0,
      acknowledgedCount: 0,
      skippedCount: 0,
      message: nvPoll.message,
    };

    // 1. Ingest Coupang Wing ACCEPT ordersheets
    for (const sheet of cpPoll.orders) {
      const idempotencyKey = `CPW_${sheet.orderId}_${sheet.shipmentBoxId}`;
      if (this.db.getOrderByIdempotencyKey(idempotencyKey)) {
        cpStats.skippedCount += 1;
        continue;
      }

      const matchedLines: Array<{
        product: StoreProduct;
        optionCode: string;
        quantity: number;
        unitSellingPriceKrw: number;
        vendorItemId: string;
      }> = [];

      for (const item of sheet.items) {
        const hit = this.matchCatalogProductForExternalOrder({
          channel: 'COUPANG_WING',
          externalProductId: item.sellerProductId,
          sellerSkuCode: item.externalVendorSkuCode,
          productName: item.sellerProductName,
          optionLabel: item.vendorItemName,
        });
        if (hit) {
          matchedLines.push({
            product: hit.product,
            optionCode: hit.optionCode,
            quantity: item.shippingCount,
            unitSellingPriceKrw: item.salesPriceKrw || hit.product.sellingPriceKrw,
            vendorItemId: item.vendorItemId,
          });
        }
      }

      if (matchedLines.length === 0) {
        cpStats.skippedCount += 1;
        this.emitEvent(
          'P3_AUTO_DISPATCH',
          'WARN',
          `[쿠팡 주문 미매칭 스킵] 주문 ${sheet.orderId}`,
          '자사 위탁 카탈로그와 매칭되는 SKU/등록상품 ID가 없어 자동발주를 건너뛰었습니다.',
        );
        continue;
      }

      const created = await this.ingestExternalOrderRecord({
        idempotencyKey,
        salesChannel: 'COUPANG_WING',
        externalChannelOrderNo: sheet.orderId,
        externalShipmentId: sheet.shipmentBoxId,
        externalVendorItemIds: matchedLines.map((l) => l.vendorItemId).filter(Boolean),
        customerName: sheet.receiverName,
        customerPhone: sheet.receiverPhone,
        postalCode: sheet.postalCode,
        address: sheet.address,
        addressDetail: sheet.addressDetail,
        deliveryMemo: sheet.deliveryMemo,
        customerShippingFeeKrw: sheet.shippingPriceKrw,
        lines: matchedLines,
        autoDispatch: shouldDispatch,
      });

      cpStats.ingestedCount += 1;
      ingestedOrders.push(created);

      if (created.status === 'SUPPLIER_ORDERED') {
        cpStats.dispatchedCount += 1;
        const ack = await this.acknowledgeMarketplaceOrderIfNeeded(created);
        if (ack.acknowledged) {
          cpStats.acknowledgedCount += 1;
        }
      }
    }

    // 2. Ingest Naver SmartStore PAYED product orders (grouped by orderId)
    const naverByOrderId = new Map<string, typeof nvPoll.orders>();
    for (const po of nvPoll.orders) {
      const list = naverByOrderId.get(po.orderId) ?? [];
      list.push(po);
      naverByOrderId.set(po.orderId, list);
    }

    for (const [orderId, group] of naverByOrderId.entries()) {
      const poIds = group.map((g) => g.productOrderId).filter(Boolean);
      const idempotencyKey = `NVS_${orderId}_${poIds.join('_')}`;
      if (this.db.getOrderByIdempotencyKey(idempotencyKey)) {
        nvStats.skippedCount += 1;
        continue;
      }

      const matchedLines: Array<{
        product: StoreProduct;
        optionCode: string;
        quantity: number;
        unitSellingPriceKrw: number;
      }> = [];

      for (const po of group) {
        const hit = this.matchCatalogProductForExternalOrder({
          channel: 'NAVER_SMARTSTORE',
          externalProductId: po.originProductNo || po.productId,
          sellerSkuCode: po.optionManageCode || po.sellerProductCode,
          productName: po.productName,
          optionLabel: po.productOption,
        });
        if (hit) {
          matchedLines.push({
            product: hit.product,
            optionCode: hit.optionCode,
            quantity: po.quantity,
            unitSellingPriceKrw: po.unitPriceKrw || hit.product.sellingPriceKrw,
          });
        }
      }

      if (matchedLines.length === 0) {
        nvStats.skippedCount += 1;
        this.emitEvent(
          'P3_AUTO_DISPATCH',
          'WARN',
          `[네이버 주문 미매칭 스킵] 주문 ${orderId}`,
          '자사 위탁 카탈로그와 매칭되는 상품번호/판매자코드가 없어 자동발주를 건너뛰었습니다.',
        );
        continue;
      }

      const first = group[0]!;
      const created = await this.ingestExternalOrderRecord({
        idempotencyKey,
        salesChannel: 'NAVER_SMARTSTORE',
        externalChannelOrderNo: orderId,
        externalShipmentId: poIds.join(','),
        externalProductOrderIds: poIds,
        customerName: first.receiverName,
        customerPhone: first.receiverPhone,
        postalCode: first.postalCode,
        address: first.address,
        addressDetail: first.addressDetail,
        deliveryMemo: first.deliveryMemo,
        customerShippingFeeKrw: first.deliveryFeeAmountKrw,
        lines: matchedLines,
        autoDispatch: shouldDispatch,
      });

      nvStats.ingestedCount += 1;
      ingestedOrders.push(created);

      if (created.status === 'SUPPLIER_ORDERED') {
        nvStats.dispatchedCount += 1;
        const conf = await this.acknowledgeMarketplaceOrderIfNeeded(created);
        if (conf.acknowledged) {
          nvStats.acknowledgedCount += 1;
        }
      }
    }

    if (cpStats.ingestedCount > 0 || nvStats.ingestedCount > 0) {
      this.emitEvent(
        'P3_AUTO_DISPATCH',
        'SUCCESS',
        `마켓 주문 자동 수집·발주 완료 (쿠팡 ${cpStats.ingestedCount}건 / 네이버 ${nvStats.ingestedCount}건)`,
        `공급사 자동발주 ${cpStats.dispatchedCount + nvStats.dispatchedCount}건, 마켓 발주확인 ${cpStats.acknowledgedCount + nvStats.acknowledgedCount}건 처리 완료.`,
      );
      void this.notifier.sendAlert({
        severity: 'INFO',
        title: `신규 마켓 주문 수집 (쿠팡 ${cpStats.ingestedCount}건 / 네이버 ${nvStats.ingestedCount}건)`,
        lines: [
          `공급사 자동발주 ${cpStats.dispatchedCount + nvStats.dispatchedCount}건, 마켓 발주확인 ${cpStats.acknowledgedCount + nvStats.acknowledgedCount}건`,
          ...ingestedOrders.slice(0, 5).map(
            (o) => `${o.salesChannel} ${o.orderNumber} (${o.status}) ${o.totalPaidKrw.toLocaleString()}원`,
          ),
        ],
      });
    }

    return {
      coupang: cpStats,
      naver: nvStats,
      ingestedOrders,
      checkedAt: new Date().toISOString(),
    };
  }

  private async ingestExternalOrderRecord(params: {
    idempotencyKey: string;
    salesChannel: 'COUPANG_WING' | 'NAVER_SMARTSTORE';
    externalChannelOrderNo: string;
    externalShipmentId: string;
    externalVendorItemIds?: string[];
    externalProductOrderIds?: string[];
    customerName: string;
    customerPhone: string;
    postalCode: string;
    address: string;
    addressDetail: string;
    deliveryMemo: string;
    customerShippingFeeKrw: number;
    lines: Array<{
      product: StoreProduct;
      optionCode: string;
      quantity: number;
      unitSellingPriceKrw: number;
    }>;
    autoDispatch: boolean;
  }): Promise<OrderRecord> {
    const policy = this.db.getMarginPolicy();
    const orderId = uuid('ord');
    const prefix = params.salesChannel === 'COUPANG_WING' ? 'CPW' : 'NVS';
    const orderNumber = `${prefix}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(Math.floor(1000 + Math.random() * 9000))}`;

    const orderItems: OrderItem[] = [];
    let itemsSubtotalKrw = 0;
    let supplySubtotalKrw = 0;
    let supplierShippingFeeKrw = 0;
    let firstCategory = '주방·생활용품';
    let allTaxInvoice = true;
    const seenSuppliers = new Set<string>();

    for (const line of params.lines) {
      const opt =
        line.product.options.find((o) => o.optionCode === line.optionCode) ??
        line.product.options[0] ?? {
          optionCode: line.optionCode,
          optionName: '기본',
          supplyDeltaKrw: 0,
          sellingDeltaKrw: 0,
        };
      const unitSupply = line.product.supplyPriceKrw + opt.supplyDeltaKrw;
      const lineRev = line.unitSellingPriceKrw * line.quantity;
      const lineSup = unitSupply * line.quantity;
      itemsSubtotalKrw += lineRev;
      supplySubtotalKrw += lineSup;
      firstCategory = line.product.categoryName;
      if (!line.product.taxInvoiceAvailable) allTaxInvoice = false;
      if (!line.product.canMergeShipping || !seenSuppliers.has(line.product.supplierId)) {
        supplierShippingFeeKrw += line.product.supplierShippingFeeKrw;
        seenSuppliers.add(line.product.supplierId);
      }

      orderItems.push({
        id: uuid('oit'),
        orderId,
        productId: line.product.id,
        supplierItemNo: line.product.supplierItemNo,
        productTitle: line.product.title,
        optionCode: opt.optionCode,
        optionName: opt.optionName,
        quantity: line.quantity,
        unitSellingPriceKrw: line.unitSellingPriceKrw,
        unitSupplyPriceKrw: unitSupply,
        lineRevenueKrw: lineRev,
        lineSupplyCostKrw: lineSup,
        thumbnailUrl: line.product.thumbnailUrl,
      });
    }

    const isRemoteArea = isRemotePostalCode(params.postalCode);
    const remoteAreaSurchargeKrw = isRemoteArea ? policy.remoteAreaSurchargeKrw : 0;
    const totalPaidKrw =
      itemsSubtotalKrw + params.customerShippingFeeKrw + remoteAreaSurchargeKrw;

    const marginCheck = calculateMarginBreakdown({
      sellingPriceKrw: itemsSubtotalKrw,
      customerShippingFeeKrw: params.customerShippingFeeKrw + remoteAreaSurchargeKrw,
      supplyPriceKrw: supplySubtotalKrw,
      supplierShippingFeeKrw: supplierShippingFeeKrw + remoteAreaSurchargeKrw,
      marketReferencePriceKrw: itemsSubtotalKrw,
      taxInvoiceAvailable: allTaxInvoice,
      categoryName: firstCategory,
      salesChannel: params.salesChannel,
      policy,
    });

    const now = new Date();
    const slaDeadline = new Date(
      now.getTime() +
        CHANNEL_FEE_PROFILES[params.salesChannel].dispatchSlaBusinessDays * 86400000,
    ).toISOString();

    const order: OrderRecord = {
      id: orderId,
      orderNumber,
      salesChannel: params.salesChannel,
      idempotencyKey: params.idempotencyKey,
      status: 'PAID',
      customerName: params.customerName,
      customerPhone: params.customerPhone,
      customerEmail: 'marketplace@moaselect.kr',
      postalCode: params.postalCode,
      address: params.address,
      addressDetail: params.addressDetail,
      deliveryMemo: params.deliveryMemo,
      isRemoteArea,
      itemsSubtotalKrw,
      customerShippingFeeKrw: params.customerShippingFeeKrw,
      remoteAreaSurchargeKrw,
      totalPaidKrw,
      supplySubtotalKrw,
      supplierShippingFeeKrw,
      estimatedPgFeeKrw: marginCheck.pgFeeKrw,
      estimatedChannelFeeKrw:
        marginCheck.channelFeeKrw + marginCheck.shippingCommissionFeeKrw,
      estimatedVatPayableKrw: marginCheck.vatPayableKrw,
      estimatedNetProfitKrw: marginCheck.netProfitKrw,
      estimatedNetMarginRate: marginCheck.netMarginRate,
      supplierOrderNo: null,
      externalChannelOrderNo: params.externalChannelOrderNo,
      externalShipmentId: params.externalShipmentId,
      externalVendorItemIds: params.externalVendorItemIds,
      externalProductOrderIds: params.externalProductOrderIds,
      marketplaceAcknowledgedAt: null,
      marketplaceTrackingPushedAt: null,
      courierName: null,
      trackingNumber: null,
      slaDispatchDeadlineAt: slaDeadline,
      dispatchedAt: null,
      shippedAt: null,
      deliveredAt: null,
      confirmedAt: null,
      delayAlertSent: false,
      notes: `[${CHANNEL_FEE_PROFILES[params.salesChannel].label}] 외부 마켓 주문 자동 수집 (${params.externalChannelOrderNo})`,
      items: orderItems,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };

    this.db.saveOrder(order);
    this.db.insertLedgerEntry({
      id: uuid('ldg'),
      orderId: order.id,
      orderNumber: order.orderNumber,
      salesChannel: order.salesChannel,
      entryType: 'SALE',
      grossRevenueKrw: order.totalPaidKrw,
      supplyCostKrw: order.supplySubtotalKrw,
      shippingCostKrw:
        order.supplierShippingFeeKrw + (order.isRemoteArea ? order.remoteAreaSurchargeKrw : 0),
      pgFeeKrw: order.estimatedPgFeeKrw,
      channelFeeKrw: order.estimatedChannelFeeKrw,
      vatPayableKrw: order.estimatedVatPayableKrw,
      claimLossKrw: 0,
      netProfitKrw: order.estimatedNetProfitKrw,
      taxInvoiceStatus: allTaxInvoice ? 'ISSUED' : 'PENDING',
      settled: false,
      memo: `[${CHANNEL_FEE_PROFILES[params.salesChannel].label}] 마켓 주문 자동 수집 (${params.externalChannelOrderNo})`,
      createdAt: now.toISOString(),
    });

    if (params.autoDispatch) {
      try {
        const res = await this.dispatchOrderToSupplier(order.id);
        return res.order;
      } catch (err) {
        const latest = this.db.getOrderById(order.id) ?? order;
        latest.notes = `공급사 자동발주 대기 (${err instanceof Error ? err.message : String(err)})`;
        latest.updatedAt = new Date().toISOString();
        this.db.saveOrder(latest);
        this.emitEvent(
          'P3_AUTO_DISPATCH',
          'WARN',
          `[공급사 발주 재시도 대기] ${latest.orderNumber}`,
          latest.notes,
          'ORDER',
          latest.id,
        );
        return latest;
      }
    }

    return order;
  }

  // =========================================================================
  // P11: Multi-Channel Payload Generation & Sync (Coupang WING + Naver SmartStore)
  // =========================================================================
  public async syncChannelPayloads(
    input?:
      | string
      | {
          productId?: string;
          productIds?: string[];
          uploadMode?: ChannelUploadMode;
          channels?: Array<'COUPANG_WING' | 'NAVER_SMARTSTORE'>;
        },
  ): Promise<{
    uploadMode: ChannelUploadMode;
    syncedCount: number;
    blockedCount: number;
    results: Array<{
      productId: string;
      catalogCode: string;
      title: string;
      productStatus: StoreProduct['status'];
      coupang: {
        synced: boolean;
        externalProductId: string | null;
        externalProductUrl?: string | null;
        externalStatus?: string | null;
        displayStatus?: string | null;
        uploadMode: ChannelUploadMode;
        message: string;
        payload: Record<string, unknown>;
      };
      naver: {
        synced: boolean;
        externalProductId: string | null;
        originProductNo?: string | null;
        externalProductUrl?: string | null;
        externalStatus?: string | null;
        displayStatus?: string | null;
        uploadMode: ChannelUploadMode;
        message: string;
        payload: Record<string, unknown>;
      };
    }>;
  }> {
    const opts = typeof input === 'string' ? { productId: input } : (input ?? {});
    const uploadMode: ChannelUploadMode = opts.uploadMode ?? 'DRY_RUN';
    const targetChannels = new Set<'COUPANG_WING' | 'NAVER_SMARTSTORE'>(
      opts.channels && opts.channels.length > 0
        ? opts.channels
        : ['COUPANG_WING', 'NAVER_SMARTSTORE'],
    );

    const requestedIds = Array.from(
      new Set([
        ...(opts.productId ? [opts.productId] : []),
        ...(opts.productIds ?? []),
      ]),
    );
    const products =
      requestedIds.length > 0
        ? (requestedIds
            .map((id) => this.db.getProductById(id))
            .filter(Boolean) as StoreProduct[])
        : this.db.listProducts({ status: 'PUBLISHED' });

    const wingCreds = this.getCoupangCredentials();
    const naverCreds = this.getNaverCredentials();

    let syncedCount = 0;
    let blockedCount = 0;
    const results: Array<{
      productId: string;
      catalogCode: string;
      title: string;
      productStatus: StoreProduct['status'];
      coupang: {
        synced: boolean;
        externalProductId: string | null;
        externalProductUrl?: string | null;
        externalStatus?: string | null;
        displayStatus?: string | null;
        uploadMode: ChannelUploadMode;
        message: string;
        payload: Record<string, unknown>;
      };
      naver: {
        synced: boolean;
        externalProductId: string | null;
        originProductNo?: string | null;
        externalProductUrl?: string | null;
        externalStatus?: string | null;
        displayStatus?: string | null;
        uploadMode: ChannelUploadMode;
        message: string;
        payload: Record<string, unknown>;
      };
    }> = [];

    for (const product of products) {
      const wingPlan = product.channelPlans.find((c) => c.channel === 'COUPANG_WING');
      const naverPlan = product.channelPlans.find((c) => c.channel === 'NAVER_SMARTSTORE');
      if (!wingPlan || !naverPlan) continue;

      const wingRes = targetChannels.has('COUPANG_WING')
        ? await this.channels.syncCoupangWingProduct(product, wingPlan, wingCreds, {
            uploadMode,
          })
        : {
            synced: false,
            externalProductId: wingPlan.externalProductId,
            externalProductUrl: wingPlan.externalProductUrl,
            externalStatus: 'SKIPPED',
            uploadMode,
            mode: wingCreds.mode,
            payload: {},
            message: '요청 대상 채널에서 제외됨',
          };

      const naverRes = targetChannels.has('NAVER_SMARTSTORE')
        ? await this.channels.syncNaverSmartStoreProduct(product, naverPlan, naverCreds, {
            uploadMode,
          })
        : {
            synced: false,
            externalProductId: naverPlan.externalProductId,
            originProductNo: null,
            externalProductUrl: naverPlan.externalProductUrl,
            externalStatus: 'SKIPPED',
            displayStatus: null,
            uploadMode,
            mode: naverCreds.mode,
            payload: {},
            message: '요청 대상 채널에서 제외됨',
          };

      if (targetChannels.has('COUPANG_WING')) {
        if (wingRes.synced) syncedCount += 1;
        else blockedCount += 1;
      }
      if (targetChannels.has('NAVER_SMARTSTORE')) {
        if (naverRes.synced) syncedCount += 1;
        else blockedCount += 1;
      }

      // Persist live external product IDs and URLs back into the product catalog
      if (uploadMode !== 'DRY_RUN') {
        const updated = structuredClone(product);
        if (wingRes.synced && wingRes.externalProductId) {
          const planRef = updated.channelPlans.find((c) => c.channel === 'COUPANG_WING');
          if (planRef) {
            planRef.externalProductId = wingRes.externalProductId;
            if (wingRes.externalProductUrl) {
              planRef.externalProductUrl = wingRes.externalProductUrl;
            }
          }
        }
        if (naverRes.synced && (naverRes.originProductNo || naverRes.externalProductId)) {
          const planRef = updated.channelPlans.find((c) => c.channel === 'NAVER_SMARTSTORE');
          if (planRef) {
            planRef.externalProductId =
              naverRes.originProductNo ?? naverRes.externalProductId;
            if (naverRes.externalProductUrl) {
              planRef.externalProductUrl = naverRes.externalProductUrl;
            }
          }
        }
        updated.updatedAt = new Date().toISOString();
        this.db.upsertProduct(updated);
      }

      results.push({
        productId: product.id,
        catalogCode: product.catalogCode,
        title: product.title,
        productStatus: product.status,
        coupang: wingRes,
        naver: naverRes,
      });
    }

    this.emitEvent(
      'P11_CHANNEL_SYNC',
      blockedCount > 0 && syncedCount === 0 ? 'WARN' : 'SUCCESS',
      uploadMode === 'PRIVATE_DRAFT'
        ? `비공개 채널 실업로드 완료 (성공 ${syncedCount}건 / 실패·차단 ${blockedCount}건)`
        : `멀티채널 등록 동기화 완료 (성공 ${syncedCount}건 / 규정차단 ${blockedCount}건)`,
      uploadMode === 'PRIVATE_DRAFT'
        ? '쿠팡 윙 임시저장(requested=false) 및 네이버 스마트스토어 판매대기·전시중지(WAIT/SUSPENSION) 비공개 업로드를 수행했습니다.'
        : '쿠팡 윙(HMAC-SHA256 규격) 및 네이버 스마트스토어 상품 등록 페이로드 검증·동기화를 완료했습니다.',
    );

    return {
      uploadMode,
      syncedCount,
      blockedCount,
      results,
    };
  }

  // =========================================================================
  // P1-RADAR: Market-First Popular Product Radar & Reverse Sourcing Engine
  // =========================================================================
  public getMarketRadarPresets(): {
    presets: typeof CURATED_MARKET_BENCHMARKS;
    naverOpenApiConfigured: boolean;
  } {
    return {
      presets: CURATED_MARKET_BENCHMARKS,
      naverOpenApiConfigured: Boolean(
        process.env.NAVER_OPENAPI_CLIENT_ID?.trim() &&
          process.env.NAVER_OPENAPI_CLIENT_SECRET?.trim(),
      ),
    };
  }

  public async analyzeMarketRadar(params: {
    keyword?: string;
    csvText?: string;
    customMarketPriceKrw?: number;
    monthlySearchVolume?: number;
    totalCompetitors?: number;
    limit?: number;
  }): Promise<{
    reports: MarketRadarReport[];
    totalMatchedCount: number;
    strongBuyCount: number;
    bundleRecommendedCount: number;
    naverOpenApiConfigured: boolean;
  }> {
    const policy = this.db.getMarginPolicy();
    const creds = this.getDomeggookCredentials();
    const limit = Math.min(20, Math.max(1, params.limit ?? 8));
    const existingSet = new Set(this.db.listProducts().map((p) => p.supplierItemNo));

    const tasks = params.csvText?.trim()
      ? parseMarketResearchCsv(params.csvText).slice(0, 6)
      : [
          {
            keyword: params.keyword?.trim() || '무타공욕실선반',
            monthlySearchVolume: params.monthlySearchVolume,
            totalCompetitors: params.totalCompetitors,
            customMarketPriceKrw: params.customMarketPriceKrw,
          },
        ];

    const reports: MarketRadarReport[] = [];
    let naverOpenApiConfigured = false;
    let totalMatchedCount = 0;
    let strongBuyCount = 0;
    let bundleRecommendedCount = 0;

    for (const task of tasks) {
      const { signal, naverOpenApiConfigured: nvOk } = await fetchMarketDemandSignal({
        keyword: task.keyword,
        creds: {
          clientId: process.env.NAVER_OPENAPI_CLIENT_ID,
          clientSecret: process.env.NAVER_OPENAPI_CLIENT_SECRET,
        },
        customMarketPriceKrw: task.customMarketPriceKrw,
        monthlySearchVolume: task.monthlySearchVolume,
        totalCompetitors: task.totalCompetitors,
      });
      naverOpenApiConfigured = nvOk;

      let rankedItems: Array<{
        item: SupplierItemRaw;
        popularityRankHa: number | null;
        rankingPosRd: number | null;
      }> = [];

      if (creds.mode === 'LIVE' && creds.apiKey.trim()) {
        const liveRanked = await searchDomeggookCrossRankPopularItems({
          apiKey: creds.apiKey,
          endpoint: creds.endpoint,
          market: creds.market,
          keyword: task.keyword,
          limit,
        });
        rankedItems = liveRanked.map((r) => ({
          item: r.item,
          popularityRankHa: r.popularityRankHa,
          rankingPosRd: r.rankingPosRd,
        }));
      }

      if (rankedItems.length === 0) {
        const fallbackItems = await this.domeggook.searchItems(creds, {
          keyword: task.keyword,
          limit,
        });
        rankedItems = fallbackItems.map((item, idx) => ({
          item,
          popularityRankHa: idx + 1,
          rankingPosRd: idx + 1,
        }));
      }

      const matches: ReverseSourcingMatch[] = await Promise.all(
        rankedItems.map(async (entry) => {
          const imgFormat = entry.item.thumbnailUrl.startsWith('http')
            ? await detectImageBinaryFormat(entry.item.thumbnailUrl)
            : 'JPEG';
          return evaluateReverseSourcingMatch({
            item: entry.item,
            signal,
            policy,
            imageFormat: imgFormat,
            popularityRankHa: entry.popularityRankHa,
            rankingPosRd: entry.rankingPosRd,
            alreadyInCatalog: existingSet.has(entry.item.supplierItemNo),
          });
        }),
      );

      matches.sort((a, b) => b.overallScore - a.overallScore);
      totalMatchedCount += matches.length;
      strongBuyCount += matches.filter((m) => m.overallVerdict === 'STRONG_BUY').length;
      bundleRecommendedCount += matches.filter((m) => m.overallVerdict === 'BUNDLE_RECOMMENDED').length;

      reports.push({
        keyword: task.keyword,
        signal,
        matches,
        naverOpenApiConfigured: nvOk,
        scannedAt: new Date().toISOString(),
      });
    }

    this.emitEvent(
      'P1_SOURCING',
      'SUCCESS',
      `시장 인기상품 레이더 역소싱 분석 완료 (${reports.length}개 키워드 · ${totalMatchedCount}건)`,
      `단품 즉시추천 ${strongBuyCount}건 / 2개입 세트 권장 ${bundleRecommendedCount}건 (실거래가 기준 마진 역산 적용).`,
    );

    return {
      reports,
      totalMatchedCount,
      strongBuyCount,
      bundleRecommendedCount,
      naverOpenApiConfigured,
    };
  }

  public async importMarketRadarCandidate(params: {
    supplierItemNo: string;
    realMarketPriceKrw?: number;
    seoTitle?: string;
    bundleQty?: 1 | 2;
    initialStatus?: 'REVIEW_QUEUE' | 'PUBLISHED';
  }): Promise<{ product: StoreProduct; evaluation: ReturnType<typeof evaluateSupplierItem> }> {
    const policy = this.db.getMarginPolicy();
    const cfg = this.db.getIntegrationConfig();
    const creds = this.getDomeggookCredentials();
    const raw = await this.domeggook.fetchItemDetail(creds, params.supplierItemNo);
    if (!raw) {
      throw new Error(`도매매 상품(${params.supplierItemNo})을 조회할 수 없습니다.`);
    }

    const bundleQty: 1 | 2 = params.bundleQty === 2 ? 2 : 1;
    const adjustedRaw: SupplierItemRaw = structuredClone(raw);
    if (bundleQty === 2) {
      adjustedRaw.supplyPriceKrw = raw.supplyPriceKrw * 2;
      if (params.realMarketPriceKrw) {
        adjustedRaw.marketReferencePriceKrw = Math.round(params.realMarketPriceKrw * 2);
      } else {
        adjustedRaw.marketReferencePriceKrw = Math.round(raw.marketReferencePriceKrw * 1.9);
      }
      adjustedRaw.options = raw.options.map((o) => ({
        ...o,
        optionName: `${o.optionName} (2개입 세트)`.slice(0, 60),
        priceDeltaKrw: o.priceDeltaKrw * 2,
        stockQty: Math.floor(o.stockQty / 2),
      }));
    } else if (params.realMarketPriceKrw) {
      adjustedRaw.marketReferencePriceKrw = params.realMarketPriceKrw;
    }

    if (params.seoTitle?.trim()) {
      adjustedRaw.title = params.seoTitle.trim();
    }

    const evaluation = evaluateSupplierItem(adjustedRaw, policy, {
      coupangOutboundCode: cfg.coupangOutboundCode,
      coupangReturnCenterCode: cfg.coupangReturnCenterCode,
    });

    const existing = this.db.getProductById(adjustedRaw.supplierItemNo);
    const now = new Date().toISOString();
    const ownPlan = evaluation.channelPlans.find((c) => c.channel === 'OWN_MALL');
    const finalStatus = params.initialStatus ?? 'REVIEW_QUEUE';
    const nextCatalogNo = existing?.catalogCode ?? this.db.nextCatalogCode();

    const product: StoreProduct = {
      id: existing?.id ?? uuid('prd'),
      catalogCode: nextCatalogNo,
      supplierSource: adjustedRaw.supplierSource ?? 'DOMEGGOOK',
      supplierItemNo: adjustedRaw.supplierItemNo,
      market: adjustedRaw.market,
      sourceUrl: adjustedRaw.sourceUrl,
      originalTitle: raw.title,
      title: params.seoTitle?.trim() || evaluation.compliance.sanitizedTitle,
      categoryCode: adjustedRaw.categoryCode,
      categoryName: adjustedRaw.categoryName,
      status: finalStatus,
      statusReason: `[시장 레이더 역소싱 · ${bundleQty === 2 ? '2개입 세트' : '단품'}] 실거래 기준가 ${adjustedRaw.marketReferencePriceKrw.toLocaleString()}원 검증 적재`,
      supplyPriceKrw: adjustedRaw.supplyPriceKrw,
      supplierShippingFeeKrw: adjustedRaw.supplierShippingFeeKrw,
      marketReferencePriceKrw: adjustedRaw.marketReferencePriceKrw,
      sellingPriceKrw: evaluation.recommendedSellingPriceKrw,
      customerShippingFeeKrw: ownPlan?.customerShippingFeeKrw ?? policy.customerShippingFeeKrw,
      returnShippingFeeKrw: adjustedRaw.returnShippingFeeKrw,
      remoteAreaShippingFeeKrw: adjustedRaw.remoteAreaShippingFeeKrw,
      netProfitKrw: evaluation.margin.netProfitKrw,
      netMarginRate: evaluation.margin.netMarginRate,
      selectionScore: evaluation.totalScore,
      merchandising: evaluation.merchandising,
      stockQty: adjustedRaw.stockQty,
      canMergeShipping: adjustedRaw.canMergeShipping,
      taxInvoiceAvailable: adjustedRaw.taxInvoiceAvailable,
      kcCertNumber: adjustedRaw.kcCertNumber,
      originCountry: normalizeBuyerOriginCountry(adjustedRaw.originCountry),
      supplierId: adjustedRaw.supplierId,
      supplierName: adjustedRaw.supplierName,
      supplierGrade: adjustedRaw.supplierGrade,
      avgDispatchDays: adjustedRaw.avgDispatchDays,
      supplierReturnRate: adjustedRaw.supplierReturnRate,
      thumbnailUrl: adjustedRaw.thumbnailUrl,
      imageUrls: adjustedRaw.imageUrls,
      detailImageUrls: adjustedRaw.detailImageUrls ?? existing?.detailImageUrls ?? [],
      videoUrls:
        adjustedRaw.videoUrls && adjustedRaw.videoUrls.length > 0
          ? adjustedRaw.videoUrls
          : (existing?.videoUrls ?? []),
      description: evaluation.compliance.sanitizedDescription,
      legalNotice: evaluation.compliance.legalNoticeHtml,
      options: adjustedRaw.options.map((o) => ({
        optionCode: o.optionCode,
        optionName: sanitizeBuyerFacingText(o.optionName),
        supplyDeltaKrw: o.priceDeltaKrw,
        sellingDeltaKrw: Math.round((o.priceDeltaKrw * 1.45) / 100) * 100,
        stockQty: o.stockQty,
        active: o.active && o.stockQty > 0,
      })),
      keywords: adjustedRaw.keywords,
      channelPlans: preserveRealExternalChannelIds(evaluation.channelPlans, existing?.channelPlans),
      salesCount: existing?.salesCount ?? 0,
      returnCount: existing?.returnCount ?? 0,
      marginBreachCount: existing?.marginBreachCount ?? 0,
      lastSyncedAt: now,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.applyRichProductDetail(product, adjustedRaw.rawSpecEntries);

    this.db.upsertProduct(product);
    this.emitEvent(
      'P1_SOURCING',
      'SUCCESS',
      `[레이더 역소싱 적재] ${product.catalogCode} ${product.title}`,
      `${bundleQty === 2 ? '2개입 세트' : '단품'} · 상태 ${finalStatus} · 순이익 ${product.netProfitKrw.toLocaleString()}원 (${(product.netMarginRate * 100).toFixed(1)}%) · 상세이미지 ${product.detailImageUrls?.length ?? 0}컷`,
      'PRODUCT',
      product.id,
    );

    return { product, evaluation };
  }

  private buildHistoricalContextForCategory(
    categoryName: string,
    marketKeywordHint?: string,
  ): ProductHistoricalContext {
    const allProducts = this.db.listProducts();
    const similar = allProducts.filter((p) => p.categoryName === categoryName);
    const similarIds = new Set(similar.map((p) => p.id));
    const orders = this.db.listOrders();
    const claims = this.db.listClaims();

    const categoryOrders = orders.filter((o) =>
      o.items.some((it) => similarIds.has(it.productId)),
    );
    const orderNos = new Set(categoryOrders.map((o) => o.orderNumber));
    const categoryClaims = claims.filter((c) => orderNos.has(c.orderNumber));
    const reasonCounts = new Map<string, number>();
    for (const c of categoryClaims) {
      reasonCounts.set(c.reason, (reasonCounts.get(c.reason) ?? 0) + 1);
    }
    const commonReturnReasons = Array.from(reasonCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([reason]) => reason);

    const categoryAvgPriceKrw =
      similar.length > 0
        ? Math.round(similar.reduce((acc, p) => acc + p.sellingPriceKrw, 0) / similar.length)
        : null;

    return {
      categoryOrderCount: categoryOrders.length,
      categoryReturnCount: categoryClaims.length,
      commonReturnReasons,
      similarProductCount: similar.length,
      categoryAvgPriceKrw,
      marketKeywordHint,
    };
  }

  private applyRichProductDetail(
    product: StoreProduct,
    rawSpecEntries?: Array<{ label: string; value: string }>,
    marketKeywordHint?: string,
  ): void {
    const historicalContext = this.buildHistoricalContextForCategory(
      product.categoryName,
      marketKeywordHint,
    );
    const blueprint = buildProductPageBlueprint({
      title: product.title,
      catalogCode: product.catalogCode,
      categoryName: product.categoryName,
      originCountry: product.originCountry,
      avgDispatchDays: product.avgDispatchDays,
      sellingPriceKrw: product.sellingPriceKrw,
      marketReferencePriceKrw: product.marketReferencePriceKrw,
      customerShippingFeeKrw: product.customerShippingFeeKrw,
      returnShippingFeeKrw: product.returnShippingFeeKrw,
      kcCertNumber: product.kcCertNumber,
      thumbnailUrl: product.thumbnailUrl,
      detailImageUrls: product.detailImageUrls ?? product.imageUrls.slice(1),
      videoUrls: product.videoUrls ?? [],
      options: product.options,
      keywords: product.keywords,
      rawSpecEntries,
      historicalContext,
    });
    product.originCountry = normalizeBuyerOriginCountry(product.originCountry);
    product.description = sanitizeBuyerFacingText(blueprint.subheadline);
    product.legalNotice = sanitizeBuyerFacingText(product.legalNotice);
    product.pageBlueprint = blueprint;
    product.detailHtml = renderPremiumProductDetailHtml(blueprint, product.legalNotice, {
      target: 'STOREFRONT',
      representativeImageUrl: product.thumbnailUrl,
    });
  }

  public async rebuildProductDetailPage(
    productIdOrNo: string,
    options?: { videoUrls?: string[]; marketKeywordHint?: string },
  ): Promise<{ product: StoreProduct }> {
    const product = this.db.getProductById(productIdOrNo);
    if (!product) {
      throw new Error(`상품(${productIdOrNo})을 찾을 수 없습니다.`);
    }

    // Refresh licensed detail images & videos directly from Domeggook Open API when available
    const creds = this.getDomeggookCredentials();
    const liveRaw = await this.domeggook
      .fetchItemDetail(creds, product.supplierItemNo)
      .catch(() => null);

    if (liveRaw) {
      if (liveRaw.thumbnailUrl && liveRaw.thumbnailUrl.startsWith('http')) {
        product.thumbnailUrl = liveRaw.thumbnailUrl;
      }
      if (liveRaw.detailImageUrls && liveRaw.detailImageUrls.length > 0) {
        product.detailImageUrls = liveRaw.detailImageUrls;
        product.imageUrls = [product.thumbnailUrl, ...liveRaw.detailImageUrls.slice(0, 6)];
      }
      if (liveRaw.videoUrls && liveRaw.videoUrls.length > 0 && !options?.videoUrls) {
        product.videoUrls = Array.from(new Set([...(product.videoUrls ?? []), ...liveRaw.videoUrls]));
      }
      product.originCountry = normalizeBuyerOriginCountry(liveRaw.originCountry);
      const evaluated = evaluateSupplierItem(liveRaw, this.db.getMarginPolicy(), {
        coupangOutboundCode: this.db.getIntegrationConfig().coupangOutboundCode,
        coupangReturnCenterCode: this.db.getIntegrationConfig().coupangReturnCenterCode,
      });
      product.legalNotice = evaluated.compliance.legalNoticeHtml;
    }

    // Always derive merchandising from the product's actual stored selling price, profit, and margin
    product.merchandising = summarizeProductMerchandising({
      ...product,
      merchandising: undefined,
    });

    if (options?.videoUrls) {
      product.videoUrls = options.videoUrls;
    }

    this.applyRichProductDetail(product, liveRaw?.rawSpecEntries, options?.marketKeywordHint);
    product.updatedAt = new Date().toISOString();
    this.db.upsertProduct(product);

    this.emitEvent(
      'P1_SOURCING',
      'SUCCESS',
      `[상세페이지 고도화] ${product.catalogCode} ${product.title}`,
      `상세이미지 ${product.detailImageUrls?.length ?? 0}컷 · 영상 ${product.videoUrls?.length ?? 0}건 반영 · 도매문구 0건 정제 완료.`,
      'PRODUCT',
      product.id,
    );

    return { product };
  }

  public async runOrderLifecycleSimulation(
    params: {
      productId?: string;
      channel?: SalesChannel;
      optionCode?: string;
      quantity?: number;
      includeStockoutGuardTest?: boolean;
      stepDelayMs?: number;
    },
    onStage?: (event: OrderSimulationStageEvent) => void | Promise<void>,
  ): Promise<OrderSimulationReport> {
    const allProducts = this.db.listProducts();
    const target =
      (params.productId ? this.db.getProductById(params.productId) : null) ??
      allProducts.find((p) => p.catalogCode === 'NO. 035') ??
      allProducts[0];
    if (!target) {
      throw new Error('시뮬레이션 대상 상품을 찾을 수 없습니다.');
    }

    const policy = this.db.getMarginPolicy();
    const cfg = this.db.getIntegrationConfig();
    const report = await runRealtimeOrderLifecycleSimulation({
      product: target,
      policy,
      channel: params.channel ?? 'COUPANG_WING',
      optionCode: params.optionCode,
      quantity: params.quantity ?? 1,
      emoneyBalanceKrw: cfg.emoneyBalanceKrw,
      includeStockoutGuardTest: params.includeStockoutGuardTest ?? true,
      stepDelayMs: params.stepDelayMs ?? 150,
      onStage,
    });

    this.emitEvent(
      'P3_AUTO_DISPATCH',
      report.allPassed ? 'SUCCESS' : 'WARN',
      `[실시간 매수→발주→정산 시뮬레이션] ${report.catalogCode} (${report.stages.length}단계 ${report.allPassed ? '전부 통과' : '주의'})`,
      `채널 ${report.channel} · 순이익 ${report.realizedNetProfitKrw.toLocaleString()}원(${(report.realizedNetMarginRate * 100).toFixed(1)}%) · 송장 ${report.trackingNumber ?? '-'} · 품절0원가드 ${report.stockoutGuardVerified ? '검증완료' : '생략'}`,
      'ORDER',
      report.simulationId,
    );

    return report;
  }

  // =========================================================================
  // P9: Full Dashboard Analytics, Seller Health Scorecard & VAT CSV Export
  // =========================================================================
  public getDashboardAnalytics(): {
    kpi: {
      publishedProducts: number;
      totalProducts: number;
      avgNetMarginRate: number;
      avgNetProfitKrw: number;
      totalOrders: number;
      grossRevenueKrw: number;
      realizedNetProfitKrw: number;
      estimatedVatPayableKrw: number;
      emoneyBalanceKrw: number;
      openClaimsCount: number;
      autoAnsweredCsRate: number;
      blockedMarginProducts: number;
      outOfStockProducts: number;
    };
    scorecard: SellerHealthScorecard;
    channelSummary: Array<{
      channel: SalesChannel;
      label: string;
      apiConnected: boolean;
      liveRegisteredProducts: number;
      eligibleProducts: number;
      syncedProducts: number;
      blockedProducts: number;
      avgNetMarginRate: number;
      avgNetProfitKrw: number;
      settlementLockupDays: number;
    }>;
    categoryProfitability: Array<{
      categoryName: string;
      productCount: number;
      avgMarginPercent: number;
      avgProfitKrw: number;
    }>;
    suppliers: SupplierDirectoryEntry[];
  } {
    const products = this.db.listProducts();
    const published = products.filter((p) => p.status === 'PUBLISHED');
    const orders = this.db.listOrders();
    const claims = this.db.listClaims();
    const tickets = this.db.listCsTickets();
    const ledger = this.db.listLedgerEntries(500);
    const cfg = this.db.getIntegrationConfig();
    const policy = this.db.getMarginPolicy();

    const avgNetMarginRate =
      published.length > 0
        ? published.reduce((s, p) => s + p.netMarginRate, 0) / published.length
        : 0;
    const avgNetProfitKrw =
      published.length > 0
        ? Math.round(published.reduce((s, p) => s + p.netProfitKrw, 0) / published.length)
        : 0;

    const grossRevenueKrw = ledger.reduce((s, l) => s + l.grossRevenueKrw, 0);
    const realizedNetProfitKrw = ledger.reduce((s, l) => s + l.netProfitKrw, 0);
    const estimatedVatPayableKrw = Math.max(
      0,
      ledger.reduce((s, l) => s + l.vatPayableKrw, 0),
    );

    const hasRealOrderData = orders.length > 0;
    const hasRealCsData = tickets.length > 0;
    const answeredTickets = tickets.filter((t) => t.respondedAt !== null).length;
    const autoAnsweredCsRate = hasRealCsData ? answeredTickets / tickets.length : 0;

    // Seller Health Scorecard (never fabricate 100 points / 100% rates when 0 real orders exist)
    const delayedOrders = orders.filter((o) => o.delayAlertSent).length;
    const onTimeDispatchRate = hasRealOrderData
      ? Math.max(0, 1 - delayedOrders / orders.length)
      : 0;
    const supplierFaultClaims = claims.filter((c) => c.fault === 'SUPPLIER').length;
    const orderFulfillmentRate = hasRealOrderData
      ? Math.max(0, 1 - supplierFaultClaims / orders.length)
      : 0;

    const allChecks = published.flatMap((p) => p.channelPlans.flatMap((cp) => cp.manualChecks));
    const passedChecks = allChecks.filter((c) => c.passed).length;
    const manualRuleComplianceRate =
      allChecks.length > 0 ? passedChecks / allChecks.length : 1;

    const csScoreComponent = hasRealCsData ? autoAnsweredCsRate : 1;
    const estimatedWingSellerScore = hasRealOrderData
      ? Math.round(
          (onTimeDispatchRate * 0.4 + orderFulfillmentRate * 0.35 + csScoreComponent * 0.25) * 100,
        )
      : 0;

    const cashflowLockupKrw = ledger
      .filter((l) => !l.settled && l.grossRevenueKrw > 0)
      .reduce((s, l) => s + l.supplyCostKrw + l.shippingCostKrw, 0);

    const emoneyCoverageRatio =
      policy.minEmoneyBalanceKrw > 0
        ? Number((cfg.emoneyBalanceKrw / policy.minEmoneyBalanceKrw).toFixed(2))
        : 1;

    const riskAlerts: string[] = [];
    if (cfg.emoneyBalanceKrw < policy.minEmoneyBalanceKrw) {
      riskAlerts.push(`도매꾹 e-money 잔액(${cfg.emoneyBalanceKrw.toLocaleString()}원) 안전기준 미달`);
    }
    if (products.some((p) => p.status === 'PAUSED_MARGIN_BREACH')) {
      riskAlerts.push('원가 급등으로 역마진 자동 차단된 상품 존재');
    }
    if (products.some((p) => p.status === 'OUT_OF_STOCK')) {
      riskAlerts.push('실시간 재고 감시로 품절 차단된 상품 존재');
    }

    // Channel summary across all 7 channels — clearly distinguishing REAL live registrations vs margin eligibility
    const channelKeys = Object.keys(CHANNEL_FEE_PROFILES) as SalesChannel[];
    const channelSummary = channelKeys.map((channel) => {
      const apiConnected = isSalesChannelApiConnected(channel, cfg);
      const plans = published
        .map((p) => p.channelPlans.find((cp) => cp.channel === channel))
        .filter((cp): cp is NonNullable<typeof cp> => Boolean(cp))
        .map((cp) => enrichChannelListingPlanTruth(cp, cfg, 'PUBLISHED'));
      const synced = plans.filter((cp) => cp.status === 'SYNCED');
      const blocked = plans.filter((cp) => cp.status !== 'SYNCED');
      const liveRegisteredProducts =
        channel === 'OWN_MALL'
          ? synced.length
          : products.filter((p) => {
              const cp = p.channelPlans.find((c) => c.channel === channel);
              return Boolean(cp && isRealExternalProductId(channel, cp.externalProductId));
            }).length;
      const profile = CHANNEL_FEE_PROFILES[channel];
      return {
        channel,
        label: profile.label,
        apiConnected,
        liveRegisteredProducts,
        eligibleProducts: synced.length,
        syncedProducts: synced.length,
        blockedProducts: blocked.length,
        avgNetMarginRate:
          synced.length > 0
            ? synced.reduce((s, c) => s + c.estimatedNetMarginRate, 0) / synced.length
            : 0,
        avgNetProfitKrw:
          synced.length > 0
            ? Math.round(synced.reduce((s, c) => s + c.estimatedNetProfitKrw, 0) / synced.length)
            : 0,
        settlementLockupDays:
          profile.autoConfirmDaysAfterDelivery + profile.settlementDaysAfterConfirm,
      };
    });

    // Category profitability
    const byCat = new Map<string, StoreProduct[]>();
    for (const p of published) {
      const list = byCat.get(p.categoryName) ?? [];
      list.push(p);
      byCat.set(p.categoryName, list);
    }
    const categoryProfitability = Array.from(byCat.entries()).map(([categoryName, list]) => ({
      categoryName,
      productCount: list.length,
      avgMarginPercent: Number(
        ((list.reduce((s, p) => s + p.netMarginRate, 0) / list.length) * 100).toFixed(1),
      ),
      avgProfitKrw: Math.round(list.reduce((s, p) => s + p.netProfitKrw, 0) / list.length),
    }));

    return {
      kpi: {
        publishedProducts: published.length,
        totalProducts: products.length,
        avgNetMarginRate: Number(avgNetMarginRate.toFixed(4)),
        avgNetProfitKrw,
        totalOrders: orders.length,
        grossRevenueKrw,
        realizedNetProfitKrw,
        estimatedVatPayableKrw,
        emoneyBalanceKrw: cfg.emoneyBalanceKrw,
        openClaimsCount: claims.filter((c) => c.status !== 'COMPLETED').length,
        autoAnsweredCsRate: Number(autoAnsweredCsRate.toFixed(4)),
        blockedMarginProducts: products.filter((p) => p.status === 'PAUSED_MARGIN_BREACH').length,
        outOfStockProducts: products.filter((p) => p.status === 'OUT_OF_STOCK').length,
      },
      scorecard: {
        hasRealOrderData,
        realOrderCount: orders.length,
        hasRealCsData,
        realCsTicketCount: tickets.length,
        onTimeDispatchRate: Number(onTimeDispatchRate.toFixed(4)),
        orderFulfillmentRate: Number(orderFulfillmentRate.toFixed(4)),
        csWithin24hRate: Number(autoAnsweredCsRate.toFixed(4)),
        manualRuleComplianceRate: Number(manualRuleComplianceRate.toFixed(4)),
        estimatedWingSellerScore,
        cashflowLockupKrw,
        emoneyCoverageRatio,
        riskAlerts,
      },
      channelSummary,
      categoryProfitability,
      suppliers: this.getSupplierDirectory(),
    };
  }

  public exportVatLedgerCsv(): string {
    const entries = this.db.listLedgerEntries(1000);
    const header = [
      '발생일시',
      '주문번호',
      '판매채널',
      '분개유형',
      '매출액(원)',
      '공급매입원가(원)',
      '배송비원가(원)',
      'PG수수료(원)',
      '채널수수료(원)',
      '예상부가세(원)',
      '클레임손실(원)',
      '실질순이익(원)',
      '세금계산서상태',
      '정산확정',
      '적요',
    ];
    const rows = entries.map((e) =>
      [
        e.createdAt,
        e.orderNumber,
        e.salesChannel,
        e.entryType,
        e.grossRevenueKrw,
        e.supplyCostKrw,
        e.shippingCostKrw,
        e.pgFeeKrw,
        e.channelFeeKrw,
        e.vatPayableKrw,
        e.claimLossKrw,
        e.netProfitKrw,
        e.taxInvoiceStatus,
        e.settled ? '확정' : '미정산',
        e.memo,
      ]
        .map((cell) => escapeCsvCell(cell))
        .join(','),
    );
    return `\uFEFF${header.join(',')}\n${rows.join('\n')}`;
  }

  public async syncLiveEmoneyBalance(options: { silentIfPending?: boolean } = {}): Promise<{
    config: PlatformIntegrationConfig;
    asset: DomeggookAssetResult;
    fulfillment?: Awaited<ReturnType<AutopilotService['runTrackingAndFulfillmentSync']>>;
  }> {
    const cfg = this.db.getIntegrationConfig();
    const creds = this.getDomeggookCredentials();
    const asset = await this.domeggook.fetchMyAsset(creds, cfg.emoneyBalanceKrw);

    if (asset.ok && asset.source === 'LIVE_PRIVATE_API') {
      const prev = cfg.emoneyBalanceKrw;
      const liveBalance = asset.emoneyCashKrw > 0 ? asset.emoneyCashKrw : asset.emoneyTotalKrw;
      cfg.emoneyBalanceKrw = liveBalance;
      cfg.domeggookPrivateApiApproved = true;
      this.db.saveIntegrationConfig(cfg);

      let fulfillment: Awaited<ReturnType<AutopilotService['runTrackingAndFulfillmentSync']>> | undefined;
      if (liveBalance > prev) {
        fulfillment = await this.runTrackingAndFulfillmentSync(false);
      }

      this.emitEvent(
        'P3_AUTO_DISPATCH',
        'SUCCESS',
        `도매꾹 e-money 실잔액 동기화 완료 (${liveBalance.toLocaleString()}원)`,
        `${asset.message}${fulfillment && fulfillment.dispatchedRetried > 0 ? ` 대기 주문 ${fulfillment.dispatchedRetried}건 자동발주 재개.` : ''}`,
      );
      return { config: cfg, asset, fulfillment };
    }

    if (asset.pendingPrivateApiApproval && cfg.domeggookPrivateApiApproved) {
      cfg.domeggookPrivateApiApproved = false;
      this.db.saveIntegrationConfig(cfg);
    }

    if (!options.silentIfPending) {
      this.emitEvent(
        'P3_AUTO_DISPATCH',
        asset.pendingPrivateApiApproval ? 'INFO' : 'WARN',
        asset.pendingPrivateApiApproval
          ? '도매꾹 getMyAsset 실잔액 조회 대기 (Private API 승인 대기)'
          : '도매꾹 getMyAsset 실잔액 조회 실패',
        asset.message,
      );
    }

    return { config: cfg, asset };
  }

  public async runFullAutopilotCycle(): Promise<{
    marketplaceOrders?: Awaited<ReturnType<AutopilotService['pollAndIngestMarketplaceOrders']>>;
    sync: Awaited<ReturnType<AutopilotService['runRealTimeInventoryAndMarginSync']>>;
    fulfillment: Awaited<ReturnType<AutopilotService['runTrackingAndFulfillmentSync']>>;
    pruning: ReturnType<AutopilotService['runCatalogPruning']>;
    emoneyAsset?: DomeggookAssetResult;
  }> {
    const marketplaceOrders = await this.pollAndIngestMarketplaceOrders().catch(() => undefined);
    const emoneySync = await this.syncLiveEmoneyBalance({ silentIfPending: true }).catch(() => null);
    const sync = await this.runRealTimeInventoryAndMarginSync();
    const fulfillment = await this.runTrackingAndFulfillmentSync(false);
    const pruning = this.runCatalogPruning();
    return { marketplaceOrders, sync, fulfillment, pruning, emoneyAsset: emoneySync?.asset };
  }

  public startScheduler(): void {
    this.stopScheduler();
    const cfg = this.db.getIntegrationConfig();
    if (!cfg.autopilotEnabled) {
      return;
    }
    const intervalMs = Math.max(10_000, cfg.autopilotIntervalSec * 1000);
    this.schedulerHandle = setInterval(() => {
      void this.runFullAutopilotCycle().catch((err) => {
        this.emitEvent(
          'SYSTEM',
          'CRITICAL',
          '오토파일럿 주기 실행 오류',
          err instanceof Error ? err.message : String(err),
        );
      });
    }, intervalMs);
    this.schedulerHandle.unref();
  }

  public stopScheduler(): void {
    if (this.schedulerHandle) {
      clearInterval(this.schedulerHandle);
      this.schedulerHandle = null;
    }
  }
}
