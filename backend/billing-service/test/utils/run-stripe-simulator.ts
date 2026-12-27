import { StripeSimulator } from './stripe-simulator';

/**
 * The simulator on its own, for the browser tests and for a demonstration
 * without a Stripe account. The API needs these settings:
 *
 *   STRIPE_SECRET_KEY=sk_test_simulator
 *   STRIPE_WEBHOOK_SECRET=whsec_simulator
 *   STRIPE_PLATFORM_WEBHOOK_SECRET=whsec_platform_simulator
 *   STRIPE_API_URL=http://127.0.0.1:12112
 */
async function main(): Promise<void> {
  const simulator = new StripeSimulator();
  simulator.webhookUrl =
    process.env.STRIPE_WEBHOOK_URL ?? 'http://localhost:3000/stripe/webhook';
  // For the offers of the internal administration.
  simulator.addPrice(2900, { id: 'price_starter' });
  simulator.addPrice(7900, { id: 'price_business' });
  await simulator.start(12112);
  console.log(`Stripe simulator (not Stripe) on ${simulator.url}`);
}

void main();
