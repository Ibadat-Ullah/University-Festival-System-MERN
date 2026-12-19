const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    registrationLockVersion: {
      type: Number,
      select: false,
    },
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    university: {
      type: String,
      trim: true,
      maxlength: [160, "University cannot exceed 160 characters"],
      default: "",
    },
    academicDivision: {
      type: String,
      enum: ["A", "B", "C"],
      default: "A",
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email address"],
    },
    password: {
      type: String,
      required: [true, "Password is required"],
      minlength: 8,
      maxlength: 72,
      validate: {
        validator(value) {
          return Buffer.byteLength(value || "", "utf8") <= 72;
        },
        message: "Password must not exceed 72 UTF-8 bytes",
      },
      select: false,
    },
    role: {
      type: String,
      enum: ["participant", "organizer", "admin", "judge"],
      default: "participant",
    },
    tokenVersion: {
      type: Number,
      default: 0,
      select: false,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, result) {
        delete result.password;
        delete result.tokenVersion;
        delete result.__v;
        return result;
      },
    },
  },
);

userSchema.pre("save", async function hashPassword() {
  if (!this.isModified("password")) return;
  const rounds = Number(process.env.BCRYPT_SALT_ROUNDS || 12);
  this.password = await bcrypt.hash(this.password, rounds);
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

module.exports = mongoose.model("User", userSchema);
