/**
 * @module shared/errors
 * @requirement M3, M5
 * @why  Structured domain errors carry {code, message, hint, retryable} so both
 *       HTTP clients and external LLM agents can recover cleanly.
 * @failure-mode Defaults to retryable: false for safety/policy rejections.
 */

import type { ErrorCode } from "./enums.js";

export interface DomainErrorPayload {
  readonly code: ErrorCode;
  readonly message: string;
  readonly hint: string;
  readonly retryable: boolean;
  readonly details?: Record<string, unknown>;
}

export class DomainError extends Error {
  public readonly code: ErrorCode;
  public readonly httpStatus: number;
  public readonly hint: string;
  public readonly retryable: boolean;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: ErrorCode,
    message: string,
    options: {
      httpStatus?: number;
      hint: string;
      retryable?: boolean;
      details?: Record<string, unknown>;
    },
  ) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.httpStatus = options.httpStatus ?? 400;
    this.hint = options.hint;
    this.retryable = options.retryable ?? false;
    if (options.details !== undefined) {
      this.details = options.details;
    }
  }

  public toPayload(): DomainErrorPayload {
    const payload: DomainErrorPayload = {
      code: this.code,
      message: this.message,
      hint: this.hint,
      retryable: this.retryable,
    };
    if (this.details !== undefined) {
      return { ...payload, details: this.details };
    }
    return payload;
  }
}

export function notFoundError(resource: string): DomainError {
  return new DomainError("NOT_FOUND", `${resource} not found.`, {
    httpStatus: 404,
    hint: "Verify the identifier belongs to the current user.",
    retryable: false,
  });
}
