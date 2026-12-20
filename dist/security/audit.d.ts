export type AuditSeverity = 'info' | 'warn' | 'critical';
export interface AuditFinding {
    severity: AuditSeverity;
    rule: string;
    file: string;
    line: number;
    snippet: string;
}
export interface AuditReport {
    target: string;
    filesScanned: number;
    findings: AuditFinding[];
    summary: {
        critical: number;
        warn: number;
        info: number;
    };
    passed: boolean;
}
export declare function scanDirectory(targetPath: string): AuditReport;
