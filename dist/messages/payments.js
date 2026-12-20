import { proto } from 'baileys';
export function buildPaymentInviteMessage(options) {
    const enumMap = proto.Message.PaymentInviteMessage.ServiceType;
    const serviceType = enumMap[options.serviceType] ?? enumMap.UNKNOWN;
    return {
        paymentInviteMessage: {
            serviceType,
            ...(options.expiryTimestamp ? { expiryTimestamp: options.expiryTimestamp } : {}),
        },
    };
}
export function buildOrderMessage(options) {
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
export function buildRequestPaymentMessage(options) {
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
export function buildInvoiceMessage(options) {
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
