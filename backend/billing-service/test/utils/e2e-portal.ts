import type { Server } from 'http';
import request from 'supertest';
import type { E2EClient } from './e2e-client';
import { sessionCookie } from './e2e-signup';

const SETTINGS = {
  companyName: 'Acme',
  billingEmail: 'billing@acme.test',
  addressLine1: '1 rue de la Paix',
  city: 'Paris',
  postalCode: '75002',
  country: 'FR',
  defaultCurrency: 'EUR',
  paymentTerms: 30,
};

/** Opens the portal of a company, and gives its key. */
export async function openPortal(
  admin: E2EClient,
  settings: { canCustomersCancel?: boolean; isPortalEnabled?: boolean } = {},
): Promise<string> {
  const res = await admin
    .put('/tenant-settings', {
      ...SETTINGS,
      isPortalEnabled: true,
      ...settings,
    })
    .expect(200);
  const { portalUrl } = res.body as { portalUrl: string | null };

  return portalUrl?.split('/portal/')[1] ?? '';
}

/** A customer in their browser: only a cookie tells who they are. */
export class PortalClient {
  private constructor(
    private readonly server: Server,
    readonly cookie: string,
  ) {}

  static async open(server: Server, token: string): Promise<PortalClient> {
    const res = await request(server)
      .post('/portal/session')
      .send({ token })
      .expect(204);

    return new PortalClient(server, sessionCookie(res));
  }

  /** With the link that an admin hands over when no email is sent. */
  static async signIn(
    server: Server,
    admin: E2EClient,
    customerId: number,
  ): Promise<PortalClient> {
    const res = await admin
      .post(`/customers/${customerId}/portal-access`)
      .expect(200);

    return PortalClient.open(
      server,
      (res.body as { url: string }).url.split('#')[1],
    );
  }

  get(path: string) {
    return request(this.server)
      .get(`/portal${path}`)
      .set('Cookie', this.cookie);
  }

  post(path: string, body?: object) {
    return request(this.server)
      .post(`/portal${path}`)
      .set('Cookie', this.cookie)
      .send(body);
  }

  patch(path: string, body: object) {
    return request(this.server)
      .patch(`/portal${path}`)
      .set('Cookie', this.cookie)
      .send(body);
  }

  delete(path: string) {
    return request(this.server)
      .delete(`/portal${path}`)
      .set('Cookie', this.cookie);
  }
}
