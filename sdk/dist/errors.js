/** Errors carry the HTTP status and the server's machine-readable type, so a
 *  caller can branch without matching on message text. */
export class HangerError extends Error {
    status;
    type;
    requestId;
    constructor(message, status, type, requestId) {
        super(message);
        this.name = 'HangerError';
        this.status = status;
        this.type = type;
        this.requestId = requestId;
    }
}
/** The API key is missing, wrong, or revoked. */
export class AuthenticationError extends HangerError {
    constructor(message, requestId) {
        super(message, 401, 'unauthorized', requestId);
        this.name = 'AuthenticationError';
    }
}
/** The request was rejected before any work happened — bad input. */
export class InvalidRequestError extends HangerError {
    constructor(message, requestId) {
        super(message, 400, 'invalid_request', requestId);
        this.name = 'InvalidRequestError';
    }
}
/** No provider credentials are configured for the account. */
export class MissingCredentialsError extends HangerError {
    provider;
    constructor(message, provider) {
        super(message, 503, 'missing_credentials');
        this.name = 'MissingCredentialsError';
        this.provider = provider;
    }
}
/** The service could not be reached at all. */
export class ConnectionError extends HangerError {
    constructor(message) {
        super(message, 0, 'connection_error');
        this.name = 'ConnectionError';
    }
}
export function errorFromResponse(status, body, requestId) {
    const parsed = body;
    const type = parsed?.error?.type ?? 'api_error';
    const message = parsed?.error?.message ?? `Request failed with status ${status}`;
    if (status === 401)
        return new AuthenticationError(message, requestId);
    if (status === 400)
        return new InvalidRequestError(message, requestId);
    if (type === 'missing_credentials') {
        return new MissingCredentialsError(message, parsed?.error?.provider);
    }
    return new HangerError(message, status, type, requestId);
}
