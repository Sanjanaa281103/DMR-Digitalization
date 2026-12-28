// Must execute before any test imports ../src/config/env so automated tests stay isolated
// from local .env files and never depend on hardcoded defaults or real company credentials.
process.env.NODE_ENV = 'test';
process.env.DATA_STORE = 'local-json';
process.env.AUTH_MODE = 'mock-dev';
process.env.DEV_AUTH_SECRET = 'vitest-dev-only-session-secret';
process.env.DEV_TEMP_PASSWORD = 'TestTemp#2026';
process.env.PART_MASTER_ADAPTER = 'mock';
process.env.DIRECTORY_ADAPTER = 'mock';
process.env.APPROVAL_MAPPING_ADAPTER = 'mock';
process.env.NOTIFICATION_ADAPTER = 'mock';
process.env.SMTP_TEST_MODE = 'false';
process.env.SMTP_TEST_RECIPIENT = '';
process.env.DEV_STAGE12_TEST_APPROVER_ENABLED = 'false';
process.env.DEV_STAGE12_TEST_APPROVER_CODE = '';
