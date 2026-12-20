import { proto } from 'baileys';
export function buildScheduledCallCreationMessage(options) {
    const callTypeMap = proto.Message.ScheduledCallCreationMessage.CallType;
    return {
        scheduledCallCreationMessage: {
            scheduledTimestampMs: options.scheduledTimestampMs,
            callType: callTypeMap[options.callType ?? 'VOICE'] ?? callTypeMap.VOICE,
            title: options.title,
        },
    };
}
export function buildScheduledCallEditMessage(key, editType = 'CANCEL') {
    const map = proto.Message.ScheduledCallEditMessage.EditType;
    return {
        scheduledCallEditMessage: {
            key,
            editType: map[editType] ?? map.UNKNOWN,
        },
    };
}
export function buildEventInviteMessage(options) {
    return {
        eventMessage: {
            isCanceled: Boolean(options.isCanceled),
            name: options.name,
            description: options.description,
            startTime: options.startTime,
            ...(options.endTime ? { endTime: options.endTime } : {}),
            ...(options.joinLink ? { joinLink: options.joinLink } : {}),
            ...(options.location ? { location: options.location } : {}),
            extraGuestsAllowed: Boolean(options.extraGuestsAllowed),
        },
    };
}
/**
 * Builds an opt-in newsletter admin invite card (never auto-follows any channel!).
 */
export function buildNewsletterAdminInviteMessage(options) {
    return {
        newsletterAdminInviteMessage: {
            newsletterJid: options.newsletterJid,
            newsletterName: options.newsletterName,
            caption: options.caption,
            inviteExpiration: options.inviteExpiration,
            jpegThumbnail: options.jpegThumbnail,
        },
    };
}
/**
 * Builds an opt-in newsletter follower invite card (never auto-follows any channel!).
 */
export function buildNewsletterFollowerInviteMessage(options) {
    return {
        newsletterFollowerInviteMessageV2: {
            newsletterJid: options.newsletterJid,
            newsletterName: options.newsletterName,
            caption: options.caption,
            jpegThumbnail: options.jpegThumbnail,
        },
    };
}
export function buildCommentMessage(targetMessageKey, text) {
    return {
        commentMessage: {
            targetMessageKey,
            message: {
                extendedTextMessage: { text },
            },
        },
    };
}
export function buildStatusQuotedMessage(options) {
    return {
        statusQuotedMessage: {
            type: options.type ?? 0,
            text: options.text,
            thumbnail: options.thumbnail,
        },
    };
}
export function buildStatusAudienceMetadata(listName = 'Close friends', emoji = '⭐') {
    return {
        statusAudienceMetadata: {
            listName,
            emoji,
        },
    };
}
export function buildContactVCard(options) {
    const digits = options.phoneNumber.replace(/\D/g, '');
    const lines = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${options.displayName}`,
        ...(options.org ? [`ORG:${options.org};`] : []),
        `TEL;type=CELL;type=VOICE;waid=${digits}:+${digits}`,
        'END:VCARD',
    ];
    return {
        displayName: options.displayName,
        vcard: lines.join('\n'),
    };
}
export function buildPinMessage(key, pin = true, seconds = 86400) {
    return {
        pin: key,
        type: pin ? proto.PinInChat.Type.PIN_FOR_ALL : proto.PinInChat.Type.UNPIN_FOR_ALL,
        time: seconds,
    };
}
export function buildKeepMessage(key, keep = true) {
    return {
        keep: key,
        type: keep ? 1 : 2,
        time: Math.floor(Date.now() / 1000),
    };
}
export function buildKeepInChatMessage(key, keep = true) {
    return {
        keepInChatMessage: {
            key,
            keepType: keep ? 1 : 2,
            timestampMs: Date.now(),
        },
    };
}
export function buildStatusReactionMessage(key, emoji) {
    return {
        reactionMessage: {
            key,
            text: emoji,
            senderTimestampMs: Date.now(),
        },
    };
}
