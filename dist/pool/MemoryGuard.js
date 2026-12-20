import { EventEmitter } from 'node:events';
const MB = 1024 * 1024;
export class MemoryGuard extends EventEmitter {
    limitMB;
    softLimitMB;
    hardLimitMB;
    intervalMs;
    gcCooldownMs;
    onTrim;
    timer;
    lastGcAt = 0;
    currentLevel = 'ok';
    lastSnapshot;
    constructor(options = {}) {
        super();
        this.limitMB = options.limitMB ?? 512;
        this.softLimitMB = options.softLimitMB ?? 380;
        this.hardLimitMB = options.hardLimitMB ?? 440;
        this.intervalMs = options.intervalMs ?? 5_000;
        this.gcCooldownMs = options.gcCooldownMs ?? 15_000;
        this.onTrim = options.onTrim;
        this.lastSnapshot = this.sample();
    }
    get level() {
        return this.currentLevel;
    }
    get snapshot() {
        return this.lastSnapshot;
    }
    get isThrottled() {
        return this.currentLevel === 'hard';
    }
    sample() {
        const usage = process.memoryUsage();
        const rssMB = +(usage.rss / MB).toFixed(2);
        const heapUsedMB = +(usage.heapUsed / MB).toFixed(2);
        const heapTotalMB = +(usage.heapTotal / MB).toFixed(2);
        const externalMB = +(usage.external / MB).toFixed(2);
        const arrayBuffersMB = +(usage.arrayBuffers / MB).toFixed(2);
        const utilizationPct = +((rssMB / this.limitMB) * 100).toFixed(1);
        let level = 'ok';
        if (rssMB >= this.hardLimitMB)
            level = 'hard';
        else if (rssMB >= this.softLimitMB)
            level = 'soft';
        const snap = {
            rssMB,
            heapUsedMB,
            heapTotalMB,
            externalMB,
            arrayBuffersMB,
            limitMB: this.limitMB,
            utilizationPct,
            level,
            timestamp: Date.now(),
        };
        this.lastSnapshot = snap;
        return snap;
    }
    forceGC(ignoreCooldown = false) {
        const gcFn = globalThis.gc;
        if (typeof gcFn !== 'function')
            return false;
        const now = Date.now();
        if (!ignoreCooldown && now - this.lastGcAt < this.gcCooldownMs)
            return false;
        this.lastGcAt = now;
        gcFn();
        return true;
    }
    check() {
        const prev = this.currentLevel;
        const snap = this.sample();
        this.currentLevel = snap.level;
        if (snap.level === 'soft' || snap.level === 'hard') {
            try {
                this.onTrim?.();
            }
            catch {
                // Keep guard alive even if a trim callback fails.
            }
            this.forceGC(snap.level === 'hard');
        }
        if (snap.level !== prev) {
            this.emit('levelChange', snap, prev);
            if (snap.level === 'soft')
                this.emit('soft', snap);
            else if (snap.level === 'hard')
                this.emit('hard', snap);
            else
                this.emit('recovered', snap);
        }
        return snap;
    }
    start() {
        if (this.timer)
            return;
        this.timer = setInterval(() => this.check(), this.intervalMs);
        this.timer.unref?.();
    }
    stop() {
        if (!this.timer)
            return;
        clearInterval(this.timer);
        this.timer = undefined;
    }
}
