import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  Server,
  ServerCredentials,
  type ServerUnaryCall,
  type sendUnaryData,
} from "@grpc/grpc-js";
import { expect, it } from "vitest";
import {
  ParserServiceService,
  type ParseRequest,
  type ParseResponse,
} from "../src/protogen/parser";

const exec = promisify(execFile);
const packageDir = fileURLToPath(new URL("../", import.meta.url));

it("sends the document bytes and the separately supplied config", async () => {
  const directory = await mkdtemp(join(tmpdir(), "liteparse-grpc-client-"));
  const server = new Server();
  const requests: ParseRequest[] = [];
  server.addService(ParserServiceService, {
    parse(
      call: ServerUnaryCall<ParseRequest, ParseResponse>,
      callback: sendUnaryData<ParseResponse>,
    ) {
      requests.push(call.request);
      callback(null, { text: "parsed", pages: [] });
    },
  });
  try {
    const port = await new Promise<number>((resolve, reject) => {
      server.bindAsync(
        "127.0.0.1:0",
        ServerCredentials.createInsecure(),
        (error, boundPort) => {
          if (error) reject(error);
          else resolve(boundPort);
        },
      );
    });
    const document = Buffer.from("%PDF-1.4\n");
    const documentPath = join(directory, "example document.pdf");
    const configPath = join(directory, "parse config.json");
    await writeFile(documentPath, document);
    await writeFile(configPath, JSON.stringify({ dpi: 72, ocrEnabled: false }));

    for (const flag of ["--config-file", "-c"]) {
      const { stdout, stderr } = await exec(
        process.execPath,
        [
          "node_modules/jiti/lib/jiti-cli.mjs",
          "src/client.ts",
          "parse",
          documentPath,
          flag,
          configPath,
          "--port",
          String(port),
        ],
        { cwd: packageDir, timeout: 30_000 },
      );
      expect(stderr).toBe("");
      expect(stdout.trim()).toBe("parsed");
    }
    expect(requests).toHaveLength(2);
    for (const received of requests) {
      expect(Buffer.from(received.file)).toEqual(document);
      expect(received.config).toMatchObject({
        dpi: 72,
        ocrEnabled: false,
        maxPages: 500,
        ocrServerHeaders: [],
        ocrHedgeDelaysMs: [],
      });
    }
  } finally {
    server.forceShutdown();
    await rm(directory, { recursive: true, force: true });
  }
}, 90_000);
