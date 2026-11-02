import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { CoreRequest, CoreResponse } from "@outdeck/design-model";

export class DesignError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function designBinary(kind: "core" | "export"): string {
  const configured =
    process.env[kind === "core" ? "DESIGN_CORE_BIN" : "DESIGN_EXPORT_BIN"];
  if (configured) return configured;
  const extension = process.platform === "win32" ? ".exe" : "";
  const names =
    kind === "core"
      ? ["outdeck-design-core", "design-core"]
      : ["outdeck-export"];
  const folder = kind === "core" ? "design-core" : "design-export";
  for (const name of names)
    for (const profile of ["release", "debug"]) {
      const path = resolve(
        __dirname,
        "../../../",
        folder,
        "target",
        profile,
        name + extension,
      );
      if (existsSync(path)) return path;
    }
  throw new DesignError(
    503,
    "DESIGN_RUNTIME_UNAVAILABLE",
    "O núcleo de design ainda não foi instalado neste ambiente.",
  );
}

/** Documents travel over stdin, never command arguments or a shell. */
export async function runDesignProcess(
  binary: string,
  payload: unknown,
  args: string[] = [],
  signal?: AbortSignal,
  timeoutMs = 20_000,
): Promise<any> {
  const input = JSON.stringify(payload);
  if (Buffer.byteLength(input) > 160 * 1024 * 1024)
    throw new DesignError(
      413,
      "DESIGN_TOO_LARGE",
      "O pedido excede o tamanho permitido.",
    );
  if (signal?.aborted)
    throw new DesignError(499, "DESIGN_CANCELLED", "Pedido interrompido.");
  return new Promise((accept, reject) => {
    const child = spawn(binary, args, {
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let output = "",
      bytes = 0,
      settled = false;
    const finish = (error?: Error, value?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (error) {
        child.kill();
        reject(error);
      } else accept(value);
    };
    const abort = () =>
      finish(
        new DesignError(
          499,
          "DESIGN_CANCELLED",
          "Pedido interrompido. As alterações confirmadas foram preservadas.",
        ),
      );
    const timer = setTimeout(
      () =>
        finish(
          new DesignError(
            504,
            "DESIGN_RUNTIME_TIMEOUT",
            "O processamento de design excedeu o tempo permitido.",
          ),
        ),
      timeoutMs,
    );
    signal?.addEventListener("abort", abort, { once: true });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (part: string) => {
      bytes += Buffer.byteLength(part);
      if (bytes > 32 * 1024 * 1024)
        finish(
          new DesignError(
            502,
            "DESIGN_RUNTIME_OUTPUT",
            "O núcleo produziu uma resposta grande demais.",
          ),
        );
      else output += part;
    });
    child.stderr.resume(); // Diagnostics must never expose project contents in HTTP errors.
    child.stdin.on("error", () => undefined);
    child.once("error", () =>
      finish(
        new DesignError(
          503,
          "DESIGN_RUNTIME_UNAVAILABLE",
          "Não foi possível iniciar o núcleo de design.",
        ),
      ),
    );
    child.once("close", () => {
      if (settled) return;
      try {
        const result = JSON.parse(output);
        if (result.ok === false)
          finish(
            new DesignError(
              422,
              String(result.error?.code ?? "DESIGN_INVALID"),
              String(result.error?.message ?? "Operação inválida."),
            ),
          );
        else if (result.ok !== true)
          finish(
            new DesignError(
              502,
              "DESIGN_RUNTIME_OUTPUT",
              "Resposta inválida do núcleo de design.",
            ),
          );
        else finish(undefined, result);
      } catch (error) {
        finish(
          error instanceof DesignError
            ? error
            : new DesignError(
                502,
                "DESIGN_RUNTIME_OUTPUT",
                "O núcleo não concluiu uma resposta válida.",
              ),
        );
      }
    });
    child.stdin.end(input);
    if (signal?.aborted) abort();
  });
}

export async function designCore(
  request: CoreRequest | Record<string, unknown>,
  signal?: AbortSignal,
): Promise<Extract<CoreResponse, { ok: true }>> {
  return runDesignProcess(designBinary("core"), request, [], signal);
}
