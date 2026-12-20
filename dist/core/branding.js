export const VIRU_NAME = 'VIRU Baileys';
export const VIRU_AUTHOR = 'VIRU DEV';
export const VIRU_VERSION = '1.0.0';
/**
 * Default linked-device labels shown in WhatsApp -> Linked Devices.
 * Note: This is strictly a WhatsApp Web client descriptor tuple [deviceName, platform, version].
 */
export const ViruBrowsers = {
    android: (name = VIRU_NAME, version = VIRU_VERSION) => [name, 'Android', version],
    ubuntu: (name = VIRU_NAME, version = VIRU_VERSION) => [name, 'Ubuntu', version],
    macOS: (name = VIRU_NAME, version = VIRU_VERSION) => [name, 'Mac OS', version],
    windows: (name = VIRU_NAME, version = VIRU_VERSION) => [name, 'Windows', version],
    custom: (name, platform, version = VIRU_VERSION) => [name, platform, version],
};
