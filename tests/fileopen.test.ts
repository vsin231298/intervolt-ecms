import fs from "fs/promises";
import os from "os";
import path from "path";
import { beforeAll, describe, expect, it } from "vitest";
import { etagMatches, fileResponse, notModified } from "@/lib/fileResponse";
import { listFolder, resolveInside, sharePointReady } from "@/lib/sharepoint";
import { storage } from "@/lib/storage";

describe("opening files quickly", () => {
  let root = "";
  beforeAll(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "sp-"));
    await fs.mkdir(path.join(root, "Projects", "WO-1 Block F", "Drawings"), { recursive: true });
    for (let i = 0; i < 40; i++) await fs.writeFile(path.join(root, "Projects", "WO-1 Block F", `file ${i}.pdf`), `pdf ${i}`);
    await fs.writeFile(path.join(root, "Projects", "WO-1 Block F", "desktop.ini"), "x");
    process.env.SHAREPOINT_LOCAL_DIR = root;
    process.env.STORAGE_LOCAL_DIR = path.join(root, "storage");
  });

  it("lists a folder with folders first, sizes for files, and hidden files left out", async () => {
    expect(await sharePointReady()).toBe(true);
    const list = await listFolder("Projects/WO-1 Block F");
    expect(list).toHaveLength(41);
    expect(list[0]).toMatchObject({ name: "Drawings", folder: true });
    expect(list[1]).toMatchObject({ name: "file 0.pdf", folder: false, size: 5 });
    expect(list[2].name).toBe("file 1.pdf");
    expect(list.at(-1)!.name).toBe("file 39.pdf");
    // ".." is dropped, so a path can never climb out of the project files folder.
    expect(await resolveInside("../Projects")).toBe(path.join(await fs.realpath(root), "Projects"));
    await fs.symlink("/etc", path.join(root, "escape"));
    await expect(resolveInside("escape")).rejects.toThrow();
  });

  it("streams a stored file and answers 'not changed' to a repeat open", async () => {
    const key = "2026/12/test-a.pdf";
    await storage().put(key, Buffer.from("%PDF hello"), "application/pdf");
    const { body, size } = await storage().open(key);
    const opts = { fileName: "a b.pdf", contentType: "application/pdf", inline: true, etag: "abc-i", immutable: true };
    const res = fileResponse(body, { ...opts, size });
    expect(res.headers.get("content-length")).toBe("10");
    expect(res.headers.get("etag")).toBe('"abc-i"');
    expect(res.headers.get("cache-control")).toContain("private");
    expect(res.headers.get("content-disposition")).toBe("inline; filename*=UTF-8''a%20b.pdf");
    expect(await res.text()).toBe("%PDF hello");

    expect(etagMatches(new Request("http://x", { headers: { "if-none-match": '"abc-i"' } }), "abc-i")).toBe(true);
    expect(etagMatches(new Request("http://x", { headers: { "if-none-match": 'W/"abc-i", "zzz"' } }), "abc-i")).toBe(true);
    expect(etagMatches(new Request("http://x", { headers: { "if-none-match": '"abc-a"' } }), "abc-i")).toBe(false);
    expect(etagMatches(new Request("http://x"), "abc-i")).toBe(false);
    expect(notModified(opts).status).toBe(304);
  });
});
