import { getInteractiveResponse, type AnyMessageContent, type ButtonsHeader, type InteractiveCarouselCard, type InteractiveHeader, type ListSection, type NativeFlowButton, type ReplyButton, type TemplateButton } from 'baileys';
export { getInteractiveResponse };
export declare function makeReplyButtonsContent(options: {
    body: string;
    footer?: string;
    header?: ButtonsHeader;
    buttons: ReplyButton[];
}): AnyMessageContent;
export declare function makeListContent(options: {
    title?: string;
    body: string;
    footer?: string;
    buttonText: string;
    sections: ListSection[];
}): AnyMessageContent;
export declare function makeNativeFlowContent(options: {
    body?: string;
    footer?: string;
    header?: InteractiveHeader;
    buttons: NativeFlowButton[];
    messageParamsJson?: string;
}): AnyMessageContent;
/**
 * Builds a multi-card interactive carousel message (each card should carry image/video header).
 */
export declare function makeCarouselContent(options: {
    body?: string;
    footer?: string;
    cards: InteractiveCarouselCard[];
}): AnyMessageContent;
export declare function makeTemplateContent(options: {
    body: string;
    footer?: string;
    header?: ButtonsHeader;
    buttons: TemplateButton[];
    templateId?: string;
}): AnyMessageContent;
