import argon2 from "argon2";

async function readPassword() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
}

const password = await readPassword();
if (!password || password.length > 1024) {
  process.stderr.write("Password input must contain between 1 and 1024 characters.\n");
  process.exitCode = 1;
} else {
  const hash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65_536,
    timeCost: 3,
    parallelism: 1,
    hashLength: 32,
  });
  process.stdout.write(`${hash}\n`);
}
