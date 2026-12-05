import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, Plugin } from 'vite';

function telemetryLogPlugin(): Plugin {
  const logDir = path.resolve(__dirname, 'logs');
  const logFile = path.join(logDir, 'drive_telemetry.jsonl');

  return {
    name: 'touge-telemetry-logger',
    configureServer(server) {
      fs.mkdirSync(logDir, { recursive: true });

      server.middlewares.use('/api/telemetry', (req, res, next) => {
        if (req.method !== 'POST') return next();
        if (req.url === '/clear') {
          fs.writeFileSync(logFile, '');
          res.statusCode = 200;
          res.end('ok');
          return;
        }
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', () => {
          try {
            if (body.length > 0) {
              fs.appendFileSync(logFile, body + (body.endsWith('\n') ? '' : '\n'));
            }
            res.statusCode = 200;
            res.end('ok');
          } catch (err) {
            res.statusCode = 500;
            res.end(String(err));
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [telemetryLogPlugin()],
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    target: 'es2022',
  },
});
