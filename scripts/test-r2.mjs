import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildCompleteXml, completeOutcome, errorCode, parseListObjects, parseListParts, parseUploadId, partSizes, PART_BYTES, parseXml,
} from "../supabase/functions/_shared/r2-xml.ts";

const MiB = 1024 * 1024;

test("part sizes split a file into 10 MiB parts with a shorter last part", () => {
  assert.equal(PART_BYTES, 10 * MiB);
  assert.deepEqual(partSizes(1), [1]);
  assert.deepEqual(partSizes(10 * MiB), [10 * MiB]);
  assert.deepEqual(partSizes(10 * MiB + 1), [10 * MiB, 1]);
  const big = partSizes(500 * MiB);
  assert.equal(big.length, 50);
  assert.ok(big.every((size) => size === 10 * MiB));
  assert.deepEqual(partSizes(25 * MiB), [10 * MiB, 10 * MiB, 5 * MiB]);
  for (const total of [0, -1, 1.5, Number.NaN, Number.MAX_VALUE]) {
    assert.throws(() => partSizes(total), RangeError);
  }
});

test("list parts keeps escaped ETags exactly as R2 wrote them", () => {
  const xml = `<?xml version="1.0"?><ListPartsResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><IsTruncated>false</IsTruncated>` +
    `<Part><PartNumber>1</PartNumber><Size>10485760</Size><ETag>&quot;9bb58f26192e4ba00f01e2e7b136bbd8&quot;</ETag></Part>` +
    `<Part><PartNumber>2</PartNumber><Size>5</Size><ETag>&quot;abc-2&quot;</ETag></Part></ListPartsResult>`;
  const listed = parseListParts(xml);
  assert.equal(listed.truncated, false);
  assert.deepEqual(listed.parts, [
    { partNumber: 1, size: 10485760, etag: "&quot;9bb58f26192e4ba00f01e2e7b136bbd8&quot;" },
    { partNumber: 2, size: 5, etag: "&quot;abc-2&quot;" },
  ]);
  assert.equal(
    buildCompleteXml(listed.parts.map((part) => ({ partNumber: part.partNumber, etag: part.etag }))),
    "<CompleteMultipartUpload><Part><PartNumber>1</PartNumber><ETag>&quot;9bb58f26192e4ba00f01e2e7b136bbd8&quot;</ETag></Part>" +
      "<Part><PartNumber>2</PartNumber><ETag>&quot;abc-2&quot;</ETag></Part></CompleteMultipartUpload>",
  );
});

test("list parts reports truncation and rejects wrong roots and bad fields", () => {
  assert.equal(parseListParts("<ListPartsResult><IsTruncated>true</IsTruncated></ListPartsResult>").truncated, true);
  assert.throws(() => parseListParts("<Error><Code>NoSuchUpload</Code></Error>"));
  assert.throws(() => parseListParts("<ListPartsResult><Part><PartNumber>x</PartNumber><Size>1</Size><ETag>&quot;a&quot;</ETag></Part></ListPartsResult>"));
  assert.throws(() => parseListParts("<ListPartsResult><Part><PartNumber>1</PartNumber><Size>1</Size><ETag>a&b</ETag></Part></ListPartsResult>"));
  assert.throws(() => parseListParts("<ListPartsResult><Part><PartNumber>1</PartNumber><Size>1</Size></Part></ListPartsResult>"));
  const numeric = parseListParts("<ListPartsResult><Part><PartNumber>1</PartNumber><Size>1</Size><ETag>&#34;ca9c491a&#34;</ETag></Part></ListPartsResult>");
  assert.equal(numeric.parts[0].etag, "&#34;ca9c491a&#34;", "R2 writes quotes as numeric references");
});

test("malformed XML is rejected, not guessed at", () => {
  const bad = [
    "",
    "not xml",
    "<ListPartsResult>",
    "<ListPartsResult></Other>",
    "<a></a><b></b>",
    "<ListPartsResult>a < b</ListPartsResult>",
    "<ListPartsResult>a &amp b</ListPartsResult>",
    "<ListPartsResult>a &#xZZ; b</ListPartsResult>",
    "<ListPartsResult></ListPartsResult>trailing",
    "<ListPartsResult attr=unquoted></ListPartsResult>",
  ];
  for (const xml of bad) {
    assert.throws(() => parseXml(xml), undefined, xml);
  }
  assert.equal(parseXml("<?xml version=\"1.0\"?><!-- ok --><Root a=\"1\">x &amp; y</Root>").text, "x &amp; y");
});

test("complete outcome treats an Error inside a 200 as failure, and NoSuchUpload as gone", () => {
  assert.equal(completeOutcome("<CompleteMultipartUploadResult><ETag>&quot;x&quot;</ETag></CompleteMultipartUploadResult>"), "done");
  assert.equal(completeOutcome("<Error><Code>NoSuchUpload</Code><Message>gone</Message></Error>"), "gone");
  assert.throws(() => completeOutcome("<Error><Code>InternalError</Code></Error>"));
  assert.throws(() => completeOutcome("<html>proxy</html>"));
});

test("upload ids and error codes are read from validated XML only", () => {
  assert.equal(parseUploadId("<InitiateMultipartUploadResult><Bucket>b</Bucket><UploadId>abc.DEF_1~2-3</UploadId></InitiateMultipartUploadResult>"), "abc.DEF_1~2-3");
  assert.throws(() => parseUploadId("<InitiateMultipartUploadResult><UploadId>a b</UploadId></InitiateMultipartUploadResult>"));
  assert.throws(() => parseUploadId("<Error><Code>x</Code></Error>"));
  assert.equal(errorCode("<Error><Code>NoSuchUpload</Code></Error>"), "NoSuchUpload");
  assert.equal(errorCode("<Error><Code>x</Code>"), null);
  assert.equal(errorCode("<ListPartsResult/>"), null);
});

test("complete body rejects part numbers and ETags that could change the XML", () => {
  assert.throws(() => buildCompleteXml([{ partNumber: 0, etag: "&quot;a&quot;" }]), RangeError);
  assert.throws(() => buildCompleteXml([{ partNumber: 1.5, etag: "&quot;a&quot;" }]), RangeError);
  assert.throws(() => buildCompleteXml([{ partNumber: 1, etag: '"</ETag><Part>' }]));
  assert.equal(buildCompleteXml([]), "<CompleteMultipartUpload></CompleteMultipartUpload>");
});

test("list objects reads the keys and the continuation token of one page, and refuses a wrong root or a missing token", () => {
  const page = (keys, more) => `<?xml version="1.0"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>b</Name><Prefix>live/</Prefix><IsTruncated>${more ? "true" : "false"}</IsTruncated>` +
    `${more ? `<NextContinuationToken>${more}</NextContinuationToken>` : ""}${keys.map((key) => `<Contents><Key>${key}</Key><Size>3</Size></Contents>`).join("")}</ListBucketResult>`;
  assert.deepEqual(parseListObjects(page(["live/u/a.json", "live/u/b&amp;c.png"], null)), { keys: ["live/u/a.json", "live/u/b&c.png"], next: null });
  assert.deepEqual(parseListObjects(page([], null)), { keys: [], next: null });
  assert.deepEqual(parseListObjects(page(["live/u/a"], "tok&amp;1")), { keys: ["live/u/a"], next: "tok&1" });
  assert.throws(() => parseListObjects(page(["live/u/a"], null).replace("ListBucketResult", "Other").replace("ListBucketResult", "Other")), SyntaxError);
  assert.throws(() => parseListObjects(page(["x"], null).replace("<IsTruncated>false", "<IsTruncated>true")), SyntaxError);
});
