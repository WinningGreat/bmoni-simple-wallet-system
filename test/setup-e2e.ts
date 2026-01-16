// This file is used by jest-e2e.json for global setup
// Migrations are actually run in each test file's beforeAll hook
// to ensure they run with the same DataSource instance as the tests

export default async function setup() {
  // Wait a bit for database to be ready if using docker-compose
  await new Promise((resolve) => setTimeout(resolve, 1000));
  console.log('E2E test setup completed');
}
