// Must execute before any test imports ../src/config/env so automated tests stay isolated
// from local .env files and never depend on hardcoded defaults or real company credentials.
process.env.NODE_ENV = 'test';
process.env.DATA_STORE = 'local-json';
process.env.AUTH_MODE = 'password';
process.env.PART_MASTER_ADAPTER = 'mock';
process.env.DIRECTORY_ADAPTER = 'mock';
process.env.NOTIFICATION_ADAPTER = 'mock';
process.env.SMTP_TEST_MODE = 'false';
process.env.SMTP_TEST_RECIPIENT = '';
