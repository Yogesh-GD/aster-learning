export class AuthConfigurationError extends Error {
  constructor() {
    super("Authentication is not configured.");
    this.name = "AuthConfigurationError";
  }
}

export class AuthStoreError extends Error {
  constructor(readonly code = "STORAGE_UNAVAILABLE") {
    super(code === "STORAGE_UNAVAILABLE" ? "Authentication storage is unavailable." : code);
    this.name = "AuthStoreError";
  }
}
