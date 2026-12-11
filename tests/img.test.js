import test from "node:test";
import assert from "node:assert/strict";
import { pickImage, parseBatch, publicHttps } from "../api/img.js";

test("story picture: og:image first, made absolute, internal hosts refused", () => {
  const html = `<head><meta name="twitter:image" content="https://x.com/t.jpg"><meta content="/img/lead.jpg?w=1200&amp;q=80" property="og:image"></head>`;
  assert.equal(pickImage(html, "https://www.livemint.com/news/a"), "https://www.livemint.com/img/lead.jpg?w=1200&q=80");
  assert.equal(pickImage(`<meta property="og:image" content="https://127.0.0.1/a.jpg">`, "https://a.com/"), "");
  assert.equal(pickImage("<p>no meta</p>", "https://a.com/"), "");
  assert.equal(publicHttps("http://a.com/x"), false);
  assert.equal(publicHttps("https://localhost/x"), false);
  assert.equal(publicHttps("https://www.reuters.com/x"), true);
});

test("Google News link decoding reads the publisher URL from the reply", () => {
  const reply = `)]}'\n\n[["wrb.fr","Fbv4je","[\\"garturlres\\",\\"https://www.reuters.com/business/story\\",1]",null,null,null,"generic"]]`;
  assert.equal(parseBatch(reply), "https://www.reuters.com/business/story");
  assert.equal(parseBatch("garbage"), "");
});
