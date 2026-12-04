export class AuthConfigurationError extends Error {
  constructor() {
    super("Authentication is not configured.");
    this.name = "AuthConfigurationError";
  }
}

export class AuthStoreError extends Error {
  readonly httpStatus?: number;
  readonly supabaseCode?: string;
  readonly operation?: string;
  readonly retryable: boolean;

  constructor(readonly code = "STORAGE_UNAVAILABLE", details: { httpStatus?: number; supabaseCode?: string; operation?: string; retryable?: boolean; cause?: unknown } = {}) {
    super(code === "STORAGE_UNAVAILABLE" ? "Authentication storage is unavailable." : code, { cause: details.cause });
    this.name = "AuthStoreError";
    this.httpStatus = details.httpStatus;
    this.supabaseCode = details.supabaseCode;
    this.operation = details.operation;
    this.retryable = details.retryable ?? (details.httpStatus === undefined || details.httpStatus === 429 || details.httpStatus >= 500);
  }
}
