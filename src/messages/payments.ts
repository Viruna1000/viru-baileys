import { proto } from 'baileys';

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

export function buildPaymentInviteMessage(options: PaymentInviteOptions): Record<string, unknown> {
  const enumMap = proto.Message.PaymentInviteMessage.ServiceType;
  const serviceType = enumMap[options.serviceType] ?? enumMap.UNKNOWN;
  return {
    paymentInviteMessage: {
      serviceType,
      ...(options.expiryTimestamp ? { expiryTimestamp: options.expiryTimestamp } : {}),
    },
  };
}

export function buildOrderMessage(options: OrderMessageOptions): Record<string, unknown> {
  const statusMap = proto.Message.OrderMessage.OrderStatus;
  const surfaceMap = proto.Message.OrderMessage.OrderSurface;
  return {
    orderMessage: {
      orderId: options.orderId,
      thumbnail: options.thumbnail,
      itemCount: options.itemCount ?? 1,
      status: statusMap[options.status ?? 'INQUIRY'] ?? statusMap.INQUIRY,
      surface: surfaceMap[options.surface ?? 'CATALOG'] ?? surfaceMap.CATALOG,
      message: options.message,
      orderTitle: options.orderTitle,
      sellerJid: options.sellerJid,
      token: options.token,
      totalAmount1000: options.totalAmount1000 ?? 0,
      totalCurrencyCode: options.totalCurrencyCode ?? 'LKR',
    },
  };
}

export function buildRequestPaymentMessage(options: RequestPaymentOptions): Record<string, unknown> {
  return {
    requestPaymentMessage: {
      currencyCodeIso4217: options.currencyCode ?? 'LKR',
      amount1000: options.amount1000,
      requestFrom: options.requestFrom,
      noteMessage: options.noteMessage,
      ...(options.expiryTimestamp ? { expiryTimestamp: options.expiryTimestamp } : {}),
      ...(options.background ? { background: options.background } : {}),
    },
  };
}

export function buildInvoiceMessage(options: InvoiceMessageOptions): Record<string, unknown> {
  const attMap = proto.Message.InvoiceMessage.AttachmentType;
  return {
    invoiceMessage: {
      note: options.note,
      token: options.token,
      attachmentType: attMap[options.attachmentType ?? 'IMAGE'] ?? attMap.IMAGE,
      attachmentMimeType: options.attachmentMimeType,
      attachmentMediaKey: options.attachmentMediaKey,
      attachmentMediaKeyTimestamp: options.attachmentMediaKeyTimestamp,
      attachmentFileSha256: options.attachmentFileSha256,
      attachmentFileEncSha256: options.attachmentFileEncSha256,
      attachmentDirectPath: options.attachmentDirectPath,
      attachmentJpegThumbnail: options.attachmentJpegThumbnail,
    },
  };
}
