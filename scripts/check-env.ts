#!/usr/bin/env tsx
/**
 * Validate the current process environment for a production deployment.
 *
 * Usage:
 *   pnpm check:env
 *
 * This command never reads an env file and never prints a value. It exits 1 when
 * a required variable is missing or invalid.
 */
import { checkEnv, formatEnvCheck } from "../src/core/config/env-check";

const result = checkEnv(process.env);
console.log(formatEnvCheck(result));
process.exit(result.ok ? 0 : 1);
