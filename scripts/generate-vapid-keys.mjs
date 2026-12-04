import { generateVAPIDKeys } from "web-push";
import { randomBytes } from "node:crypto";

console.log("VAPID keys (copy the private key to server-only environment configuration):");
console.log(JSON.stringify(generateVAPIDKeys(), null, 2));
console.log(`PUSH_ENCRYPTION_KEY=${randomBytes(32).toString("base64url")}`);
