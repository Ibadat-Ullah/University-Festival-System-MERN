const cors = require("cors");
const cookieParser = require("cookie-parser");
const express = require("express");
const helmet = require("helmet");
const initializeRuntime = require("./config/initializeRuntime");
const authRoutes = require("./routes/authRoutes");
const eventRoutes = require("./routes/eventRoutes");
const entryRoutes = require("./routes/entryRoutes");
const attendanceRoutes = require("./routes/attendanceRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const refundRoutes = require("./routes/refundRoutes");
const resultsRoutes = require("./routes/resultsRoutes");
const programRoutes = require("./routes/programRoutes");
const settingsRoutes = require("./routes/settingsRoutes");
const teamRoutes = require("./routes/teamRoutes");
const teamInvitationRoutes = require("./routes/teamInvitationRoutes");
const judgeRoutes = require("./routes/judgeRoutes");
const userRoutes = require("./routes/userRoutes");
const venueRoutes = require("./routes/venueRoutes");
const reportRoutes = require("./routes/reportRoutes");
const auditRoutes = require("./routes/auditRoutes");
const { errorHandler } = require("./middleware/errorHandler");
const { notFound } = require("./middleware/notFound");
const { requireObjectBody } = require("./middleware/requireObjectBody");

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: process.env.CLIENT_URL || "http://localhost:5173",
    credentials: true,
  }),
);
if (process.env.VERCEL) {
  app.use((req, res, next) => {
    initializeRuntime().then(() => next(), next);
  });
}
app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));
app.use(requireObjectBody);

app.get("/api/health", (req, res) => {
  const mongoose = require("mongoose");
  const databaseConnected = mongoose.connection.readyState === 1;

  res.status(databaseConnected ? 200 : 503).json({
    ok: databaseConnected,
    database: databaseConnected ? "connected" : "disconnected",
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/events", attendanceRoutes);
app.use("/api/program", programRoutes);
app.use("/api/results", resultsRoutes);
app.use("/api/entries", entryRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/refunds", refundRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/audit", auditRoutes);
app.use("/api/teams", teamRoutes);
app.use("/api/team-invitations", teamInvitationRoutes);
app.use("/api/judging", judgeRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/users", userRoutes);
app.use("/api/venues", venueRoutes);
app.use(notFound);
app.use(errorHandler);

module.exports = app;
