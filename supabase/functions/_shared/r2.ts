import { AwsClient, AwsV4Signer } from "npm:aws4fetch@1.0.20";
import {
  buildCompleteXml, completeOutcome, errorCode, parseListObjects, parseListParts, parseUploadId, partSizes, PART_BYTES,
} from "./r2-xml.ts";

export { PART_BYTES, partSizes };

export type R2Config = {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

export function createR2(config: R2Config) {
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: "s3",
    region: "auto",
    retries: 3,
  });
  const objectUrl = (path: string) => `${config.endpoint}/${config.bucket}/${path}`;

  // Every unexpected answer is a plain failure. Messages never carry keys, URLs or bodies.
  async function expect(response: Response, ok: number[]) {
    if (!ok.includes(response.status)) throw new Error("r2 request failed");
    return response;
  }

  return {
    async createUpload(path: string, mime: string): Promise<string> {
      const response = await expect(await client.fetch(`${objectUrl(path)}?uploads`, {
        method: "POST",
        headers: { "content-type": mime },
      }), [200]);
      return parseUploadId(await response.text());
    },

    // The content-length is part of the signature, so R2 refuses any part of another size.
    async signParts(path: string, uploadId: string, sizes: number[]): Promise<string[]> {
      return Promise.all(sizes.map(async (size, index) => {
        const url = new URL(objectUrl(path));
        url.searchParams.set("partNumber", String(index + 1));
        url.searchParams.set("uploadId", uploadId);
        url.searchParams.set("X-Amz-Expires", "3600");
        const signed = await new AwsV4Signer({
          url: url.toString(),
          method: "PUT",
          headers: { "content-length": String(size) },
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
          service: "s3",
          region: "auto",
          signQuery: true,
          allHeaders: true,
        }).sign();
        return signed.url.toString();
      }));
    },

    // Null when the multipart upload no longer exists.
    async listParts(path: string, uploadId: string) {
      const url = new URL(objectUrl(path));
      url.searchParams.set("uploadId", uploadId);
      const response = await client.fetch(url);
      const text = await response.text();
      if (response.status === 404 && errorCode(text) === "NoSuchUpload") return null;
      if (response.status !== 200) throw new Error("r2 request failed");
      const listed = parseListParts(text);
      if (listed.truncated) throw new Error("r2 parts truncated");
      return listed.parts;
    },

    // False when the upload no longer exists (for example, it already completed).
    async completeUpload(path: string, uploadId: string, parts: Array<{ partNumber: number; etag: string }>): Promise<boolean> {
      const url = new URL(objectUrl(path));
      url.searchParams.set("uploadId", uploadId);
      const response = await client.fetch(url, {
        method: "POST",
        headers: { "content-type": "application/xml" },
        body: buildCompleteXml(parts),
      });
      const outcome = completeOutcome(await response.text());
      if (outcome === "gone") return false;
      if (response.status !== 200) throw new Error("r2 request failed");
      return true;
    },

    async abortUpload(path: string, uploadId: string): Promise<void> {
      const url = new URL(objectUrl(path));
      url.searchParams.set("uploadId", uploadId);
      await expect(await client.fetch(url, { method: "DELETE" }), [204, 404]);
    },

    // Presigned GET for one object, valid for an hour unless expiresIn (seconds) says otherwise.
    // The response overrides are part of the signature.
    async signGet(path: string, options: { filename?: string; contentType?: string; expiresIn?: number } = {}): Promise<string> {
      const url = new URL(objectUrl(path));
      url.searchParams.set("X-Amz-Expires", String(options.expiresIn ?? 3600));
      if (options.filename !== undefined) {
        url.searchParams.set("response-content-disposition", `attachment; filename="${options.filename}"`);
      }
      if (options.contentType !== undefined) url.searchParams.set("response-content-type", options.contentType);
      const signed = await new AwsV4Signer({
        url: url.toString(),
        method: "GET",
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
        service: "s3",
        region: "auto",
        signQuery: true,
      }).sign();
      return signed.url.toString();
    },

    // Presigned PUT for one whole object. The content-length and content-type are part of the signature.
    async signPut(path: string, mime: string, size: number): Promise<string> {
      const url = new URL(objectUrl(path));
      url.searchParams.set("X-Amz-Expires", "900");
      const signed = await new AwsV4Signer({
        url: url.toString(),
        method: "PUT",
        headers: { "content-length": String(size), "content-type": mime },
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
        service: "s3",
        region: "auto",
        signQuery: true,
        allHeaders: true,
      }).sign();
      return signed.url.toString();
    },

    async objectSize(path: string): Promise<number | null> {
      const response = await client.fetch(objectUrl(path), { method: "HEAD" });
      if (response.status === 404) return null;
      await expect(response, [200]);
      const length = Number(response.headers.get("content-length"));
      if (!Number.isSafeInteger(length)) throw new Error("r2 request failed");
      return length;
    },

    // Every key that starts with `prefix` (at most 20 000: a safety stop). Needs the list permission of the R2 token.
    async listObjects(prefix: string): Promise<string[]> {
      const keys: string[] = [];
      let token: string | null = null;
      for (let page = 0; page < 20; page += 1) {
        const url = new URL(`${config.endpoint}/${config.bucket}`);
        url.searchParams.set("list-type", "2");
        url.searchParams.set("prefix", prefix);
        url.searchParams.set("max-keys", "1000");
        if (token) url.searchParams.set("continuation-token", token);
        const response = await expect(await client.fetch(url), [200]);
        const listed = parseListObjects(await response.text());
        keys.push(...listed.keys);
        if (listed.next === null) return keys;
        token = listed.next;
      }
      throw new Error("r2 list too long");
    },

    async deleteObject(path: string): Promise<void> {
      await expect(await client.fetch(objectUrl(path), { method: "DELETE" }), [204, 404]);
    },
  };
}

export type R2 = ReturnType<typeof createR2>;

function required(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export function r2FromEnv(): R2 {
  return createR2({
    endpoint: required("R2_ENDPOINT"),
    bucket: required("R2_BUCKET"),
    accessKeyId: required("R2_ACCESS_KEY_ID"),
    secretAccessKey: required("R2_SECRET_ACCESS_KEY"),
  });
}
