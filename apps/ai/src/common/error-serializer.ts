import { HttpException } from '@nestjs/common';

export function serializeAiError(value: unknown) {
  const error =
    value && typeof value === 'object' && 'raw' in value && value.raw instanceof Error
      ? value.raw
      : value;
  if (error instanceof Error) {
    return {
      type: error.name,
      message: error.message,
      stack: error.stack,
      cause: error.cause,
      ...(error instanceof HttpException ? { status: error.getStatus() } : {}),
    };
  }
  return { message: String(error) };
}
