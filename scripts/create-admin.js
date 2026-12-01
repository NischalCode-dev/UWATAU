const readline = require("node:readline/promises");
const { stdin, stdout } = require("node:process");
require("dotenv").config();
const bcrypt = require("bcrypt");
const db = require("../database/database");

function promptPassword(rl) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    return rl.question("Administrator password (12+ characters): ");
  }
  return new Promise((resolve, reject) => {
    stdout.write("Administrator password (12+ characters): ");
    let value = "";
    const finish = (error) => {
      stdin.removeListener("data", onData);
      stdin.setRawMode(false);
      stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk) => {
      for (const character of chunk.toString("utf8")) {
        if (character === "\u0003") return finish(new Error("Password entry cancelled."));
        if (character === "\r" || character === "\n") return finish();
        if (character === "\u007f" || character === "\b") value = value.slice(0, -1);
        else if (character >= " ") value += character;
      }
    };
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function main() {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  try {
    const username = (process.argv[2] || await rl.question("Administrator username: ")).trim();
    const password = await promptPassword(rl);
    if (!/^[a-zA-Z0-9._-]{3,64}$/.test(username)) throw new Error("Username must be 3–64 letters, numbers, dots, underscores or hyphens.");
    if (password.length < 12 || password.length > 200) throw new Error("Password must be between 12 and 200 characters.");
    const hash = await bcrypt.hash(password, 12);
    db.prepare("INSERT INTO admin_users (username, password_hash) VALUES (?, ?)").run(username, hash);
    console.log(`Administrator "${username}" created.`);
  } finally {
    rl.close();
    db.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
