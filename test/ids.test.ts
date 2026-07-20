import test from "node:test";
import assert from "node:assert/strict";

import { canonicalJson, stableId } from "../src/domain/ids.js";

test("canonicalJson orders nested object keys and omits undefined values", () => {
  assert.equal(
    canonicalJson({ z: { b: 2, a: 1 }, omitted: undefined, list: [{ y: 2, x: 1 }] }),
    '{"list":[{"x":1,"y":2}],"z":{"a":1,"b":2}}',
  );
});

test("stableId ignores object key insertion order", () => {
  assert.equal(stableId("unit", { a: 1, b: 2 }), stableId("unit", { b: 2, a: 1 }));
  assert.match(stableId("unit", { a: 1 }), /^unit_[a-f0-9]{24}$/);
});
