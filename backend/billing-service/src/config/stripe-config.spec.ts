import { getStripeConfig } from './env';

describe('getStripeConfig', () => {
  const initial = process.env;

  beforeEach(() => {
    process.env = { NODE_ENV: 'production' };
  });
  afterAll(() => {
    process.env = initial;
  });

  it('is off without a key', () => {
    expect(getStripeConfig()).toBeNull();
  });

  it('needs the secret of the events', () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_1';
    expect(() => getStripeConfig()).toThrow('STRIPE_WEBHOOK_SECRET');
  });

  it.each(['sk_live_1', 'rk_live_1'])(
    'takes real money only after a second decision: %s',
    (key) => {
      process.env.STRIPE_SECRET_KEY = key;
      process.env.STRIPE_WEBHOOK_SECRET = 'whsec_1';
      expect(() => getStripeConfig()).toThrow('STRIPE_LIVE_MODE_ENABLED');
      process.env.STRIPE_LIVE_MODE_ENABLED = 'true';
      expect(getStripeConfig()).toMatchObject({ isLive: true });
    },
  );

  it('never tells the key that it refuses', () => {
    process.env.STRIPE_SECRET_KEY = 'pk_test_visible';
    expect(() => getStripeConfig()).toThrow(
      'STRIPE_SECRET_KEY must be a secret key of Stripe.',
    );
  });

  it('refuses another server than Stripe in production', () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_1';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_1';
    process.env.STRIPE_API_URL = 'http://127.0.0.1:12112';
    expect(() => getStripeConfig()).toThrow('development only');
    process.env.NODE_ENV = 'test';
    expect(getStripeConfig()?.apiUrl?.port).toBe('12112');
  });
});
