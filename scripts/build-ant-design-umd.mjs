import fs from 'node:fs/promises';
import { runCommand } from '../src/process.mjs';

// Ant Design's dist script saves its React 18 build dependencies to the
// manifest. Preserve the candidate overrides and the original Jest dependencies.
const manifest = await fs.readFile('package.json');
try {
  await runCommand(['ut', 'dist']);
} finally {
  await fs.writeFile('package.json', manifest);
}
