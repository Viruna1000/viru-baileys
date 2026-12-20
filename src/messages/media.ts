import type {
  AnyMessageContent,
  MiscMessageGenerationOptions,
  StickerPackOptions,
  WAMediaUpload,
  WAMessage,
  WASocket,
} from 'baileys';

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
export async function sendAlbum(
  sock: WASocket,
  jid: string,
  items: AlbumMediaItem[],
  options?: MiscMessageGenerationOptions
): Promise<AlbumSendResult> {
  if (items.length === 0) {
    throw new RangeError('Album must contain at least 1 media item');
  }
  const imageCount = items.filter((i) => i.type === 'image').length;
  const videoCount = items.filter((i) => i.type === 'video').length;

  const albumMessage = await sock.sendMessage(
    jid,
    {
      album: {
        expectedImageCount: imageCount,
        expectedVideoCount: videoCount,
      },
    },
    options
  );

  const sentItems: Array<WAMessage | undefined> = [];
  if (albumMessage?.key) {
    for (const item of items) {
      const content =
        item.type === 'image'
          ? {
              image: item.media,
              caption: item.caption,
              association: { type: 'MEDIA_ALBUM' as const, parent: albumMessage.key },
            }
          : {
              video: item.media,
              caption: item.caption,
              association: { type: 'MEDIA_ALBUM' as const, parent: albumMessage.key },
            };
      sentItems.push(await sock.sendMessage(jid, content, options));
    }
  }
  return { albumMessage, items: sentItems };
}

export function buildStickerPackMessage(pack: StickerPackOptions): AnyMessageContent {
  return { stickerPack: pack };
}

export function wrapLottieStickerMessage(stickerContent: Record<string, unknown>): Record<string, unknown> {
  return {
    lottieStickerMessage: {
      message: stickerContent,
    },
  };
}

export function buildExternalAdReplyContext(ad: ExternalAdReplyOptions): Record<string, unknown> {
  return {
    externalAdReply: {
      title: ad.title,
      body: ad.body,
      mediaType: ad.mediaType ?? 1,
      ...(ad.thumbnail ? { thumbnail: ad.thumbnail } : {}),
      ...(ad.thumbnailUrl ? { thumbnailUrl: ad.thumbnailUrl } : {}),
      ...(ad.sourceUrl ? { sourceUrl: ad.sourceUrl } : {}),
      ...(ad.mediaUrl ? { mediaUrl: ad.mediaUrl } : {}),
      renderLargerThumbnail: Boolean(ad.renderLargerThumbnail),
      showAdAttribution: Boolean(ad.showAdAttribution),
    },
  };
}

export function buildVoiceNote(audio: WAMediaUpload, seconds?: number): AnyMessageContent {
  return {
    audio,
    mimetype: 'audio/ogg; codecs=opus',
    ptt: true,
    ...(seconds !== undefined ? { seconds } : {}),
  };
}

export function buildVideoNote(video: WAMediaUpload, caption?: string): AnyMessageContent {
  return {
    video,
    ptv: true,
    caption,
  };
}

export function asViewOnce<T extends AnyMessageContent>(content: T): T & { viewOnce: true } {
  return { ...content, viewOnce: true };
}

/**
 * Opt-in newsletter forwarded context badge (never attached automatically).
 */
export function buildForwardedNewsletterContext(options: {
  newsletterJid: string;
  newsletterName: string;
  serverMessageId?: number;
}): Record<string, unknown> {
  return {
    isForwarded: true,
    forwardingScore: 1,
    forwardedNewsletterMessageInfo: {
      newsletterJid: options.newsletterJid,
      newsletterName: options.newsletterName,
      ...(options.serverMessageId !== undefined ? { serverMessageId: options.serverMessageId } : {}),
    },
  };
}
