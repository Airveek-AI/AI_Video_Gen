export const PART_BYTES = 10 * 1024 * 1024;

export type XmlNode = { name: string; text: string; children: XmlNode[] };
export type ListedPart = { partNumber: number; size: number; etag: string };

// ETags stay XML-escaped exactly as R2 wrote them, so they can go back into the body unchanged.
const etagPattern = /^(?:&quot;|&#34;|&#x22;|")?[0-9A-Za-z-]{1,128}(?:&quot;|&#34;|&#x22;|")?$/;
const entityPattern = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;
const tokenPattern = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w.-]*)((?:\s+[A-Za-z_][\w.:-]*\s*=\s*"[^"<]*")*)\s*(\/?)>|([^<]+)|(<)/y;

export function partSizes(total: number): number[] {
  if (!Number.isSafeInteger(total) || total < 1) throw new RangeError("size");
  const sizes: number[] = [];
  for (let left = total; left > 0; left -= PART_BYTES) sizes.push(Math.min(PART_BYTES, left));
  return sizes;
}

export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: "", text: "", children: [] };
  const stack = [root];
  let at = 0;
  while (at < xml.length) {
    tokenPattern.lastIndex = at;
    const match = tokenPattern.exec(xml);
    if (!match) throw new SyntaxError("malformed xml");
    at = tokenPattern.lastIndex;
    const [, slash, name, , selfClose, text, lone] = match;
    const top = stack[stack.length - 1];
    if (lone !== undefined) throw new SyntaxError("malformed xml");
    if (text !== undefined) {
      if (entityPattern.test(text)) throw new SyntaxError("malformed xml");
      if (top === root) {
        if (text.trim() !== "") throw new SyntaxError("malformed xml");
      } else {
        top.text += text;
      }
    } else if (name !== undefined) {
      if (slash === "/") {
        if (top === root || top.name !== name) throw new SyntaxError("malformed xml");
        stack.pop();
      } else {
        const node: XmlNode = { name, text: "", children: [] };
        top.children.push(node);
        if (selfClose !== "/") stack.push(node);
      }
    }
  }
  if (stack.length !== 1 || root.children.length !== 1) throw new SyntaxError("malformed xml");
  return root.children[0];
}

function child(node: XmlNode, name: string): XmlNode {
  const found = node.children.find((item) => item.name === name);
  if (!found) throw new SyntaxError(`missing ${name}`);
  return found;
}

function integer(text: string): number {
  if (!/^\d{1,15}$/.test(text)) throw new SyntaxError("bad number");
  return Number(text);
}

function etag(text: string): string {
  if (!etagPattern.test(text)) throw new SyntaxError("bad etag");
  return text;
}

export function parseUploadId(xml: string): string {
  const root = parseXml(xml);
  if (root.name !== "InitiateMultipartUploadResult") throw new SyntaxError("unexpected root");
  const id = child(root, "UploadId").text;
  // Opaque to us and only ever sent URL-encoded, so any printable ASCII without markup is fine.
  if (!/^[!-%'-;=?-~]{1,2048}$/.test(id)) throw new SyntaxError("bad upload id");
  return id;
}

export function parseListParts(xml: string): { parts: ListedPart[]; truncated: boolean } {
  const root = parseXml(xml);
  if (root.name !== "ListPartsResult") throw new SyntaxError("unexpected root");
  const truncated = root.children.find((item) => item.name === "IsTruncated")?.text === "true";
  const parts = root.children.filter((item) => item.name === "Part").map((part) => ({
    partNumber: integer(child(part, "PartNumber").text),
    size: integer(child(part, "Size").text),
    etag: etag(child(part, "ETag").text),
  }));
  return { parts, truncated };
}

const unescapeXml = (text: string) => text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[name] as string);

// One page of ListObjectsV2: the keys, and the token of the next page (null on the last).
export function parseListObjects(xml: string): { keys: string[]; next: string | null } {
  const root = parseXml(xml);
  if (root.name !== "ListBucketResult") throw new SyntaxError("unexpected root");
  const truncated = root.children.find((item) => item.name === "IsTruncated")?.text === "true";
  const keys = root.children.filter((item) => item.name === "Contents").map((item) => unescapeXml(child(item, "Key").text));
  if (!truncated) return { keys, next: null };
  const next = unescapeXml(child(root, "NextContinuationToken").text);
  if (next === "" || next.length > 2048) throw new SyntaxError("bad token");
  return { keys, next };
}

// CompleteMultipartUpload can answer 200 with an <Error> body, so the root decides.
export function completeOutcome(xml: string): "done" | "gone" {
  const root = parseXml(xml);
  if (root.name === "CompleteMultipartUploadResult") return "done";
  if (root.name === "Error" && child(root, "Code").text === "NoSuchUpload") return "gone";
  throw new Error("r2 complete failed");
}

export function errorCode(xml: string): string | null {
  try {
    const root = parseXml(xml);
    return root.name === "Error" ? child(root, "Code").text : null;
  } catch {
    return null;
  }
}

export function buildCompleteXml(parts: Array<{ partNumber: number; etag: string }>): string {
  const body = parts.map((part) => {
    if (!Number.isSafeInteger(part.partNumber) || part.partNumber < 1 || part.partNumber > 10000) throw new RangeError("part");
    return `<Part><PartNumber>${part.partNumber}</PartNumber><ETag>${etag(part.etag)}</ETag></Part>`;
  });
  return `<CompleteMultipartUpload>${body.join("")}</CompleteMultipartUpload>`;
}
