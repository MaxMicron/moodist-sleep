import { spawn } from 'node:child_process';

import './sleep.mjs';

const web = spawn(
  'caddy',
  ['run', '--config', '/etc/caddy/Caddyfile', '--adapter', 'caddyfile'],
  {
    stdio: 'inherit',
  },
);
web.once('error', error => {
  console.error('Could not start the web server:', error.message);
  process.exit(1);
});
web.once('exit', code => process.exit(code ?? 1));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => web.kill(signal));
}
