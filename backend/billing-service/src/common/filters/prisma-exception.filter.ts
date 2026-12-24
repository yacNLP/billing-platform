import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Prisma } from '@prisma/client';

/**
 * Safety net for database errors that a service did not translate itself.
 * Anything not recognized here stays a logged 500 without internal details.
 */
@Catch(
  Prisma.PrismaClientKnownRequestError,
  Prisma.PrismaClientUnknownRequestError,
)
export class PrismaExceptionFilter extends BaseExceptionFilter {
  catch(
    exception:
      | Prisma.PrismaClientKnownRequestError
      | Prisma.PrismaClientUnknownRequestError,
    host: ArgumentsHost,
  ) {
    super.catch(toHttpException(exception) ?? exception, host);
  }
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
