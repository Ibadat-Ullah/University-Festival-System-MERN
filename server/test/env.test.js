const assert = require("node:assert/strict");
const test = require("node:test");
const { validateEnv } = require("../src/config/env");

test("production environment requires a valid HTTPS application origin", () => {
  const names = [
    "NODE_ENV",
    "MONGO_URI",
    "JWT_SECRET",
    "CLIENT_URL",
    "BCRYPT_SALT_ROUNDS",
    "ADMIN_BOOTSTRAP_TOKEN",
  ];
  const previous = Object.fromEntries(
    names.map((name) => [name, process.env[name]]),
  );

  try {
    process.env.NODE_ENV = "production";
    process.env.MONGO_URI =
      "mongodb+srv://deployment-user:encoded-password@cluster.example.mongodb.net/festival";
    process.env.JWT_SECRET = "a".repeat(64);
    process.env.CLIENT_URL = "https://festival.example.com";
    process.env.BCRYPT_SALT_ROUNDS = "12";
    delete process.env.ADMIN_BOOTSTRAP_TOKEN;
    assert.doesNotThrow(validateEnv);

    process.env.CLIENT_URL = "http://festival.example.com";
    assert.throws(validateEnv, /CLIENT_URL must use HTTPS/);
    process.env.CLIENT_URL = "https://festival.example.com/app";
    assert.throws(validateEnv, /CLIENT_URL must contain only an HTTP or HTTPS origin/);
    process.env.CLIENT_URL = "https://festival.example.com";
    process.env.MONGO_URI = "mongodb://database.example.net/festival";
    assert.throws(validateEnv, /MongoDB Atlas SRV format/);
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});
