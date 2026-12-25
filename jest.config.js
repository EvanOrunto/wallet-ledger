const project = (name, setupFiles = []) => ({
  displayName: name,
  testEnvironment: 'node',
  setupFiles: ['reflect-metadata', ...setupFiles],
  testMatch: [`<rootDir>/test/${name}/**/*.spec.ts`],
  transform: { '^.+\\.ts$': 'ts-jest' },
});

module.exports = {
  testTimeout: 30_000,
  projects: [project('unit'), project('integration', ['<rootDir>/test/support/environment.ts'])],
};
