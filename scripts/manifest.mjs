/**
 * The extension manifest. Kept in code so the e2e build can add exactly one
 * extra host (127.0.0.1, where the test forms are served) and nothing else.
 */
export const ATS_HOSTS = [
  "https://*.greenhouse.io/*",
  "https://jobs.lever.co/*",
  "https://jobs.ashbyhq.com/*",
  "https://*.myworkdayjobs.com/*",
  "https://jobs.gem.com/*",
];

/**
 * Test-only public key so the unpacked e2e build gets a fixed extension id
 * (the private half was thrown away; nothing can be signed with it).
 */
export const E2E_KEY = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAsLiPnS4pPHbyOWw6RHtmtroyzB+XBD88kUt4qi9HqlXYBl3uN7EC1wakgbChUbMcUROT4Z1IZlt681q85RfGmiptSr0NbyfWH1D5UqnGPEBfJLxEc+bE9n0/rdDreireNyJQbrXBmyiQueW4ZU6851S8iksuAsdTBb3mXJVjyRF3dAz1l3og4cUteqUB+guPrHjXukPNG0bucGLw9dLtG5vXOcuK8o82K3Qupl7fE9pfkCGEhULLm+EAO5rqpJbqhi7eoDyoBp4ePzHT7gMbCvRi9mGSxqS53b+uIfNmQ/rmcKRZ6XSMSIH27GBAglED06zmppROiibK+qSqWcE+mQIDAQAB";
export const E2E_EXTENSION_ID = "jnalnfenfhnbdodafcmfpmkagaebgefl";

export function manifest({ e2e = false } = {}) {
  return {
    manifest_version: 3,
    name: "Apply Assist",
    version: "0.1.0",
    description: "Fills job application forms from a profile kept on your device. Never submits, never uploads, never sends data.",
    minimum_chrome_version: "120",
    action: { default_popup: "popup.html", default_title: "Apply Assist" },
    // activeTab: the page you opened the popup on. scripting: run the form reader there.
    // storage: your profile and application log, in chrome.storage.local only.
    permissions: ["activeTab", "scripting", "storage"],
    // Application forms are often an iframe from these hosts inside a company's
    // careers page; activeTab only covers the top page, so these are listed.
    host_permissions: e2e ? [...ATS_HOSTS, "http://127.0.0.1/*"] : ATS_HOSTS,
    ...(e2e ? { key: E2E_KEY } : {}),
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'",
    },
  };
}
