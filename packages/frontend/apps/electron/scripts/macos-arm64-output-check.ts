import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildType, productName } from './make-env.js';

const outputRoot = fileURLToPath(
  new URL(
    `../out/${buildType}/${productName}-darwin-arm64/${productName}.app/Contents/Resources`,
    import.meta.url
  )
);

fs.accessSync(path.resolve(outputRoot, 'app.asar'), fs.constants.R_OK);

console.log('Output check passed');
