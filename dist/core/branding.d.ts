export declare const VIRU_NAME = "VIRU Baileys";
export declare const VIRU_AUTHOR = "VIRU DEV";
export declare const VIRU_VERSION = "1.0.0";
/**
 * Default linked-device labels shown in WhatsApp -> Linked Devices.
 * Note: This is strictly a WhatsApp Web client descriptor tuple [deviceName, platform, version].
 */
export declare const ViruBrowsers: {
    readonly android: (name?: string, version?: string) => [string, string, string];
    readonly ubuntu: (name?: string, version?: string) => [string, string, string];
    readonly macOS: (name?: string, version?: string) => [string, string, string];
    readonly windows: (name?: string, version?: string) => [string, string, string];
    readonly custom: (name: string, platform: string, version?: string) => [string, string, string];
};
