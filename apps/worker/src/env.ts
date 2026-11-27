/** Worker bindings and vars. Generated config supplies these; no IDs are hard-coded. */
export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  /** 'production' | 'development' | 'test' */
  ENVIRONMENT?: string;
  INSTALLATION_ID?: string;
  APP_VERSION?: string;
  BUILD_ID?: string;
  /** ISO time the deployed build was made. */
  BUILD_TIME?: string;
  /** Comma-separated extra origins accepted for CSRF checks — honoured only in development. */
  DEV_ALLOWED_ORIGINS?: string;
  /** Secret: salt for hashing IP addresses in rate-limit buckets. Loss is harmless. */
  IP_HASH_SALT?: string;
  /** Optional secret enabling Turnstile verification on registration. */
  TURNSTILE_SECRET_KEY?: string;
}
