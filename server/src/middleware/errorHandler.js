function errorHandler(error, req, res, _next) {
  let statusCode = error.statusCode || error.status || 500;
  let message = error.message || "Internal server error";

  if (error.name === "ValidationError") {
    statusCode = 400;
    message = Object.values(error.errors)
      .map((item) => item.message)
      .join(", ");
  } else if (error.name === "CastError") {
    statusCode = 400;
    message = "Invalid resource identifier";
  } else if (error.code === 11000) {
    statusCode = 409;
    message = "A record with that value already exists";
  } else if (error.type === "entity.parse.failed") {
    statusCode = 400;
    message = "Request body contains invalid JSON";
  }

  if (statusCode >= 500) {
    console.error(error);
    message = "Internal server error";
  }

  res.status(statusCode).json({
    error: {
      message,
      ...(Array.isArray(error.conflicts) ? { conflicts: error.conflicts } : {}),
      ...(process.env.NODE_ENV === "development" && statusCode >= 500
        ? { details: error.message }
        : {}),
    },
  });
}

module.exports = { errorHandler };
