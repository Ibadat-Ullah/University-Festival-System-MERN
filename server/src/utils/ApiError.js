class ApiError extends Error {
  constructor(statusCode, message, conflicts) {
    super(message);
    this.statusCode = statusCode;
    this.name = "ApiError";
    if (conflicts) this.conflicts = conflicts;
  }
}

module.exports = ApiError;
