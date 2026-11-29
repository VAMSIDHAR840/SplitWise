const mongoose = require("mongoose");

const settlementSchema = new mongoose.Schema(
  {
    groupId: { type: mongoose.Schema.Types.ObjectId, ref: "Group", required: true, index: true },
    paidBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    paidTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    amount: { type: Number, required: true, min: 0.01 },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Settlement", settlementSchema);
