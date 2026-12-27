import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ConflictException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { reportError } from '../../monitoring/error-reporting';
import type { IdentifiedRequest } from '../../monitoring/request-logger';

/**
 * Safety net for what a service did not handle itself. Known database errors
 * get their HTTP status. Anything unexpected is reported, and stays a 500
 * without internal details.
 */
@Catch()
export class ApiExceptionFilter extends BaseExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const translated =
      exception instanceof Prisma.PrismaClientKnownRequestError ||
      exception instanceof Prisma.PrismaClientUnknownRequestError
        ? (toHttpException(exception) ?? exception)
        : exception;

    if (!isClientError(translated)) {
      const { requestId, tenantId } = host
        .switchToHttp()
        .getRequest<IdentifiedRequest>();
      reportError(exception, { requestId, tenantId });
    }

    super.catch(translated, host);
  }
}

/** Also true for the errors of the body parser, which are not HttpExceptions. */
function isClientError(exception: unknown): boolean {
  const status =
    exception instanceof HttpException
      ? exception.getStatus()
      : (exception as { statusCode?: unknown } | null)?.statusCode;

  return typeof status === 'number' && status < 500;
}

function toHttpException(
  exception:
    | Prisma.PrismaClientKnownRequestError
    | Prisma.PrismaClientUnknownRequestError,
) {
  if (exception instanceof Prisma.PrismaClientUnknownRequestError) {
    // Prisma has no error code for a number that does not fit its column.
    return exception.message.includes('Unable to fit integer value')
      ? new BadRequestException('A numeric value is out of range')
      : null;
  }

  switch (exception.code) {
    case 'P2002':
      return new ConflictException('Resource already exists');
    case 'P2003':
      return new ConflictException('Resource is referenced by other data');
    case 'P2025':
      return new NotFoundException('Resource not found');
    default:
      return null;
  }
}
