const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");
const EventJudgeAssignment = require("../src/models/EventJudgeAssignment");
const User = require("../src/models/User");
const userService = require("../src/services/userService");

const originals = {
  assignmentExists: EventJudgeAssignment.exists,
  userFindById: User.findById,
  userUpdateOne: User.updateOne,
  transaction: mongoose.connection.transaction,
};

function query(value) {
  return {
    select() {
      return this;
    },
    session() {
      return this;
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve(value).then(onFulfilled, onRejected);
    },
  };
}

test.after(() => {
  EventJudgeAssignment.exists = originals.assignmentExists;
  User.findById = originals.userFindById;
  User.updateOne = originals.userUpdateOne;
  mongoose.connection.transaction = originals.transaction;
});

test("a judge with active assignments cannot be demoted", async () => {
  const judge = new User({
    _id: new mongoose.Types.ObjectId(),
    name: "Assigned Judge",
    email: "assigned-judge@example.test",
    password: "example-password",
    role: "judge",
  });
  let saved = false;
  judge.save = async () => {
    saved = true;
    return judge;
  };
  User.findById = () => query(judge);
  User.updateOne = async () => ({ matchedCount: 1 });
  EventJudgeAssignment.exists = () => query({ _id: new mongoose.Types.ObjectId() });
  mongoose.connection.transaction = (operation) => operation({ mocked: true });

  await assert.rejects(
    userService.updateUserRole(judge.id, "participant", new mongoose.Types.ObjectId()),
    {
      statusCode: 409,
      message: "A judge with active competition assignments cannot be demoted",
    },
  );
  assert.equal(judge.role, "judge");
  assert.equal(saved, false);
});

test("an unassigned judge can be demoted with session invalidation", async () => {
  const judge = new User({
    _id: new mongoose.Types.ObjectId(),
    name: "Former Judge",
    email: "former-judge@example.test",
    password: "example-password",
    role: "judge",
  });
  judge.tokenVersion = 2;
  let saved = false;
  judge.save = async () => {
    saved = true;
    return judge;
  };
  User.findById = () => query(judge);
  User.updateOne = async () => ({ matchedCount: 1 });
  EventJudgeAssignment.exists = () => query(null);
  mongoose.connection.transaction = (operation) => operation({ mocked: true });

  const updated = await userService.updateUserRole(
    judge.id,
    "participant",
    new mongoose.Types.ObjectId(),
  );
  assert.equal(updated.role, "participant");
  assert.equal(updated.tokenVersion, 3);
  assert.equal(saved, true);
});
