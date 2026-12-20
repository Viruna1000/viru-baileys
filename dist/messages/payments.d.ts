export interface PaymentInviteOptions {
    serviceType: 'UNKNOWN' | 'FBPAY' | 'NOVI' | 'UPI' | 'PIX';
    expiryTimestamp?: number;
}
export interface OrderMessageOptions {
    orderId: string;
    thumbnail?: Uint8Array;
    itemCount?: number;
    status?: 'INQUIRY' | 'ACCEPTED' | 'DECLINED';
    surface?: 'CATALOG';
    message?: string;
    orderTitle?: string;
    sellerJid?: string;
    token?: string;
    totalAmount1000?: number;
    totalCurrencyCode?: string;
}
export interface RequestPaymentOptions {
    currencyCode?: string;
    amount1000: number;
    requestFrom: string;
    noteMessage: Record<string, unknown>;
    expiryTimestamp?: number;
    background?: Record<string, unknown>;
}
export interface InvoiceMessageOptions {
    note: string;
    token?: string;
    attachmentType?: 'IMAGE' | 'PDF';
    attachmentMimeType?: string;
    attachmentMediaKey?: Uint8Array;
    attachmentMediaKeyTimestamp?: number;
    attachmentFileSha256?: Uint8Array;
    attachmentFileEncSha256?: Uint8Array;
    attachmentDirectPath?: string;
    attachmentJpegThumbnail?: Uint8Array;
}
export declare function buildPaymentInviteMessage(options: PaymentInviteOptions): Record<string, unknown>;
export declare function buildOrderMessage(options: OrderMessageOptions): Record<string, unknown>;
export declare function buildRequestPaymentMessage(options: RequestPaymentOptions): Record<string, unknown>;
export declare function buildInvoiceMessage(options: InvoiceMessageOptions): Record<string, unknown>;
