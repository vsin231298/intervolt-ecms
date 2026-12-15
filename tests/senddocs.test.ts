import { beforeEach, describe, expect, it } from "vitest";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { prisma } from "../src/lib/db";
import { uploadDocument } from "../src/services/documents";
import { documentsSentToMe, myConversations, readMessageAttachment, sendDocumentToPeople } from "../src/services/team";
import { file, makeUser, resetDb } from "./helpers";

describe("send any document to any crew member", () => {
  beforeEach(resetDb);

  it("office sends a job document (not shared, other job) to picked guys, who can open it on their phone", async () => {
    const pm = await makeUser("PM", "PROJECT_MANAGER");
    const raj = await makeUser("Raj", "ELECTRICIAN");
    const sam = await makeUser("Sam", "ELECTRICIAN");
    const other = await makeUser("Lee", "ELECTRICIAN");
    const p = await prisma.project.create({ data: { number: "WO-T-1", name: "Block F" } });
    const { versionId } = await uploadDocument(pm, { projectId: p.id, module: "GENERAL", category: "Drawings", title: "E-101" }, file("e101.pdf"));

    const res = await sendDocumentToPeople(pm, { versionId }, [raj.id, sam.id], "Panel schedule for tomorrow");
    expect(res.sent).toBe(2);

    const rajDocs = await documentsSentToMe(raj);
    expect(rajDocs).toHaveLength(1);
    expect(rajDocs[0]).toMatchObject({ fileName: "E-101.pdf", from: "PM", note: "Panel schedule for tomorrow" });
    const opened = await readMessageAttachment(raj, rajDocs[0].id);
    expect(opened.data.toString()).toContain("e101.pdf");
    expect((await myConversations(raj))[0].unread).toBe(true);
    expect(await prisma.notification.count({ where: { userId: sam.id } })).toBe(1);

    // someone not picked can't open it
    await expect(readMessageAttachment(other, rajDocs[0].id)).rejects.toThrow();
    expect(await documentsSentToMe(other)).toHaveLength(0);
    // one copy of the file for everyone
    expect(new Set((await prisma.messageAttachment.findMany()).map((a) => a.storageKey)).size).toBe(1);
    // reuses the same private chat next time
    await sendDocumentToPeople(pm, { versionId }, [raj.id]);
    expect(await prisma.conversation.count()).toBe(2);
    expect(await prisma.auditLog.count({ where: { action: "document.send" } })).toBe(2);
  });

  it("can't send a document you can't open yourself, or to nobody", async () => {
    const pm = await makeUser("PM", "PROJECT_MANAGER");
    const raj = await makeUser("Raj", "ELECTRICIAN");
    const sam = await makeUser("Sam", "ELECTRICIAN");
    const p = await prisma.project.create({ data: { number: "WO-T-2", name: "Block G" } });
    const { versionId } = await uploadDocument(pm, { projectId: p.id, module: "GENERAL", category: "Drawings" }, file("e102.pdf"));
    await expect(sendDocumentToPeople(raj, { versionId }, [sam.id])).rejects.toThrow();
    await expect(sendDocumentToPeople(pm, { versionId }, [])).rejects.toThrow(/Pick who/);
    await expect(sendDocumentToPeople(pm, { versionId }, ["nope"])).rejects.toThrow(/from the list/);
  });

  it("sends a file straight from the P: drive", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "sp-"));
    await fs.mkdir(path.join(root, "Projects"));
    await fs.writeFile(path.join(root, "Projects", "E-200.pdf"), "%PDF drawing");
    process.env.SHAREPOINT_LOCAL_DIR = root;
    const pm = await makeUser("PM", "PROJECT_MANAGER");
    const raj = await makeUser("Raj", "ELECTRICIAN");
    await sendDocumentToPeople(pm, { path: "Projects/E-200.pdf" }, [raj.id]);
    const [d] = await documentsSentToMe(raj);
    expect(d).toMatchObject({ fileName: "E-200.pdf", mimeType: "application/pdf" });
    await expect(sendDocumentToPeople(pm, { path: "../etc/passwd" }, [raj.id])).rejects.toThrow();
    await expect(sendDocumentToPeople(raj, { path: "Projects/E-200.pdf" }, [pm.id])).rejects.toThrow();
  });
});
