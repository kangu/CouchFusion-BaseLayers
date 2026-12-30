import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { describe, expect, it } from "vitest";
import {
  couchDBRequest,
  getDefaultDatabaseSecurity,
  initializeDatabase,
  putDocument,
} from "./couchdb";

describe("default database security", () => {
  it("restricts members to CouchDB server admins so anonymous and non-admin users are not members", () => {
    expect(getDefaultDatabaseSecurity()).toEqual({
      admins: { names: [], roles: ["_admin"] },
      members: { names: [], roles: ["_admin"] },
    });
  });

  it("returns independent objects on each call", () => {
    const first = getDefaultDatabaseSecurity();
    first.members.roles.push("custom-member");
    first.members.names.push("custom-user");

    expect(getDefaultDatabaseSecurity()).toEqual({
      admins: { names: [], roles: ["_admin"] },
      members: { names: [], roles: ["_admin"] },
    });
  });

  it("writes admin-only member security to CouchDB when initializing a new database", async () => {
    const databaseName = "couchsec-http-fixture";
    const received: Array<{ method: string; url: string; body: string }> = [];
    const server: Server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const method = req.method ?? "GET";
      const url = req.url ?? "/";
      const body = Buffer.concat(chunks).toString("utf8");
      received.push({ method, url, body });

      const reply = (status: number, payload: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(payload));
      };

      if (method === "GET" && url === `/${databaseName}`) {
        reply(404, { error: "not_found", reason: "Database does not exist." });
        return;
      }
      if (method === "PUT" && url === `/${databaseName}`) {
        reply(201, { ok: true });
        return;
      }
      if (method === "PUT" && url === `/${databaseName}/_security`) {
        reply(200, { ok: true });
        return;
      }
      if (url.startsWith(`/${databaseName}/_design`)) {
        if (method === "GET") {
          reply(404, { error: "not_found", reason: "missing" });
        } else if (method === "PUT") {
          reply(201, { ok: true, id: "_design/pages", rev: "1-fixture" });
        } else {
          reply(405, { error: "method_not_allowed" });
        }
        return;
      }
      reply(404, { error: "not_found" });
    });

    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    try {
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Missing fixture port");
      }
      await initializeDatabase(
        databaseName,
        [{ _id: "_design/pages", language: "javascript", views: {} }],
        {
          baseUrl: `http://127.0.0.1:${address.port}`,
          adminAuth: "Zml4dHVyZTpmaXh0dXJl",
        },
      );

      const securityWrites = received.filter(
        (r) => r.method === "PUT" && r.url === `/${databaseName}/_security`,
      );
      expect(securityWrites).toHaveLength(1);
      expect(JSON.parse(securityWrites[0]!.body)).toEqual({
        admins: { names: [], roles: ["_admin"] },
        members: { names: [], roles: ["_admin"] },
      });
      expect(
        received.some(
          (r) => r.method === "PUT" && r.url.startsWith(`/${databaseName}/_design`),
        ),
      ).toBe(true);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve())),
      );
    }
  });

  it("blocks anonymous and non-admin CouchDB users on a newly initialized database", async () => {
    const config = {
      baseUrl: (process.env.COUCHDB_URL || "http://localhost:5984").replace(/\/$/, ""),
      adminAuth:
        process.env.COUCHDB_ADMIN_AUTH || process.env.NUXT_COUCHDB_ADMIN_AUTH || "",
    };
    if (!config.adminAuth) throw new Error("Test CouchDB admin auth missing");

    const suffix = randomUUID().replace(/-/g, "").slice(0, 16);
    const databaseName = `couchsec-${suffix}`;
    const username = `couchsec-user-${suffix}`;
    const userPassword = `pass-${randomUUID().replace(/-/g, "")}`;
    const userDocId = `org.couchdb.user:${username}`;
    const userBasic = `Basic ${Buffer.from(`${username}:${userPassword}`).toString("base64")}`;

    const cleanupUser = async () => {
      const lookup = await couchDBRequest(
        `${config.baseUrl}/_users/${encodeURIComponent(userDocId)}`,
        {},
        config,
      );
      if (!lookup.ok) return;
      const doc = (await lookup.json()) as { _rev?: string };
      if (!doc._rev) return;
      await couchDBRequest(
        `${config.baseUrl}/_users/${encodeURIComponent(userDocId)}?rev=${encodeURIComponent(doc._rev)}`,
        { method: "DELETE" },
        config,
      );
    };

    try {
      await initializeDatabase(databaseName, [], config);

      const userCreate = await couchDBRequest(
        `${config.baseUrl}/_users/${encodeURIComponent(userDocId)}`,
        {
          method: "PUT",
          body: JSON.stringify({
            _id: userDocId,
            name: username,
            type: "user",
            roles: [],
            password: userPassword,
          }),
        },
        config,
      );
      expect(userCreate.ok).toBe(true);

      const anonRead = await fetch(`${config.baseUrl}/${databaseName}/_all_docs?limit=0`);
      expect(anonRead.status).toBe(401);

      const anonWrite = await fetch(`${config.baseUrl}/${databaseName}/anon-probe`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ probe: true }),
      });
      expect(anonWrite.status).toBe(401);

      const userRead = await fetch(`${config.baseUrl}/${databaseName}/_all_docs?limit=0`, {
        headers: { Authorization: userBasic },
      });
      expect([401, 403]).toContain(userRead.status);

      await putDocument(databaseName, { _id: "admin-doc", marker: true }, config);
      const adminCheck = await couchDBRequest(
        `${config.baseUrl}/${databaseName}/admin-doc`,
        {},
        config,
      );
      expect(adminCheck.status).toBe(200);

      const anonAfterAdminWrite = await fetch(
        `${config.baseUrl}/${databaseName}/_all_docs?limit=0`,
      );
      expect(anonAfterAdminWrite.status).toBe(401);
    } finally {
      await couchDBRequest(`${config.baseUrl}/${databaseName}`, { method: "DELETE" }, config).catch(
        () => undefined,
      );
      await cleanupUser().catch(() => undefined);
    }
  });
});
