/** How long the whole list of shutdown steps may take before the app quits without waiting for it. */
export const SHUTDOWN_LIMIT_MS = 3000;

interface Step { name: string; run: () => void | Promise<void> }

/**
 * The things to do before the app quits, in the order they were added. A step may be
 * asynchronous; one that throws is logged and the others still run. The whole list has a time
 * limit, so a step that never finishes cannot keep the app alive. Running it again while it is
 * running (or after) gives the same result without running any step twice.
 */
export class ShutdownSteps {
  private readonly steps: Step[] = [];
  private running: Promise<void> | null = null;

  constructor(private readonly log: (message: string) => void = (m) => console.warn(m), private readonly limitMs = SHUTDOWN_LIMIT_MS) {}

  add(name: string, run: () => void | Promise<void>): void {
    this.steps.push({ name, run });
  }

  run(): Promise<void> {
    this.running ??= this.runAll();
    return this.running;
  }

  private async runAll(): Promise<void> {
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        timedOut = true;
        this.log(`Shutdown: the steps did not finish within ${this.limitMs} ms; quitting anyway`);
        resolve();
      }, this.limitMs);
    });
    const all = (async () => {
      for (const step of this.steps) {
        if (timedOut) return;
        try {
          await step.run();
        } catch (e) {
          this.log(`Shutdown step "${step.name}" failed: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    })();
    await Promise.race([all, limit]);
    clearTimeout(timer);
  }
}
