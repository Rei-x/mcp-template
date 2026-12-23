import { checkLive } from "@/kit/auth/live-check";

const results = [
  // The file that runs in the Docker image.
  await checkLive(["bun", "dist/server.js"]),
  // The same as `bun run start`, which uses Node.
  await checkLive(["node", "--import", "tsx", "src/server.ts"]),
];
process.exit(results.every(Boolean) ? 0 : 1);
