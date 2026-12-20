# Third-Party Notices

This internal file documents upstream open-source software and design references used in this project.
It is retained for MIT license compliance and does not affect user-facing branding.

## Runtime Dependencies

1. **Baileys** (`baileys` ^7.2.4) — MIT License
   - Copyright (c) WhiskeySockets / Rajeh Taher and contributors
   - https://github.com/WhiskeySockets/Baileys
   - Security note: Uses `>=7.2.2` (specifically `7.2.4+`) to include critical security patches.

2. **baileys-voip** (`baileys-voip` ^0.1.2) — MIT License
   - Copyright (c) WhiskeySockets and contributors
   - https://github.com/WhiskeySockets/Baileys/tree/master/packages/voip
   - Provides WebAssembly-compiled `whatsapp-rust` calling stack for 1:1/group voice & video calls and call links.

3. **lru-cache** (`lru-cache` ^11.0.2) — ISC License
   - Bounded LRU caches shared across multi-tenant bot instances.

## Design References & Adapted Patterns

4. **@itsliaaa/baileys** (`0.5.6`) — MIT License
   - Copyright (c) Lia Wynn / itsliaaa
   - https://github.com/itsliaaa/baileys
   - Informed clean payload builders for rich AI response messages (`richResponseMessage` / `botForwardedMessage`), code-block tokenization, tables, albums, Lottie stickers, payment messages, and `externalAdReply` helpers. No external donation/telemetry code is included.

5. **@dnuzi/baileys** (`0.2.3`) — MIT License
   - Copyright (c) DanuZz (@dnuzi)
   - https://npmjs.com/package/@dnuzi/baileys
   - Informed multi-session O(1) command routing, low-memory runtime discipline, MongoDB/SQLite auth patterns, and modern status/scheduled-call/poll/newsletter-invite message builder shapes. No runtime code from `@dnuzi/baileys` is bundled as a dependency.
