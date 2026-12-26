import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import ts from "typescript";

// Node skips TypeScript stripping in node_modules. Restrict the hook to
// the router SDK and its extensionless mutator import.
export async function loadApi(load) {
  const sdk = import.meta.resolve("@landscape-router/types/mutator.ts");
  const root = new URL("./", sdk).href;
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      return next(specifier === "../../mutator" && context.parentURL?.startsWith(root) ? sdk : specifier, context);
    },
    load(url, context, next) {
      if (!url.startsWith(root) || !url.endsWith(".ts")) return next(url, context);
      const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ESNext,
          verbatimModuleSyntax: true,
        },
      });
      return { format: "module", source: outputText, shortCircuit: true };
    },
  });
  globalThis.__VISTA_MOCK__ = false;
  try {
    const client = await import("../../src/lib/api/client.ts");
    client.initApiClient();
    return { apiHttp: client.apiHttp, api: await load() };
  } finally {
    hooks.deregister();
  }
}

export function interceptRouter(t, http, respond = () => null) {
  const adapter = http.defaults.adapter;
  t.after(() => { http.defaults.adapter = adapter; });
  const requests = [];
  http.defaults.adapter = async (config) => {
    const request = {
      method: config.method, url: config.url, signal: config.signal,
      params: config.params,
      body: typeof config.data === "string" ? JSON.parse(config.data) : config.data,
      responseType: config.responseType,
    };
    requests.push(request);
    const data = await respond(request);
    return { config, data: config.responseType === "blob" ? data : { data }, status: 200, headers: {} };
  };
  return requests;
}
