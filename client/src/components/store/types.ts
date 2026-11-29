import type {
  ProductPageBlueprint,
  SalesChannel,
  StoreProductOption,
  SupplierSource,
} from '@shared/types';

export interface PublicProduct {
  id: string;
  catalogCode: string;
  supplierSource: SupplierSource;
  supplierItemNo: string;
  title: string;
  categoryName: string;
  sellingPriceKrw: number;
  marketReferencePriceKrw: number;
  customerShippingFeeKrw: number;
  returnShippingFeeKrw: number;
  remoteAreaShippingFeeKrw: number;
  stockQty: number;
  originCountry: string;
  kcCertNumber: string | null;
  avgDispatchDays: number;
  thumbnailUrl: string;
  imageUrls: string[];
  detailImageUrls?: string[];
  videoUrls?: string[];
  detailHtml?: string;
  pageBlueprint?: ProductPageBlueprint;
  description: string;
  legalNotice: string;
  options: StoreProductOption[];
  keywords: string[];
  salesCount: number;
  channelBadges: Array<{
    channel: SalesChannel;
    label: string;
    priceKrw: number;
    url: string | null;
  }>;
}

export interface CartItem {
  product: PublicProduct;
  option: StoreProductOption;
  quantity: number;
}
