#!/usr/bin/env node
/**
 * AfterGlow Test Runner Script
 *
 * This script handles running TypeScript tests with proper path resolution
 * for Windows and Unix environments.
 */

import { execSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

console.log('🚀 Running AfterGlow tests...\n');

try {
  console.log('📝 Running unit tests...');
  execSync(`node --import tsx/esm --test src/shared/ticketmasterMapping.test.ts src/shared/eventUtils.test.ts src/server/shared/eventFees.test.ts`, {
    stdio: 'inherit',
    cwd: projectRoot,
  });

  console.log('\n✅ Unit tests completed successfully!\n');

  console.log('📝 Running server integration tests...');
  execSync(`node --import tsx/esm --test server.test.ts`, {
    stdio: 'inherit',
    cwd: projectRoot,
  });
  console.log('\n✅ Server tests completed successfully!\n');

  console.log('🎉 All tests completed!');
} catch (error) {
  console.error('\n❌ Tests failed:', error instanceof Error ? error.message : String(error));
  process.exit(1);
}
