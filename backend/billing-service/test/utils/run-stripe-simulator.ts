import { StripeSimulator } from './stripe-simulator';

/**
 * The simulator on its own, for the browser tests and for a demonstration
 * without a Stripe account. The API needs these settings:
 *
 *   STRIPE_SECRET_KEY=sk_test_simulator
 *   STRIPE_WEBHOOK_SECRET=whsec_simulator
 *   STRIPE_API_URL=http://127.0.0.1:12112
 */
async function main(): Promise<void> {
  const simulator = new StripeSimulator();
  simulator.webhookUrl =
    process.env.STRIPE_WEBHOOK_URL ?? 'http://localhost:3000/stripe/webhook';
  await simulator.start(12112);
  console.log(`Stripe simulator (not Stripe) on ${simulator.url}`);
}

void main();
