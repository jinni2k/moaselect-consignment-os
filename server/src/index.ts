import 'dotenv/config';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT || 4000);
const BIND_HOST = process.env.BIND_HOST || '0.0.0.0';

async function main(): Promise<void> {
  const runtime = createApp();
  await runtime.autopilot.bootstrapIfEmpty();
  runtime.autopilot.startScheduler();

  const server = runtime.app.listen(PORT, BIND_HOST, () => {
    process.stdout.write(
      `[MoaSelect] Autonomous Consignment Platform API listening on http://${BIND_HOST}:${PORT}\n`,
    );
  });

  const shutdown = () => {
    runtime.autopilot.stopScheduler();
    server.close(() => {
      runtime.db.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void main();
