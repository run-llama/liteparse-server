import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  Server,
  ServerCredentials,
  status,
  type handleUnaryCall,
} from "@grpc/grpc-js";
import { expect, it } from "vitest";
import { ParserServiceService } from "../src/protogen/parser";

const exec = promisify(execFile);
const packageDir = fileURLToPath(new URL("../", import.meta.url));
const documentPath = fileURLToPath(
  new URL("../../../data/pe_deal_examples.pdf", import.meta.url),
);

function runClient(...args: string[]) {
  return exec(
    process.execPath,
    ["node_modules/jiti/lib/jiti-cli.mjs", "src/client.ts", ...args],
    {
      cwd: packageDir,
      timeout: 30_000,
    },
  );
}

it("exits unsuccessfully when the input file cannot be read", async () => {
  await expect(
    runClient("parse", documentPath + ".missing"),
  ).rejects.toMatchObject({
    code: 1,
    stderr: expect.stringContaining("ENOENT"),
  });
}, 40_000);

it("exits unsuccessfully when the service rejects each command", async () => {
  const server = new Server();
  const rejectRequest: handleUnaryCall<unknown, unknown> = (_, callback) => {
    callback({ code: status.INVALID_ARGUMENT, details: "test rejection" });
  };
  server.addService(ParserServiceService, {
    parse: rejectRequest,
    isComplex: rejectRequest,
    screenshot: rejectRequest,
  });
  try {
    const port = await new Promise<number>((resolve, reject) => {
      server.bindAsync(
        "127.0.0.1:0",
        ServerCredentials.createInsecure(),
        (error, port) => {
          if (error) reject(error);
          else resolve(port);
        },
      );
    });
    for (const command of ["parse", "is-complex", "screenshot"]) {
      await expect(
        runClient(command, documentPath, "--port", String(port)),
      ).rejects.toMatchObject({
        code: 1,
        stderr: expect.stringContaining("test rejection"),
      });
    }
  } finally {
    server.forceShutdown();
  }
}, 95_000);
