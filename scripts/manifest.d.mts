export declare const ATS_HOSTS: string[];
export declare const E2E_KEY: string;
export declare const E2E_EXTENSION_ID: string;
export declare function manifest(opts?: { e2e?: boolean }): {
  permissions: string[];
  host_permissions: string[];
  content_security_policy: { extension_pages: string };
  [k: string]: unknown;
};
