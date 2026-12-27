import {
  captureException,
  close,
  dedupeIntegration,
  init,
  isInitialized,
  linkedErrorsIntegration,
  onUncaughtExceptionIntegration,
  onUnhandledRejectionIntegration,
  type ErrorEvent,
} from '@sentry/node';

/** Only technical values: never a name, an email, a token or a request body. */
export type ErrorContext = {
  operation?: string;
  requestId?: string;
  tenantId?: number;
};

/** Sends unexpected errors to Sentry, or does nothing without SENTRY_DSN. */
export function initErrorReporting(): void {
  const dsn = process.env.SENTRY_DSN?.trim();

  if (!dsn) {
    return;
  }

  init({
    dsn,
    environment: process.env.NODE_ENV,
    release: process.env.APP_VERSION?.trim() || undefined,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    // The default integrations also attach the logs, the requests and the local
    // host name, which can hold personal data.
    defaultIntegrations: false,
    integrations: [
      dedupeIntegration(),
      linkedErrorsIntegration(),
      onUncaughtExceptionIntegration(),
      // strict: the process still stops, as it does without Sentry.
      onUnhandledRejectionIntegration({ mode: 'strict' }),
    ],
    maxBreadcrumbs: 0,
    serverName: 'api',
    beforeSend: withoutDatabaseValues,
  });
}

/** The messages of Prisma quote the values of the row: a name, an email. */
function withoutDatabaseValues(event: ErrorEvent): ErrorEvent {
  for (const exception of event.exception?.values ?? []) {
    if (exception.type?.startsWith('PrismaClient')) {
      exception.value = 'Database error, details in the API log';
    }
  }

  return event;
}

export function reportError(error: unknown, context: ErrorContext = {}): void {
  if (!isInitialized()) {
    return;
  }

  captureException(error, { tags: { ...context } });
}

/** Waits for the errors that are still being sent, before the process stops. */
export async function closeErrorReporting(): Promise<void> {
  if (isInitialized()) {
    await close(2000);
  }
}
