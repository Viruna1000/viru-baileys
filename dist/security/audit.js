import fs from 'node:fs';
import path from 'node:path';
const ALLOWED_URL_HOSTS = /(whatsapp\.net|whatsapp\.com|fbcdn\.net|facebook\.com|github\.com|githubusercontent\.com|npmjs\.com|nodejs\.org|w3\.org|mozilla\.org|example\.com|localhost|127\.0\.0\.1|spdx\.org|json-schema\.org|typescriptlang\.org|iana\.org|ietf\.org|unicode\.org|stackoverflow\.com|baileys\.wiki|polymorfa\.com)/i;
const RULES = [
    {
        id: 'hardcoded-newsletter-jid',
        severity: 'critical',
        pattern: /120363\d{6,}/g,
    },
    {
        id: 'hardcoded-phone-jid',
        severity: 'warn',
        pattern: /\b\d{10,15}@s\.whatsapp\.net\b/g,
    },
    {
        id: 'auto-newsletter-follow-call',
        severity: 'critical',
        pattern: /\.newsletterFollow\s*\(/g,
        filter: (_m, file) => !/newsletter\.js$|newsletter\.ts$/.test(file),
    },
    {
        id: 'dynamic-eval',
        severity: 'critical',
        pattern: /\beval\s*\(|\bnew\s+Function\s*\(/g,
    },
    {
        id: 'large-base64-blob',
        severity: 'warn',
        pattern: /Buffer\.from\s*\(\s*['"][A-Za-z0-9+/=]{120,}['"]\s*,\s*['"]base64['"]/g,
    },
    {
        id: 'child-process-spawn',
        severity: 'info',
        pattern: /\bchild_process\b|\bspawn\s*\(|\bexecFile\s*\(|\bexecSync\s*\(/g,
    },
    {
        id: 'outbound-network-call',
        severity: 'info',
        pattern: /\bfetch\s*\(|\baxios\b|\bhttps?\.request\s*\(|\bnet\.connect\s*\(|\btls\.connect\s*\(/g,
    },
    {
        id: 'creds-file-access',
        severity: 'info',
        pattern: /creds\.json/g,
    },
    {
        id: 'external-url',
        severity: 'warn',
        pattern: /https?:\/\/[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]+/g,
        filter: (match) => !ALLOWED_URL_HOSTS.test(match),
    },
];
const CODE_EXTS = new Set(['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.json']);
function walkDir(root, files = []) {
    if (!fs.existsSync(root))
        return files;
    const stat = fs.statSync(root);
    if (stat.isFile()) {
        files.push(root);
        return files;
    }
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (entry.name === '.git' || entry.name === 'node_modules')
            continue;
        const full = path.join(root, entry.name);
        if (entry.isDirectory())
            walkDir(full, files);
        else if (CODE_EXTS.has(path.extname(entry.name)) && !entry.name.endsWith('.d.ts')) {
            files.push(full);
        }
    }
    return files;
}
export function scanDirectory(targetPath) {
    const abs = path.resolve(targetPath);
    const files = walkDir(abs);
    const findings = [];
    // Inspect package.json lifecycle scripts specifically.
    const pkgPath = path.join(abs, 'package.json');
    if (fs.existsSync(pkgPath) && fs.statSync(pkgPath).isFile()) {
        try {
            const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
            for (const hook of ['preinstall', 'install', 'postinstall', 'prepare']) {
                const cmd = pkg.scripts?.[hook];
                if (!cmd)
                    continue;
                const safeEngineCheck = hook === 'preinstall' && /engine-requirements\.js/.test(cmd);
                findings.push({
                    severity: safeEngineCheck ? 'info' : 'critical',
                    rule: `lifecycle-script:${hook}`,
                    file: 'package.json',
                    line: 1,
                    snippet: cmd.slice(0, 140),
                });
            }
        }
        catch {
            findings.push({
                severity: 'warn',
                rule: 'invalid-package-json',
                file: 'package.json',
                line: 1,
                snippet: 'Failed to parse package.json',
            });
        }
    }
    for (const file of files) {
        const rel = path.relative(abs, file) || path.basename(file);
        let content = '';
        try {
            content = fs.readFileSync(file, 'utf8');
        }
        catch {
            continue;
        }
        const lines = content.split(/\r?\n/);
        for (let i = 0; i < lines.length; i += 1) {
            const line = lines[i];
            if (line.length > 20_000)
                continue; // skip huge single-line generated proto bundles
            for (const rule of RULES) {
                rule.pattern.lastIndex = 0;
                let match;
                while ((match = rule.pattern.exec(line)) !== null) {
                    if (rule.filter && !rule.filter(match[0], rel, line))
                        continue;
                    findings.push({
                        severity: rule.severity,
                        rule: rule.id,
                        file: rel,
                        line: i + 1,
                        snippet: line.trim().slice(0, 140),
                    });
                    if (findings.length >= 500)
                        break;
                }
                if (findings.length >= 500)
                    break;
            }
            if (findings.length >= 500)
                break;
        }
        if (findings.length >= 500)
            break;
    }
    const summary = { critical: 0, warn: 0, info: 0 };
    for (const f of findings)
        summary[f.severity] += 1;
    return {
        target: abs,
        filesScanned: files.length,
        findings,
        summary,
        passed: summary.critical === 0,
    };
}
