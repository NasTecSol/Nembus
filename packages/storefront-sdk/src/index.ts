/**
 * @nembus/storefront-sdk
 *
 * Zero-UI Storefront SDK initialized strictly with { baseUrl, storefrontKey }.
 *
 * Usage:
 *   import { createStorefrontSDK, StorefrontSDKOptions } from '@nembus/storefront-sdk'
 *   const sdk = createStorefrontSDK({ baseUrl, storefrontKey })
 *   const result = await sdk.bootstrap()
 */

import axios, { AxiosInstance, AxiosRequestConfig } from 'axios'

/** SDK options passed at initialization. */
export interface StorefrontSDKOptions {
  baseUrl: string        // Base API URL (e.g. http://localhost:8080 or https://api.nembus.example.com)
  storefrontKey: string  // The storefront app API key (X-Storefront-Key value)
  tenantSlug?: string    // Optional tenant slug for multi-tenant setups
  orgId?: number         // Optional organization ID
}

/** Intermediate cart add result. */
export interface CartAddResult {
  success: boolean
  cartId: string
  cartNumber?: string
  subtotal: string
  itemCount: number
  currencyCode: string
}

/** Intermediate cart update result. */
export interface CartUpdateResult {
  success: boolean
  cartId: string
  cartNumber?: string
  subtotal: string
  itemCount: number
  currencyCode: string
}

/** Intermediate cart remove result. */
export interface CartRemoveResult {
  success: boolean
  cartId: string
  cartNumber?: string
  subtotal: string
  itemCount: number
  currencyCode: string
}

/** Intermediate checkout result. */
export interface CheckoutResult {
  success: boolean
  orderNumber: string
  orderId: string
  subtotal: string
  discountAmount: string
  taxAmount: string
  totalAmount: string
  currencyCode: string
  status: string
}

/** Intermediate order cancel result. */
export interface OrderCancelResult {
  success: boolean
  orderNumber: string
  cancelledAt: string
}

/** Order result. */
export interface OrderResult {
  success: boolean
  order: OrderDetail
}

/** Cart item for SDK. */
export interface CartItem {
  productId: number
  productVariantId?: number
  quantity: number
  uomId: number
  priceListId: number
  customizationDetails?: Record<string, any>
  specTemplateId?: string
}

/** Shipping address for checkout. */
export interface ShippingAddress {
  street: string
  city: string
  country: string
  postalCode: string
}

/** Cart result. */
export interface CartResult {
  success: boolean
  cartId: string
  cartNumber?: string
  subtotal: string
  itemCount: number
  currencyCode: string
}

/** Order item. */
export interface OrderItem {
  productId: number
  productVariantId?: number
  productName: string
  sku: string
  quantity: number
  unitPrice: string
  lineTotal: string
}

/** Order summary. */
export interface OrderSummary {
  orderNumber: string
  orderId: string
  status: string
  subtotal: string
  total: string
  currencyCode: string
  createdAt: string
}

/** Order detail. */
export interface OrderDetail {
  orderNumber: string
  orderId: string
  status: string
  subtotal: string
  discountAmount: string
  taxAmount: string
  totalAmount: string
  currencyCode: string
  items: OrderItem[]
  shippingAddress: ShippingAddress
  billingAddress: ShippingAddress
  paymentMethod?: string
  createdAt: string
  deliveredAt?: string
}

/** Order list parameters. */
export interface OrderListParams {
  page?: number
  limit?: number
  status?: string
  search?: string
}

/** Order list result. */
export interface OrderListResult {
  success: boolean
  orders: OrderSummary[]
  total: number
  page: number
  limit: number
}

/** OTP authentication result. */
export interface AuthOTPResult {
  success: boolean
  requestId: string
  expiresAt: string
  /** Max attempts allowed for OTP verification */
  maxAttempts: number
  /** Cooldown in seconds between attempts */
  cooldownSeconds: number
}

/** OTP verification result. */
export interface AuthVerifyResult {
  success: boolean
  sessionToken: string
  customer: CustomerSummary
  expiresAt: string
}

/** Customer summary from auth. */
export interface CustomerSummary {
  id: string
  name: string
  email: string
  phone: string
  hasBalance: boolean
}

/** Auth refresh result. */
export interface AuthRefreshResult {
  success: boolean
  sessionToken: string
  expiresAt: string
}

/** Auth logout result. */
export interface AuthLogoutResult {
  success: boolean
  sessionRevoked: boolean
}

/** Auth me result. */
export interface AuthMeResult {
  success: boolean
  customer: CustomerSummary
}

/** Production work order. */
export interface ProductionWorkOrder {
  id: string
  status: string
  assignedTo: string // karigar name or partner
  createdAt: string
  startedAt?: string
  completedAt?: string
}

/** Customer notification result. */
export interface ProductionNotifyResult {
  success: boolean
  notified: boolean
  notificationMethod: 'sms' | 'whatsapp' | 'email'
  sentAt: string
}

/** Production timeline result. */
export interface ProductionTimelineResult {
  success: boolean
  orderNumber: string
  status: string
  workOrders: ProductionWorkOrder[]
  estimatedCompletion: string
}

/** Profile code enum. */
export type ProfileCode =
  | 'ProfileRetail'
  | 'ProfileWholesale'
  | 'ProfileSME Retail'
  | 'ProfileSME Cafe'
  | 'ProfileApparelBespokeAtelier'
  | 'ProfileClothingGarment'
  | 'ProfileHybridRetailWarehouseCafe'
  | 'ProfileHybridWarehouseRetailClothing'

/** Catalog product variant. */
export interface CatalogVariant {
  id: number
  sku: string
  attributes: Record<string, any>
  priceAdjustment: string
}

/** Catalog product image. */
export interface CatalogImage {
  url: string
  altText?: string
  isPrimary: boolean
}

/** Catalog product summary. */
export interface CatalogProduct {
  id: number
  slug: string
  name: string
  basePrice: string
  currencyCode: string
  images: CatalogImage[]
  variants?: CatalogVariant[]
}

/** Storefront capabilities. */
export interface StorefrontCapabilities {
  catalogRead: boolean
  cart: boolean
  checkout: boolean
  orders: boolean
  account: boolean
  priceLists: boolean
  specTemplates: boolean
  perpetualBOM: boolean
}

/** Price list summary. */
export interface PriceListSummary {
  id: number
  code: string
  name: string
  priceListType: string
  isActive: boolean
}

/** Summary of the authenticated storefront app. */
export interface StorefrontAppSummary {
  id: number
  name: string
  apiKeyPrefix: string
  scopes: string[]
  allowedOrigins: string[]
  isActive: boolean
  storeId: number
  defaultPriceListId: number
  channelType: string
  defaultCurrency: string
  allowedCurrencies: string[]
  allowedPaymentMethods: string[]
  whatsappOtpEnabled: boolean
}

/** Bootstrap result from the /api/storefront/v1/bootstrap endpoint. */
export interface BootstrapResult {
  storefrontApp: StorefrontAppSummary
  priceLists: PriceListSummary[]
  currencies: string[]
  paymentMethods: string[]
  capabilities: StorefrontCapabilities
  profile: ProfileCode
  /** The default price list ID to use for cart operations */
  defaultPriceListId: number
  /** The default currency code to use when none specified */
  defaultCurrency: string
}

/** Root SDK object returned by createStorefrontSDK(). */
export interface StorefrontSDK {
  bootstrap: () => Promise<BootstrapResult>
  catalog: () => Promise<CatalogResult>
  auth: {
    requestOTP: (phoneE164: string) => Promise<AuthOTPResult>
    verifyOTP: (otpCode: string) => Promise<AuthVerifyResult>
    refreshSession: () => Promise<AuthRefreshResult>
    logout: () => Promise<AuthLogoutResult>
    getMe: () => Promise<AuthMeResult>
  }
  cart: {
    create: (items?: CartItem[]) => Promise<CartResult>
    get: (cartId: string) => Promise<CartResult>
    addItem: (item: CartItem) => Promise<CartAddResult>
    updateItem: (cartItemId: string, delta?: number) => Promise<CartUpdateResult>
    removeItem: (cartItemId: string) => Promise<CartRemoveResult>
    checkout: (shippingAddress: ShippingAddress, paymentMethod?: string) => Promise<CheckoutResult>
  }
  orders: {
    list: (params?: OrderListParams) => Promise<OrderListResult>
    get: (orderNumberOrId: string) => Promise<OrderResult>
    cancel: (orderNumberOrId: string) => Promise<OrderCancelResult>
  }
  production: {
    getTimeline: (orderNumber: string) => Promise<ProductionTimelineResult>
    notifyCustomer: (orderNumber: string, notes?: string) => Promise<ProductionNotifyResult>
  }
}

/** Catalog result from the API. */
export interface CatalogResult {
  success: boolean
  products: CatalogProduct[]
  total: number
  page: number
  limit: number
  /** Total number of pages available */
  totalPages: number
}

/**
 * Creates a new Storefront SDK instance.
 *
 * @param options - Must provide baseUrl and storefrontKey
 * @returns A fully configured StorefrontSDK instance
 */
export function createStorefrontSDK(options: StorefrontSDKOptions): StorefrontSDK {
  const axiosInstance: AxiosInstance = axios.create({
    baseURL: options.baseUrl,
    timeout: 30000,
    headers: {
      'X-Storefront-Key': options.storefrontKey,
      'Content-Type': 'application/json',
      ...(options.tenantSlug && { 'X-Tenant-Slug': options.tenantSlug }),
    },
  })

  /** Internal helper for making API requests. */
  const api = async <T>(config: AxiosRequestConfig): Promise<T> => {
    const response = await axiosInstance.request<T>(config)
    return response.data
  }

  /** Bootstrap - fetch storefront app config and capabilities. */
  const bootstrap = async (): Promise<BootstrapResult> => {
    return api<BootstrapResult>({
      method: 'GET',
      url: '/api/storefront/v1/bootstrap',
    })
  }

  /** Catalog - fetch products from the storefront catalog. */
  const catalog = async (params?: {
    page?: number
    limit?: number
    search?: string
    currencyCode?: string
  }): Promise<CatalogResult> => {
    return api<CatalogResult>({
      method: 'GET',
      url: '/api/storefront/v1/catalog/products',
      params,
    })
  }

  /** Auth - OTP based authentication. */
  const auth = {
    requestOTP: async (phoneE164: string): Promise<AuthOTPResult> => {
      return api<AuthOTPResult>({
        method: 'POST',
        url: '/api/storefront/v1/auth/otp/request',
        data: { phoneE164 },
      })
    },
    verifyOTP: async (otpCode: string): Promise<AuthVerifyResult> => {
      return api<AuthVerifyResult>({
        method: 'POST',
        url: '/api/storefront/v1/auth/otp/verify',
        data: { otpCode },
      })
    },
    refreshSession: async (): Promise<AuthRefreshResult> => {
      return api<AuthRefreshResult>({
        method: 'POST',
        url: '/api/storefront/v1/auth/otp/refresh',
      })
    },
    logout: async (): Promise<AuthLogoutResult> => {
      return api<AuthLogoutResult>({
        method: 'POST',
        url: '/api/storefront/v1/auth/otp/logout',
      })
    },
    getMe: async (): Promise<AuthMeResult> => {
      return api<AuthMeResult>({
        method: 'GET',
        url: '/api/storefront/v1/auth/otp/me',
      })
    },
  }

  /** Cart - cart operations. */
  const cart = {
    create: async (items?: CartItem[]): Promise<CartResult> => {
      return api<CartResult>({
        method: 'POST',
        url: '/api/storefront/v1/carts',
        data: { items },
      })
    },
    get: async (cartId: string): Promise<CartResult> => {
      return api<CartResult>({
        method: 'GET',
        url: `/api/storefront/v1/carts/${cartId}`,
      })
    },
    addItem: async (item: CartItem): Promise<CartAddResult> => {
      return api<CartAddResult>({
        method: 'POST',
        url: '/api/storefront/v1/carts/items',
        data: item,
      })
    },
    updateItem: async (cartItemId: string, delta?: number): Promise<CartUpdateResult> => {
      return api<CartUpdateResult>({
        method: 'POST',
        url: `/api/storefront/v1/carts/items/${cartItemId}`,
        data: { delta },
      })
    },
    removeItem: async (cartItemId: string): Promise<CartRemoveResult> => {
      return api<CartRemoveResult>({
        method: 'DELETE',
        url: `/api/storefront/v1/carts/items/${cartItemId}`,
      })
    },
    checkout: async (shippingAddress: ShippingAddress, paymentMethod?: string): Promise<CheckoutResult> => {
      return api<CheckoutResult>({
        method: 'POST',
        url: '/api/storefront/v1/carts/checkout',
        data: { shippingAddress, paymentMethod },
      })
    },
  }

  /** Orders - order operations. */
  const orders = {
    list: async (params?: OrderListParams): Promise<OrderListResult> => {
      return api<OrderListResult>({
        method: 'GET',
        url: '/api/storefront/v1/orders',
        params,
      })
    },
    get: async (orderNumberOrId: string): Promise<OrderResult> => {
      return api<OrderResult>({
        method: 'GET',
        url: `/api/storefront/v1/orders/${orderNumberOrId}`,
      })
    },
    cancel: async (orderNumberOrId: string): Promise<OrderCancelResult> => {
      return api<OrderCancelResult>({
        method: 'POST',
        url: `/api/storefront/v1/orders/${orderNumberOrId}/cancel`,
      })
    },
  }

  /** Production - production timeline and notifications. */
  const production = {
    getTimeline: async (orderNumber: string): Promise<ProductionTimelineResult> => {
      return api<ProductionTimelineResult>({
        method: 'GET',
        url: `/api/storefront/v1/orders/${orderNumber}/production`,
      })
    },
    notifyCustomer: async (orderNumber: string, notes?: string): Promise<ProductionNotifyResult> => {
      return api<ProductionNotifyResult>({
        method: 'POST',
        url: `/api/storefront/v1/orders/${orderNumber}/production/notify`,
        data: { notes },
      })
    },
  }

  return {
    bootstrap,
    catalog,
    auth,
    cart,
    orders,
    production,
  }
}
