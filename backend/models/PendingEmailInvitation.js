const mongoose = require("mongoose");

const pendingEmailInvitationSchema = new mongoose.Schema(
  {
    groupId: { type: mongoose.Schema.Types.ObjectId, ref: "Group", required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { timestamps: true }
);

pendingEmailInvitationSchema.index({ groupId: 1, email: 1 }, { unique: true });

module.exports = mongoose.model("PendingEmailInvitation", pendingEmailInvitationSchema);
