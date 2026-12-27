import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderCii } from '../../src/e-invoicing/cii';
import { COLLECTED_SAMPLES, SAMPLES } from './e-invoice-samples';

/** Writes the samples, to check them with the official rules. */
const directory = process.argv[2] ?? 'tmp/e-invoices';
mkdirSync(join(directory, 'cii'), { recursive: true });
mkdirSync(join(directory, 'cdar'), { recursive: true });

for (const [name, [document, routing]] of Object.entries(SAMPLES)) {
  writeFileSync(
    join(directory, 'cii', `${name}.xml`),
    renderCii(document, routing),
  );
}

for (const [name, xml] of Object.entries(COLLECTED_SAMPLES)) {
  writeFileSync(join(directory, 'cdar', `${name}.xml`), xml);
}
