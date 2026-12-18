function validateEnv() {
  const nodeEnv = process.env.NODE_ENV || "development";
  if (!["development", "test", "production"].includes(nodeEnv)) {
    throw new Error("NODE_ENV must be development, test, or production");
  }

  const required = ["MONGO_URI", "JWT_SECRET"];
  const missing = required.filter((name) => !process.env[name]);

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }

  if (process.env.JWT_SECRET.length < 32) {
    throw new Error("JWT_SECRET must contain at least 32 characters");
  }
  if (process.env.JWT_SECRET.toLowerCase().includes("replace-this")) {
    throw new Error("Replace the example JWT_SECRET with a unique secret");
  }
  if (!/^mongodb(?:\+srv)?:\/\//i.test(process.env.MONGO_URI)) {
    throw new Error("MONGO_URI must be a MongoDB connection URI");
  }
  if (
    nodeEnv === "production" &&
    !/^mongodb\+srv:\/\//i.test(process.env.MONGO_URI)
  ) {
    throw new Error("Production MONGO_URI must use the MongoDB Atlas SRV format");
  }

  if (nodeEnv === "production" && !process.env.CLIENT_URL) {
    throw new Error("CLIENT_URL must be set to the HTTPS application origin in production");
  }
  if (process.env.CLIENT_URL) {
    let clientUrl;
    try {
      clientUrl = new URL(process.env.CLIENT_URL);
    } catch {
      throw new Error("CLIENT_URL must be a valid origin URL");
    }
    if (
      !["http:", "https:"].includes(clientUrl.protocol) ||
      clientUrl.pathname !== "/" ||
      clientUrl.search ||
      clientUrl.hash ||
      clientUrl.username ||
      clientUrl.password
    ) {
      throw new Error("CLIENT_URL must contain only an HTTP or HTTPS origin");
    }
    if (nodeEnv === "production" && clientUrl.protocol !== "https:") {
      throw new Error("CLIENT_URL must use HTTPS in production");
    }
  }

  if (process.env.PORT) {
    const port = Number(process.env.PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("PORT must be an integer from 1 to 65535");
    }
  }

  if (
    process.env.ADMIN_BOOTSTRAP_TOKEN &&
    process.env.ADMIN_BOOTSTRAP_TOKEN.length < 32
  ) {
    throw new Error("ADMIN_BOOTSTRAP_TOKEN must contain at least 32 characters");
  }
  if (
    process.env.ADMIN_BOOTSTRAP_TOKEN?.toLowerCase().includes("replace-this")
  ) {
    throw new Error("Replace the example ADMIN_BOOTSTRAP_TOKEN with a unique secret");
  }

  const rounds = Number(process.env.BCRYPT_SALT_ROUNDS || 12);
  if (!Number.isInteger(rounds) || rounds < 10 || rounds > 15) {
    throw new Error("BCRYPT_SALT_ROUNDS must be an integer from 10 to 15");
  }
}

module.exports = { validateEnv };
