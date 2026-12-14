import assert from "node:assert/strict";
import test from "node:test";
import { findReleaseAsset, matchDraftUploads } from "../convex/releaseUploads.ts";

const name = "latest-mac.yml";
const arm = { name, platform: "macos-arm64" };
const intel = { name, platform: "macos-x64" };
const upload = (file, storageId) => ({ ...file, chunks: [{ storageId, size: 325 }] });

test("equal-sized same-name macOS feeds keep separate storage chunks even when uploaded in reverse order", () => {
  const inputs = [upload(intel, "intel"), upload(arm, "arm")];
  const results = matchDraftUploads([arm, intel], inputs);
  assert.deepEqual(results.map((file) => file.chunks[0].storageId), ["arm", "intel"]);
  assert.deepEqual(inputs.map((file) => file.platform), ["macos-x64", "macos-arm64"]);
});

test("legacy uploads without platforms still match unique names in any order", () => {
  const draft = [{ name: "latest.yml", platform: "windows-x64" }, { name: "Sparky.exe" }];
  const files = [upload({ name: "Sparky.exe" }, "installer"), upload({ name: "latest.yml" }, "manifest")];
  assert.deepEqual(matchDraftUploads(draft, files), [files[1], files[0]]);
});

test("an ambiguous upload must supply its platform instead of reusing another upload", () => {
  assert.throws(
    () => matchDraftUploads([arm, intel], [upload({ name }, "unknown"), upload(intel, "intel")]),
    /Specify a platform/,
  );
});

test("a supplied platform must match even when the filename is unique", () => {
  assert.throws(() => matchDraftUploads([arm], [upload(intel, "intel")]), /No matching release file/);
});

test("the same draft file cannot be completed twice at the expense of another file", () => {
  assert.throws(() => matchDraftUploads([arm, intel], [upload(arm, "a"), upload(arm, "b")]), /Duplicate upload/);
});

test("draft and completed file counts must match", () => {
  assert.throws(() => matchDraftUploads([arm, intel], [upload(arm, "a")]), /Every selected file/);
});

test("published reads select the requested chunks and reject ambiguous or mismatched platforms", () => {
  const files = matchDraftUploads([arm, intel], [upload(intel, "intel"), upload(arm, "arm")]);
  assert.equal(findReleaseAsset(files, intel).chunks[0].storageId, "intel");
  assert.equal(findReleaseAsset(files, arm).chunks[0].storageId, "arm");
  assert.equal(findReleaseAsset(files, { name }), undefined);
  assert.equal(findReleaseAsset(files, { name, platform: "windows-x64" }), undefined);
  assert.equal(findReleaseAsset([files[1]], { name }), files[1]);
});

test("a mixed beta draft can complete an untagged file and a same-name platform file", () => {
  const legacy = { name: "nightly-mac.yml" };
  const tagged = { ...legacy, platform: "macos-x64" };
  const files = matchDraftUploads([legacy, tagged], [upload(tagged, "intel"), upload(legacy, "legacy")]);
  assert.equal(findReleaseAsset(files, legacy).chunks[0].storageId, "legacy");
  assert.equal(findReleaseAsset(files, tagged).chunks[0].storageId, "intel");
});
