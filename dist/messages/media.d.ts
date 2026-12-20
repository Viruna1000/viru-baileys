import type { AnyMessageContent, MiscMessageGenerationOptions, StickerPackOptions, WAMediaUpload, WAMessage, WASocket } from 'baileys';
export interface AlbumMediaItem {
    type: 'image' | 'video';
    media: WAMediaUpload;
    caption?: string;
}
export interface ExternalAdReplyOptions {
    title: string;
    body?: string;
    mediaType?: 0 | 1 | 2;
    thumbnail?: Uint8Array;
    thumbnailUrl?: string;
    sourceUrl?: string;
    mediaUrl?: string;
    renderLargerThumbnail?: boolean;
    showAdAttribution?: boolean;
}
export interface AlbumSendResult {
    albumMessage: WAMessage | undefined;
    items: Array<WAMessage | undefined>;
}
/**
 * Sends a grouped photo/video album using Baileys v7.2.4 native `album` + `MEDIA_ALBUM` association.
 */
export declare function sendAlbum(sock: WASocket, jid: string, items: AlbumMediaItem[], options?: MiscMessageGenerationOptions): Promise<AlbumSendResult>;
export declare function buildStickerPackMessage(pack: StickerPackOptions): AnyMessageContent;
export declare function wrapLottieStickerMessage(stickerContent: Record<string, unknown>): Record<string, unknown>;
export declare function buildExternalAdReplyContext(ad: ExternalAdReplyOptions): Record<string, unknown>;
export declare function buildVoiceNote(audio: WAMediaUpload, seconds?: number): AnyMessageContent;
export declare function buildVideoNote(video: WAMediaUpload, caption?: string): AnyMessageContent;
export declare function asViewOnce<T extends AnyMessageContent>(content: T): T & {
    viewOnce: true;
};
/**
 * Opt-in newsletter forwarded context badge (never attached automatically).
 */
export declare function buildForwardedNewsletterContext(options: {
    newsletterJid: string;
    newsletterName: string;
    serverMessageId?: number;
}): Record<string, unknown>;
