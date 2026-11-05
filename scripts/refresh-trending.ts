import { refreshTrending } from "../src/core/trending/refresh";

async function main(): Promise<void> {
  const result = await refreshTrending();
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
