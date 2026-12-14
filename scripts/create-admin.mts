/**
 * Creates a member of Fowlex's own staff, who signs in to the admin console (admin.fowlex.com):
 *
 *   yarn admin:create --email ada@fowlex.com --name "Ada Obi" [--role super_admin]
 *
 * Prints a one-time password, once. At their first sign-in they choose their own password and set
 * up their authenticator app; nothing opens until they have. Reads MONGODB_URI from .env.local.
 */
import { parseArgs } from "node:util";

import mongoose from "mongoose";

import { createPlatformUser } from "../src/lib/admin/service";
import { ADMIN_ROLES, type AdminRole } from "../src/models/platform-user";

try {
  process.loadEnvFile(".env.local");
} catch {
  // Fine if the variables come from the environment instead.
}

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    name: { type: "string" },
    role: { type: "string", default: "super_admin" },
  },
});

const role = values.role as AdminRole;
if (!values.email || !values.name || !ADMIN_ROLES.includes(role)) {
  console.error(`Usage: yarn admin:create --email <email> --name "<name>" [--role ${ADMIN_ROLES.join("|")}]`);
  process.exit(1);
}
if (!process.env.MONGODB_URI) {
  console.error("MONGODB_URI is not set. Add it to .env.local (run `yarn db` for a local one).");
  process.exit(1);
}

const result = await createPlatformUser({ email: values.email, name: values.name, role });
await mongoose.disconnect();
if (!result.ok) {
  console.error(`Someone on the staff already has the email ${values.email}.`);
  process.exit(1);
}
console.log(`Created ${role} ${result.user.email}.`);
console.log(`One-time password: ${result.password}  (shown once; they choose their own at first sign-in)`);
