import cluster from 'node:cluster';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { logger } from '@trimly/logger';

/**
 * Redirect traffic is stateless and CPU-bound on one thread, so run one worker per core
 * (override with REDIRECT_WORKERS). A crashed worker is restarted; SIGTERM drains all of them.
 */
const workers = Math.max(
  1,
  Number(process.env.REDIRECT_WORKERS ?? Math.min(availableParallelism(), 4)),
);

if (cluster.isPrimary) {
  cluster.setupPrimary({ exec: fileURLToPath(new URL('./index.ts', import.meta.url)) });
  let stopping = false;
  for (let i = 0; i < workers; i++) cluster.fork();
  cluster.on('exit', (w, code) => {
    if (stopping) return;
    logger.warn('redirect worker exited; restarting', { pid: w.process.pid, code });
    cluster.fork();
  });
  for (const sig of ['SIGTERM', 'SIGINT'] as const) {
    process.on(sig, () => {
      stopping = true;
      for (const w of Object.values(cluster.workers ?? {})) w?.process.kill('SIGTERM');
      setTimeout(() => process.exit(0), 11_000).unref();
    });
  }
  logger.info('redirect-service primary started', { workers });
}
