declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    FMS_OWNER_PASSWORD?: string;
    FMS_EMPLOYEE_INITIAL_PASSWORD?: string;
  }
}
