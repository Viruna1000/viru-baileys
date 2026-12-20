# 03 — Messages, Interactive UI, AI Rich Responses & Payments

All standard `baileys@7.2.4` APIs are re-exported directly from `viru-baileys`, plus clean builders for extended UI, AI rich responses, albums, Lottie stickers, payments, and modern message types.

---

## 1. Interactive Messages (Buttons, Lists, Native Flow, Carousels, Templates)

```ts
import {
  getInteractiveResponse,
  makeCarouselContent,
  makeListContent,
  makeNativeFlowContent,
  makeReplyButtonsContent,
  makeTemplateContent,
} from 'viru-baileys';

// Reply Buttons (sent as native flow quick replies so Android/iOS/Web render them)
await bot.viru.sendReplyButtons(jid, {
  body: 'Choose an option:',
  footer: 'VIRU Baileys',
  header: { title: 'Main Menu' },
  buttons: [
    { id: 'btn_status', text: 'Status' },
    { id: 'btn_help', text: 'Help' },
  ],
}, quoted);

// Single-select List
await bot.viru.sendList(jid, {
  title: 'Services',
  body: 'Pick a service below',
  footer: 'VIRU DEV',
  buttonText: 'Open Menu',
  sections: [
    {
      title: 'General',
      rows: [
        { id: 'srv_info', title: 'Bot Info', description: 'Check uptime & RAM' },
        { id: 'srv_call', title: 'Call Support', description: 'Voice & video bot' },
      ],
    },
  ],
}, quoted);

// Native Flow CTAs (do NOT mix quick_reply and CTA buttons in one message!)
await bot.viru.sendNativeFlow(jid, {
  body: 'Quick links',
  footer: 'VIRU Baileys',
  buttons: [
    { type: 'cta_url', text: 'Website', url: 'https://example.com' },
    { type: 'cta_copy', text: 'Copy Code', code: 'VIRU2026' },
    { type: 'cta_call', text: 'Call Us', phoneNumber: '+94771234567' },
  ],
});

// Multi-card Carousel (each card should include an image or video header)
await bot.viru.sendCarousel(jid, {
  body: 'Featured Packs',
  footer: 'Swipe ->',
  cards: [
    {
      header: { title: 'Basic', image: { url: 'https://example.com/1.jpg' } },
      body: '512 MB Eco Setup',
      buttons: [{ type: 'quick_reply', id: 'buy_basic', text: 'Select' }],
    },
    {
      header: { title: 'Pro', image: { url: 'https://example.com/2.jpg' } },
      body: 'VoIP + Multi-Bot',
      buttons: [{ type: 'quick_reply', id: 'buy_pro', text: 'Select' }],
    },
  ],
});

// Reading button / list / carousel / native flow replies
const reply = getInteractiveResponse(msg);
if (reply) {
  console.log(reply.type, reply.id);
}
```

---

## 2. AI Rich Responses (Markdown, Syntax-Highlighted Code, Tables, LaTeX, AI Badge)

```ts
import { attachAiFlag, buildRichResponseMessage } from 'viru-baileys';

// Shorthand via sock.viru helper
await bot.viru.sendRichResponse(jid, {
  text: 'Here is your **deployment summary**:',
  code: 'const bot = await createViruSocket({ botId: "b1", auth });',
  language: 'typescript',
  table: {
    title: 'Dyno Limits',
    rows: [
      { isHeading: true, items: ['Setting', 'Value'] },
      { items: ['Max Bots', '50'] },
      { items: ['Global Calls', '2'] },
    ],
  },
});

// Or build raw payload with mixed ordered sections (including LaTeX)
const payload = buildRichResponseMessage({
  sections: [
    { kind: 'text', text: 'Formula & code example:' },
    { kind: 'latex', text: 'E = mc^2' },
    { kind: 'code', language: 'python', code: 'def hi():\n    return "VIRU"' },
  ],
  wrapAsBotForwarded: true,
  includeBotMetadata: true,
});
await bot.viru.sendRawProto(jid, payload);

// Attach AI metadata context onto any payload
const withAi = attachAiFlag({ extendedTextMessage: { text: 'AI Reply' } }, true);
```

---

## 3. Media, Albums, Stickers, Lottie, PTT, PTV, View-Once & External Ad Reply

```ts
import fs from 'node:fs';
import {
  asViewOnce,
  buildExternalAdReplyContext,
  buildForwardedNewsletterContext,
  buildStickerPackMessage,
  buildVideoNote,
  buildVoiceNote,
  wrapLottieStickerMessage,
} from 'viru-baileys';

// Grouped image + video Album
await bot.viru.sendAlbum(jid, [
  { type: 'image', media: fs.readFileSync('./1.jpg'), caption: 'Photo 1' },
  { type: 'video', media: fs.readFileSync('./2.mp4'), caption: 'Video 2' },
]);

// Voice note (PTT) & Video note (PTV)
await bot.sock.sendMessage(jid, buildVoiceNote(fs.readFileSync('./voice.ogg'), 12));
await bot.sock.sendMessage(jid, buildVideoNote(fs.readFileSync('./round.mp4')));

// View-once media
await bot.sock.sendMessage(jid, asViewOnce({ image: fs.readFileSync('./secret.jpg') }));

// Sticker pack (up to 60 stickers via Baileys v7.2.4)
await bot.sock.sendMessage(
  jid,
  buildStickerPackMessage({
    name: 'VIRU Pack',
    publisher: 'VIRU DEV',
    stickers: [{ data: fs.readFileSync('./s1.webp'), emojis: ['🔥'] }],
  })
);

// Lottie sticker wrapper
await bot.viru.sendRawProto(jid, wrapLottieStickerMessage({ stickerMessage: { isLottie: true } }));

// External Ad Reply contextInfo (attach inside sendMessage or extendedTextMessage)
const adCtx = buildExternalAdReplyContext({
  title: 'VIRU Baileys',
  body: 'Multi-tenant WhatsApp SDK',
  sourceUrl: 'https://example.com',
  renderLargerThumbnail: true,
});
await bot.sock.sendMessage(jid, {
  text: 'Check this out!',
  contextInfo: adCtx,
});

// Opt-in forwarded newsletter context (NEVER attached automatically)
const nlCtx = buildForwardedNewsletterContext({
  newsletterJid: '1234567890@newsletter',
  newsletterName: 'My Channel',
});
```

---

## 4. Payments & Commerce

```ts
import {
  buildInvoiceMessage,
  buildOrderMessage,
  buildPaymentInviteMessage,
  buildRequestPaymentMessage,
} from 'viru-baileys';

// serviceType: 'UNKNOWN' | 'FBPAY' | 'NOVI' | 'UPI' | 'PIX'
await bot.viru.sendRawProto(jid, buildPaymentInviteMessage({ serviceType: 'UPI' }));

await bot.viru.sendRawProto(
  jid,
  buildOrderMessage({
    orderId: 'ORD-1001',
    itemCount: 2,
    totalCurrencyCode: 'LKR',
    totalAmount1000: 1500_000, // LKR 1,500.00
    orderTitle: 'Bot Hosting',
    status: 'INQUIRY',
  })
);

await bot.viru.sendRawProto(
  jid,
  buildRequestPaymentMessage({
    currencyCode: 'LKR',
    amount1000: 500_000,
    requestFrom: jid,
    noteMessage: { extendedTextMessage: { text: 'Monthly subscription' } },
  })
);

await bot.viru.sendRawProto(
  jid,
  buildInvoiceMessage({ note: 'Invoice #1001', attachmentType: 'PDF' })
);
```

---

## 5. Modern Helpers (Scheduled Calls, Events, Status, Contacts, Pin/Keep, Newsletter Invites)

```ts
import {
  buildCommentMessage,
  buildContactVCard,
  buildEventInviteMessage,
  buildKeepInChatMessage,
  buildNewsletterAdminInviteMessage,
  buildNewsletterFollowerInviteMessage,
  buildPinMessage,
  buildScheduledCallCreationMessage,
  buildScheduledCallEditMessage,
  buildStatusAudienceMetadata,
  buildStatusQuotedMessage,
  buildStatusReactionMessage,
} from 'viru-baileys';

// Scheduled call create / cancel ('VOICE' | 'VIDEO')
const sched = buildScheduledCallCreationMessage({
  scheduledTimestampMs: Date.now() + 3600_000,
  callType: 'VIDEO',
  title: 'Team Sync',
});
await bot.viru.sendRawProto(jid, sched);

// Event invite
await bot.viru.sendRawProto(
  jid,
  buildEventInviteMessage({
    name: 'Live Stream',
    description: 'Launch event',
    startTime: Math.floor(Date.now() / 1000) + 7200,
    joinLink: 'https://example.com/live',
  })
);

// Contact vCard
const vcard = buildContactVCard({ displayName: 'VIRU DEV', phoneNumber: '+94 77 123 4567' });
await bot.sock.sendMessage(jid, { contacts: { displayName: vcard.displayName, contacts: [vcard] } });

// Pin / Keep
await bot.sock.sendMessage(jid, buildPinMessage(msg.key, true, 86400));
await bot.viru.sendRawProto(jid, buildKeepInChatMessage(msg.key, true));

// Comment, Status helpers & Opt-in Newsletter invite cards
buildCommentMessage(msg.key, 'Nice post!');
buildStatusQuotedMessage({ text: 'Quoted status' });
buildStatusAudienceMetadata('Close friends', '⭐');
buildStatusReactionMessage(msg.key, '❤️');
buildNewsletterAdminInviteMessage({ newsletterJid: 'id@newsletter', newsletterName: 'My Channel' });
buildNewsletterFollowerInviteMessage({ newsletterJid: 'id@newsletter', newsletterName: 'My Channel' });
```

## 6. Safe Rate-Limited Sending

```ts
// Automatically enforces per-JID rate limit + optional random jitter
await bot.viru.sendSafe(jid, { text: 'Hello safely!' });
```
