const assert = require("node:assert/strict");
const test = require("node:test");

process.env.JWT_SECRET = "test-jwt-secret-with-more-than-thirty-two-characters";
process.env.ADMIN_BOOTSTRAP_TOKEN =
  "test-admin-bootstrap-secret-with-more-than-thirty-two-characters";

const app = require("../src/app");
const FestivalSettings = require("../src/models/FestivalSettings");
const User = require("../src/models/User");

const originals = {
  create: User.create,
  exists: User.exists,
  findById: User.findById,
  findOne: User.findOne,
  settingsFindOneAndUpdate: FestivalSettings.findOneAndUpdate,
};
let currentUser;
let sessionCookie;
let server;
let baseUrl;
let adminExists = false;
let bootstrapClaimed = false;

test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  User.create = async (input) => {
    currentUser = new User(input);
    currentUser.save = async () => currentUser;
    currentUser.comparePassword = async (password) =>
      password === "participant-password";
    return currentUser;
  };
  User.findById = () => ({
    select: async () => currentUser,
  });
  User.exists = async ({ role }) =>
    role === "admin" && adminExists ? { _id: currentUser.id } : null;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  User.create = originals.create;
  User.exists = originals.exists;
  User.findById = originals.findById;
  User.findOne = originals.findOne;
  FestivalSettings.findOneAndUpdate = originals.settingsFindOneAndUpdate;
});

test("registration creates a participant and issues an HttpOnly cookie", async () => {
  User.findOne = async () => null;
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Festival Guest",
      email: "  Guest@Example.com ",
      password: "participant-password",
      university: "National University",
      academicDivision: "B",
    }),
  });

  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.user.role, "participant");
  assert.equal(body.user.email, "guest@example.com");
  assert.equal(body.user.university, "National University");
  assert.equal(body.user.academicDivision, "B");
  assert.equal("password" in body.user, false);
  assert.equal("token" in body, false);
  const setCookie = response.headers.get("set-cookie");
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Strict/i);
  assert.match(setCookie, /Path=\/api/i);
  sessionCookie = setCookie.split(";")[0];
});

test("public registration rejects attempts to choose a role", async () => {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Organizer",
      email: "organizer@example.com",
      password: "participant-password",
      role: "admin",
    }),
  });
  assert.equal(response.status, 400);
});

test("public registration requires a university and a supported academic division", async () => {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Incomplete Participant",
      email: "incomplete@example.com",
      password: "participant-password",
      university: "National University",
      academicDivision: "D",
    }),
  });
  assert.equal(response.status, 400);
});

test("login normalizes email and returns only the account", async () => {
  User.findOne = (query) => {
    assert.equal(query.email, "guest@example.com");
    return {
      select: async (projection) => {
        assert.match(projection, /password/);
        assert.match(projection, /tokenVersion/);
        return currentUser;
      },
    };
  };

  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: " GUEST@EXAMPLE.COM ",
      password: "participant-password",
    }),
  });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.user.role, "participant");
  assert.equal("token" in body, false);
  sessionCookie = response.headers.get("set-cookie").split(";")[0];
});

test("judges can sign in through the shared login endpoint", async () => {
  const originalRole = currentUser.role;
  currentUser.role = "judge";
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "guest@example.com",
      password: "participant-password",
    }),
  });

  assert.equal(response.status, 200);
  assert.equal((await response.json()).user.role, "judge");

  const profileUpdate = await fetch(`${baseUrl}/api/auth/me`, {
    method: "PATCH",
    headers: {
      cookie: sessionCookie,
      "content-type": "application/json",
    },
    body: JSON.stringify({ name: "Changed by judge" }),
  });
  assert.equal(profileUpdate.status, 403);
  currentUser.role = originalRole;
});

test("authenticated users can update only their name and university", async () => {
  const profileResponse = await fetch(`${baseUrl}/api/auth/me`, {
    method: "PATCH",
    headers: {
      cookie: sessionCookie,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      name: "Updated Festival Guest",
      university: "National University",
    }),
  });
  assert.equal(profileResponse.status, 200);
  const profile = (await profileResponse.json()).user;
  assert.equal(profile.name, "Updated Festival Guest");
  assert.equal(profile.university, "National University");
  assert.equal(profile.email, "guest@example.com");
  assert.equal(profile.role, "participant");

  const blankUniversity = await fetch(`${baseUrl}/api/auth/me`, {
    method: "PATCH",
    headers: {
      cookie: sessionCookie,
      "content-type": "application/json",
    },
    body: JSON.stringify({ university: " " }),
  });
  assert.equal(blankUniversity.status, 400);

  const forbiddenUpdate = await fetch(`${baseUrl}/api/auth/me`, {
    method: "PATCH",
    headers: {
      cookie: sessionCookie,
      "content-type": "application/json",
    },
    body: JSON.stringify({ role: "admin" }),
  });
  assert.equal(forbiddenUpdate.status, 400);
  assert.equal(currentUser.role, "participant");
});

test("protected routes enforce roles and logout revokes the session", async () => {
  const sessionHeaders = { cookie: sessionCookie };
  const currentUserResponse = await fetch(`${baseUrl}/api/auth/me`, {
    headers: sessionHeaders,
  });
  assert.equal(currentUserResponse.status, 200);

  const eventWrite = await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { ...sessionHeaders, "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(eventWrite.status, 403);

  const settingsWrite = await fetch(`${baseUrl}/api/settings/clock/advance`, {
    method: "POST",
    headers: { ...sessionHeaders, "content-type": "application/json" },
    body: JSON.stringify({ minutes: 1 }),
  });
  assert.equal(settingsWrite.status, 403);

  const userManagement = await fetch(`${baseUrl}/api/users`, {
    headers: sessionHeaders,
  });
  assert.equal(userManagement.status, 403);

  const eventStatistics = await fetch(`${baseUrl}/api/events/stats`, {
    headers: sessionHeaders,
  });
  assert.equal(eventStatistics.status, 403);

  const logout = await fetch(`${baseUrl}/api/auth/logout`, {
    method: "POST",
    headers: sessionHeaders,
  });
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get("set-cookie"), /Expires=/i);

  const revokedSession = await fetch(`${baseUrl}/api/auth/me`, {
    headers: sessionHeaders,
  });
  assert.equal(revokedSession.status, 401);
});

test("the bootstrap secret can create only the first administrator", async () => {
  adminExists = false;
  bootstrapClaimed = false;
  User.findOne = async () => null;
  FestivalSettings.findOneAndUpdate = async (filter, update) => {
    if (update.$setOnInsert) return new FestivalSettings({ key: "default" });
    if (filter.adminBootstrapUsed) {
      if (bootstrapClaimed) return null;
      bootstrapClaimed = true;
      return { id: "settings-id" };
    }
    return null;
  };
  User.create = async (input) => {
    currentUser = new User(input);
    currentUser.save = async () => currentUser;
    currentUser.comparePassword = async () => true;
    adminExists = true;
    return currentUser;
  };

  const request = () =>
    fetch(`${baseUrl}/api/auth/bootstrap-admin`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "First Admin",
        email: "admin@example.com",
        password: "admin-password",
        bootstrapToken: process.env.ADMIN_BOOTSTRAP_TOKEN,
      }),
    });

  const first = await request();
  assert.equal(first.status, 201);
  assert.equal((await first.json()).user.role, "admin");

  const second = await request();
  assert.equal(second.status, 409);
});
