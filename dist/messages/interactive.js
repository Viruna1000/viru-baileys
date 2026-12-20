import { getInteractiveResponse, } from 'baileys';
export { getInteractiveResponse };
export function makeReplyButtonsContent(options) {
    return {
        replyButtons: {
            body: options.body,
            footer: options.footer,
            header: options.header,
            buttons: options.buttons,
        },
    };
}
export function makeListContent(options) {
    return {
        list: {
            title: options.title,
            body: options.body,
            footer: options.footer,
            buttonText: options.buttonText,
            sections: options.sections,
        },
    };
}
export function makeNativeFlowContent(options) {
    return {
        interactive: {
            body: options.body,
            footer: options.footer,
            header: options.header,
            nativeFlow: {
                buttons: options.buttons,
                messageParamsJson: options.messageParamsJson,
                messageVersion: 1,
            },
        },
    };
}
/**
 * Builds a multi-card interactive carousel message (each card should carry image/video header).
 */
export function makeCarouselContent(options) {
    return {
        interactive: {
            body: options.body,
            footer: options.footer,
            carousel: {
                cards: options.cards,
                messageVersion: 1,
            },
        },
    };
}
export function makeTemplateContent(options) {
    return {
        template: {
            body: options.body,
            footer: options.footer,
            header: options.header,
            buttons: options.buttons,
            templateId: options.templateId,
        },
    };
}
