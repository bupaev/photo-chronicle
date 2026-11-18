/** The keys that belong to the live site and nowhere else: a local build must never take them from `.env`. */
export const PRODUCTION_KEYS: readonly string[] = [
  "CHRONICLE_SITE_URL",
  "CHRONICLE_SITE_ORIGIN",
  "CHRONICLE_NOINDEX",
  "CHRONICLE_SESSION_SECRET",
  "CHRONICLE_GATE_PRIVATE_DIR",
  "CHRONICLE_GATE_CLIENT_IP_HEADER",
  "CHRONICLE_GATE_TRUSTED_PROXIES",
  "CHRONICLE_FTP_HOST",
  "CHRONICLE_FTP_USER",
  "CHRONICLE_FTP_DOCROOT",
  "CHRONICLE_FTP_PRIVATE",
];

