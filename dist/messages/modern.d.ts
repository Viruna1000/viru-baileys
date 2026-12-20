import { proto, type WAMessageKey } from 'baileys';
export interface ScheduledCallOptions {
    scheduledTimestampMs: number;
    callType?: 'VOICE' | 'VIDEO';
    title: string;
}
export declare function buildScheduledCallCreationMessage(options: ScheduledCallOptions): Record<string, unknown>;
export declare function buildScheduledCallEditMessage(key: WAMessageKey, editType?: 'UNKNOWN' | 'CANCEL'): Record<string, unknown>;
export declare function buildEventInviteMessage(options: {
    name: string;
    description?: string;
    startTime: number;
    endTime?: number;
    joinLink?: string;
    location?: {
        degreesLatitude: number;
        degreesLongitude: number;
        name?: string;
    };
    isCanceled?: boolean;
    extraGuestsAllowed?: boolean;
}): Record<string, unknown>;
/**
 * Builds an opt-in newsletter admin invite card (never auto-follows any channel!).
 */
export declare function buildNewsletterAdminInviteMessage(options: {
    newsletterJid: string;
    newsletterName: string;
    caption?: string;
    inviteExpiration?: number;
    jpegThumbnail?: Uint8Array;
}): Record<string, unknown>;
/**
 * Builds an opt-in newsletter follower invite card (never auto-follows any channel!).
 */
export declare function buildNewsletterFollowerInviteMessage(options: {
    newsletterJid: string;
    newsletterName?: string;
    caption?: string;
    jpegThumbnail?: Uint8Array;
}): Record<string, unknown>;
export declare function buildCommentMessage(targetMessageKey: WAMessageKey, text: string): Record<string, unknown>;
export declare function buildStatusQuotedMessage(options: {
    type?: number;
    text?: string;
    thumbnail?: Uint8Array;
}): Record<string, unknown>;
export declare function buildStatusAudienceMetadata(listName?: string, emoji?: string): Record<string, unknown>;
export declare function buildContactVCard(options: {
    displayName: string;
    phoneNumber: string;
    org?: string;
}): {
    displayName: string;
    vcard: string;
};
export declare function buildPinMessage(key: WAMessageKey, pin?: boolean, seconds?: 86400 | 604800 | 2592000): {
    pin: WAMessageKey;
    type: proto.PinInChat.Type;
    time: 86400 | 604800 | 2592000;
};
export declare function buildKeepMessage(key: WAMessageKey, keep?: boolean): {
    keep: WAMessageKey;
    type: number;
    time: number;
};
export declare function buildKeepInChatMessage(key: WAMessageKey, keep?: boolean): Record<string, unknown>;
export declare function buildStatusReactionMessage(key: WAMessageKey, emoji: string): Record<string, unknown>;
