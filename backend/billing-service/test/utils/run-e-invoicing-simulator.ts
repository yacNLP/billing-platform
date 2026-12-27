import { EInvoicingSimulator } from './e-invoicing-simulator';

/**
 * The simulator on its own, for the browser tests and for a demonstration
 * without a platform. The API needs these settings:
 *
 *   EINVOICING_PLATFORM_NAME=Simulator
 *   EINVOICING_API_URL=http://127.0.0.1:12113/flow
 *   EINVOICING_TOKEN_URL=http://127.0.0.1:12113/token
 *   EINVOICING_SECRET_KEY=<openssl rand -base64 32>
 *
 * A company connects with "client-id" and "client-secret". To refuse an
 * invoice: curl -X POST "http://127.0.0.1:12113/report?number=INV-1-000001&code=210&reason=CMD_ERR"
 */
async function main(): Promise<void> {
  const simulator = await new EInvoicingSimulator().start(12113);
  console.log(`E-invoicing simulator (not a platform) on ${simulator.url}`);
}

void main();
