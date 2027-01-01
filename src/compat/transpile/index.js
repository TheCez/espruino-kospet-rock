import * as esbuild from "esbuild";

export async function transpileApp(source, sourcefile = "app.js", format = "iife") {
  if (typeof source !== "string") throw new TypeError("App source must be text");
  // Espruino accepts literal-string timer callbacks. Node's VM intentionally
  // does not; turn only static literals into closures at installation time.
  source = source.replace(/set(Timeout|Interval)\(\s*'([^'\\]*(?:\\.[^'\\]*)*)'\s*,/g, (_, kind, code) => `set${kind}(function(){${code}},`);
  const result = await esbuild.transform(source, { loader: "js", target: "es2017", format, sourcefile, legalComments: "none" });
  return result.code;
}
