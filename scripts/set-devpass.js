#!/usr/bin/env node
/* eslint-disable no-console */
// Set the passphrase of the hidden dev panel (stage 4).
//
//   node scripts/set-devpass.js <passphrase> [--file path/to/devgate.js]
//
// Computes a fresh random 16-byte salt and a PBKDF2-SHA256 hash (210000 rounds,
// 32 bytes) of the passphrase and writes the three DEV_* constants in
// devgate.js. Only the salt and the hash are written; the passphrase itself is
// never stored. The passphrase is read from the command line, so run this
// locally and do not paste the passphrase into a chat or a commit.
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const args = process.argv.slice(2);
let file = path.resolve(__dirname, "..", "devgate.js");
let passphrase = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--file" && args[i + 1]) { file = path.resolve(args[++i]); continue; }
  if (passphrase === null) passphrase = args[i];
}
if (passphrase === null || passphrase === "") {
  console.error("Usage: node scripts/set-devpass.js <passphrase> [--file devgate.js]");
  process.exit(2);
}
if (!fs.existsSync(file)) {
  console.error("Missing gate file: " + file);
  process.exit(2);
}

const src = fs.readFileSync(file, "utf8");
const iterMatch = /^(\s*var DEV_ITER = )(\d+)(;)/m.exec(src);
if (!iterMatch) {
  console.error("DEV_ITER line not found in " + file);
  process.exit(2);
}
const iter = Number(iterMatch[2]);
const salt = crypto.randomBytes(16);
const hash = crypto.pbkdf2Sync(passphrase, salt, iter, 32, "sha256");
const saltHex = salt.toString("hex");
const hashHex = hash.toString("hex");

let out = src;
out = out.replace(/^(\s*var DEV_ITER = )\d+(;)/m, "$1" + iter + "$2");
out = out.replace(/^(\s*var DEV_SALT = ")[0-9a-fA-F]*(";)/m, "$1" + saltHex + "$2");
out = out.replace(/^(\s*var DEV_HASH = ")[0-9a-fA-F]*(";)/m, "$1" + hashHex + "$2");
if (out === src) {
  console.error("No DEV_* constant changed in " + file);
  process.exit(2);
}
fs.writeFileSync(file, out);
console.log("Passphrase set in " + path.relative(process.cwd(), file) + " (PBKDF2-SHA256, " + iter + " rounds, 16-byte salt, 32-byte hash).");
if (passphrase.length < 10) console.warn("Note: the passphrase is shorter than 10 characters.");
