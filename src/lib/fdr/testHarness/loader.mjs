import { pathToFileURL } from "node:url";
import path from "node:path";
import fs from "node:fs";

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "next/server") {
    return nextResolve("next/server.js", context);
  }
  if (specifier === "next/cache") {
    return nextResolve("next/cache.js", context);
  }
  if (specifier === "next/headers") {
    return nextResolve("next/headers.js", context);
  }
  if (specifier.startsWith("@/")) {
    let target = path.resolve(process.cwd(), "src", specifier.slice(2));
    if (!fs.existsSync(target)) {
      if (fs.existsSync(target + ".ts")) target = target + ".ts";
      else if (fs.existsSync(target + ".tsx")) target = target + ".tsx";
      else if (fs.existsSync(target + ".js")) target = target + ".js";
      else if (fs.existsSync(path.join(target, "index.ts"))) target = path.join(target, "index.ts");
    }
    return nextResolve(pathToFileURL(target).href, context);
  }
  return nextResolve(specifier, context);
}
