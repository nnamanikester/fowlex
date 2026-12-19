/**
 * Gives a member of Fowlex's staff a new one-time password when they've lost theirs:
 *
 *   yarn admin:reset-password --email ada@fowlex.com
 *
 * Prints it once. Every session they have ends and their authenticator is reset: at their next
 * sign-in they enter it, set up their authenticator app again and choose their own password. Reads MONGODB_URI from .env.local, so point
 * it at the database whose console you mean (production's, for admin.fowlex.com).
 */
import { parseArgs } from "node:util";

import mongoose from "mongoose";

import { resetPlatformPassword } from "../src/lib/admin/service";

try {
  process.loadEnvFile(".env.local");
} catch {
  // Fine if the variables come from the environment instead.
}

const { values } = parseArgs({ options: { email: { type: "string" } } });

if (!values.email) {
  console.error("Usage: yarn admin:reset-password --email <email>");
  process.exit(1);
}
if (!process.env.MONGODB_URI) {
  console.error("MONGODB_URI is not set. Add it to .env.local or pass it in the environment.");
  process.exit(1);
}

const result = await resetPlatformPassword(values.email);
await mongoose.disconnect();
if (!result.ok) {
  console.error(`Nobody on the staff has the email ${values.email}.`);
  process.exit(1);
}
console.log(`New one-time password for ${result.user.email}: ${result.password}`);
console.log("Shown once. Sessions ended and the authenticator reset: at the next sign-in they set up a new");
console.log("authenticator and choose their own password.");
