/** Errors carry the HTTP status and the server's machine-readable type, so a
 *  caller can branch without matching on message text. */
export class HangerError extends Error {
  readonly status: number;
  readonly type: string;
  readonly requestId?: string;

  constructor(message: string, status: number, type: string, requestId?: string) {
    super(message);
    this.name = 'HangerError';
    this.status = status;
    this.type = type;
    this.requestId = requestId;
  }
}

/** The API key is missing, wrong, or revoked. */
export class AuthenticationError extends HangerError {
  constructor(message: string, requestId?: string) {
    super(message, 401, 'unauthorized', requestId);
    this.name = 'AuthenticationError';
  }
}

/** The request was rejected before any work happened — bad input. */
export class InvalidRequestError extends HangerError {
  constructor(message: string, requestId?: string) {
    super(message, 400, 'invalid_request', requestId);
    this.name = 'InvalidRequestError';
  }
}

/** No provider credentials are configured for the account. */
export class MissingCredentialsError extends HangerError {
  readonly provider?: string;
  constructor(message: string, provider?: string) {
    super(message, 503, 'missing_credentials');
    this.name = 'MissingCredentialsError';
    this.provider = provider;
  }
}

/** The service could not be reached at all. */
export class ConnectionError extends HangerError {
  constructor(message: string) {
    super(message, 0, 'connection_error');
    this.name = 'ConnectionError';
  }
}

export function errorFromResponse(
  status: number, body: unknown, requestId?: string,
): HangerError {
  const parsed = body as { error?: { type?: string; message?: string; provider?: string } };
  const type = parsed?.error?.type ?? 'api_error';
  const message = parsed?.error?.message ?? `Request failed with status ${status}`;

  if (status === 401) return new AuthenticationError(message, requestId);
  if (status === 400) return new InvalidRequestError(message, requestId);
  if (type === 'missing_credentials') {
    return new MissingCredentialsError(message, parsed?.error?.provider);
  }
  return new HangerError(message, status, type, requestId);
}
