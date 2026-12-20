export const VIRU_NAME = 'VIRU Baileys';
export const VIRU_AUTHOR = 'VIRU DEV';
export const VIRU_VERSION = '1.0.0';

/**
 * Default linked-device labels shown in WhatsApp -> Linked Devices.
 * Note: This is strictly a WhatsApp Web client descriptor tuple [deviceName, platform, version].
 */
export const ViruBrowsers = {
  android: (name = VIRU_NAME, version = VIRU_VERSION): [string, string, string] => [name, 'Android', version],
  ubuntu: (name = VIRU_NAME, version = VIRU_VERSION): [string, string, string] => [name, 'Ubuntu', version],
  macOS: (name = VIRU_NAME, version = VIRU_VERSION): [string, string, string] => [name, 'Mac OS', version],
  windows: (name = VIRU_NAME, version = VIRU_VERSION): [string, string, string] => [name, 'Windows', version],
  custom: (name: string, platform: string, version = VIRU_VERSION): [string, string, string] => [name, platform, version],
} as const;
