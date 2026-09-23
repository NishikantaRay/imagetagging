/** Errors carry the HTTP status and the server's machine-readable type, so a
 *  caller can branch without matching on message text. */
export declare class HangerError extends Error {
    readonly status: number;
    readonly type: string;
    readonly requestId?: string;
    constructor(message: string, status: number, type: string, requestId?: string);
}
/** The API key is missing, wrong, or revoked. */
export declare class AuthenticationError extends HangerError {
    constructor(message: string, requestId?: string);
}
/** The request was rejected before any work happened — bad input. */
export declare class InvalidRequestError extends HangerError {
    constructor(message: string, requestId?: string);
}
/** No provider credentials are configured for the account. */
export declare class MissingCredentialsError extends HangerError {
    readonly provider?: string;
    constructor(message: string, provider?: string);
}
/** The service could not be reached at all. */
export declare class ConnectionError extends HangerError {
    constructor(message: string);
}
export declare function errorFromResponse(status: number, body: unknown, requestId?: string): HangerError;
