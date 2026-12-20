import {
  getInteractiveResponse,
  type AnyMessageContent,
  type ButtonsHeader,
  type InteractiveCarouselCard,
  type InteractiveHeader,
  type ListSection,
  type NativeFlowButton,
  type ReplyButton,
  type TemplateButton,
} from 'baileys';

export { getInteractiveResponse };

export function makeReplyButtonsContent(options: {
  body: string;
  footer?: string;
  header?: ButtonsHeader;
  buttons: ReplyButton[];
}): AnyMessageContent {
  return {
    replyButtons: {
      body: options.body,
      footer: options.footer,
      header: options.header,
      buttons: options.buttons,
    },
  };
}

export function makeListContent(options: {
  title?: string;
  body: string;
  footer?: string;
  buttonText: string;
  sections: ListSection[];
}): AnyMessageContent {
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

export function makeNativeFlowContent(options: {
  body?: string;
  footer?: string;
  header?: InteractiveHeader;
  buttons: NativeFlowButton[];
  messageParamsJson?: string;
}): AnyMessageContent {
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
export function makeCarouselContent(options: {
  body?: string;
  footer?: string;
  cards: InteractiveCarouselCard[];
}): AnyMessageContent {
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

export function makeTemplateContent(options: {
  body: string;
  footer?: string;
  header?: ButtonsHeader;
  buttons: TemplateButton[];
  templateId?: string;
}): AnyMessageContent {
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
