const express = require("express");
const programController = require("../controllers/programController");

const router = express.Router();

router.get("/", programController.getPublicProgram);

module.exports = router;
