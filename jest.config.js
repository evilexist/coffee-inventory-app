module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/*.test.js', '**/*.test.ts'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  moduleFileExtensions: ['js', 'ts', 'json'],
  transform: {
    '^.+\\.[jt]sx?$': 'babel-jest'
  }
};
