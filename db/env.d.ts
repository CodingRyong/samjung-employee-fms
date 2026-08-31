declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    FMS_OWNER_PASSWORD?: string;
    FMS_TRUSTED_HOSTS?: string;
    FMS_RELEASE_VERSION?: string;
    FMS_APP_ENVIRONMENT?: string;
    FMS_RATE_LIMIT_TEST_NOW_MS?: string;
  }
}
